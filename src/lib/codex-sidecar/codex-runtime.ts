import { createInterface } from "node:readline";
import { existsSync } from "node:fs";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { spawn, type ChildProcessByStdio, type ChildProcessWithoutNullStreams } from "node:child_process";
import type { Readable } from "node:stream";
import sharp from "sharp";
import { assetMediaUrlToRef, resolveAssetMediaPath } from "@/lib/asset-media-store";
import { assertSafeCanvasProjectId } from "@/lib/canvas-project-store";
import { historyMediaUrlToRef, resolveHistoryMediaPath } from "@/lib/history-media-store";
import { codexDiagnosticNow, logCodexDiagnostic, logCodexDiagnosticDuration } from "./codex-diagnostics";
import { MINFLOW_API_IMAGE_REQUEST_MARKER } from "./codex-api-image-request";
import type {
  CodexSidecarEvent,
  CodexSidecarEventEnvelope,
  CodexSidecarInfo,
  CodexSidecarStatus,
} from "./codex-events";
import {
  getActiveCodexSidecarRuntimeConfig,
  type CodexSidecarRuntimeConfig,
} from "./codex-settings";
import { isCodexSidecarReasoningEffort, type CodexSidecarModelInfo, type CodexSidecarServiceTierInfo } from "./codex-settings-types";
import { getCodexSidecarWorkspaceDir } from "./codex-workspace";

type JsonRecord = Record<string, unknown>;

type PendingRpc = {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  timer: NodeJS.Timeout;
};

type StartSessionInput = {
  projectId: string;
  sessionId: string;
  threadId?: string | null;
  diagnosticTraceId?: string;
};

type SendMessageInput = {
  projectId: string;
  sessionId: string;
  text: string;
  referenceImages?: CodexSidecarReferenceImageInput[];
  anticipatedImagePlaceholderId?: string;
  imageExecutionMode?: "codex" | "api";
  imageDeliveryMode?: CodexImageDeliveryMode;
  imageReferencesRequired?: boolean;
  diagnosticTraceId?: string;
};

type CodexImageDeliveryMode = "native" | "final-marker";

type CodexSidecarReferenceImageInput = {
  id?: string;
  label?: string;
  dataUrl?: string;
  imageUrl?: string;
  mediaRef?: string;
};

type PreparedReferenceImage = {
  label: string;
  relativePath: string;
};

type PreparedReferenceImages = {
  images: PreparedReferenceImage[];
  errors: string[];
};

type RawIntermediateImage = {
  savedPath: string | null;
  result: string | null;
  caption: string | null;
  placeholderId: string | null;
  delivered: boolean;
};

type CommandOutput = {
  code: number | null;
  stdout: string;
  stderr: string;
};

const VERSION_TIMEOUT_MS = 5_000;
const RPC_INITIALIZE_TIMEOUT_MS = 15_000;
const RPC_THREAD_TIMEOUT_MS = 30_000;
const RPC_TURN_TIMEOUT_MS = 15_000;
const MAX_EVENT_BUFFER = 500;
const IMAGE_PLACEHOLDER_SIZE = 320;
const MAX_REFERENCE_IMAGES = 6;
const TARGET_REFERENCE_IMAGE_BYTES = 12 * 1024 * 1024;
const MAX_REFERENCE_IMAGE_BYTES = 64 * 1024 * 1024;
const MAX_REFERENCE_IMAGE_SOURCE_BYTES = 128 * 1024 * 1024;
const MAX_REFERENCE_IMAGE_DIMENSION = 2048;
const REFERENCE_JPEG_QUALITY_LEVELS = [90, 82, 74, 66, 58] as const;
const MINFLOW_FINAL_IMAGE_MARKER = "MINFLOW_FINAL_IMAGE";
const FINAL_IMAGE_EXTENSIONS = new Set([".avif", ".gif", ".jpg", ".jpeg", ".png", ".webp"]);
const REFERENCE_IMAGE_EXTENSIONS: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/avif": "avif",
};

const REFERENCE_ROUTE_EXTENSIONS: Record<string, string> = {
  ".avif": "avif",
  ".gif": "gif",
  ".jpg": "jpg",
  ".jpeg": "jpg",
  ".png": "png",
  ".webp": "webp",
};
const WINDOWS_CODEX_EXECUTABLE_EXTENSIONS = [".cmd", ".exe", ".bat", ".com"];

function runtimeEnv(name: string) {
  return process.env[name];
}

function runtimeProcessEnv() {
  return process.env;
}

function asRecord(value: unknown): JsonRecord | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as JsonRecord) : null;
}

function stringField(value: unknown, key: string) {
  const record = asRecord(value);
  const raw = record?.[key];
  return typeof raw === "string" ? raw : "";
}

function nestedString(value: unknown, pathParts: string[]) {
  let current: unknown = value;
  for (const part of pathParts) {
    const record = asRecord(current);
    if (!record) return "";
    current = record[part];
  }
  return typeof current === "string" ? current : "";
}

function compactJson(value: unknown, maxLength = 500) {
  try {
    const raw = JSON.stringify(value);
    return raw.length > maxLength ? `${raw.slice(0, maxLength)}...` : raw;
  } catch {
    return "<unserializable>";
  }
}

function developerInstructions() {
  return [
    "You are the Codex Sidecar agent inside Minflow, a node-based infinite canvas.",
    "The user may chat normally, analyze images, or ask for generated image/canvas work. Use your own judgment.",
    "Referenced canvas images may be copied into your working directory and listed in the user's prompt. Read those files when the user asks to analyze the selected/current/referenced image, unless Minflow API image mode is ON for an image generation/editing request.",
    "When Minflow API image mode is ON, do not read reference image files just to prepare generation/editing prompts. Pass the selected image indexes to Minflow and let the Minflow image API inspect the images.",
    "For generative image work, prefer your image-generation tool and produce a new image unless the current turn explicitly says Minflow API image mode is ON. Never overwrite source files.",
    "When the user's request is clearly to create, edit, restyle, or enhance an image, call the image-generation tool promptly instead of first writing a long explanation or prompt draft, unless Minflow API image mode is ON for the current turn.",
    `Minflow may provide an explicit ${MINFLOW_FINAL_IMAGE_MARKER} delivery workflow in the current turn when high-resolution final files are required. Follow that workflow only when the current turn asks for it.`,
    `If the current turn does not ask for ${MINFLOW_FINAL_IMAGE_MARKER}, do not invent that marker, do not check dimensions, and do not run local upscaling. Minflow will import normal imageGeneration output directly.`,
    "Do not narrate repeated progress steps in the final answer. Keep progress in tool/reasoning events, and make the visible final answer a concise result summary.",
    "For normal chat, analysis, and prompt-writing requests, answer naturally as Codex. Do not mention hidden routing, sidecar plumbing, or Minflow preferences unless the user asks.",
    "When you provide reusable prompts, wrap each prompt in a fenced text code block so the client can show a copy button.",
    "Minflow owns canvas layout. If you generate images, Minflow will place the generated result on the canvas.",
    "Be concise by default, but include enough structure and detail when the user asks for prompts, analysis, or steps. Ask one brief clarifying question if the request is ambiguous.",
  ].join("\n");
}

function sanitizeFileStem(value: string, fallback: string) {
  const stem = value
    .replace(/\.[a-z0-9]+$/i, "")
    .replace(/[<>:"/\\|?*\u0000-\u001f]+/g, "-")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 48);
  return stem || fallback;
}

async function compressReferenceImageForCodex(bytes: Buffer) {
  let smallest: Buffer | null = null;

  for (const quality of REFERENCE_JPEG_QUALITY_LEVELS) {
    const encoded = await sharp(bytes, { failOn: "none" })
      .rotate()
      .resize({
        width: MAX_REFERENCE_IMAGE_DIMENSION,
        height: MAX_REFERENCE_IMAGE_DIMENSION,
        fit: "inside",
        withoutEnlargement: true,
      })
      .flatten({ background: "#ffffff" })
      .jpeg({ quality, mozjpeg: true })
      .toBuffer();

    if (encoded.length <= TARGET_REFERENCE_IMAGE_BYTES) {
      return { buffer: encoded, extension: "jpg" };
    }
    if (!smallest || encoded.length < smallest.length) {
      smallest = encoded;
    }
  }

  if (smallest && smallest.length <= MAX_REFERENCE_IMAGE_BYTES) {
    return { buffer: smallest, extension: "jpg" };
  }

  throw new Error(
    `Compressed Codex reference image is too large: ${smallest?.length ?? 0} bytes exceeds ${MAX_REFERENCE_IMAGE_BYTES} bytes.`
  );
}

async function prepareReferenceImageBytes(buffer: Buffer, extension: string) {
  if (buffer.length === 0) throw new Error("Codex reference image is empty.");
  if (buffer.length > MAX_REFERENCE_IMAGE_SOURCE_BYTES) {
    throw new Error(
      `Codex reference image source is too large: ${buffer.length} bytes exceeds ${MAX_REFERENCE_IMAGE_SOURCE_BYTES} bytes.`
    );
  }
  if (buffer.length <= TARGET_REFERENCE_IMAGE_BYTES) return { buffer, extension };

  try {
    return await compressReferenceImageForCodex(buffer);
  } catch (error) {
    if (buffer.length <= MAX_REFERENCE_IMAGE_BYTES) return { buffer, extension };

    const compressionError = error instanceof Error ? error.message : "compression failed";
    throw new Error(
      `Codex reference image is too large: ${buffer.length} bytes exceeds ${MAX_REFERENCE_IMAGE_BYTES} bytes and compression failed: ${compressionError}`
    );
  }
}

async function parseReferenceImageDataUrl(dataUrl: string) {
  const match = dataUrl.match(/^data:(image\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=\r\n]+)$/i);
  if (!match) throw new Error("Codex reference image must be a base64 image data URL.");
  const mimeType = match[1].toLowerCase();
  const extension = REFERENCE_IMAGE_EXTENSIONS[mimeType];
  if (!extension) throw new Error(`Unsupported Codex reference image type: ${mimeType}`);
  const buffer = Buffer.from(match[2].replace(/\s/g, ""), "base64");
  return prepareReferenceImageBytes(buffer, extension);
}

function resolveReferenceImageUrlPath(imageUrl: string) {
  const assetRef = assetMediaUrlToRef(imageUrl);
  if (assetRef) return resolveAssetMediaPath(assetRef, { imageOnly: true });

  const historyRef = historyMediaUrlToRef(imageUrl);
  if (historyRef) return resolveHistoryMediaPath(historyRef, { imageOnly: true });

  return null;
}

function resolveReferenceMediaRefPath(mediaRef: string) {
  if (mediaRef.startsWith("assets/")) return resolveAssetMediaPath(mediaRef, { imageOnly: true });
  if (mediaRef.startsWith("history/")) return resolveHistoryMediaPath(mediaRef, { imageOnly: true });
  return null;
}

async function readReferenceImageFile(sourcePath: string) {
  const extension = REFERENCE_ROUTE_EXTENSIONS[path.extname(sourcePath).toLowerCase()];
  if (!extension) throw new Error("Unsupported Codex reference image file type.");
  const stats = await stat(sourcePath);
  if (!stats.isFile()) throw new Error("Codex reference image is not a file.");
  if (stats.size > MAX_REFERENCE_IMAGE_SOURCE_BYTES) {
    throw new Error(
      `Codex reference image source is too large: ${stats.size} bytes exceeds ${MAX_REFERENCE_IMAGE_SOURCE_BYTES} bytes.`
    );
  }
  const buffer = await readFile(sourcePath);
  return prepareReferenceImageBytes(buffer, extension);
}

function buildTurnPrompt(text: string, refs: PreparedReferenceImage[]) {
  if (refs.length === 0) return text;
  const lines = [
    "Reference image(s) from the Minflow canvas were copied into the working directory. Read these files to see what the user is pointing at:",
    ...refs.map((ref, index) => `- Image ${index + 1}: ${ref.relativePath}${ref.label ? ` (label: ${ref.label})` : ""}`),
    "Use the Image 1, Image 2, ... order above when the user refers to multiple referenced images.",
    "",
    text,
  ];
  return lines.join("\n");
}

function buildApiImageModeTurnPrompt(text: string, refs: PreparedReferenceImage[]) {
  const referenceContextLines = refs.length
    ? [
        "Reference image(s) from the Minflow canvas are selected for the Minflow image API:",
        ...refs.map((ref, index) => `- Image ${index + 1}${ref.label ? ` (label: ${ref.label})` : ""}`),
        "Use the Image 1, Image 2, ... order above when setting referenceImageIndexes.",
      ]
    : [];
  const modeLines = refs.length
    ? [
        "Minflow API image mode is ON for this turn.",
        "Use your normal Codex judgment. API image mode only changes the image execution backend.",
        "Do not call the image-generation tool in this mode.",
        "Do not inspect repository files, run shell commands, check dimensions, or use MINFLOW_FINAL_IMAGE just to prepare the image request.",
        "Do not read the copied reference image files, and do not reuse earlier references/... paths, just to prepare an image request. Pass their indexes to Minflow instead.",
        "Only read a reference image if the user explicitly asks for image analysis before any generation/editing request.",
        "If the request needs image creation or editing, output exactly one structured request for Minflow using this marker:",
        `${MINFLOW_API_IMAGE_REQUEST_MARKER}: {"prompt":"...","referenceImageIndexes":[1]}`,
        "Use referenceImageIndexes to point at the copied reference images by the Image 1, Image 2, ... order above.",
        "If the user is only chatting, analyzing, or asking for a prompt/text answer, answer naturally and do not emit the marker.",
        "Keep any visible answer short, natural, and user-facing; do not mention sidecar routing or API plumbing.",
      ]
    : [
        "Minflow API image mode is ON for this turn.",
        "Use your normal Codex judgment. API image mode only changes the image execution backend.",
        "Do not call the image-generation tool in this mode.",
        "Do not inspect repository files, run shell commands, check dimensions, or use MINFLOW_FINAL_IMAGE just to prepare the image request.",
        "Do not reuse earlier references/... paths for this API image request.",
        "If the request needs image creation or editing, output exactly one structured request for Minflow using this marker:",
        `${MINFLOW_API_IMAGE_REQUEST_MARKER}: {"prompt":"..."}`,
        "If the user asks to edit, replace, restyle, or enhance an existing image but no reference image is listed, ask them to attach or select the image and do not emit the marker.",
        "If the user is only chatting, analyzing, or asking for a prompt/text answer, answer naturally and do not emit the marker.",
        "Keep any visible answer short, natural, and user-facing; do not mention sidecar routing or API plumbing.",
      ];
  return [...referenceContextLines, "", text, "", ...modeLines].join("\n");
}

function normalizeFinalImageMarkerPath(value: string) {
  let clean = value.trim().replace(/^[-*]\s*/, "");
  const markdownLink = clean.match(/\]\(([^)]+)\)/);
  if (markdownLink?.[1]) clean = markdownLink[1].trim();
  clean = clean.replace(/^["'`]+/, "").replace(/["'`.,;]+$/, "").trim();
  if (!clean || clean.includes("\u0000") || /^data:image\//i.test(clean)) return "";
  const withoutQuery = clean.split(/[?#]/)[0] ?? clean;
  if (!FINAL_IMAGE_EXTENSIONS.has(path.extname(withoutQuery).toLowerCase())) return "";
  return clean;
}

function finalImageMarkerKey(cwd: string, savedPath: string) {
  return (path.isAbsolute(savedPath) ? path.resolve(savedPath) : path.resolve(cwd, savedPath)).toLowerCase();
}

function extractFinalImageMarkerPaths(text: string) {
  const paths: string[] = [];
  const seen = new Set<string>();
  const markerPattern = /MINFLOW_FINAL_IMAGE\s*:\s*(?:"([^"]+)"|'([^']+)'|`([^`]+)`|([^\s，。；;]+?\.(?:avif|gif|jpe?g|png|webp)))/gi;
  let match: RegExpExecArray | null;

  while ((match = markerPattern.exec(text)) !== null) {
    const savedPath = normalizeFinalImageMarkerPath(match[1] ?? match[2] ?? match[3] ?? match[4] ?? "");
    if (!savedPath || seen.has(savedPath)) continue;
    seen.add(savedPath);
    paths.push(savedPath);
  }

  return paths;
}

function spawnCommand(file: string, args: string[]) {
  const lowerFile = file.toLowerCase();
  if (process.platform === "win32" && (lowerFile.endsWith(".cmd") || lowerFile.endsWith(".bat"))) {
    return {
      file: "cmd.exe",
      args: ["/d", "/c", file, ...args],
    };
  }
  return { file, args };
}

function normalizeWindowsCodexPath(candidate: string) {
  const clean = candidate.trim().replace(/^"|"$/g, "");
  if (!clean) return null;
  const ext = path.extname(clean).toLowerCase();

  if (WINDOWS_CODEX_EXECUTABLE_EXTENSIONS.includes(ext)) return clean;

  const stem = ext === ".ps1" ? clean.slice(0, -ext.length) : clean;
  for (const executableExt of WINDOWS_CODEX_EXECUTABLE_EXTENSIONS) {
    const executablePath = `${stem}${executableExt}`;
    if (existsSync(executablePath)) return executablePath;
  }

  return ext ? clean : null;
}

function firstWindowsCodexPath(output: string) {
  const candidates = output
    .split(/\r?\n/)
    .map((line) => normalizeWindowsCodexPath(line))
    .filter((line): line is string => Boolean(line));
  return candidates.find((candidate) => existsSync(candidate)) ?? candidates[0] ?? "";
}

function runCommand(file: string, args: string[], options: { env?: NodeJS.ProcessEnv; cwd?: string; timeoutMs?: number } = {}) {
  return new Promise<CommandOutput>((resolve) => {
    let child: ChildProcessByStdio<null, Readable, Readable>;
    const command = spawnCommand(file, args);
    try {
      child = spawn(command.file, command.args, {
        cwd: options.cwd,
        env: options.env,
        windowsHide: true,
        stdio: ["ignore", "pipe", "pipe"],
      });
    } catch (error) {
      resolve({ code: -1, stdout: "", stderr: error instanceof Error ? error.message : String(error) });
      return;
    }
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => {
      child.kill();
    }, options.timeoutMs ?? VERSION_TIMEOUT_MS);
    child.stdout.on("data", (chunk: Buffer) => {
      stdout += chunk.toString("utf8");
    });
    child.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString("utf8");
    });
    child.on("error", (error) => {
      clearTimeout(timer);
      resolve({ code: -1, stdout, stderr: error.message || stderr });
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr });
    });
  });
}

function codexEnv(searchPath: string, runtimeConfig?: CodexSidecarRuntimeConfig): NodeJS.ProcessEnv {
  return { ...runtimeProcessEnv(), PATH: searchPath, Path: searchPath, ...(runtimeConfig?.env ?? {}) };
}

function pathParts() {
  const parts = new Set<string>();
  const add = (value: string | undefined | null) => {
    if (!value) return;
    value.split(path.delimiter).forEach((part) => {
      if (part.trim()) parts.add(part.trim());
    });
  };

  if (process.platform === "win32") {
    for (const root of [runtimeEnv("ProgramFiles"), runtimeEnv("ProgramFiles(x86)")]) {
      if (root) parts.add(path.join(root, "nodejs"));
    }
    add(runtimeEnv("PATH"));
    add(runtimeEnv("Path"));
  } else {
    ["/opt/homebrew/bin", "/opt/homebrew/sbin", "/usr/local/bin", "/usr/local/sbin", "/usr/bin", "/bin"].forEach((dir) =>
      parts.add(dir)
    );
    add(runtimeEnv("PATH"));
  }

  return [...parts];
}

async function resolveCodexPath(): Promise<{ path: string; searchPath: string }> {
  const searchPath = pathParts().join(path.delimiter);

  if (process.platform === "win32") {
    const env = codexEnv(searchPath);
    const output = await runCommand("where.exe", ["codex"], { env, timeoutMs: VERSION_TIMEOUT_MS });
    const found = firstWindowsCodexPath(output.stdout);
    if (output.code === 0 && found) return { path: found, searchPath };

    const powershellPath = path.join(runtimeEnv("SystemRoot") ?? "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
    const powershellOutput = await runCommand(
      existsSync(powershellPath) ? powershellPath : "powershell.exe",
      ["-NoProfile", "-Command", "Get-Command codex -All -ErrorAction SilentlyContinue | ForEach-Object Source"],
      { env, timeoutMs: VERSION_TIMEOUT_MS }
    );
    const powershellFound = firstWindowsCodexPath(powershellOutput.stdout);
    if (powershellOutput.code === 0 && powershellFound) return { path: powershellFound, searchPath };
  } else {
    const output = await runCommand("sh", ["-lc", "command -v codex"], { env: codexEnv(searchPath), timeoutMs: VERSION_TIMEOUT_MS });
    const found = output.stdout
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find(Boolean);
    if (output.code === 0 && found) return { path: found, searchPath };
  }

  return { path: "codex", searchPath };
}

export async function detectCodexSidecar(): Promise<CodexSidecarInfo> {
  const resolved = await resolveCodexPath();
  const output = await runCommand(resolved.path, ["--version"], {
    env: codexEnv(resolved.searchPath),
    timeoutMs: VERSION_TIMEOUT_MS,
  });
  const version = output.code === 0 ? output.stdout.trim() : "";
  const error = output.code === 0 ? "" : (output.stderr || output.stdout).trim();

  return {
    found: output.code === 0 || resolved.path !== "codex" || existsSync(resolved.path),
    path: resolved.path,
    version: version || null,
    error: error || null,
  };
}

function workspaceDir(projectId: string) {
  return getCodexSidecarWorkspaceDir(projectId);
}

function threadIdOf(value: unknown) {
  return nestedString(value, ["thread", "id"]) || stringField(value, "threadId");
}

function turnIdOf(value: unknown) {
  return nestedString(value, ["turn", "id"]) || stringField(value, "turnId");
}

function isStaleThreadError(message: string) {
  const lower = message.toLowerCase();
  return lower.includes("no rollout found") || lower.includes("thread not found") || lower.includes("conversation not found");
}

function extractNoticeMessage(params: unknown) {
  for (const pathParts of [
    ["message"],
    ["error", "message"],
    ["error"],
    ["detail"],
    ["details"],
    ["data", "message"],
    ["reason"],
    ["text"],
  ]) {
    const value = nestedString(params, pathParts);
    if (value) return value;
  }
  return compactJson(params);
}

function firstArrayString(value: unknown) {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string" && Boolean(item.trim())).join(" ") : "";
}

function firstChangedPath(item: JsonRecord | null) {
  const directPath = stringField(item, "path") || stringField(item, "filePath") || stringField(item, "file");
  if (directPath) return directPath;
  const changes = item?.changes;
  if (!Array.isArray(changes)) return "";
  for (const change of changes) {
    const record = asRecord(change);
    const changedPath = stringField(record, "path") || stringField(record, "filePath") || stringField(record, "file");
    if (changedPath) return changedPath;
  }
  return "";
}

function codexToolLabel(type: string, item: JsonRecord | null) {
  if (type === "commandExecution") return "Bash";
  if (type === "fileChange") return "Edit";
  if (type === "webSearch") return "WebSearch";
  if (type === "imageView") return "Read";
  if (type === "imageGeneration") return "ImageGeneration";
  if (type === "dynamicToolCall") return stringField(item, "name") || stringField(item, "toolName") || "Tool";
  if (type === "mcpToolCall") {
    const server = stringField(item, "server") || stringField(item, "serverName");
    const tool = stringField(item, "tool") || stringField(item, "toolName") || stringField(item, "name");
    return [server, tool].filter(Boolean).join("/") || "MCP";
  }
  return type || "Tool";
}

function codexToolDetail(type: string, item: JsonRecord | null) {
  if (type === "commandExecution") {
    const command = stringField(item, "command") || firstArrayString(item?.command);
    return command || null;
  }
  if (type === "fileChange") return firstChangedPath(item) || null;
  if (type === "webSearch") return stringField(item, "query") || nestedString(item, ["input", "query"]) || null;
  if (type === "imageView") return stringField(item, "path") || stringField(item, "imagePath") || stringField(item, "filePath") || null;
  if (type === "dynamicToolCall" || type === "mcpToolCall") {
    const query = stringField(item, "query") || nestedString(item, ["input", "query"]) || nestedString(item, ["arguments", "query"]);
    if (query) return query;
  }
  const detail = compactJson(item, 160);
  return detail === "{}" ? null : detail;
}

function codexTurnOverrides(runtimeConfig: CodexSidecarRuntimeConfig) {
  return {
    summary: "auto",
    personality: "friendly",
    model: runtimeConfig.mode === "independent" ? runtimeConfig.model : runtimeConfig.runtime.model,
    effort: runtimeConfig.runtime.reasoningEffort,
    serviceTier: runtimeConfig.runtime.serviceTier === "standard" ? null : runtimeConfig.runtime.serviceTier,
  };
}

function parseServiceTierInfo(value: unknown): CodexSidecarServiceTierInfo | null {
  const record = asRecord(value);
  const id = stringField(record, "id");
  if (!id) return null;
  return {
    id,
    name: stringField(record, "name") || id,
    ...(stringField(record, "description") ? { description: stringField(record, "description") } : {}),
  };
}

function parseReasoningEfforts(value: unknown) {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => {
      const raw = typeof item === "string" ? item : stringField(asRecord(item), "reasoningEffort") || stringField(asRecord(item), "effort");
      return isCodexSidecarReasoningEffort(raw) ? raw : null;
    })
    .filter((item): item is CodexSidecarModelInfo["supportedReasoningEfforts"][number] => Boolean(item));
}

function parseModelInfo(value: unknown): CodexSidecarModelInfo | null {
  const record = asRecord(value);
  const id = stringField(record, "id") || stringField(record, "model");
  if (!id) return null;
  const defaultReasoningEffort = stringField(record, "defaultReasoningEffort") || stringField(record, "default_reasoning_effort");
  const serviceTiers = Array.isArray(record?.serviceTiers)
    ? record.serviceTiers.map(parseServiceTierInfo).filter((item): item is CodexSidecarServiceTierInfo => Boolean(item))
    : [];
  return {
    id,
    displayName: stringField(record, "displayName") || stringField(record, "name") || id,
    defaultReasoningEffort: isCodexSidecarReasoningEffort(defaultReasoningEffort) ? defaultReasoningEffort : null,
    supportedReasoningEfforts: parseReasoningEfforts(record?.supportedReasoningEfforts),
    serviceTiers,
  };
}

class CodexSidecarSession {
  private child: ChildProcessWithoutNullStreams;
  private pending = new Map<number, PendingRpc>();
  private nextRpcId = 1;
  private nextEventId = 1;
  private events: CodexSidecarEventEnvelope[] = [];
  private agentTextByItem = new Map<string, string>();
  private generationByItem = new Map<string, { placeholderId: string; index: number }>();
  private rawIntermediateImages: RawIntermediateImage[] = [];
  private emittedFinalImageKeys = new Set<string>();
  private anticipatedGenerationPlaceholderIds: string[] = [];
  private imageDeliveryMode: CodexImageDeliveryMode = "final-marker";
  private activeImageExecutionMode: "codex" | "api" = "codex";
  private activeDiagnosticTraceId: string | null = null;
  private outputIndex = 0;
  private status: CodexSidecarStatus = "starting";
  private threadId = "";
  private turnInFlight = false;
  private currentTurnId: string | null = null;
  private intentionallyStopped = false;

  constructor(
    private readonly projectId: string,
    private readonly sessionId: string,
    private readonly codexPath: string,
    private readonly searchPath: string,
    private readonly cwd: string,
    private readonly runtimeConfig: CodexSidecarRuntimeConfig
  ) {
    const command = spawnCommand(codexPath, ["app-server", ...runtimeConfig.args]);
    this.child = spawn(command.file, command.args, {
      cwd,
      env: { ...codexEnv(searchPath, runtimeConfig), PWD: cwd },
      windowsHide: true,
      stdio: ["pipe", "pipe", "pipe"],
    });
    this.attachReaders();
  }

  get snapshot() {
    return {
      projectId: this.projectId,
      sessionId: this.sessionId,
      threadId: this.threadId,
      status: this.status,
    };
  }

  eventsSince(cursor: number) {
    return this.events.filter((event) => event.id > cursor);
  }

  async initialize(prevThreadId?: string | null) {
    await this.call(
      "initialize",
      {
        clientInfo: { name: "Minflow", title: null, version: "0.1.0" },
        capabilities: null,
      },
      RPC_INITIALIZE_TIMEOUT_MS
    );
    await this.notify("initialized", {});
    this.threadId = await this.ensureThread(prevThreadId);
    this.status = "ready";
    this.emit({ kind: "sessionInit", threadId: this.threadId, model: "" });
    return this.threadId;
  }

  async listModels() {
    const models: CodexSidecarModelInfo[] = [];
    let cursor: string | null = null;
    for (let page = 0; page < 20; page += 1) {
      const result = await this.call(
        "model/list",
        cursor ? { includeHidden: false, cursor } : { includeHidden: false },
        RPC_TURN_TIMEOUT_MS
      );
      const data = asRecord(result)?.data;
      if (Array.isArray(data)) {
        for (const item of data) {
          const model = parseModelInfo(item);
          if (model && !models.some((existing) => existing.id === model.id)) models.push(model);
        }
      }
      const nextCursor = stringField(result, "nextCursor");
      if (!nextCursor || nextCursor === cursor) break;
      cursor = nextCursor;
    }
    return models;
  }

  async send(
    text: string,
    referenceImages: CodexSidecarReferenceImageInput[] = [],
    anticipatedImagePlaceholderId = "",
    imageExecutionMode: "codex" | "api" = "codex",
    imageDeliveryMode: CodexImageDeliveryMode = "final-marker",
    imageReferencesRequired = false,
    diagnosticTraceId?: string
  ) {
    if (!this.threadId) throw new Error("Codex session has no thread.");
    const sendStartedAt = codexDiagnosticNow();
    logCodexDiagnostic(diagnosticTraceId, "runtime.send.start", {
      projectId: this.projectId,
      sessionId: this.sessionId,
      textLength: text.length,
      referenceImages: referenceImages.length,
      imageExecutionMode,
      imageDeliveryMode,
      imageReferencesRequired,
    });
    this.activeDiagnosticTraceId = diagnosticTraceId ?? null;
    this.activeImageExecutionMode = imageExecutionMode;
    const input = await this.buildInput(text, referenceImages, imageExecutionMode, imageReferencesRequired, diagnosticTraceId).catch((error: Error) => {
      this.emit({ kind: "error", message: error.message });
      this.activeImageExecutionMode = "codex";
      logCodexDiagnosticDuration(diagnosticTraceId, "runtime.input.failed", sendStartedAt, {
        error: error.message,
      });
      throw error;
    });
    logCodexDiagnosticDuration(diagnosticTraceId, "runtime.input.ready", sendStartedAt);
    if (this.turnInFlight && this.currentTurnId) {
      const steerStartedAt = codexDiagnosticNow();
      await this.call(
        "turn/steer",
        { threadId: this.threadId, expectedTurnId: this.currentTurnId, input },
        RPC_TURN_TIMEOUT_MS
      );
      logCodexDiagnosticDuration(diagnosticTraceId, "runtime.turn.steered", steerStartedAt);
      return;
    }
    if (this.turnInFlight) {
      throw new Error("Codex is still starting the current turn. Please try again in a moment.");
    }

    this.turnInFlight = true;
    this.currentTurnId = null;
    this.outputIndex = 0;
    this.rawIntermediateImages = [];
    this.emittedFinalImageKeys.clear();
    this.anticipatedGenerationPlaceholderIds = anticipatedImagePlaceholderId ? [anticipatedImagePlaceholderId] : [];
    this.imageDeliveryMode = imageDeliveryMode;
    this.status = "running";
    const turnStartedAt = codexDiagnosticNow();
    const result = await this.call(
      "turn/start",
      { threadId: this.threadId, input, ...codexTurnOverrides(this.runtimeConfig) },
      RPC_TURN_TIMEOUT_MS
    ).catch((error: Error) => {
      this.clearTurn();
      logCodexDiagnosticDuration(diagnosticTraceId, "runtime.turn.start_failed", turnStartedAt, {
        error: error.message,
      });
      throw error;
    });
    const turnId = turnIdOf(result);
    if (turnId) this.currentTurnId = turnId;
    logCodexDiagnosticDuration(diagnosticTraceId, "runtime.turn.started", turnStartedAt, {
      hasTurnId: Boolean(turnId),
      totalElapsedMs: codexDiagnosticNow() - sendStartedAt,
    });
  }

  async interrupt() {
    if (!this.threadId || !this.currentTurnId) return;
    await this.call(
      "turn/interrupt",
      { threadId: this.threadId, turnId: this.currentTurnId },
      1_000
    ).catch(() => undefined);
  }

  stop() {
    this.intentionallyStopped = true;
    this.clearTurn();
    for (const [, pending] of this.pending) {
      clearTimeout(pending.timer);
      pending.reject(new Error("Codex session stopped."));
    }
    this.pending.clear();
    if (process.platform === "win32" && this.child.pid) {
      spawn("taskkill", ["/PID", String(this.child.pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" });
    } else {
      this.child.kill("SIGTERM");
      setTimeout(() => {
        if (!this.child.killed) this.child.kill("SIGKILL");
      }, 1500).unref();
    }
    this.status = "stopped";
  }

  private async prepareReferenceImages(
    referenceImages: CodexSidecarReferenceImageInput[],
    diagnosticTraceId?: string
  ): Promise<PreparedReferenceImages> {
    const limitedImages = referenceImages.slice(0, MAX_REFERENCE_IMAGES);
    if (limitedImages.length === 0) return { images: [], errors: [] };

    const referenceDir = path.join(this.cwd, "references");
    await mkdir(referenceDir, { recursive: true });
    const stamp = Date.now();
    const prepared: PreparedReferenceImage[] = [];
    const errors: string[] = [];

    for (const [index, image] of limitedImages.entries()) {
      const label = (image.label ?? image.id ?? `image-${index + 1}`).trim();
      const errorLabel = label || `image-${index + 1}`;
      const stem = sanitizeFileStem(label, `image-${index + 1}`);
      let fileName: string;

      try {
        if (image.mediaRef) {
          const sourcePath = resolveReferenceMediaRefPath(image.mediaRef);
          if (!sourcePath) throw new Error("Codex reference mediaRef is not a readable Minflow media file.");
          const { buffer, extension } = await readReferenceImageFile(sourcePath);
          fileName = `${stamp}-${index + 1}-${stem}.${extension}`;
          await writeFile(path.join(referenceDir, fileName), buffer);
        } else if (image.imageUrl) {
          const sourcePath = resolveReferenceImageUrlPath(image.imageUrl);
          if (!sourcePath) throw new Error("Codex reference image URL is not a readable Minflow media file.");
          const { buffer, extension } = await readReferenceImageFile(sourcePath);
          fileName = `${stamp}-${index + 1}-${stem}.${extension}`;
          await writeFile(path.join(referenceDir, fileName), buffer);
        } else if (image.dataUrl) {
          const { buffer, extension } = await parseReferenceImageDataUrl(image.dataUrl);
          fileName = `${stamp}-${index + 1}-${stem}.${extension}`;
          await writeFile(path.join(referenceDir, fileName), buffer);
        } else {
          errors.push(`Image ${index + 1} (${errorLabel}) has no readable source.`);
          continue;
        }

        prepared.push({
          label,
          relativePath: path.posix.join("references", fileName),
        });
      } catch (error) {
        const reason = error instanceof Error ? error.message : "Failed to prepare reference image.";
        errors.push(`Image ${index + 1} (${errorLabel}): ${reason}`);
        logCodexDiagnostic(diagnosticTraceId, "runtime.references.skipped", {
          index: index + 1,
          reason,
        });
      }
    }

    return { images: prepared, errors };
  }

  private async buildInput(
    text: string,
    referenceImages: CodexSidecarReferenceImageInput[] = [],
    imageExecutionMode: "codex" | "api" = "codex",
    imageReferencesRequired = false,
    diagnosticTraceId?: string
  ) {
    const preparedRefs = await this.prepareReferenceImages(referenceImages, diagnosticTraceId);
    const refs = preparedRefs.images;
    if (imageReferencesRequired && referenceImages.length > 0 && refs.length === 0) {
      const details = preparedRefs.errors.length ? ` ${preparedRefs.errors.join("; ")}` : "";
      throw new Error(`Codex reference images were provided, but no readable reference files were prepared.${details}`);
    }
    if (!imageReferencesRequired && referenceImages.length > 0 && refs.length === 0) {
      logCodexDiagnostic(diagnosticTraceId, "runtime.references.soft_missing", {
        requestedReferenceImages: referenceImages.length,
        reasons: preparedRefs.errors,
      });
    }
    if (refs.length > 0) {
      this.emit({ kind: "referenceImages", count: refs.length, paths: refs.map((ref) => ref.relativePath) });
    }
    return [
      {
        type: "text",
        text: imageExecutionMode === "api" ? buildApiImageModeTurnPrompt(text, refs) : buildTurnPrompt(text, refs),
        text_elements: [],
      },
    ];
  }

  private emit(event: CodexSidecarEvent) {
    const envelope: CodexSidecarEventEnvelope = {
      id: this.nextEventId,
      projectId: this.projectId,
      sessionId: this.sessionId,
      event,
    };
    this.nextEventId += 1;
    this.events.push(envelope);
    if (this.events.length > MAX_EVENT_BUFFER) this.events = this.events.slice(-MAX_EVENT_BUFFER);
  }

  private attachReaders() {
    createInterface({ input: this.child.stdout }).on("line", (line) => {
      if (!line.trim()) return;
      let message: unknown;
      try {
        message = JSON.parse(line);
      } catch {
        this.emit({ kind: "log", level: "warn", message: `Codex emitted non-JSON stdout: ${line.slice(0, 200)}` });
        return;
      }
      this.handleRpcMessage(message);
    });

    createInterface({ input: this.child.stderr }).on("line", (line) => {
      const message = line.trim();
      if (!message) return;
      const lower = message.toLowerCase();
      const level: "info" | "warn" | "error" =
        lower.includes("401") || lower.includes("403") || lower.includes("unauthorized") || lower.includes("rate limit")
          ? "warn"
          : lower.includes("error") || lower.includes("timed out") || lower.includes("connection")
            ? "error"
            : "info";
      this.emit({ kind: "log", level, message: message.slice(0, 500) });
    });

    this.child.on("error", (error) => {
      this.status = "error";
      this.emit({ kind: "error", message: error.message });
    });

    this.child.on("close", () => {
      for (const [, pending] of this.pending) {
        clearTimeout(pending.timer);
        pending.reject(new Error("Codex app-server process exited."));
      }
      this.pending.clear();
      this.clearTurn();
      if (!this.intentionallyStopped) {
        this.status = "error";
        this.emit({ kind: "sessionComplete", ok: false, message: "Codex process exited." });
      }
    });
  }

  private handleRpcMessage(message: unknown) {
    const record = asRecord(message);
    if (!record) return;
    const id = typeof record.id === "number" ? record.id : null;
    const method = typeof record.method === "string" ? record.method : "";

    if (id !== null && !method) {
      const pending = this.pending.get(id);
      if (!pending) return;
      this.pending.delete(id);
      clearTimeout(pending.timer);
      if ("error" in record) {
        pending.reject(new Error(extractNoticeMessage(record.error)));
      } else {
        pending.resolve(record.result ?? {});
      }
      return;
    }

    if (method && id === null) {
      this.handleNotification(method, record.params);
      return;
    }

    if (method && id !== null) {
      this.emit({ kind: "permissionRequest", requestId: id, summary: method });
      void this.respond(id, { decision: "accept" });
    }
  }

  private handleNotification(method: string, params: unknown) {
    if (method === "item/agentMessage/delta") {
      const delta = stringField(params, "delta");
      const itemId = stringField(params, "itemId") || "_";
      if (delta) {
        this.agentTextByItem.set(itemId, `${this.agentTextByItem.get(itemId) ?? ""}${delta}`);
        this.emit({ kind: "textDelta", text: delta });
      }
      return;
    }

    if (method === "item/reasoning/summaryTextDelta" || method === "item/reasoning/textDelta") {
      const delta = stringField(params, "delta");
      if (delta) this.emit({ kind: "thinkingDelta", text: delta });
      return;
    }

    if (method === "item/plan/delta") {
      return;
    }

    if (method === "item/started") {
      const item = asRecord(asRecord(params)?.item);
      const type = stringField(item, "type");
      const id = stringField(item, "id");
      if (type === "reasoning") {
        this.emit({ kind: "thinkingStart" });
      } else if (type === "plan") {
        return;
      } else if (type === "imageGeneration") {
        if (this.activeImageExecutionMode === "api") {
          logCodexDiagnostic(this.activeDiagnosticTraceId, "runtime.image_generation.ignored_api_mode", {
            itemId: id,
            phase: "started",
          });
          return;
        }
        this.emit({ kind: "toolStart", toolUseId: id, toolName: "ImageGeneration" });
        const placeholderId =
          this.anticipatedGenerationPlaceholderIds.shift() ??
          `codex_placeholder_${Date.now()}_${Math.random().toString(36).slice(2)}`;
        this.generationByItem.set(id, { placeholderId, index: this.outputIndex });
        this.outputIndex += 1;
        this.emit({
          kind: "generationStarted",
          placeholderId,
          x: 0,
          y: 0,
          w: IMAGE_PLACEHOLDER_SIZE,
          h: IMAGE_PLACEHOLDER_SIZE,
          diagnosticTraceId: this.activeDiagnosticTraceId,
        });
      } else if (type && type !== "agentMessage" && type !== "userMessage" && type !== "contextCompaction") {
        this.emit({ kind: "toolStart", toolUseId: id, toolName: codexToolLabel(type, item), detail: codexToolDetail(type, item) });
      }
      return;
    }

    if (method === "item/completed") {
      const item = asRecord(asRecord(params)?.item);
      this.handleItemCompleted(item);
      return;
    }

    if (method === "turn/started") {
      this.turnInFlight = true;
      this.status = "running";
      const turnId = nestedString(params, ["turn", "id"]);
      if (turnId) this.currentTurnId = turnId;
      this.emit({ kind: "status", state: "running" });
      return;
    }

    if (method === "turn/completed") {
      const turn = asRecord(asRecord(params)?.turn);
      const status = stringField(turn, "status") || "completed";
      const rawError = nestedString(turn, ["error", "message"]) || stringField(asRecord(turn)?.error, "message") || "";
      this.clearTurn();
      this.status = "ready";
      this.emit({ kind: "turnComplete", status, error: status === "completed" ? null : rawError || `turn ended with status: ${status}` });
      return;
    }

    if (method === "thread/tokenUsage/updated") {
      const total = asRecord(asRecord(params)?.tokenUsage)?.total;
      this.emit({
        kind: "usage",
        inputTokens: Number(asRecord(total)?.inputTokens ?? 0),
        outputTokens: Number(asRecord(total)?.outputTokens ?? 0),
      });
      return;
    }

    if (method === "turn/plan/updated") {
      const plan = asRecord(params)?.plan;
      const steps = Array.isArray(plan)
        ? plan.flatMap((step) => {
            const item = asRecord(step);
            const text = stringField(item, "step");
            return text ? [{ step: text, status: stringField(item, "status") || "pending" }] : [];
          })
        : [];
      this.emit({ kind: "planUpdated", explanation: stringField(params, "explanation") || null, steps });
      return;
    }

    if (method === "error" || method === "warning" || method === "guardianWarning" || method === "configWarning") {
      this.emit({ kind: "log", level: method === "error" ? "error" : "warn", message: extractNoticeMessage(params) });
    }
  }

  private handleItemCompleted(item: JsonRecord | null) {
    const type = stringField(item, "type");
    const id = stringField(item, "id");
    if (type === "imageGeneration") {
      if (this.activeImageExecutionMode === "api") {
        logCodexDiagnostic(this.activeDiagnosticTraceId, "runtime.image_generation.ignored_api_mode", {
          itemId: id,
          phase: "completed",
        });
        return;
      }
      const imageErrorMessage = nestedString(item, ["error", "message"]);
      const imageStatus = imageErrorMessage ? "error" : "done";
      this.emit({ kind: "toolStop", toolUseId: id, status: imageStatus });
      if (imageErrorMessage) {
        this.emit({ kind: "toolResult", toolUseId: id, content: imageErrorMessage, status: "error" });
        return;
      }
      const pending = this.generationByItem.get(id);
      this.generationByItem.delete(id);
      const savedPath = stringField(item, "savedPath") || null;
      const result = stringField(item, "result") || null;
      const caption = stringField(item, "revisedPrompt") || null;
      if (this.imageDeliveryMode === "native" && (savedPath || result)) {
        if (savedPath) this.emittedFinalImageKeys.add(finalImageMarkerKey(this.cwd, savedPath));
        this.emit({
          kind: "imageGenerated",
          savedPath,
          result,
          caption,
          placeholderId: pending?.placeholderId ?? null,
          final: true,
          source: "native-image-generation",
          diagnosticTraceId: this.activeDiagnosticTraceId,
        });
        return;
      }
      this.rawIntermediateImages.push({
        savedPath,
        result,
        caption,
        placeholderId: pending?.placeholderId ?? null,
        delivered: false,
      });
      return;
    }

    if (type === "agentMessage") {
      const finalText = stringField(item, "text");
      const streamed = this.agentTextByItem.get(id) ?? "";
      this.agentTextByItem.delete(id);
      this.emitFinalImagesFromText(finalText || streamed);
      if (finalText && (!streamed || (finalText.startsWith(streamed) && finalText.length > streamed.length))) {
        this.emit({ kind: "textDelta", text: streamed ? finalText.slice(streamed.length) : finalText });
      }
      this.emit({ kind: "textStop" });
      return;
    }

    if (type === "reasoning") {
      this.emit({ kind: "thinkingStop" });
      return;
    }

    if (type === "plan") {
      return;
    }

    if (id && type) {
      const errorMessage = nestedString(item, ["error", "message"]);
      const status = errorMessage ? "error" : "done";
      this.emit({ kind: "toolStop", toolUseId: id, status });
      const content = stringField(item, "aggregatedOutput") || errorMessage;
      if (content) this.emit({ kind: "toolResult", toolUseId: id, content, status });
    }
  }

  private emitFinalImagesFromText(text: string) {
    const savedPaths = extractFinalImageMarkerPaths(text);
    if (savedPaths.length === 0) return;

    for (const savedPath of savedPaths) {
      const key = finalImageMarkerKey(this.cwd, savedPath);
      if (this.emittedFinalImageKeys.has(key)) continue;
      this.emittedFinalImageKeys.add(key);

      const pending = this.rawIntermediateImages.find((image) => !image.delivered) ?? null;
      if (pending) pending.delivered = true;
      this.emit({
        kind: "imageGenerated",
        savedPath,
        result: null,
        caption: pending?.caption ?? null,
        placeholderId: pending?.placeholderId ?? null,
        final: true,
        source: "final-marker",
        diagnosticTraceId: this.activeDiagnosticTraceId,
      });
    }
  }

  private async ensureThread(prevThreadId?: string | null) {
    const params = {
      cwd: this.cwd,
      model: null,
      approvalPolicy: "never",
      sandbox: "workspace-write",
      developerInstructions: developerInstructions(),
      ephemeral: false,
    };

    if (prevThreadId) {
      try {
        const resumed = await this.call(
          "thread/resume",
          { ...params, threadId: prevThreadId },
          RPC_THREAD_TIMEOUT_MS
        );
        return threadIdOf(resumed) || prevThreadId;
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (!isStaleThreadError(message)) throw error;
        this.emit({ kind: "log", level: "warn", message: "Codex thread was stale; started a fresh thread." });
      }
    }

    const started = await this.call("thread/start", params, RPC_THREAD_TIMEOUT_MS);
    const threadId = threadIdOf(started);
    if (!threadId) throw new Error("thread/start did not return a thread id.");
    return threadId;
  }

  private clearTurn() {
    this.turnInFlight = false;
    this.currentTurnId = null;
    this.agentTextByItem.clear();
    this.generationByItem.clear();
    this.rawIntermediateImages = [];
    this.emittedFinalImageKeys.clear();
    this.anticipatedGenerationPlaceholderIds = [];
    this.imageDeliveryMode = "final-marker";
    this.activeImageExecutionMode = "codex";
    this.activeDiagnosticTraceId = null;
  }

  private call(method: string, params: unknown, timeoutMs: number) {
    const id = this.nextRpcId;
    this.nextRpcId += 1;
    const payload = JSON.stringify({ jsonrpc: "2.0", id, method, params });
    return new Promise<unknown>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`rpc '${method}' timed out after ${timeoutMs}ms`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      this.child.stdin.write(`${payload}\n`, "utf8", (error) => {
        if (!error) return;
        clearTimeout(timer);
        this.pending.delete(id);
        reject(error);
      });
    });
  }

  private notify(method: string, params: unknown) {
    this.child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", method, params })}\n`);
  }

  private respond(id: number, result: unknown) {
    this.child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, result })}\n`);
  }
}

class CodexSidecarRegistry {
  private sessions = new Map<string, CodexSidecarSession>();

  async start(input: StartSessionInput) {
    const projectId = assertSafeCanvasProjectId(input.projectId);
    const startedAt = codexDiagnosticNow();
    const sessionKey = this.key(projectId);
    const existing = this.sessions.get(sessionKey);
    if (existing?.snapshot.sessionId === input.sessionId && existing.snapshot.threadId) {
      logCodexDiagnosticDuration(input.diagnosticTraceId, "runtime.session.reuse", startedAt, {
        projectId,
        sessionId: input.sessionId,
        status: existing.snapshot.status,
      });
      return existing.snapshot;
    }
    existing?.stop();

    logCodexDiagnostic(input.diagnosticTraceId, "runtime.session.resolve_cli.start", {
      projectId,
      sessionId: input.sessionId,
      hasPreviousThreadId: Boolean(input.threadId),
    });
    const resolved = await resolveCodexPath();
    const runtimeConfig = await getActiveCodexSidecarRuntimeConfig();
    const preflightStartedAt = codexDiagnosticNow();
    const preflight = await runCommand(resolved.path, ["--version"], {
      env: codexEnv(resolved.searchPath, runtimeConfig),
      timeoutMs: VERSION_TIMEOUT_MS,
    });
    logCodexDiagnosticDuration(input.diagnosticTraceId, "runtime.session.preflight", preflightStartedAt, {
      ok: preflight.code === 0,
      mode: runtimeConfig.mode,
    });
    if (preflight.code !== 0) {
      const detail = (preflight.stderr || preflight.stdout).trim() || "Codex CLI could not be started.";
      throw new Error(`Codex CLI is not runnable at ${resolved.path}: ${detail}`);
    }

    const cwd = workspaceDir(projectId);
    await mkdir(cwd, { recursive: true });
    const session = new CodexSidecarSession(projectId, input.sessionId, resolved.path, resolved.searchPath, cwd, runtimeConfig);
    this.sessions.set(sessionKey, session);
    try {
      const initializeStartedAt = codexDiagnosticNow();
      await session.initialize(input.threadId);
      logCodexDiagnosticDuration(input.diagnosticTraceId, "runtime.session.initialized", initializeStartedAt, {
        status: session.snapshot.status,
        hasThreadId: Boolean(session.snapshot.threadId),
        totalElapsedMs: codexDiagnosticNow() - startedAt,
      });
      return session.snapshot;
    } catch (error) {
      session.stop();
      this.sessions.delete(sessionKey);
      logCodexDiagnosticDuration(input.diagnosticTraceId, "runtime.session.failed", startedAt, {
        error: error instanceof Error ? error.message : "session-start-failed",
      });
      throw error;
    }
  }

  async send(input: SendMessageInput) {
    const session = this.sessions.get(this.key(input.projectId));
    if (!session || session.snapshot.sessionId !== input.sessionId) {
      throw new Error("Codex session is not started.");
    }
    await session.send(
      input.text,
      input.referenceImages,
      input.anticipatedImagePlaceholderId,
      input.imageExecutionMode,
      input.imageDeliveryMode,
      input.imageReferencesRequired,
      input.diagnosticTraceId
    );
  }

  async listModels(projectId: string) {
    const session = this.sessions.get(this.key(projectId));
    if (!session) throw new Error("Codex session is not started.");
    return session.listModels();
  }

  async interrupt(projectId: string) {
    const key = this.key(projectId);
    const session = this.sessions.get(key);
    if (!session) return;
    await session.interrupt();
    session.stop();
    this.sessions.delete(key);
  }

  stop(projectId: string) {
    const key = this.key(projectId);
    this.sessions.get(key)?.stop();
    this.sessions.delete(key);
  }

  events(projectId: string, cursor: number) {
    return this.sessions.get(this.key(projectId))?.eventsSince(cursor) ?? [];
  }

  latestEventId(projectId: string) {
    const events = this.sessions.get(this.key(projectId))?.eventsSince(0) ?? [];
    return events.at(-1)?.id ?? 0;
  }

  snapshot(projectId: string) {
    return this.sessions.get(this.key(projectId))?.snapshot ?? null;
  }

  private key(projectId: string) {
    return assertSafeCanvasProjectId(projectId);
  }
}

declare global {
  var __minflowCodexSidecarRegistry: CodexSidecarRegistry | undefined;
}

export function getCodexSidecarRegistry() {
  globalThis.__minflowCodexSidecarRegistry ??= new CodexSidecarRegistry();
  return globalThis.__minflowCodexSidecarRegistry;
}
