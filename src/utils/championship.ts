import type { ChampionshipStanding, Race } from '@/types';

export type ChampionshipStatus =
  | { state: 'unavailable' | 'champion' }
  | { state: 'open' | 'clinched'; remainingPoints: number };

export function getChampionshipStatus(
  kind: 'driver' | 'constructor',
  standings: ChampionshipStanding[],
  races: Race[],
  latestCompletedRace: Race | null,
): ChampionshipStatus {
  const [leader, runnerUp] = standings;
  const snapshot = leader?.standingsSnapshot;
  const round = Number(snapshot?.round);
  if (leader?.position !== '1' || !snapshot || !Number.isInteger(round) || round < 1
    || !leader.points.trim() || !Number.isFinite(Number(leader.points))
    || round > races.length || races.some(race => race.season !== snapshot.season)) {
    return { state: 'unavailable' };
  }

  // Keep points in play until both the calendar and the standings have passed the round.
  const completedRound = Math.min(round, Number(latestCompletedRace?.round ?? 0));
  const remaining = races.filter(race => Number(race.round) > completedRound);
  if (remaining.length === 0) return { state: 'champion' };

  const season = Number(snapshot.season);
  const lead = Number(leader.points) - Number(runnerUp?.points);
  if (!Number.isInteger(season) || season < 2019 || season > 2026 || runnerUp?.position !== '2'
    || !runnerUp.points.trim() || !Number.isFinite(lead) || lead < 0) {
    return { state: 'unavailable' };
  }

  // Full points are the upper bound, including the 2019–2024 fastest-lap bonus.
  const racePoints = (kind === 'driver' ? 25 : 43) + Number(season >= 2019 && season <= 2024);
  const sprintPoints = season === 2021 ? (kind === 'driver' ? 3 : 5) : (kind === 'driver' ? 8 : 15);
  const sprintCount = remaining.filter(race => race.Sprint || race.SprintQualifying || race.isSprintWeekend).length;
  const remainingPoints = remaining.length * racePoints + sprintCount * sprintPoints;

  return { state: lead > remainingPoints ? 'clinched' : 'open', remainingPoints };
}

type ChampionshipSeasonLike = {
  season: string;
  position: string;
};

export function isChampionStanding(season: ChampionshipSeasonLike): boolean {
  return season.position === '1';
}

export function canCountChampionshipSeason(
  season: ChampionshipSeasonLike,
  latestSeason: ChampionshipSeasonLike | null | undefined,
  isLatestSeasonComplete: boolean,
): boolean {
  if (!isChampionStanding(season)) {
    return false;
  }

  return season.season !== latestSeason?.season || isLatestSeasonComplete;
}

export function getCountableChampionshipSeasons<T extends ChampionshipSeasonLike>(
  seasons: T[],
  latestSeason: ChampionshipSeasonLike | null | undefined,
  isLatestSeasonComplete: boolean,
): T[] {
  return seasons.filter((season) => canCountChampionshipSeason(
    season,
    latestSeason,
    isLatestSeasonComplete,
  ));
}
