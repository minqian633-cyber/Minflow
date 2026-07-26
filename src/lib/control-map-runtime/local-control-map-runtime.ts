import { createHash } from "node:crypto";
import { spawn } from "node:child_process";
import { createReadStream } from "node:fs";
import {
  copyFile,
  mkdir,
  open,
  readFile,
  rename,
  rm,
  stat,
  statfs,
  writeFile,
} from "node:fs/promises";
import path from "node:path";
import JSZip from "jszip";
import runtimeManifestJson from "../../../services/control-map/manifests/windows-x64.runtime.v1.json";
import type { WorkflowControlMapProcessor } from "@/components/workflow/workflow-types";
import type {
  ControlMapRuntimeInstallProgress,
  ControlMapRuntimeInstallRequest,
  ControlMapRuntimeInstallResult,
  ControlMapRuntimeProbeResult,
} from "@/components/workflow/control-map/control-map-runtime-contract";
import {
  openControlMapDownload,
  resolveControlMapSystemProxyUrl,
} from "./control-map-download-transport";
import { runControlMapDownloadPool } from "./control-map-download-pool";

type RuntimeArtifact = {
  id: string;
  kind: string;
  fileName: string;
  url: string;
  bytes: number;
  sha256: string;
  retention: string;
};

type RuntimeBundle = {
  artifacts: string[];
  downloadBytes: number;
  installedBytesMeasured?: number;
};

type FeatureInstallEstimate = {
  cleanInstallDownloadBytes: number;
  postCleanupInstalledBytes: number;
  temporaryPeakInstalledBytesApprox?: number;
};

type DerivedRuntimeArtifact = {
  fileName: string;
  bytes: number;
  sha256: string;
};

type LineartConversion = {
  sourceArtifact: string;
  temporaryArtifacts: string[];
  derivedArtifact: DerivedRuntimeArtifact;
  cleanup: {
    deleteSourcePth: boolean;
    deleteTemporaryWheels: boolean;
    deleteTemporarySitePackages: boolean;
    retainDerivedOnnxOnly: boolean;
  };
};

type RuntimeManifest = {
  runtimeId: string;
  platform: { os: string; arch: string };
  constraints: {
    minimumFreeBytesForLineartConversion: number;
    downloadPartSuffix: string;
  };
  artifacts: RuntimeArtifact[];
  bundles: Record<string, RuntimeBundle>;
  featureInstallEstimates: Record<string, FeatureInstallEstimate>;
  lineartConversion: LineartConversion;
};

type InstalledRuntimeState = {
  runtimeId: string;
  installedArtifactIds: string[];
  readyProcessors: string[];
  updatedAtMs: number;
};

type ActiveInstall = {
  processor: WorkflowControlMapProcessor;
  cancelled: boolean;
  abortControllers: Set<AbortController>;
};

type DownloadProgressContext = {
  request: ControlMapRuntimeInstallRequest;
  active: ActiveInstall;
  totalBytes: number;
  downloadedBytes: { value: number };
  completedItems: { value: number };
  activeItems: Set<string>;
  totalItems: number;
  startedAtMs: number;
  baselineDownloadedBytes: number;
  onProgress: (progress: ControlMapRuntimeInstallProgress) => void;
};

const STATE_FILE_NAME = "installed-state.json";
const STATE_BACKUP_FILE_NAME = "installed-state.backup.json";
const DOWNLOADS_DIR_NAME = "downloads";
const RUNTIME_DIR_NAME = "runtime";
const PYTHON_DIR_NAME = "python";
const MODELS_DIR_NAME = "models";
const LINEART_CONVERTER_RELATIVE_PATH = path.join(
  "services",
  "control-map",
  "runtime",
  "convert_lineart_to_onnx.py"
);
const CANCELLED_ERROR = "control-map-install-cancelled";
const REQUEST_TIMEOUT_MS = 15 * 60 * 1000;
const PROGRESS_INTERVAL_MS = 180;
const MAX_CONCURRENT_DOWNLOADS = 3;
const PROCESSORS: readonly WorkflowControlMapProcessor[] = ["canny", "lineart", "depth", "pose"];

const runtimeGlobal = globalThis as typeof globalThis & {
  __minflowControlMapActiveInstalls?: Map<string, ActiveInstall>;
};
const activeInstalls =
  runtimeGlobal.__minflowControlMapActiveInstalls ?? new Map<string, ActiveInstall>();
runtimeGlobal.__minflowControlMapActiveInstalls = activeInstalls;

function readRecord(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`Invalid Control Map runtime ${label}.`);
  }
  return Object.fromEntries(Object.entries(value));
}

function readString(record: Record<string, unknown>, key: string, label: string) {
  const value = record[key];
  if (typeof value !== "string" || !value.trim()) {
    throw new Error(`Invalid Control Map runtime ${label}.`);
  }
  return value.trim();
}

function readPositiveNumber(record: Record<string, unknown>, key: string, label: string) {
  const value = record[key];
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value <= 0) {
    throw new Error(`Invalid Control Map runtime ${label}.`);
  }
  return value;
}

function readOptionalPositiveNumber(record: Record<string, unknown>, key: string, label: string) {
  if (record[key] === undefined) return undefined;
  return readPositiveNumber(record, key, label);
}

function readStringArray(record: Record<string, unknown>, key: string, label: string) {
  const value = record[key];
  if (!Array.isArray(value) || !value.every((item) => typeof item === "string" && item.trim())) {
    throw new Error(`Invalid Control Map runtime ${label}.`);
  }
  return value.map((item) => item.trim());
}

function readBoolean(record: Record<string, unknown>, key: string, label: string) {
  const value = record[key];
  if (typeof value !== "boolean") {
    throw new Error(`Invalid Control Map runtime ${label}.`);
  }
  return value;
}

function parseRuntimeManifest(value: unknown): RuntimeManifest {
  const record = readRecord(value, "manifest");
  const platformRecord = readRecord(record.platform, "platform");
  const constraintsRecord = readRecord(record.constraints, "constraints");
  if (!Array.isArray(record.artifacts)) throw new Error("Invalid Control Map runtime artifacts.");
  const artifacts = record.artifacts.map((value): RuntimeArtifact => {
    const artifact = readRecord(value, "artifact");
    const sha256 = readString(artifact, "sha256", "artifact SHA-256");
    const url = readString(artifact, "url", "artifact URL");
    if (!/^[a-f0-9]{64}$/.test(sha256) || !url.startsWith("https://")) {
      throw new Error("Invalid Control Map runtime artifact integrity metadata.");
    }
    return {
      id: readString(artifact, "id", "artifact ID"),
      kind: readString(artifact, "kind", "artifact kind"),
      fileName: readString(artifact, "fileName", "artifact file name"),
      url,
      bytes: readPositiveNumber(artifact, "bytes", "artifact byte size"),
      sha256,
      retention: readString(artifact, "retention", "artifact retention"),
    };
  });

  const bundlesRecord = readRecord(record.bundles, "bundles");
  const bundles = Object.fromEntries(
    Object.entries(bundlesRecord).map(([id, value]) => {
      const bundle = readRecord(value, "bundle");
      return [
        id,
        {
          artifacts: readStringArray(bundle, "artifacts", "bundle artifacts"),
          downloadBytes: readPositiveNumber(bundle, "downloadBytes", "bundle byte size"),
          installedBytesMeasured: readOptionalPositiveNumber(
            bundle,
            "installedBytesMeasured",
            "bundle installed size"
          ),
        } satisfies RuntimeBundle,
      ];
    })
  );

  const estimatesRecord = readRecord(record.featureInstallEstimates, "install estimates");
  const featureInstallEstimates = Object.fromEntries(
    Object.entries(estimatesRecord).map(([id, value]) => {
      const estimate = readRecord(value, "install estimate");
      return [
        id,
        {
          cleanInstallDownloadBytes: readPositiveNumber(
            estimate,
            "cleanInstallDownloadBytes",
            "clean install size"
          ),
          postCleanupInstalledBytes: readPositiveNumber(
            estimate,
            "postCleanupInstalledBytes",
            "installed size"
          ),
          temporaryPeakInstalledBytesApprox: readOptionalPositiveNumber(
            estimate,
            "temporaryPeakInstalledBytesApprox",
            "temporary install size"
          ),
        } satisfies FeatureInstallEstimate,
      ];
    })
  );

  const lineartConversionRecord = readRecord(
    record.lineartConversion,
    "line-art conversion"
  );
  const derivedArtifactRecord = readRecord(
    lineartConversionRecord.derivedArtifact,
    "derived line-art artifact"
  );
  const derivedSha256 = readString(
    derivedArtifactRecord,
    "sha256",
    "derived line-art SHA-256"
  );
  if (!/^[a-f0-9]{64}$/.test(derivedSha256)) {
    throw new Error("Invalid Control Map derived line-art integrity metadata.");
  }
  const cleanupRecord = readRecord(lineartConversionRecord.cleanup, "line-art cleanup");
  const lineartConversion: LineartConversion = {
    sourceArtifact: readString(
      lineartConversionRecord,
      "sourceArtifact",
      "line-art source artifact"
    ),
    temporaryArtifacts: readStringArray(
      lineartConversionRecord,
      "temporaryArtifacts",
      "line-art temporary artifacts"
    ),
    derivedArtifact: {
      fileName: readString(
        derivedArtifactRecord,
        "fileName",
        "derived line-art file name"
      ),
      bytes: readPositiveNumber(
        derivedArtifactRecord,
        "bytes",
        "derived line-art byte size"
      ),
      sha256: derivedSha256,
    },
    cleanup: {
      deleteSourcePth: readBoolean(
        cleanupRecord,
        "deleteSourcePth",
        "line-art source cleanup"
      ),
      deleteTemporaryWheels: readBoolean(
        cleanupRecord,
        "deleteTemporaryWheels",
        "line-art wheel cleanup"
      ),
      deleteTemporarySitePackages: readBoolean(
        cleanupRecord,
        "deleteTemporarySitePackages",
        "line-art site-packages cleanup"
      ),
      retainDerivedOnnxOnly: readBoolean(
        cleanupRecord,
        "retainDerivedOnnxOnly",
        "line-art derived artifact retention"
      ),
    },
  };

  const manifest: RuntimeManifest = {
    runtimeId: readString(record, "runtimeId", "ID"),
    platform: {
      os: readString(platformRecord, "os", "platform OS"),
      arch: readString(platformRecord, "arch", "platform architecture"),
    },
    constraints: {
      minimumFreeBytesForLineartConversion: readPositiveNumber(
        constraintsRecord,
        "minimumFreeBytesForLineartConversion",
        "line-art free space"
      ),
      downloadPartSuffix: readString(
        constraintsRecord,
        "downloadPartSuffix",
        "partial download suffix"
      ),
    },
    artifacts,
    bundles,
    featureInstallEstimates,
    lineartConversion,
  };

  if (
    manifest.runtimeId !== "control-map-windows-x64-v1" ||
    manifest.platform.os !== "windows" ||
    manifest.platform.arch !== "x86_64" ||
    manifest.constraints.downloadPartSuffix !== ".part"
  ) {
    throw new Error("Control Map runtime manifest does not match the local Web runtime.");
  }
  const artifactsById = artifactMap(manifest);
  for (const bundle of Object.values(manifest.bundles)) {
    const bytes = bundle.artifacts.reduce((total, id) => {
      const artifact = artifactsById.get(id);
      if (!artifact) throw new Error("Control Map runtime bundle references an unknown artifact.");
      return total + artifact.bytes;
    }, 0);
    if (bytes !== bundle.downloadBytes) {
      throw new Error("Control Map runtime bundle size does not match its artifacts.");
    }
  }
  const lineartBundle = manifest.bundles["lineart-conversion"];
  const expectedLineartIds = [
    manifest.lineartConversion.sourceArtifact,
    ...manifest.lineartConversion.temporaryArtifacts,
  ];
  if (
    !lineartBundle ||
    lineartBundle.artifacts.length !== expectedLineartIds.length ||
    !lineartBundle.artifacts.every((id) => expectedLineartIds.includes(id)) ||
    expectedLineartIds.some(
      (id) => artifactsById.get(id)?.retention !== "temporary-conversion"
    ) ||
    !Object.values(manifest.lineartConversion.cleanup).every(Boolean)
  ) {
    throw new Error("Control Map line-art conversion manifest is inconsistent.");
  }
  return manifest;
}

const RUNTIME_MANIFEST = parseRuntimeManifest(runtimeManifestJson);

function isProcessor(value: unknown): value is WorkflowControlMapProcessor {
  return PROCESSORS.some((processor) => processor === value);
}

function validateProcessor(value: unknown): WorkflowControlMapProcessor {
  if (!isProcessor(value)) throw new Error("Unsupported Control Map processor.");
  return value;
}

function validateInstallRequest(request: ControlMapRuntimeInstallRequest) {
  const requestId = request.requestId.trim();
  if (!requestId) throw new Error("Control Map runtime install request ID is required.");
  return { requestId, processor: validateProcessor(request.processor) };
}

function artifactMap(manifest: RuntimeManifest) {
  return new Map(manifest.artifacts.map((artifact) => [artifact.id, artifact]));
}

function requiredArtifactIds(processor: WorkflowControlMapProcessor) {
  const base = RUNTIME_MANIFEST.bundles.base;
  if (!base) throw new Error("Control Map base runtime bundle is missing.");
  const bundleId =
    processor === "lineart" ? "lineart-conversion" : processor === "canny" ? undefined : processor;
  const ids = [...base.artifacts];
  if (bundleId) {
    const bundle = RUNTIME_MANIFEST.bundles[bundleId];
    if (!bundle) throw new Error("Control Map processor bundle is missing.");
    ids.push(...bundle.artifacts);
  }
  return [...new Set(ids)];
}

function isPathInside(root: string, candidate: string) {
  const relative = path.relative(path.resolve(root), path.resolve(candidate));
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
}

function safeChild(root: string, name: string) {
  if (!name.trim() || name.includes("/") || name.includes("\\") || name.includes("..")) {
    throw new Error("Control Map runtime file name is invalid.");
  }
  const candidate = path.join(root, name);
  if (!isPathInside(root, candidate)) {
    throw new Error("Control Map runtime path escaped its private directory.");
  }
  return candidate;
}

export function resolveLocalControlMapRuntimeRoot(baseOverride?: string) {
  const base = baseOverride?.trim() || process.env.LOCALAPPDATA || process.env.APPDATA;
  if (!base) throw new Error("Windows local app data directory is unavailable.");
  const resolvedBase = path.resolve(base);
  const root = path.join(resolvedBase, "Minflow", "control-map-runtime", "v1");
  if (!isPathInside(resolvedBase, root)) {
    throw new Error("Control Map runtime path escaped local app data.");
  }
  return root;
}

async function pathIsFile(filePath: string) {
  return stat(filePath).then((value) => value.isFile()).catch(() => false);
}

async function pathIsDirectory(filePath: string) {
  return stat(filePath).then((value) => value.isDirectory()).catch(() => false);
}

async function pathExists(filePath: string) {
  return stat(filePath).then(() => true).catch(() => false);
}

async function fileSize(filePath: string) {
  return stat(filePath).then((value) => value.size).catch(() => 0);
}

async function sha256File(filePath: string) {
  const hasher = createHash("sha256");
  await new Promise<void>((resolve, reject) => {
    const input = createReadStream(filePath);
    input.on("data", (chunk) => hasher.update(chunk));
    input.on("error", reject);
    input.on("end", resolve);
  });
  return hasher.digest("hex");
}

async function artifactIsVerified(
  filePath: string,
  artifact: Pick<RuntimeArtifact, "bytes" | "sha256">
) {
  return (await fileSize(filePath)) === artifact.bytes && (await sha256File(filePath)) === artifact.sha256;
}

function statePaths(root: string) {
  return {
    state: safeChild(root, STATE_FILE_NAME),
    backup: safeChild(root, STATE_BACKUP_FILE_NAME),
    next: safeChild(root, "installed-state.next.json"),
  };
}

function emptyInstalledState(): InstalledRuntimeState {
  return {
    runtimeId: RUNTIME_MANIFEST.runtimeId,
    installedArtifactIds: [],
    readyProcessors: [],
    updatedAtMs: 0,
  };
}

function parseInstalledState(value: unknown): InstalledRuntimeState | null {
  try {
    const record = readRecord(value, "installed state");
    const runtimeId = readString(record, "runtimeId", "installed runtime ID");
    if (runtimeId !== RUNTIME_MANIFEST.runtimeId) return null;
    const updatedAtMs = record.updatedAtMs;
    return {
      runtimeId,
      installedArtifactIds: readStringArray(
        record,
        "installedArtifactIds",
        "installed artifacts"
      ),
      readyProcessors: readStringArray(record, "readyProcessors", "ready processors"),
      updatedAtMs:
        typeof updatedAtMs === "number" && Number.isSafeInteger(updatedAtMs) && updatedAtMs >= 0
          ? updatedAtMs
          : 0,
    };
  } catch {
    return null;
  }
}

async function readInstalledState(root: string) {
  const paths = statePaths(root);
  for (const filePath of [paths.state, paths.backup]) {
    const state = await readFile(filePath, "utf8")
      .then((raw) => parseInstalledState(JSON.parse(raw)))
      .catch(() => null);
    if (state) return state;
  }
  return emptyInstalledState();
}

async function writeInstalledState(root: string, state: InstalledRuntimeState) {
  const paths = statePaths(root);
  await writeFile(paths.next, `${JSON.stringify(state, null, 2)}\n`, "utf8");
  await rm(paths.backup, { force: true });
  if (await pathIsFile(paths.state)) await rename(paths.state, paths.backup);
  try {
    await rename(paths.next, paths.state);
  } catch (error) {
    if (await pathIsFile(paths.backup)) await rename(paths.backup, paths.state).catch(() => undefined);
    throw error;
  }
  await rm(paths.backup, { force: true });
}

function runtimePaths(root: string) {
  const runtime = path.join(root, RUNTIME_DIR_NAME);
  const python = path.join(runtime, PYTHON_DIR_NAME);
  return { runtime, python, models: path.join(runtime, MODELS_DIR_NAME) };
}

async function baseRuntimeIsHealthy(root: string) {
  const { python } = runtimePaths(root);
  return (
    (await pathIsFile(path.join(python, "python.exe"))) &&
    (await pathIsFile(path.join(python, "python311._pth"))) &&
    (await pathIsDirectory(path.join(python, "Lib", "site-packages")))
  );
}

async function modelArtifactIsHealthy(root: string, artifactId: string) {
  const artifact = artifactMap(RUNTIME_MANIFEST).get(artifactId);
  if (!artifact) return false;
  return artifactIsVerified(path.join(runtimePaths(root).models, artifact.fileName), artifact).catch(
    () => false
  );
}

async function processorIsHealthy(root: string, processor: WorkflowControlMapProcessor) {
  if (!(await baseRuntimeIsHealthy(root))) return false;
  if (processor === "canny") return true;
  if (processor === "lineart") {
    return artifactIsVerified(
      path.join(
        runtimePaths(root).models,
        RUNTIME_MANIFEST.lineartConversion.derivedArtifact.fileName
      ),
      RUNTIME_MANIFEST.lineartConversion.derivedArtifact
    ).catch(() => false);
  }
  if (processor === "depth") return modelArtifactIsHealthy(root, "depth-anything-v2-small");
  return (
    (await modelArtifactIsHealthy(root, "dwpose-wholebody")) &&
    (await modelArtifactIsHealthy(root, "dwpose-yolox-person-detector"))
  );
}

async function reconciledInstalledState(root: string) {
  const state = await readInstalledState(root);
  const knownArtifacts = new Set(RUNTIME_MANIFEST.artifacts.map((artifact) => artifact.id));
  state.installedArtifactIds = state.installedArtifactIds.filter((id) => knownArtifacts.has(id));
  const base = RUNTIME_MANIFEST.bundles.base;
  if (!base) throw new Error("Control Map base runtime bundle is missing.");
  const installed = new Set(state.installedArtifactIds);
  const baseComplete =
    base.artifacts.every((id) => installed.has(id)) && (await baseRuntimeIsHealthy(root));
  if (!baseComplete) {
    const baseIds = new Set(base.artifacts);
    state.installedArtifactIds = state.installedArtifactIds.filter((id) => !baseIds.has(id));
    state.readyProcessors = [];
    return state;
  }

  for (const [processor, bundleId] of [
    ["lineart", "lineart-conversion"],
    ["depth", "depth"],
    ["pose", "pose"],
  ] as const) {
    if (await processorIsHealthy(root, processor)) continue;
    state.readyProcessors = state.readyProcessors.filter((candidate) => candidate !== processor);
    const bundle = RUNTIME_MANIFEST.bundles[bundleId];
    if (!bundle) throw new Error("Control Map processor bundle is missing.");
    const bundleIds = new Set(bundle.artifacts);
    state.installedArtifactIds = state.installedArtifactIds.filter((id) => !bundleIds.has(id));
  }
  return state;
}

async function cachedArtifactBytes(downloads: string, artifact: RuntimeArtifact) {
  const finalPath = safeChild(downloads, artifact.fileName);
  if (await pathIsFile(finalPath)) return Math.min(await fileSize(finalPath), artifact.bytes);
  const partPath = safeChild(
    downloads,
    `${artifact.fileName}${RUNTIME_MANIFEST.constraints.downloadPartSuffix}`
  );
  return Math.min(await fileSize(partPath), artifact.bytes);
}

function activeRequestForProcessor(processor: WorkflowControlMapProcessor) {
  for (const [requestId, active] of activeInstalls) {
    if (active.processor === processor) return requestId;
  }
  return undefined;
}

async function probeAtRoot(
  root: string,
  processor: WorkflowControlMapProcessor
): Promise<ControlMapRuntimeProbeResult> {
  await mkdir(root, { recursive: true });
  const state = await reconciledInstalledState(root);
  const installed = new Set(state.installedArtifactIds);
  const artifacts = artifactMap(RUNTIME_MANIFEST);
  const downloads = path.join(root, DOWNLOADS_DIR_NAME);
  await mkdir(downloads, { recursive: true });
  const missingArtifacts = [];
  let requiredDownloadBytes = 0;
  let downloadedBytes = 0;
  for (const id of requiredArtifactIds(processor)) {
    if (installed.has(id)) continue;
    const artifact = artifacts.get(id);
    if (!artifact) throw new Error("Control Map runtime artifact is missing from the manifest.");
    requiredDownloadBytes += artifact.bytes;
    downloadedBytes += await cachedArtifactBytes(downloads, artifact);
    missingArtifacts.push({ id: artifact.id, fileName: artifact.fileName, bytes: artifact.bytes });
  }
  const estimate = RUNTIME_MANIFEST.featureInstallEstimates[processor];
  if (!estimate) throw new Error("Control Map install estimate is missing.");
  const ready =
    state.readyProcessors.includes(processor) &&
    (await processorIsHealthy(root, processor)) &&
    missingArtifacts.length === 0;
  const activeRequestId = activeRequestForProcessor(processor);
  return {
    runtimeId: RUNTIME_MANIFEST.runtimeId,
    processor,
    availability: ready ? "ready" : activeRequestId ? "installing" : "install-required",
    requiredDownloadBytes: ready ? 0 : requiredDownloadBytes,
    requiredDiskBytes: estimate.postCleanupInstalledBytes,
    downloadedBytes: ready ? 0 : downloadedBytes,
    missingArtifacts,
    installedArtifactIds: state.installedArtifactIds,
    canResume: !ready && downloadedBytes > 0,
    activeRequestId,
  };
}

export async function probeLocalControlMapRuntime(
  processorInput: WorkflowControlMapProcessor,
  baseOverride?: string
) {
  const processor = validateProcessor(processorInput);
  if (process.platform !== "win32" || process.arch !== "x64") {
    return {
      runtimeId: RUNTIME_MANIFEST.runtimeId,
      processor,
      availability: "unsupported",
      requiredDownloadBytes: 0,
      requiredDiskBytes: 0,
      downloadedBytes: 0,
      missingArtifacts: [],
      installedArtifactIds: [],
      canResume: false,
      errorMessage: "Local Control Map runtime currently requires Windows x64.",
    } satisfies ControlMapRuntimeProbeResult;
  }
  return probeAtRoot(resolveLocalControlMapRuntimeRoot(baseOverride), processor);
}

function progressPercent(downloadedBytes: number, totalBytes: number) {
  return totalBytes === 0 ? 100 : Math.min(100, Math.max(0, (downloadedBytes / totalBytes) * 100));
}

function publishProgress(
  onProgress: (progress: ControlMapRuntimeInstallProgress) => void,
  progress: ControlMapRuntimeInstallProgress
) {
  try {
    onProgress(progress);
  } catch {
    // A disconnected client will separately cancel its active request.
  }
}

function emitDownloadProgress(context: DownloadProgressContext, currentItem: string) {
  const elapsedSeconds = Math.max(0, Date.now() - context.startedAtMs) / 1000;
  const transferred = Math.max(
    0,
    context.downloadedBytes.value - context.baselineDownloadedBytes
  );
  const speedBytesPerSecond =
    elapsedSeconds >= 0.2 ? Math.round(transferred / elapsedSeconds) : undefined;
  const remaining = Math.max(0, context.totalBytes - context.downloadedBytes.value);
  publishProgress(context.onProgress, {
    requestId: context.request.requestId,
    processor: context.request.processor,
    stage: "downloading",
    progressPercent: progressPercent(context.downloadedBytes.value, context.totalBytes),
    downloadedBytes: context.downloadedBytes.value,
    totalBytes: context.totalBytes,
    speedBytesPerSecond,
    etaSeconds:
      speedBytesPerSecond && speedBytesPerSecond > 0
        ? Math.floor(remaining / speedBytesPerSecond)
        : undefined,
    currentItem,
    completedItems: context.completedItems.value,
    totalItems: context.totalItems,
    canCancel: !context.active.cancelled,
    canResume: false,
    canRetry: false,
  });
}

async function removeCachedFile(filePath: string, context: DownloadProgressContext, countedBytes: number) {
  await rm(filePath, { force: true });
  context.downloadedBytes.value = Math.max(0, context.downloadedBytes.value - countedBytes);
}

async function writeChunk(file: Awaited<ReturnType<typeof open>>, chunk: Uint8Array) {
  let offset = 0;
  while (offset < chunk.byteLength) {
    const { bytesWritten } = await file.write(chunk, offset, chunk.byteLength - offset);
    if (bytesWritten <= 0) throw new Error("Control Map partial download could not be written.");
    offset += bytesWritten;
  }
}

async function downloadArtifact(
  downloads: string,
  artifact: RuntimeArtifact,
  context: DownloadProgressContext,
  proxyUrl?: string
) {
  const finalPath = safeChild(downloads, artifact.fileName);
  const partPath = safeChild(
    downloads,
    `${artifact.fileName}${RUNTIME_MANIFEST.constraints.downloadPartSuffix}`
  );
  if (await pathIsFile(finalPath)) {
    if (await artifactIsVerified(finalPath, artifact)) return finalPath;
    await removeCachedFile(
      finalPath,
      context,
      Math.min(await fileSize(finalPath), artifact.bytes)
    );
  }

  let resumeBytes = await fileSize(partPath);
  if (resumeBytes === artifact.bytes) {
    if (await artifactIsVerified(partPath, artifact)) {
      await rename(partPath, finalPath);
      emitDownloadProgress(context, artifact.fileName);
      return finalPath;
    }
    await removeCachedFile(partPath, context, resumeBytes);
    resumeBytes = 0;
  } else if (resumeBytes > artifact.bytes) {
    await removeCachedFile(partPath, context, artifact.bytes);
    resumeBytes = 0;
  }
  if (context.active.cancelled) throw new Error(CANCELLED_ERROR);

  const abortController = new AbortController();
  context.active.abortControllers.add(abortController);
  let requestTimedOut = false;
  const timeout = setTimeout(() => {
    requestTimedOut = true;
    abortController.abort();
  }, REQUEST_TIMEOUT_MS);
  try {
    const response = await openControlMapDownload(artifact.url, {
      headers: resumeBytes > 0 ? { Range: `bytes=${resumeBytes}-` } : undefined,
      proxyUrl,
      signal: abortController.signal,
    });
    if (response.status < 200 || response.status >= 300) {
      throw new Error(`Download failed for ${artifact.fileName} with HTTP ${response.status}.`);
    }

    const resumed = resumeBytes > 0 && response.status === 206;
    if (resumeBytes > 0 && !resumed) {
      context.downloadedBytes.value = Math.max(0, context.downloadedBytes.value - resumeBytes);
    }
    const output = await open(partPath, resumed ? "a" : "w");
    let lastProgressAt = 0;
    try {
      await response.read(async (value) => {
        if (context.active.cancelled) {
          await response.cancel();
          throw new Error(CANCELLED_ERROR);
        }
        await writeChunk(output, value);
        context.downloadedBytes.value += value.byteLength;
        if (Date.now() - lastProgressAt >= PROGRESS_INTERVAL_MS) {
          emitDownloadProgress(context, artifact.fileName);
          lastProgressAt = Date.now();
        }
      });
      await output.sync();
    } finally {
      await output.close();
    }

    const actualBytes = await fileSize(partPath);
    if (actualBytes !== artifact.bytes) {
      if (actualBytes > artifact.bytes) await removeCachedFile(partPath, context, actualBytes);
      throw new Error(`Downloaded size did not match the manifest for ${artifact.fileName}.`);
    }
    if ((await sha256File(partPath)) !== artifact.sha256) {
      await removeCachedFile(partPath, context, actualBytes);
      throw new Error(`Downloaded SHA-256 did not match the manifest for ${artifact.fileName}.`);
    }
    await rename(partPath, finalPath);
    emitDownloadProgress(context, artifact.fileName);
    return finalPath;
  } catch (error) {
    if (context.active.cancelled) throw new Error(CANCELLED_ERROR);
    if (requestTimedOut) throw new Error(`Download timed out for ${artifact.fileName}.`);
    if (!(error instanceof Error)) throw new Error(`Download failed for ${artifact.fileName}.`);
    throw error;
  } finally {
    clearTimeout(timeout);
    context.active.abortControllers.delete(abortController);
  }
}

async function downloadArtifactWithFallback(
  downloads: string,
  artifact: RuntimeArtifact,
  context: DownloadProgressContext,
  proxyUrl?: string
) {
  if (!proxyUrl) return downloadArtifact(downloads, artifact, context);
  try {
    return await downloadArtifact(downloads, artifact, context, proxyUrl);
  } catch {
    if (context.active.cancelled) throw new Error(CANCELLED_ERROR);
    return downloadArtifact(downloads, artifact, context);
  }
}

function abortActiveDownloads(active: ActiveInstall) {
  for (const controller of active.abortControllers) controller.abort();
}

function safeZipEntryPath(destination: string, entry: JSZip.JSZipObject) {
  const rawName = (entry.unsafeOriginalName ?? entry.name).replace(/\\/g, "/");
  const segments = rawName.split("/").filter((segment) => segment && segment !== ".");
  if (
    rawName.startsWith("/") ||
    /^[a-z]:/i.test(rawName) ||
    segments.some((segment) => segment === ".." || segment.includes(":"))
  ) {
    throw new Error("Control Map runtime archive contains an unsafe path.");
  }
  const outputPath = path.join(destination, ...segments);
  if (!isPathInside(destination, outputPath)) {
    throw new Error("Control Map runtime archive escaped its staging directory.");
  }
  return outputPath;
}

async function extractZip(archivePath: string, destination: string) {
  const archive = await JSZip.loadAsync(await readFile(archivePath), { checkCRC32: true });
  await mkdir(destination, { recursive: true });
  for (const entry of Object.values(archive.files)) {
    const outputPath = safeZipEntryPath(destination, entry);
    if (entry.dir) {
      await mkdir(outputPath, { recursive: true });
      continue;
    }
    await mkdir(path.dirname(outputPath), { recursive: true });
    await writeFile(outputPath, await entry.async("nodebuffer"));
  }
}

async function configureEmbeddedPython(pythonRoot: string) {
  const pthPath = path.join(pythonRoot, "python311._pth");
  const lines = (await readFile(pthPath, "utf8")).split(/\r?\n/).map((line) =>
    line.trim() === "#import site" ? "import site" : line
  );
  if (!lines.some((line) => line.trim() === "Lib\\site-packages")) {
    lines.push("Lib\\site-packages");
  }
  await writeFile(pthPath, `${lines.join("\n").replace(/\n+$/, "")}\n`, "utf8");
  const sitePackages = path.join(pythonRoot, "Lib", "site-packages");
  await mkdir(sitePackages, { recursive: true });
  return sitePackages;
}

async function runPrivatePython(
  executable: string,
  args: string[],
  failureMessage: string
) {
  await new Promise<void>((resolve, reject) => {
    const child = spawn(executable, args, {
      windowsHide: true,
      stdio: ["ignore", "ignore", "pipe"],
    });
    let stderr = "";
    const timeout = setTimeout(() => child.kill(), REQUEST_TIMEOUT_MS);
    child.stderr.on("data", (chunk: Buffer) => {
      stderr = `${stderr}${chunk.toString("utf8")}`.slice(-64 * 1024);
    });
    child.on("error", () => {
      clearTimeout(timeout);
      reject(new Error(failureMessage));
    });
    child.on("exit", (code) => {
      clearTimeout(timeout);
      if (code === 0) {
        resolve();
        return;
      }
      const diagnostic = stderr.trim().split(/\r?\n/).at(-1)?.trim();
      reject(new Error(diagnostic ? `${failureMessage} ${diagnostic}` : failureMessage));
    });
  });
}

async function installBaseRuntime(root: string, downloadedPaths: Map<string, string>) {
  const base = RUNTIME_MANIFEST.bundles.base;
  if (!base) throw new Error("Control Map base runtime bundle is missing.");
  const artifacts = artifactMap(RUNTIME_MANIFEST);
  const { runtime, python: target } = runtimePaths(root);
  await mkdir(runtime, { recursive: true });
  const staging = path.join(runtime, "python.installing");
  const previous = path.join(runtime, "python.previous");
  await rm(staging, { recursive: true, force: true });
  await rm(previous, { recursive: true, force: true });
  await mkdir(staging, { recursive: true });
  const pythonArchive = downloadedPaths.get("python-embed");
  const pipWheel = downloadedPaths.get("pip-bootstrap");
  if (!pythonArchive || !pipWheel) throw new Error("Python bootstrap download is missing.");
  await extractZip(pythonArchive, staging);
  const sitePackages = await configureEmbeddedPython(staging);
  await extractZip(pipWheel, sitePackages);
  const pythonExecutable = path.join(staging, "python.exe");
  const wheelPaths = base.artifacts.flatMap((id) => {
    const artifact = artifacts.get(id);
    if (!artifact) throw new Error("Control Map base artifact is missing.");
    if (artifact.kind !== "python-wheel" || artifact.id === "pip-bootstrap") return [];
    const wheelPath = downloadedPaths.get(id);
    if (!wheelPath) throw new Error(`Downloaded wheel is missing for ${id}.`);
    return [wheelPath];
  });
  await runPrivatePython(
    pythonExecutable,
    [
      "-m",
      "pip",
      "install",
      "--no-index",
      "--no-deps",
      "--disable-pip-version-check",
      "--no-warn-script-location",
      "--target",
      sitePackages,
      ...wheelPaths,
    ],
    "Private Control Map Python packages could not be installed."
  );
  await runPrivatePython(
    pythonExecutable,
    [
      "-c",
      "import cv2, numpy, onnxruntime, coloredlogs, flatbuffers, packaging, google.protobuf, sympy, humanfriendly, mpmath, pyreadline3",
    ],
    "Private Control Map Python import check failed."
  );

  if (await pathExists(target)) await rename(target, previous);
  try {
    await rename(staging, target);
  } catch (error) {
    if (await pathExists(previous)) await rename(previous, target).catch(() => undefined);
    throw error;
  }
  await rm(previous, { recursive: true, force: true });
}

async function installModelArtifact(root: string, artifact: RuntimeArtifact, source: string) {
  const { models } = runtimePaths(root);
  await mkdir(models, { recursive: true });
  const target = safeChild(models, artifact.fileName);
  const staging = safeChild(models, `${artifact.fileName}.installing`);
  const previous = safeChild(models, `${artifact.fileName}.previous`);
  await rm(staging, { force: true });
  await rm(previous, { force: true });
  await copyFile(source, staging);
  if (!(await artifactIsVerified(staging, artifact))) {
    await rm(staging, { force: true });
    throw new Error("Installed Control Map model failed verification.");
  }
  if (await pathIsFile(target)) await rename(target, previous);
  try {
    await rename(staging, target);
  } catch (error) {
    if (await pathIsFile(previous)) await rename(previous, target).catch(() => undefined);
    throw error;
  }
  await rm(previous, { force: true });
}

async function installLineartModel(root: string, downloadedPaths: Map<string, string>) {
  const conversion = RUNTIME_MANIFEST.lineartConversion;
  const artifacts = artifactMap(RUNTIME_MANIFEST);
  const sourceArtifact = artifacts.get(conversion.sourceArtifact);
  const sourcePath = downloadedPaths.get(conversion.sourceArtifact);
  if (!sourceArtifact || sourceArtifact.kind !== "model-source" || !sourcePath) {
    throw new Error("Downloaded Control Map line-art source is missing.");
  }
  const temporaryWheels = conversion.temporaryArtifacts.map((id) => {
    const artifact = artifacts.get(id);
    const wheelPath = downloadedPaths.get(id);
    if (!artifact || artifact.kind !== "python-wheel" || !wheelPath) {
      throw new Error("Downloaded Control Map line-art converter wheel is missing.");
    }
    return wheelPath;
  });

  const { runtime, python, models } = runtimePaths(root);
  const staging = path.join(runtime, "lineart-conversion.installing");
  if (!isPathInside(runtime, staging)) {
    throw new Error("Control Map line-art staging path escaped the private runtime.");
  }
  const converterSitePackages = path.join(staging, "site-packages");
  const derivedStaging = path.join(staging, conversion.derivedArtifact.fileName);
  const converterScript = path.join(process.cwd(), LINEART_CONVERTER_RELATIVE_PATH);
  const pythonExecutable = path.join(python, "python.exe");
  await rm(staging, { recursive: true, force: true });
  await mkdir(converterSitePackages, { recursive: true });
  try {
    await runPrivatePython(
      pythonExecutable,
      [
        "-m",
        "pip",
        "install",
        "--no-index",
        "--no-deps",
        "--disable-pip-version-check",
        "--no-warn-script-location",
        "--target",
        converterSitePackages,
        ...temporaryWheels,
      ],
      "Private Control Map line-art converter packages could not be installed."
    );
    if (!(await pathIsFile(converterScript))) {
      throw new Error("Control Map line-art conversion script is missing.");
    }
    await runPrivatePython(
      pythonExecutable,
      [
        converterScript,
        "--source",
        sourcePath,
        "--output",
        derivedStaging,
        "--converter-site-packages",
        converterSitePackages,
      ],
      "Control Map line-art model conversion failed."
    );
    if (!(await artifactIsVerified(derivedStaging, conversion.derivedArtifact))) {
      throw new Error("Converted Control Map line-art model failed verification.");
    }

    await mkdir(models, { recursive: true });
    const target = safeChild(models, conversion.derivedArtifact.fileName);
    const previous = safeChild(models, `${conversion.derivedArtifact.fileName}.previous`);
    await rm(previous, { force: true });
    if (await pathIsFile(target)) await rename(target, previous);
    try {
      await rename(derivedStaging, target);
    } catch (error) {
      if (await pathIsFile(previous)) await rename(previous, target).catch(() => undefined);
      throw error;
    }
    await rm(previous, { force: true });
  } finally {
    await rm(staging, { recursive: true, force: true });
  }

  const downloads = path.join(root, DOWNLOADS_DIR_NAME);
  for (const id of [conversion.sourceArtifact, ...conversion.temporaryArtifacts]) {
    const artifact = artifacts.get(id);
    if (!artifact) throw new Error("Control Map line-art cleanup artifact is missing.");
    await rm(safeChild(downloads, artifact.fileName), { force: true });
    await rm(
      safeChild(
        downloads,
        `${artifact.fileName}${RUNTIME_MANIFEST.constraints.downloadPartSuffix}`
      ),
      { force: true }
    );
  }
}

function emitTerminalProgress(
  request: ControlMapRuntimeInstallRequest,
  onProgress: (progress: ControlMapRuntimeInstallProgress) => void,
  stage: "ready" | "error" | "cancelled",
  downloadedBytes: number,
  totalBytes: number,
  completedItems: number,
  totalItems: number,
  errorMessage?: string
) {
  publishProgress(onProgress, {
    requestId: request.requestId,
    processor: request.processor,
    stage,
    progressPercent: progressPercent(downloadedBytes, totalBytes),
    downloadedBytes,
    totalBytes,
    completedItems,
    totalItems,
    canCancel: false,
    canResume: stage === "cancelled" || stage === "error",
    canRetry: stage === "error",
    errorMessage,
  });
}

function beginInstall(request: ControlMapRuntimeInstallRequest) {
  if (activeInstalls.has(request.requestId)) {
    throw new Error("A Control Map runtime install with this request ID is already active.");
  }
  if (activeInstalls.size > 0) throw new Error("Another Control Map runtime install is already active.");
  const active: ActiveInstall = {
    processor: request.processor,
    cancelled: false,
    abortControllers: new Set(),
  };
  activeInstalls.set(request.requestId, active);
  return active;
}

async function installAtRoot(
  root: string,
  request: ControlMapRuntimeInstallRequest,
  active: ActiveInstall,
  onProgress: (progress: ControlMapRuntimeInstallProgress) => void
): Promise<ControlMapRuntimeInstallResult> {
  await mkdir(root, { recursive: true });
  const probe = await probeAtRoot(root, request.processor);
  if (probe.availability === "ready") {
    return {
      runtimeId: RUNTIME_MANIFEST.runtimeId,
      processor: request.processor,
      ready: true,
      installedArtifactIds: probe.installedArtifactIds,
      runtimeRoot: root,
    };
  }
  const estimate = RUNTIME_MANIFEST.featureInstallEstimates[request.processor];
  if (!estimate) throw new Error("Control Map install estimate is missing.");
  const requiredFreeBytes = Math.max(
    estimate.temporaryPeakInstalledBytesApprox ??
      estimate.postCleanupInstalledBytes + probe.requiredDownloadBytes,
    request.processor === "lineart"
      ? RUNTIME_MANIFEST.constraints.minimumFreeBytesForLineartConversion
      : 0
  );
  const disk = await statfs(root);
  const availableBytes = Number(disk.bavail) * Number(disk.bsize);
  if (!Number.isFinite(availableBytes) || availableBytes < requiredFreeBytes) {
    throw new Error(
      `Control Map runtime requires at least ${requiredFreeBytes} bytes of free disk space.`
    );
  }

  const installedState = await reconciledInstalledState(root);
  const installed = new Set(installedState.installedArtifactIds);
  const artifacts = artifactMap(RUNTIME_MANIFEST);
  const missing = requiredArtifactIds(request.processor).map((id) => {
    const artifact = artifacts.get(id);
    if (!artifact) throw new Error("Control Map runtime artifact is missing from the manifest.");
    return artifact;
  }).filter((artifact) => !installed.has(artifact.id));
  const totalBytes = missing.reduce((total, artifact) => total + artifact.bytes, 0);
  const downloads = path.join(root, DOWNLOADS_DIR_NAME);
  await mkdir(downloads, { recursive: true });
  const downloadedBytes = {
    value: (
      await Promise.all(missing.map((artifact) => cachedArtifactBytes(downloads, artifact)))
    ).reduce((total, value) => total + value, 0),
  };
  const totalItems = missing.length;
  publishProgress(onProgress, {
    requestId: request.requestId,
    processor: request.processor,
    stage: "preparing",
    progressPercent: progressPercent(downloadedBytes.value, totalBytes),
    downloadedBytes: downloadedBytes.value,
    totalBytes,
    completedItems: 0,
    totalItems,
    canCancel: true,
    canResume: downloadedBytes.value > 0,
    canRetry: false,
  });

  const startedAtMs = Date.now();
  const baselineDownloadedBytes = downloadedBytes.value;
  const downloadedPaths = new Map<string, string>();
  const completedItems = { value: 0 };
  const activeItems = new Set<string>();
  const proxyUrl = await resolveControlMapSystemProxyUrl();
  const failure = await runControlMapDownloadPool(
    missing,
    MAX_CONCURRENT_DOWNLOADS,
    () => active.cancelled,
    async (artifact) => {
      const context: DownloadProgressContext = {
        request,
        active,
        totalBytes,
        downloadedBytes,
        completedItems,
        activeItems,
        totalItems,
        startedAtMs,
        baselineDownloadedBytes,
        onProgress,
      };
      activeItems.add(artifact.fileName);
      emitDownloadProgress(context, artifact.fileName);
      try {
        const downloadedPath = await downloadArtifactWithFallback(
          downloads,
          artifact,
          context,
          proxyUrl
        );
        downloadedPaths.set(artifact.id, downloadedPath);
        completedItems.value += 1;
        activeItems.delete(artifact.fileName);
        emitDownloadProgress(
          context,
          activeItems.values().next().value ?? artifact.fileName
        );
      } catch (error) {
        activeItems.delete(artifact.fileName);
        throw error;
      }
    }
  );
  if (active.cancelled) {
    emitTerminalProgress(
      request,
      onProgress,
      "cancelled",
      downloadedBytes.value,
      totalBytes,
      completedItems.value,
      totalItems
    );
    throw new Error(CANCELLED_ERROR);
  }
  if (failure.hasError) {
    const message = controlMapRuntimeErrorMessage(failure.error);
    emitTerminalProgress(
      request,
      onProgress,
      "error",
      downloadedBytes.value,
      totalBytes,
      completedItems.value,
      totalItems,
      message
    );
    throw failure.error;
  }
  publishProgress(onProgress, {
    requestId: request.requestId,
    processor: request.processor,
    stage: "verifying",
    progressPercent: progressPercent(downloadedBytes.value, totalBytes),
    downloadedBytes: downloadedBytes.value,
    totalBytes,
    completedItems: completedItems.value,
    totalItems,
    canCancel: true,
    canResume: false,
    canRetry: false,
  });
  publishProgress(onProgress, {
    requestId: request.requestId,
    processor: request.processor,
    stage: "installing",
    progressPercent: 100,
    downloadedBytes: downloadedBytes.value,
    totalBytes,
    completedItems: totalItems,
    totalItems,
    canCancel: false,
    canResume: false,
    canRetry: false,
  });

  const base = RUNTIME_MANIFEST.bundles.base;
  if (!base) throw new Error("Control Map base runtime bundle is missing.");
  if (base.artifacts.some((id) => !installed.has(id))) {
    await installBaseRuntime(root, downloadedPaths);
  }
  if (request.processor === "lineart") {
    await installLineartModel(root, downloadedPaths);
  }
  for (const artifact of missing) {
    if (artifact.kind !== "model-onnx") continue;
    const source = downloadedPaths.get(artifact.id);
    if (!source) throw new Error("Downloaded Control Map model is missing.");
    await installModelArtifact(root, artifact, source);
  }
  if (!(await processorIsHealthy(root, request.processor))) {
    throw new Error("Control Map runtime health check failed after installation.");
  }

  const nextInstalled = new Set(installedState.installedArtifactIds);
  missing.forEach((artifact) => nextInstalled.add(artifact.id));
  const readyProcessors = new Set(installedState.readyProcessors);
  readyProcessors.add(request.processor);
  const installedArtifactIds = [...nextInstalled].sort();
  await writeInstalledState(root, {
    runtimeId: RUNTIME_MANIFEST.runtimeId,
    installedArtifactIds,
    readyProcessors: [...readyProcessors].sort(),
    updatedAtMs: Date.now(),
  });
  await Promise.all(
    missing.map(async (artifact) => {
      if (artifact.retention === "temporary-conversion") return;
      const filePath = downloadedPaths.get(artifact.id);
      if (filePath) await rm(filePath, { force: true }).catch(() => undefined);
    })
  );
  emitTerminalProgress(
    request,
    onProgress,
    "ready",
    totalBytes,
    totalBytes,
    totalItems,
    totalItems
  );
  return {
    runtimeId: RUNTIME_MANIFEST.runtimeId,
    processor: request.processor,
    ready: true,
    installedArtifactIds,
    runtimeRoot: root,
  };
}

export async function installLocalControlMapRuntime(
  requestInput: ControlMapRuntimeInstallRequest,
  onProgress: (progress: ControlMapRuntimeInstallProgress) => void,
  baseOverride?: string
) {
  const request = validateInstallRequest(requestInput);
  if (process.platform !== "win32" || process.arch !== "x64") {
    throw new Error("Local Control Map runtime currently requires Windows x64.");
  }
  const active = beginInstall(request);
  try {
    return await installAtRoot(
      resolveLocalControlMapRuntimeRoot(baseOverride),
      request,
      active,
      onProgress
    );
  } finally {
    activeInstalls.delete(request.requestId);
  }
}

export function cancelLocalControlMapRuntime(requestInput: ControlMapRuntimeInstallRequest) {
  const request = validateInstallRequest(requestInput);
  const active = activeInstalls.get(request.requestId);
  if (!active) return;
  if (active.processor !== request.processor) {
    throw new Error("Control Map install request does not match the processor.");
  }
  active.cancelled = true;
  abortActiveDownloads(active);
}

export function controlMapRuntimeErrorMessage(error: unknown) {
  if (error instanceof Error && error.message.trim()) return error.message.trim();
  return "Control Map runtime operation failed.";
}
