import { createElement } from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { searchApi } from '@/api/search';
import { seasonApi } from '@/api/season';
import { clearCachedDataForTests, setMemoryCacheValue } from '@/hooks/useCachedData';
import { getDefaultCurrentSeason, getSeasonCacheDuration } from '@/utils/currentSeason';
import {
  clearGlobalSearchIndexForTests,
  loadGlobalSearchIndex,
  useGlobalSearch,
  type SearchIndexStorageAdapter,
} from '@/hooks/useGlobalSearch';
import type { SearchSources } from '@/utils/search';

vi.mock('./useNetworkStatus', () => ({ useNetworkStatus: () => ({ connected: true }) }));

function createStorage(): SearchIndexStorageAdapter & { values: Map<string, string> } {
  const values = new Map<string, string>();

  return {
    values,
    getItem(key: string) {
      return values.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      values.set(key, value);
    },
    removeItem(key: string) {
      values.delete(key);
    },
  };
}

function createSources(name = 'Mercedes'): SearchSources {
  return {
    drivers: [
      {
        driver_id: 'max_verstappen',
        first_name: 'Max',
        last_name: 'Verstappen',
        code: 'VER',
        nationality: 'Dutch',
      },
    ],
    constructors: [
      {
        constructor_id: 'mercedes',
        name,
        nationality: 'German',
      },
    ],
    circuits: [
      {
        circuit_id: 'americas',
        name: 'Circuit of the Americas',
        locality: 'Austin',
        location: null,
        country: 'USA',
      },
    ],
    races: [],
  };
}

describe('global search index cache', () => {
  beforeEach(() => {
    clearGlobalSearchIndexForTests();
  });

  it('reuses the in-memory search index for the same cache key', async () => {
    const storage = createStorage();
    let callCount = 0;

    const fetchSources = async () => {
      callCount += 1;
      return createSources();
    };

    const first = await loadGlobalSearchIndex({ fetchSources, storage, now: 1_000 });
    const second = await loadGlobalSearchIndex({ fetchSources, storage, now: 2_000 });

    expect(callCount).toBe(1);
    expect(second).toBe(first);
  });

  it('deduplicates concurrent search index loads', async () => {
    const storage = createStorage();
    let callCount = 0;

    const fetchSources = async () => {
      callCount += 1;
      await new Promise((resolve) => {
        setTimeout(resolve, 10);
      });
      return createSources();
    };

    const [first, second] = await Promise.all([
      loadGlobalSearchIndex({ fetchSources, storage, now: 1_000 }),
      loadGlobalSearchIndex({ fetchSources, storage, now: 1_000 }),
    ]);

    expect(callCount).toBe(1);
    expect(second).toBe(first);
  });

  it('keeps a partial fallback index in memory without persisting it', async () => {
    const storage = createStorage();
    let callCount = 0;
    const fetchSources = async () => {
      callCount += 1;
      return { ...createSources(), cacheable: false };
    };

    const first = await loadGlobalSearchIndex({ fetchSources, storage, now: 1_000 });
    const second = await loadGlobalSearchIndex({ fetchSources, storage, now: 2_000 });

    expect(callCount).toBe(1);
    expect(second).toBe(first);
    expect(storage.getItem('global-search-index-v8')).toBeNull();
  });

  it('returns a localStorage hit before refreshing in the background', async () => {
    const storage = createStorage();
    storage.setItem(
      'global-search-index-v8',
      JSON.stringify({
        timestamp: 1_000,
        sources: createSources('Cached Mercedes'),
      }),
    );

    let callCount = 0;
    const index = await loadGlobalSearchIndex({
      storage,
      now: 2_000,
      fetchSources: async () => {
        callCount += 1;
        return createSources('Fresh Mercedes');
      },
    });

    expect(index.find(item => item.entry.type === 'constructor')?.entry.title).toBe('Cached Mercedes');
    expect(callCount).toBe(1);
  });

  it.each([1, 2, 3, 4, 5, 6, 7])('removes the legacy v%i cache and fetches a v8 source catalog', async (version) => {
    const storage = createStorage();
    storage.setItem(
      `global-search-index-v${version}`,
      JSON.stringify({
        timestamp: 1_000,
        data: [{ entry: { title: 'Truncated legacy result' } }],
      }),
    );

    let callCount = 0;
    const index = await loadGlobalSearchIndex({
      storage,
      now: 2_000,
      fetchSources: async () => {
        callCount += 1;
        return createSources();
      },
    });

    expect(callCount).toBe(1);
    expect(index.length).toBeGreaterThan(0);
    expect(storage.getItem(`global-search-index-v${version}`)).toBeNull();
    expect(storage.getItem('global-search-index-v8')).not.toBeNull();
  });
});

describe('live search results', () => {
  let renderer: ReactTestRenderer;
  let current: ReturnType<typeof useGlobalSearch>;
  const season = getDefaultCurrentSeason();

  function Probe({ focused }: { focused: boolean }) {
    current = useGlobalSearch(focused);
    return null;
  }

  beforeEach(() => {
    clearCachedDataForTests();
    clearGlobalSearchIndexForTests();
    vi.useFakeTimers();
    const storage = createStorage();
    vi.stubGlobal('window', { setInterval, clearInterval, localStorage: storage });
    vi.stubGlobal('document', { hidden: false, addEventListener: vi.fn(), removeEventListener: vi.fn() });
    vi.stubGlobal('navigator', { onLine: true });
  });

  afterEach(() => {
    act(() => renderer?.unmount());
    vi.restoreAllMocks();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    clearCachedDataForTests();
    clearGlobalSearchIndexForTests();
  });

  it('reuses fresh season data, re-runs the visible query after a round, and stops polling on blur', async () => {
    const archive = vi.spyOn(searchApi, 'getSearchSources').mockResolvedValue(createSources());
    const drivers = vi.spyOn(seasonApi, 'getDriverStandings').mockResolvedValue([]);
    const calendar = vi.spyOn(seasonApi, 'getSeasonRaces').mockResolvedValue([]);
    const constructors = vi.spyOn(seasonApi, 'getConstructorStandings').mockResolvedValue([{
      position: '1', positionText: '1', wins: '1', points: '25', standingsSnapshot: { season, round: '2' },
      Constructor: { constructorId: 'mercedes', name: 'New Name', nationality: 'German', url: '' },
    }]);
    for (const prefix of ['driver-standings', 'constructor-standings', 'season-races']) {
      setMemoryCacheValue(`${prefix}-${season}`, [], Date.now() - 1_000);
    }

    await act(async () => { renderer = create(createElement(Probe, { focused: true })); });
    await act(async () => { await current.runSearch('New Name', { filterType: 'constructor' }); });
    expect(current.groups).toEqual([]);
    expect(constructors).not.toHaveBeenCalled();
    expect(calendar).not.toHaveBeenCalled();
    expect(drivers).not.toHaveBeenCalled();
    await act(async () => { await vi.advanceTimersByTimeAsync(getSeasonCacheDuration(season)); });
    expect(constructors).toHaveBeenCalledTimes(1);
    expect(current.groups[0].items[0]).toMatchObject({ title: 'New Name', route: '/history/constructors/mercedes' });

    await act(async () => { renderer.update(createElement(Probe, { focused: false })); });
    await act(async () => { await vi.advanceTimersByTimeAsync(180_000); });
    expect(constructors).toHaveBeenCalledTimes(1);
    expect(archive).toHaveBeenCalledTimes(1);
  });

  it('publishes a background archive refresh to an already displayed query', async () => {
    await loadGlobalSearchIndex({ fetchSources: async () => createSources(), now: Date.now() - 600_000 });
    let publish!: (sources: SearchSources) => void;
    vi.spyOn(searchApi, 'getSearchSources').mockReturnValue(new Promise(resolve => { publish = resolve; }));
    await act(async () => { renderer = create(createElement(Probe, { focused: false })); });
    await act(async () => {
      await current.ensureLoaded();
      await current.runSearch('Mercedes');
    });
    expect(current.groups[0].items[0].title).toBe('Mercedes');
    await act(async () => { publish(createSources('Fresh Mercedes')); });
    expect(current.groups[0].items[0].title).toBe('Fresh Mercedes');
  });
});
