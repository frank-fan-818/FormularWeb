import { seasonApi } from './season';
import { getStartedFinale } from '@/utils/seasonCompletion';
import { getChampionshipStatus, LAST_LEGACY_FINAL_SEASON, type ChampionshipSeasonLike } from '@/utils/championship';

// The career and all-time endpoints return first places even during a season.
// Confirm recent ones independently when no verified database profile exists.
export async function confirmCareerLeaders<T extends ChampionshipSeasonLike>(
  rows: T[], kind: 'driver' | 'constructor', identity: (row: T) => string | undefined,
): Promise<T[]> {
  const year = new Date().getFullYear();
  return Promise.all(rows.map(async row => {
    const { season } = row;
    if (row.position !== '1' || !/^\d{4}$/.test(season)
      || Number(season) > year || (Number(season) <= LAST_LEGACY_FINAL_SEASON && Number(season) < year)) return row;
    try {
      const races = await seasonApi.getSeasonRaces(season);
      const finale = getStartedFinale(season, races);
      if (!finale) return row;
      const { seasonApi: classifications } = await import('./raceClassifications');
      const [result, standings] = await Promise.all([
        classifications.getRaceResults(season, finale.round),
        kind === 'driver' ? seasonApi.getDriverStandings(season) : seasonApi.getConstructorStandings(season),
      ]);
      const leader = standings[0];
      if (!leader || getChampionshipStatus(kind, standings, races, result).state !== 'champion') return row;
      const id = 'Driver' in leader ? leader.Driver.driverId : leader.Constructor.constructorId;
      if (id && id === identity(row)) return { ...row, standingsRound: races.length, seasonComplete: true };
    } catch {
      // A missing classification must not suppress the rest of a career.
    }
    return row;
  }));
}
