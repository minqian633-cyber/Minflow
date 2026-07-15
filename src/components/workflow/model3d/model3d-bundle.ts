import JSZip from "jszip";

import {
  MODEL3D_BUNDLE_FILES_PREFIX,
  MODEL3D_BUNDLE_MANIFEST_PATH,
  MODEL3D_BUNDLE_VERSION,
  Model3DError,
  type CreateModel3DBundleOptions,
  type CreateModel3DBundleResult,
  type Model3DBundleData,
  type Model3DBundleLimits,
  type Model3DBundleManifest,
  type Model3DBundleManifestFile,
  type Model3DInputData,
  type Model3DInputFile,
  type Model3DSourceFormat,
  type ReadModel3DBundleOptions,
} from "./model3d-types";
import {
  getModel3DPathBaseName,
  getModel3DSourceFormat,
  inferModel3DMimeType,
  normalizeModel3DBundlePath,
  resolveModel3DBundleLimits,
} from "./model3d-paths";
import { inspectModel3DBundle } from "./model3d-security";

interface NormalizedModel3DInputFile {
  bytes: Uint8Array;
  mimeType: string;
  path: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function normalizeMimeType(value: string, path: string): string {
  const candidate = value.trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9!#$&^_.+-]*\/[a-z0-9][a-z0-9!#$&^_.+-]*$/i.test(candidate)) {
    throw new Model3DError("invalid_bundle", "Model file MIME type is invalid.", { path });
  }
  return candidate;
}

function normalizeOriginalFileName(value: string, limits: Model3DBundleLimits): string {
  return normalizeModel3DBundlePath(getModel3DPathBaseName(value), limits);
}

async function toUint8Array(data: Model3DInputData): Promise<Uint8Array> {
  if (data instanceof Uint8Array) {
    return Uint8Array.from(data);
  }
  if (data instanceof ArrayBuffer) {
    return new Uint8Array(data.slice(0));
  }
  return new Uint8Array(await data.arrayBuffer());
}

function assertPositiveLimit(value: number, name: string): void {
  if (!Number.isFinite(value) || value <= 0) {
    throw new Model3DError("invalid_bundle", `Model bundle limit ${name} must be positive.`);
  }
}

function validateLimits(limits: Model3DBundleLimits): void {
  for (const [name, value] of Object.entries(limits)) {
    assertPositiveLimit(value, name);
  }
}

function getZipEntryDeclaredSize(entry: JSZip.JSZipObject): number | null {
  const internalData: unknown = Reflect.get(entry, "_data");
  if (!isRecord(internalData)) {
    return null;
  }
  const uncompressedSize = internalData.uncompressedSize;
  return typeof uncompressedSize === "number" && Number.isFinite(uncompressedSize)
    ? uncompressedSize
    : null;
}

function getZipEntryOriginalName(entry: JSZip.JSZipObject): string {
  const unsafeOriginalName: unknown = Reflect.get(entry, "unsafeOriginalName");
  return typeof unsafeOriginalName === "string" ? unsafeOriginalName : entry.name;
}

function shouldIgnoreSourceArchiveEntry(path: string): boolean {
  const normalized = path.replace(/\\/g, "/");
  const baseName = getModel3DPathBaseName(normalized).toLowerCase();
  return (
    normalized.startsWith("__MACOSX/") ||
    baseName === ".ds_store" ||
    baseName === "thumbs.db"
  );
}

function assertArchiveInputSize(bytes: Uint8Array, limits: Model3DBundleLimits): void {
  if (bytes.byteLength > limits.maxArchiveBytes) {
    throw new Model3DError("archive_too_large", "Model archive exceeds the compressed size limit.", {
      bytes: bytes.byteLength,
      limit: limits.maxArchiveBytes,
    });
  }
}

function assertFileCount(count: number, limits: Model3DBundleLimits): void {
  if (count > limits.maxFileCount) {
    throw new Model3DError("file_count_exceeded", "Model bundle contains too many files.", {
      count,
      limit: limits.maxFileCount,
    });
  }
}

function assertExtractedSize(size: number, limits: Model3DBundleLimits): void {
  if (size > limits.maxExtractedBytes) {
    throw new Model3DError(
      "extracted_data_too_large",
      "Model bundle exceeds the extracted size limit.",
      { bytes: size, limit: limits.maxExtractedBytes }
    );
  }
}

function parseManifestFile(value: unknown): Model3DBundleManifestFile {
  if (!isRecord(value)) {
    throw new Model3DError("malformed_manifest", "Model bundle file entry is invalid.");
  }
  if (
    typeof value.path !== "string" ||
    typeof value.mimeType !== "string" ||
    value.mimeType.length === 0 ||
    value.mimeType.length > 255 ||
    typeof value.size !== "number" ||
    !Number.isSafeInteger(value.size) ||
    value.size < 0
  ) {
    throw new Model3DError("malformed_manifest", "Model bundle file metadata is invalid.");
  }
  return {
    mimeType: normalizeMimeType(value.mimeType, value.path),
    path: value.path,
    size: value.size,
  };
}

function isSourceFormat(value: unknown): value is Model3DSourceFormat {
  return value === "glb" || value === "gltf" || value === "fbx" || value === "obj";
}

function parseManifest(value: unknown, limits: Model3DBundleLimits): Model3DBundleManifest {
  if (!isRecord(value)) {
    throw new Model3DError("malformed_manifest", "Model bundle manifest must be an object.");
  }
  if (
    value.bundleVersion !== MODEL3D_BUNDLE_VERSION ||
    typeof value.createdAt !== "string" ||
    Number.isNaN(Date.parse(value.createdAt)) ||
    !Array.isArray(value.files) ||
    typeof value.mainFile !== "string" ||
    typeof value.originalFileName !== "string" ||
    value.originalFileName.length === 0 ||
    !isSourceFormat(value.sourceFormat)
  ) {
    throw new Model3DError("malformed_manifest", "Model bundle manifest fields are invalid.");
  }

  assertFileCount(value.files.length, limits);
  const files = value.files.map(parseManifestFile);
  const normalizedFiles = new Set<string>();
  for (const file of files) {
    const normalizedPath = normalizeModel3DBundlePath(file.path, limits);
    if (normalizedPath !== file.path) {
      throw new Model3DError("malformed_manifest", "Model manifest paths must be normalized.", {
        path: file.path,
      });
    }
    const portablePath = normalizedPath.toLocaleLowerCase("en-US");
    if (normalizedFiles.has(portablePath)) {
      throw new Model3DError("duplicate_file", "Model manifest contains duplicate file paths.", {
        path: file.path,
      });
    }
    normalizedFiles.add(portablePath);
  }

  const mainFile = normalizeModel3DBundlePath(value.mainFile, limits);
  if (mainFile !== value.mainFile || !files.some((file) => file.path === mainFile)) {
    throw new Model3DError("missing_main_file", "Model manifest main file is missing.", {
      path: value.mainFile,
    });
  }
  if (getModel3DSourceFormat(mainFile) !== value.sourceFormat) {
    throw new Model3DError("malformed_manifest", "Model manifest format does not match its main file.");
  }

  return {
    bundleVersion: MODEL3D_BUNDLE_VERSION,
    createdAt: value.createdAt,
    files,
    mainFile,
    originalFileName: normalizeOriginalFileName(value.originalFileName, limits),
    sourceFormat: value.sourceFormat,
  };
}

function resolveMainFile(
  files: readonly NormalizedModel3DInputFile[],
  requestedMainFile: string | undefined,
  limits: Model3DBundleLimits
): { mainFile: string; sourceFormat: Model3DSourceFormat } {
  if (requestedMainFile) {
    const mainFile = normalizeModel3DBundlePath(requestedMainFile, limits);
    if (!files.some((file) => file.path === mainFile)) {
      throw new Model3DError("missing_main_file", "Requested model main file is missing.", {
        path: mainFile,
      });
    }
    const sourceFormat = getModel3DSourceFormat(mainFile);
    if (!sourceFormat) {
      throw new Model3DError("unsupported_format", "Requested model main file is unsupported.", {
        path: mainFile,
      });
    }
    return { mainFile, sourceFormat };
  }

  const candidates = files.flatMap((file) => {
    const format = getModel3DSourceFormat(file.path);
    return format ? [{ path: file.path, sourceFormat: format }] : [];
  });
  if (candidates.length === 0) {
    throw new Model3DError("missing_main_file", "No FBX, OBJ, GLB, or GLTF main file was found.");
  }
  if (candidates.length > 1) {
    throw new Model3DError(
      "invalid_main_file",
      "Model package contains multiple possible main files; one must be selected.",
      { candidates: candidates.length }
    );
  }
  const candidate = candidates[0];
  if (!candidate) {
    throw new Model3DError("missing_main_file", "Model main file could not be selected.");
  }
  return { mainFile: candidate.path, sourceFormat: candidate.sourceFormat };
}

async function normalizeInputFiles(
  inputFiles: readonly Model3DInputFile[],
  limits: Model3DBundleLimits
): Promise<NormalizedModel3DInputFile[]> {
  assertFileCount(inputFiles.length, limits);
  const portablePaths = new Set<string>();
  const normalizedFiles: NormalizedModel3DInputFile[] = [];
  let totalBytes = 0;

  for (const inputFile of inputFiles) {
    const path = normalizeModel3DBundlePath(inputFile.path, limits);
    const portablePath = path.toLocaleLowerCase("en-US");
    if (portablePaths.has(portablePath)) {
      throw new Model3DError("duplicate_file", "Model package contains duplicate file paths.", {
        path,
      });
    }
    portablePaths.add(portablePath);

    const bytes = await toUint8Array(inputFile.data);
    totalBytes += bytes.byteLength;
    assertExtractedSize(totalBytes, limits);
    normalizedFiles.push({
      bytes,
      mimeType: normalizeMimeType(inputFile.mimeType || inferModel3DMimeType(path), path),
      path,
    });
  }

  return normalizedFiles;
}

function createBundleData(
  files: readonly NormalizedModel3DInputFile[],
  options: CreateModel3DBundleOptions,
  limits: Model3DBundleLimits
): Model3DBundleData {
  const { mainFile, sourceFormat } = resolveMainFile(files, options.mainFile, limits);
  const createdAt = options.createdAt ?? new Date().toISOString();
  if (Number.isNaN(Date.parse(createdAt))) {
    throw new Model3DError("invalid_bundle", "Model bundle creation time is invalid.");
  }

  const manifestFiles = files.map<Model3DBundleManifestFile>((file) => ({
    mimeType: file.mimeType,
    path: file.path,
    size: file.bytes.byteLength,
  }));
  const manifest: Model3DBundleManifest = {
    bundleVersion: MODEL3D_BUNDLE_VERSION,
    createdAt,
    files: manifestFiles,
    mainFile,
    originalFileName: normalizeOriginalFileName(options.originalFileName ?? mainFile, limits),
    sourceFormat,
  };
  const fileMap = new Map(files.map((file) => [file.path, file.bytes]));
  const bundleData: Model3DBundleData = { files: fileMap, manifest };
  inspectModel3DBundle(bundleData, limits);
  return bundleData;
}

export async function createModel3DBundle(
  inputFiles: readonly Model3DInputFile[],
  options: CreateModel3DBundleOptions = {}
): Promise<CreateModel3DBundleResult> {
  const limits = resolveModel3DBundleLimits(options.limits);
  validateLimits(limits);
  const files = await normalizeInputFiles(inputFiles, limits);
  const bundleData = createBundleData(files, options, limits);
  const zip = new JSZip();

  zip.file(MODEL3D_BUNDLE_MANIFEST_PATH, JSON.stringify(bundleData.manifest, null, 2));
  for (const [path, bytes] of bundleData.files) {
    zip.file(`${MODEL3D_BUNDLE_FILES_PREFIX}${path}`, bytes);
  }

  const bytes = await zip.generateAsync({
    compression: "DEFLATE",
    compressionOptions: { level: 6 },
    type: "uint8array",
  });
  assertArchiveInputSize(bytes, limits);

  return {
    ...bundleData,
    bytes,
    shouldWarnAboutSize: bytes.byteLength > limits.warningArchiveBytes,
  };
}

async function loadZip(data: Model3DInputData, limits: Model3DBundleLimits): Promise<JSZip> {
  const bytes = await toUint8Array(data);
  assertArchiveInputSize(bytes, limits);
  try {
    return await JSZip.loadAsync(bytes, { checkCRC32: true, createFolders: false });
  } catch {
    throw new Model3DError("invalid_bundle", "Model archive cannot be opened or failed CRC validation.");
  }
}

function getSafeZipFileEntries(zip: JSZip, limits: Model3DBundleLimits): JSZip.JSZipObject[] {
  const entries = Object.values(zip.files).filter((entry) => !entry.dir);
  assertFileCount(entries.length, { ...limits, maxFileCount: limits.maxFileCount + 1 });

  let declaredTotal = 0;
  for (const entry of entries) {
    normalizeModel3DBundlePath(getZipEntryOriginalName(entry), limits);
    const declaredSize = getZipEntryDeclaredSize(entry);
    if (declaredSize === null) {
      throw new Model3DError("invalid_bundle", "Model archive is missing file size metadata.");
    }
    declaredTotal += declaredSize;
    assertExtractedSize(declaredTotal, limits);
  }
  return entries;
}

export async function readModel3DBundle(
  data: Model3DInputData,
  options: ReadModel3DBundleOptions = {}
): Promise<Model3DBundleData> {
  const limits = resolveModel3DBundleLimits(options.limits);
  validateLimits(limits);
  const zip = await loadZip(data, limits);
  const entries = getSafeZipFileEntries(zip, limits);
  const manifestEntry = zip.file(MODEL3D_BUNDLE_MANIFEST_PATH);
  if (!manifestEntry) {
    throw new Model3DError("malformed_manifest", "Model bundle manifest is missing.");
  }
  const manifestDeclaredSize = getZipEntryDeclaredSize(manifestEntry);
  if (manifestDeclaredSize === null || manifestDeclaredSize > limits.maxManifestBytes) {
    throw new Model3DError("malformed_manifest", "Model bundle manifest is too large.");
  }

  let manifestValue: unknown;
  try {
    manifestValue = JSON.parse(await manifestEntry.async("string"));
  } catch {
    throw new Model3DError("malformed_manifest", "Model bundle manifest cannot be parsed.");
  }
  const manifest = parseManifest(manifestValue, limits);
  const manifestFiles = new Map(manifest.files.map((file) => [file.path, file]));
  const files = new Map<string, Uint8Array>();
  let extractedBytes = 0;

  for (const entry of entries) {
    if (entry.name === MODEL3D_BUNDLE_MANIFEST_PATH) {
      continue;
    }
    if (!entry.name.startsWith(MODEL3D_BUNDLE_FILES_PREFIX)) {
      throw new Model3DError("invalid_bundle", "Model bundle contains an unexpected root file.", {
        path: entry.name,
      });
    }
    const path = normalizeModel3DBundlePath(
      entry.name.slice(MODEL3D_BUNDLE_FILES_PREFIX.length),
      limits
    );
    const metadata = manifestFiles.get(path);
    if (!metadata) {
      throw new Model3DError("malformed_manifest", "Model bundle contains an unlisted file.", {
        path,
      });
    }
    const bytes = await entry.async("uint8array");
    extractedBytes += bytes.byteLength;
    assertExtractedSize(extractedBytes, limits);
    if (bytes.byteLength !== metadata.size) {
      throw new Model3DError("invalid_bundle", "Model file size does not match its manifest.", {
        path,
      });
    }
    files.set(path, bytes);
  }

  if (files.size !== manifest.files.length) {
    throw new Model3DError("malformed_manifest", "Model bundle is missing one or more listed files.");
  }
  const bundleData: Model3DBundleData = { files, manifest };
  inspectModel3DBundle(bundleData, limits);
  return bundleData;
}

export async function createModel3DBundleFromZip(
  data: Model3DInputData,
  options: CreateModel3DBundleOptions = {}
): Promise<CreateModel3DBundleResult> {
  const limits = resolveModel3DBundleLimits(options.limits);
  validateLimits(limits);
  const zip = await loadZip(data, limits);
  const entries = getSafeZipFileEntries(zip, limits).filter(
    (entry) => !shouldIgnoreSourceArchiveEntry(getZipEntryOriginalName(entry))
  );
  assertFileCount(entries.length, limits);

  const inputFiles: Model3DInputFile[] = [];
  let extractedBytes = 0;
  for (const entry of entries) {
    const path = normalizeModel3DBundlePath(getZipEntryOriginalName(entry), limits);
    const bytes = await entry.async("uint8array");
    extractedBytes += bytes.byteLength;
    assertExtractedSize(extractedBytes, limits);
    inputFiles.push({
      data: bytes,
      mimeType: inferModel3DMimeType(path),
      path,
    });
  }

  return createModel3DBundle(inputFiles, options);
}
