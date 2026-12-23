import type { Race } from '@/types';

type RaceScheduleLike = {
  date: string;
  time?: string;
};

export function toRaceStartTimestamp(race: RaceScheduleLike): number | null {
  if (!race.date) {
    return null;
  }

  const time = race.time && race.time.trim() ? race.time.trim() : '23:59:59Z';
  const normalizedTime = time.endsWith('Z') ? time : `${time}Z`;
  const timestamp = Date.parse(`${race.date}T${normalizedTime}`);

  return Number.isNaN(timestamp) ? null : timestamp;
}

export function hasSeasonFinaleStarted(races: RaceScheduleLike[], now = Date.now()): boolean {
  if (races.length === 0) {
    return false;
  }

  return races.every((race) => {
    const timestamp = toRaceStartTimestamp(race);
    return timestamp !== null && timestamp <= now;
  });
}

export function getStartedFinale(season: string, races: Race[], now = Date.now()): Race | null {
  if (!hasSeasonFinaleStarted(races, now)) return null;
  const ordered = [...races].sort((a, b) => Number(a.round) - Number(b.round));
  if (ordered.some((race, index) => race.calendarTotal !== races.length
    || race.season !== season || race.round !== String(index + 1))) return null;
  return ordered[ordered.length - 1];
}

export function matchesFinalClassification(finale: Race | null, result: Race | null): boolean {
  const winners = result?.Results?.filter(row => row.position === '1');
  return Boolean(finale && result && finale.season === result.season && finale.round === result.round
    && finale.date === result.date && finale.Circuit?.circuitId && finale.Circuit.circuitId === result.Circuit?.circuitId
    && winners?.length === 1 && winners[0].Driver?.driverId);
}
