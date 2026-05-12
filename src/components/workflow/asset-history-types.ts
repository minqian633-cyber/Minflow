export type AssetMediaType = "image" | "video" | "audio" | "text" | "workflow" | "node_group" | "other";
export type AssetCategory = "all" | "person" | "scene" | "object" | "style" | "animal" | "other";
export type AssetSource = "upload" | "generated" | "saved_from_history" | "saved_from_canvas" | "imported" | "duplicated";
export type AssetScope = "personal" | "project";

export const ASSET_HISTORY_SCHEMA_VERSION = 1;

export const assetMediaTypes = ["image", "video", "audio", "text", "workflow", "node_group", "other"] as const;
export const assetCategories = ["all", "person", "scene", "object", "style", "animal", "other"] as const;
export const assetSources = ["upload", "generated", "saved_from_history", "saved_from_canvas", "imported", "duplicated"] as const;
export const assetScopes = ["personal", "project"] as const;

export type Asset = {
  id: string;
  userId: string;
  projectId?: string | null;
  canvasId?: string | null;
  name: string;
  description?: string;
  mediaType: AssetMediaType;
  category: AssetCategory;
  scope: AssetScope;
  source: AssetSource;
  url: string;
  thumbnailUrl?: string;
  previewUrl?: string;
  mediaRef?: string;
  thumbnailRef?: string;
  previewRef?: string;
  mimeType?: string;
  fileExt?: string;
  sizeBytes?: number;
  width?: number;
  height?: number;
  durationMs?: number;
  tags: string[];
  isFavorite: boolean;
  isDeleted: boolean;
  sourceHistoryId?: string | null;
  sourceRunId?: string | null;
  sourceNodeId?: string | null;
  sourceAssetId?: string | null;
  usedCount: number;
  lastUsedAt?: string | null;
  createdAt: string;
  updatedAt: string;
  deletedAt?: string | null;
  metadata?: Record<string, unknown>;
};

export type HistoryMediaType = "image" | "video" | "audio";
export type HistoryStatus = "queued" | "running" | "success" | "failed" | "cancelled";
export type HistorySource =
  | "text_to_image"
  | "image_to_image"
  | "image_to_video"
  | "text_to_video"
  | "text_to_audio"
  | "audio_generation"
  | "manual_upload"
  | "canvas_import";

export const historyMediaTypes = ["image", "video", "audio"] as const;
export const historyStatuses = ["queued", "running", "success", "failed", "cancelled"] as const;
export const historySources = [
  "text_to_image",
  "image_to_image",
  "image_to_video",
  "text_to_video",
  "text_to_audio",
  "audio_generation",
  "manual_upload",
  "canvas_import",
] as const;

export type HistoryItem = {
  id: string;
  userId: string;
  projectId?: string | null;
  canvasId: string;
  mediaType: HistoryMediaType;
  status: HistoryStatus;
  source: HistorySource;
  title: string;
  url?: string;
  thumbnailUrl?: string;
  previewUrl?: string;
  mediaRef?: string;
  thumbnailRef?: string;
  previewRef?: string;
  mimeType?: string;
  sizeBytes?: number;
  nodeId?: string | null;
  runId?: string | null;
  assetId?: string | null;
  prompt?: string;
  negativePrompt?: string;
  modelName?: string;
  modelVersion?: string;
  params?: Record<string, unknown>;
  width?: number;
  height?: number;
  durationMs?: number;
  seed?: number;
  costCredits?: number;
  errorCode?: string;
  errorMessage?: string;
  isSavedToAsset: boolean;
  savedAssetId?: string | null;
  isDeleted: boolean;
  createdAt: string;
  updatedAt: string;
  deletedAt?: string | null;
};

export type UsageRecord = {
  id: string;
  userId: string;
  projectId?: string | null;
  canvasId: string;
  nodeId?: string | null;
  targetType: "asset" | "history";
  targetId: string;
  action: "drag_to_canvas" | "click_use" | "replace_node_input" | "save_to_asset";
  createdAt: string;
};

export const usageActions = ["drag_to_canvas", "click_use", "replace_node_input", "save_to_asset"] as const;

export type MediaInsertPayload = {
  sourceType: "asset" | "history";
  sourceId: string;
  mediaType: "image" | "video" | "audio";
  url: string;
  thumbnailUrl?: string;
  name: string;
  width?: number;
  height?: number;
  sourceLabel?: string;
  sourcePrompt?: string;
  sourceModelName?: string;
};

export type AssetDragPayload = {
  type: "asset";
  assetId: string;
  mediaType: AssetMediaType;
  url: string;
  thumbnailUrl?: string;
  name: string;
  width?: number;
  height?: number;
};

export type AssetListParams = {
  scope?: AssetScope;
  category?: AssetCategory;
  mediaType?: AssetMediaType;
  q?: string;
  page?: number;
  pageSize?: number;
  limit?: number;
  cursor?: string | null;
};

export type AssetListResult = {
  items: Asset[];
  total: number;
  page: number;
  pageSize: number;
  hasMore?: boolean;
  nextCursor?: string | null;
};

export type HistoryListParams = {
  canvasId: string;
  mediaType: HistoryMediaType;
  page?: number;
  pageSize?: number;
  limit?: number;
  cursor?: string | null;
  sort?: "desc" | "asc";
};

export type HistoryCounts = Record<HistoryMediaType, number>;

export type HistoryListResult = {
  items: HistoryItem[];
  counts: HistoryCounts;
  total: number;
  hasMore?: boolean;
  nextCursor?: string | null;
};

export type HistoryUpdateInput = Partial<Omit<HistoryItem, "id" | "userId" | "canvasId" | "createdAt">>;

export function isAssetMediaType(value: unknown): value is AssetMediaType {
  return typeof value === "string" && (assetMediaTypes as readonly string[]).includes(value);
}

export function isAssetCategory(value: unknown): value is AssetCategory {
  return typeof value === "string" && (assetCategories as readonly string[]).includes(value);
}

export function isAssetSource(value: unknown): value is AssetSource {
  return typeof value === "string" && (assetSources as readonly string[]).includes(value);
}

export function isAssetScope(value: unknown): value is AssetScope {
  return typeof value === "string" && (assetScopes as readonly string[]).includes(value);
}

export function isHistoryMediaType(value: unknown): value is HistoryMediaType {
  return typeof value === "string" && (historyMediaTypes as readonly string[]).includes(value);
}

export function isHistoryStatus(value: unknown): value is HistoryStatus {
  return typeof value === "string" && (historyStatuses as readonly string[]).includes(value);
}

export function isHistorySource(value: unknown): value is HistorySource {
  return typeof value === "string" && (historySources as readonly string[]).includes(value);
}

export function isUsageAction(value: unknown): value is UsageRecord["action"] {
  return typeof value === "string" && (usageActions as readonly string[]).includes(value);
}
