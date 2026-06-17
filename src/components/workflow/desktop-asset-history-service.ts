import { canUseDesktopAssetStorage, storeDesktopAssetMedia } from "./desktop-asset-storage";
import type {
  Asset,
  AssetCategory,
  AssetListParams,
  AssetListResult,
  AssetMediaType,
  HistoryCounts,
  HistoryItem,
  HistoryListParams,
  HistoryListResult,
  HistoryUpdateInput,
  UsageRecord,
} from "./asset-history-types";

type TauriCoreApi = typeof import("@tauri-apps/api/core");

type DesktopAssetHistoryStore = {
  assets: Asset[];
  history: HistoryItem[];
  usage: UsageRecord[];
};

type DesktopStorePayload = {
  assets?: unknown;
  history?: unknown;
  usage?: unknown;
};

type DesktopResolvedMediaRef = {
  mediaRef?: string;
  filePath?: string;
};

type MediaBackedInput = {
  url?: string;
  thumbnailUrl?: string;
  previewUrl?: string;
  mediaRef?: string;
  thumbnailRef?: string;
  previewRef?: string;
  mimeType?: string;
  sizeBytes?: number;
};

const DEFAULT_USER_ID = "user_001";

export function canUseDesktopAssetHistory() {
  return canUseDesktopAssetStorage();
}

async function getTauriCore(): Promise<TauriCoreApi> {
  return import("@tauri-apps/api/core");
}

function createId(prefix: string) {
  const randomId =
    typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : Math.random().toString(36).slice(2);
  return `${prefix}_${Date.now()}_${randomId}`;
}

function readString(value: unknown) {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function readStoreArray<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

async function readDesktopStore(): Promise<DesktopAssetHistoryStore> {
  const { invoke } = await getTauriCore();
  const payload = await invoke<DesktopStorePayload>("read_desktop_asset_history_store");
  return {
    assets: readStoreArray<Asset>(payload.assets),
    history: readStoreArray<HistoryItem>(payload.history),
    usage: readStoreArray<UsageRecord>(payload.usage),
  };
}

function isDataUrl(value: unknown): value is string {
  return typeof value === "string" && /^data:[^,]+,/i.test(value);
}

function containsBase64DataUrl(value: unknown): boolean {
  return typeof value === "string" && /data:[^,]+;base64,|;base64,/i.test(value);
}

function stripDataUrls<T>(value: T): T {
  if (isDataUrl(value)) return undefined as T;
  if (containsBase64DataUrl(value)) return "[data-url-removed]" as T;
  if (Array.isArray(value)) return value.map(stripDataUrls).filter((item) => item !== undefined) as T;
  if (value && typeof value === "object") {
    const next: Record<string, unknown> = {};
    for (const [key, nestedValue] of Object.entries(value)) {
      const sanitizedValue = stripDataUrls(nestedValue);
      if (sanitizedValue !== undefined) next[key] = sanitizedValue;
    }
    return next as T;
  }
  return value;
}

function maybeMediaRef(value?: string | null) {
  if (!value) return undefined;
  const normalized = value.replace(/^\/+/, "");
  return /^(assets|history)\/(originals|thumbnails)\//.test(normalized) ? normalized : undefined;
}

function collectMediaRefs(record: MediaBackedInput) {
  return [record.mediaRef, record.thumbnailRef, record.previewRef, maybeMediaRef(record.url), maybeMediaRef(record.thumbnailUrl), maybeMediaRef(record.previewUrl)].filter(
    (value): value is string => Boolean(value)
  );
}

async function resolveDesktopMediaRefUrls(records: MediaBackedInput[]) {
  const refs = Array.from(new Set(records.flatMap(collectMediaRefs)));
  if (refs.length === 0) return new Map<string, string>();

  const { convertFileSrc, invoke } = await getTauriCore();
  const resolved = await invoke<DesktopResolvedMediaRef[]>("resolve_desktop_media_refs", {
    input: { mediaRefs: refs },
  });
  const map = new Map<string, string>();
  for (const item of resolved) {
    const mediaRef = readString(item.mediaRef);
    const filePath = readString(item.filePath);
    if (mediaRef && filePath) map.set(mediaRef, convertFileSrc(filePath));
  }
  return map;
}

function displayUrl(value: string | undefined, ref: string | undefined, refUrls: ReadonlyMap<string, string>) {
  const mediaRef = ref ?? maybeMediaRef(value);
  if (mediaRef) return refUrls.get(mediaRef) ?? value;
  return isDataUrl(value) ? undefined : value;
}

async function hydrateAssets(assets: Asset[]) {
  const refUrls = await resolveDesktopMediaRefUrls(assets);
  return assets.map((asset) => {
    const url = displayUrl(asset.url, asset.mediaRef, refUrls) ?? asset.url;
    const thumbnailUrl = displayUrl(asset.thumbnailUrl, asset.thumbnailRef, refUrls) ?? url;
    const previewUrl = displayUrl(asset.previewUrl, asset.previewRef, refUrls) ?? url;
    return { ...asset, url, thumbnailUrl, previewUrl };
  });
}

async function hydrateHistory(history: HistoryItem[]) {
  const refUrls = await resolveDesktopMediaRefUrls(history);
  return history.map((item) => {
    const url = displayUrl(item.url, item.mediaRef, refUrls);
    const thumbnailUrl = displayUrl(item.thumbnailUrl, item.thumbnailRef, refUrls) ?? url;
    const previewUrl = displayUrl(item.previewUrl, item.previewRef, refUrls) ?? url;
    return { ...item, url, thumbnailUrl, previewUrl };
  });
}

function prepareAssetForStorage(asset: Asset): Asset {
  const next = stripDataUrls({ ...asset });
  if (next.mediaRef) {
    next.url = next.mediaRef;
    next.previewRef = next.previewRef ?? next.mediaRef;
    next.previewUrl = next.previewRef;
    if (next.mediaType === "image") {
      next.thumbnailRef = next.thumbnailRef ?? next.mediaRef;
      next.thumbnailUrl = next.thumbnailRef;
    }
  }
  if (next.thumbnailRef) next.thumbnailUrl = next.thumbnailRef;
  if (next.previewRef) next.previewUrl = next.previewRef;
  return next;
}

function prepareHistoryForStorage(item: HistoryItem): HistoryItem {
  const next = stripDataUrls({ ...item });
  if (next.mediaRef) {
    next.url = next.mediaRef;
    next.previewRef = next.previewRef ?? next.mediaRef;
    next.previewUrl = next.previewRef;
    if (next.mediaType === "image") {
      next.thumbnailRef = next.thumbnailRef ?? next.mediaRef;
      next.thumbnailUrl = next.thumbnailRef;
    }
  }
  if (next.thumbnailRef) next.thumbnailUrl = next.thumbnailRef;
  if (next.previewRef) next.previewUrl = next.previewRef;
  return next;
}

async function writeDesktopStore(store: DesktopAssetHistoryStore) {
  const { invoke } = await getTauriCore();
  await invoke("write_desktop_asset_history_store", {
    input: {
      assets: store.assets.map(prepareAssetForStorage),
      history: store.history.map(prepareHistoryForStorage),
      usage: store.usage,
    },
  });
}

async function blobFromUrl(url: string) {
  const response = await fetch(url);
  if (!response.ok) throw new Error("desktop-media-source-fetch-failed");
  return response.blob();
}

function fileStem(value?: string | null) {
  return (value ?? "desktop-media").replace(/\.[^.]+$/, "").replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_").trim() || "desktop-media";
}

function extensionForMimeType(mimeType?: string) {
  switch (mimeType?.toLowerCase()) {
    case "image/jpeg":
    case "image/jpg":
      return "jpg";
    case "image/png":
      return "png";
    case "image/webp":
      return "webp";
    case "image/gif":
      return "gif";
    case "image/svg+xml":
      return "svg";
    case "video/mp4":
      return "mp4";
    case "video/webm":
      return "webm";
    case "audio/mpeg":
      return "mp3";
    case "audio/wav":
      return "wav";
    default:
      return "bin";
  }
}

async function prepareMediaBackedInput<T extends MediaBackedInput>(
  input: T,
  options: { fileName?: string; mediaType?: AssetMediaType | HistoryItem["mediaType"] } = {}
): Promise<T> {
  const next = { ...input };
  const sourceUrl = readString(next.url);
  const shouldStoreUrl = Boolean(sourceUrl && (/^data:[^,]+,/i.test(sourceUrl) || sourceUrl.startsWith("blob:")));

  if (sourceUrl && shouldStoreUrl) {
    const blob = await blobFromUrl(sourceUrl);
    const mimeType = blob.type || next.mimeType || "application/octet-stream";
    const fileName = `${fileStem(options.fileName)}.${extensionForMimeType(mimeType)}`;
    const stored = await storeDesktopAssetMedia(blob, fileName, mimeType);
    next.mediaRef = stored.mediaRef ?? next.mediaRef;
    next.previewRef = next.mediaRef;
    next.thumbnailRef = options.mediaType === "image" ? next.mediaRef : next.thumbnailRef;
    next.url = next.mediaRef ?? next.url;
    next.previewUrl = next.previewRef ?? next.url;
    next.thumbnailUrl = next.thumbnailRef ?? next.thumbnailUrl;
    next.mimeType = next.mimeType ?? stored.mimeType;
    next.sizeBytes = next.sizeBytes ?? stored.sizeBytes;
  }

  if (next.mediaRef) {
    next.url = next.mediaRef;
    next.previewRef = next.previewRef ?? next.mediaRef;
    next.previewUrl = next.previewRef;
    if (options.mediaType === "image") {
      next.thumbnailRef = next.thumbnailRef ?? next.mediaRef;
      next.thumbnailUrl = next.thumbnailRef;
    }
  }

  return stripDataUrls(next);
}

function normalizeQuery(value?: string) {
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

function inferMediaType(file: File): AssetMediaType {
  if (file.type.startsWith("image/")) return "image";
  if (file.type.startsWith("video/")) return "video";
  if (file.type.startsWith("audio/")) return "audio";
  if (/\.txt$|\.md$|\.json$/i.test(file.name)) return "text";
  return "other";
}

function calculateHistoryCounts(items: HistoryItem[], canvasId: string): HistoryCounts {
  return {
    image: items.filter((item) => item.canvasId === canvasId && !item.isDeleted && item.mediaType === "image" && item.status === "success").length,
    video: items.filter((item) => item.canvasId === canvasId && !item.isDeleted && item.mediaType === "video" && item.status === "success").length,
    audio: items.filter((item) => item.canvasId === canvasId && !item.isDeleted && item.mediaType === "audio" && item.status === "success").length,
  };
}

export const desktopAssetService = {
  async listAssets(params: AssetListParams = {}): Promise<AssetListResult> {
    const store = await readDesktopStore();
    const category = params.category ?? "all";
    const query = normalizeQuery(params.q);
    const page = params.page ?? 1;
    const pageSize = params.limit ?? params.pageSize ?? 30;
    const filtered = store.assets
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
    const pageResult = paginate(filtered, { page, pageSize, cursor: params.cursor });
    const items = await hydrateAssets(pageResult.items);

    return {
      items,
      total: filtered.length,
      page,
      pageSize,
      hasMore: pageResult.hasMore,
      nextCursor: pageResult.nextCursor,
    };
  },

  async createAsset(input: Partial<Asset> & Pick<Asset, "name" | "mediaType" | "url">) {
    const store = await readDesktopStore();
    const now = new Date().toISOString();
    const prepared = await prepareMediaBackedInput(input, { fileName: input.name, mediaType: input.mediaType });
    const asset: Asset = {
      id: prepared.id ?? createId("asset"),
      userId: prepared.userId ?? DEFAULT_USER_ID,
      projectId: prepared.projectId ?? null,
      canvasId: prepared.canvasId ?? "canvas_001",
      name: prepared.name,
      description: prepared.description,
      mediaType: prepared.mediaType,
      category: prepared.category ?? "other",
      scope: prepared.scope ?? "personal",
      source: prepared.source ?? "imported",
      url: prepared.url,
      thumbnailUrl: prepared.thumbnailUrl ?? prepared.url,
      previewUrl: prepared.previewUrl ?? prepared.url,
      mediaRef: prepared.mediaRef,
      thumbnailRef: prepared.thumbnailRef,
      previewRef: prepared.previewRef,
      mimeType: prepared.mimeType,
      fileExt: prepared.fileExt,
      sizeBytes: prepared.sizeBytes,
      width: prepared.width,
      height: prepared.height,
      durationMs: prepared.durationMs,
      tags: prepared.tags ?? [],
      isFavorite: prepared.isFavorite ?? false,
      isDeleted: false,
      sourceHistoryId: prepared.sourceHistoryId ?? null,
      sourceRunId: prepared.sourceRunId ?? null,
      sourceNodeId: prepared.sourceNodeId ?? null,
      sourceAssetId: prepared.sourceAssetId ?? null,
      usedCount: prepared.usedCount ?? 0,
      lastUsedAt: prepared.lastUsedAt ?? null,
      createdAt: prepared.createdAt ?? now,
      updatedAt: prepared.updatedAt ?? now,
      deletedAt: null,
      metadata: prepared.metadata,
    };

    await writeDesktopStore({ ...store, assets: [asset, ...store.assets] });
    return (await hydrateAssets([asset]))[0];
  },

  async uploadAsset(file: File, category?: AssetCategory) {
    const mediaType = inferMediaType(file);
    const stored = await storeDesktopAssetMedia(file, file.name, file.type || "application/octet-stream");
    return desktopAssetService.createAsset({
      name: file.name.replace(/\.[^.]+$/, "") || file.name,
      mediaType,
      category: category && category !== "all" ? category : inferCategoryFromName(file.name),
      scope: "personal",
      source: "upload",
      url: stored.mediaRef ?? stored.imageUrl,
      mediaRef: stored.mediaRef,
      thumbnailUrl: mediaType === "image" ? stored.mediaRef : undefined,
      thumbnailRef: mediaType === "image" ? stored.mediaRef : undefined,
      previewUrl: stored.mediaRef,
      previewRef: stored.mediaRef,
      mimeType: file.type || stored.mimeType || "application/octet-stream",
      fileExt: file.name.split(".").pop()?.toLowerCase(),
      sizeBytes: file.size || stored.sizeBytes,
      tags: ["上传"],
    });
  },

  async deleteAsset(assetId: string) {
    const store = await readDesktopStore();
    const now = new Date().toISOString();
    await writeDesktopStore({
      ...store,
      assets: store.assets.map((asset) =>
        asset.id === assetId
          ? {
              ...asset,
              isDeleted: true,
              deletedAt: now,
              updatedAt: now,
            }
          : asset
      ),
    });
  },

  async updateAsset(assetId: string, patch: Partial<Asset>) {
    const store = await readDesktopStore();
    let updated: Asset | null = null;
    const nextAssets: Asset[] = [];

    for (const asset of store.assets) {
      if (asset.id !== assetId) {
        nextAssets.push(asset);
        continue;
      }
      const prepared = await prepareMediaBackedInput({ ...asset, ...patch, id: asset.id }, { fileName: patch.name ?? asset.name, mediaType: patch.mediaType ?? asset.mediaType });
      updated = {
        ...asset,
        ...prepared,
        id: asset.id,
        userId: asset.userId,
        createdAt: asset.createdAt,
        updatedAt: new Date().toISOString(),
      };
      nextAssets.push(updated);
    }

    if (!updated) return null;
    await writeDesktopStore({ ...store, assets: nextAssets });
    return (await hydrateAssets([updated]))[0];
  },

  async recordUse(assetId: string, canvasId: string, action: UsageRecord["action"] = "click_use") {
    const store = await readDesktopStore();
    const targetAsset = store.assets.find((asset) => asset.id === assetId && !asset.isDeleted);
    if (!targetAsset) return;

    const now = new Date().toISOString();
    const usage: UsageRecord = {
      id: createId("usage"),
      userId: DEFAULT_USER_ID,
      canvasId,
      targetType: "asset",
      targetId: assetId,
      action,
      createdAt: now,
    };
    await writeDesktopStore({
      assets: store.assets.map((asset) =>
        asset.id === assetId
          ? {
              ...asset,
              usedCount: asset.usedCount + 1,
              lastUsedAt: now,
              updatedAt: now,
            }
          : asset
      ),
      history: store.history,
      usage: [usage, ...store.usage],
    });
  },
};

export const desktopHistoryService = {
  async listHistory(params: HistoryListParams): Promise<HistoryListResult> {
    const store = await readDesktopStore();
    const page = params.page ?? 1;
    const pageSize = params.limit ?? params.pageSize ?? 30;
    const sort = params.sort ?? "desc";
    const filtered = store.history
      .filter((item) => item.canvasId === params.canvasId)
      .filter((item) => !item.isDeleted)
      .filter((item) => item.mediaType === params.mediaType)
      .sort((left, right) => (sort === "desc" ? right.createdAt.localeCompare(left.createdAt) : left.createdAt.localeCompare(right.createdAt)));
    const pageResult = paginate(filtered, { page, pageSize, cursor: params.cursor });
    const items = await hydrateHistory(pageResult.items);

    return {
      items,
      counts: calculateHistoryCounts(store.history, params.canvasId),
      total: filtered.length,
      hasMore: pageResult.hasMore,
      nextCursor: pageResult.nextCursor,
    };
  },

  async createHistoryItem(input: Partial<HistoryItem> & Pick<HistoryItem, "canvasId" | "mediaType" | "status" | "source" | "title">) {
    const store = await readDesktopStore();
    const now = new Date().toISOString();
    const prepared = await prepareMediaBackedInput(input, { fileName: input.title, mediaType: input.mediaType });
    const item: HistoryItem = {
      id: prepared.id ?? createId("history"),
      userId: prepared.userId ?? DEFAULT_USER_ID,
      projectId: prepared.projectId ?? null,
      canvasId: prepared.canvasId,
      mediaType: prepared.mediaType,
      status: prepared.status,
      source: prepared.source,
      title: prepared.title,
      url: prepared.url,
      thumbnailUrl: prepared.thumbnailUrl ?? prepared.url,
      previewUrl: prepared.previewUrl ?? prepared.url,
      mediaRef: prepared.mediaRef,
      thumbnailRef: prepared.thumbnailRef,
      previewRef: prepared.previewRef,
      mimeType: prepared.mimeType,
      sizeBytes: prepared.sizeBytes,
      nodeId: prepared.nodeId ?? null,
      runId: prepared.runId ?? null,
      assetId: prepared.assetId ?? null,
      prompt: prepared.prompt,
      negativePrompt: prepared.negativePrompt,
      modelName: prepared.modelName,
      modelVersion: prepared.modelVersion,
      params: prepared.params,
      width: prepared.width,
      height: prepared.height,
      durationMs: prepared.durationMs,
      seed: prepared.seed,
      costCredits: prepared.costCredits,
      errorCode: prepared.errorCode,
      errorMessage: prepared.errorMessage,
      isSavedToAsset: prepared.isSavedToAsset ?? false,
      savedAssetId: prepared.savedAssetId ?? null,
      isDeleted: false,
      createdAt: prepared.createdAt ?? now,
      updatedAt: prepared.updatedAt ?? now,
      deletedAt: null,
    };

    await writeDesktopStore({ ...store, history: [item, ...store.history] });
    return (await hydrateHistory([item]))[0];
  },

  async deleteHistoryItem(historyId: string) {
    const store = await readDesktopStore();
    const now = new Date().toISOString();
    await writeDesktopStore({
      ...store,
      history: store.history.map((item) =>
        item.id === historyId
          ? {
              ...item,
              isDeleted: true,
              deletedAt: now,
              updatedAt: now,
            }
          : item
      ),
    });
  },

  async updateHistoryItem(historyId: string, patch: HistoryUpdateInput) {
    const store = await readDesktopStore();
    let updated: HistoryItem | null = null;
    const nextHistory: HistoryItem[] = [];

    for (const item of store.history) {
      if (item.id !== historyId) {
        nextHistory.push(item);
        continue;
      }
      const prepared = await prepareMediaBackedInput({ ...item, ...patch, id: item.id }, { fileName: patch.title ?? item.title, mediaType: patch.mediaType ?? item.mediaType });
      updated = {
        ...item,
        ...prepared,
        id: item.id,
        userId: item.userId,
        canvasId: item.canvasId,
        createdAt: item.createdAt,
        updatedAt: new Date().toISOString(),
      };
      nextHistory.push(updated);
    }

    if (!updated) return null;
    await writeDesktopStore({ ...store, history: nextHistory });
    return (await hydrateHistory([updated]))[0];
  },

  async batchDelete(historyIds: string[]) {
    const store = await readDesktopStore();
    const idSet = new Set(historyIds);
    const now = new Date().toISOString();
    await writeDesktopStore({
      ...store,
      history: store.history.map((item) =>
        idSet.has(item.id)
          ? {
              ...item,
              isDeleted: true,
              deletedAt: now,
              updatedAt: now,
            }
          : item
      ),
    });
  },

  async saveToAsset(historyId: string) {
    const store = await readDesktopStore();
    const history = store.history.find((item) => item.id === historyId && !item.isDeleted);
    if (!history?.url) return null;

    const existingAsset = store.assets.find((asset) => !asset.isDeleted && asset.sourceHistoryId === history.id);
    if (existingAsset) {
      await desktopHistoryService.updateHistoryItem(historyId, {
        isSavedToAsset: true,
        savedAssetId: existingAsset.id,
      });
      return (await hydrateAssets([existingAsset]))[0];
    }

    if (history.isSavedToAsset && history.savedAssetId) {
      const saved = store.assets.find((asset) => asset.id === history.savedAssetId) ?? null;
      return saved ? (await hydrateAssets([saved]))[0] : null;
    }

    const asset = await desktopAssetService.createAsset({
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

    await desktopHistoryService.updateHistoryItem(historyId, {
      isSavedToAsset: true,
      savedAssetId: asset.id,
    });

    return asset;
  },

  async recordUse(historyId: string, canvasId: string) {
    const store = await readDesktopStore();
    const targetHistory = store.history.find((item) => item.id === historyId && !item.isDeleted);
    if (!targetHistory) return;

    const usage: UsageRecord = {
      id: createId("usage"),
      userId: DEFAULT_USER_ID,
      canvasId,
      targetType: "history",
      targetId: historyId,
      action: "click_use",
      createdAt: new Date().toISOString(),
    };
    await writeDesktopStore({ ...store, usage: [usage, ...store.usage] });
  },

  async batchSaveToAssets(historyIds: string[]) {
    const assets: Asset[] = [];
    for (const id of historyIds) {
      const asset = await desktopHistoryService.saveToAsset(id);
      if (asset) assets.push(asset);
    }
    return assets;
  },
};
