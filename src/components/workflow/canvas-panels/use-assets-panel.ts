import { useCallback, useMemo, useRef, useState } from "react";
import { assetService } from "../asset-history-service";
import type { Asset, AssetCategory } from "../asset-history-types";
import { ASSET_HISTORY_LIST_CACHE_TTL_MS, ASSET_HISTORY_PAGE_LIMIT } from "./asset-history-panel-constants";

export type AssetsPanelState = {
  items: Asset[];
  category: AssetCategory;
  query: string;
  isLoading: boolean;
  isLoadingMore: boolean;
  hasMore: boolean;
  error?: string | null;
};

export type AssetPanelRefreshOptions = {
  force?: boolean;
  append?: boolean;
};

type AssetListCacheEntry = {
  items: Asset[];
  lastFetchedAt: number;
  isFetching: boolean;
  hasMore: boolean;
  nextCursor: string | null;
  error?: string | null;
  inFlightPromise?: Promise<void>;
};

export function useAssetsPanel() {
  const [items, setItems] = useState<Asset[]>([]);
  const [category, setCategory] = useState<AssetCategory>("all");
  const [query, setQuery] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const listCacheRef = useRef<globalThis.Map<string, AssetListCacheEntry>>(new globalThis.Map());
  const activeListKeyRef = useRef("");

  const refreshAssets = useCallback(async (options: AssetPanelRefreshOptions = {}) => {
    const cacheKey = JSON.stringify({ scope: "personal", category, q: query });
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
          category,
          q: query,
          limit: ASSET_HISTORY_PAGE_LIMIT,
          cursor,
        });
        const previousItems = listCacheRef.current.get(cacheKey)?.items ?? [];
        const nextEntry: AssetListCacheEntry = {
          items: isAppend ? [...previousItems, ...result.items] : result.items,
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
          failedEntry.error = "资产加载失败，请稍后重试。";
        }
        if (activeListKeyRef.current === cacheKey) {
          setError("资产加载失败，请稍后重试。");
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
  }, [category, query]);

  const clearAssetListCache = useCallback(() => {
    listCacheRef.current.clear();
  }, []);

  const state = useMemo<AssetsPanelState>(
    () => ({
      items,
      category,
      query,
      isLoading,
      isLoadingMore,
      hasMore,
      error,
    }),
    [category, error, hasMore, isLoading, isLoadingMore, items, query]
  );

  return {
    state,
    items,
    category,
    query,
    setCategory,
    setQuery,
    refreshAssets,
    clearAssetListCache,
  };
}
