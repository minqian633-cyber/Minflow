import type { WorkflowAgentReasoningRunner } from "./reasoning-runtime";
import { runWorkflowAgentReasoning, type ReasoningMessageContent } from "./reasoning-runtime";
import type { VisualBriefReferenceImage } from "./visual-brief-types";
import type { VisualTaskContextImage, VisualTaskContextPack } from "./visual-task-context-pack";

export type ImageQuestionPlan = {
  answer: string;
  imageCount: number;
  imageSources: VisualTaskContextImage["source"][];
  imageUrlKinds: ImageQuestionImageUrlKind[];
  imageQuestionPreparedImageCount: number;
  imageQuestionDedupedImageCount: number;
  imageQuestionProviderPayloadCount: number;
  imageQuestionDroppedDuplicateCount: number;
  imageQuestionSingleImageDefaultApplied: boolean;
  imageQuestionMultiImageRequested: boolean;
  imageQuestionSelectedInputSourceKind?: VisualTaskContextImage["source"];
  imageQuestionTransportAttempted: boolean;
  imageQuestionTransportSucceeded: boolean;
  imageQuestionTransportInputKinds: ImageQuestionImageUrlKind[];
  imageQuestionTransportOutputKinds: ImageQuestionTransportOutputKind[];
  imageQuestionTransportFailureReason?: ImageQuestionTransportFailureReason;
  primaryImage?: {
    imageId: string;
    nodeId?: string;
    source: VisualTaskContextImage["source"];
  };
  runReasoningReceivedImageUrl: boolean;
};

export type ImageQuestionImageUrlKind =
  | "empty"
  | "blob"
  | "data"
  | "asset_media"
  | "history_media"
  | "minflow_assets"
  | "http"
  | "invalid";

export type ImageQuestionTransportOutputKind = "remote_url" | "server_data_url" | "provider_image_payload";

export type ImageQuestionTransportFailureReason =
  | "unsupported_kind"
  | "fetch_failed"
  | "non_image_content_type"
  | "too_large"
  | "provider_rejected";

type CollectedImageQuestionImage = VisualTaskContextImage & {
  imageUrl: string;
  imageUrlKind: ImageQuestionImageUrlKind;
};

type PreparedImageQuestionImage = CollectedImageQuestionImage & {
  providerImageUrl: string;
  transportOutputKind: ImageQuestionTransportOutputKind;
};

type ImageQuestionTransportDiagnostics = {
  imageQuestionPreparedImageCount: number;
  imageQuestionDedupedImageCount: number;
  imageQuestionProviderPayloadCount: number;
  imageQuestionDroppedDuplicateCount: number;
  imageQuestionSingleImageDefaultApplied: boolean;
  imageQuestionMultiImageRequested: boolean;
  imageQuestionSelectedInputSourceKind?: VisualTaskContextImage["source"];
  imageQuestionTransportAttempted: boolean;
  imageQuestionTransportSucceeded: boolean;
  imageQuestionTransportInputKinds: ImageQuestionImageUrlKind[];
  imageQuestionTransportOutputKinds: ImageQuestionTransportOutputKind[];
  imageQuestionTransportFailureReason?: ImageQuestionTransportFailureReason;
};

export class ImageQuestionTransportError extends Error {
  diagnostics: ImageQuestionTransportDiagnostics;

  constructor(reason: ImageQuestionTransportFailureReason, diagnostics: Omit<ImageQuestionTransportDiagnostics, "imageQuestionTransportFailureReason">) {
    super(`Image question image transport failed: ${reason}`);
    this.name = "ImageQuestionTransportError";
    this.diagnostics = {
      ...diagnostics,
      imageQuestionTransportSucceeded: false,
      imageQuestionTransportFailureReason: reason,
    };
  }
}

const IMAGE_QUESTION_SYSTEM_PROMPT = [
  "You are the Minflow Canvas image question assistant.",
  "Answer the user's question about the provided canvas images in natural Chinese.",
  "This is visual Q&A only. Do not create, edit, regenerate, or request image generation.",
  "Do not output JSON, patches, tool calls, steps, finalImagePrompt, or backend route names.",
  "Do not mention internal terms such as VisualTaskGateway, VisualBrief, VisualIntent, schema, Zod, run_image_generation, node, patch, toolCall, or validator.",
  "If the user asks for improvement suggestions, give concise and actionable visual feedback.",
  "Use clear visual-analysis formatting. Prefer sections such as 总体判断, 优点, 问题, 优化建议, and 可用于出图的方向 when useful.",
  "Do not compress the answer into one dense paragraph. Preserve readable line breaks and lists.",
  "Use compact plain-text formatting instead of spacious Markdown formatting.",
  "Do not use Markdown heading markers like #, ##, or ###, and do not use horizontal rules like ---.",
  "Keep spacing tight with at most one blank line between sections.",
].join("\n");

const INTERNAL_USER_VISIBLE_TERMS = [
  "VisualTaskGateway",
  "VisualBrief",
  "VisualIntent",
  "VisualTaskIR",
  "run_image_generation",
  "toolCall",
  "patch",
  "schema",
  "Zod",
  "executionMode",
  "orchestrator",
  "Gateway",
  "Planner",
  "validator",
  "finalImagePrompt",
];

const MAX_IMAGE_QUESTION_TRANSPORT_BYTES = 8 * 1024 * 1024;
const MAX_IMAGE_QUESTION_DATA_URL_CHARS = 8 * 1024 * 1024;
const MINFLOW_ASSETS_PREFIX = "/minflow-assets/";
const MAX_IMAGE_QUESTION_IMAGES = 8;
const SAFE_IMAGE_CONTENT_TYPES: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".svg": "image/svg+xml",
  ".avif": "image/avif",
};

function isBrowserRuntime() {
  return typeof window !== "undefined";
}

async function loadAssetMediaStore() {
  if (isBrowserRuntime()) return null;
  return import(/* @vite-ignore */ "@/lib/asset-media-store");
}

async function loadHistoryMediaStore() {
  if (isBrowserRuntime()) return null;
  return import(/* @vite-ignore */ "@/lib/history-media-store");
}

async function loadNodeFsPromises() {
  if (isBrowserRuntime()) return null;
  return import(/* @vite-ignore */ "node:fs/promises");
}

async function loadNodePath() {
  if (isBrowserRuntime()) return null;
  return import(/* @vite-ignore */ "node:path");
}

async function loadDesktopImageQuestionMedia() {
  if (!isBrowserRuntime()) return null;
  return import("./desktop-image-question-media");
}

function bytesToBase64(bytes: Uint8Array) {
  if (typeof Buffer !== "undefined") {
    return Buffer.from(bytes).toString("base64");
  }

  let binary = "";
  const chunkSize = 0x8000;
  for (let index = 0; index < bytes.length; index += chunkSize) {
    const chunk = bytes.subarray(index, index + chunkSize);
    binary += String.fromCharCode(...chunk);
  }

  return btoa(binary);
}

function getImageQuestionModel() {
  return undefined;
}

function readImageQuestionImageUrl(value: unknown) {
  return typeof value === "string" && value.trim() ? value.trim() : "";
}

export function classifyImageQuestionImageUrlKind(value: unknown): ImageQuestionImageUrlKind {
  const normalized = readImageQuestionImageUrl(value);
  if (!normalized) return "empty";
  const lower = normalized.toLowerCase();
  if (lower.startsWith("blob:")) return "blob";
  if (lower.startsWith("data:image/")) return "data";
  if (/^https?:\/\//i.test(normalized)) return "http";
  if (normalized.startsWith("/api/asset-media/")) return "asset_media";
  if (normalized.startsWith("/api/history-media/")) return "history_media";
  if (normalized.startsWith("/minflow-assets/")) return "minflow_assets";
  return "invalid";
}

function classifyImageQuestionLocalPathKind(pathname: string): ImageQuestionImageUrlKind {
  if (pathname.startsWith("/api/asset-media/")) return "asset_media";
  if (pathname.startsWith("/api/history-media/")) return "history_media";
  if (pathname.startsWith(MINFLOW_ASSETS_PREFIX)) return "minflow_assets";
  return "invalid";
}

function isUsableImageDataUrl(value: string) {
  if (value.length > MAX_IMAGE_QUESTION_DATA_URL_CHARS) return false;
  return /^data:image\/[a-z0-9.+-]+;base64,[a-z0-9+/=_-]+$/i.test(value);
}

function normalizeImageQuestionImageUrl(value: unknown, requestOrigin?: string) {
  const normalized = readImageQuestionImageUrl(value);
  const kind = classifyImageQuestionImageUrlKind(normalized);
  if (kind === "http") {
    try {
      const parsed = new URL(normalized);
      if (requestOrigin && parsed.origin === new URL(requestOrigin).origin) {
        const localKind = classifyImageQuestionLocalPathKind(parsed.pathname);
        if (localKind !== "invalid") return { url: parsed.toString(), kind: localKind };
      }
    } catch {
      return null;
    }
    return { url: normalized, kind };
  }
  if (kind === "asset_media" || kind === "history_media" || kind === "minflow_assets") {
    if (!requestOrigin) return null;
    try {
      return { url: new URL(normalized, requestOrigin).toString(), kind };
    } catch {
      return null;
    }
  }
  if (kind === "data") {
    return isUsableImageDataUrl(normalized) ? { url: normalized, kind } : null;
  }
  return null;
}

export function isReadableReasoningImageUrl(value: string | undefined, requestOrigin?: string) {
  const normalized = value?.trim();
  if (!normalized) return false;
  const lower = normalized.toLowerCase();
  if (lower.startsWith("blob:")) return false;
  return Boolean(normalizeImageQuestionImageUrl(normalized, requestOrigin));
}

function getImageQuestionImageKeys(image: Pick<CollectedImageQuestionImage, "imageUrl" | "imageUrlKind" | "nodeId" | "imageId">) {
  const keys: string[] = [];
  try {
    const parsed = new URL(image.imageUrl);
    keys.push(`url:${image.imageUrlKind}:${parsed.origin.toLowerCase()}${parsed.pathname.toLowerCase()}`);
  } catch {
    if (image.imageUrl.startsWith("/")) keys.push(`url:${image.imageUrlKind}:${image.imageUrl.toLowerCase()}`);
  }
  if (image.nodeId) keys.push(`node:${image.nodeId}`);
  if (image.imageId) keys.push(`image:${image.imageId}`);
  if (keys.length === 0 && image.imageUrl) keys.push(`url:${image.imageUrlKind}:opaque`);
  return keys;
}

function hasExplicitMultiImageQuestionIntent(userMessage: string) {
  const normalized = userMessage.toLowerCase();
  const compact = normalized.replace(/\s+/g, "");
  return (
    /\b(compare|both images|two images|these images|multiple images|side by side)\b/i.test(normalized) ||
    compact.includes("\u5bf9\u6bd4") ||
    compact.includes("\u4e24\u5f20") ||
    compact.includes("\u591a\u5f20") ||
    compact.includes("\u8fd9\u51e0\u5f20") ||
    compact.includes("\u5206\u522b") ||
    compact.includes("\u56fe1\u548c\u56fe2") ||
    (compact.includes("\u56fe1") && compact.includes("\u56fe2"))
  );
}

function rankImageQuestionSource(source: VisualTaskContextImage["source"], priority = 0) {
  if (source === "selected_node") return 4000 + priority;
  if (source === "message_chip") return 3000 + priority;
  if (source === "recent_generated" || source === "visual_brief_task") return 1000 + priority;
  return 2000 + priority;
}

function contextImageSummary(image: VisualTaskContextImage) {
  return {
    imageId: image.imageId,
    nodeId: image.nodeId,
    label: image.label,
    title: image.title,
    source: image.source,
    isGenerated: image.isGenerated,
    isUserAttached: image.isUserAttached,
    visualBriefTaskId: image.visualBriefTaskId,
    hasImageUrl: Boolean(image.imageUrl),
  };
}

function referenceToContextImage(image: VisualBriefReferenceImage): VisualTaskContextImage {
  return {
    imageId: image.nodeId ? `node:${image.nodeId}` : `reference:${image.order}`,
    nodeId: image.nodeId,
    label: image.label,
    imageUrl: image.imageUrl,
    source: "message_chip",
    isUserAttached: true,
  };
}

export function collectImageQuestionImages(input: {
  visualTaskContextPack?: VisualTaskContextPack;
  referenceImages?: VisualBriefReferenceImage[];
  requestOrigin?: string;
  userMessage?: string;
}): CollectedImageQuestionImage[] {
  return selectImageQuestionImages(input).images;
}

export function selectImageQuestionImages(input: {
  visualTaskContextPack?: VisualTaskContextPack;
  referenceImages?: VisualBriefReferenceImage[];
  requestOrigin?: string;
  userMessage?: string;
}): {
  images: CollectedImageQuestionImage[];
  diagnostics: Pick<
    ImageQuestionTransportDiagnostics,
    | "imageQuestionPreparedImageCount"
    | "imageQuestionDedupedImageCount"
    | "imageQuestionProviderPayloadCount"
    | "imageQuestionDroppedDuplicateCount"
    | "imageQuestionSingleImageDefaultApplied"
    | "imageQuestionMultiImageRequested"
    | "imageQuestionSelectedInputSourceKind"
  >;
} {
  const contextPack = input.visualTaskContextPack;
  const candidates: Array<VisualTaskContextImage & { selectionRank: number }> = [
    ...(contextPack?.selectedImages ?? []).map((image, index) => ({
      ...image,
      selectionRank: rankImageQuestionSource(image.source, 100 - index),
    })),
    ...(contextPack?.currentImageCandidates ?? []).map((image, index) => ({
      ...image,
      selectionRank: rankImageQuestionSource(image.source, (image.priority ?? 0) - index),
    })),
    ...(contextPack?.messageImages ?? []).map((image, index) => ({
      ...image,
      selectionRank: rankImageQuestionSource(image.source, 100 - index),
    })),
    ...(input.referenceImages ?? []).map((image, index) => ({
      ...referenceToContextImage(image),
      selectionRank: rankImageQuestionSource("message_chip", 50 - index),
    })),
  ];
  const seen = new Set<string>();
  const preparedImages = candidates
    .flatMap((image) => {
      const normalized = normalizeImageQuestionImageUrl(image.imageUrl, input.requestOrigin);
      return normalized ? [{ ...image, imageUrl: normalized.url, imageUrlKind: normalized.kind }] : [];
    })
    .sort((left, right) => right.selectionRank - left.selectionRank);
  const dedupedImages = preparedImages
    .filter((image) => {
      const keys = getImageQuestionImageKeys(image);
      if (keys.length === 0 || keys.some((key) => seen.has(key))) return false;
      keys.forEach((key) => seen.add(key));
      return true;
    })
    .slice(0, MAX_IMAGE_QUESTION_IMAGES);
  const multiImageRequested = hasExplicitMultiImageQuestionIntent(input.userMessage ?? contextPack?.userMessage ?? "");
  const singleImageDefaultApplied = !multiImageRequested && dedupedImages.length > 1;
  const images = (singleImageDefaultApplied ? dedupedImages.slice(0, 1) : dedupedImages).slice(0, MAX_IMAGE_QUESTION_IMAGES);

  return {
    images,
    diagnostics: {
      imageQuestionPreparedImageCount: preparedImages.length,
      imageQuestionDedupedImageCount: dedupedImages.length,
      imageQuestionProviderPayloadCount: images.length,
      imageQuestionDroppedDuplicateCount: Math.max(0, preparedImages.length - dedupedImages.length),
      imageQuestionSingleImageDefaultApplied: singleImageDefaultApplied,
      imageQuestionMultiImageRequested: multiImageRequested,
      imageQuestionSelectedInputSourceKind: images[0]?.source,
    },
  };
}

function uniqueImageQuestionKinds<T extends string>(values: T[]) {
  return Array.from(new Set(values));
}

function pathnameFromImageQuestionUrl(value: string, requestOrigin?: string) {
  try {
    if (/^https?:\/\//i.test(value)) {
      const parsed = new URL(value);
      if (!requestOrigin || parsed.origin !== new URL(requestOrigin).origin) return null;
      return parsed.pathname;
    }
    if (value.startsWith("/")) return new URL(value, requestOrigin ?? "http://127.0.0.1").pathname;
  } catch {
    return null;
  }
  return null;
}

function mediaRefFromImageQuestionPathname(pathname: string, prefix: string) {
  if (!pathname.startsWith(`${prefix}/`)) return null;
  const rawRef = pathname.slice(prefix.length + 1);
  const segments: string[] = [];

  for (const rawSegment of rawRef.split("/")) {
    let segment: string;
    try {
      segment = decodeURIComponent(rawSegment);
    } catch {
      return null;
    }
    if (!segment || segment === "." || segment === ".." || segment.includes("/") || segment.includes("\\") || segment.includes("\0")) {
      return null;
    }
    segments.push(segment);
  }

  return segments.join("/");
}

async function readDesktopImageQuestionMedia(pathname: string, imageUrlKind: ImageQuestionImageUrlKind) {
  const desktopMedia = await loadDesktopImageQuestionMedia();
  if (!desktopMedia?.canUseDesktopImageQuestionMedia()) return null;

  const ref =
    imageUrlKind === "asset_media"
      ? mediaRefFromImageQuestionPathname(pathname, "/api/asset-media")
      : imageUrlKind === "history_media"
        ? mediaRefFromImageQuestionPathname(pathname, "/api/history-media")
        : null;
  if (!ref) return null;

  return desktopMedia.readDesktopImageQuestionMediaRef(ref);
}

function toProviderDataUrl(bytes: Uint8Array, contentType: string) {
  const normalizedContentType = contentType.split(";")[0]?.trim().toLowerCase() ?? "";
  if (!normalizedContentType.startsWith("image/")) return null;
  if (bytes.byteLength > MAX_IMAGE_QUESTION_TRANSPORT_BYTES) {
    throw new Error("image-too-large");
  }
  return `data:${normalizedContentType};base64,${bytesToBase64(bytes)}`;
}

async function publicMinflowAssetPathFromPathname(pathname: string) {
  if (!pathname.startsWith(MINFLOW_ASSETS_PREFIX)) return null;
  const nodePath = await loadNodePath();
  if (!nodePath) return null;

  const rawRef = pathname.slice(MINFLOW_ASSETS_PREFIX.length);
  const segments: string[] = [];
  for (const rawSegment of rawRef.split("/")) {
    let segment: string;
    try {
      segment = decodeURIComponent(rawSegment);
    } catch {
      return null;
    }
    if (!segment || segment === "." || segment === ".." || segment.includes("/") || segment.includes("\\") || segment.includes("\0")) {
      return null;
    }
    if (/^[a-zA-Z]:/.test(segment)) return null;
    segments.push(segment);
  }
  const root = nodePath.resolve(process.cwd(), "public", "minflow-assets");
  const mediaPath = nodePath.resolve(root, ...segments);
  if (mediaPath !== root && mediaPath.startsWith(root + nodePath.sep)) {
    return {
      mediaPath,
      contentType: SAFE_IMAGE_CONTENT_TYPES[nodePath.extname(mediaPath).toLowerCase()],
    };
  }
  return null;
}

async function readPublicMinflowAssetImage(pathname: string) {
  const assetPath = await publicMinflowAssetPathFromPathname(pathname);
  if (!assetPath) return null;
  const { mediaPath, contentType } = assetPath;
  if (!contentType) {
    throw new ImageQuestionTransportError("non_image_content_type", {
      imageQuestionPreparedImageCount: 1,
      imageQuestionDedupedImageCount: 1,
      imageQuestionProviderPayloadCount: 0,
      imageQuestionDroppedDuplicateCount: 0,
      imageQuestionSingleImageDefaultApplied: false,
      imageQuestionMultiImageRequested: false,
      imageQuestionTransportAttempted: true,
      imageQuestionTransportSucceeded: false,
      imageQuestionTransportInputKinds: ["minflow_assets"],
      imageQuestionTransportOutputKinds: [],
    });
  }
  const fsPromises = await loadNodeFsPromises();
  if (!fsPromises) return null;
  const info = await fsPromises.stat(mediaPath).catch(() => null);
  if (!info?.isFile()) return null;
  if (info.size > MAX_IMAGE_QUESTION_TRANSPORT_BYTES) {
    throw new ImageQuestionTransportError("too_large", {
      imageQuestionPreparedImageCount: 1,
      imageQuestionDedupedImageCount: 1,
      imageQuestionProviderPayloadCount: 0,
      imageQuestionDroppedDuplicateCount: 0,
      imageQuestionSingleImageDefaultApplied: false,
      imageQuestionMultiImageRequested: false,
      imageQuestionTransportAttempted: true,
      imageQuestionTransportSucceeded: false,
      imageQuestionTransportInputKinds: ["minflow_assets"],
      imageQuestionTransportOutputKinds: [],
    });
  }
  const bytes = await fsPromises.readFile(mediaPath).catch(() => null);
  if (!bytes) return null;
  return { bytes, contentType };
}

async function prepareLocalImageQuestionImageForReasoning(
  image: CollectedImageQuestionImage,
  requestOrigin: string | undefined,
  diagnostics: Omit<ImageQuestionTransportDiagnostics, "imageQuestionTransportFailureReason">
): Promise<PreparedImageQuestionImage> {
  const pathname = pathnameFromImageQuestionUrl(image.imageUrl, requestOrigin);
  if (!pathname) {
    throw new ImageQuestionTransportError("unsupported_kind", diagnostics);
  }

  try {
    let dataUrl: string | null = null;

    if (image.imageUrlKind === "asset_media") {
      const file =
        (await readDesktopImageQuestionMedia(pathname, image.imageUrlKind)) ??
        (await (async () => {
          const assetStore = await loadAssetMediaStore();
          const ref = assetStore?.assetMediaUrlToRef(pathname);
          return ref ? await assetStore?.readAssetMediaFile(ref) : null;
        })());
      if (!file) throw new ImageQuestionTransportError("fetch_failed", diagnostics);
      dataUrl = toProviderDataUrl(file.bytes, file.contentType);
    } else if (image.imageUrlKind === "history_media") {
      const file =
        (await readDesktopImageQuestionMedia(pathname, image.imageUrlKind)) ??
        (await (async () => {
          const historyStore = await loadHistoryMediaStore();
          const ref = historyStore?.historyMediaUrlToRef(pathname);
          return ref ? await historyStore?.readHistoryMediaFile(ref, { imageOnly: true }) : null;
        })());
      if (!file) throw new ImageQuestionTransportError("fetch_failed", diagnostics);
      dataUrl = toProviderDataUrl(file.bytes, file.contentType);
    } else if (image.imageUrlKind === "minflow_assets") {
      const file = await readPublicMinflowAssetImage(pathname);
      if (!file) throw new ImageQuestionTransportError("fetch_failed", diagnostics);
      dataUrl = toProviderDataUrl(file.bytes, file.contentType);
    }

    if (!dataUrl) {
      throw new ImageQuestionTransportError("non_image_content_type", diagnostics);
    }

    return {
      ...image,
      providerImageUrl: dataUrl,
      transportOutputKind: "server_data_url",
    };
  } catch (error) {
    if (error instanceof ImageQuestionTransportError) throw error;
    if (error instanceof Error && error.message === "image-too-large") {
      throw new ImageQuestionTransportError("too_large", diagnostics);
    }
    throw new ImageQuestionTransportError("fetch_failed", diagnostics);
  }
}

export async function prepareImageQuestionImagesForReasoning(input: {
  images: CollectedImageQuestionImage[];
  requestOrigin?: string;
  selectionDiagnostics?: Pick<
    ImageQuestionTransportDiagnostics,
    | "imageQuestionPreparedImageCount"
    | "imageQuestionDedupedImageCount"
    | "imageQuestionProviderPayloadCount"
    | "imageQuestionDroppedDuplicateCount"
    | "imageQuestionSingleImageDefaultApplied"
    | "imageQuestionMultiImageRequested"
    | "imageQuestionSelectedInputSourceKind"
  >;
}): Promise<{ images: PreparedImageQuestionImage[]; diagnostics: ImageQuestionTransportDiagnostics }> {
  const inputKinds = uniqueImageQuestionKinds(input.images.map((image) => image.imageUrlKind));
  const diagnostics: Omit<ImageQuestionTransportDiagnostics, "imageQuestionTransportFailureReason"> = {
    imageQuestionPreparedImageCount: input.selectionDiagnostics?.imageQuestionPreparedImageCount ?? input.images.length,
    imageQuestionDedupedImageCount: input.selectionDiagnostics?.imageQuestionDedupedImageCount ?? input.images.length,
    imageQuestionProviderPayloadCount: input.selectionDiagnostics?.imageQuestionProviderPayloadCount ?? input.images.length,
    imageQuestionDroppedDuplicateCount: input.selectionDiagnostics?.imageQuestionDroppedDuplicateCount ?? 0,
    imageQuestionSingleImageDefaultApplied: input.selectionDiagnostics?.imageQuestionSingleImageDefaultApplied ?? false,
    imageQuestionMultiImageRequested: input.selectionDiagnostics?.imageQuestionMultiImageRequested ?? false,
    imageQuestionSelectedInputSourceKind: input.selectionDiagnostics?.imageQuestionSelectedInputSourceKind ?? input.images[0]?.source,
    imageQuestionTransportAttempted: input.images.length > 0,
    imageQuestionTransportSucceeded: false,
    imageQuestionTransportInputKinds: inputKinds,
    imageQuestionTransportOutputKinds: [],
  };
  const preparedImages: PreparedImageQuestionImage[] = [];

  for (const image of input.images) {
    if (image.imageUrlKind === "http") {
      preparedImages.push({
        ...image,
        providerImageUrl: image.imageUrl,
        transportOutputKind: "remote_url",
      });
      diagnostics.imageQuestionTransportOutputKinds = uniqueImageQuestionKinds([
        ...diagnostics.imageQuestionTransportOutputKinds,
        "remote_url",
      ]);
      continue;
    }

    if (image.imageUrlKind === "data") {
      if (!isUsableImageDataUrl(image.imageUrl)) {
        throw new ImageQuestionTransportError("unsupported_kind", diagnostics);
      }
      preparedImages.push({
        ...image,
        providerImageUrl: image.imageUrl,
        transportOutputKind: "provider_image_payload",
      });
      diagnostics.imageQuestionTransportOutputKinds = uniqueImageQuestionKinds([
        ...diagnostics.imageQuestionTransportOutputKinds,
        "provider_image_payload",
      ]);
      continue;
    }

    if (image.imageUrlKind !== "asset_media" && image.imageUrlKind !== "history_media" && image.imageUrlKind !== "minflow_assets") {
      throw new ImageQuestionTransportError("unsupported_kind", diagnostics);
    }

    const prepared = await prepareLocalImageQuestionImageForReasoning(image, input.requestOrigin, diagnostics);
    preparedImages.push(prepared);
    diagnostics.imageQuestionTransportOutputKinds = uniqueImageQuestionKinds([
      ...diagnostics.imageQuestionTransportOutputKinds,
      prepared.transportOutputKind,
      "provider_image_payload",
    ]);
  }

  return {
    images: preparedImages,
    diagnostics: {
      ...diagnostics,
      imageQuestionTransportSucceeded: preparedImages.length > 0,
      imageQuestionTransportOutputKinds: uniqueImageQuestionKinds(diagnostics.imageQuestionTransportOutputKinds),
    },
  };
}

export function getImageQuestionTransportFailureDiagnostics(error: unknown): ImageQuestionTransportDiagnostics | undefined {
  return error instanceof ImageQuestionTransportError ? error.diagnostics : undefined;
}

function sanitizeImageQuestionAnswer(answer: string) {
  const normalized = normalizeAssistantDisplayText(answer);
  if (!normalized) return "";
  if (INTERNAL_USER_VISIBLE_TERMS.some((term) => normalized.includes(term))) {
    return "我已经看过这张图。主要可以从主体突出度、构图层次、光线一致性、产品展示清晰度和文字可读性几个方向优化；建议优先减少背景干扰，让主体和核心卖点更明确。";
  }
  return normalized;
}

function normalizeAssistantDisplayText(value: string) {
  const lines = value
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .split("\n")
    .map(normalizeAssistantDisplayLine);
  const compacted: string[] = [];
  let previousBlank = false;
  let previousWasSectionLabel = false;

  for (const line of lines) {
    if (!line) {
      if (compacted.length === 0 || previousBlank || previousWasSectionLabel) continue;
      compacted.push("");
      previousBlank = true;
      continue;
    }

    if (previousBlank && shouldAttachToPreviousLine(line, compacted[compacted.length - 2])) {
      compacted.pop();
    }

    compacted.push(line);
    previousBlank = false;
    previousWasSectionLabel = isCompactSectionLabel(line);
  }

  return compacted.join("\n").trim();
}

function normalizeAssistantDisplayLine(value: string) {
  let line = value.replace(/[ \t]+/g, " ").trim();
  if (/^(?:-{3,}|\*{3,}|_{3,})$/.test(line)) return "";

  const headingMatch = line.match(/^#{1,6}\s+(.+?)\s*#*$/);
  if (headingMatch?.[1]) {
    line = headingMatch[1].trim();
    if (!/[：:。！？!?]$/.test(line)) {
      line = `${line}:`;
    }
  }

  line = line
    .replace(/\*\*(.+?)\*\*/g, "$1")
    .replace(/__([^_]+?)__/g, "$1")
    .replace(/^>\s*/, "- ")
    .replace(/^[*-]\s+/, "- ");

  return line.trim();
}

function isCompactSectionLabel(value: string) {
  return /[：:]$/.test(value);
}

function shouldAttachToPreviousLine(value: string, previousContent: string | undefined) {
  return isCompactSectionLabel(previousContent ?? "") || /^[-*]\s+/.test(value) || /^\d+[.)、]\s+/.test(value);
}

export async function planImageQuestion(input: {
  reasoningRunner?: WorkflowAgentReasoningRunner;
  userMessage: string;
  visualTaskContextPack?: VisualTaskContextPack;
  referenceImages?: VisualBriefReferenceImage[];
  requestOrigin?: string;
  model?: string;
}): Promise<ImageQuestionPlan> {
  const selectedImages = selectImageQuestionImages({
    visualTaskContextPack: input.visualTaskContextPack,
    referenceImages: input.referenceImages,
    requestOrigin: input.requestOrigin,
    userMessage: input.userMessage,
  });
  const images = selectedImages.images;
  if (images.length === 0) {
    throw new Error("Image question requires at least one readable image.");
  }
  const transport = await prepareImageQuestionImagesForReasoning({
    images,
    requestOrigin: input.requestOrigin,
    selectionDiagnostics: selectedImages.diagnostics,
  });

  const content: ReasoningMessageContent = [
    {
      type: "text",
      text: [
        "User question:",
        input.userMessage,
        "",
        "Available image summaries without URLs:",
        JSON.stringify(images.map(contextImageSummary), null, 2),
        "",
        "Answer in Chinese. Keep it useful and visually scannable. Do not perform image generation.",
        "When the question asks for analysis or suggestions, structure the answer with readable line breaks and short bullet/numbered lists.",
      ].join("\n"),
    },
    ...transport.images.flatMap((image) => [
      {
        type: "text" as const,
        text: `Image: imageId=${image.imageId}; nodeId=${image.nodeId ?? "none"}; label=${image.label ?? ""}; source=${image.source}`,
      },
      {
        type: "image_url" as const,
        image_url: {
          url: image.providerImageUrl,
        },
      },
    ]),
  ];

  let result: Awaited<ReturnType<typeof runWorkflowAgentReasoning>>;
  try {
    result = await runWorkflowAgentReasoning({
      reasoningRunner: input.reasoningRunner,
      model: input.model || getImageQuestionModel(),
      messages: [
        {
          role: "system",
          content: IMAGE_QUESTION_SYSTEM_PROMPT,
        },
        {
          role: "user",
          content,
        },
      ],
    });
  } catch {
    throw new ImageQuestionTransportError("provider_rejected", {
      imageQuestionPreparedImageCount: transport.diagnostics.imageQuestionPreparedImageCount,
      imageQuestionDedupedImageCount: transport.diagnostics.imageQuestionDedupedImageCount,
      imageQuestionProviderPayloadCount: transport.diagnostics.imageQuestionProviderPayloadCount,
      imageQuestionDroppedDuplicateCount: transport.diagnostics.imageQuestionDroppedDuplicateCount,
      imageQuestionSingleImageDefaultApplied: transport.diagnostics.imageQuestionSingleImageDefaultApplied,
      imageQuestionMultiImageRequested: transport.diagnostics.imageQuestionMultiImageRequested,
      imageQuestionSelectedInputSourceKind: transport.diagnostics.imageQuestionSelectedInputSourceKind,
      imageQuestionTransportAttempted: transport.diagnostics.imageQuestionTransportAttempted,
      imageQuestionTransportSucceeded: false,
      imageQuestionTransportInputKinds: transport.diagnostics.imageQuestionTransportInputKinds,
      imageQuestionTransportOutputKinds: transport.diagnostics.imageQuestionTransportOutputKinds,
    });
  }

  const answer = sanitizeImageQuestionAnswer(result.content);
  if (!answer) {
    throw new Error("Image question planner returned an empty answer.");
  }

  return {
    answer,
    imageCount: images.length,
    imageSources: Array.from(new Set(images.map((image) => image.source))),
    imageUrlKinds: Array.from(new Set(images.map((image) => image.imageUrlKind))),
    ...transport.diagnostics,
    primaryImage: images[0]
      ? {
          imageId: images[0].imageId,
          nodeId: images[0].nodeId,
          source: images[0].source,
        }
      : undefined,
    runReasoningReceivedImageUrl: images.length > 0,
  };
}
