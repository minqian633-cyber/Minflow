type TauriInvoke = <T>(command: string, args?: Record<string, unknown>) => Promise<T>;

type DesktopMediaRefPayload = {
  mediaRef?: unknown;
  bytes?: unknown;
  mimeType?: unknown;
  sizeBytes?: unknown;
};

export type DesktopImageQuestionMediaFile = {
  mediaRef: string;
  bytes: Uint8Array;
  contentType: string;
  sizeBytes: number;
};

export function canUseDesktopImageQuestionMedia() {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

async function getTauriInvoke(): Promise<TauriInvoke> {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke;
}

function readPayloadString(value: unknown) {
  return typeof value === "string" && value.trim() ? value.trim() : "";
}

function toUint8Array(value: unknown) {
  if (value instanceof Uint8Array) return value;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (!Array.isArray(value)) return null;

  const bytes = new Uint8Array(value.length);
  for (let index = 0; index < value.length; index += 1) {
    const byte = value[index];
    if (typeof byte !== "number" || !Number.isInteger(byte) || byte < 0 || byte > 255) {
      return null;
    }
    bytes[index] = byte;
  }
  return bytes;
}

export async function readDesktopImageQuestionMediaRef(
  mediaRef: string
): Promise<DesktopImageQuestionMediaFile | null> {
  if (!canUseDesktopImageQuestionMedia()) return null;
  const normalizedMediaRef = mediaRef.trim().replace(/^\/+/, "");
  if (!/^(assets|history)\/(originals|thumbnails)\//.test(normalizedMediaRef)) return null;

  const invoke = await getTauriInvoke();
  const payload = await invoke<DesktopMediaRefPayload | null>("read_desktop_media_ref", {
    input: {
      mediaRef: normalizedMediaRef,
    },
  });
  if (!payload) return null;

  const bytes = toUint8Array(payload.bytes);
  const contentType = readPayloadString(payload.mimeType);
  const returnedMediaRef = readPayloadString(payload.mediaRef) || normalizedMediaRef;
  const sizeBytes =
    typeof payload.sizeBytes === "number" && Number.isFinite(payload.sizeBytes) && payload.sizeBytes >= 0
      ? payload.sizeBytes
      : bytes?.byteLength;

  if (!bytes || !contentType.startsWith("image/") || typeof sizeBytes !== "number") {
    return null;
  }

  return {
    mediaRef: returnedMediaRef,
    bytes,
    contentType,
    sizeBytes,
  };
}
