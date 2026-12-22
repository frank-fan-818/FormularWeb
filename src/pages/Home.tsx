import { formatNationality } from '@/utils/formatNationality';
import { useNavigate } from 'react-router-dom';
import { lazy, Suspense, type CSSProperties, type ReactNode } from 'react';
import DocumentHead from '@/components/DocumentHead';
import '@/components/loading/TimingBeacon.css';
import { useSeasonDataCached } from '@/hooks/useSeasonDataCached';
import { useSeasonFinalResult } from '@/hooks/useSeasonFinalResult';
import { useRacesByStatus } from '@/hooks/useRaceStatus';
import { useAppStore } from '@/store';
import { useRaceSchedule } from '@/hooks/useRaceSchedule';
import { formatLocalDateTime } from '@/utils/dateTime';
import { getTeamColor } from '@/utils/teamColors';
import { buildSeasonSummary } from '@/utils/seasonSummary';
import { formatShortRaceName } from '@/utils/raceDisplayName';
import { getChampionshipStatus, type ChampionshipStatus } from '@/utils/championship';

const RacePredictionSummary = lazy(() => import('@/components/RacePredictionSummary'));
const HeroCircuitStage = lazy(() => import('@/components/home/HeroCircuitStage'));
const ChampionshipBadge = lazy(() => import('@/components/home/ChampionshipBadge'));

const preloadRoute = (pathname: string) => {
  void import('@/utils/routePreload').then((module) => module.preloadRoute(pathname));
};

const WEEKEND_LABELS = {
  fp1: '一练',
  fp2: '二练',
  fp3: '三练',
  qualifying: '排位赛',
  sprintQualifying: '冲刺排位',
  sprint: '冲刺赛',
  race: '正赛',
};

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

const HOME_HEAD = (
  <DocumentHead
    title="FrankPitwall — 赛季总览"
    description="FrankPitwall — Formula 1 race analytics, telemetry, and predictions"
  />
);

const Home = () => {
  const navigate = useNavigate();
  const navProps = (path: string) => ({
    onPointerEnter: () => preloadRoute(path),
    onFocus: () => preloadRoute(path),
    onClick: () => navigate(path),
  });
  const { formatRaceDateTimeFull, formatSessionDateLabel, getRaceWeekendTimeline, timeZoneLabel } = useRaceSchedule();
  const currentSeason = useAppStore((state) => state.currentSeason);
  const {
    driverStandings,
    constructorStandings,
    races,
    loading,
    error,
    isOffline,
    isStale,
    updatedAt,
    refetch,
    resources,
  } = useSeasonDataCached(currentSeason);
  const finalRaceResult = useSeasonFinalResult(currentSeason, races, resources.races.updatedAt);
  const { ongoingRace, nextRace } = useRacesByStatus(races);
  const seasonSummary = buildSeasonSummary(races, driverStandings, constructorStandings);
  const ongoingFinished = ongoingRace && seasonSummary.latestCompletedRace === ongoingRace;
  const focusRace = finalRaceResult ? null : ongoingFinished ? nextRace : ongoingRace ?? nextRace;
  const seasonStatus = finalRaceResult ? '赛季已结束' : races.length ? '赛果待更新' : '赛历待更新';
  const headline = focusRace?.raceName || `${currentSeason} ${seasonStatus}`;
  const driverLeaderPoints = driverStandings[0] ? parseFloat(driverStandings[0].points) : 0;
  const constructorLeaderPoints = constructorStandings[0] ? parseFloat(constructorStandings[0].points) : 0;

  if (loading) {
    return (
      <div className="page-container">
        {HOME_HEAD}
        <div className="timing-beacon timing-beacon--page" role="status" aria-live="polite" aria-busy="true" aria-label="正在加载首页数据..." data-loading-variant="page">
          <span className="loading-indicator" aria-hidden="true" />
          <strong className="timing-beacon__label">正在加载首页数据...</strong>
        </div>
      </div>
    );
  }

  const hasAnySeasonData = races.length > 0 || driverStandings.length > 0 || constructorStandings.length > 0;
  if (error && !hasAnySeasonData) {
    return (
      <div className="page-container">
        {HOME_HEAD}
        <div className="home-error-state" role="alert">
          <strong>赛季数据暂时无法加载，请检查网络后重试。</strong>
          <button type="button" onClick={refetch}>重试</button>
        </div>
      </div>
    );
  }

  const driverLeader = driverStandings[0];
  const constructorLeader = constructorStandings[0];
  const completedRounds = finalRaceResult ? races.length : seasonSummary.completedRounds;
  const latestCompletedRace = finalRaceResult ?? seasonSummary.latestCompletedRace;
  const driverTitle = getChampionshipStatus('driver', driverStandings, races, finalRaceResult);
  const constructorTitle = getChampionshipStatus('constructor', constructorStandings, races, finalRaceResult);
  const weekendTimeline = getRaceWeekendTimeline(focusRace ?? null, WEEKEND_LABELS);
  const focusRacePath = focusRace ? `/races/${focusRace.round}/info?season=${encodeURIComponent(focusRace.season)}` : '/races';
  const driverLeaderColor = driverLeader?.Constructors[0] ? getTeamColor(driverLeader.Constructors[0].constructorId) : '#4285F4';
  const constructorLeaderColor = constructorLeader ? getTeamColor(constructorLeader.Constructor.constructorId) : '#8B5CF6';
  const progressPercent = seasonSummary.totalRounds > 0
    ? Math.min(100, Math.round((completedRounds / seasonSummary.totalRounds) * 100))
    : 0;

  const statusCopy = (res: { loading: boolean; error: unknown }) => (
    res.loading ? '正在补齐数据...' : res.error ? '该数据暂时不可用' : '当前赛季暂无积分榜数据'
  );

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
    <div className="page-container">
      {HOME_HEAD}
      {(isOffline || isStale || (error && hasAnySeasonData)) ? (
        <div className="data-freshness-notice" role="status">
          <strong>{isOffline ? '当前离线，已显示最近可用数据' : '数据更新暂时失败，已显示最近可用数据'}</strong>
          {updatedAt ? <span>更新于 {formatLocalDateTime(updatedAt)}</span> : null}
          <button type="button" className="notice-retry" onClick={refetch}>重试</button>
        </div>
      ) : null}

      <section
        className="home-command-surface"
        style={{ '--leader-accent': driverLeaderColor } as CSSProperties}
        aria-labelledby="home-command-title"
      >
        <div className="home-aurora-layer" aria-hidden="true" />
        <div className="home-pointer-glow" aria-hidden="true" />

        <div className="home-command-status">
          <span className="home-season-pill">
            <span className="home-season-pill-dot" aria-hidden="true" />
            {currentSeason} 赛季
          </span>
          <span className={`home-status-pill ${focusRace && ongoingRace && !ongoingFinished ? 'is-live' : ''}`}>
            <span className="pitwall-lights" aria-hidden="true"><i /><i /><i /><i /><i /></span>
            {focusRace ? ongoingRace && !ongoingFinished ? '当前赛周' : '下一站' : seasonStatus}
          </span>
        </div>

        <div className="home-command-lead">
          <div className="home-command-copy">
            <h1 id="home-command-title" title={headline}>
              {headline}
            </h1>
            {focusRace ? (
              <p>
                <strong>{focusRace.Circuit.circuitName}</strong>
                <span className="home-location-chip">
                  {focusRace.Circuit.Location.locality} · {focusRace.Circuit.Location.country}
                </span>
              </p>
            ) : null}
            <time className="tabular-nums">
              {focusRace ? formatRaceDateTimeFull(focusRace) : `${completedRounds}/${seasonSummary.totalRounds || '--'}`}
            </time>
            <div className="home-command-actions">
              <button type="button" className="home-command-primary" {...navProps(focusRacePath)}>
                <span>{focusRace ? '查看赛事' : '完整赛历'}</span>
                <span className="home-btn-arrow" aria-hidden="true">→</span>
              </button>
              <button type="button" className="home-command-secondary" {...navProps('/seasons')}>
                查看完整积分榜
              </button>
            </div>
          </div>

          {focusRace ? (
            <Suspense fallback={null}>
              <HeroCircuitStage
                circuitId={focusRace.Circuit.circuitId}
                round={focusRace.round}
              />
            </Suspense>
          ) : null}
        </div>

        {focusRace ? (
          <div className="home-prediction-slot">
            <Suspense fallback={<div className="home-prediction-strip is-loading" role="status">正在准备赛事预测…</div>}>
              <RacePredictionSummary season={focusRace.season} round={focusRace.round} />
            </Suspense>
          </div>
        ) : null}

        <dl className="home-core-facts">
          <div className="home-fact-tile">
            <dt>赛季进度</dt>
            <dd className="tabular-nums">{completedRounds}/{seasonSummary.totalRounds || '--'}</dd>
            <div className="home-fact-progress" aria-hidden="true">
              <span style={{ '--progress': `${progressPercent}%` } as CSSProperties} />
            </div>
            <span>{seasonSummary.totalRounds - completedRounds} 站未完成</span>
          </div>
          <div className="home-fact-tile" style={{ '--fact-accent': driverLeaderColor } as CSSProperties}>
            <dt>车手榜领跑</dt>
            <dd>{driverLeader ? `${driverLeader.Driver.givenName[0]}. ${driverLeader.Driver.familyName}` : '--'}</dd>
            {!driverLeader ? <span>{statusCopy(resources.drivers)}</span> : null}
          </div>
          <div className="home-fact-tile" style={{ '--fact-accent': constructorLeaderColor } as CSSProperties}>
            <dt>车队榜领跑</dt>
            <dd>{constructorLeader?.Constructor.name || '--'}</dd>
            {!constructorLeader ? <span>{statusCopy(resources.constructors)}</span> : null}
          </div>
          <div className="home-fact-tile">
            <dt>最近完赛</dt>
            <dd>{formatShortRaceName(latestCompletedRace)}</dd>
            {latestCompletedRace ? (
              <button
                type="button"
                className="home-fact-action"
                onClick={() => navigate(`/races/${latestCompletedRace.round}/results?season=${encodeURIComponent(currentSeason)}`)}
              >
                R{latestCompletedRace.round} · 查看结果
              </button>
            ) : <span>--</span>}
          </div>
        </dl>

        {weekendTimeline.length > 0 ? (
          <div className="home-weekend-schedule" aria-label="赛周日程">
            <div className="home-weekend-heading compact-weekend-heading">
              <h2>赛周日程</h2>
              <span>{timeZoneLabel}</span>
            </div>
            <div className="home-weekend-sessions compact-weekend-sessions">
              {weekendTimeline.slice(0, 5).map((session) => (
                <div key={session.key} className={`home-weekend-session compact-weekend-session is-${session.state} ${session.isNext ? 'is-next' : ''}`}>
                  <div className="compact-weekend-session-heading">
                    <strong>{session.label}</strong>
                    {session.state === 'live' || session.state === 'completed' || session.isNext ? (
                      <small>{session.state === 'live' ? '进行中' : session.state === 'completed' ? '已结束' : '下一场'}</small>
                    ) : null}
                  </div>
                  <div className="compact-weekend-session-start">
                    <span className="compact-weekend-session-date">{formatSessionDateLabel(session.session ?? {})}</span>
                    <time className="tabular-nums" dateTime={session.session?.date && session.session.time ? `${session.session.date}T${session.session.time}` : undefined}>{session.timeLabel}</time>
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : null}
      </section>

      <section className="standings-section home-deferred-section home-deferred-section--large">
        <div className="section-heading-row">
          <h2 className="section-title-f1">
            <span className="section-title-accent section-title-accent-primary" />
            积分榜 TOP 3
          </h2>
          <button type="button" className="standings-inline-link" {...navProps('/seasons')}>
            <span>查看完整积分榜</span>
            <span className="home-btn-arrow" aria-hidden="true">→</span>
          </button>
        </div>

        <div className="standings-grid">
          {renderStandingsCard('车手积分榜', driverRows, driverLeaderPoints, driverTitle, `${currentSeason} 年度车手世界冠军`, resources.drivers)}
          {renderStandingsCard('车队积分榜', constructorRows, constructorLeaderPoints, constructorTitle, `${currentSeason} 年度车队世界冠军`, resources.constructors)}
        </div>
      </section>
    </div>
  );
};

export default Home;
