import { useCallback } from 'react';
import { loadRaceReplay } from '@/api/raceReplay';
import { useAuthSession } from '@/hooks/useAuthSession';
import { useRaceData } from './RaceContext';
import ReplayViewer from './ReplayViewer';

export default function RaceReplay() {
  const { season, round, raceInfo, activeWeekendMode } = useRaceData();
  const { session } = useAuthSession();
  const load = useCallback((signal: AbortSignal) => loadRaceReplay(season, round, signal), [season, round]);

  if (!raceInfo) return null;
  if (activeWeekendMode !== 'post' || Number(season) < 2022) {
    return <div role="status" className="race-partial-notice">
      {activeWeekendMode === 'post' ? '该赛季暂无比赛回放数据。' : '正赛结束并完成数据处理后可查看回放。'}
    </div>;
  }
  return <ReplayViewer key={[session?.user.id, season, round].join('/')} load={load}
    title={raceInfo.raceName} circuit={raceInfo.Circuit.Location.locality} />;
}
