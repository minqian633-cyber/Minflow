"use client";

import { useCallback, useMemo, useRef, useState } from "react";
import { assetService } from "../asset-history-service";
import type { Asset } from "../asset-history-types";
import {
  getWorkflowAssetMetadata,
  type WorkflowAssetCategory,
} from "../canvas-core/workflow-asset-snapshot";
import { ASSET_HISTORY_LIST_CACHE_TTL_MS, ASSET_HISTORY_PAGE_LIMIT } from "./asset-history-panel-constants";

export type WorkflowLibraryTab = "inspiration" | "favorites" | "mine";

export type WorkflowsPanelState = {
  items: Asset[];
  activeTab: WorkflowLibraryTab;
  category: WorkflowAssetCategory;
  query: string;
  isLoading: boolean;
  isLoadingMore: boolean;
  hasMore: boolean;
  error?: string | null;
};

export type WorkflowPanelRefreshOptions = {
  force?: boolean;
  append?: boolean;
};

type WorkflowListCacheEntry = {
  items: Asset[];
  lastFetchedAt: number;
  isFetching: boolean;
  hasMore: boolean;
  nextCursor: string | null;
  error?: string | null;
  inFlightPromise?: Promise<void>;
};

function normalizeQuery(value: string) {
  return value.trim().toLowerCase();
}

function workflowAssetMatchesQuery(asset: Asset, query: string) {
  if (!query) return true;
  const metadata = getWorkflowAssetMetadata(asset);
  const haystack = [
    asset.name,
    asset.description,
    asset.tags.join(" "),
    metadata?.categoryLabel,
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();

  return haystack.includes(query);
}

function workflowAssetMatchesView(
  asset: Asset,
  tab: WorkflowLibraryTab,
  category: WorkflowAssetCategory,
  query: string
) {
  if (tab === "inspiration") return false;
  const metadata = getWorkflowAssetMetadata(asset);
  if (!metadata) return false;
  if (tab === "favorites" && !asset.isFavorite) return false;
  if (category !== "all" && metadata.category !== category) return false;
  return workflowAssetMatchesQuery(asset, query);
}

export function useWorkflowsPanel() {
  const [items, setItems] = useState<Asset[]>([]);
  const [activeTab, setActiveTab] = useState<WorkflowLibraryTab>("inspiration");
  const [category, setCategory] = useState<WorkflowAssetCategory>("all");
  const [query, setQuery] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const listCacheRef = useRef<globalThis.Map<string, WorkflowListCacheEntry>>(new globalThis.Map());
  const activeListKeyRef = useRef("");

  const refreshWorkflows = useCallback(async (options: WorkflowPanelRefreshOptions = {}) => {
    const normalizedQuery = normalizeQuery(query);
    const cacheKey = JSON.stringify({ scope: "personal", mediaType: "workflow", activeTab, category, q: normalizedQuery });
    activeListKeyRef.current = cacheKey;
    let cached = listCacheRef.current.get(cacheKey);
    const isAppend = Boolean(options.append);
    const isFresh = cached && Date.now() - cached.lastFetchedAt < ASSET_HISTORY_LIST_CACHE_TTL_MS;

    if (!isAppend && cached) {
      setItems(cached.items);
      setHasMore(cached.hasMore);
      setError(null);
      setIsLoading(false);
      if (!options.force && isFresh) return;
    }

    if (cached?.isFetching && cached.inFlightPromise) {
      return cached.inFlightPromise;
    }

    if (isAppend && (!cached?.hasMore || !cached.nextCursor)) {
      return;
    }

    if (!cached) {
      cached = {
        items: [],
        lastFetchedAt: 0,
        isFetching: false,
        hasMore: false,
        nextCursor: null,
      };
      listCacheRef.current.set(cacheKey, cached);
    }

    const cursor = isAppend ? cached.nextCursor : null;
    if (isAppend) {
      setIsLoadingMore(true);
    } else if (cached.items.length === 0) {
      setIsLoading(true);
    }
    setError(null);

    const request = (async () => {
      try {
        const result = await assetService.listAssets({
          scope: "personal",
          mediaType: "workflow",
          limit: ASSET_HISTORY_PAGE_LIMIT,
          cursor,
        });
        const filteredItems = result.items.filter((asset) =>
          workflowAssetMatchesView(asset, activeTab, category, normalizedQuery)
        );
        const previousItems = listCacheRef.current.get(cacheKey)?.items ?? [];
        const nextEntry: WorkflowListCacheEntry = {
          items: isAppend ? [...previousItems, ...filteredItems] : filteredItems,
          lastFetchedAt: Date.now(),
          isFetching: false,
          hasMore: Boolean(result.hasMore),
          nextCursor: result.nextCursor ?? null,
          error: null,
        };
        listCacheRef.current.set(cacheKey, nextEntry);
        if (activeListKeyRef.current === cacheKey) {
          setItems(nextEntry.items);
          setHasMore(nextEntry.hasMore);
          setError(null);
        }
      } catch {
        const failedEntry = listCacheRef.current.get(cacheKey);
        if (failedEntry) {
          failedEntry.isFetching = false;
          failedEntry.inFlightPromise = undefined;
          failedEntry.error = "工作流加载失败，请稍后重试。";
        }
        if (activeListKeyRef.current === cacheKey) {
          setError("工作流加载失败，请稍后重试。");
        }
      } finally {
        const currentEntry = listCacheRef.current.get(cacheKey);
        if (currentEntry) {
          currentEntry.isFetching = false;
          currentEntry.inFlightPromise = undefined;
        }
        if (activeListKeyRef.current === cacheKey) {
          setIsLoading(false);
          setIsLoadingMore(false);
        }
      }
    })();

    cached.isFetching = true;
    cached.inFlightPromise = request;
    listCacheRef.current.set(cacheKey, cached);
    return request;
  }, [activeTab, category, query]);

  const clearWorkflowListCache = useCallback(() => {
    listCacheRef.current.clear();
  }, []);

  const toggleWorkflowFavorite = useCallback(async (asset: Asset) => {
    const nextFavorite = !asset.isFavorite;
    setItems((currentItems) =>
      currentItems
        .map((item) => (item.id === asset.id ? { ...item, isFavorite: nextFavorite } : item))
        .filter((item) => activeTab !== "favorites" || item.isFavorite)
    );
    listCacheRef.current.clear();

    try {
      await assetService.updateAsset(asset.id, { isFavorite: nextFavorite });
    } catch (error) {
      console.warn("[workflow-canvas] failed to update workflow favorite", error);
      setError("收藏更新失败，请稍后重试。");
      void refreshWorkflows({ force: true });
    }
  }, [activeTab, refreshWorkflows]);

  const deleteWorkflowAsset = useCallback(async (asset: Asset) => {
    const previousItems = items;
    setItems((currentItems) => currentItems.filter((item) => item.id !== asset.id));
    listCacheRef.current.clear();

    try {
      await assetService.deleteAsset(asset.id);
    } catch (error) {
      console.warn("[workflow-canvas] failed to delete workflow asset", error);
      setItems(previousItems);
      setError("工作流删除失败，请稍后重试。");
      void refreshWorkflows({ force: true });
    }
  }, [items, refreshWorkflows]);

  const state = useMemo<WorkflowsPanelState>(
    () => ({
      items,
      activeTab,
      category,
      query,
      isLoading,
      isLoadingMore,
      hasMore,
      error,
    }),
    [activeTab, category, error, hasMore, isLoading, isLoadingMore, items, query]
  );

  return {
    state,
    items,
    activeTab,
    category,
    query,
    setActiveTab,
    setCategory,
    setQuery,
    refreshWorkflows,
    clearWorkflowListCache,
    toggleWorkflowFavorite,
    deleteWorkflowAsset,
  };
}
