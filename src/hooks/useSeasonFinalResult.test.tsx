import { act, create } from 'react-test-renderer';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { seasonApi } from '@/api/raceClassifications';
import type { Race } from '@/types';
import { useSeasonFinalResult } from './useSeasonFinalResult';

vi.mock('@/api/raceClassifications', () => ({ seasonApi: { getRaceResults: vi.fn() } }));

const races = [
  { season: '2026', round: '1', calendarTotal: 2, date: '2026-03-08' },
  { season: '2026', round: '2', calendarTotal: 2, date: '2026-12-06', time: '13:00:00Z', Circuit: { circuitId: 'yas_marina' } },
] as Race[];
const result = { ...races[1], Results: [{ position: '1', Driver: { driverId: 'race-winner' } }] } as Race;
let current: Race | null;
let view: ReturnType<typeof create>;
function Probe({ updatedAt, season = '2026' }: { updatedAt: number; season?: string }) {
  current = useSeasonFinalResult(season, races, updatedAt);
  return null;
}

afterEach(() => {
  act(() => view?.unmount());
  vi.resetAllMocks();
  vi.useRealTimers();
});

describe('season finale classification', () => {
  it('avoids requests until the last Grand Prix and rechecks on calendar refresh', async () => {
    vi.setSystemTime(new Date('2026-12-06T12:00Z'));
    const getResult = vi.mocked(seasonApi.getRaceResults)
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(result)
      .mockRejectedValueOnce(new Error('unavailable'));
    await act(async () => { view = create(<Probe updatedAt={1} />); });
    expect(getResult).not.toHaveBeenCalled();
    vi.setSystemTime(new Date('2026-12-06T13:00Z'));
    await act(async () => { view.update(<Probe updatedAt={2} />); });
    expect(getResult).toHaveBeenCalledWith('2026', '2', expect.any(AbortSignal));
    expect(current).toBeNull();
    await act(async () => { view.update(<Probe updatedAt={3} />); });
    expect(current).toEqual(result);
    await act(async () => { view.update(<Probe updatedAt={4} />); });
    expect(current).toBeNull();
  });

  it('discards late responses when switching seasons', async () => {
    vi.setSystemTime(new Date('2026-12-31T12:00Z'));
    let resolve!: (race: Race) => void;
    vi.mocked(seasonApi.getRaceResults).mockReturnValue(new Promise(done => { resolve = done; }));
    await act(async () => { view = create(<Probe updatedAt={1} />); });
    await act(async () => { view.update(<Probe updatedAt={2} season="2025" />); });
    await act(async () => resolve(result));
    expect(current).toBeNull();
    expect(seasonApi.getRaceResults).toHaveBeenCalledTimes(1);
  });
});
