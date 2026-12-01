import { useCallback, useEffect, useRef, useState } from 'react';
import { getAwardData, getRacePitData } from '@/api/pitStops';
import type { AwardData, RacePitData } from '@/types/pitStops';
import { browserStorage, getMemoryCacheSnapshot, getPersistentCacheSnapshot, setMemoryCacheValue, writePersistentCacheValue } from './useCachedData';

const REFRESH_MS = 5 * 60_000;
const STALE_MS = 7 * 24 * 60 * 60_000;
// Public standings survive the legacy cache purge on authentication changes.
const pitStorage = browserStorage('f1-public-cache-v2:');
const awardPreloads = new Map<string, Promise<AwardData | null>>();

function hasRecords(data: AwardData | RacePitData): boolean {
  return 'records' in data ? data.records.length > 0
    : data.standings.length > 0 || data.stops.length > 0 || data.seasonFastest.length > 0;
}

function cachePitData(key: string, data: AwardData | RacePitData): void {
  const now = Date.now();
  setMemoryCacheValue(key, data, now);
  void writePersistentCacheValue(pitStorage, key, data, now).catch(() => undefined);
}

export function preloadPitAward(season: string): void {
  const key = `pit-stops:award:${season}:`;
  if (navigator.onLine === false || document.visibilityState === 'hidden' || awardPreloads.has(key)
      || getMemoryCacheSnapshot<AwardData>(key, REFRESH_MS, STALE_MS)) return;

  const request = (async () => {
    if (await getPersistentCacheSnapshot<AwardData>(pitStorage, key, REFRESH_MS, STALE_MS)) return null;
    const data = await getAwardData(season, '', new AbortController().signal);
    if (!data.stale && hasRecords(data)) cachePitData(key, data);
    return data;
  })().finally(() => awardPreloads.delete(key));
  awardPreloads.set(key, request);
  void request.catch(() => undefined);
}

function usePitResource<T extends AwardData | RacePitData>(kind: 'award' | 'race', season: string, round: string, enabled: boolean) {
  const key = `pit-stops:${kind}:${season}:${round}`;
  const [attempt, setAttempt] = useState(0);
  const handledAttempt = useRef(0);
  const initialState = () => {
    const data = enabled ? getMemoryCacheSnapshot<T>(key, REFRESH_MS, STALE_MS)?.data ?? null : null;
    return { key, data, loading: enabled && !data, error: false };
  };
  const [state, setState] = useState(initialState);
  useEffect(() => {
    if (!enabled) { setState({ key, data: null, loading: false, error: false }); return; }
    const manualRetry = attempt !== handledAttempt.current;
    handledAttempt.current = attempt;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    let running = false;
    const schedule = (delay = REFRESH_MS) => {
      clearTimeout(timer);
      if (!controller.signal.aborted) timer = setTimeout(() => { void refresh(); }, delay);
    };
    const refresh = async (force = false, retry = false) => {
      if (controller.signal.aborted || running) return;
      running = true;
      const saved = getMemoryCacheSnapshot<T>(key, REFRESH_MS, STALE_MS)
        ?? await getPersistentCacheSnapshot<T>(pitStorage, key, REFRESH_MS, STALE_MS);
      let delay = REFRESH_MS;
      try {
        if (controller.signal.aborted) return;
        const cached = saved?.freshness === 'stale' ? { ...saved.data, stale: true } : saved?.data ?? null;
        if (navigator.onLine === false || document.visibilityState === 'hidden') {
          setState({ key, data: cached, loading: !cached && navigator.onLine !== false, error: !cached && navigator.onLine === false });
          return;
        }
        const age = saved ? Date.now() - saved.timestamp : REFRESH_MS;
        if (!force && cached && !cached.stale && age < REFRESH_MS) {
          setState({ key, data: cached, loading: false, error: false });
          delay = REFRESH_MS - age;
          return;
        }
        setState({ key, data: saved?.data ?? null, loading: true, error: false });
        const load = kind === 'award' ? getAwardData : getRacePitData;
        const preload = retry ? undefined : awardPreloads.get(key);
        const preloaded = preload ? await preload : null;
        if (controller.signal.aborted) return;
        // With a visible snapshot, let the refresh wait for a stale edge entry to revalidate.
        const data = preloaded ?? await load(season, round, controller.signal, retry || (saved !== null && age >= REFRESH_MS));
        if (controller.signal.aborted) return;
        const complete = hasRecords(data) && !('partial' in data && data.partial);
        if (!complete && saved) throw new Error('Incomplete pit data update');
        if (complete && !data.stale && !preloaded) cachePitData(key, data);
        setState({ key, data: data as T, loading: false, error: false });
      } catch {
        if (controller.signal.aborted) return;
        const data = saved ? { ...saved.data, stale: true } : null;
        setState({ key, data, loading: false, error: true });
      } finally { running = false; schedule(delay); }
    };
    const wake = () => { void refresh(true); };
    document.addEventListener('visibilitychange', wake);
    window.addEventListener('focus', wake);
    window.addEventListener('online', wake);
    void refresh(manualRetry, manualRetry);
    return () => {
      controller.abort(); clearTimeout(timer);
      document.removeEventListener('visibilitychange', wake);
      window.removeEventListener('focus', wake);
      window.removeEventListener('online', wake);
    };
  }, [attempt, enabled, key, kind, round, season]);
  const retry = useCallback(() => setAttempt(value => value + 1), []);
  return { ...(state.key === key && enabled ? state : initialState()), retry };
}
export const usePitAward = (season: string, round = '', enabled = true) => usePitResource<AwardData>('award', season, round, enabled);
export const useRacePitStops = (season: string, round: string, enabled = true) => usePitResource<RacePitData>('race', season, round, enabled);
