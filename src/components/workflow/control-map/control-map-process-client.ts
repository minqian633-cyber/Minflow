import {
  CONTROL_MAP_MAX_SOURCE_BYTES,
  CONTROL_MAP_PROCESS_COMMAND,
  parseControlMapProcessWireResult,
  type ControlMapProcessAdapter,
  type ControlMapProcessInput,
  type ControlMapProcessResult,
  type ControlMapProcessWireInput,
} from "./control-map-process-contract";
import { canUseDesktopControlMapRuntime } from "./control-map-runtime-client";

type TauriCoreApi = typeof import("@tauri-apps/api/core");

const WEB_PROCESS_ROUTE = "/api/control-map/process";

async function getTauriCore(): Promise<TauriCoreApi> {
  return import("@tauri-apps/api/core");
}

function validateSourceBlob(blob: Blob) {
  if (blob.size <= 0) throw new Error("Control Map source image is empty.");
  if (blob.size > CONTROL_MAP_MAX_SOURCE_BYTES) {
    throw new Error("Control Map source image exceeds the 64 MB limit.");
  }
}

function arrayBufferToBase64(buffer: ArrayBuffer) {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 32 * 1024;
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
  }
  return btoa(binary);
}

function base64ToBlob(value: string, mimeType: string) {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return new Blob([bytes], { type: mimeType });
}

async function readErrorResponse(response: Response) {
  const payload = (await response.json().catch(() => null)) as Record<string, unknown> | null;
  const message = payload?.error;
  return typeof message === "string" && message.trim()
    ? message.trim()
    : `Control Map processing failed: ${response.status}`;
}

function decodeHeader(response: Response, name: string) {
  const value = response.headers.get(name);
  if (!value) return "";
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

async function processWithDesktop(input: ControlMapProcessInput): Promise<ControlMapProcessResult> {
  validateSourceBlob(input.sourceBlob);
  const wireInput: ControlMapProcessWireInput = {
    processor: input.processor,
    sourceBase64: arrayBufferToBase64(await input.sourceBlob.arrayBuffer()),
    sourceFileName: input.sourceFileName,
    sourceMimeType: input.sourceBlob.type || undefined,
  };
  const { invoke } = await getTauriCore();
  const result = parseControlMapProcessWireResult(
    await invoke<unknown>(CONTROL_MAP_PROCESS_COMMAND, { input: wireInput })
  );
  return {
    processor: result.processor,
    blob: base64ToBlob(result.outputBase64, result.mimeType),
    width: result.width,
    height: result.height,
    mimeType: result.mimeType,
    fileName: result.fileName,
    runtimeName: result.runtimeName,
  };
}

async function processWithWeb(input: ControlMapProcessInput): Promise<ControlMapProcessResult> {
  validateSourceBlob(input.sourceBlob);
  const response = await fetch(WEB_PROCESS_ROUTE, {
    method: "POST",
    headers: {
      "Content-Type": input.sourceBlob.type || "application/octet-stream",
      "X-Control-Map-Processor": input.processor,
      "X-Control-Map-File-Name": encodeURIComponent(input.sourceFileName || "source-image"),
    },
    body: input.sourceBlob,
  });
  if (!response.ok) throw new Error(await readErrorResponse(response));
  const width = Number(response.headers.get("X-Control-Map-Width"));
  const height = Number(response.headers.get("X-Control-Map-Height"));
  const processor = response.headers.get("X-Control-Map-Processor");
  const mimeType = response.headers.get("Content-Type")?.split(";", 1)[0]?.trim() ?? "";
  if (
    processor !== input.processor ||
    !Number.isInteger(width) ||
    width <= 0 ||
    !Number.isInteger(height) ||
    height <= 0 ||
    mimeType !== "image/png"
  ) {
    throw new Error("Control Map processing returned invalid metadata.");
  }
  return {
    processor: input.processor,
    blob: await response.blob(),
    width,
    height,
    mimeType,
    fileName: decodeHeader(response, "X-Control-Map-File-Name") || "control-map.png",
    runtimeName:
      decodeHeader(response, "X-Control-Map-Runtime-Name") || "Minflow Control Map Runtime",
  };
}

export const controlMapProcessAdapter: ControlMapProcessAdapter = {
  process: (input) =>
    canUseDesktopControlMapRuntime() ? processWithDesktop(input) : processWithWeb(input),
};
