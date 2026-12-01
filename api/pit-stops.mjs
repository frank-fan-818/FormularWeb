import { loadPitData } from './_lib/pit-stops.mjs';

const hasRecords = data => data.records?.length || data.standings?.length || data.stops?.length || data.seasonFastest?.length;

export function createPitStopsHandler({ load = loadPitData, now = Date.now } = {}) {
const snapshots = new Map();
const pending = new Map();
return async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Vercel-CDN-Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  const send = (status, body) => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.writeHead(status); res.end(req.method === 'HEAD' ? undefined : JSON.stringify(body));
  };
  const sendData = data => {
    if (hasRecords(data) && !data.stale && !data.partial) {
      res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
      res.setHeader('Vercel-CDN-Cache-Control', 'public, s-maxage=60, stale-while-revalidate=86400');
    }
    return send(200, data);
  };
  if (!['GET', 'HEAD'].includes(req.method)) return send(405, { code: 'METHOD_NOT_ALLOWED', message: 'Method not allowed' });
  const query = new URL(req.url, 'https://localhost').searchParams;
  const kind = query.get('kind') || 'award';
  const season = query.get('season'); const round = query.get('round') || '';
  if (!['race', 'award'].includes(kind) || !/^20\d{2}$/.test(season || '') || Number(season) > new Date(now()).getUTCFullYear() + 1 || (round && !/^[1-9]\d?$/.test(round)) || (kind === 'race' && !round)) return send(400, { code: 'INVALID_PARAMETERS', message: 'Invalid parameters' });
  const key = `${kind}:${season}:${round}`;
  const saved = snapshots.get(key);
  if (saved && now() - saved.at < 60_000 && req.headers?.pragma !== 'no-cache') return sendData(saved.value);
  try {
    if (!pending.has(key)) pending.set(key, load(kind, season, round).finally(() => pending.delete(key)));
    const result = await pending.get(key);
    const hasData = hasRecords(result);
    if (saved && (!hasData || (result.partial && !saved.value.partial))) throw Error('Incomplete update');
    if (snapshots.size > 100) snapshots.delete(snapshots.keys().next().value);
    if (hasData) snapshots.set(key, { value: result, at: now() });
    return sendData(result);
  } catch {
    if (saved && now()-saved.at < 7*86400_000) return send(200, { ...saved.value, stale: true });
    return send(502, { code: 'UPSTREAM_ERROR', message: 'Pit stop source unavailable' });
  }
};
}

export default createPitStopsHandler();
