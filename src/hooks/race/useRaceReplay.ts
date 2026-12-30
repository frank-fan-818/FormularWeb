import { useEffect, useState } from 'react';
import type { ReplayData } from '@/types/raceReplay';

export type ReplayLoader = (signal: AbortSignal) => Promise<ReplayData | null>;

export function useRaceReplay(load: ReplayLoader) {
  const [data, setData] = useState<ReplayData | null>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    void load(signal).then(result => {
      if (!signal.aborted) setData(result);
    }).catch(() => {
      if (!signal.aborted) setFailed(true);
    });
    return () => controller.abort();
  }, [load, attempt]);

  const retry = () => {
    setFailed(false);
    setData(undefined);
    setAttempt(n => n+1);
  };
  return { data, failed, retry };
}
