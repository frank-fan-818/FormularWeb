import { beforeEach, describe, expect, it, vi } from 'vitest';

const supabaseMock = vi.hoisted(() => {
  const rowsByTable = new Map<string, unknown[]>();
  const failedTables = new Set<string>();
  const ranges: Array<{ table: string; from: number; to: number }> = [];

  return {
    rowsByTable,
    failedTables,
    ranges,
    client: {
      from(table: string) {
        const query = {
          select: () => query,
          order: () => query,
          abortSignal: () => query,
          range: async (from: number, to: number) => {
            ranges.push({ table, from, to });
            if (failedTables.has(table)) {
              return { data: null, error: new Error(`${table} unavailable`) };
            }
            return {
              data: (rowsByTable.get(table) || []).slice(from, to + 1),
              error: null,
            };
          },
        };
        return query;
      },
    },
  };
});

vi.mock('@/utils/supabase', () => ({
  supabase: supabaseMock.client,
}));

vi.mock('@/utils/logger', () => ({
  getErrorMessage: (error: unknown) => error instanceof Error ? error.message : String(error),
  logger: { warn: vi.fn() },
}));

import { mergeSearchSources, searchApi } from './search';

describe('searchApi', () => {
  beforeEach(() => {
    supabaseMock.rowsByTable.clear();
    supabaseMock.failedTables.clear();
    supabaseMock.ranges.length = 0;
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('fallback unavailable')));
  });

  it('paginates through the complete historical race index', async () => {
    const races = Array.from({ length: 1171 }, (_, index) => ({
      season: String(1950 + Math.floor(index / 24)),
      round: String((index % 24) + 1),
      race_name: `Race ${index + 1}`,
      circuit_id: `circuit-${index + 1}`,
    }));
    supabaseMock.rowsByTable.set('races', races);

    const sources = await searchApi.getSearchSources();

    expect(sources.races).toHaveLength(1171);
    expect(supabaseMock.ranges.filter(({ table }) => table === 'races')).toEqual([
      { table: 'races', from: 0, to: 499 },
      { table: 'races', from: 500, to: 999 },
      { table: 'races', from: 1000, to: 1499 },
    ]);
  });

  it('rejects an incomplete index instead of caching false negative results', async () => {
    supabaseMock.rowsByTable.set('drivers', [{
      driver_id: 'leclerc',
      first_name: 'Charles',
      last_name: 'Leclerc',
      code: 'LEC',
      nationality: 'Monegasque',
    }]);
    supabaseMock.failedTables.add('races');

    await expect(searchApi.getSearchSources()).rejects.toThrow('races unavailable');
  });

  it('rejects when every search source is unavailable', async () => {
    ['drivers', 'constructors', 'circuits', 'races'].forEach((table) => {
      supabaseMock.failedTables.add(table);
    });

    await expect(searchApi.getSearchSources()).rejects.toThrow('drivers unavailable');
  });

  it('does not accept an empty Supabase index as a successful search source', async () => {
    await expect(searchApi.getSearchSources()).rejects.toThrow('Supabase returned an empty search index');
  });

  it('falls back to Jolpica when Supabase search is unavailable', async () => {
    supabaseMock.failedTables.add('drivers');
    vi.mocked(fetch).mockImplementation(async (input) => {
      const url = String(input);
      const MRData = url.includes('drivers.json')
        ? { DriverTable: { Drivers: [{ driverId: 'max_verstappen', givenName: 'Max', familyName: 'Verstappen', code: 'VER', nationality: 'Dutch' }] } }
        : url.includes('constructors.json')
          ? { ConstructorTable: { Constructors: [{ constructorId: 'red_bull', name: 'Red Bull', nationality: 'Austrian' }] } }
          : url.includes('circuits.json')
            ? { CircuitTable: { Circuits: [{ circuitId: 'monaco', circuitName: 'Monaco', Location: { locality: 'Monte-Carlo', country: 'Monaco' } }] } }
            : { RaceTable: { Races: [{ season: '2025', round: '1', raceName: 'Australian Grand Prix', Circuit: { circuitId: 'albert_park' } }] } };
      return new Response(JSON.stringify({ MRData }), { status: 200 });
    });

    const sources = await searchApi.getSearchSources();

    expect(sources.drivers[0]?.driver_id).toBe('max_verstappen');
    expect(sources.constructors[0]?.constructor_id).toBe('red_bull');
    expect(sources.circuits[0]?.circuit_id).toBe('monaco');
    expect(sources.races[0]?.race_name).toBe('Australian Grand Prix');
  });

  it('merges historical Jolpica drivers into a non-empty Supabase index', () => {
    const merged = mergeSearchSources(
      {
        drivers: [{ driver_id: 'max_verstappen', first_name: 'Max', last_name: 'Verstappen' }],
        constructors: [], circuits: [], races: [],
      },
      {
        drivers: [
          { driver_id: 'max_verstappen', first_name: 'Max', last_name: 'Verstappen' },
          { driver_id: 'senna', first_name: 'Ayrton', last_name: 'Senna' },
          { driver_id: 'michael_schumacher', first_name: 'Michael', last_name: 'Schumacher' },
        ],
        constructors: [], circuits: [], races: [], cacheable: true,
      },
    );

    expect(merged.drivers.map((driver) => driver.driver_id)).toEqual([
      'max_verstappen', 'senna', 'michael_schumacher',
    ]);
    expect(merged.cacheable).toBe(true);
  });

  it('skips Jolpica fan-out when Supabase already provides a complete catalog', async () => {
    supabaseMock.rowsByTable.set('drivers', Array.from({ length: 210 }, (_, i) => ({
      driver_id: `driver_${i}`, first_name: 'Driver', last_name: `${i}`, code: null, permanent_number: String(i),
    })));
    supabaseMock.rowsByTable.set('constructors', Array.from({ length: 55 }, (_, i) => ({
      constructor_id: `team_${i}`, name: `Team ${i}`, nationality: 'British',
    })));
    supabaseMock.rowsByTable.set('circuits', Array.from({ length: 45 }, (_, i) => ({
      circuit_id: `circuit_${i}`, name: `Circuit ${i}`, locality: 'City', country: 'Country',
    })));
    supabaseMock.rowsByTable.set('races', Array.from({ length: 220 }, (_, i) => ({
      season: 2000 + Math.floor(i / 20), round: (i % 20) + 1, race_name: `GP ${i}`, circuit_id: 'circuit_0',
    })));

    const fetchMock = vi.mocked(fetch);
    const sources = await searchApi.getSearchSources();

    expect(sources.drivers).toHaveLength(210);
    expect(sources.cacheable).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
