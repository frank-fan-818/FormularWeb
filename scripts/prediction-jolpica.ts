import { fetchJolpica } from './jolpica-fetch.mjs';

const REQUEST_INTERVAL_MS = 1_100;
const MAX_RETRY_DELAY_MS = 120_000;
let nextRequestAt = 0;

export async function fetchPredictionJolpica(url: string, options?: RequestInit): Promise<Response> {
  // Reserve a slot across concurrently loaded session tables and their pages.
  const now = Date.now();
  const requestAt = Math.max(now, nextRequestAt);
  nextRequestAt = requestAt + REQUEST_INTERVAL_MS;
  if (requestAt > now) await new Promise((resolve) => setTimeout(resolve, requestAt - now));
  options?.signal?.throwIfAborted();
  return fetchJolpica(url, options);
}

export function jolpicaRetryAfterMs(response: Response): number {
  const retryAfter = response.headers.get('retry-after');
  const retryMs = retryAfter && /^\d+$/.test(retryAfter)
    ? Number(retryAfter) * 1000
    : Date.parse(retryAfter || '') - Date.now();
  if (Number.isFinite(retryMs) && retryMs > 0) return Math.min(retryMs, MAX_RETRY_DELAY_MS);
  return response.status === 429 ? 30_000 : 0;
}
