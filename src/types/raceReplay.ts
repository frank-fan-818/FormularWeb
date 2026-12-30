import { z } from 'zod';

const point = z.tuple([z.number(), z.number()]);
const delta = z.string().max(16).nullable();
const crossings = z.array(z.number().positive()).max(200)
  .refine(values => values.every((v, i) => !i || v > values[i - 1]));

const replayCar = z.object({
  id: z.string().regex(/^[A-Z]{3}$/),
  name: z.string(), team: z.string(), grid: z.number().int().nonnegative(),
  end: crossings, finish: z.number().nonnegative(),
  pit: z.array(point),
  tyres: z.array(z.tuple([z.number(), z.number().nullable(), z.string()])),
  retired: z.boolean(), dns: z.boolean(),
  feed: z.array(z.tuple([z.number(), z.number().int().positive(), delta, delta])),
  lapTimes: z.array(z.number().nullable()),
  samples: z.string(),
});

// Shared between private storage publication and the lazy-loaded browser reader.
const snapshot = z.object({
  version: z.literal(1), season: z.string(), round: z.string(), session: z.literal('R'),
  step: z.union([z.literal(0.25), z.literal(0.5)]), duration: z.number().positive().max(24000),
  cars: z.array(replayCar).min(2).max(30),
  track: z.array(point).min(20), pit: z.array(point),
  turns: z.array(z.tuple([z.number(), z.number(), z.number()])),
  flags: z.array(z.tuple([z.number(), z.number(), z.enum(['SC', 'VSC', 'RED', 'YELLOW'])])),
  laps: crossings,
});

export function parseReplaySnapshot(value: unknown, season: string, round: string) {
  const data = snapshot.parse(value);
  const { cars, laps, duration, step } = data;
  if (data.season !== season || data.round !== round || !laps.length || laps[laps.length - 1] > duration
      || new Set(cars.map(c => c.id)).size !== cars.length || Math.max(...cars.map(c => c.finish)) !== duration
      || !cars.some(c => c.end.length === laps.length && c.feed.length)) {
    throw new Error('Invalid race replay');
  }
  for (const car of cars) {
    const bytes = (1 + Math.ceil(car.finish / step)) * 8;
    const padding = car.samples.endsWith('==') ? 2 : car.samples.endsWith('=') ? 1 : 0;
    if (car.samples.length % 4 || car.samples.length * 3 / 4 - padding !== bytes
        || !/^[A-Za-z0-9+/]+={0,2}$/.test(car.samples)
        || car.end.length !== car.lapTimes.length || car.end.length > laps.length
        || car.end.some(t => t > car.finish)
        || car.feed.some(([t], i) => t < 0 || (i > 0 && t < car.feed[i-1][0]))
        || car.pit.some(([a,b]) => a < 0 || a >= b || b > car.finish)) {
      throw new Error('Invalid driver replay');
    }
  }
  return data;
}

export type ReplayPoint = z.infer<typeof point>;
export type ReplayCar = Omit<z.infer<typeof replayCar>, 'samples'> & { samples: DataView };
export type ReplayData = Omit<z.infer<typeof snapshot>, 'cars'> & { cars: ReplayCar[] };
export type ReplayFlag = ReplayData['flags'][number][2];
