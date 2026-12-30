import { expect, it } from 'vitest';
import type { ReplayCar, ReplayData } from '@/types/raceReplay';
import { activeFlag, currentLap, gridLeaders, lineGap, positionAt, replayEvents, replayOrder, telemetryAt, toggleDriver } from './replay';

const car: ReplayCar = {
  id: 'LEC', name: 'Leclerc', grid: 2, team: 'Ferrari', end: [87.623,170], finish:170, dns:false,
  lapTimes:[87.623,82.377], pit:[[86,105]], tyres:[[1,2,'M'],[2,1,'H']], retired:false,
  feed:[[3,2,'+0.500','+0.500'],[110,1,null,null]],
  samples: new DataView(Uint8Array.from([20,0,60,0,44,1,8,100, 10,0,20,0,90,0,3,128]).buffer),
};
const opponent: ReplayCar = {...car,id:'PIA',grid:1,end:[87.123,172.664],finish:172.664,feed:[[110,2,null,null],[120,2,'+1.500','+1.500']]};

it('changes laps exactly at the timing line and keeps the final lap through the finish',()=>{
  expect([87.622,87.623,170,171].map(t=>currentLap(car.end,t))).toEqual([1,2,2,2]);
  expect(lineGap(car,opponent,87.5)).toBeNull();
  expect(lineGap(car,opponent,171)).toEqual({lap:1,first:'PIA',gap:'0.500'});
  expect(lineGap(car,opponent,173)).toEqual({lap:2,first:'LEC',gap:'2.664'});
});

it('reconstructs pit, tyre age, leader and pre-start grid independently of seek order',()=>{
  const at=(t:number)=>replayOrder([car,opponent],t);
  expect(at(120)[0]).toMatchObject({car,compound:'H',age:1,pit:false,stops:1});
  expect(at(86)[1]).toMatchObject({car,pit:true,stops:0});
  expect(at(0)[1]).toMatchObject({car,age:2,pit:false,stops:0});
  expect(at(110)[1].gap).toBeNull();
});

it('decodes telemetry flags and only interpolates between valid positions',()=>{
  expect(positionAt(car,.125,.25)).toEqual([15,40]);
  expect(telemetryAt(car,0,.25)).toEqual({speed:300,throttle:100,brake:false,gear:8});
  expect(telemetryAt(car,.25,.25)).toEqual({speed:90,throttle:0,brake:true,gear:3});
  const missing=new DataView(car.samples.buffer.slice(0));
  missing.setUint16(8,65535,true);
  expect(positionAt({...car,samples:missing},.125,.25)).toBeNull();
  expect(positionAt(car,172,.25)).toBeNull();
  expect(telemetryAt(car,172,.25)).toBeNull();
});

it('tracks at most two drivers and removes a selected driver on another click',()=>{
  expect(toggleDriver(['LEC','PIA'],'NOR')).toEqual(['PIA','NOR']);
  expect(toggleDriver(['LEC','PIA'],'LEC')).toEqual(['PIA']);
});

it('keeps first-lap retirements visible while moving and handles missing compounds and pit lane starts', () => {
  const out = {...car, id:'OUT', grid:0, finish:18, retired:true, end:[], feed:[], tyres:[], pit:[]};
  expect(replayOrder([out,car],0)[1]).toMatchObject({retired:false, compound:'—', age:'—'});
  expect(replayOrder([out,car],18)[1].retired).toBe(true);
  expect(replayOrder([car,opponent],173)[1].gap).toBe('+2.664');
});

it('derives grid, event laps and flag precedence for a different race', () => {
  const race: ReplayData = {
    version:1, season:'2025', round:'2', session:'R', step:0.25, duration:173,
    laps:[87.123,170], track:[], turns:[], pit:[],
    cars:[{...car,id:'AAA'}, {...opponent,id:'BBB'}],
    flags:[[10,45,'YELLOW'], [15,38,'SC'], [18,32,'RED']],
  };
  expect(gridLeaders(race)).toEqual(['BBB','AAA']);
  expect(activeFlag(race.flags,18)).toBe('RED');
  expect(activeFlag(race.flags,32)).toBe('SC');
  expect(activeFlag(race.flags,45)).toBeUndefined();
  expect(replayEvents(race)).toContainEqual({time:87.123,label:'最后一圈',lap:2});
  expect(replayEvents(race)).toContainEqual({time:32,label:'红旗结束',lap:1});
});
