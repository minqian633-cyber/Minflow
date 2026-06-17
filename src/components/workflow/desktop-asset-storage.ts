type TauriCoreApi = typeof import("@tauri-apps/api/core");

type DesktopImageSourcePayload = {
  filePath?: string;
  mediaRef?: string;
  mimeType?: string;
  sizeBytes?: number;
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
