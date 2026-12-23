import { describe, expect, it } from 'vitest';
import { buildSearchIndex, searchIndex, type SearchSources } from '@/utils/search';
import { splitHighlightSegments } from '@/utils/searchHistory';
import { formatDriverSearchSubtitle, formatNationality } from '@/utils/formatNationality';

const searchSources: SearchSources = {
  drivers: [
    {
      driver_id: 'max_verstappen',
      first_name: 'Max',
      last_name: 'Verstappen',
      code: 'VER',
      nationality: 'Dutch',
    },
  ],
  constructors: [
    {
      constructor_id: 'mercedes',
      name: 'Mercedes',
      nationality: 'German',
    },
  ],
  circuits: [
    {
      circuit_id: 'americas',
      name: 'Circuit of the Americas',
      locality: 'Austin',
      location: null,
      country: 'USA',
    },
  ],
  races: [
    {
      season: 2024,
      round: 6,
      race_name: 'Miami Grand Prix',
      circuit_id: 'miami',
    },
  ],
};

describe('global search index', () => {
  it('formats nationality words with initial capitals and preserves punctuation', () => {
    expect(formatNationality('  SOUTH AFRICAN  ')).toBe('South African');
    expect(formatNationality('franco-canadian')).toBe('Franco-Canadian');
  });

  it('preserves timing codes in cached driver search subtitles', () => {
    expect(formatDriverSearchSubtitle('DUTCH | VER')).toBe('Dutch | VER');
    expect(formatDriverSearchSubtitle('VER')).toBe('VER');
  });

  it('matches constructor and circuit aliases', () => {
    const index = buildSearchIndex(searchSources);

    const constructorGroup = searchIndex(index, 'silver arrows').find((group) => group.type === 'constructor');
    const circuitGroup = searchIndex(index, 'cota').find((group) => group.type === 'circuit');

    expect(constructorGroup?.items[0].title).toBe('Mercedes');
    expect(circuitGroup?.items[0].title).toBe('Circuit of the Americas');
  });

  it('keeps search result routes stable', () => {
    const groups = searchIndex(buildSearchIndex(searchSources), 'ver');

    expect(groups.find((group) => group.type === 'driver')?.items[0].route).toBe('/history/drivers/max_verstappen');
    expect(searchIndex(buildSearchIndex(searchSources), 'mercedes')[0].items[0].route).toBe('/history/constructors/mercedes');
    expect(searchIndex(buildSearchIndex(searchSources), 'austin')[0].items[0].route).toBe('/circuits/americas');
    expect(searchIndex(buildSearchIndex(searchSources), 'miami grand prix')[0].items[0].route)
      .toBe('/races/6/info?season=2024');
  });

  it('limits each result group to five entries', () => {
    const manyDrivers: SearchSources = {
      drivers: Array.from({ length: 8 }, (_, index) => ({
        driver_id: `test_driver_${index}`,
        first_name: 'Test',
        last_name: `Driver ${index}`,
        code: `T${index}`,
        nationality: 'Testland',
      })),
      constructors: [],
      circuits: [],
      races: [],
    };

    const driverGroup = searchIndex(buildSearchIndex(manyDrivers), 'test').find((group) => group.type === 'driver');

    expect(driverGroup?.items).toHaveLength(5);
  });

  it('keeps presentation-neutral group identities for localization', () => {
    const groups = searchIndex(buildSearchIndex(searchSources), 'max');

    expect(groups[0].type).toBe('driver');
    expect(groups[0]).not.toHaveProperty('label');
  });

  it('orders matching races by most recent season and round first', () => {
    const sources: SearchSources = {
      drivers: [],
      constructors: [],
      circuits: [],
      races: [
        { season: 1950, round: 2, race_name: 'Monaco Grand Prix', circuit_id: 'monaco' },
        { season: 1955, round: 2, race_name: 'Monaco Grand Prix', circuit_id: 'monaco' },
        { season: 2023, round: 6, race_name: 'Monaco Grand Prix', circuit_id: 'monaco' },
        { season: 2025, round: 8, race_name: 'Monaco Grand Prix', circuit_id: 'monaco' },
        { season: 2024, round: 8, race_name: 'Monaco Grand Prix', circuit_id: 'monaco' },
        { season: 1960, round: 2, race_name: 'Monaco Grand Prix', circuit_id: 'monaco' },
      ],
    };

    const raceGroup = searchIndex(buildSearchIndex(sources), 'Monaco Grand Prix').find((g) => g.type === 'race');
    expect(raceGroup?.items.map((item) => item.id)).toEqual([
      '2025-8', '2024-8', '2023-6', '1960-2', '1955-2',
    ]);
    expect(raceGroup?.totalCount).toBe(6);
  });

  it('ranks modern priority drivers ahead of historical namesakes', () => {
    const sources: SearchSources = {
      drivers: [
        { driver_id: 'verstappen', first_name: 'Jos', last_name: 'Verstappen', nationality: 'Dutch', date_of_birth: '1972-03-04' },
        { driver_id: 'max_verstappen', first_name: 'Max', last_name: 'Verstappen', code: 'VER', permanent_number: '1', nationality: 'Dutch', date_of_birth: '1997-09-30' },
      ],
      constructors: [],
      circuits: [],
      races: [],
    };

    const driverGroup = searchIndex(buildSearchIndex(sources), 'Verstappen').find((g) => g.type === 'driver');
    expect(driverGroup?.items[0].id).toBe('max_verstappen');
    expect(driverGroup?.items[0].badge).toBe('#1 VER');
  });

  it('supports Chinese aliases, multi-token queries, car numbers, and typo tolerance', () => {
    const sources: SearchSources = {
      drivers: [
        { driver_id: 'max_verstappen', first_name: 'Max', last_name: 'Verstappen', code: 'VER', permanent_number: '33', nationality: 'Dutch' },
        { driver_id: 'hamilton', first_name: 'Lewis', last_name: 'Hamilton', code: 'HAM', permanent_number: '44', nationality: 'British' },
      ],
      constructors: [
        { constructor_id: 'ferrari', name: 'Ferrari', nationality: 'Italian' },
      ],
      circuits: [
        { circuit_id: 'silverstone', name: 'Silverstone Circuit', locality: 'Silverstone', country: 'UK' },
      ],
      races: [
        { season: 2024, round: 5, race_name: 'Chinese Grand Prix', circuit_id: 'shanghai' },
        { season: 2025, round: 8, race_name: 'Monaco Grand Prix', circuit_id: 'monaco' },
      ],
    };

    const index = buildSearchIndex(sources);

    expect(searchIndex(index, '维斯塔潘')[0]?.items[0].id).toBe('max_verstappen');
    expect(searchIndex(index, '法拉利')[0]?.items[0].id).toBe('ferrari');
    expect(searchIndex(index, '银石')[0]?.items[0].id).toBe('silverstone');
    expect(searchIndex(index, '2024 中国大奖赛')[0]?.items[0].id).toBe('2024-5');
    expect(searchIndex(index, 'monaco 2025')[0]?.items[0].id).toBe('2025-8');
    expect(searchIndex(index, 'verstappen max')[0]?.items[0].id).toBe('max_verstappen');
    expect(searchIndex(index, '#44')[0]?.items[0].id).toBe('hamilton');
    expect(searchIndex(index, 'verstapen')[0]?.items[0].id).toBe('max_verstappen');
    expect(searchIndex(index, 'ferari')[0]?.items[0].id).toBe('ferrari');
  });

  it('supports filtering by category with custom result limits', () => {
    const sources: SearchSources = {
      drivers: Array.from({ length: 8 }, (_, index) => ({
        driver_id: `monaco_driver_${index}`,
        first_name: 'Monaco',
        last_name: `Driver ${index}`,
      })),
      constructors: [],
      circuits: [],
      races: Array.from({ length: 8 }, (_, index) => ({
        season: 2018 + index,
        round: 6,
        race_name: 'Monaco Grand Prix',
        circuit_id: 'monaco',
      })),
    };

    const raceOnly = searchIndex(buildSearchIndex(sources), 'Monaco', {
      filterType: 'race',
      limitPerGroup: 10,
    });

    expect(raceOnly).toHaveLength(1);
    expect(raceOnly[0].type).toBe('race');
    expect(raceOnly[0].items).toHaveLength(8);
    expect(raceOnly[0].items[0].id).toBe('2025-6');
  });

  it('splits title highlight segments cleanly for single and multi-token queries', () => {
    expect(splitHighlightSegments('Max Verstappen', 'ver')).toEqual([
      { text: 'Max ', matched: false },
      { text: 'Ver', matched: true },
      { text: 'stappen', matched: false },
    ]);
    expect(splitHighlightSegments('Monaco Grand Prix', 'prix monaco')).toEqual([
      { text: 'Monaco', matched: true },
      { text: ' Grand ', matched: false },
      { text: 'Prix', matched: true },
    ]);
  });
});
