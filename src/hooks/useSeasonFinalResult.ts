import { useEffect, useState } from 'react';
import type { Race } from '@/types';
import { getStartedFinale, matchesFinalClassification } from '@/utils/seasonCompletion';

export function useSeasonFinalResult(season: string, races: Race[], updatedAt: number | null): Race | null {
  const [result, setResult] = useState<Race | null>(null);
  const finale = getStartedFinale(season, races);
  const round = finale?.round;

  useEffect(() => {
    if (!round) return;
    const controller = new AbortController();
    const { signal } = controller;
    void import('@/api/raceClassifications')
      .then(({ seasonApi }) => signal.aborted ? null : seasonApi.getRaceResults(season, round, signal))
      .then(race => { if (!signal.aborted) setResult(race); })
      .catch(() => { if (!signal.aborted) setResult(null); });
    return () => controller.abort();
  }, [season, round, updatedAt]);

  return matchesFinalClassification(finale, result) ? result : null;
}
