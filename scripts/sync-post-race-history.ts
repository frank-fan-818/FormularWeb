import 'dotenv/config';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';
import type { ErgastResponse, HistoryCareerSummary, Race } from '../src/types/index.ts';
import { fetchPaginatedRaceTable } from '../src/api/jolpicaRacePagination.ts';
import type { CircuitSearchSource } from '../src/utils/search.ts';
import { logger } from '../src/utils/logger.ts';
import { fetchPredictionJolpica, jolpicaRetryAfterMs } from './prediction-jolpica.ts';
import { fetchAllRows, loadSummarySourceData, upsertInBatches } from './history-source.ts';
import { buildSeasonRefresh } from './post-race-sync.ts';

const season = process.env.REQUESTED_SEASON || String(new Date().getUTCFullYear());
const context = { module: 'post-race-history', function: 'sync', season };
const apply = process.argv.includes('--apply');
const savePlan = process.argv.includes('--save-plan');

async function requestPage(path: string): Promise<ErgastResponse<never>> {
  const url = 'https://api.jolpi.ca/ergast/f1' + path;
  for (let attempt = 1; ; attempt++) {
    let delay = attempt * 2000;
    try {
      const response = await fetchPredictionJolpica(url, { signal: AbortSignal.timeout(30_000) });
      if (response.ok) return await response.json();
      delay = Math.max(delay, jolpicaRetryAfterMs(response));
      await response.body?.cancel();
      throw new Error('Jolpica HTTP ' + response.status);
    } catch (error) {
      if (attempt === 3) throw error;
      await new Promise(resolve => setTimeout(resolve, delay));
    }
  }
}

async function classified(field: 'Results' | 'QualifyingResults'): Promise<Race[]> {
  let total = 0;
  const path = field === 'Results' ? '/results.json' : '/qualifying.json';
  const rows = await fetchPaginatedRaceTable('/' + season + path + '?limit=100', async endpoint => {
    const { MRData } = await requestPage(endpoint);
    if (total && total !== Number(MRData.total)) throw new Error('Classification changed during pagination');
    total = Number(MRData.total);
    return { MRData: { ...MRData, RaceTable: { Races: MRData.RaceTable?.Races.map(row => ({ ...row })) } } };
  });
  const races = rows as unknown as Race[];
  if (races.reduce((sum, row) => sum + (row[field]?.length || 0), 0) !== total) {
    throw new Error('Incomplete ' + field);
  }
  return races;
}

async function main() {
  if (!/^20\d{2}$/.test(season) || Number(season) > new Date().getUTCFullYear()
    || (savePlan && apply) || process.argv.slice(2).some(arg => !['--apply', '--save-plan'].includes(arg))) {
    throw new Error('Invalid season or command arguments');
  }
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const key = apply ? process.env.SUPABASE_SERVICE_ROLE_KEY : process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('Missing Supabase configuration');
  if (apply && process.env.VITE_SUPABASE_URL && process.env.VITE_SUPABASE_URL !== url) {
    throw new Error('Conflicting Supabase projects');
  }
  const client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const calendar = await requestPage('/' + season + '.json?limit=100');
  const schedule = calendar.MRData.RaceTable?.Races || [];
  if (schedule.length !== Number(calendar.MRData.total)) throw new Error('Incomplete calendar');
  const races = await classified('Results');
  if (!races.length) {
    logger.info({ ...context, event: 'exit', step: 'No classified races yet' });
    return;
  }
  const [driverData, constructorData, qualifying] = await Promise.all([
    requestPage('/' + season + '/driverStandings.json?limit=100'),
    requestPage('/' + season + '/constructorStandings.json?limit=100'),
    classified('QualifyingResults'),
  ]);
  const drivers = driverData.MRData.StandingsTable?.StandingsLists[0];
  const constructors = constructorData.MRData.StandingsTable?.StandingsLists[0];
  if (drivers?.season !== season || constructors?.season !== season
    || drivers.DriverStandings.length !== Number(driverData.MRData.total)
    || constructors.ConstructorStandings.length !== Number(constructorData.MRData.total)) {
    throw new Error('Standings missing or incomplete');
  }
  const [source, circuits] = await Promise.all([
    loadSummarySourceData(client),
    fetchAllRows<CircuitSearchSource>({ client, table: 'circuits', columns: 'circuit_id,name,country,locality', orderBy: 'circuit_id' }),
  ]);
  const plan = buildSeasonRefresh({ season, schedule, races, qualifying,
    driverRound: Number(drivers.round), constructorRound: Number(constructors.round),
    driverStandings: drivers.DriverStandings, constructorStandings: constructors.ConstructorStandings,
  }, source, circuits);
  const newDriverIds = plan.drivers.filter(row => !source.drivers.some(old => old.driver_id === row.driver_id));
  const newTeamIds = plan.constructors.filter(row => !source.constructors.some(old => old.constructor_id === row.constructor_id));
  logger.info({ ...context, event: 'step', round: String(races.length), step: JSON.stringify({
    apply, races: plan.calendar.length, results: plan.results.length, qualifying: plan.qualifyingResults.length,
    drivers: plan.drivers.length, constructors: plan.constructors.length, newCircuits: plan.newCircuits.map(row => row.circuit_id),
    newDrivers: newDriverIds.map(row => row.driver_id), newTeams: newTeamIds.map(row => row.constructor_id),
  }) });
  if (!apply && !savePlan) return;

  const totals = (row: { career_summary: unknown; best_race_finish: unknown }) => {
    const summary = row.career_summary as HistoryCareerSummary;
    return { total_points: summary.totalPoints, total_wins: summary.winCount, total_championships: summary.championshipCount,
      total_race_entries: summary.raceCount, total_podiums: summary.podiumCount, total_pole_positions: summary.poleCount,
      best_race_finish_position: Number((row.best_race_finish as { position?: string } | null)?.position) || null };
  };
  const batches: [string, object[], string][] = [
    ['circuits', plan.newCircuits, 'circuit_id'],
    ['drivers', plan.drivers.map(row => ({ ...row,
      ...totals(plan.driverSummaries.find(summary => summary.driver_id === row.driver_id)!),
    })), 'driver_id'],
    ['constructors', plan.constructors.map(row => ({ ...row,
      ...totals(plan.constructorSummaries.find(summary => summary.constructor_id === row.constructor_id)!),
    })), 'constructor_id'],
    ['races', plan.calendar, 'season,round'],
    ['race_results', plan.results, 'race_id,driver_id'],
    ['qualifying_results', plan.qualifyingResults, 'race_id,driver_id'],
    ['driver_history_summary', plan.driverSummaries, 'driver_id'],
    ['constructor_history_summary', plan.constructorSummaries, 'constructor_id'],
    ['seasons', [plan.seasonRecord], 'year'],
  ];
  if (savePlan) {
    mkdirSync('artifacts/post-race', { recursive: true });
    writeFileSync(`artifacts/post-race/${season}-plan.json`, JSON.stringify(batches));
    return;
  }
  // Create the parent before its first race. Publish the title fields last.
  await upsertInBatches(client, 'seasons', [{ year: Number(season) }], 'year');
  for (const [table, rows, key] of batches) await upsertInBatches(client, table, rows, key);
  logger.info({ ...context, event: 'exit', status: 'success', round: String(races.length) });
}

main().catch(error => {
  logger.error({ ...context, event: 'exit', status: 'failed', error: error instanceof Error ? error.message : 'Supabase ' + error?.code });
  process.exitCode = 1;
});
