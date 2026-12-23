import type { SupabaseClient } from '@supabase/supabase-js';
import type { ConstructorSeasonHistoryItem } from '../src/types/index.ts';
import type {
  HistorySummarySourceData,
  SummaryConstructorRow,
  SummaryDriverRow,
  SummaryQualifyingResultRow,
  SummaryRaceResultRow,
  SummaryRaceRow,
} from '../src/utils/historySummaryAggregation.ts';
import { loadF1DbOfficialStandings } from './f1db-official-standings.ts';

const PAGE_SIZE = 1000;

export async function fetchAllRows<T>(params: {
  client: SupabaseClient;
  table: string;
  columns: string;
  orderBy: string;
}): Promise<T[]> {
  const rows: T[] = [];

  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await params.client
      .from(params.table)
      .select(params.columns)
      .order(params.orderBy, { ascending: true })
      .range(from, from + PAGE_SIZE - 1);

    if (error) {
      throw error;
    }

    const page = (data || []) as T[];
    rows.push(...page);

    if (page.length < PAGE_SIZE) {
      return rows;
    }
  }
}

export async function upsertInBatches<T extends object>(
  client: SupabaseClient,
  table: string,
  rows: T[],
  onConflict: string,
): Promise<number> {
  if (rows.length === 0) {
    return 0;
  }

  let processed = 0;
  for (let from = 0; from < rows.length; from += PAGE_SIZE) {
    const batch = rows.slice(from, from + PAGE_SIZE);
    const { error } = await client
      .from(table)
      .upsert(batch, { onConflict });

    if (error) {
      throw error;
    }

    processed += batch.length;
  }

  return processed;
}

export async function loadSummarySourceData(
  client: SupabaseClient,
): Promise<HistorySummarySourceData> {
  const officialStandings = loadF1DbOfficialStandings();
  type Stored = { seasons: ConstructorSeasonHistoryItem[] };
  const [drivers, constructors, races, raceResults, qualifyingResults, driverHistory, constructorHistory] = await Promise.all([
    fetchAllRows<SummaryDriverRow>({
      client,
      table: 'drivers',
      columns: 'driver_id,first_name,last_name,code,permanent_number,date_of_birth,nationality',
      orderBy: 'driver_id',
    }),
    fetchAllRows<SummaryConstructorRow>({
      client,
      table: 'constructors',
      columns: 'constructor_id,name,nationality',
      orderBy: 'constructor_id',
    }),
    fetchAllRows<SummaryRaceRow>({
      client,
      table: 'races',
      columns: 'id,season,round,date,time,circuit_id',
      orderBy: 'id',
    }),
    fetchAllRows<SummaryRaceResultRow>({
      client,
      table: 'race_results',
      columns: 'race_id,driver_id,constructor_id,position,points,status',
      orderBy: 'id',
    }),
    fetchAllRows<SummaryQualifyingResultRow>({
      client,
      table: 'qualifying_results',
      columns: 'race_id,driver_id,constructor_id,position',
      orderBy: 'id',
    }),
    fetchAllRows<Stored & { driver_id: string }>({
      client, table: 'driver_history_summary', columns: 'driver_id,seasons', orderBy: 'driver_id',
    }),
    fetchAllRows<Stored & { constructor_id: string }>({
      client, table: 'constructor_history_summary', columns: 'constructor_id,seasons', orderBy: 'constructor_id',
    }),
  ]);

  // A manual backfill must not replace newer, sprint-inclusive standings with
  // the old bundled F1DB classification or a sum of grand prix points.
  const published = (row: ConstructorSeasonHistoryItem) => Number.isInteger(row.standingsRound)
    && Number(row.standingsRound) > 0 && typeof row.seasonComplete === 'boolean';
  const savedDrivers = driverHistory.flatMap(({ driver_id, seasons }) =>
    seasons.filter(published).map(row => ({ ...row, driver_id })));
  const savedConstructors = constructorHistory.flatMap(({ constructor_id, seasons }) =>
    seasons.filter(published).map(row => ({ ...row, constructor_id })));
  const driverYears = new Set(savedDrivers.map(row => row.season));
  const constructorYears = new Set(savedConstructors.map(row => row.season));
  return {
    drivers,
    constructors,
    races,
    raceResults,
    qualifyingResults,
    officialDriverStandings: [
      ...officialStandings.officialDriverStandings.filter(row => !driverYears.has(String(row.season))),
      ...savedDrivers,
    ],
    officialConstructorStandings: [
      ...officialStandings.officialConstructorStandings.filter(row => !constructorYears.has(String(row.season))),
      ...savedConstructors,
    ],
  };
}
