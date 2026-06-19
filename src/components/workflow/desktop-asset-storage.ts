type TauriCoreApi = typeof import("@tauri-apps/api/core");
type TauriInvoke = TauriCoreApi["invoke"];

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

type DesktopMediaRefFilePayload = {
  mediaRef?: string;
  bytes?: unknown;
  mimeType?: string;
  sizeBytes?: number;
};

type DesktopDownloadPayload = {
  fileName?: string;
  filePath?: string;
  sizeBytes?: number;
};

type DesktopDisplayUrlOptions = {
  trackObjectUrl?: (url: string) => string;
  verifyImageLoad?: boolean;
  allowBlobFallback?: boolean;
  preferBlobUrl?: boolean;
};

export type DesktopStableImageSourceResult = {
  imageUrl: string;
  mimeType?: string;
  sizeBytes?: number;
  mediaRef?: string;
  previewUrl?: string;
  thumbnailUrl?: string;
};

export type DesktopDownloadResult = {
  fileName: string;
  filePath: string;
  sizeBytes?: number;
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

function readPayloadBytes(value: unknown) {
  if (!Array.isArray(value)) return null;
  const bytes = value.map((item) => (typeof item === "number" && Number.isInteger(item) ? item : -1));
  if (bytes.some((item) => item < 0 || item > 255)) return null;

  return new Uint8Array(bytes);
}

export function isDesktopMediaRef(value?: string | null) {
  if (!value) return false;
  const normalized = value.replace(/^\/+/, "");
  return /^(assets|history)\/(originals|thumbnails)\//.test(normalized);
}

function shouldVerifyImageLoad(options: DesktopDisplayUrlOptions) {
  return options.verifyImageLoad !== false && typeof Image !== "undefined";
}

async function canLoadImageUrl(url: string, timeoutMs = 1500) {
  if (!shouldVerifyImageLoad({})) return true;

  return await new Promise<boolean>((resolve) => {
    const image = new Image();
    const timer = window.setTimeout(() => {
      cleanup();
      resolve(false);
    }, timeoutMs);

    function cleanup() {
      window.clearTimeout(timer);
      image.onload = null;
      image.onerror = null;
    }

    image.onload = () => {
      cleanup();
      resolve(image.naturalWidth > 0 && image.naturalHeight > 0);
    };
    image.onerror = () => {
      cleanup();
      resolve(false);
    };
    image.src = url;
  });
}

async function readDesktopMediaRefObjectUrl(
  invoke: TauriInvoke,
  mediaRef: string,
  options: DesktopDisplayUrlOptions
) {
  const payload = await invoke<DesktopMediaRefFilePayload | null>("read_desktop_media_ref", {
    input: { mediaRef },
  });
  const bytes = readPayloadBytes(payload?.bytes);
  if (!bytes?.length) return "";

  const mimeType = readPayloadString(payload?.mimeType) ?? "application/octet-stream";
  const blob = new Blob([bytes], { type: mimeType });
  const objectUrl = URL.createObjectURL(blob);

  return options.trackObjectUrl ? options.trackObjectUrl(objectUrl) : objectUrl;
}

async function createDesktopDisplayUrl(
  input: {
    invoke: TauriInvoke;
    convertFileSrc: TauriCoreApi["convertFileSrc"];
    filePath?: string;
    mediaRef?: string;
  },
  options: DesktopDisplayUrlOptions = {}
) {
  if (input.mediaRef && options.preferBlobUrl && options.allowBlobFallback !== false) {
    const objectUrl = await readDesktopMediaRefObjectUrl(input.invoke, input.mediaRef, options).catch(() => "");
    if (objectUrl) return objectUrl;
  }

  const assetUrl = input.filePath ? input.convertFileSrc(input.filePath) : "";
  if (assetUrl && (!shouldVerifyImageLoad(options) || (await canLoadImageUrl(assetUrl)))) {
    return assetUrl;
  }

  if (input.mediaRef && options.allowBlobFallback !== false) {
    const objectUrl = await readDesktopMediaRefObjectUrl(input.invoke, input.mediaRef, options).catch(() => "");
    if (objectUrl) return objectUrl;
  }

  return assetUrl;
}

export async function resolveDesktopAssetDisplayUrl(
  input: {
    filePath?: string;
    mediaRef?: string;
  },
  options: DesktopDisplayUrlOptions = {}
) {
  if (!canUseDesktopAssetStorage()) return "";

  const { convertFileSrc, invoke } = await getTauriCore();
  return createDesktopDisplayUrl(
    {
      invoke,
      convertFileSrc,
      filePath: input.filePath,
      mediaRef: input.mediaRef,
    },
    options
  );
}

export async function resolveDesktopMediaRefUrls(
  mediaRefs: readonly string[],
  options: DesktopDisplayUrlOptions = {}
) {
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
    if (mediaRef && filePath) {
      const displayUrl = await createDesktopDisplayUrl({ invoke, convertFileSrc, filePath, mediaRef }, options);
      if (displayUrl) urls.set(mediaRef, displayUrl);
    }
  }

  return urls;
}

async function storeDesktopMedia(
  command: "store_desktop_asset_media" | "store_desktop_image_source",
  blob: Blob,
  fileName: string,
  mimeType: string,
  options: DesktopDisplayUrlOptions = {}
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
  const mediaRef = readPayloadString(payload.mediaRef);
  const imageUrl = await createDesktopDisplayUrl({ invoke, convertFileSrc, filePath, mediaRef }, options);
  if (!imageUrl) {
    throw new Error("desktop-image-source-missing-file-path");
  }

  return {
    imageUrl,
    mediaRef,
    mimeType: readPayloadString(payload.mimeType),
    sizeBytes: readPayloadNumber(payload.sizeBytes),
    previewUrl: imageUrl,
    thumbnailUrl: imageUrl,
  };
}

export async function storeDesktopWorkflowImageSource(
  blob: Blob,
  fileName: string,
  mimeType: string,
  options: DesktopDisplayUrlOptions = {}
): Promise<DesktopStableImageSourceResult> {
  return storeDesktopMedia("store_desktop_image_source", blob, fileName, mimeType, options);
}

export async function storeDesktopAssetMedia(
  blob: Blob,
  fileName: string,
  mimeType: string,
  options: DesktopDisplayUrlOptions = {}
): Promise<DesktopStableImageSourceResult> {
  return storeDesktopMedia("store_desktop_asset_media", blob, fileName, mimeType, options);
}

export async function storeDesktopAssetMediaFromUrl(
  imageUrl: string,
  fileName: string,
  mimeType?: string,
  options: DesktopDisplayUrlOptions = {}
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
  const mediaRef = readPayloadString(payload.mediaRef);
  const storedImageUrl = await createDesktopDisplayUrl({ invoke, convertFileSrc, filePath, mediaRef }, options);
  if (!storedImageUrl) {
    throw new Error("desktop-image-source-missing-file-path");
  }

  return {
    imageUrl: storedImageUrl,
    mediaRef,
    mimeType: readPayloadString(payload.mimeType),
    sizeBytes: readPayloadNumber(payload.sizeBytes),
    previewUrl: storedImageUrl,
    thumbnailUrl: storedImageUrl,
  };
}

export async function saveDesktopMediaToDownloads(input: {
  blob?: Blob;
  mediaRef?: string | null;
  fileName: string;
  mimeType?: string | null;
}): Promise<DesktopDownloadResult> {
  const { invoke } = await getTauriCore();
  const commandInput: Record<string, unknown> = {
    fileName: input.fileName,
  };

  if (input.mediaRef) commandInput.mediaRef = input.mediaRef;
  if (input.mimeType) commandInput.mimeType = input.mimeType;
  if (input.blob) commandInput.bytes = Array.from(new Uint8Array(await input.blob.arrayBuffer()));

  const payload = await invoke<DesktopDownloadPayload>("save_desktop_media_to_downloads", {
    input: commandInput,
  });
  const filePath = readPayloadString(payload.filePath);
  if (!filePath) {
    throw new Error("desktop-download-missing-file-path");
  }

  return {
    fileName: readPayloadString(payload.fileName) ?? input.fileName,
    filePath,
    sizeBytes: readPayloadNumber(payload.sizeBytes),
  };
}

export async function saveDesktopImageToDownloads(input: {
  mediaRef?: string | null;
  imageUrl?: string | null;
  fileName: string;
  mimeType?: string | null;
}): Promise<DesktopDownloadResult> {
  if (input.mediaRef) {
    return saveDesktopMediaToDownloads({
      mediaRef: input.mediaRef,
      fileName: input.fileName,
      mimeType: input.mimeType,
    });
  }

  if (!input.imageUrl) {
    throw new Error("没有可下载的图片。");
  }

  const response = await fetch(input.imageUrl);
  if (!response.ok) {
    throw new Error("读取图片失败");
  }

  const blob = await response.blob();
  return saveDesktopMediaToDownloads({
    blob,
    fileName: input.fileName,
    mimeType: blob.type || input.mimeType,
  });
}
