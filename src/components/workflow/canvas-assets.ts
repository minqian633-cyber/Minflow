import type { Asset, AssetCategory, HistoryItem } from "./asset-history-types";
import type { WorkflowCanvasAssetRef, WorkflowCanvasNode, WorkflowImageParams } from "./workflow-types";

export type CanvasAssetGroup = Extract<AssetCategory, "person" | "scene" | "object" | "style" | "other">;

export type CanvasAssetSource = {
  url: string;
  thumbnailUrl?: string;
  previewUrl?: string;
  mediaRef?: string;
  thumbnailRef?: string;
  previewRef?: string;
  mimeType?: string;
  sizeBytes?: number;
  width?: number;
  height?: number;
  source: "node" | "history";
  historyId?: string;
};

export type StableCanvasAssetSource = CanvasAssetSource;
export type SavedFromCanvasAssetPayload = Partial<Asset> & Pick<Asset, "name" | "mediaType" | "url">;

const stableLocalUrlPrefixes = ["/api/asset-media/", "/api/history-media/", "/minflow-assets/"];

function uniqueStrings(values: readonly string[]) {
  return Array.from(new Set(values.filter((value): value is string => typeof value === "string" && value.trim().length > 0)));
}

function getNowIso() {
  return new Date().toISOString();
}

function readString(value: unknown) {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function readNumber(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function readNestedString(value: unknown, path: readonly string[]) {
  let current = value;
  for (const key of path) {
    if (!current || typeof current !== "object") return undefined;
    current = (current as Record<string, unknown>)[key];
  }
  return readString(current);
}

function readNestedNumber(value: unknown, path: readonly string[]) {
  let current = value;
  for (const key of path) {
    if (!current || typeof current !== "object") return undefined;
    current = (current as Record<string, unknown>)[key];
  }
  return readNumber(current);
}

export function isTransientCanvasAssetUrl(url?: string | null) {
  return Boolean(url?.startsWith("blob:") || url?.startsWith("data:"));
}

export function isStableCanvasAssetUrl(url?: string | null) {
  if (!url || isTransientCanvasAssetUrl(url)) return false;
  if (/^https?:\/\//i.test(url)) return true;
  return stableLocalUrlPrefixes.some((prefix) => url.startsWith(prefix));
}

function isExistingThumbnailUsable(source: Pick<CanvasAssetSource, "url" | "thumbnailUrl" | "thumbnailRef">) {
  if (!source.thumbnailUrl || source.thumbnailUrl === source.url) return false;
  return Boolean(
    source.thumbnailRef ||
      source.thumbnailUrl.startsWith("/api/asset-media/assets/thumbnails/") ||
      source.thumbnailUrl.startsWith("/api/history-media/history/thumbnails/")
  );
}

export function canCreateAssetWithoutMediaWrite(source: CanvasAssetSource) {
  if (!isStableCanvasAssetUrl(source.url)) return false;
  if (/^https?:\/\//i.test(source.url)) return true;
  const isExistingMediaRoute =
    source.url.startsWith("/api/asset-media/assets/originals/") ||
    source.url.startsWith("/api/history-media/history/originals/");
  return Boolean((source.mediaRef || isExistingMediaRoute) && isExistingThumbnailUsable(source));
}

export function normalizeCanvasAssetRefs(value: unknown): WorkflowCanvasAssetRef[] {
  if (!Array.isArray(value)) return [];

  const seen = new Set<string>();
  return value.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const candidate = item as Partial<WorkflowCanvasAssetRef>;
    const id = readString(candidate.id);
    const assetId = readString(candidate.assetId);
    const sourceNodeId = readString(candidate.sourceNodeId);
    const group = readString(candidate.group);
    if (!id || !assetId || !sourceNodeId || !isCanvasAssetGroup(group)) return [];

    const key = `${sourceNodeId}:${group}:${assetId}`;
    if (seen.has(key)) return [];
    seen.add(key);

    const now = getNowIso();
    return [
      {
        id,
        assetId,
        group,
        sourceNodeId,
        createdAt: readString(candidate.createdAt) ?? now,
        updatedAt: readString(candidate.updatedAt) ?? now,
      },
    ];
  });
}

export function cleanupCanvasAssetRefsAfterNodeDelete(
  refs: readonly WorkflowCanvasAssetRef[],
  nodes: readonly WorkflowCanvasNode[],
  now = getNowIso()
) {
  const existingNodeIds = new Set(nodes.map((node) => node.id));
  return normalizeCanvasAssetRefs(refs).flatMap((ref) => {
    if (!existingNodeIds.has(ref.sourceNodeId)) return [];
    return [{ ...ref, updatedAt: ref.updatedAt || now }];
  });
}

export function isCanvasAssetGroup(value: unknown): value is CanvasAssetGroup {
  return value === "person" || value === "scene" || value === "object" || value === "style" || value === "other";
}

export function isImageAssetCandidate(node: WorkflowCanvasNode) {
  return node.data.kind === "image";
}

export function extractCanvasAssetSourceFromNode(node: WorkflowCanvasNode): CanvasAssetSource | null {
  if (!isImageAssetCandidate(node)) return null;
  const params = node.data.params as WorkflowImageParams;
  const url = readString(params.sourceImageUrl);
  if (!url) return null;

  return {
    url,
    thumbnailUrl: readNestedString(node.data, ["asset", "thumbnailUrl"]) ?? readNestedString(node.data, ["thumbnailUrl"]),
    previewUrl: readNestedString(node.data, ["asset", "previewUrl"]) ?? url,
    mediaRef: readNestedString(node.data, ["asset", "mediaRef"]) ?? readNestedString(node.data, ["mediaRef"]),
    thumbnailRef: readNestedString(node.data, ["asset", "thumbnailRef"]) ?? readNestedString(node.data, ["thumbnailRef"]),
    previewRef: readNestedString(node.data, ["asset", "previewRef"]) ?? readNestedString(node.data, ["previewRef"]),
    mimeType: readNestedString(node.data, ["asset", "mimeType"]) ?? readNestedString(node.data, ["mimeType"]),
    sizeBytes: readNestedNumber(node.data, ["asset", "sizeBytes"]) ?? readNestedNumber(node.data, ["sizeBytes"]),
    width: params.sourceImageWidth,
    height: params.sourceImageHeight,
    source: "node",
  };
}

export function extractStableAssetSourceFromNode(node: WorkflowCanvasNode): CanvasAssetSource | null {
  const source = extractCanvasAssetSourceFromNode(node);
  return source && canCreateAssetWithoutMediaWrite(source) ? source : null;
}

export function extractCanvasAssetSourceFromHistory(node: WorkflowCanvasNode, historyItems: readonly HistoryItem[]): CanvasAssetSource | null {
  if (!isImageAssetCandidate(node)) return null;
  const params = node.data.params as WorkflowImageParams;
  const candidates = historyItems
    .filter((item) => item.mediaType === "image" && item.status === "success" && !item.isDeleted)
    .filter((item) => {
      if (item.nodeId && item.nodeId === node.id) return true;
      if (params.sourceImageArtifactId && item.assetId === params.sourceImageArtifactId) return true;
      if (params.sourceId && item.id === params.sourceId) return true;
      return false;
    })
    .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));

  for (const item of candidates) {
    const url = readString(item.url);
    if (!url || isTransientCanvasAssetUrl(url)) continue;
    return {
      url,
      thumbnailUrl: item.thumbnailUrl,
      previewUrl: item.previewUrl ?? item.url,
      mediaRef: item.mediaRef,
      thumbnailRef: item.thumbnailRef,
      previewRef: item.previewRef,
      mimeType: item.mimeType,
      sizeBytes: item.sizeBytes,
      width: item.width,
      height: item.height,
      source: "history",
      historyId: item.id,
    };
  }

  return null;
}

export function extractStableAssetSourceFromHistory(node: WorkflowCanvasNode, historyItems: readonly HistoryItem[]): CanvasAssetSource | null {
  const source = extractCanvasAssetSourceFromHistory(node, historyItems);
  return source && canCreateAssetWithoutMediaWrite(source) ? source : null;
}

export function buildSavedFromCanvasAssetPayload(
  node: WorkflowCanvasNode,
  category: CanvasAssetGroup,
  projectId: string | null | undefined,
  canvasId: string,
  stableSource: CanvasAssetSource
): SavedFromCanvasAssetPayload {
  const params = node.data.params as WorkflowImageParams;
  const name = params.sourceImageName || node.data.title || node.id;

  return {
    name,
    mediaType: "image",
    category,
    scope: "personal",
    source: "saved_from_canvas",
    sourceNodeId: node.id,
    sourceHistoryId: stableSource.historyId ?? null,
    sourceAssetId: params.sourceKind === "asset" ? (params.sourceId ?? params.sourceImageArtifactId ?? null) : null,
    projectId: projectId ?? null,
    canvasId,
    url: stableSource.url,
    thumbnailUrl: stableSource.thumbnailUrl,
    previewUrl: stableSource.previewUrl ?? stableSource.url,
    mediaRef: stableSource.mediaRef,
    thumbnailRef: stableSource.thumbnailRef,
    previewRef: stableSource.previewRef,
    mimeType: stableSource.mimeType,
    sizeBytes: stableSource.sizeBytes,
    width: stableSource.width ?? params.sourceImageWidth,
    height: stableSource.height ?? params.sourceImageHeight,
    tags: ["画布保存"],
    metadata: {
      sourceNodeTitle: node.data.title,
      sourceImageName: params.sourceImageName,
      sourceKind: params.sourceKind,
      sourceId: params.sourceId,
      sourceHistoryId: stableSource.historyId,
    },
  };
}

export function detectDuplicateCanvasAssetRefs(
  refs: readonly WorkflowCanvasAssetRef[],
  sourceNodeId: string,
  group: CanvasAssetGroup
) {
  return refs.some((ref) => ref.sourceNodeId === sourceNodeId && ref.group === group);
}

export function createCanvasAssetRefId(sourceNodeId: string, group: CanvasAssetGroup, assetId: string) {
  return `canvas-asset-ref-${sourceNodeId}-${group}-${assetId}`;
}

export function addCanvasAssetRefs(
  existingRefs: readonly WorkflowCanvasAssetRef[],
  createdAssets: ReadonlyArray<{ assetId: string; sourceNodeId: string }>,
  group: CanvasAssetGroup,
  now = getNowIso()
) {
  const refs = normalizeCanvasAssetRefs(existingRefs);
  const nextRefs = [...refs];
  let addedCount = 0;
  let duplicateCount = 0;

  for (const asset of createdAssets) {
    if (detectDuplicateCanvasAssetRefs(nextRefs, asset.sourceNodeId, group)) {
      duplicateCount += 1;
      continue;
    }
    nextRefs.push({
      id: createCanvasAssetRefId(asset.sourceNodeId, group, asset.assetId),
      assetId: asset.assetId,
      group,
      sourceNodeId: asset.sourceNodeId,
      createdAt: now,
      updatedAt: now,
    });
    addedCount += 1;
  }

  return {
    refs: nextRefs,
    addedCount,
    duplicateCount,
  };
}

export function getCanvasAssetCandidateNodes(nodes: readonly WorkflowCanvasNode[], selectedNodeIds: readonly string[]) {
  const selected = new Set(uniqueStrings(selectedNodeIds));
  return nodes.filter((node) => selected.has(node.id));
}
