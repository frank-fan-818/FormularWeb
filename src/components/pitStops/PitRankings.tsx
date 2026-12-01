import type { ReactNode } from 'react';
import { usePitTranslation } from '@/hooks/usePitTranslation';
import type { AwardData } from '@/types/pitStops';
import { getTeamColor } from '@/utils/teamColors';
import { PitDriver } from './PitDriver';

export type PitView = 'points' | 'event' | 'fastest';

interface RankingRowProps {
  rank: number;
  team: string;
  value: string | number;
  valueLabel: string;
  supporting?: ReactNode;
  children: ReactNode;
}

function RankingRow({ rank, team, value, valueLabel, supporting, children }: RankingRowProps) {
  return (
    <tr className="official-season-row official-season-row--grid" role="row" style={{ borderInlineStartColor: getTeamColor(team) }}>
      <td className="official-rank" role="cell">P{rank}</td>
      <td className="official-identity" role="cell">{children}</td>
      {supporting && <td className="pit-ranking-extra" role="cell">{supporting}</td>}
      <td className="official-points-cell" role="cell">
        <div className="official-points-value">{value}</div>
        <div className="official-points-label">{valueLabel}</div>
      </td>
    </tr>
  );
}

export function PitRankings({ view, data, title }: { view: PitView; data: AwardData; title: string }) {
  const { t } = usePitTranslation();
  const pointsView = view === 'points';
  const leader = data.standings[0]?.points ?? 0;
  const valueLabel = t(pointsView ? 'points' : 'pitOfficialTime');
  const extraLabel = view === 'fastest' ? t('pitEvent') : `${t('pitLap')} / ${t('points')}`;

  return (
    <table className={`official-season-table pit-rankings pit-${view === 'event' ? 'award' : view}-table`} role="table" aria-label={title}>
      <thead role="rowgroup">
        <tr className="official-season-head" role="row">
          <th scope="col" role="columnheader">POS</th>
          <th scope="col" role="columnheader">{t(pointsView ? 'constructor' : 'driver')}</th>
          {!pointsView && <th scope="col" role="columnheader">{extraLabel}</th>}
          <th className="official-points-cell" scope="col" role="columnheader">{valueLabel}</th>
        </tr>
      </thead>
      <tbody role="rowgroup">
        {pointsView ? data.standings.map(row => (
          <RankingRow key={row.team} rank={row.rank} team={row.team} value={row.points} valueLabel={valueLabel}>
            <div className="official-team-title">
              <span className="official-team-swatch" style={{ backgroundColor: getTeamColor(row.team) }} aria-hidden="true" />
              <span>{row.team}</span>
            </div>
            <div className="official-subline">{t('pitGap')} {leader === row.points ? '—' : leader - row.points}</div>
          </RankingRow>
        )) : view === 'fastest' ? data.seasonFastest.map(row => (
          <RankingRow key={row.id} rank={row.rank} team={row.team} value={`${row.duration} s`} valueLabel={valueLabel} supporting={<span>{row.event}</span>}>
            <PitDriver name={row.driver} team={row.team} />
            <div className="official-subline pit-ranking-mobile" title={row.event}>{row.eventAbbreviation}</div>
          </RankingRow>
        )) : data.stops.map(row => {
          const notes = row.notes || (row.irregular ? t('pitFlagged') : '');
          return (
            <RankingRow key={row.id} rank={row.rank} team={row.team} value={`${row.duration} s`} valueLabel={valueLabel} supporting={<span>{row.lap ?? '—'} / {row.points}</span>}>
              <PitDriver name={row.driver} team={row.team} />
              {notes && <div className="official-subline pit-ranking-extra">{notes}</div>}
              <details className="official-subline pit-ranking-mobile">
                <summary>{t('pitDetails')}</summary>
                <div>{t('pitLap')} {row.lap ?? '—'} · {t('points')} {row.points}</div>
                {notes && <div>{notes}</div>}
              </details>
            </RankingRow>
          );
        })}
      </tbody>
    </table>
  );
}
