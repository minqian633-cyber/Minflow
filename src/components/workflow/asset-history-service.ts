import { createMockAssets, createMockHistory } from "./asset-history-mock";
import { canUseDesktopAssetHistory, desktopAssetService, desktopHistoryService } from "./desktop-asset-history-service";
import type {
  Asset,
  AssetCategory,
  AssetListResult,
  AssetListParams,
  HistoryCounts,
  HistoryItem,
  HistoryListResult,
  HistoryListParams,
  HistoryUpdateInput,
  UsageRecord,
} from "./asset-history-types";

const ASSETS_KEY = "minai.workflow.assets.v1";
const HISTORY_KEY = "minai.workflow.history.v1";
const USAGE_KEY = "minai.workflow.usage.v1";
const DEFAULT_USER_ID = "user_001";

function createId(prefix: string) {
  const randomId =
    typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : Math.random().toString(36).slice(2);
  return `${prefix}_${Date.now()}_${randomId}`;
}

async function apiRequest<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...init,
    cache: "no-store",
    headers: init?.body instanceof FormData ? init.headers : { "Content-Type": "application/json", ...(init?.headers ?? {}) },
  });
  const payload = (await response.json().catch(() => ({}))) as { error?: unknown };

  if (!response.ok) {
    throw new Error(typeof payload.error === "string" ? payload.error : "api-request-failed");
  }

  return payload as T;
}

function readJson<T>(key: string, fallback: T): T {
  if (typeof localStorage === "undefined") return fallback;

  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJson<T>(key: string, value: T) {
  if (typeof localStorage === "undefined") return;
  localStorage.setItem(key, JSON.stringify(value));
}

function isDataUrl(value: unknown): value is string {
  return typeof value === "string" && /^data:[^,]+,/i.test(value);
}

function containsBase64DataUrl(value: unknown) {
  return typeof value === "string" && /data:[^,]+;base64,/i.test(value);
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

function sanitizeLocalHistoryInput<T extends Partial<HistoryItem>>(input: T): T {
  return stripDataUrls(input);
}

function ensureAssets() {
  const existing = readJson<Asset[] | null>(ASSETS_KEY, null);
  if (existing) return existing;
  const seeded = createMockAssets();
  writeJson(ASSETS_KEY, seeded);
  return seeded;
}

function ensureHistory() {
  const existing = readJson<HistoryItem[] | null>(HISTORY_KEY, null);
  if (existing) return existing;
  const seeded = createMockHistory();
  writeJson(HISTORY_KEY, seeded);
  return seeded;
}

function readUsage() {
  return readJson<UsageRecord[]>(USAGE_KEY, []);
}

function writeUsage(records: UsageRecord[]) {
  writeJson(USAGE_KEY, records);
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

function readFileAsDataUrl(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error ?? new Error("file-read-failed"));
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.readAsDataURL(file);
  });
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

function createAssetQuery(params: AssetListParams) {
  const query = new URLSearchParams();
  if (params.scope) query.set("scope", params.scope);
  if (params.category) query.set("category", params.category);
  if (params.mediaType) query.set("mediaType", params.mediaType);
  if (params.q) query.set("q", params.q);
  if (params.page) query.set("page", String(params.page));
  if (params.pageSize) query.set("pageSize", String(params.pageSize));
  if (params.limit) query.set("limit", String(params.limit));
  if (params.cursor) query.set("cursor", params.cursor);
  return query.toString();
}

function createHistoryQuery(params: HistoryListParams) {
  const query = new URLSearchParams();
  query.set("mediaType", params.mediaType);
  if (params.page) query.set("page", String(params.page));
  if (params.pageSize) query.set("pageSize", String(params.pageSize));
  if (params.limit) query.set("limit", String(params.limit));
  if (params.cursor) query.set("cursor", params.cursor);
  if (params.sort) query.set("sort", params.sort);
  return query.toString();
}

const localAssetService = {
  async listAssets(params: AssetListParams = {}): Promise<AssetListResult> {
    const query = normalizeQuery(params.q);
    const page = params.page ?? 1;
    const pageSize = params.limit ?? params.pageSize ?? 30;
    const category = params.category ?? "all";

    const items = ensureAssets()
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
      items: pageResult.items,
      total: items.length,
      page,
      pageSize,
      hasMore: pageResult.hasMore,
      nextCursor: pageResult.nextCursor,
    };
  },

  async createAsset(input: Partial<Asset> & Pick<Asset, "name" | "mediaType" | "url">) {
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

    writeJson(ASSETS_KEY, [asset, ...ensureAssets()]);
    return asset;
  },

  async uploadAsset(file: File, category?: AssetCategory) {
    const dataUrl = await readFileAsDataUrl(file);
    return localAssetService.createAsset({
      name: file.name.replace(/\.[^.]+$/, "") || file.name,
      mediaType: file.type.startsWith("video/") ? "video" : file.type.startsWith("audio/") ? "audio" : "image",
      category: category && category !== "all" ? category : inferCategoryFromName(file.name),
      scope: "personal",
      source: "upload",
      url: dataUrl,
      thumbnailUrl: dataUrl,
      previewUrl: dataUrl,
      mimeType: file.type || "application/octet-stream",
      fileExt: file.name.split(".").pop()?.toLowerCase(),
      sizeBytes: file.size,
      tags: ["上传"],
    });
  },

  async deleteAsset(assetId: string) {
    const now = new Date().toISOString();
    writeJson(
      ASSETS_KEY,
      ensureAssets().map((asset) =>
        asset.id === assetId
          ? {
              ...asset,
              isDeleted: true,
              deletedAt: now,
              updatedAt: now,
            }
          : asset
      )
    );
  },

  async updateAsset(assetId: string, patch: Partial<Asset>) {
    const now = new Date().toISOString();
    let updated: Asset | null = null;

    writeJson(
      ASSETS_KEY,
      ensureAssets().map((asset) => {
        if (asset.id !== assetId) return asset;
        updated = {
          ...asset,
          ...patch,
          id: asset.id,
          userId: asset.userId,
          createdAt: asset.createdAt,
          updatedAt: now,
        };
        return updated;
      })
    );

    return updated;
  },

  async recordUse(assetId: string, canvasId: string, action: UsageRecord["action"] = "click_use") {
    const now = new Date().toISOString();
    writeJson(
      ASSETS_KEY,
      ensureAssets().map((asset) =>
        asset.id === assetId
          ? {
              ...asset,
              usedCount: asset.usedCount + 1,
              lastUsedAt: now,
              updatedAt: now,
            }
          : asset
      )
    );
    writeUsage([
      {
        id: createId("usage"),
        userId: DEFAULT_USER_ID,
        canvasId,
        targetType: "asset",
        targetId: assetId,
        action,
        createdAt: now,
      },
      ...readUsage(),
    ]);
  },
};

function calculateHistoryCounts(items: HistoryItem[], canvasId: string): HistoryCounts {
  return {
    image: items.filter((item) => item.canvasId === canvasId && !item.isDeleted && item.mediaType === "image" && item.status === "success").length,
    video: items.filter((item) => item.canvasId === canvasId && !item.isDeleted && item.mediaType === "video" && item.status === "success").length,
    audio: items.filter((item) => item.canvasId === canvasId && !item.isDeleted && item.mediaType === "audio" && item.status === "success").length,
  };
}

const localHistoryService = {
  async listHistory(params: HistoryListParams): Promise<HistoryListResult> {
    const page = params.page ?? 1;
    const pageSize = params.limit ?? params.pageSize ?? 30;
    const sort = params.sort ?? "desc";
    const allItems = ensureHistory();
    const items = allItems
      .filter((item) => item.canvasId === params.canvasId)
      .filter((item) => !item.isDeleted)
      .filter((item) => item.mediaType === params.mediaType)
      .sort((left, right) => (sort === "desc" ? right.createdAt.localeCompare(left.createdAt) : left.createdAt.localeCompare(right.createdAt)));

    const pageResult = paginate(items, { page, pageSize, cursor: params.cursor });

    return {
      items: pageResult.items.map((item) => stripDataUrls(item)),
      counts: calculateHistoryCounts(allItems, params.canvasId),
      total: items.length,
      hasMore: pageResult.hasMore,
      nextCursor: pageResult.nextCursor,
    };
  },

  async createHistoryItem(input: Partial<HistoryItem> & Pick<HistoryItem, "canvasId" | "mediaType" | "status" | "source" | "title">) {
    const sanitizedInput = sanitizeLocalHistoryInput(input);
    const now = new Date().toISOString();
    const item: HistoryItem = {
      id: sanitizedInput.id ?? createId("history"),
      userId: sanitizedInput.userId ?? DEFAULT_USER_ID,
      projectId: sanitizedInput.projectId ?? null,
      canvasId: sanitizedInput.canvasId,
      mediaType: sanitizedInput.mediaType,
      status: sanitizedInput.status,
      source: sanitizedInput.source,
      title: sanitizedInput.title,
      url: sanitizedInput.url,
      thumbnailUrl: sanitizedInput.thumbnailUrl ?? sanitizedInput.url,
      previewUrl: sanitizedInput.previewUrl ?? sanitizedInput.url,
      mediaRef: sanitizedInput.mediaRef,
      thumbnailRef: sanitizedInput.thumbnailRef,
      previewRef: sanitizedInput.previewRef,
      mimeType: sanitizedInput.mimeType,
      sizeBytes: sanitizedInput.sizeBytes,
      nodeId: sanitizedInput.nodeId ?? null,
      runId: sanitizedInput.runId ?? null,
      assetId: sanitizedInput.assetId ?? null,
      prompt: sanitizedInput.prompt,
      negativePrompt: sanitizedInput.negativePrompt,
      modelName: sanitizedInput.modelName,
      modelVersion: sanitizedInput.modelVersion,
      params: sanitizedInput.params,
      width: sanitizedInput.width,
      height: sanitizedInput.height,
      durationMs: sanitizedInput.durationMs,
      seed: sanitizedInput.seed,
      costCredits: sanitizedInput.costCredits,
      errorCode: sanitizedInput.errorCode,
      errorMessage: sanitizedInput.errorMessage,
      isSavedToAsset: sanitizedInput.isSavedToAsset ?? false,
      savedAssetId: sanitizedInput.savedAssetId ?? null,
      isDeleted: false,
      createdAt: sanitizedInput.createdAt ?? now,
      updatedAt: sanitizedInput.updatedAt ?? now,
      deletedAt: null,
    };

    writeJson(HISTORY_KEY, [item, ...ensureHistory()]);
    return item;
  },

  async deleteHistoryItem(historyId: string) {
    const now = new Date().toISOString();
    writeJson(
      HISTORY_KEY,
      ensureHistory().map((item) =>
        item.id === historyId
          ? {
              ...item,
              isDeleted: true,
              deletedAt: now,
              updatedAt: now,
            }
          : item
      )
    );
  },

  async updateHistoryItem(historyId: string, patch: HistoryUpdateInput) {
    const sanitizedPatch = sanitizeLocalHistoryInput(patch);
    const now = new Date().toISOString();
    let updated: HistoryItem | null = null;
    writeJson(
      HISTORY_KEY,
      ensureHistory().map((item) => {
        if (item.id !== historyId) return item;
        updated = {
          ...item,
          ...sanitizedPatch,
          id: item.id,
          userId: item.userId,
          canvasId: item.canvasId,
          createdAt: item.createdAt,
          updatedAt: now,
        };
        return updated;
      })
    );
    return updated;
  },

  async batchDelete(historyIds: string[]) {
    const idSet = new Set(historyIds);
    const now = new Date().toISOString();
    writeJson(
      HISTORY_KEY,
      ensureHistory().map((item) =>
        idSet.has(item.id)
          ? {
              ...item,
              isDeleted: true,
              deletedAt: now,
              updatedAt: now,
            }
          : item
      )
    );
  },

  async saveToAsset(historyId: string) {
    const items = ensureHistory();
    const history = items.find((item) => item.id === historyId && !item.isDeleted);
    if (!history || !history.url) throw new Error("history-not-found");

    if (history.isSavedToAsset && history.savedAssetId) {
      return ensureAssets().find((asset) => asset.id === history.savedAssetId) ?? null;
    }

    const asset = await localAssetService.createAsset({
      name: history.title,
      mediaType: history.mediaType,
      category: inferCategoryFromName(`${history.title} ${history.prompt ?? ""}`),
      scope: "personal",
      source: "saved_from_history",
      url: history.url,
      thumbnailUrl: history.thumbnailUrl ?? history.url,
      previewUrl: history.previewUrl ?? history.url,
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

    writeJson(
      HISTORY_KEY,
      items.map((item) =>
        item.id === historyId
          ? {
              ...item,
              isSavedToAsset: true,
              savedAssetId: asset.id,
              updatedAt: new Date().toISOString(),
            }
          : item
      )
    );

    return asset;
  },

  async recordUse(historyId: string, canvasId: string) {
    writeUsage([
      {
        id: createId("usage"),
        userId: DEFAULT_USER_ID,
        canvasId,
        targetType: "history",
        targetId: historyId,
        action: "click_use",
        createdAt: new Date().toISOString(),
      },
      ...readUsage(),
    ]);
  },

  async batchSaveToAssets(historyIds: string[]) {
    const assets = [];
    for (const id of historyIds) {
      const asset = await localHistoryService.saveToAsset(id);
      if (asset) assets.push(asset);
    }
    return assets;
  },
};

export const assetService = {
  async listAssets(params: AssetListParams = {}) {
    if (canUseDesktopAssetHistory()) return desktopAssetService.listAssets(params);
    try {
      const query = createAssetQuery(params);
      return await apiRequest<AssetListResult>(`/api/assets${query ? `?${query}` : ""}`);
    } catch {
      return localAssetService.listAssets(params);
    }
  },

  async createAsset(input: Partial<Asset> & Pick<Asset, "name" | "mediaType" | "url">) {
    if (canUseDesktopAssetHistory()) return desktopAssetService.createAsset(input);
    try {
      const response = await apiRequest<{ item: Asset }>("/api/assets", {
        method: "POST",
        body: JSON.stringify(input),
      });
      return response.item;
    } catch {
      return localAssetService.createAsset(input);
    }
  },

  async uploadAsset(file: File, category?: AssetCategory) {
    if (canUseDesktopAssetHistory()) return desktopAssetService.uploadAsset(file, category);
    try {
      const formData = new FormData();
      formData.append("file", file);
      if (category) formData.append("category", category);
      const response = await apiRequest<{ item: Asset }>("/api/assets/upload", {
        method: "POST",
        body: formData,
      });
      return response.item;
    } catch {
      return localAssetService.uploadAsset(file, category);
    }
  },

  async deleteAsset(assetId: string) {
    if (canUseDesktopAssetHistory()) return desktopAssetService.deleteAsset(assetId);
    try {
      await apiRequest<{ ok: true }>(`/api/assets/${encodeURIComponent(assetId)}`, { method: "DELETE" });
    } catch {
      await localAssetService.deleteAsset(assetId);
    }
  },

  async updateAsset(assetId: string, patch: Partial<Asset>) {
    if (canUseDesktopAssetHistory()) return desktopAssetService.updateAsset(assetId, patch);
    try {
      const response = await apiRequest<{ item: Asset }>(`/api/assets/${encodeURIComponent(assetId)}`, {
        method: "PATCH",
        body: JSON.stringify(patch),
      });
      return response.item;
    } catch {
      return localAssetService.updateAsset(assetId, patch);
    }
  },

  async recordUse(assetId: string, canvasId: string, action: UsageRecord["action"] = "click_use") {
    if (canUseDesktopAssetHistory()) return desktopAssetService.recordUse(assetId, canvasId, action);
    try {
      await apiRequest<{ item: UsageRecord }>(`/api/assets/${encodeURIComponent(assetId)}/use`, {
        method: "POST",
        body: JSON.stringify({ canvasId, action }),
      });
    } catch {
      await localAssetService.recordUse(assetId, canvasId, action);
    }
  },
};

export const historyService = {
  async listHistory(params: HistoryListParams) {
    if (canUseDesktopAssetHistory()) return desktopHistoryService.listHistory(params);
    try {
      const query = createHistoryQuery(params);
      return await apiRequest<HistoryListResult>(`/api/canvases/${encodeURIComponent(params.canvasId)}/history?${query}`);
    } catch {
      return localHistoryService.listHistory(params);
    }
  },

  async createHistoryItem(input: Partial<HistoryItem> & Pick<HistoryItem, "canvasId" | "mediaType" | "status" | "source" | "title">) {
    if (canUseDesktopAssetHistory()) return desktopHistoryService.createHistoryItem(input);
    try {
      const response = await apiRequest<{ item: HistoryItem }>(`/api/canvases/${encodeURIComponent(input.canvasId)}/history`, {
        method: "POST",
        body: JSON.stringify(input),
      });
      return response.item;
    } catch {
      return localHistoryService.createHistoryItem(input);
    }
  },

  async deleteHistoryItem(historyId: string) {
    if (canUseDesktopAssetHistory()) return desktopHistoryService.deleteHistoryItem(historyId);
    try {
      await apiRequest<{ ok: true }>(`/api/history/${encodeURIComponent(historyId)}`, { method: "DELETE" });
    } catch {
      await localHistoryService.deleteHistoryItem(historyId);
    }
  },

  async updateHistoryItem(historyId: string, patch: HistoryUpdateInput) {
    if (canUseDesktopAssetHistory()) return desktopHistoryService.updateHistoryItem(historyId, patch);
    try {
      const response = await apiRequest<{ item: HistoryItem }>(`/api/history/${encodeURIComponent(historyId)}`, {
        method: "PATCH",
        body: JSON.stringify(patch),
      });
      return response.item;
    } catch {
      return localHistoryService.updateHistoryItem(historyId, patch);
    }
  },

  async batchDelete(historyIds: string[]) {
    if (canUseDesktopAssetHistory()) return desktopHistoryService.batchDelete(historyIds);
    try {
      await apiRequest<{ deleted: number }>("/api/history/batch-delete", {
        method: "POST",
        body: JSON.stringify({ ids: historyIds }),
      });
    } catch {
      await localHistoryService.batchDelete(historyIds);
    }
  },

  async saveToAsset(historyId: string) {
    if (canUseDesktopAssetHistory()) return desktopHistoryService.saveToAsset(historyId);
    try {
      const response = await apiRequest<{ item: Asset }>(`/api/history/${encodeURIComponent(historyId)}/save-to-asset`, {
        method: "POST",
      });
      return response.item;
    } catch {
      return localHistoryService.saveToAsset(historyId);
    }
  },

  async recordUse(historyId: string, canvasId: string) {
    if (canUseDesktopAssetHistory()) return desktopHistoryService.recordUse(historyId, canvasId);
    try {
      await apiRequest<{ item: UsageRecord }>(`/api/history/${encodeURIComponent(historyId)}/use`, {
        method: "POST",
        body: JSON.stringify({ canvasId }),
      });
    } catch {
      await localHistoryService.recordUse(historyId, canvasId);
    }
  },

  async batchSaveToAssets(historyIds: string[]) {
    if (canUseDesktopAssetHistory()) return desktopHistoryService.batchSaveToAssets(historyIds);
    try {
      const response = await apiRequest<{ items: Asset[] }>("/api/history/batch-save-to-assets", {
        method: "POST",
        body: JSON.stringify({ ids: historyIds }),
      });
      return response.items;
    } catch {
      return localHistoryService.batchSaveToAssets(historyIds);
    }
  },
};
