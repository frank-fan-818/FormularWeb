import { formatNationality } from '@/utils/formatNationality';
import { useNavigate } from 'react-router-dom';
import { lazy, Suspense, useCallback, useState, type CSSProperties } from 'react';
import DocumentHead from '@/components/DocumentHead';
import '@/components/loading/TimingBeacon.css';
import { useSeasonDataCached } from '@/hooks/useSeasonDataCached';
import { useRacesByStatus } from '@/hooks/useRaceStatus';
import { useAppStore } from '@/store';
import { useRaceSchedule } from '@/hooks/useRaceSchedule';
import { useViewportActivation } from '@/hooks/race/useViewportActivation';
import { useReducedMotion } from '@/hooks/useReducedMotion';
import { formatLocalDateTime } from '@/utils/dateTime';
import { getTeamColor } from '@/utils/teamColors';
import { buildSeasonSummary } from '@/utils/seasonSummary';
import { formatShortRaceName } from '@/utils/raceDisplayName';
import { getChampionshipStatus, type ChampionshipStatus } from '@/utils/championship';

const RacePredictionSummary = lazy(() => import('@/components/RacePredictionSummary'));

const preloadRoute = (pathname: string) => {
  void import('@/utils/routePreload').then((module) => module.preloadRoute(pathname));
};

const TEXT = {
  seasonEnded: '\u8d5b\u5b63\u5df2\u7ed3\u675f',
  nextRace: '\u4e0b\u4e00\u7ad9',
  ongoingRace: '\u5f53\u524d\u8d5b\u5468',
  live: '\u8fdb\u884c\u4e2d',
  standingsTopThree: '\u79ef\u5206\u699c TOP 3',
  driverStandings: '\u8f66\u624b\u79ef\u5206\u699c',
  constructorStandings: '\u8f66\u961f\u79ef\u5206\u699c',
  points: '\u79ef\u5206',
  gap: '\u5dee\u8ddd',
  leader: '\u9886\u5148',
  loading: '\u6b63\u5728\u52a0\u8f7d\u9996\u9875\u6570\u636e...',
  staleData: '\u6570\u636e\u66f4\u65b0\u6682\u65f6\u5931\u8d25\uff0c\u5df2\u663e\u793a\u6700\u8fd1\u53ef\u7528\u6570\u636e',
  offlineData: '\u5f53\u524d\u79bb\u7ebf\uff0c\u5df2\u663e\u793a\u6700\u8fd1\u53ef\u7528\u6570\u636e',
  updatedAt: '\u66f4\u65b0\u4e8e',
  viewFullStandings: '\u67e5\u770b\u5b8c\u6574\u79ef\u5206\u699c',
  driverLeader: '\u8f66\u624b\u699c\u9886\u8dd1',
  constructorLeader: '\u8f66\u961f\u699c\u9886\u8dd1',
  unavailable: '\u8d5b\u5b63\u6570\u636e\u6682\u65f6\u65e0\u6cd5\u52a0\u8f7d\uff0c\u8bf7\u68c0\u67e5\u7f51\u7edc\u540e\u91cd\u8bd5\u3002',
  retry: '\u91cd\u8bd5',
  moduleLoading: '\u6b63\u5728\u8865\u9f50\u6570\u636e...',
  moduleUnavailable: '\u8be5\u6570\u636e\u6682\u65f6\u4e0d\u53ef\u7528',
  moduleEmpty: '\u5f53\u524d\u8d5b\u5b63\u6682\u65e0\u79ef\u5206\u699c\u6570\u636e',
  seasonProgress: '\u8d5b\u5b63\u8fdb\u5ea6',
  latestCompleted: '\u6700\u8fd1\u5b8c\u8d5b',
  weekendSchedule: '\u8d5b\u5468\u65e5\u7a0b',
  viewRace: '\u67e5\u770b\u8d5b\u4e8b',
  fullCalendar: '\u5b8c\u6574\u8d5b\u5386',
};

const WEEKEND_LABELS = {
  fp1: '\u4e00\u7ec3',
  fp2: '\u4e8c\u7ec3',
  fp3: '\u4e09\u7ec3',
  qualifying: '\u6392\u4f4d\u8d5b',
  sprintQualifying: '\u51b2\u523a\u6392\u4f4d',
  sprint: '\u51b2\u523a\u8d5b',
  race: '\u6b63\u8d5b',
};

const PODIUM_MEDALS: Record<string, string> = { '1': '金', '2': '银', '3': '铜' };

function PodiumMedal({ position }: { position: string }) {
  const metal = PODIUM_MEDALS[position];
  return (
    <div className="home-podium-medal" data-position={position}>
      <strong>{position}</strong>
      {metal ? <small>{metal}</small> : null}
    </div>
  );
}

function ChampionshipBadge({ status, title }: { status: ChampionshipStatus; title: string }) {
  const [inView, setInView] = useState(false);
  const reducedMotion = useReducedMotion();
  const onActivate = useCallback(() => setInView(true), []);
  const badgeRef = useViewportActivation({
    enabled: !inView && !reducedMotion && (status.state === 'clinched' || status.state === 'champion'),
    onActivate,
    rootMargin: '0px',
  });

  if (status.state === 'unavailable') return <span className="standings-gap-f1">冠军状态待更新</span>;
  if (status.state === 'open') {
    return <span className="standings-gap-f1">争冠未定 · 最多可追 {status.remainingPoints} 分</span>;
  }

  return (
    <div ref={badgeRef} className="home-championship-badge" data-shine={inView || undefined}>
      <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M7 3h10v6a5 5 0 0 1-10 0V3Zm0 2H3v2a4 4 0 0 0 4 4m10-6h4v2a4 4 0 0 1-4 4m-5 3v5m-5 2h10" />
      </svg>
      <span>{title}{status.state === 'clinched' ? ' · 提前锁定' : ''}</span>
    </div>
  );
}

const Home = () => {
  const navigate = useNavigate();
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
  const { ongoingRace, nextRace } = useRacesByStatus(races);
  const driverLeaderPoints = driverStandings[0] ? parseFloat(driverStandings[0].points) : 0;
  const constructorLeaderPoints = constructorStandings[0] ? parseFloat(constructorStandings[0].points) : 0;

  if (loading) {
    return (
      <div className="page-container">
        <DocumentHead title="F1 Dashboard — 季节总览" description="Formula 1 data dashboard with race analytics, telemetry, and predictions" />
        <div className="timing-beacon timing-beacon--page" role="status" aria-live="polite" aria-busy="true" aria-label={TEXT.loading} data-loading-variant="page">
          <span className="loading-indicator" aria-hidden="true" />
          <strong className="timing-beacon__label">{TEXT.loading}</strong>
        </div>
      </div>
    );
  }

  const hasAnySeasonData = races.length > 0 || driverStandings.length > 0 || constructorStandings.length > 0;

  if (error && !hasAnySeasonData) {
    return (
      <div className="page-container">
        <DocumentHead title="F1 Dashboard — 季节总览" description="Formula 1 data dashboard with race analytics, telemetry, and predictions" />
        <div className="home-error-state" role="alert">
          <strong>{TEXT.unavailable}</strong>
          <button type="button" onClick={refetch}>{TEXT.retry}</button>
        </div>
      </div>
    );
  }

  const driverLeader = driverStandings[0];
  const constructorLeader = constructorStandings[0];
  const seasonSummary = buildSeasonSummary(races, driverStandings, constructorStandings);
  const driverTitle = getChampionshipStatus('driver', driverStandings, races, seasonSummary.latestCompletedRace);
  const constructorTitle = getChampionshipStatus('constructor', constructorStandings, races, seasonSummary.latestCompletedRace);
  const focusRace = ongoingRace ?? nextRace;
  const weekendTimeline = getRaceWeekendTimeline(focusRace ?? null, WEEKEND_LABELS);
  const focusRacePath = focusRace
    ? `/races/${focusRace.round}/info?season=${encodeURIComponent(focusRace.season)}`
    : '/races';

  const formatGap = (points: string, leaderPoints: number) => {
    const value = parseFloat(points);
    if (!Number.isFinite(value) || !Number.isFinite(leaderPoints) || value === leaderPoints) {
      return TEXT.leader;
    }

    return `-${(leaderPoints - value).toFixed(0)}`;
  };

  return (
    <div className="page-container">
      <DocumentHead title="F1 Dashboard — 季节总览" description="Formula 1 data dashboard with race analytics, telemetry, and predictions" />
      {(isOffline || isStale || (error && (races.length > 0 || driverStandings.length > 0))) ? (
        <div className="data-freshness-notice" role="status">
          <strong>{isOffline ? TEXT.offlineData : TEXT.staleData}</strong>
          {updatedAt ? <span>{TEXT.updatedAt} {formatLocalDateTime(updatedAt)}</span> : null}
          <button type="button" className="notice-retry" onClick={refetch}>{TEXT.retry}</button>
        </div>
      ) : null}
      <section className="home-command-surface" aria-labelledby="home-command-title">
        <div className="home-command-status">
          <span>{currentSeason} SEASON</span>
          <span className={ongoingRace ? 'is-live' : ''}>
            <i />{ongoingRace ? TEXT.ongoingRace : focusRace ? TEXT.nextRace : TEXT.seasonEnded}
          </span>
        </div>

        <div className="home-command-lead">
          <div>
            <h1 id="home-command-title" title={focusRace?.raceName || `${currentSeason} ${TEXT.seasonEnded}`}>{focusRace?.raceName || `${currentSeason} ${TEXT.seasonEnded}`}</h1>
            {focusRace ? (
              <p>
                <strong>{focusRace.Circuit.circuitName}</strong>
                <span>{focusRace.Circuit.Location.locality} · {focusRace.Circuit.Location.country}</span>
              </p>
            ) : null}
            <time>{focusRace ? formatRaceDateTimeFull(focusRace) : `${seasonSummary.completedRounds}/${seasonSummary.totalRounds}`}</time>
          </div>
          <div className="home-command-actions">
            <button
              type="button"
              className="home-command-primary"
              onPointerEnter={() => preloadRoute(focusRacePath)}
              onFocus={() => preloadRoute(focusRacePath)}
              onClick={() => navigate(focusRacePath)}
            >
              {focusRace ? TEXT.viewRace : TEXT.fullCalendar}
            </button>
            <button
              type="button"
              className="home-command-secondary"
              onPointerEnter={() => preloadRoute('/seasons')}
              onFocus={() => preloadRoute('/seasons')}
              onClick={() => navigate('/seasons')}
            >
              {TEXT.viewFullStandings}
            </button>
          </div>
        </div>

        {focusRace ? (
          <Suspense fallback={<div className="home-prediction-strip is-loading" role="status">正在准备赛事预测…</div>}>
            <RacePredictionSummary
              season={focusRace.season}
              round={focusRace.round}
            />
          </Suspense>
        ) : null}

        <dl className="home-core-facts">
          <div>
            <dt>{TEXT.seasonProgress}</dt>
            <dd>{seasonSummary.completedRounds}/{seasonSummary.totalRounds || '--'}</dd>
            <span>{seasonSummary.remainingRounds} 站未完成</span>
          </div>
          <div style={{ '--fact-accent': driverLeader?.Constructors[0] ? getTeamColor(driverLeader.Constructors[0].constructorId) : undefined } as CSSProperties}>
            <dt>{TEXT.driverLeader}</dt>
            <dd>{driverLeader ? `${driverLeader.Driver.givenName[0]}. ${driverLeader.Driver.familyName}` : '--'}</dd>
            {!driverLeader ? <span>{resources.drivers.loading
                ? TEXT.moduleLoading
                : resources.drivers.error ? TEXT.moduleUnavailable : TEXT.moduleEmpty}</span> : null}
          </div>
          <div style={{ '--fact-accent': constructorLeader ? getTeamColor(constructorLeader.Constructor.constructorId) : undefined } as CSSProperties}>
            <dt>{TEXT.constructorLeader}</dt>
            <dd>{constructorLeader?.Constructor.name || '--'}</dd>
            {!constructorLeader ? <span>{resources.constructors.loading
                ? TEXT.moduleLoading
                : resources.constructors.error ? TEXT.moduleUnavailable : TEXT.moduleEmpty}</span> : null}
          </div>
          <div>
            <dt>{TEXT.latestCompleted}</dt>
            <dd>{formatShortRaceName(seasonSummary.latestCompletedRace)}</dd>
            {seasonSummary.latestCompletedRace ? (
              <button
                type="button"
                onClick={() => navigate(`/races/${seasonSummary.latestCompletedRace?.round}/results?season=${encodeURIComponent(currentSeason)}`)}
              >
                R{seasonSummary.latestCompletedRace.round} · 查看结果
              </button>
            ) : <span>--</span>}
          </div>
        </dl>

        {weekendTimeline.length > 0 ? (
          <div className="home-weekend-schedule" aria-label={TEXT.weekendSchedule}>
            <div className="home-weekend-heading compact-weekend-heading">
              <h2>{TEXT.weekendSchedule}</h2>
              <span>{timeZoneLabel}</span>
            </div>
            <div className="home-weekend-sessions compact-weekend-sessions">
              {weekendTimeline.slice(0, 5).map((session) => (
                <div key={session.key} className={`home-weekend-session compact-weekend-session is-${session.state} ${session.isNext ? 'is-next' : ''}`}>
                  <div className="compact-weekend-session-heading">
                    <strong>{session.label}</strong>
                    {session.state === 'live' || session.state === 'completed' || session.isNext ? (
                      <small>{session.state === 'live' ? TEXT.live : session.state === 'completed' ? '\u5df2\u7ed3\u675f' : '\u4e0b\u4e00\u573a'}</small>
                    ) : null}
                  </div>
                  <div className="compact-weekend-session-start">
                    <span className="compact-weekend-session-date">{formatSessionDateLabel(session.session ?? {})}</span>
                    <time dateTime={session.session?.date && session.session.time ? `${session.session.date}T${session.session.time}` : undefined}>{session.timeLabel}</time>
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : null}
      </section>

      <div className="section-divider" />

      <section className="standings-section home-deferred-section home-deferred-section--large">
        <div className="section-heading-row">
          <h2 className="section-title-f1">
            <span className="section-title-accent section-title-accent-primary" />
            {TEXT.standingsTopThree}
          </h2>
          <button type="button" className="standings-inline-link" onPointerEnter={() => preloadRoute('/seasons')} onFocus={() => preloadRoute('/seasons')} onClick={() => navigate('/seasons')}>
            {TEXT.viewFullStandings}
          </button>
        </div>

        <div className="standings-grid">
          <div className="standings-card-f1 official-standings-card">
            <div className="official-standings-header">
              <span>{TEXT.driverStandings}</span>
              <strong>{TEXT.points}</strong>
            </div>
            <div className="standings-list-f1">
              {resources.drivers.loading && driverStandings.length === 0 ? (
                <div className="standings-module-state">{TEXT.moduleLoading}</div>
              ) : resources.drivers.error && driverStandings.length === 0 ? (
                <div className="standings-module-state is-error">{TEXT.moduleUnavailable}</div>
              ) : driverStandings.length === 0 ? (
                <div className="standings-module-state">{TEXT.moduleEmpty}</div>
              ) : null}
              {driverStandings.slice(0, 3).map((item) => {
                const constructor = item.Constructors[0];
                const teamColor = getTeamColor(constructor?.constructorId || 'unknown');

                return (
                <div
                  key={item.Driver.driverId}
                  className="standings-item-f1 official-standings-row"
                  data-podium-position={item.position}
                  data-championship={item.position === '1' ? driverTitle.state : undefined}
                  style={{ '--row-team-color': teamColor } as CSSProperties}
                >
                  <PodiumMedal position={item.position} />
                  <div className="standings-info-f1">
                    <button
                      type="button"
                      className="standings-link-f1 standings-name-f1 clickable-f1"
                      onPointerEnter={() => preloadRoute(`/drivers/${item.Driver.driverId}`)}
                      onFocus={() => preloadRoute(`/drivers/${item.Driver.driverId}`)}
                      onClick={() => navigate(`/drivers/${item.Driver.driverId}`)}
                    >
                      {item.Driver.givenName} {item.Driver.familyName}
                    </button>
                    <button
                      type="button"
                      className="standings-link-f1 standings-team-f1 clickable-f1"
                      disabled={!constructor}
                      onPointerEnter={() => constructor && preloadRoute(`/constructors/${constructor.constructorId}`)}
                      onFocus={() => constructor && preloadRoute(`/constructors/${constructor.constructorId}`)}
                      onClick={() => constructor && navigate(`/constructors/${constructor.constructorId}`)}
                    >
                      {constructor?.name || '-'}
                    </button>
                    {item.position === '1' ? <ChampionshipBadge status={driverTitle} title={`${currentSeason} 年度车手世界冠军`} /> : <span className="standings-gap-f1">
                      {TEXT.gap}: {formatGap(item.points, driverLeaderPoints)}
                    </span>}
                  </div>
                  <div className="standings-points-f1">
                    {item.points}
                    <span className="points-unit">pts</span>
                  </div>
                </div>
                );
              })}
            </div>
          </div>

          <div className="standings-card-f1 official-standings-card">
            <div className="official-standings-header">
              <span>{TEXT.constructorStandings}</span>
              <strong>{TEXT.points}</strong>
            </div>
            <div className="standings-list-f1">
              {resources.constructors.loading && constructorStandings.length === 0 ? (
                <div className="standings-module-state">{TEXT.moduleLoading}</div>
              ) : resources.constructors.error && constructorStandings.length === 0 ? (
                <div className="standings-module-state is-error">{TEXT.moduleUnavailable}</div>
              ) : constructorStandings.length === 0 ? (
                <div className="standings-module-state">{TEXT.moduleEmpty}</div>
              ) : null}
              {constructorStandings.slice(0, 3).map((item) => {
                const teamColor = getTeamColor(item.Constructor.constructorId);

                return (
                <div
                  key={item.Constructor.constructorId}
                  className="standings-item-f1 official-standings-row"
                  data-podium-position={item.position}
                  data-championship={item.position === '1' ? constructorTitle.state : undefined}
                  style={{ '--row-team-color': teamColor } as CSSProperties}
                >
                  <PodiumMedal position={item.position} />
                  <div className="standings-info-f1">
                    <button
                      type="button"
                      className="standings-link-f1 standings-name-f1 clickable-f1"
                      onPointerEnter={() => preloadRoute(`/constructors/${item.Constructor.constructorId}`)}
                      onFocus={() => preloadRoute(`/constructors/${item.Constructor.constructorId}`)}
                      onClick={() => navigate(`/constructors/${item.Constructor.constructorId}`)}
                    >
                      {item.Constructor.name}
                    </button>
                    <div className="standings-team-f1">
                      {formatNationality(item.Constructor.nationality)}
                    </div>
                    {item.position === '1' ? <ChampionshipBadge status={constructorTitle} title={`${currentSeason} 年度车队世界冠军`} /> : <span className="standings-gap-f1">
                      {TEXT.gap}: {formatGap(item.points, constructorLeaderPoints)}
                    </span>}
                  </div>
                  <div className="standings-points-f1">
                    {item.points}
                    <span className="points-unit">pts</span>
                  </div>
                </div>
                );
              })}
            </div>
          </div>
        </div>
      </section>

    </div>
  );
};

export default Home;
