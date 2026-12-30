import { expect, it, vi } from 'vitest';
import { readReplay } from './raceReplay';

vi.mock('./memberAccess', () => ({}));

const car = {
  id:'AAA', name:'Driver', team:'Team', grid:1, end:[1], finish:1, retired:false, dns:false,
  pit:[], tyres:[], feed:[[0,1,null,null]], lapTimes:[1], samples:btoa('x'.repeat(40)),
};
const fixture = {
  version:1, season:'2026', round:'2', session:'R', duration:1, step:0.25, flags:[],
  laps:[1], track:Array.from({length:20}, (_,i)=>[i,i]), turns:[], pit:[],
  cars:[car, {...car, id:'BBB', grid:2}],
};
it('decodes 8-byte ticks and distinguishes missing files from failed requests', async () => {
  const race = await readReplay(Response.json(fixture),'2026','2');
  expect(race?.cars[1].samples.byteLength).toBe(40);
  expect(await readReplay(new Response(null,{status:404}),'2026','2')).toBeNull();
  await expect(readReplay(new Response(null,{status:503}),'2026','2')).rejects.toThrow();
});
it('rejects mixed sessions, non-monotone crossings, duplicate drivers and truncated telemetry', async () => {
  for (const invalid of [
    { round:'3' }, { session:'Q' }, { laps:[1,0.5] }, { cars:[car, car] },
    { cars:[{...car,samples:'eA=='}, fixture.cars[1]] },
  ]) {
    await expect(readReplay(Response.json({...fixture,...invalid}), '2026','2')).rejects.toThrow();
  }
});
