import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { clearCachedDataForTests, setMemoryCacheValue } from './useCachedData';
import { useSupabaseMetadata } from './useSupabaseMetadata';
import { useDriverStandingsCached } from './useSeasonDataCached';
import { seasonApi } from '@/api/season';
import { getDefaultCurrentSeason } from '@/utils/currentSeason';

const network = vi.hoisted(() => ({ connected: true }));
vi.mock('./useNetworkStatus', () => ({ useNetworkStatus: () => network }));
vi.mock('@capacitor/preferences', () => ({
  Preferences: {
    get: async () => ({ value: null }),
    set: async () => undefined,
    remove: async () => undefined,
  },
}));

describe('useSupabaseMetadata and historical season caching', () => {
  let renderer: ReactTestRenderer | null = null;

  beforeEach(() => {
    clearCachedDataForTests();
    network.connected = true;
    vi.restoreAllMocks();
  });

  afterEach(() => {
    if (renderer) {
      act(() => renderer?.unmount());
      renderer = null;
    }
  });

  it('does not refetch when callers pass a new inline fetch function on re-render', async () => {
    const fetchMock = vi.fn(async () => ['ferrari', 'mclaren']);

    function Probe({ tick }: { tick: number }) {
      const result = useSupabaseMetadata(
        'metadata-inline-test',
        () => fetchMock(),
        tick >= 0,
      );
      return result.data ? null : null;
    }

    await act(async () => {
      renderer = create(<Probe tick={0} />);
    });
    await vi.waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    await act(async () => {
      renderer?.update(<Probe tick={1} />);
    });
    await act(async () => {
      renderer?.update(<Probe tick={2} />);
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('skips mount refetch for fresh historical seasons while refreshing the active season', async () => {
    const standingsSpy = vi.spyOn(seasonApi, 'getDriverStandings').mockResolvedValue([]);
    const activeSeason = getDefaultCurrentSeason();
    const historicalSeason = '2021';

    setMemoryCacheValue(`driver-standings-${historicalSeason}`, [], Date.now());
    setMemoryCacheValue(`driver-standings-${activeSeason}`, [], Date.now());

    function SeasonProbe({ season }: { season: string }) {
      useDriverStandingsCached(season);
      return null;
    }

    await act(async () => {
      renderer = create(<SeasonProbe season={historicalSeason} />);
    });
    await act(async () => {});
    expect(standingsSpy).not.toHaveBeenCalled();

    await act(async () => {
      renderer?.update(<SeasonProbe season={activeSeason} />);
    });
    await vi.waitFor(() => {
      expect(standingsSpy).toHaveBeenCalledTimes(1);
    });
    expect(standingsSpy.mock.calls[0][0]).toBe(activeSeason);
    expect(standingsSpy.mock.calls[0][1]).toBeInstanceOf(AbortSignal);
  });
});
