import { supabase } from '@/utils/supabase';
import type { SearchSources } from '@/utils/search';
import type { ErgastResponse } from '@/types';
import { mergeSearchSources } from '@/utils/searchSources';
export { mergeSearchSources } from '@/utils/searchSources';

const SEARCH_SOURCE_TIMEOUT_MS = 3_000;
const JOLPICA_SEARCH_TIMEOUT_MS = 15_000;
const COMPLETE_CATALOG_THRESHOLDS = {
  drivers: 200,
  constructors: 50,
  circuits: 40,
  races: 200,
};

function hasCompleteCatalog(sources: SearchSources): boolean {
  return (
    sources.drivers.length >= COMPLETE_CATALOG_THRESHOLDS.drivers
    && sources.constructors.length >= COMPLETE_CATALOG_THRESHOLDS.constructors
    && sources.circuits.length >= COMPLETE_CATALOG_THRESHOLDS.circuits
    && sources.races.length >= COMPLETE_CATALOG_THRESHOLDS.races
  );
}

async function listSearchRows<T>(params: {
  table: string;
  columns: string;
  orderBy: string;
  ascending?: boolean;
  pageSize?: number;
  signal?: AbortSignal;
}): Promise<T[]> {
  const pageSize = params.pageSize ?? 500;
  const rows: T[] = [];

  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await supabase
      .from(params.table)
      .select(params.columns)
      .order(params.orderBy, { ascending: params.ascending ?? true })
      .abortSignal(params.signal ?? new AbortController().signal)
      .range(offset, offset + pageSize - 1);

    if (error) {
      throw error;
    }

    const page = (data || []) as T[];
    rows.push(...page);
    if (page.length < pageSize) return rows;
  }
}

async function getSupabaseSearchSources(signal: AbortSignal): Promise<SearchSources> {
  const [drivers, constructors, circuits, races] = await Promise.all([
    listSearchRows<SearchSources['drivers'][number]>({
      table: 'drivers', columns: 'driver_id, first_name, last_name, code, permanent_number, nationality, date_of_birth',
      orderBy: 'driver_id', signal,
    }),
    listSearchRows<SearchSources['constructors'][number]>({
      table: 'constructors', columns: 'constructor_id, name, nationality', orderBy: 'constructor_id', signal,
    }),
    listSearchRows<SearchSources['circuits'][number]>({
      table: 'circuits', columns: 'circuit_id, name, locality, country', orderBy: 'circuit_id', signal,
    }),
    listSearchRows<SearchSources['races'][number]>({
      table: 'races', columns: 'season, round, race_name, circuit_id',
      orderBy: 'date', ascending: false, signal,
    }),
  ]);
  if (drivers.length + constructors.length + circuits.length + races.length === 0) {
    throw new Error('Supabase returned an empty search index');
  }
  return { drivers, constructors, circuits, races };
}

async function getJolpicaSearchSources(): Promise<SearchSources> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), JOLPICA_SEARCH_TIMEOUT_MS);
  const get = async (path: string) => {
    let lastError: unknown;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const response = await fetch(`/f1-api/${path}`, { signal: controller.signal });
        if (!response.ok) throw new Error(`Jolpica search fallback failed with ${response.status}`);
        return await response.json() as ErgastResponse<never>;
      } catch (error) {
        lastError = error;
        if (controller.signal.aborted) throw error;
      }
    }
    throw lastError;
  };
  const getComplete = async <T>(
    path: string,
    readRows: (response: ErgastResponse<never>) => T[],
  ): Promise<T[]> => {
    const first = await get(`${path}?limit=100&offset=0`);
    const firstRows = readRows(first);
    const total = Number(first.MRData.total);
    if (!Number.isFinite(total) || firstRows.length >= total || firstRows.length === 0) return firstRows;

    const pageSize = firstRows.length;
    const offsets = Array.from(
      { length: Math.ceil((total - pageSize) / pageSize) },
      (_, index) => pageSize * (index + 1),
    );
    const remaining = await Promise.allSettled(
      offsets.map((offset) => get(`${path}?limit=${pageSize}&offset=${offset}`).then(readRows)),
    );
    return [
      ...firstRows,
      ...remaining.flatMap((result) => result.status === 'fulfilled' ? result.value : []),
    ];
  };
  const [driverResult, constructorResult, circuitResult, raceResult] = await Promise.allSettled([
    getComplete('drivers.json', (response) => response.MRData.DriverTable?.Drivers || []),
    getComplete('constructors.json', (response) => response.MRData.ConstructorTable?.Constructors || []),
    getComplete('circuits.json', (response) => response.MRData.CircuitTable?.Circuits || []),
    getComplete('races.json', (response) => response.MRData.RaceTable?.Races || []),
  ]).finally(() => clearTimeout(timeoutId));
  if ([driverResult, constructorResult, circuitResult, raceResult].every((result) => result.status === 'rejected')) {
    throw driverResult.status === 'rejected' ? driverResult.reason : new Error('Jolpica search unavailable');
  }
  const drivers = driverResult.status === 'fulfilled' ? driverResult.value : [];
  const constructors = constructorResult.status === 'fulfilled' ? constructorResult.value : [];
  const circuits = circuitResult.status === 'fulfilled' ? circuitResult.value : [];
  const races = raceResult.status === 'fulfilled' ? raceResult.value : [];

  return {
    drivers: drivers.map((driver) => ({
      driver_id: driver.driverId,
      first_name: driver.givenName,
      last_name: driver.familyName,
      code: driver.code,
      permanent_number: driver.permanentNumber,
      nationality: driver.nationality,
      date_of_birth: driver.dateOfBirth,
    })),
    constructors: constructors.map((constructor) => ({
      constructor_id: constructor.constructorId,
      name: constructor.name,
      nationality: constructor.nationality,
    })),
    circuits: circuits.map((circuit) => ({
      circuit_id: circuit.circuitId,
      name: circuit.circuitName,
      locality: circuit.Location.locality,
      country: circuit.Location.country,
    })),
    races: races.map((race) => ({
      season: race.season,
      round: race.round,
      race_name: race.raceName,
      circuit_id: race.Circuit.circuitId,
    })),
    cacheable: [driverResult, constructorResult, circuitResult, raceResult]
      .every((result) => result.status === 'fulfilled'),
  };
}

export const searchApi = {
  async getSearchSources(): Promise<SearchSources> {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), SEARCH_SOURCE_TIMEOUT_MS);

    let supabaseSources: SearchSources | null = null;
    let supabaseError: unknown = null;
    try {
      supabaseSources = await getSupabaseSearchSources(controller.signal);
    } catch (error) {
      supabaseError = error;
    } finally {
      clearTimeout(timeoutId);
    }

    // When Supabase already returns a complete historical catalog, skip the
    // multi-page Jolpica fan-out (~25+ requests) to keep search instant.
    if (supabaseSources && hasCompleteCatalog(supabaseSources)) {
      return { ...supabaseSources, cacheable: true };
    }

    let jolpicaSources: SearchSources | null = null;
    try {
      jolpicaSources = await getJolpicaSearchSources();
    } catch {
      // Fall back to Supabase-only sources or rethrow supabaseError below.
    }

    if (!supabaseSources && !jolpicaSources) {
      throw supabaseError ?? new Error('All search sources are unavailable');
    }

    return mergeSearchSources(supabaseSources, jolpicaSources);
  },
};
