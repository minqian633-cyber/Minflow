export const CLIPBOARD_IMAGE_MAX_BYTES = 10 * 1024 * 1024;
export const CLIPBOARD_IMAGE_MAX_COUNT = 10;

const SUPPORTED_CLIPBOARD_IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/jpg", "image/webp", "image/gif"]);
const IMAGE_URL_EXTENSION_PATTERN = /\.(png|jpe?g|webp|gif)(?:$|[?#])/i;

export type ClipboardImageSource =
  | {
      kind: "file";
      file: File;
    }
  | {
      kind: "url";
      url: string;
      fileName: string;
    };

export type ClipboardImagePastePayload = {
  sources: ClipboardImageSource[];
  errors: string[];
};

type ClipboardDataLike = {
  items?: ArrayLike<{
    type: string;
    getAsFile?: () => File | null;
  }>;
  files?: ArrayLike<File>;
  getData?: (format: string) => string;
};

function getImageExtensionFromMimeType(mimeType: string) {
  if (mimeType === "image/jpeg" || mimeType === "image/jpg") return "jpg";
  if (mimeType === "image/webp") return "webp";
  if (mimeType === "image/gif") return "gif";
  return "png";
}

function formatDateSegment(value: number) {
  return String(value).padStart(2, "0");
}

export function createPastedImageFileName(mimeType: string, date = new Date()) {
  const extension = getImageExtensionFromMimeType(mimeType || "image/png");
  const timestamp = [
    date.getFullYear(),
    formatDateSegment(date.getMonth() + 1),
    formatDateSegment(date.getDate()),
    "-",
    formatDateSegment(date.getHours()),
    formatDateSegment(date.getMinutes()),
    formatDateSegment(date.getSeconds()),
  ].join("");

  return `pasted-image-${timestamp}.${extension}`;
}

export function isSupportedClipboardImageMimeType(mimeType: string) {
  return SUPPORTED_CLIPBOARD_IMAGE_TYPES.has(mimeType.toLowerCase());
}

export function normalizeClipboardImageFile(file: File, index = 0, date = new Date()): File {
  const mimeType = file.type || "image/png";
  const fallbackName = createPastedImageFileName(mimeType, new Date(date.getTime() + index * 1000));
  const fileName = file.name?.trim() || fallbackName;

  if (file.name?.trim() && file.type) return file;
  return new File([file], fileName, {
    type: mimeType,
    lastModified: file.lastModified || date.getTime(),
  });
}

export function validateClipboardImageFile(file: File): string | null {
  if (!isSupportedClipboardImageMimeType(file.type)) return "暂不支持该图片格式";
  if (file.size > CLIPBOARD_IMAGE_MAX_BYTES) return "图片过大，无法粘贴";
  return null;
}

export function isLikelyImageUrl(text: string) {
  const trimmed = text.trim();
  if (!trimmed) return false;

  try {
    const url = new URL(trimmed);
    if (url.protocol !== "http:" && url.protocol !== "https:") return false;
    return IMAGE_URL_EXTENSION_PATTERN.test(url.pathname + url.search + url.hash);
  } catch {
    return false;
  }
}

function isSafeClipboardImageUrl(url: string) {
  try {
    const parsedUrl = new URL(url);
    return (parsedUrl.protocol === "http:" || parsedUrl.protocol === "https:") && IMAGE_URL_EXTENSION_PATTERN.test(parsedUrl.pathname + parsedUrl.search + parsedUrl.hash);
  } catch {
    return false;
  }
}

function fileNameFromImageUrl(url: string, index = 0) {
  try {
    const parsedUrl = new URL(url);
    const rawName = decodeURIComponent(parsedUrl.pathname.split("/").filter(Boolean).at(-1) ?? "");
    if (rawName && IMAGE_URL_EXTENSION_PATTERN.test(rawName)) return rawName;
  } catch {
    // Fall through to generated file name.
  }

  return `pasted-image-url-${index + 1}.png`;
}

export function extractImageUrlsFromHtml(html: string): string[] {
  const urls = new Set<string>();

  if (typeof DOMParser !== "undefined") {
    const doc = new DOMParser().parseFromString(html, "text/html");
    doc.querySelectorAll("img").forEach((img) => {
      const src = img.getAttribute("src")?.trim();
      if (src && isSafeClipboardImageUrl(src)) urls.add(src);
    });
  } else {
    const imageSourcePattern = /<img\b[^>]*\bsrc\s*=\s*(["'])(.*?)\1/gi;
    let match: RegExpExecArray | null;
    while ((match = imageSourcePattern.exec(html))) {
      const src = match[2]?.trim();
      if (src && isSafeClipboardImageUrl(src)) urls.add(src);
    }
  }

  return Array.from(urls);
}

function getClipboardImageFiles(clipboardData: ClipboardDataLike): File[] {
  const files: File[] = [];
  const items = Array.from(clipboardData.items ?? []);

  for (const item of items) {
    if (!item.type.toLowerCase().startsWith("image/")) continue;
    const file = item.getAsFile?.();
    if (file) files.push(file);
  }

  if (files.length > 0) return files;
  return Array.from(clipboardData.files ?? []).filter((file) => file.type.toLowerCase().startsWith("image/"));
}

export function getClipboardImagePastePayload(clipboardData: ClipboardDataLike): ClipboardImagePastePayload {
  const errors: string[] = [];
  const rawFiles = getClipboardImageFiles(clipboardData);
  const fileSources = rawFiles
    .slice(0, CLIPBOARD_IMAGE_MAX_COUNT)
    .map((file, index) => normalizeClipboardImageFile(file, index))
    .flatMap((file): ClipboardImageSource[] => {
      const validationError = validateClipboardImageFile(file);
      if (validationError) {
        errors.push(validationError);
        return [];
      }

      return [{ kind: "file", file }];
    });

  if (rawFiles.length > CLIPBOARD_IMAGE_MAX_COUNT) {
    errors.push(`一次最多粘贴 ${CLIPBOARD_IMAGE_MAX_COUNT} 张图片`);
  }

  if (fileSources.length > 0 || rawFiles.length > 0) {
    return {
      sources: fileSources,
      errors,
    };
  }

  const getData = clipboardData.getData;
  const html = getData?.("text/html") ?? "";
  const htmlUrls = html ? extractImageUrlsFromHtml(html).slice(0, CLIPBOARD_IMAGE_MAX_COUNT) : [];
  if (htmlUrls.length > 0) {
    return {
      sources: htmlUrls.map((url, index) => ({
        kind: "url",
        url,
        fileName: fileNameFromImageUrl(url, index),
      })),
      errors,
    };
  }

  const text = getData?.("text/plain") ?? "";
  if (isLikelyImageUrl(text)) {
    const url = text.trim();
    return {
      sources: [
        {
          kind: "url",
          url,
          fileName: fileNameFromImageUrl(url),
        },
      ],
      errors,
    };
  }

  return {
    sources: [],
    errors,
  };
}
