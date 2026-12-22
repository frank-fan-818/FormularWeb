import { describe, expect, it } from 'vitest';
import type { ChampionshipStanding, Race } from '@/types';
import { getChampionshipStatus } from './championship';

const races = [
  { season: '2026', round: '1', calendarTotal: 2, date: '2026-03-08', Circuit: { circuitId: 'albert_park' } },
  { season: '2026', round: '2', calendarTotal: 2, date: '2026-12-06', time: '13:00:00Z', Circuit: { circuitId: 'yas_marina' } },
] as Race[];
const finale = { ...races[1], Results: [{ position: '1', Driver: { driverId: 'race-winner' } }] } as Race;
const finished = Date.parse('2026-12-06T15:00:00Z');

function standings(lead: number, round = '2'): ChampionshipStanding[] {
  const standingsSnapshot = { season: '2026', round };
  return [
    { position: '1', points: String(100 + lead), wins: '1', standingsSnapshot },
    { position: '2', points: '100', wins: '1', standingsSnapshot },
  ];
}

describe.each(['driver', 'constructor'] as const)('%s championship status', kind => {
  it('never declares even an insurmountable lead before the finale', () => {
    expect(getChampionshipStatus(kind, standings(150, '1'), races, null, finished)).toEqual({ state: 'open' });
    expect(getChampionshipStatus(kind, standings(150), races, finale, Date.parse('2026-12-06T12:00Z')).state)
      .not.toBe('champion');
  });

  it('requires a published race winner for the exact final round and venue', () => {
    for (const result of [
      null, races[1], { ...finale, Results: [] }, { ...finale, season: '2025' },
      { ...finale, round: '1' }, { ...finale, Circuit: races[0].Circuit },
      { ...finale, Results: [finale.Results![0], finale.Results![0]] },
      { ...finale, Results: [{ ...finale.Results![0], position: '2' }] },
    ]) {
      expect(getChampionshipStatus(kind, standings(45), races, result, finished).state).not.toBe('champion');
    }
  });

  it('rejects missing, mixed, stale or ambiguous standings', () => {
    const [leader, second] = standings(14);
    for (const snapshot of [
      [], [leader], standings(14, '1'), standings(14, '3'), standings(-1),
      [leader, standings(14, '1')[1]], [leader, { ...second, position: '1' }],
      [{ ...leader, standingsSnapshot: undefined }, second], [{ ...leader, points: '' }, second],
    ]) {
      expect(getChampionshipStatus(kind, snapshot, races, finale, finished).state).not.toBe('champion');
    }
  });

  it('rejects a partial or mixed calendar', () => {
    for (const calendar of [[], [races[1]], [races[1], races[1]], [{ ...races[0], season: '2025' }, races[1]],
      races.map(race => ({ ...race, calendarTotal: undefined })), races.map(race => ({ ...race, calendarTotal: 3 }))]) {
      expect(getChampionshipStatus(kind, standings(15), calendar, finale, finished).state).not.toBe('champion');
    }
  });

  it('uses the final standings order even if the championship ends in a points tie', () => {
    expect(getChampionshipStatus(kind, standings(0), races, finale, finished)).toEqual({ state: 'champion' });
  });

  it.each([true, false])('waits for the standings to include the last race win (sprint=%s)', isSprintWeekend => {
    const schedule = [races[0], { ...races[1], isSprintWeekend }];
    const [leader, runnerUp] = standings(100);
    for (const wins of ['0', '', undefined]) {
      expect(getChampionshipStatus(kind, [leader, { ...runnerUp, wins }], schedule, finale, finished).state)
        .not.toBe('champion');
    }
  });
});
