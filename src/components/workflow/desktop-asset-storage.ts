type TauriCoreApi = typeof import("@tauri-apps/api/core");

type DesktopImageSourcePayload = {
  filePath?: string;
  mediaRef?: string;
  mimeType?: string;
  sizeBytes?: number;
};

type DesktopResolvedMediaRefPayload = {
  mediaRef?: string;
  filePath?: string;
};

export type DesktopStableImageSourceResult = {
  imageUrl: string;
  mimeType?: string;
  sizeBytes?: number;
  mediaRef?: string;
  previewUrl?: string;
  thumbnailUrl?: string;
};

export function canUseDesktopAssetStorage() {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

async function getTauriCore(): Promise<TauriCoreApi> {
  return import("@tauri-apps/api/core");
}

function readPayloadString(value: unknown) {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function readPayloadNumber(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : undefined;
}

export function isDesktopMediaRef(value?: string | null) {
  if (!value) return false;
  const normalized = value.replace(/^\/+/, "");
  return /^(assets|history)\/(originals|thumbnails)\//.test(normalized);
}

export async function resolveDesktopMediaRefUrls(mediaRefs: readonly string[]) {
  const urls = new Map<string, string>();
  const refs = Array.from(new Set(mediaRefs.filter(isDesktopMediaRef)));
  if (refs.length === 0 || !canUseDesktopAssetStorage()) return urls;

  const { convertFileSrc, invoke } = await getTauriCore();
  const resolved = await invoke<DesktopResolvedMediaRefPayload[]>("resolve_desktop_media_refs", {
    input: { mediaRefs: refs },
  });

  for (const item of resolved) {
    const mediaRef = readPayloadString(item.mediaRef);
    const filePath = readPayloadString(item.filePath);
    if (mediaRef && filePath) urls.set(mediaRef, convertFileSrc(filePath));
  }

  return urls;
}

async function storeDesktopMedia(
  command: "store_desktop_asset_media" | "store_desktop_image_source",
  blob: Blob,
  fileName: string,
  mimeType: string
): Promise<DesktopStableImageSourceResult> {
  const { convertFileSrc, invoke } = await getTauriCore();
  const bytes = Array.from(new Uint8Array(await blob.arrayBuffer()));
  const payload = await invoke<DesktopImageSourcePayload>(command, {
    input: {
      bytes,
      fileName,
      mimeType,
    },
  });

  const filePath = readPayloadString(payload.filePath);
  const imageUrl = filePath ? convertFileSrc(filePath) : "";
  if (!imageUrl) {
    throw new Error("desktop-image-source-missing-file-path");
  }

  return {
    imageUrl,
    mediaRef: readPayloadString(payload.mediaRef),
    mimeType: readPayloadString(payload.mimeType),
    sizeBytes: readPayloadNumber(payload.sizeBytes),
    previewUrl: imageUrl,
    thumbnailUrl: imageUrl,
  };
}

export async function storeDesktopWorkflowImageSource(
  blob: Blob,
  fileName: string,
  mimeType: string
): Promise<DesktopStableImageSourceResult> {
  return storeDesktopMedia("store_desktop_image_source", blob, fileName, mimeType);
}

export async function storeDesktopAssetMedia(
  blob: Blob,
  fileName: string,
  mimeType: string
): Promise<DesktopStableImageSourceResult> {
  return storeDesktopMedia("store_desktop_asset_media", blob, fileName, mimeType);
}

export async function storeDesktopAssetMediaFromUrl(
  imageUrl: string,
  fileName: string,
  mimeType?: string
): Promise<DesktopStableImageSourceResult> {
  const { convertFileSrc, invoke } = await getTauriCore();
  const payload = await invoke<DesktopImageSourcePayload>("store_desktop_asset_media_from_url", {
    input: {
      imageUrl,
      fileName,
      mimeType,
    },
  });

  const filePath = readPayloadString(payload.filePath);
  const storedImageUrl = filePath ? convertFileSrc(filePath) : "";
  if (!storedImageUrl) {
    throw new Error("desktop-image-source-missing-file-path");
  }

  return {
    imageUrl: storedImageUrl,
    mediaRef: readPayloadString(payload.mediaRef),
    mimeType: readPayloadString(payload.mimeType),
    sizeBytes: readPayloadNumber(payload.sizeBytes),
    previewUrl: storedImageUrl,
    thumbnailUrl: storedImageUrl,
  };
}
