import type {
  ConstructorHistoryProfile, ConstructorStanding, ConstructorSeasonHistoryItem,
  DriverHistoryProfile, DriverStanding, DriverSeasonHistoryItem, Race,
} from '@/types';
import { getChampionshipStatus, getCountableChampionshipSeasons } from './championship';
import { getArchiveConstructorId } from './constructorIds';

type SeasonItem = DriverSeasonHistoryItem | ConstructorSeasonHistoryItem;
type Profile = DriverHistoryProfile | ConstructorHistoryProfile;

function normalized(name: string) {
  return name.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

export function matchArchiveDriver(profile: DriverHistoryProfile, standings: DriverStanding[]) {
  const exact = standings.find(row => row.Driver.driverId === profile.driverId);
  if (exact) return exact;
  // Database IDs often include a given name. A shared surname or timing code
  // alone is not sufficient to move a current season into a historical profile.
  const matches = standings.filter(({ Driver: driver }) => {
    if (!profile.familyName || !driver.familyName) return false;
    const family = normalized(profile.familyName);
    const other = normalized(driver.familyName);
    if (profile.dateOfBirth && driver.dateOfBirth) {
      return profile.dateOfBirth === driver.dateOfBirth && family.replace(/jr$/, '') === other.replace(/jr$/, '');
    }
    return family === other && profile.givenName && driver.givenName
      && normalized(profile.givenName) === normalized(driver.givenName);
  });
  return matches.length === 1 ? matches[0] : undefined;
}

function updatedHistory<T extends Profile>(
  profile: T, kind: 'driver' | 'constructor', item: SeasonItem,
): T {
  const previous = profile.seasons.find(row => row.season === item.season);
  if (Number(previous?.standingsRound) > Number(item.standingsRound)) return profile;
  // Always rebase on the stored row, including for corrections in the same round.
  const seasons = [item, ...profile.seasons.filter(row => row.season !== item.season)]
    .sort((a, b) => Number(b.season) - Number(a.season));
  const { careerSummary } = profile;
  return {
    ...profile,
    ...('constructorId' in item ? {
      recentConstructorId: item.constructorId,
      recentConstructorName: item.constructorName,
    } : {}),
    seasons,
    careerSummary: {
      ...careerSummary,
      totalPoints: careerSummary.totalPoints + item.points - (previous?.points ?? 0),
      winCount: careerSummary.winCount + item.wins - (previous?.wins ?? 0),
      championshipCount: getCountableChampionshipSeasons(seasons, kind).length,
    },
  };
}

function liveSeason(
  season: string, kind: 'driver' | 'constructor',
  row: DriverStanding | ConstructorStanding | undefined,
  standings: DriverStanding[] | ConstructorStanding[], races: Race[], finalResult: Race | null,
): ConstructorSeasonHistoryItem | null {
  const round = Number(row?.standingsSnapshot?.round);
  if (!row || row.standingsSnapshot?.season !== season || !Number.isInteger(round) || round < 1
    || !/^[1-9]\d*$/.test(row.position) || !row.points?.trim() || !Number.isFinite(Number(row.points))
    || !/^\d+$/.test(row.wins) || Number(row.wins) > round) return null;
  return {
    season, position: row.position, points: Number(row.points), wins: Number(row.wins),
    standingsRound: round,
    seasonComplete: getChampionshipStatus(kind, standings, races, finalResult).state === 'champion',
  };
}

export function updateDriverHistory(
  profile: DriverHistoryProfile, season: string, standings: DriverStanding[], races: Race[], finalResult: Race | null,
): DriverHistoryProfile {
  if (profile.participationStatus) return profile;
  const row = matchArchiveDriver(profile, standings);
  const item = liveSeason(season, 'driver', row, standings, races, finalResult);
  if (!item) return profile;
  const team = row?.Constructors?.[row.Constructors.length - 1];
  return updatedHistory(profile, 'driver', {
    ...item, constructorId: getArchiveConstructorId(season, team?.constructorId || profile.recentConstructorId),
    constructorName: team?.name || profile.recentConstructorName,
  });
}

export function updateConstructorHistory(
  profile: ConstructorHistoryProfile, season: string, standings: ConstructorStanding[], races: Race[], finalResult: Race | null,
): ConstructorHistoryProfile {
  const row = standings.find(item => getArchiveConstructorId(season, item.Constructor.constructorId) === profile.constructorId);
  const item = liveSeason(season, 'constructor', row, standings, races, finalResult);
  return item ? updatedHistory(profile, 'constructor', item) : profile;
}
