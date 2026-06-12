import "server-only";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { extname, join } from "node:path";
import { createMockAssets, createMockHistory } from "@/components/workflow/asset-history-mock";
import type {
  Asset,
  AssetCategory,
  AssetListParams,
  AssetMediaType,
  AssetScope,
  AssetSource,
  HistoryCounts,
  HistoryItem,
  HistoryListParams,
  HistoryMediaType,
  HistorySource,
  HistoryStatus,
  UsageRecord,
} from "@/components/workflow/asset-history-types";
import {
  ASSET_HISTORY_SCHEMA_VERSION,
  isAssetCategory,
  isAssetMediaType,
  isAssetScope,
  isAssetSource,
  isHistoryMediaType,
  isHistorySource,
  isHistoryStatus,
  isUsageAction,
} from "@/components/workflow/asset-history-types";
import {
  archiveAssetMediaForDelete,
  prepareAssetMediaForWrite,
  storeAssetOriginal,
  stripDataUrlsFromAsset,
} from "@/lib/asset-media-store";
import {
  historyItemContainsBase64,
  isDataUrl,
  sanitizeHistoryEntry,
  stripDataUrlsFromHistoryEntry,
} from "@/lib/history-media-store";

function readRuntimeEnv(name: string) {
  return process.env[name];
}

const DATA_ROOT = readRuntimeEnv("MINFLOW_ASSET_HISTORY_ROOT") || join(process.cwd(), ".minflow-data", "asset-history");
const PUBLIC_ASSET_DIR = join(process.cwd(), "public", "minflow-assets");
const DEFAULT_USER_ID = "user_001";

type AssetHistoryDatabase = {
  schemaVersion: number;
  assets: Asset[];
  history: HistoryItem[];
  usage: UsageRecord[];
};

const files = {
  assets: join(DATA_ROOT, "assets.json"),
  history: join(DATA_ROOT, "history.json"),
  usage: join(DATA_ROOT, "usage.json"),
};
const BASE64_JSON_PATTERN = /data:image\/[^"'\\\s]+;base64,|;base64,/i;

function createId(prefix: string) {
  const randomId = crypto.randomUUID?.() ?? Math.random().toString(36).slice(2);
  return `${prefix}_${Date.now()}_${randomId}`;
}

async function ensureStoreDirs() {
  await mkdir(DATA_ROOT, { recursive: true });
  await mkdir(PUBLIC_ASSET_DIR, { recursive: true });
}

async function readJsonFile<T>(path: string, fallback: T) {
  try {
    const raw = await readFile(path, "utf-8");
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

async function writeJsonFile<T>(path: string, value: T) {
  await ensureStoreDirs();
  const raw = JSON.stringify(value, null, 2);
  if ((path === files.assets || path === files.history) && BASE64_JSON_PATTERN.test(raw)) {
    const suspect = findBase64Field(value) ?? "unknown";
    const target = path === files.assets ? "assets.json" : "history.json";
    const message = `[asset-history] blocked base64 JSON write to ${target}; suspect field: ${suspect}`;
    console.error(message);
    throw new Error(message);
  }
  await writeFile(path, raw, "utf-8");
}

function findBase64Field(value: unknown, path = "root"): string | null {
  if (typeof value === "string") return BASE64_JSON_PATTERN.test(value) ? path : null;
  if (!value || typeof value !== "object") return null;
  if (Array.isArray(value)) {
    for (let index = 0; index < value.length; index += 1) {
      const found = findBase64Field(value[index], `${path}[${index}]`);
      if (found) return found;
    }
    return null;
  }
  for (const [key, nestedValue] of Object.entries(value)) {
    const found = findBase64Field(nestedValue, `${path}.${key}`);
    if (found) return found;
  }
  return null;
}

function historyItemContainsDataUrl(value: unknown): boolean {
  if (isDataUrl(value)) return true;
  if (!value || typeof value !== "object") return false;
  if (Array.isArray(value)) return value.some((item) => historyItemContainsDataUrl(item));
  return Object.values(value).some((item) => historyItemContainsDataUrl(item));
}

async function sanitizeHistoryEntries(history: HistoryItem[]) {
  let changed = false;
  const sanitizedHistory: HistoryItem[] = [];

  for (const item of history) {
    const result = await sanitizeHistoryEntry(item as unknown as Record<string, unknown>);
    if (result.report.warnings.length) {
      console.warn(`[asset-history] sanitized history ${item.id}: ${result.report.warnings.join(", ")}`);
    }
    changed = changed || result.report.changed;
    sanitizedHistory.push(result.entry as unknown as HistoryItem);
  }

  return { history: sanitizedHistory, changed };
}

export async function readAssetHistoryDatabase(): Promise<AssetHistoryDatabase> {
  await ensureStoreDirs();
  const assetsFileExists = existsSync(files.assets);
  const historyFileExists = existsSync(files.history);
  const usageFileExists = existsSync(files.usage);
  const seededAssets = assetsFileExists ? [] : createMockAssets();
  const seededHistory = historyFileExists ? [] : createMockHistory();

  const assets = await readJsonFile<Asset[]>(files.assets, seededAssets);
  let history = await readJsonFile<HistoryItem[]>(files.history, seededHistory);
  const usage = await readJsonFile<UsageRecord[]>(files.usage, []);

  if (!assetsFileExists) await writeJsonFile(files.assets, assets);

  const needsHistorySanitize = history.some((item) => historyItemContainsDataUrl(item) || historyItemContainsBase64(item));
  if (needsHistorySanitize) {
    const result = await sanitizeHistoryEntries(history);
    history = result.history;
  }
  if (!historyFileExists || needsHistorySanitize) {
    await writeJsonFile(files.history, history);
  }
  if (!usageFileExists) await writeJsonFile(files.usage, usage);

  return { schemaVersion: ASSET_HISTORY_SCHEMA_VERSION, assets, history, usage };
}

async function writeAssets(assets: Asset[]) {
  await writeJsonFile(files.assets, assets);
}

async function writeHistory(history: HistoryItem[]) {
  await writeJsonFile(files.history, history);
}

async function writeUsage(usage: UsageRecord[]) {
  await writeJsonFile(files.usage, usage);
}

function normalizeQuery(value?: string | null) {
  return value?.trim().toLowerCase() ?? "";
}

function metadataText(metadata: Asset["metadata"], key: string) {
  const value = metadata?.[key];
  return typeof value === "string" ? value : "";
}

function assetMatchesQuery(asset: Asset, query: string) {
  if (!query) return true;

  const haystack = [
    asset.name,
    asset.description,
    asset.mediaType,
    asset.category,
    asset.tags.join(" "),
    typeof asset.metadata?.prompt === "string" ? asset.metadata.prompt : "",
    typeof asset.metadata?.modelName === "string" ? asset.metadata.modelName : "",
    metadataText(asset.metadata, "categoryLabel"),
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();

  return haystack.includes(query);
}

function parseCursorOffset(cursor?: string | null) {
  if (!cursor) return null;
  const offset = Number(cursor);
  return Number.isFinite(offset) && offset >= 0 ? Math.floor(offset) : null;
}

function paginate<T>(items: T[], params: { page?: number; pageSize: number; cursor?: string | null }) {
  const cursorOffset = parseCursorOffset(params.cursor);
  const start = cursorOffset ?? Math.max(0, (params.page ?? 1) - 1) * params.pageSize;
  const end = start + params.pageSize;
  return {
    items: items.slice(start, end),
    hasMore: end < items.length,
    nextCursor: end < items.length ? String(end) : null,
  };
}

function protectHistoryResponseItem(item: HistoryItem) {
  return stripDataUrlsFromHistoryEntry(item as unknown as Record<string, unknown>) as unknown as HistoryItem;
}

function protectAssetResponseItem(item: Asset) {
  return stripDataUrlsFromAsset(item as unknown as Record<string, unknown>) as unknown as Asset;
}

async function sanitizeHistoryForWrite(item: HistoryItem) {
  const result = await sanitizeHistoryEntry(item as unknown as Record<string, unknown>);
  if (result.report.warnings.length) {
    console.warn(`[asset-history] sanitized history ${item.id}: ${result.report.warnings.join(", ")}`);
  }
  return result.entry as unknown as HistoryItem;
}

async function prepareAssetForWrite(item: Asset) {
  const result = await prepareAssetMediaForWrite(item);
  if (result.warnings.length) {
    console.warn(`[asset-history] prepared asset ${item.id}: ${result.warnings.join(", ")}`);
  }
  return result.asset;
}

async function prepareAssetsForList(assets: Asset[]) {
  let changed = false;
  const nextAssets: Asset[] = [];

  for (const asset of assets) {
    if (asset.isDeleted || asset.mediaType !== "image") {
      nextAssets.push(asset);
      continue;
    }

    const result = await prepareAssetMediaForWrite(asset);
    if (result.warnings.length) {
      console.warn(`[asset-history] prepared asset ${asset.id}: ${result.warnings.join(", ")}`);
    }
    changed = changed || result.changed;
    nextAssets.push(result.asset);
  }

  if (changed) await writeAssets(nextAssets);
  return nextAssets;
}

export async function listAssets(params: AssetListParams = {}) {
  const database = await readAssetHistoryDatabase();
  const preparedAssets = await prepareAssetsForList(database.assets);
  const category = params.category ?? "all";
  const query = normalizeQuery(params.q);
  const page = params.page ?? 1;
  const pageSize = params.limit ?? params.pageSize ?? 30;

  const items = preparedAssets
    .filter((asset) => !asset.isDeleted)
    .filter((asset) => (params.scope ? asset.scope === params.scope : true))
    .filter((asset) => (params.mediaType ? asset.mediaType === params.mediaType : true))
    .filter((asset) => (category === "all" ? true : asset.category === category))
    .filter((asset) => assetMatchesQuery(asset, query))
    .sort((left, right) => {
      const leftTime = left.lastUsedAt ?? left.createdAt;
      const rightTime = right.lastUsedAt ?? right.createdAt;
      return rightTime.localeCompare(leftTime);
    });

  const pageResult = paginate(items, { page, pageSize, cursor: params.cursor });

  return {
    items: pageResult.items.map(protectAssetResponseItem),
    total: items.length,
    page,
    pageSize,
    hasMore: pageResult.hasMore,
    nextCursor: pageResult.nextCursor,
  };
}

export async function getAssetItem(assetId: string) {
  const database = await readAssetHistoryDatabase();
  const asset = database.assets.find((item) => item.id === assetId && !item.isDeleted);
  return asset ? protectAssetResponseItem(asset) : null;
}

export async function createAsset(input: Partial<Asset> & Pick<Asset, "name" | "mediaType" | "url">) {
  const database = await readAssetHistoryDatabase();
  const now = new Date().toISOString();
  const asset: Asset = {
    id: input.id ?? createId("asset"),
    userId: input.userId ?? DEFAULT_USER_ID,
    projectId: input.projectId ?? null,
    canvasId: input.canvasId ?? "canvas_001",
    name: input.name,
    description: input.description,
    mediaType: input.mediaType,
    category: input.category ?? "other",
    scope: input.scope ?? "personal",
    source: input.source ?? "imported",
    url: input.url,
    thumbnailUrl: input.thumbnailUrl ?? input.url,
    previewUrl: input.previewUrl ?? input.url,
    mediaRef: input.mediaRef,
    thumbnailRef: input.thumbnailRef,
    previewRef: input.previewRef,
    mimeType: input.mimeType,
    fileExt: input.fileExt,
    sizeBytes: input.sizeBytes,
    width: input.width,
    height: input.height,
    durationMs: input.durationMs,
    tags: input.tags ?? [],
    isFavorite: input.isFavorite ?? false,
    isDeleted: false,
    sourceHistoryId: input.sourceHistoryId ?? null,
    sourceRunId: input.sourceRunId ?? null,
    sourceNodeId: input.sourceNodeId ?? null,
    sourceAssetId: input.sourceAssetId ?? null,
    usedCount: input.usedCount ?? 0,
    lastUsedAt: input.lastUsedAt ?? null,
    createdAt: input.createdAt ?? now,
    updatedAt: input.updatedAt ?? now,
    deletedAt: null,
    metadata: input.metadata,
  };

  const preparedAsset = await prepareAssetForWrite(asset);
  await writeAssets([preparedAsset, ...database.assets]);
  return protectAssetResponseItem(preparedAsset);
}

export async function updateAsset(assetId: string, patch: Partial<Asset>) {
  const database = await readAssetHistoryDatabase();
  let updated: Asset | null = null;
  const nextAssets = database.assets.map((asset) => {
    if (asset.id !== assetId) return asset;
    updated = {
      ...asset,
      ...patch,
      id: asset.id,
      updatedAt: new Date().toISOString(),
    };
    return updated;
  });

  if (!updated) return null;
  const preparedUpdated = await prepareAssetForWrite(updated);
  const preparedAssets = nextAssets.map((asset) => (asset.id === preparedUpdated.id ? preparedUpdated : asset));
  await writeAssets(preparedAssets);
  return protectAssetResponseItem(preparedUpdated);
}

export async function softDeleteAsset(assetId: string) {
  const database = await readAssetHistoryDatabase();
  const asset = database.assets.find((item) => item.id === assetId);
  if (!asset) return null;

  const protectedRefs = new Set(
    database.assets
      .filter((item) => item.id !== assetId && !item.isDeleted)
      .flatMap((item) => [item.mediaRef, item.thumbnailRef, item.previewRef])
      .filter((ref): ref is string => typeof ref === "string" && ref.length > 0)
  );
  const archive = await archiveAssetMediaForDelete(asset, protectedRefs);
  if (archive.warnings.length) {
    console.warn(`[asset-history] archived deleted asset ${asset.id}: ${archive.warnings.join(", ")}`);
  }

  return updateAsset(assetId, {
    isDeleted: true,
    deletedAt: new Date().toISOString(),
    metadata: {
      ...(asset.metadata ?? {}),
      deletedMediaArchiveRefs: archive.refs,
      deletedMediaArchivedAt: new Date().toISOString(),
    },
  });
}

export async function recordAssetUse(assetId: string, canvasId: string, action: UsageRecord["action"] = "click_use") {
  const database = await readAssetHistoryDatabase();
  const targetAsset = database.assets.find((asset) => asset.id === assetId && !asset.isDeleted);
  if (!targetAsset) return null;

  const now = new Date().toISOString();
  const nextAssets = database.assets.map((asset) =>
    asset.id === assetId
      ? {
          ...asset,
          usedCount: asset.usedCount + 1,
          lastUsedAt: now,
          updatedAt: now,
        }
      : asset
  );
  const usage: UsageRecord = {
    id: createId("usage"),
    userId: DEFAULT_USER_ID,
    canvasId,
    targetType: "asset",
    targetId: assetId,
    action,
    createdAt: now,
  };

  await writeAssets(nextAssets);
  await writeUsage([usage, ...database.usage]);
  return usage;
}

function inferMediaType(file: File): AssetMediaType {
  if (file.type.startsWith("image/")) return "image";
  if (file.type.startsWith("video/")) return "video";
  if (file.type.startsWith("audio/")) return "audio";
  if (/\.txt$|\.md$|\.json$/i.test(file.name)) return "text";
  return "other";
}

function inferCategoryFromName(fileName: string): AssetCategory {
  if (/人物|角色|模特|人像|pose|person|model/i.test(fileName)) return "person";
  if (/场景|空间|房间|室内|户外|背景|scene|room|space|interior/i.test(fileName)) return "scene";
  if (/风格|参考|质感|色调|style|mood|reference/i.test(fileName)) return "style";
  if (/动物|宠物|猫|狗|鸟|鱼|animal|pet|cat|dog|bird|fish/i.test(fileName)) return "animal";
  if (/物品|产品|衣服|服装|鞋|包|object|product|clothes|fashion/i.test(fileName)) return "object";
  if (/人|模特|角色|pose|person/i.test(fileName)) return "person";
  if (/场景|空间|房间|scene|room/i.test(fileName)) return "scene";
  if (/风格|参考|style/i.test(fileName)) return "style";
  if (/动物|宠物|猫|狗|鸟|鱼|animal|pet|cat|dog|bird|fish/i.test(fileName)) return "animal";
  if (/物品|衣|裤|裙|鞋|包|object|product/i.test(fileName)) return "object";
  return "other";
}

function safeExtension(file: File) {
  const extension = extname(file.name).toLowerCase().replace(/[^a-z0-9.]/g, "");
  if (extension) return extension;
  if (file.type === "image/png") return ".png";
  if (file.type === "image/jpeg") return ".jpg";
  if (file.type === "image/webp") return ".webp";
  if (file.type === "video/mp4") return ".mp4";
  if (file.type === "audio/mpeg") return ".mp3";
  return ".bin";
}

export async function saveUploadedAsset(file: File, category?: AssetCategory) {
  await ensureStoreDirs();
  const id = createId("upload");
  const bytes = Buffer.from(await file.arrayBuffer());
  const stored = await storeAssetOriginal(bytes, file.type || "application/octet-stream");
  return createAsset({
    id,
    name: file.name.replace(/\.[^.]+$/, "") || file.name,
    mediaType: inferMediaType(file),
    category: category && category !== "all" ? category : inferCategoryFromName(file.name),
    scope: "personal",
    source: "upload",
    url: stored.url ?? "",
    thumbnailUrl: stored.thumbnailUrl,
    previewUrl: stored.previewUrl ?? stored.url,
    mediaRef: stored.mediaRef,
    thumbnailRef: stored.thumbnailRef,
    previewRef: stored.mediaRef,
    mimeType: file.type || "application/octet-stream",
    fileExt: safeExtension(file).replace(".", ""),
    sizeBytes: file.size,
    width: stored.width,
    height: stored.height,
    tags: ["上传"],
  });
}

export function calculateHistoryCounts(items: HistoryItem[], canvasId: string): HistoryCounts {
  return {
    image: items.filter((item) => item.canvasId === canvasId && !item.isDeleted && item.mediaType === "image" && item.status === "success").length,
    video: items.filter((item) => item.canvasId === canvasId && !item.isDeleted && item.mediaType === "video" && item.status === "success").length,
    audio: items.filter((item) => item.canvasId === canvasId && !item.isDeleted && item.mediaType === "audio" && item.status === "success").length,
  };
}

export async function listHistory(params: HistoryListParams) {
  const database = await readAssetHistoryDatabase();
  const page = params.page ?? 1;
  const pageSize = params.limit ?? params.pageSize ?? 30;
  const sort = params.sort ?? "desc";
  const items = database.history
    .filter((item) => item.canvasId === params.canvasId)
    .filter((item) => !item.isDeleted)
    .filter((item) => item.mediaType === params.mediaType)
    .sort((left, right) => (sort === "desc" ? right.createdAt.localeCompare(left.createdAt) : left.createdAt.localeCompare(right.createdAt)));

  const pageResult = paginate(items, { page, pageSize, cursor: params.cursor });

  return {
    items: pageResult.items.map(protectHistoryResponseItem),
    counts: calculateHistoryCounts(database.history, params.canvasId),
    total: items.length,
    hasMore: pageResult.hasMore,
    nextCursor: pageResult.nextCursor,
  };
}

export async function getHistoryItem(historyId: string) {
  const database = await readAssetHistoryDatabase();
  const item = database.history.find((historyItem) => historyItem.id === historyId && !historyItem.isDeleted);
  return item ? protectHistoryResponseItem(item) : null;
}

export async function createHistoryItem(input: Partial<HistoryItem> & Pick<HistoryItem, "canvasId" | "mediaType" | "status" | "source" | "title">) {
  const database = await readAssetHistoryDatabase();
  const now = new Date().toISOString();
  const item = await sanitizeHistoryForWrite({
    id: input.id ?? createId("history"),
    userId: input.userId ?? DEFAULT_USER_ID,
    projectId: input.projectId ?? null,
    canvasId: input.canvasId,
    mediaType: input.mediaType,
    status: input.status,
    source: input.source,
    title: input.title,
    url: input.url,
    thumbnailUrl: input.thumbnailUrl ?? input.url,
    previewUrl: input.previewUrl ?? input.url,
    mediaRef: input.mediaRef,
    thumbnailRef: input.thumbnailRef,
    previewRef: input.previewRef,
    mimeType: input.mimeType,
    sizeBytes: input.sizeBytes,
    nodeId: input.nodeId ?? null,
    runId: input.runId ?? null,
    assetId: input.assetId ?? null,
    prompt: input.prompt,
    negativePrompt: input.negativePrompt,
    modelName: input.modelName,
    modelVersion: input.modelVersion,
    params: input.params,
    width: input.width,
    height: input.height,
    durationMs: input.durationMs,
    seed: input.seed,
    costCredits: input.costCredits,
    errorCode: input.errorCode,
    errorMessage: input.errorMessage,
    isSavedToAsset: input.isSavedToAsset ?? false,
    savedAssetId: input.savedAssetId ?? null,
    isDeleted: false,
    createdAt: input.createdAt ?? now,
    updatedAt: input.updatedAt ?? now,
    deletedAt: null,
  });

  await writeHistory([item, ...database.history]);
  return protectHistoryResponseItem(item);
}

export async function updateHistoryItem(historyId: string, patch: Partial<HistoryItem>) {
  const database = await readAssetHistoryDatabase();
  let updated: HistoryItem | null = null;
  const nextHistory = database.history.map((item) => {
    if (item.id !== historyId) return item;
    updated = {
      ...item,
      ...patch,
      id: item.id,
      userId: item.userId,
      canvasId: item.canvasId,
      createdAt: item.createdAt,
      updatedAt: new Date().toISOString(),
    };
    return updated;
  });

  if (!updated) return null;
  const sanitizedUpdated = await sanitizeHistoryForWrite(updated);
  const sanitizedHistory = nextHistory.map((item) => (item.id === sanitizedUpdated.id ? sanitizedUpdated : item));
  await writeHistory(sanitizedHistory);
  return protectHistoryResponseItem(sanitizedUpdated);
}

export async function softDeleteHistoryItem(historyId: string) {
  return updateHistoryItem(historyId, {
    isDeleted: true,
    deletedAt: new Date().toISOString(),
  });
}

export async function batchSoftDeleteHistory(historyIds: string[]) {
  const database = await readAssetHistoryDatabase();
  const idSet = new Set(historyIds);
  const now = new Date().toISOString();
  const nextHistory = database.history.map((item) =>
    idSet.has(item.id)
      ? {
          ...item,
          isDeleted: true,
          deletedAt: now,
          updatedAt: now,
        }
      : item
  );
  await writeHistory(nextHistory);
  return { deleted: historyIds.length };
}

export async function saveHistoryToAsset(historyId: string) {
  const database = await readAssetHistoryDatabase();
  const history = database.history.find((item) => item.id === historyId && !item.isDeleted);
  if (!history?.url) return null;

  const existingAsset = database.assets.find((asset) => !asset.isDeleted && asset.sourceHistoryId === history.id);
  if (existingAsset) {
    await updateHistoryItem(historyId, {
      isSavedToAsset: true,
      savedAssetId: existingAsset.id,
    });
    return existingAsset;
  }

  if (history.isSavedToAsset && history.savedAssetId) {
    return database.assets.find((asset) => asset.id === history.savedAssetId) ?? null;
  }

  const asset = await createAsset({
    name: history.title,
    mediaType: history.mediaType,
    category: inferCategoryFromName(`${history.title} ${history.prompt ?? ""}`),
    scope: "personal",
    source: "saved_from_history",
    url: history.url,
    thumbnailUrl: history.thumbnailUrl ?? history.url,
    previewUrl: history.previewUrl ?? history.url,
    mediaRef: history.mediaRef,
    thumbnailRef: history.thumbnailRef,
    previewRef: history.previewRef,
    width: history.width,
    height: history.height,
    durationMs: history.durationMs,
    tags: ["历史保存"],
    sourceHistoryId: history.id,
    sourceRunId: history.runId ?? null,
    sourceNodeId: history.nodeId ?? null,
    metadata: {
      prompt: history.prompt,
      modelName: history.modelName,
    },
  });

  await updateHistoryItem(historyId, {
    isSavedToAsset: true,
    savedAssetId: asset.id,
  });

  return asset;
}

export async function batchSaveHistoryToAssets(historyIds: string[]) {
  const assets = [];
  for (const id of historyIds) {
    const asset = await saveHistoryToAsset(id);
    if (asset) assets.push(asset);
  }
  return assets;
}

export async function recordHistoryUse(historyId: string, canvasId: string) {
  const database = await readAssetHistoryDatabase();
  const targetHistory = database.history.find((item) => item.id === historyId && !item.isDeleted);
  if (!targetHistory) return null;

  const usage: UsageRecord = {
    id: createId("usage"),
    userId: DEFAULT_USER_ID,
    canvasId,
    targetType: "history",
    targetId: historyId,
    action: "click_use",
    createdAt: new Date().toISOString(),
  };

  await writeUsage([usage, ...database.usage]);
  return usage;
}

export function parseHistoryMediaType(value: string | null): HistoryMediaType {
  return isHistoryMediaType(value) ? value : "image";
}

export function parseAssetMediaType(value: unknown): AssetMediaType | null {
  return isAssetMediaType(value) ? value : null;
}

export function parseAssetCategory(value: unknown, fallback: AssetCategory = "other"): AssetCategory {
  return isAssetCategory(value) ? value : fallback;
}

export function parseAssetScope(value: unknown, fallback: AssetScope = "personal"): AssetScope {
  return isAssetScope(value) ? value : fallback;
}

export function parseAssetSource(value: unknown, fallback: AssetSource = "imported"): AssetSource {
  return isAssetSource(value) ? value : fallback;
}

export function parseHistoryStatus(value: unknown, fallback: HistoryStatus = "success"): HistoryStatus {
  return isHistoryStatus(value) ? value : fallback;
}

export function parseHistorySource(value: unknown, fallback: HistorySource = "canvas_import"): HistorySource {
  return isHistorySource(value) ? value : fallback;
}

export function parseUsageAction(value: unknown, fallback: UsageRecord["action"] = "click_use"): UsageRecord["action"] {
  return isUsageAction(value) ? value : fallback;
}
