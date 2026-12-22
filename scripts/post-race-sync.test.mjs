import assert from 'node:assert/strict';
import test from 'node:test';
import { buildSeasonRefresh } from './post-race-sync.ts';
import { loadSummarySourceData } from './history-source.ts';

const driver = { driverId: 'antonelli', givenName: 'Andrea Kimi', familyName: 'Antonelli', dateOfBirth: '2006-08-25' };
const team = { constructorId: 'rb', name: 'Racing Bulls' };
const newcomer = { driverId: 'rookie', givenName: 'New', familyName: 'Driver', dateOfBirth: '2000-01-01' };
const second = { constructorId: 'another', name: 'Another' };
const results = [
  { Driver: driver, Constructor: team, position: '1', points: '25', wins: '1' },
  { Driver: newcomer, Constructor: second, position: '2', points: '18', wins: '0' },
];
const race = { season: '2026', round: '1', raceName: 'GP', date: '2026-03-01', time: '12:00:00Z',
  Circuit: { circuitId: 'albert_park', circuitName: 'Albert Park', Location: {} } };
const input = {
  season: '2026', schedule: [race, { ...race, round: '2', date: '2026-12-01' }],
  races: [{ ...race, Results: results }], qualifying: [{ ...race, QualifyingResults: results }],
  driverStandings: results.map(row => ({ ...row, points: String(Number(row.points) + 8) })),
  constructorStandings: results,
  driverRound: 1, constructorRound: 1,
};
const source = {
  drivers: [{ first_name: 'Kimi', last_name: 'Antonelli', driver_id: 'kimi_antonelli', date_of_birth: '2006-08-25' }],
  constructors: [{ constructor_id: 'rb', name: 'RB' }, { constructor_id: 'racing_bulls', name: 'Racing Bulls' }],
  races: [{ id: 200, season: 2026, round: 1 }], raceResults: [], qualifyingResults: [],
  officialDriverStandings: [{ driver_id: 'kimi_antonelli', points: 0, position: 2, season: '2026' }],
};
const circuits = [{ circuit_id: 'melbourne', name: 'Melbourne' }];
const now = '2026-12-02T00:00:00Z';

test('maps database IDs, replaces stale standings and replays corrected results without increasing career race counts', () => {
  const refresh = buildSeasonRefresh(input, source, circuits, now);
  assert.deepEqual(refresh.seasonRecord, { year: 2026, total_races: 2, champion_driver_id: null, champion_constructor_id: null });
  assert.equal(refresh.calendar[0].circuit_id, 'melbourne');
  assert.equal(refresh.calendar[1].id, 201);
  assert.equal(refresh.drivers.length, 2);
  assert.equal(refresh.results[0].driver_id, 'kimi_antonelli');
  assert.equal(refresh.results[0].constructor_id, 'racing_bulls');
  assert.equal(refresh.constructorSummaries[0].constructor_id, 'racing_bulls');
  assert.equal(refresh.results[0].race_id, 200);
  assert.equal(refresh.driverSummaries[0].seasons[0].points, 33);
  assert.equal(refresh.driverSummaries[0].seasons[0].seasonComplete, false);
  assert.equal(refresh.driverSummaries[0].career_summary.championshipCount, 0);
  const replay = buildSeasonRefresh(input, { ...source, raceResults: refresh.results.map(row => ({ ...row, position: 2 })) }, circuits, now);
  assert.deepEqual(replay.driverSummaries, refresh.driverSummaries);
});

test('requires complete, aligned standings and results and rejects older snapshots', () => {
  assert.throws(() => buildSeasonRefresh({ ...input, constructorRound: 2 }, source, circuits, now));
  assert.throws(() => buildSeasonRefresh({ ...input, races: [{ ...input.races[0], date: '2026-02-28' }] },
    source, circuits, now), /Calendar/);
  assert.throws(() => buildSeasonRefresh({ ...input, driverStandings: [
    { ...results[0], wins: '0' }, { ...results[1], wins: '1' },
  ] }, source, circuits, now), /race winners/);
  assert.throws(() => buildSeasonRefresh(input, source, circuits, '2026-03-01T11:59:59Z'), /classification/);
  assert.throws(() => buildSeasonRefresh({ ...input, driverStandings: input.driverStandings.map(row => ({ ...row, wins: '0' })) }, source, circuits, now));
  assert.throws(() => buildSeasonRefresh({ ...input, constructorStandings: [...results].reverse() }, source, circuits, now));
  assert.throws(() => buildSeasonRefresh(input, { ...source, races: [{ ...source.races[0], circuit_id: 'other' }],
    qualifyingResults: [{ race_id: 200 }] }, circuits, now), /linked/);
  assert.throws(() => buildSeasonRefresh({ ...input, races: [{ ...race, Results: [results[1]] }] }, source, circuits, now));
  assert.throws(() => buildSeasonRefresh(input, { ...source, races: [...source.races, { id: 201, round: 2, season: 2026 }],
    raceResults: [{ race_id: 201, driver_id: 'kimi_antonelli', position: 1 }] }, circuits, now));
});

test('only the full, classified calendar with matching final standings confers both titles', () => {
  const final = buildSeasonRefresh({ ...input, driverRound: 2, constructorRound: 2,
    driverStandings: [{ ...results[0], wins: '2' }, results[1]],
    constructorStandings: [{ ...results[0], wins: '2' }, results[1]],
    races: [...input.races, { ...input.schedule[1], Results: results }] }, source, circuits, now);
  assert.deepEqual(final.seasonRecord, {
    year: 2026, total_races: 2, champion_driver_id: 'kimi_antonelli', champion_constructor_id: 'racing_bulls',
  });
  for (const row of [final.driverSummaries[0], final.constructorSummaries[0]]) {
    assert.equal(row.career_summary.championshipCount, 1);
    assert.equal(row.seasons[0].standingsRound, 2);
    assert.equal(row.seasons[0].seasonComplete, true);
  }
});

test('manual backfills preserve newer, sprint-inclusive official standings and archive points', async () => {
  const seasons = [{ season: '2026', standingsRound: 5, seasonComplete: false, points: 99, position: '1' }];
  const tables = {
    driver_history_summary: [{ driver_id: 'kimi_antonelli', seasons }],
    constructor_history_summary: [{ constructor_id: 'mercedes', seasons }],
  };
  const db = { from: table => ({ select() { return this; }, order() { return this; },
    async range() { return { data: tables[table] ?? [] }; } }) };
  const saved = await loadSummarySourceData(db);
  for (const rows of [saved.officialDriverStandings, saved.officialConstructorStandings]) {
    const current = rows.filter(item => item.season === '2026');
    assert.equal(current.length, 1);
    assert.equal(current[0].points, 99);
    assert.equal(current[0].standingsRound, 5);
    assert.equal(current[0].seasonComplete, false);
  }
  assert.equal(saved.officialDriverStandings.find(row => row.season === '1988' && row.driver_id === 'ayrton_senna').points, 90);
});
