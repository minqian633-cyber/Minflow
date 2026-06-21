import { useCallback, useMemo, useRef, useState } from "react";
import { historyService } from "../asset-history-service";
import type { HistoryCounts, HistoryItem, HistoryMediaType } from "../asset-history-types";
import { ASSET_HISTORY_LIST_CACHE_TTL_MS, ASSET_HISTORY_PAGE_LIMIT } from "./asset-history-panel-constants";

export type HistoryPanelSort = "desc" | "asc";

export type HistoryPanelState = {
  items: HistoryItem[];
  counts: HistoryCounts;
  activeMediaType: HistoryMediaType;
  zoom: number;
  sort: HistoryPanelSort;
  batchMode: boolean;
  selectedIds: string[];
  isLoading: boolean;
  isLoadingMore: boolean;
  hasMore: boolean;
  error?: string | null;
};

export type HistoryPanelRefreshOptions = {
  force?: boolean;
  append?: boolean;
};

type HistoryListCacheEntry = {
  items: HistoryItem[];
  counts: HistoryCounts;
  lastFetchedAt: number;
  isFetching: boolean;
  hasMore: boolean;
  nextCursor: string | null;
  error?: string | null;
  inFlightPromise?: Promise<void>;
};

function removeHistoryItemsFromCounts(counts: HistoryCounts, removedItems: HistoryItem[]) {
  if (removedItems.length === 0) return counts;
  const nextCounts = { ...counts };

  removedItems.forEach((item) => {
    nextCounts[item.mediaType] = Math.max(0, nextCounts[item.mediaType] - 1);
  });

  return nextCounts;
}

const HISTORY_ZOOM_STORAGE_KEY = "minai.workflow.history.zoom";
const HISTORY_ZOOM_LEVELS = [75, 100, 125, 150, 175, 200];

function getInitialHistoryZoom() {
  if (typeof localStorage === "undefined") return 150;
  const storedZoom = Number(localStorage.getItem(HISTORY_ZOOM_STORAGE_KEY));
  return HISTORY_ZOOM_LEVELS.includes(storedZoom) ? storedZoom : 150;
}

export function useHistoryPanel({ activeCanvasId }: { activeCanvasId: string }) {
  const [items, setItems] = useState<HistoryItem[]>([]);
  const [counts, setCounts] = useState<HistoryCounts>({ image: 0, video: 0, audio: 0 });
  const [activeMediaType, setActiveMediaType] = useState<HistoryMediaType>("image");
  const [zoom, setZoom] = useState(getInitialHistoryZoom);
  const [sort, setSort] = useState<HistoryPanelSort>("desc");
  const [batchMode, setBatchMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const listCacheRef = useRef<globalThis.Map<string, HistoryListCacheEntry>>(new globalThis.Map());
  const activeListKeyRef = useRef("");

  const refreshHistory = useCallback(async (options: HistoryPanelRefreshOptions = {}) => {
    const cacheKey = JSON.stringify({ canvasId: activeCanvasId, mediaType: activeMediaType, sort });
    activeListKeyRef.current = cacheKey;
    let cached = listCacheRef.current.get(cacheKey);
    const isAppend = Boolean(options.append);
    const isFresh = cached && Date.now() - cached.lastFetchedAt < ASSET_HISTORY_LIST_CACHE_TTL_MS;

    if (!isAppend && cached) {
      setItems(cached.items);
      setCounts(cached.counts);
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
        counts: { image: 0, video: 0, audio: 0 },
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
        const result = await historyService.listHistory({
          canvasId: activeCanvasId,
          mediaType: activeMediaType,
          sort,
          limit: ASSET_HISTORY_PAGE_LIMIT,
          cursor,
        });
        const previousItems = listCacheRef.current.get(cacheKey)?.items ?? [];
        const nextEntry: HistoryListCacheEntry = {
          items: isAppend ? [...previousItems, ...result.items] : result.items,
          counts: result.counts,
          lastFetchedAt: Date.now(),
          isFetching: false,
          hasMore: Boolean(result.hasMore),
          nextCursor: result.nextCursor ?? null,
          error: null,
        };
        listCacheRef.current.set(cacheKey, nextEntry);
        if (activeListKeyRef.current === cacheKey) {
          setItems(nextEntry.items);
          setCounts(nextEntry.counts);
          setHasMore(nextEntry.hasMore);
          setError(null);
        }
      } catch {
        const failedEntry = listCacheRef.current.get(cacheKey);
        if (failedEntry) {
          failedEntry.isFetching = false;
          failedEntry.inFlightPromise = undefined;
          failedEntry.error = "历史加载失败，请稍后重试。";
        }
        if (activeListKeyRef.current === cacheKey) {
          setError("历史加载失败，请稍后重试。");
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
  }, [activeCanvasId, activeMediaType, sort]);

  const clearHistoryListCache = useCallback(() => {
    listCacheRef.current.clear();
  }, []);

  const removeHistoryItemsFromList = useCallback(
    (ids: string[]) => {
      const idsToRemove = new Set(ids);
      if (idsToRemove.size === 0) return;

      const visibleRemovedItems = items.filter((item) => idsToRemove.has(item.id));
      if (visibleRemovedItems.length > 0) {
        setItems((current) => current.filter((item) => !idsToRemove.has(item.id)));
        setCounts((current) => removeHistoryItemsFromCounts(current, visibleRemovedItems));
      }

      listCacheRef.current.forEach((entry) => {
        const cachedRemovedItems = entry.items.filter((item) => idsToRemove.has(item.id));
        if (cachedRemovedItems.length === 0) return;

        entry.items = entry.items.filter((item) => !idsToRemove.has(item.id));
        entry.counts = removeHistoryItemsFromCounts(entry.counts, cachedRemovedItems);
        entry.lastFetchedAt = 0;
      });

      setSelectedIds((current) => current.filter((id) => !idsToRemove.has(id)));
    },
    [items]
  );

  const setMediaType = useCallback((mediaType: HistoryMediaType) => {
    setActiveMediaType(mediaType);
    setSelectedIds([]);
  }, []);

  const setZoomLevel = useCallback((nextZoom: number) => {
    setZoom(nextZoom);
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(HISTORY_ZOOM_STORAGE_KEY, String(nextZoom));
    }
  }, []);

  const toggleBatchMode = useCallback(() => {
    setBatchMode((current) => {
      if (current) setSelectedIds([]);
      return !current;
    });
  }, []);

  const toggleSelected = useCallback((id: string) => {
    setSelectedIds((current) => (current.includes(id) ? current.filter((itemId) => itemId !== id) : [...current, id]));
  }, []);

  const clearSelected = useCallback(() => {
    setSelectedIds([]);
  }, []);

  const selectAllVisible = useCallback(() => {
    setSelectedIds(items.map((item) => item.id));
  }, [items]);

  const invertVisibleSelection = useCallback(() => {
    setSelectedIds((current) => {
      const selected = new Set(current);
      return items.flatMap((item) => (selected.has(item.id) ? [] : [item.id]));
    });
  }, [items]);

  const state = useMemo<HistoryPanelState>(
    () => ({
      items,
      counts,
      activeMediaType,
      zoom,
      sort,
      batchMode,
      selectedIds,
      isLoading,
      isLoadingMore,
      hasMore,
      error,
    }),
    [activeMediaType, batchMode, counts, error, hasMore, isLoading, isLoadingMore, items, selectedIds, sort, zoom]
  );

  return {
    state,
    items,
    selectedIds,
    setSelectedIds,
    setBatchMode,
    setMediaType,
    setSort,
    setZoomLevel,
    toggleBatchMode,
    toggleSelected,
    clearSelected,
    selectAllVisible,
    invertVisibleSelection,
    refreshHistory,
    clearHistoryListCache,
    removeHistoryItemsFromList,
  };
}
