import { afterEach, expect, it, vi } from 'vitest';
import type { DriverStanding, Race } from '@/types';
import { seasonApi } from './season';
import { seasonApi as classifications } from './raceClassifications';
import { confirmCareerLeaders } from './careerTitles';
import { getCountableChampionshipSeasons } from '@/utils/championship';

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

it('verifies the recent career record against the final classified race and the actual points leader', async () => {
  vi.useFakeTimers().setSystemTime(new Date('2027-01-01T12:00:00Z'));
  const rows = [{ season: '2026', position: '1' }, { season: '2024', position: '1' }];
  const race = { season: '2026', round: '1', date: '2026-12-01', calendarTotal: 1, Circuit: { circuitId: 'track' } } as Race;
  const standingsSnapshot = { season: '2026', round: '1' };
  vi.spyOn(seasonApi, 'getSeasonRaces').mockResolvedValue([race]);
  vi.spyOn(seasonApi, 'getDriverStandings').mockResolvedValue([
    { position: '1', points: '25', wins: '1', standingsSnapshot, Driver: { driverId: 'a' } },
    { position: '2', points: '18', wins: '0', standingsSnapshot, Driver: { driverId: 'b' } },
  ] as DriverStanding[]);
  const result = vi.spyOn(classifications, 'getRaceResults').mockResolvedValueOnce(null)
    .mockResolvedValue({ ...race, Results: [{ position: '1', Driver: { driverId: 'a' } }] } as Race);
  const count = async (id: string) => getCountableChampionshipSeasons(
    await confirmCareerLeaders(rows, 'driver', () => id), 'driver',
  ).length;
  expect(await count('a')).toBe(1);
  expect(await count('b')).toBe(1);
  expect(await count('a')).toBe(2);
  result.mockRejectedValue(new Error('offline'));
  expect(await count('a')).toBe(1);
});
