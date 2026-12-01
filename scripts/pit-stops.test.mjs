import { test } from 'node:test';
import assert from 'node:assert/strict';
import { discoverDhl, parseStandings, parseAwardStops, parseSeasonFastest, matchEvent, mergeStops, getPitRecords, matchOpenSession } from '../api/_lib/pit-stops.mjs';
import handler, { createPitStopsHandler } from '../api/pit-stops.mjs';
import { readFileSync } from 'node:fs';
import { loadPitData } from '../api/_lib/pit-stops.mjs';

function dhlCatalogHtml(year, id) {
  return `<h2>${year} Season</h2>
    <section data-type="pit_stop" data-statistic="event_info" data-url="/api/f1-award-element-data/3"></section>
    <section data-type="pit_stop" data-statistic="season_overview" data-url="/api/f1-award-element-data/${id}"></section>`;
}

test('current DHL event response without event_id loads the selected Austin event', async () => {
  const fixture = JSON.parse(readFileSync(new URL('./fixtures/dhl-event-2026-austin.json', import.meta.url), 'utf8'));
  const html = '<h2>2026 Season</h2><section data-type="pit_stop" data-statistic="event_info" data-url="/api/f1-award-element-data/7373"><input value="1185"><label>Circuit of The Americas</label></section><section data-type="pit_stop" data-statistic="season_overview" data-url="/api/f1-award-element-data/7374"></section>';
  const read = async (url, json = true) => !json ? html : url.includes('api.jolpi.ca')
    ? { MRData: { RaceTable: { Races: [{ season: '2026', round: '18', date: '2026-10-25', Circuit: { circuitId: 'americas', circuitName: 'Circuit of the Americas' } }] } } }
    : fixture;
  const data = await loadPitData('award', '2026', '18', read);
  assert.equal(data.event, 'Circuit of The Americas');
  assert.equal(data.stops[0].driver, 'Oscar Piastri');
  assert.equal(data.stops[0].duration, '2.11');
  assert.equal(data.stops.find(row => row.code === 'LEC')?.duration, '2.30');
  await assert.rejects(() => loadPitData('award', '2026', '18', async (...args) => {
    const value = await read(...args);
    return value === fixture ? { ...fixture, data: { ...fixture.data, event_id: '1172' } } : value;
  }), /event mismatch/);
  await assert.rejects(() => loadPitData('award', '2026', '18', async (...args) => {
    const value = await read(...args);
    return value === fixture ? { ...fixture, data: { ...fixture.data, chart: fixture.data.chart.map(row => ({ ...row, startTime: { date: '2026-05-03 15:00:00' } })) } } : value;
  }), /event mismatch/);
});

test('cold DHL event loading starts both catalogs and race metadata together', async () => {
  const starts = [];
  const responses = [];
  const read = url => {
    starts.push(url);
    return new Promise(resolve => responses.push(resolve));
  };
  const request = loadPitData('award', '2026', '18', read);
  const started = starts.length;
  responses.forEach(resolve => resolve(''));
  await assert.rejects(request, /Missing DHL season/);
  assert.equal(started, 3);
});

test('cold season rankings start loading before the unrelated DHL catalogue finishes', async () => {
  const currentYear = new Date().getUTCFullYear();
  for (const season of [currentYear, currentYear - 1]) {
    const rankingUrl = `/api/f1-award-element-data/${season === currentYear ? '1' : '2'}`;
    let release;
    const otherCatalogue = new Promise(resolve => { release = resolve; });
    const callsBeforeCatalogue = [];
    const read = async (url, json) => {
      const path = new URL(url).pathname;
      if (json === false) {
        const archive = path.endsWith('/overview');
        const catalogue = archive ? dhlCatalogHtml(currentYear - 1, 2) : dhlCatalogHtml(currentYear, 1);
        if (archive === (season === currentYear)) await otherCatalogue;
        return catalogue;
      }
      callsBeforeCatalogue.push(path);
      return { data: { chart: { standings: [{ team: 'Ferrari', points: 25 }] } } };
    };
    const request = loadPitData('award', String(season), '', read);
    await new Promise(setImmediate);
    const rankingStarted = callsBeforeCatalogue.includes(rankingUrl);
    release();
    const result = await request;
    assert.equal(rankingStarted, true);
    assert.deepEqual(callsBeforeCatalogue, [rankingUrl]);
    assert.deepEqual(result.seasons, [currentYear, currentYear - 1]);
    assert.equal(result.standings[0].points, 25);
  }
});

test('published ranking refreshes reuse shared catalogue metadata after the upstream data cache expires', async t => {
  const currentYear = new Date().getUTCFullYear();
  const calls = [];
  let now = Date.now();
  t.mock.method(Date, 'now', () => now);
  t.mock.method(globalThis, 'fetch', async url => {
    const pathname = new URL(url).pathname;
    calls.push(pathname);
    if (pathname.endsWith('/overview')) return new Response(dhlCatalogHtml(currentYear - 1, 2), { headers: { 'Content-Type': 'text/html' } });
    if (pathname.endsWith('/fastest-pit-stop-award')) return new Response(dhlCatalogHtml(currentYear, 1), { headers: { 'Content-Type': 'text/html' } });
    return Response.json({ data: { chart: { standings: [{ team: 'Ferrari', points: 25 }] } } });
  });
  await Promise.all([loadPitData('award', String(currentYear), ''), loadPitData('award', String(currentYear - 1), '')]);
  assert.equal(calls.length, 4);
  calls.length = 0;
  now += 61_000;
  await loadPitData('award', String(currentYear), '');
  assert.deepEqual(calls, ['/api/f1-award-element-data/1']);
});

test('DHL component discovery follows season headings and validates paths', () => {
  const html = '<h2>2025</h2><section data-type="pit_stop" data-statistic="event_info" data-url="/api/f1-award-element-data/99"><h1>Grand Prix 2025</h1><input value="800"><label><span>Albert Park Grand Prix Circuit</span></label></section><section data-url="/api/f1-award-element-data/100" data-statistic="season_overview" data-type="pit_stop"></section><h2>2024</h2><section data-type="pit_stop" data-statistic="season_overview" data-url="https://evil.test/x"></section>';
  const catalog = discoverDhl(html);
  assert.equal(catalog[2025].overview, '/api/f1-award-element-data/100');
  assert.equal(catalog[2025].events[0].id, '800');
  assert.equal(catalog[2024], undefined);
});
test('official points are retained, tied teams share ranks and zero is valid', () => {
  const rows = parseStandings([{team:'A',points:20},{team:'B',points:20},{team:'C',points:0}]);
  assert.deepEqual(rows.map(r => r.rank), [1,1,3]);
  assert.equal(rows[2].points, 0);
  assert.throws(() => parseStandings([{team:'A',points:null}]));
});
test('award stops retain repeated teams, missing laps, irregular flags and raw precision', () => {
  const rows = parseAwardStops([{id:1,team:'Ferrari',tla:'LEC',firstName:'Charles',lastName:'Leclerc',duration:2.2,lap:null,points:25,irregular:true,notes:'Review'},{id:2,team:'Ferrari',tla:'HAM',firstName:'Lewis',lastName:'Hamilton',duration:2.2,lap:12,points:18}]);
  assert.equal(rows.length,2); assert.equal(rows[0].lap,null); assert.equal(rows[0].duration,'2.2'); assert.equal(rows[0].irregular,true);
  assert.deepEqual(rows.map(r=>r.rank),[1,1]);
});
test('venue matching is explicit and rejects ambiguity', () => {
  const race={Circuit:{circuitId:'albert_park',circuitName:'Albert Park Grand Prix Circuit'}};
  assert.equal(matchEvent([{id:'800',label:'Albert Park Grand Prix Circuit'}],race).id,'800');
  assert.equal(matchEvent([{id:'1',label:'Unknown'}],race),null);
  assert.equal(matchEvent([{id:'1',label:'Albert Park Grand Prix Circuit'},{id:'2',label:'Albert Park Grand Prix Circuit'}],race),null);
});

test('season fastest retains official positions, event identity and published time precision', () => {
  const input = [
    { team: 'Ferrari', firstName: 'Charles', lastName: 'Leclerc', duration: 2, shortTitle: 'Circuit de Monaco', abbreviation: 'MON' },
    { team: 'Ferrari', firstName: 'Charles', lastName: 'Leclerc', duration: 2, shortTitle: 'Jeddah Corniche Circuit', abbreviation: 'SAU' },
  ];
  const table = '<table data-type="season_fastest"><tr><td>7</td><td>Ferrari</td><td>Leclerc</td><td>MON</td><td>2.00</td></tr><tr><td>8</td><td>Ferrari</td><td>Leclerc</td><td>SAU</td><td>2.00</td></tr></table>';
  const rows = parseSeasonFastest(input, table);
  assert.deepEqual(rows.map(row => row.rank), [7, 8]);
  assert.deepEqual(rows.map(row => row.duration), ['2.00', '2.00']);
  assert.equal(rows[0].driver, 'Charles Leclerc');
  assert.equal(rows[0].event, 'Circuit de Monaco');
  assert.equal(rows[1].eventAbbreviation, 'SAU');
  assert.notEqual(rows[0].id, rows[1].id);
});

test('season fastest rejects mismatched official events/times and malformed upstream data', () => {
  const input = [{ team: 'McLaren', firstName: 'Oscar', lastName: 'Piastri', duration: 1.91, shortTitle: 'Monza', abbreviation: 'ITA' }];
  const table = '<table><tr><td>1</td><td>McLaren</td><td>Piastri</td><td>ITA</td><td>1.91</td></tr></table>';
  assert.throws(() => parseSeasonFastest(input, table.replace('ITA', 'HUN')));
  assert.throws(() => parseSeasonFastest(input, table.replace('1.91', '1.90')));
  assert.throws(() => parseSeasonFastest([{ ...input[0], duration: 0 }], table));
  assert.throws(() => parseSeasonFastest([{ ...input[0], shortTitle: '' }], table));
  assert.throws(() => parseSeasonFastest(input, '<table></table>'));
  assert.throws(() => parseSeasonFastest({}, table));
  assert.deepEqual(parseSeasonFastest(undefined, ''), []);
  assert.deepEqual(parseSeasonFastest([], ''), []);
});
test('published positions take precedence over equal displayed times', () => {
  const rows = [{id:1,team:'A',tla:'AAA',firstName:'A',lastName:'One',duration:2.2,lap:3,points:4},{id:2,team:'B',firstName:'B',lastName:'Two',duration:2.2,lap:4,points:2}];
  const html = '<table><tr><td>8</td><td>A</td><td>One</td><td>2.2</td><td>3</td><td>4</td></tr><tr><td>9</td><td>B</td><td>Two</td><td>2.2</td><td>4</td><td>2</td></tr></table>';
  assert.deepEqual(parseAwardStops(rows,html).map(row=>row.rank),[8,9]);
  assert.throws(()=>parseAwardStops(rows, '<table></table>'));
});
test('static and lane durations remain separate, ambiguous static matches stay null', () => {
  const lane=[{driverId:'leclerc',driverNumber:16,lap:31,stop:1,laneDuration:'22.215'}];
  const open=[{driver_number:16,lap_number:31,stop_duration:2.2,lane_duration:22.215}];
  assert.equal(mergeStops(lane,open)[0].stopDuration,'2.2');
  assert.equal(mergeStops(lane,open)[0].laneDuration,'22.215');
  assert.equal(mergeStops(lane,[...open,...open])[0].stopDuration,null);
  assert.equal(mergeStops(lane,[{...open[0],stop_duration:null}])[0].stopDuration,null);
});
test('Jolpica reads all pages and rejects incomplete pagination', async () => {
  const page = offset => ({MRData:{total:'2',offset:String(offset),RaceTable:{Races:[{PitStops:[{driverId:'a',lap:String(offset+1),stop:String(offset+1),duration:'23.456'}]}]}}});
  const rows=await getPitRecords('2025','4',async url=>page(Number(new URL(url).searchParams.get('offset')||0)));
  assert.equal(rows.length,2);
  await assert.rejects(()=>getPitRecords('2025','4',async()=>({MRData:{total:'2',RaceTable:{Races:[]}}})));
});
test('Jolpica mixed seconds and elapsed times retain precision without dropping the race', async () => {
  const durations = ['24.229', '1:00.513', '38:34.937', '1:02:03.045'];
  const PitStops = durations.map((duration, index) => ({
    driverId: 'albon', lap: String(index + 1), stop: String(index + 1), duration,
  }));
  const read = async () => ({ MRData: { total: '4', RaceTable: { Races: [{ PitStops }] } } });
  const records = await getPitRecords('2026', '19', read);
  assert.deepEqual(records.map(row => row.laneDuration), ['24.229', '60.513', '2314.937', '3723.045']);
  PitStops[0].duration = '1:60.000';
  await assert.rejects(() => getPitRecords('2026', '19', read), /Invalid pit record/);
});

test('OpenF1 session matching validates year, date and venue, not session key versus round', () => {
  const race = {date:'2025-05-04',Circuit:{Location:{country:'USA',locality:'Miami'}}};
  const session={year:2025,session_name:'Race',date_start:'2025-05-04T19:00:00Z',country_name:'United States',location:'Miami',session_key:999};
  assert.equal(matchOpenSession([session],race,'2025').session_key,999);
  assert.equal(matchOpenSession([session,session],race,'2025'),null);
  assert.equal(matchOpenSession([{...session,country_name:'Bahrain',location:'Sakhir'}],race,'2025'),null);
});
test('public handler rejects invalid methods and parameters without requesting upstreams', async () => {
  for (const [url,method,status] of [['/api/pit-stops?season=2025','POST',405],['/api/pit-stops?season=2025&round=https://evil.test','GET',400],['/api/pit-stops?season=2025&kind=race','GET',400],['/api/pit-stops?season=9999','HEAD',400]]) {
    let actual; let body;
    const res={setHeader(){},writeHead(value){actual=value;},end(value){body=value;}};
    await handler({url,method},res);
    assert.equal(actual,status);
    if(method==='HEAD') assert.equal(body,undefined); else assert.equal(typeof JSON.parse(body).code,'string');
  }
});

test('published updates replace the short server cache and failures remain retryable', async () => {
  let time = Date.parse('2026-10-26T06:00:00Z'); let calls = 0; let failed = false;
  const serve = createPitStopsHandler({ now: () => time, load: async () => {
    calls++;
    if (failed) throw Error('source unavailable');
    return { season: '2026', standings: [{ team: 'McLaren', rank: 1, points: calls * 25 }], stops: [] };
  } });
  const request = async (requestHeaders = {}) => {
    const headers = {}; let status; let body;
    await serve({ method: 'GET', url: '/api/pit-stops?season=2026', headers: requestHeaders }, {
      setHeader(key, value) { headers[key] = value; }, writeHead(value) { status = value; }, end(value) { body = JSON.parse(value); },
    });
    assert.equal(status, 200);
    return { body, headers };
  };
  const first = await request();
  assert.equal(first.body.standings[0].points, 25);
  assert.match(first.headers['Vercel-CDN-Cache-Control'], /s-maxage=60, stale-while-revalidate=/);
  time += 59_000;
  assert.equal((await request()).body.standings[0].points, 25);
  assert.equal(calls, 1);
  time += 2_000;
  assert.equal((await request()).body.standings[0].points, 50);
  failed = true; time += 61_000;
  const fallback = await request();
  assert.equal(fallback.body.stale, true);
  assert.equal(fallback.headers['Vercel-CDN-Cache-Control'], 'no-store');
  failed = false;
  assert.equal((await request()).body.standings[0].points, 100);
  assert.equal((await request({ pragma: 'no-cache' })).body.standings[0].points, 125);
});

test('empty and partially fetched race results are not stored at the edge', async () => {
  for (const data of [{ records: [] }, { records: [{ lap: 1 }], partial: true }]) {
    const headers = {};
    const serve = createPitStopsHandler({ load: async () => data });
    await serve({ method: 'GET', url: '/api/pit-stops?kind=race&season=2025&round=4' }, {
      setHeader(key, value) { headers[key] = value; }, writeHead() {}, end() {},
    });
    assert.equal(headers['Vercel-CDN-Cache-Control'], 'no-store');
  }
});
