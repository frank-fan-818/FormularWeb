import { Link, useSearchParams } from 'react-router-dom';
import DocumentHead from '@/components/DocumentHead';
import { PitDataState } from '@/components/pitStops/PitDataState';
import { PitRankings, type PitView } from '@/components/pitStops/PitRankings';
import ProductMasthead from '@/components/product/ProductMasthead';
import { usePitAward } from '@/hooks/usePitStops';
import { usePitTranslation } from '@/hooks/usePitTranslation';
import { useSeasonRacesCached } from '@/hooks/useSeasonDataCached';
import { useAppStore } from '@/store';
import '@/components/pitStops/pitStops.css';
import '@/styles/standings.css';
import './PitStops.css';

const VIEW_LABELS: Record<PitView, string> = {
  points: 'pitSeasonStandings',
  event: 'pitEventStandings',
  fastest: 'pitSeasonFastest',
};

export default function PitStops() {
  const { t } = usePitTranslation();
  const currentSeason = useAppStore(state => state.currentSeason);
  const [params, setParams] = useSearchParams();
  const seasonParam = params.get('season');
  const season = seasonParam && /^20\d{2}$/.test(seasonParam) ? seasonParam : currentSeason;
  const viewParam = params.get('view');
  const view: PitView = viewParam === 'event' || viewParam === 'fastest' ? viewParam : 'points';
  const eventView = view === 'event';

  const { races, loading: racesLoading, error: racesError, refetch } = useSeasonRacesCached(season, eventView);
  const roundParam = params.get('round');
  const explicitRound = roundParam && /^[1-9]\d?$/.test(roundParam) ? roundParam : '';
  const completed = eventView && !explicitRound
    ? races.filter(race => Date.parse(`${race.date}T${race.time || '00:00:00Z'}`) < Date.now())
    : [];
  const round = eventView ? explicitRound || completed[completed.length - 1]?.round || races[0]?.round || '' : '';
  const { data, loading, error, retry } = usePitAward(season, round, !eventView || !!round);
  const seasons = [...new Set([Number(season), ...(data?.seasons || [])])].sort((a, b) => b - a);
  const rows = view === 'event' ? data?.stops : view === 'fastest' ? data?.seasonFastest : data?.standings;
  const hasRows = Boolean(rows?.length);
  const calendarFailed = eventView && Boolean(racesError) && !races.length;

  const update = (changes: Record<string, string>) => {
    const next = new URLSearchParams(params);
    Object.entries(changes).forEach(([key, value]) => value ? next.set(key, value) : next.delete(key));
    setParams(next);
  };

  const activePanel = (
    <>
      {eventView && (
        <div className="pit-toolbar pit-event-toolbar">
          <select aria-label={t('races')} value={round} onChange={e => update({ round: e.target.value })} disabled={!races.length}>
            {!round && <option value="">{t(racesLoading ? 'pitLoading' : 'pitEmpty')}</option>}
            {round && !races.some(race => race.round === round) && <option value={round}>{round}</option>}
            {races.map(race => <option key={race.round} value={race.round}>{race.round} · {race.raceName}</option>)}
          </select>
          {round && <Link className="pit-link" to={`/races/${round}/results?season=${season}#race-pit-title`}>{t('pitDetails')} →</Link>}
        </div>
      )}
      {calendarFailed && (
        <div className="pit-state" role="status">
          {t('pitCalendarFailed')}
          <button type="button" onClick={refetch} disabled={racesLoading}>{t('pitRetry')}</button>
        </div>
      )}
      {(!calendarFailed || round) && (
        <PitDataState loading={loading || (eventView && racesLoading && !round)} error={error} stale={data?.stale} empty={!hasRows} onRetry={retry} />
      )}
      {data && hasRows && <PitRankings view={view} data={data} title={t(VIEW_LABELS[view])} />}
    </>
  );

  return (
    <div className="pit-page">
      <DocumentHead title="DHL Pit Stop Award — F1 Dashboard" />
      <ProductMasthead
        title="DHL Pit Stop Award"
        aside={(
          <select aria-label={t('season')} value={season} onChange={e => update({ season: e.target.value, round: '' })}>
            {seasons.map(year => <option key={year} value={year}>{year}</option>)}
          </select>
        )}
      />
      <div className="standings-tab-list pit-view-tabs" role="group" aria-label={t('pitTitle')}>
        {(Object.keys(VIEW_LABELS) as PitView[]).map(key => (
          <button
            className="standings-tab"
            type="button"
            aria-pressed={key === view}
            key={key}
            onClick={() => update({ view: key === 'points' ? '' : key, round: key === 'event' ? explicitRound : '' })}
          >
            {t(VIEW_LABELS[key])}
          </button>
        ))}
      </div>
      {activePanel}
      <a className="pit-source-link" href="https://inmotion.dhl/en/formula-1/fastest-pit-stop-award" target="_blank" rel="noreferrer">DHL ↗</a>
    </div>
  );
}
