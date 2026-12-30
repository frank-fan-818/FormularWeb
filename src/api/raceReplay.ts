import { parseReplaySnapshot, type ReplayData } from '@/types/raceReplay';
import { memberFetch, privateAnalyticsUrl, requireMemberSession } from './memberAccess';

export async function readReplay(response: Response, season: string, round: string): Promise<ReplayData | null> {
  if (response.status === 204 || response.status === 404) return null;
  if (!response.ok || !response.headers.get('content-type')?.includes('application/json')) {
    throw new Error('回放服务不可用');
  }
  const raw = parseReplaySnapshot(await response.json(), season, round);
  const cars = raw.cars.map(car => {
    const decoded = atob(car.samples);
    const bytes = new Uint8Array(decoded.length);
    for (let i = 0; i < decoded.length; i++) bytes[i] = decoded.charCodeAt(i);
    return { ...car, samples: new DataView(bytes.buffer) };
  });
  return { ...raw, cars };
}

export async function loadRaceReplay(season: string, round: string, signal: AbortSignal) {
  const url = privateAnalyticsUrl(season, round, 'R-replay');
  if (import.meta.env.DEV && import.meta.env.VITE_REPLAY_DEMO && location.hostname === '127.0.0.1') {
    const session = await requireMemberSession();
    const response = await fetch(`/__replay/${season}/${round}.json`, {
      signal, cache: 'no-store', mode: 'same-origin', redirect: 'error',
      headers: { Authorization: 'Bearer ' + session.access_token },
    });
    const data = await readReplay(response, season, round);
    if ((await requireMemberSession()).user.id !== session.user.id) throw new Error('账号已切换');
    return data;
  }
  const response = await memberFetch(url, { signal });
  return readReplay(response, season, round);
}
