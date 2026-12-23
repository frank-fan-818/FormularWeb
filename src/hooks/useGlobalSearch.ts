import { useCallback, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { searchApi } from '@/api/search';
import { getDefaultCurrentSeason } from '@/utils/currentSeason';
import { mergeSeasonSearchSources } from '@/utils/searchSources';
import { useConstructorStandingsCached, useDriverStandingsCached, useSeasonRacesCached } from './useSeasonDataCached';
import {
  buildSearchIndex,
  searchIndex,
  type SearchIndexOptions as QuerySearchOptions,
  type SearchSources,
} from '@/utils/search';

const SEARCH_INDEX_CACHE_KEY = 'global-search-index-v8';
const LEGACY_SEARCH_INDEX_CACHE_KEYS = [
  'global-search-index-v1', 'global-search-index-v2', 'global-search-index-v3',
  'global-search-index-v4', 'global-search-index-v5', 'global-search-index-v6',
  'global-search-index-v7',
];
const SEARCH_INDEX_TTL = 24 * 60 * 60 * 1000;
const BACKGROUND_REFRESH_INTERVAL = 5 * 60 * 1000;

type SearchIndex = ReturnType<typeof buildSearchIndex>;
type SearchIndexFetcher = () => Promise<SearchSources>;

export interface SearchIndexStorageAdapter {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
}

interface CachedCatalog {
  timestamp: number;
  sources: SearchSources;
}

interface SearchIndexCacheOptions {
  fetchSources?: SearchIndexFetcher;
  storage?: SearchIndexStorageAdapter | null;
  now?: number;
}

interface SearchCatalog extends CachedCatalog {
  index: SearchIndex;
  entries: WeakMap<object, SearchIndex[number]>;
}

let catalog: SearchCatalog | null = null;
let loadingPromise: Promise<SearchIndex> | null = null;
let lastFetchStartedAt = 0;
const subscribers = new Set<() => void>();

function subscribe(notify: () => void) {
  subscribers.add(notify);
  return () => { subscribers.delete(notify); };
}

function getCatalog() {
  return catalog;
}

function publishCatalog(value: CachedCatalog): SearchIndex {
  const entries = new WeakMap<object, SearchIndex[number]>();
  const index = buildSearchIndex(value.sources, entries);
  catalog = { ...value, index, entries };
  subscribers.forEach(notify => notify());
  return index;
}

function getDefaultStorage(): SearchIndexStorageAdapter | null {
  if (typeof window === 'undefined') {
    return null;
  }

  try {
    const storage = window.localStorage;
    const probeKey = '__f1_search_cache_probe__';
    storage.setItem(probeKey, '1');
    storage.removeItem(probeKey);
    return storage;
  } catch {
    return null;
  }
}

function isFresh(timestamp: number, now: number): boolean {
  return now - timestamp <= SEARCH_INDEX_TTL;
}

function getStorage(options?: SearchIndexCacheOptions): SearchIndexStorageAdapter | null {
  if (Object.prototype.hasOwnProperty.call(options || {}, 'storage')) {
    return options?.storage || null;
  }

  return getDefaultStorage();
}

function readMemoryCachedIndex(now: number): SearchIndex | null {
  if (catalog && isFresh(catalog.timestamp, now)) {
    return catalog.index;
  }

  return null;
}

function readPersistentCachedIndex(options?: SearchIndexCacheOptions): SearchIndex | null {
  const now = options?.now ?? Date.now();
  const storage = getStorage(options);
  if (!storage) {
    return null;
  }

  try {
    LEGACY_SEARCH_INDEX_CACHE_KEYS.forEach((key) => storage.removeItem(key));
    const rawValue = storage.getItem(SEARCH_INDEX_CACHE_KEY);
    if (!rawValue) {
      return null;
    }

    const parsed = JSON.parse(rawValue) as CachedCatalog;
    if (!isFresh(parsed.timestamp, now)) {
      storage.removeItem(SEARCH_INDEX_CACHE_KEY);
      return null;
    }

    return publishCatalog(parsed);
  } catch {
    storage.removeItem(SEARCH_INDEX_CACHE_KEY);
    return null;
  }
}

function readCachedIndex(options?: SearchIndexCacheOptions): SearchIndex | null {
  const now = options?.now ?? Date.now();
  return readMemoryCachedIndex(now) || readPersistentCachedIndex(options);
}

function writeCachedIndex(
  sources: SearchSources,
  options?: SearchIndexCacheOptions,
): SearchIndex {
  const timestamp = options?.now ?? Date.now();
  if (sources.cacheable === false && catalog && catalog.sources.cacheable !== false
    && isFresh(catalog.timestamp, timestamp)) return catalog.index;
  const snapshot = { timestamp, sources };
  const index = publishCatalog(snapshot);

  const storage = getStorage(options);
  if (!storage || sources.cacheable === false) {
    return index;
  }

  try {
    // Store the smaller source rows; names and birth dates are needed to match
    // a new season's entrants against archive IDs after a reload.
    storage.setItem(SEARCH_INDEX_CACHE_KEY, JSON.stringify(snapshot));
  } catch {
    // Search should keep working even when browser storage is unavailable or full.
  }
  return index;
}

async function fetchFreshSearchIndex(options?: SearchIndexCacheOptions): Promise<SearchIndex> {
  if (loadingPromise) {
    return loadingPromise;
  }

  const fetchSources = options?.fetchSources || searchApi.getSearchSources;
  lastFetchStartedAt = options?.now ?? Date.now();
  loadingPromise = fetchSources()
    .then((sources) => writeCachedIndex(sources, options))
    .finally(() => {
      loadingPromise = null;
    });

  return loadingPromise;
}

function refreshCachedSearchIndex(options?: SearchIndexCacheOptions): void {
  const now = options?.now ?? Date.now();
  if (
    loadingPromise
    || (lastFetchStartedAt > 0 && now - lastFetchStartedAt < BACKGROUND_REFRESH_INTERVAL)
  ) {
    return;
  }

  void fetchFreshSearchIndex(options).catch(() => {
    // Stale-while-revalidate failures should not break visible cached search.
  });
}

export function getCachedGlobalSearchIndex(options?: SearchIndexCacheOptions): SearchIndex | null {
  return readCachedIndex(options);
}

export async function loadGlobalSearchIndex(options?: SearchIndexCacheOptions): Promise<SearchIndex> {
  const now = options?.now ?? Date.now();
  const memoryCached = readMemoryCachedIndex(now);
  if (memoryCached) {
    return memoryCached;
  }

  const persistentCached = readPersistentCachedIndex(options);
  if (persistentCached) {
    refreshCachedSearchIndex(options);
    return persistentCached;
  }

  return fetchFreshSearchIndex(options);
}

export async function preloadGlobalSearchIndex(options?: SearchIndexCacheOptions): Promise<void> {
  await loadGlobalSearchIndex(options);
}

export function clearGlobalSearchIndexForTests(): void {
  catalog = null;
  loadingPromise = null;
  lastFetchStartedAt = 0;
}

export function useGlobalSearch(focused: boolean) {
  const archive = useSyncExternalStore(subscribe, getCatalog);
  const season = getDefaultCurrentSeason();
  const drivers = useDriverStandingsCached(season, focused, false).driverStandings;
  const teams = useConstructorStandingsCached(season, focused, false).constructorStandings;
  const calendar = useSeasonRacesCached(season, focused, false).races;
  // The season hooks return a new [] each render while a resource is missing.
  const driverStandings = drivers.length ? drivers : null;
  const constructorStandings = teams.length ? teams : null;
  const races = calendar.length ? calendar : null;
  const [search, setSearch] = useState<{ query: string; options?: QuerySearchOptions } | null>(null);
  const index = useMemo(() => {
    if (!archive) return null;
    const sources = mergeSeasonSearchSources(archive.sources, season, driverStandings ?? [], constructorStandings ?? [], races ?? []);
    return sources === archive.sources ? archive.index : buildSearchIndex(sources, archive.entries);
  }, [archive, season, driverStandings, constructorStandings, races]);
  const groups = useMemo(() => index && search ? searchIndex(index, search.query, search.options) : [], [index, search]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestIdRef = useRef(0);

  const ensureLoaded = useCallback(async () => {
    const cached = getCachedGlobalSearchIndex();
    if (cached) {
      refreshCachedSearchIndex();
      return cached;
    }

    setLoading(true);
    setError(null);

    try {
      return await loadGlobalSearchIndex();
    } catch (searchError) {
      setError(searchError instanceof Error ? searchError.message : 'Unable to load search data.');
      throw searchError;
    } finally {
      setLoading(false);
    }
  }, []);

  const runSearch = useCallback(async (query: string, options?: QuerySearchOptions) => {
    const trimmed = query.trim();
    const requestId = ++requestIdRef.current;

    if (!trimmed) {
      setSearch(null);
      setError(null);
      return;
    }

    try {
      if (!getCachedGlobalSearchIndex()) await ensureLoaded();
      if (requestId !== requestIdRef.current) {
        return;
      }
      setSearch({ query: trimmed, options });
      setError(null);
    } catch {
      if (requestId !== requestIdRef.current) {
        return;
      }
      setSearch(null);
    }
  }, [ensureLoaded]);

  const reset = useCallback(() => {
    requestIdRef.current += 1;
    setSearch(null);
    setError(null);
  }, []);

  return {
    groups,
    loading,
    error,
    settledQuery: search?.query || '',
    index,
    ensureLoaded,
    runSearch,
    reset,
  };
}
