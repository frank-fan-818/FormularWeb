import { lazy, Suspense, type CSSProperties, type ReactNode } from 'react';
import type { Race } from '@/types';
import type { useSeasonDataCached } from '@/hooks/useSeasonDataCached';
import { formatNationality } from '@/utils/formatNationality';
import { getTeamColor } from '@/utils/teamColors';
import { getChampionshipStatus, type ChampionshipStatus } from '@/utils/championship';

const ChampionshipBadge = lazy(() => import('@/components/home/ChampionshipBadge'));

interface StandingRowItem {
  key: string;
  position: string;
  points: string;
  teamColor: string;
  ratio: number;
  name: string;
  nameRoute: string;
  sublabel: ReactNode;
  subRoute?: string;
}

const getPointsRatio = (points: string, leader: number) => {
  const value = parseFloat(points);
  return Number.isFinite(value) && leader > 0 ? Math.max(8, Math.min(100, Math.round((value / leader) * 100))) : 0;
};

const formatGap = (points: string, leader: number) => {
  const value = parseFloat(points);
  return !Number.isFinite(value) || !Number.isFinite(leader) || value === leader ? '领先' : `-${(leader - value).toFixed(0)}`;
};

type Props = Pick<ReturnType<typeof useSeasonDataCached>, 'driverStandings' | 'constructorStandings' | 'races' | 'resources'> & {
  currentSeason: string;
  finalRaceResult: Race | null;
  navProps: (path: string) => React.ButtonHTMLAttributes<HTMLButtonElement>;
  statusCopy: (resource: { loading: boolean; error: unknown }) => string;
};

export default function HomeStandings({
  currentSeason, finalRaceResult, driverStandings, constructorStandings, races, resources, navProps, statusCopy,
}: Props) {
  const driverLeaderPoints = driverStandings[0] ? parseFloat(driverStandings[0].points) : 0;
  const constructorLeaderPoints = constructorStandings[0] ? parseFloat(constructorStandings[0].points) : 0;

  const driverTitle = getChampionshipStatus('driver', driverStandings, races, finalRaceResult);
  const constructorTitle = getChampionshipStatus('constructor', constructorStandings, races, finalRaceResult);

  const renderStandingsCard = (
    heading: string,
    rows: StandingRowItem[],
    leaderPoints: number,
    titleStatus: ChampionshipStatus,
    titleLabel: string,
    res: { loading: boolean; error: unknown },
  ) => (
    <div className="standings-card-f1 official-standings-card">
      <div className="official-standings-header">
        <span>{heading}</span>
        <strong>积分</strong>
      </div>
      <div className="standings-list-f1">
        {rows.length === 0 ? (
          <div className={`standings-module-state ${res.error ? 'is-error' : ''}`}>
            {statusCopy(res)}
          </div>
        ) : rows.map((row) => (
          <div
            key={row.key}
            className={`standings-item-f1 official-standings-row ${row.position === '1' ? 'is-leader-row' : ''}`}
            data-podium-position={row.position}
            data-championship={row.position === '1' ? titleStatus.state : undefined}
            style={{ '--row-team-color': row.teamColor, '--points-ratio': `${row.ratio}%` } as CSSProperties}
          >
            <span className="standings-rank-num tabular-nums">{row.position.padStart(2, '0')}</span>
            <div className="standings-info-f1">
              <button type="button" className="standings-link-f1 standings-name-f1 clickable-f1" title={row.name} {...navProps(row.nameRoute)}>
                {row.name}
              </button>
              <div className="standings-sub-row">
                {row.subRoute ? (
                  <button type="button" className="standings-link-f1 standings-team-f1 clickable-f1" {...navProps(row.subRoute)}>
                    {row.sublabel}
                  </button>
                ) : (
                  <span className="standings-team-f1">{row.sublabel}</span>
                )}
                {row.position === '1' && titleStatus.state === 'champion' ? (
                  <Suspense fallback={null}>
                    <ChampionshipBadge title={titleLabel} />
                  </Suspense>
                ) : null}
              </div>
              <div className="standings-bar-track" aria-hidden="true">
                <span className="standings-bar-fill" />
              </div>
            </div>
            <div className="standings-metric-col">
              <div className="standings-points-f1 tabular-nums">
                {row.points}
                <span className="points-unit">pts</span>
              </div>
              <span className={`standings-gap-f1 tabular-nums ${row.position === '1' ? 'is-leader' : ''}`}>
                {formatGap(row.points, leaderPoints)}
              </span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );

  const driverRows: StandingRowItem[] = driverStandings.slice(0, 3).map((item) => {
    const team = item.Constructors[0];
    return {
      key: item.Driver.driverId,
      position: item.position,
      points: item.points,
      teamColor: getTeamColor(team?.constructorId || 'unknown'),
      ratio: getPointsRatio(item.points, driverLeaderPoints),
      name: `${item.Driver.givenName} ${item.Driver.familyName}`,
      nameRoute: `/drivers/${item.Driver.driverId}`,
      sublabel: team?.name || '-',
      subRoute: team ? `/constructors/${team.constructorId}` : undefined,
    };
  });

  const constructorRows: StandingRowItem[] = constructorStandings.slice(0, 3).map((item) => ({
    key: item.Constructor.constructorId,
    position: item.position,
    points: item.points,
    teamColor: getTeamColor(item.Constructor.constructorId),
    ratio: getPointsRatio(item.points, constructorLeaderPoints),
    name: item.Constructor.name,
    nameRoute: `/constructors/${item.Constructor.constructorId}`,
    sublabel: formatNationality(item.Constructor.nationality),
  }));

  return (
    <div className="standings-grid">
      {renderStandingsCard('车手积分榜', driverRows, driverLeaderPoints, driverTitle, `${currentSeason} 年度车手世界冠军`, resources.drivers)}
      {renderStandingsCard('车队积分榜', constructorRows, constructorLeaderPoints, constructorTitle, `${currentSeason} 年度车队世界冠军`, resources.constructors)}
    </div>
  );
}
