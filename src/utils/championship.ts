import type { ChampionshipStanding, Race } from '@/types';
import { getStartedFinale, matchesFinalClassification } from './seasonCompletion';

export type ChampionshipStatus = { state: 'unavailable' | 'open' | 'champion' };

export function getChampionshipStatus(
  kind: 'driver' | 'constructor',
  standings: ChampionshipStanding[],
  races: Race[],
  finalRaceResult: Race | null,
  now = Date.now(),
): ChampionshipStatus {
  const [leader, runnerUp] = standings;
  const snapshot = leader?.standingsSnapshot;
  const round = Number(snapshot?.round);
  const season = Number(snapshot?.season);
  if (leader?.position !== '1' || runnerUp?.position !== '2' || !snapshot
    || !Number.isInteger(round) || round < 1 || round > races.length
    || !Number.isInteger(season) || season < (kind === 'driver' ? 1950 : 1958)
    || !(Number(leader.points) > 0) || races.some(race => race.season !== snapshot.season)) {
    return { state: 'unavailable' };
  }

  const consistent = standings.every((row, index) =>
    row.standingsSnapshot?.season === snapshot.season && row.standingsSnapshot.round === snapshot.round
    && (index === 0 || row.position !== '1') && typeof row.points === 'string' && row.points.trim()
    && Number.isFinite(Number(row.points)) && Number(row.points) <= Number(leader.points));
  if (!consistent) return { state: 'unavailable' };

  const finale = getStartedFinale(snapshot.season, races, now);
  if (finale?.round !== snapshot.round || !matchesFinalClassification(finale, finalRaceResult)) {
    return { state: 'open' };
  }

  // A sprint can advance the standings round before the Grand Prix. Verify all
  // race wins in the sprint era, even when the calendar omits sprint metadata.
  if (season >= 2021 && (standings.some(row => !/^\d+$/.test(row.wins ?? ''))
    || standings.reduce((sum, row) => sum + Number(row.wins), 0) !== races.length)) {
    return { state: 'open' };
  }
  return { state: 'champion' };
}

export type ChampionshipSeasonLike = {
  season: string;
  position: string;
  seasonComplete?: boolean;
  standingsRound?: number;
};

export const LAST_LEGACY_FINAL_SEASON = 2025;

export function getCountableChampionshipSeasons<T extends ChampionshipSeasonLike>(
  seasons: T[],
  kind: 'driver' | 'constructor',
  year = new Date().getFullYear(),
): T[] {
  // Legacy F1DB profiles contain final standings through 2025, followed by
  // partial 2026 rows. A change of calendar year must never promote a partial row.
  const seen = new Set<string>();
  return seasons.filter(row => {
    const season = Number(row.season);
    if (row.position !== '1' || !/^\d{4}$/.test(row.season) || seen.has(row.season)
      || season < (kind === 'driver' ? 1950 : 1958) || season > year) return false;
    const complete = row.standingsRound === undefined
      ? season < year && row.seasonComplete !== false && (row.seasonComplete === true || season <= LAST_LEGACY_FINAL_SEASON)
      : row.seasonComplete === true && Number.isInteger(row.standingsRound) && row.standingsRound > 0;
    if (complete) seen.add(row.season);
    return complete;
  });
}
