import type { ReplayCar, ReplayData, ReplayFlag, ReplayPoint } from '@/types/raceReplay';
import { getTeamColor } from '@/utils/teamColors';

export function replayColor(car: ReplayCar) {
  return car.team === 'Haas F1 Team' ? '#d3dae7' : getTeamColor(car.team);
}

export function countPassed<T>(items: T[], time: number, at: (item: T) => number) {
  let l = 0;
  let r = items.length;
  while (l < r) {
    const m = (l + r) >>> 1;
    if (at(items[m]) <= time) l = m + 1;
    else r = m;
  }
  return l;
}

export function currentLap(laps: number[], time: number) {
  return Math.min(laps.length, countPassed(laps, time, v => v) + 1);
}

export const flagLabels: Record<ReplayFlag, string> = {
  RED: '红旗', SC: '安全车', VSC: '虚拟安全车', YELLOW: '黄旗',
};

export function activeFlag(flags: ReplayData['flags'], time: number) {
  return (Object.keys(flagLabels) as ReplayFlag[]).find(
    kind => flags.some(([start, end, type]) => kind === type && start <= time && time < end),
  );
}

export function replayEvents({ cars, laps, flags }: ReplayData) {
  const events = [{ time: 0, label: '发车' }];
  const finish = laps[laps.length - 1];
  for (const [start, end, kind] of flags) {
    if (kind === 'YELLOW') continue;
    events.push({ time: start, label: flagLabels[kind] });
    if (kind === 'RED' && end < finish) events.push({ time: end, label: '红旗结束' });
  }
  // Include the final late move into second, even if there was no flag or pit call.
  const lateMove = cars.flatMap(car => car.feed
    .filter(([t,rank],i) => t > finish * 0.7 && t < finish - 15 && rank === 2 && i > 0 && car.feed[i-1][1] > 2)
    .map(([t]) => ({time: t - 7, label: car.id + ' 升至第二'})))
    .sort((a,b) => b.time - a.time)[0];
  if (lateMove && !activeFlag(flags, lateMove.time+7)) events.push(lateMove);
  // Highlight front-runners' stops. Keep all pit transits visible in the tower.
  const stops = cars.flatMap(car => car.pit.map(([entry], i) => {
    const before = countPassed(car.feed, entry, update => update[0]) - 1;
    const rank = car.feed[before]?.[1] ?? (car.grid || 99);
    const label = i === 0 ? '进站' : i === 1 ? '二停' : '第' + (i+1) + '停';
    return { time: Math.max(0, entry - 9), label: car.id + ' ' + label, rank };
  })).sort((a,b) => a.rank - b.rank || a.time - b.time);
  for (const stop of stops) {
    if (events.length >= 6) break;
    if (!events.some(e => Math.abs(e.time - stop.time) < 60)) events.push(stop);
  }
  if (laps.length > 1) events.push({ time: laps[laps.length-2], label: '最后一圈' });
  events.push({ time: Math.max(0, finish - 10), label: '冲线' });
  return events.sort((a,b) => a.time - b.time).map(item => ({ ...item, lap: currentLap(laps, item.time) }));
}

export function gridLeaders(data: ReplayData) {
  return data.cars.filter(c => !c.dns && c.finish > 0)
    .sort((a,b) => (a.grid || 99) - (b.grid || 99)).slice(0,2).map(c => c.id);
}

export function positionAt(car: ReplayCar, time: number, step: number): ReplayPoint | null {
  if (time < 0 || time >= car.finish) return null;
  const n = time / step;
  const i = Math.floor(n) * 8;
  const weight = n % 1;
  const { samples } = car;
  if (i + 16 > samples.byteLength || samples.getUint16(i, true) === 65535 ||
      samples.getUint16(i + 8, true) === 65535) return null;
  const mix = (k: number) => (1 - weight) * samples.getUint16(k, true) + weight * samples.getUint16(k + 8, true);
  return [mix(i), mix(i + 2)];
}

export function telemetryAt(car: ReplayCar, time: number, step: number) {
  const offset = Math.floor(time / step) * 8;
  if (time < 0 || time >= car.finish || offset + 8 > car.samples.byteLength) return null;
  const speed = car.samples.getUint16(offset + 4, true);
  const inputs = car.samples.getUint8(offset + 7);
  if (speed === 65535) return null;
  return { speed, gear: car.samples.getUint8(offset + 6), brake: Boolean(inputs & 128), throttle: inputs & 127 };
}

export function replayOrder(cars: ReplayCar[], time: number) {
  const order = cars.map(car => {
    const completed = countPassed(car.end, time, v => v);
    const finish = time >= car.finish;
    const lap = Math.max(1, completed + (finish ? 0 : 1));
    const pit = car.pit.some(([entry, exit]) => entry <= time && time < exit);
    const [first, age, compound] = car.tyres[countPassed(car.tyres, lap, s => s[0]) - 1] ?? [lap, null, '—'];
    const i = countPassed(car.feed, time, v => v[0]) - 1;
    const [updated, rank, gap, interval] = car.feed[i] ?? [0, car.grid || 99, null, null];
    const last = car.lapTimes[completed - 1];
    return {
      car, updated, rank, gap, interval, last, compound, age: age === null ? '—' : age + lap - first, pit, finish,
      retired: finish && car.retired, stops: car.pit.filter(([, exit]) => exit <= time).length,
    };
  }).sort((a,b) => Number(a.car.dns) - Number(b.car.dns) ||
    Number(a.retired) - Number(b.retired) || a.rank - b.rank || a.car.grid - b.car.grid);
  // An interval may still relate to the previous leader until the next timing update.
  const leader = order[0];
  let i = countPassed(leader.car.feed, time, v => v[0]) - 1;
  while (i >= 0 && leader.car.feed[i][1] === 1) i--;
  const change = i < 0 ? 0 : leader.car.feed[i+1]?.[0] ?? 0;
  order.forEach((row, index) => {
    row.rank = index + 1;
    if (row.updated < change) row.gap = null;
    if (row.finish && !row.retired && leader.finish && index > 0) {
      const difference = (other: ReplayCar) => {
        const lapsBehind = other.end.length - row.car.end.length;
        if (lapsBehind > 0) return '+' + lapsBehind + ' 圈';
        return lapsBehind === 0 && row.car.finish >= other.finish
          ? '+' + (row.car.finish - other.finish).toFixed(3) : null;
      };
      row.gap = difference(leader.car);
      row.interval = difference(order[index-1].car);
    }
  });
  return order;
}

export type ReplayRow = ReturnType<typeof replayOrder>[number];

export function lineGap(a: ReplayCar, b: ReplayCar, time: number) {
  const lap = Math.min(countPassed(a.end, time, v => v), countPassed(b.end, time, v => v));
  if (!lap) return null;
  const delta = a.end[lap-1] - b.end[lap-1];
  return { lap, first: delta <= 0 ? a.id : b.id, gap: Math.abs(delta).toFixed(3) };
}

export const twoDigits = (x: number) => String(x).padStart(2, '0');
export const replayClock = (v: number) => [Math.floor(v/3600), twoDigits(Math.floor(v/60)%60), twoDigits(Math.floor(v)%60)].join(':');
export const lapTime = (v: number | null) => v ? Math.floor(v / 60) + ':' + (v % 60).toFixed(3).padStart(6,'0') : '—';

export function toggleDriver(ids: string[], id: string) {
  return ids.includes(id) ? ids.filter(d => d !== id) : [...ids, id].slice(-2);
}
