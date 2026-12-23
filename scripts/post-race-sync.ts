import type { ConstructorStanding, DriverStanding, Race } from '../src/types/index.ts';
import { assertContiguousRounds, assertUniqueValues } from '../src/utils/dataCompleteness.ts';
import { buildHistorySummaryPayloads, type HistorySummarySourceData } from '../src/utils/historySummaryAggregation.ts';
import type { CircuitSearchSource } from '../src/utils/search.ts';
import { mergeSearchSources } from '../src/utils/searchSources.ts';
import { getArchiveConstructorId } from '../src/utils/constructorIds.ts';

export interface SeasonSnapshot {
  season: string;
  schedule: Race[];
  races: Race[];
  qualifying: Race[];
  driverStandings: DriverStanding[];
  constructorStandings: ConstructorStanding[];
  driverRound: number;
  constructorRound: number;
}

function points(value: string) {
  if (!value?.trim() || !Number.isFinite(Number(value))) throw new Error('Invalid championship points');
  return Number(value);
}

function resolveId<T extends { aliases?: string[] }>(rows: T[], upstreamId: string, getId: (row: T) => string) {
  const matches = rows.filter(row => getId(row) === upstreamId || row.aliases?.includes(upstreamId));
  if (!upstreamId || matches.length !== 1) throw new Error('Unresolved or ambiguous identity: ' + upstreamId);
  return getId(matches[0]);
}

export function buildSeasonRefresh(
  snapshot: SeasonSnapshot, source: HistorySummarySourceData, circuits: CircuitSearchSource[],
  updatedAt = new Date().toISOString(),
) {
  const { season, races, schedule, qualifying, driverStandings, constructorStandings } = snapshot;
  const standingsRound = races.length;
  if (!schedule.length || !standingsRound || snapshot.driverRound !== standingsRound
    || snapshot.constructorRound !== standingsRound) throw new Error('Standings and results are not aligned');
  assertContiguousRounds(schedule, row => Number(row.round), 'calendar');
  assertContiguousRounds(races, row => Number(row.round), 'classified rounds');
  assertUniqueValues(qualifying, row => row.round, 'qualifying rounds');
  const calendarByRound = new Map(schedule.map(race => [race.round, race]));
  for (const race of [...schedule, ...races, ...qualifying]) {
    const event = calendarByRound.get(race.round);
    if (race.season !== season || !event || race.date !== event.date || race.Circuit.circuitId !== event.Circuit.circuitId
      || !Number.isFinite(Date.parse(event.date))) throw new Error('Calendar and results do not match');
  }
  for (const table of [driverStandings, constructorStandings] as const) {
    if (table.length < 2 || table[0].position !== '1' || table[1].position !== '2'
      || points(table[0].points) <= 0
      || table.some((row, index) => Number(row.position) !== index + 1 || !/^\d+$/.test(row.wins)
        || (index > 0 && points(row.points) > points(table[index - 1].points)))
      || table.reduce((total, row) => total + Number(row.wins), 0) !== standingsRound) {
      throw new Error('Invalid standings');
    }
  }
  const driverWins = new Map<string, number>();
  const teamWins = new Map<string, number>();
  for (const race of races) {
    const results = race.Results || [];
    const winners = results.filter(row => row.position === '1');
    const event = calendarByRound.get(race.round)!;
    const start = Date.parse(event.date + 'T' + (event.time || '23:59:59Z'));
    if (results.length < 2 || winners.length !== 1 || !(start <= Date.parse(updatedAt))) {
      throw new Error('Race classification not available');
    }
    const driver = winners[0].Driver.driverId;
    const team = winners[0].Constructor.constructorId;
    driverWins.set(driver, (driverWins.get(driver) ?? 0) + 1);
    teamWins.set(team, (teamWins.get(team) ?? 0) + 1);
    assertUniqueValues(results, row => row.Driver.driverId, 'classified drivers');
  }
  if (driverStandings.some(row => Number(row.wins) !== (driverWins.get(row.Driver.driverId) ?? 0))
    || constructorStandings.some(row => Number(row.wins) !== (teamWins.get(row.Constructor.constructorId) ?? 0))) {
    throw new Error('Standings wins differ from race winners');
  }
  const previous = source.races.filter(row => String(row.season) === season);
  const oldIds = new Set(previous.map(row => row.id));
  const oldByRound = new Map(previous.map(row => [Number(row.round), row.id]));
  if (previous.length > schedule.length || [...source.officialDriverStandings || [], ...source.officialConstructorStandings || []]
    .some(row => String(row.season) === season && Number(row.standingsRound) > standingsRound)) {
    throw new Error('Refusing to regress a published snapshot');
  }

  const upstreamDrivers = driverStandings.map(({ Driver }) => ({
    driver_id: Driver.driverId, first_name: Driver.givenName, last_name: Driver.familyName,
    date_of_birth: Driver.dateOfBirth || null, nationality: Driver.nationality || null,
    code: Driver.code || null, permanent_number: Driver.permanentNumber || null,
  }));
  const upstreamTeams = constructorStandings.map(({ Constructor }) => ({
    constructor_id: getArchiveConstructorId(season, Constructor.constructorId),
    name: Constructor.name, nationality: Constructor.nationality || null,
  }));
  const upstreamTracks = schedule.map(({ Circuit }) => ({
    circuit_id: Circuit.circuitId, name: Circuit.circuitName,
    country: Circuit.Location.country || null, locality: Circuit.Location.locality || null,
  }));
  const merged = mergeSearchSources({
    drivers: source.drivers.map(row => ({ ...row, first_name: row.first_name || '', last_name: row.last_name || '' })),
    constructors: source.constructors.map(row => ({ ...row, name: row.name || '' })), circuits, races: [],
  }, { drivers: upstreamDrivers, constructors: upstreamTeams, circuits: upstreamTracks, races: [] });
  const driverId = (id: string) => resolveId(merged.drivers, id, row => row.driver_id);
  const teamId = (id: string) => resolveId(merged.constructors, getArchiveConstructorId(season, id), row => row.constructor_id);
  const trackId = (id: string) => resolveId(merged.circuits, id, row => row.circuit_id);
  const drivers = upstreamDrivers.map(row => {
    const driver_id = driverId(row.driver_id);
    const existing = source.drivers.find(item => item.driver_id === driver_id);
    if (existing?.date_of_birth && row.date_of_birth && existing.date_of_birth !== row.date_of_birth) {
      throw new Error('Conflicting driver identity: ' + driver_id);
    }
    return { ...row, ...existing, driver_id, code: row.code || existing?.code || null,
      permanent_number: row.permanent_number || existing?.permanent_number || null };
  });
  const constructors = upstreamTeams.map(row => {
    const constructor_id = teamId(row.constructor_id);
    const existing = source.constructors.find(item => item.constructor_id === constructor_id);
    return { ...row, ...existing, constructor_id, nationality: existing?.nationality || row.nationality };
  });
  assertUniqueValues(drivers, row => row.driver_id, 'driver identities');
  assertUniqueValues(constructors, row => row.constructor_id, 'constructor identities');
  const newCircuits = [...new Map(upstreamTracks.filter(row => !circuits.some(
    existing => existing.circuit_id === trackId(row.circuit_id))).map(row => [row.circuit_id, row])).values()];
  // F1DB used explicit IDs, so the sequence can lag behind the imported rows.
  // Never repoint a race that already owns results, even after a calendar change.
  const linked = new Set([...source.raceResults, ...source.qualifyingResults].map(row => row.race_id));
  for (const row of previous) {
    const event = calendarByRound.get(String(row.round));
    if (linked.has(row.id) && (!event || (row.circuit_id && row.circuit_id !== trackId(event.Circuit.circuitId))
      || (row.date && row.date !== event.date))) throw new Error('Calendar conflicts with linked race ' + row.id);
  }
  let nextId = source.races.reduce((max, row) => Math.max(max, row.id), 0);
  for (const race of schedule) if (!oldByRound.has(Number(race.round))) oldByRound.set(Number(race.round), ++nextId);
  const raceId = (race: Race) => oldByRound.get(Number(race.round))!;
  const calendar = schedule.map(race => ({
    id: raceId(race), season: Number(season), round: Number(race.round), date: race.date,
    time: race.time?.replace(/Z$/, '') || null, race_name: race.raceName, circuit_id: trackId(race.Circuit.circuitId),
    circuit_name: race.Circuit.circuitName, locality: race.Circuit.Location.locality || null,
    country: race.Circuit.Location.country || null, is_sprint_weekend: Boolean(race.Sprint || race.SprintQualifying),
  }));
  const results = races.flatMap(race => (race.Results || []).map(row => ({
    race_id: raceId(race), driver_id: driverId(row.Driver.driverId), constructor_id: teamId(row.Constructor.constructorId),
    position: Number(row.position), grid_position: Number(row.grid) || 0, points: points(row.points),
    laps: Number(row.laps) || 0, status: row.status || null, time: row.Time?.time || null,
    fastest_lap_rank: Number(row.FastestLap?.rank) || null, fastest_lap_time: row.FastestLap?.Time?.time || null,
  })));
  const qualifyingResults = qualifying.filter(race => Number(race.round) <= standingsRound)
    .flatMap(race => (race.QualifyingResults || []).map(row => ({
      race_id: raceId(race), driver_id: driverId(row.Driver.driverId), constructor_id: teamId(row.Constructor.constructorId),
      position: Number(row.position) || null, q1_time: row.Q1 || null, q2_time: row.Q2 || null, q3_time: row.Q3 || null,
    })));
  const resultKey = (row: { race_id: number; driver_id: string | null }) => row.race_id + ':' + row.driver_id;
  const resultKeys = new Set(results.map(resultKey));
  if (source.raceResults.some(row => oldIds.has(row.race_id) && !resultKeys.has(resultKey(row)))) {
    throw new Error('Published results are missing from the upstream snapshot');
  }
  const qualifyingKeys = new Set(qualifyingResults.map(resultKey));
  const proof = { season, standingsRound, seasonComplete: standingsRound === schedule.length };
  const payloads = buildHistorySummaryPayloads({
    drivers, constructors: [...source.constructors.filter(old => !constructors.some(row => row.constructor_id === old.constructor_id)), ...constructors],
    races: [...source.races.filter(row => String(row.season) !== season), ...calendar],
    raceResults: [...source.raceResults.filter(row => !oldIds.has(row.race_id)), ...results],
    qualifyingResults: [...source.qualifyingResults.filter(row => !qualifyingKeys.has(resultKey(row))), ...qualifyingResults],
    officialDriverStandings: [
      ...(source.officialDriverStandings || []).filter(row => String(row.season) !== season),
      ...driverStandings.map(row => ({ ...proof, driver_id: driverId(row.Driver.driverId), position: row.position, points: points(row.points) })),
    ],
    officialConstructorStandings: [
      ...(source.officialConstructorStandings || []).filter(row => String(row.season) !== season),
      ...constructorStandings.map(row => ({ ...proof, constructor_id: teamId(row.Constructor.constructorId), position: row.position, points: points(row.points) })),
    ],
  }, updatedAt);
  const constructorSummaries = payloads.constructorSummaries.filter(item =>
    constructors.some(row => row.constructor_id === item.constructor_id));
  const verifiedLeader = (row: { seasons: unknown }) => Array.isArray(row.seasons)
    && row.seasons.some(item => item.season === season && item.seasonComplete === true && item.position === '1');
  const seasonRecord = {
    year: Number(season), total_races: schedule.length,
    champion_driver_id: payloads.driverSummaries.find(verifiedLeader)?.driver_id ?? null,
    champion_constructor_id: constructorSummaries.find(verifiedLeader)?.constructor_id ?? null,
  };
  return { seasonRecord, calendar, newCircuits, drivers, constructors, results, qualifyingResults,
    driverSummaries: payloads.driverSummaries, constructorSummaries };
}
