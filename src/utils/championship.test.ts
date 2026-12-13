import { describe, expect, it } from 'vitest';
import type { Race } from '@/types';
import { getChampionshipStatus } from './championship';

const races = [
  { season: '2026', round: '1' },
  { season: '2026', round: '2', Sprint: { date: '2026-03-14' } },
] as Race[];

function standings(lead: number, round = '1') {
  return [
    { position: '1', points: String(100 + lead), standingsSnapshot: { season: '2026', round } },
    { position: '2', points: '100' },
  ];
}

describe('home championship status', () => {
  it('uses different limits for drivers and constructors on sprint weekends', () => {
    expect(getChampionshipStatus('driver', standings(34), races, races[0]))
      .toEqual({ state: 'clinched', remainingPoints: 33 });
    expect(getChampionshipStatus('constructor', standings(34), races, races[0]))
      .toEqual({ state: 'open', remainingPoints: 58 });
    expect(getChampionshipStatus('constructor', standings(59), races, races[0]))
      .toEqual({ state: 'clinched', remainingPoints: 58 });
  });

  it('keeps the championship open when the runner-up can still tie', () => {
    expect(getChampionshipStatus('driver', standings(33), races, races[0]))
      .toEqual({ state: 'open', remainingPoints: 33 });
  });

  it('uses the final standings order even if the championship ends in a points tie', () => {
    expect(getChampionshipStatus('driver', standings(0, '2'), races, races[1]))
      .toEqual({ state: 'champion' });
  });

  it('reserves the final-round points while either standings or calendar lag', () => {
    expect(getChampionshipStatus('driver', standings(20), races, races[1]).state).toBe('open');
    expect(getChampionshipStatus('driver', standings(20, '2'), races, races[0]).state).toBe('open');
  });

  it('waits for the calendar and for standings with a verified round', () => {
    expect(getChampionshipStatus('driver', standings(60), [], null).state).toBe('unavailable');
    expect(getChampionshipStatus('driver', [{ position: '1', points: '160' }], races, races[1]).state)
      .toBe('unavailable');
  });
});
