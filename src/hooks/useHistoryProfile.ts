import { useCallback } from 'react';
import { historyProfilesApi } from '@/api/historyProfiles';
import type { DriverStanding } from '@/types';
import { getDefaultCurrentSeason, getSeasonCacheDuration } from '@/utils/currentSeason';
import { updateConstructorHistory, updateDriverHistory } from '@/utils/liveHistory';
import { useActiveSeasonRefresh } from './useActiveSeasonRefresh';
import { useCachedData } from './useCachedData';
import { useConstructorStandingsCached, useDriverStandingsCached, useSeasonRacesCached } from './useSeasonDataCached';
import { useSeasonFinalResult } from './useSeasonFinalResult';

function useArchive<T>(
  kind: 'driver' | 'constructor', id: string | undefined, season: string,
  load: (id: string) => Promise<T | null>,
) {
  const fetchProfile = useCallback(async () => {
    const profile = id && await load(id);
    if (!profile) throw new Error('History unavailable');
    return profile;
  }, [id, load]);
  const state = useCachedData(fetchProfile, {
    cacheKey: `history-${kind}-${id}`,
    cacheDuration: getSeasonCacheDuration(season),
    enabled: Boolean(id),
  });
  useActiveSeasonRefresh(season, state.refetch, Boolean(id));
  return state;
}

function useArchiveCalendar(season: string, enabled: boolean) {
  const calendar = useSeasonRacesCached(season, enabled);
  const finalResult = useSeasonFinalResult(season, enabled ? calendar.races : [], calendar.updatedAt);
  return { races: calendar.races, finalResult };
}

export function useDriverHistoryProfile(id?: string, selectedSeason?: string, selectedStandings?: DriverStanding[]) {
  // The season selector changes charts, never the year used for career totals.
  const season = getDefaultCurrentSeason();
  const archive = useArchive('driver', id, season, historyProfilesApi.getDriverHistoryProfile);
  const reuse = season === selectedSeason && selectedStandings;
  const active = useDriverStandingsCached(season, Boolean(id && !reuse));
  const standings = reuse || active.driverStandings;
  const { races, finalResult } = useArchiveCalendar(season, Boolean(id));
  const profile = archive.data && updateDriverHistory(archive.data, season, standings, races, finalResult);
  return { profile, loading: archive.loading && !profile };
}

export function useConstructorHistoryProfile(id?: string) {
  const season = getDefaultCurrentSeason();
  const archive = useArchive('constructor', id, season, historyProfilesApi.getConstructorHistoryProfile);
  const { constructorStandings } = useConstructorStandingsCached(season, Boolean(id));
  const { races, finalResult } = useArchiveCalendar(season, Boolean(id));
  const profile = archive.data && updateConstructorHistory(archive.data, season, constructorStandings, races, finalResult);
  return { profile, loading: archive.loading && !profile };
}
