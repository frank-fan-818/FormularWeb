import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ConstructorHistoryProfile, ConstructorStanding, DriverHistoryProfile, DriverStanding, Race } from '@/types';
import { getCountableChampionshipSeasons } from './championship';
import { updateConstructorHistory, updateDriverHistory } from './liveHistory';

const driver = {
  driverId: 'kimi_antonelli', givenName: 'Kimi', familyName: 'Antonelli', dateOfBirth: '2006-08-25',
  seasons: [{ season: '2026', points: 20, position: '2', wins: 0, standingsRound: 1 },
    { season: '2025', points: 150, position: '7', wins: 0 }],
  careerSummary: { totalPoints: 170, winCount: 0, championshipCount: 0 },
} as DriverHistoryProfile;
const snapshot = { season: '2026', round: '2' };
const first = { position: '1', points: '45', wins: '1', standingsSnapshot: snapshot };
const second = { position: '2', points: '43', wins: '1', standingsSnapshot: snapshot };
const standings = [
  { ...first, Driver: { ...driver, driverId: 'antonelli', givenName: 'Andrea Kimi' },
    Constructors: [{ constructorId: 'mercedes', name: 'Mercedes' }] },
  { ...second, Driver: { driverId: 'other', familyName: 'Other' } },
] as DriverStanding[];
const calendar = ['1', '2'].map(round => ({
  season: '2026', round, calendarTotal: 2, date: '2026-04-12', time: '12:00:00Z', Circuit: { circuitId: 'track' },
})) as Race[];
const finale = { ...calendar[1], Results: [{ position: '1', Driver: { driverId: 'other' } }] } as Race;

describe('season and career reconciliation', () => {
  beforeEach(() => vi.useFakeTimers().setSystemTime(new Date('2026-04-12T16:00Z')));
  afterEach(() => { vi.useRealTimers(); });

  it('replaces a stale row and applies same-round corrections exactly once, without a title before GP results', () => {
    const profile = updateDriverHistory(driver, '2026', standings, calendar, null);
    expect(profile.seasons[0]).toMatchObject({ position: '1', points: 45, wins: 1, seasonComplete: false, standingsRound: 2 });
    expect(profile.careerSummary).toMatchObject({ totalPoints: 195, winCount: 1, championshipCount: 0 });
    expect(updateDriverHistory(profile, '2026', standings, calendar, null)).toEqual(profile);
    const corrected = updateDriverHistory(profile, '2026', [{ ...standings[0], points: '44' }, standings[1]], calendar, finale);
    expect(corrected.careerSummary).toMatchObject({ totalPoints: 194, winCount: 1, championshipCount: 1 });
    expect(corrected.seasons).toHaveLength(2);
    expect(driver.seasons[0].points).toBe(20);
    expect(updateDriverHistory(corrected, '2026', standings.map(row => ({
      ...row, standingsSnapshot: { ...snapshot, round: '1' },
    })), calendar, null)).toEqual(corrected);
  });

  it('never substitutes a namesake, unverified data or a different season', () => {
    const namesake = { ...driver, dateOfBirth: '1970-01-01' };
    expect(updateDriverHistory(namesake, '2026', standings, calendar, finale)).toBe(namesake);
    expect(updateDriverHistory(driver, '2025', standings, calendar, finale)).toBe(driver);
    expect(updateDriverHistory(driver, '2026', [{ ...standings[0], standingsSnapshot: undefined }], calendar, finale)).toBe(driver);
  });

  it('matches a Jr. suffix only with corroborating birth dates', () => {
    const junior = { ...driver, familyName: 'Antonelli Jr.' };
    expect(updateDriverHistory(junior, '2026', standings, calendar, null).seasons[0].points).toBe(45);
    const older = { ...junior, dateOfBirth: '1970-01-01' };
    expect(updateDriverHistory(older, '2026', standings, calendar, null)).toBe(older);
  });

  it('adds a missing team season while keeping RB and Racing Bulls distinct', () => {
    const profile = { constructorId: 'racing_bulls', seasons: [], careerSummary: { totalPoints: 92, winCount: 0 } } as unknown as ConstructorHistoryProfile;
    const teams = [{ ...first, Constructor: { constructorId: 'rb' } },
      { ...second, Constructor: { constructorId: 'other' } }] as ConstructorStanding[];
    const current = updateConstructorHistory(profile, '2026', teams, calendar, null);
    expect(current.careerSummary).toMatchObject({ totalPoints: 137, winCount: 1, championshipCount: 0 });
    expect(updateConstructorHistory(current, '2026', teams, calendar, finale).careerSummary.championshipCount).toBe(1);
    const former = { ...profile, constructorId: 'rb' };
    expect(updateConstructorHistory(former, '2026', teams, calendar, finale)).toBe(former);
  });

  it('preserves archived titles without promoting unverified rows at year rollover', () => {
    const seasons = [
      { season: '2028', position: '1', standingsRound: 1, seasonComplete: true },
      { season: '2027', position: '1', standingsRound: 2, seasonComplete: false },
      { season: '2026', position: '1' }, { season: '2025', position: '1', seasonComplete: false },
      { season: '2024', position: '1' }, { season: '2024', position: '1' },
      { season: '1958', position: '1', seasonComplete: true }, { season: '1955', position: '1' },
    ];
    expect(getCountableChampionshipSeasons(seasons, 'constructor', 2027).map(row => row.season)).toEqual(['2024', '1958']);
    expect(getCountableChampionshipSeasons(seasons, 'driver', 2027)).toHaveLength(3);
  });
});
