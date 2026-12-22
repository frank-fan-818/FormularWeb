import { afterEach, describe, expect, it, vi } from 'vitest';
import { seasonApi } from './season';

afterEach(() => vi.unstubAllGlobals());

describe('calendar used for title decisions', () => {
  it.each([
    { total: '2', expected: 2 },
    { total: undefined, expected: undefined },
    { total: '0', expected: undefined },
  ])('shows the calendar but only marks a complete response ($total)', async ({ total, expected }) => {
    const Races = ['1', '2'].map(round => ({ season: '2026', round }));
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ MRData: { total, RaceTable: { Races } } })));
    const calendar = await seasonApi.getSeasonRaces('2026');
    expect(calendar).toHaveLength(2);
    expect(calendar.map(race => race.calendarTotal)).toEqual([expected, expected]);
  });
});
