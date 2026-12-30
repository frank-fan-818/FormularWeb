// Explicit loopback-only preview. Only the original Monza showcase is public locally.
// Website requests must authenticate against the project's own Supabase Auth.
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createServer, loadEnv } from 'vite';

const exporter = fileURLToPath(new URL('./export-race-replay.py', import.meta.url));
execFileSync('python', [exporter, '--season', '2024', '--round', '16']);
const env = loadEnv('development', process.cwd(), 'VITE_');

async function isMember(authorization) {
  if (!authorization?.startsWith('Bearer ')) return false;
  const url = new URL('/auth/v1/user', env.VITE_SUPABASE_URL);
  if (url.protocol !== 'https:') return false;
  const response = await fetch(url, {
    headers: { authorization, apikey: env.VITE_SUPABASE_ANON_KEY },
    redirect: 'error', signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) return false;
  const user = await response.json();
  return Boolean(user.id && !user.is_anonymous);
}

const server = await createServer({
  define: { 'import.meta.env.VITE_REPLAY_DEMO': 'true' },
  server: { host: '127.0.0.1', port: 5187, cors: false },
  plugins: [{
    name: 'local-race-replay',
    configureServer(dev) {
      dev.middlewares.use(async (req, res, next) => {
        const demo = req.url === '/__replay/monza.json';
        const match = /^\/__replay\/(\d{4})\/([1-9]\d?)\.json$/.exec(req.url ?? '');
        if (!demo && !match) return next();
        if (req.method !== 'GET' || req.socket.remoteAddress !== '127.0.0.1'
            || !/^127\.0\.0\.1:\d+$/.test(req.headers.host ?? '')
            || req.headers['sec-fetch-site'] !== 'same-origin') {
          res.writeHead(403).end();
          return;
        }
        try {
          if (!demo && !await isMember(req.headers.authorization)) {
            res.writeHead(401).end();
            return;
          }
          const key = demo ? '2024/16' : match[1] + '/' + match[2];
          const payload = await readFile(new URL('../data/private-fastf1/' + key + '/R-replay.json', import.meta.url));
          res.writeHead(200, {
            'Content-Type': 'application/json',
            'Cache-Control': 'private, no-store',
            'Cross-Origin-Resource-Policy': 'same-origin',
          });
          res.end(payload);
        } catch (error) {
          res.writeHead(error.code === 'ENOENT' ? 404 : 503).end();
        }
      });
    },
  }],
});
await server.listen();
server.config.logger.info('Race replay: ' + server.resolvedUrls.local[0] + 'races/16/replay?season=2024');
