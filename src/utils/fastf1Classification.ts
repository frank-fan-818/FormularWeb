import type { FastF1RaceAnalytics } from '@/types';

export function hasTimedSessionClassification(payload: FastF1RaceAnalytics): boolean {
  if (/^FP[123]$/.test(payload.session)) {
    if (
      payload.noTimedLaps === true
      && payload.lapTimeSeries.length === 0
      && Boolean(payload.raceControlMessages?.some(
        (msg) => msg.flag?.toUpperCase() === 'CHEQUERED' || msg.message.toUpperCase().includes('CHEQUERED'),
      ))
    ) {
      return true;
    }
    return Boolean(payload.sessionResults?.some((row) => (row.position || 0) > 0 && row.time));
  }
  if (['SQ', 'SS'].includes(payload.session)) {
    return Boolean(payload.qualifyingAnalysis?.phaseResults?.some((row) =>
      Object.values(row.phases).some((phase) => phase.time)));
  }
  return true;
}
