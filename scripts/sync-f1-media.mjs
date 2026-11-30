import { appendFile, mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

import {
  auditLocalMedia,
  buildMediaIndex,
  detectImageFormat,
  findRosterGaps,
  loadMediaManifest,
  normalizeMediaId,
  readStandingsRoster,
} from './f1-media-lib.mjs';
import { retryTransient } from './automation-retry.mjs';
import { fetchJolpica } from './jolpica-fetch.mjs';

const OPENF1_DRIVERS_URL = 'https://api.openf1.org/v1/drivers?session_key=latest';
const JOLPICA_STANDINGS_URL = 'https://api.jolpi.ca/ergast/f1/current/driverstandings.json?limit=100';
const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const manifest = await loadMediaManifest(projectRoot);
const sources = JSON.parse(
  await readFile(path.join(projectRoot, 'scripts', 'f1-media-sources.json'), 'utf8'),
);

async function fetchJson(url) {
  const response = await fetch(url, { headers: { accept: 'application/json' } });
  if (!response.ok) throw new Error(`Request failed (${response.status}): ${url}`);
  return response.json();
}

async function discoverRoster() {
  return retryTransient(async () => {
    const response = await fetchJolpica(JOLPICA_STANDINGS_URL, {
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(30_000),
    });
    if (!response.ok) {
      await response.body?.cancel();
      throw Object.assign(new Error(`Jolpica standings HTTP ${response.status}`), { status: response.status });
    }
    return readStandingsRoster(await response.json());
  });
}

async function reportRoster(roster, reportOnly) {
  const gaps = roster && findRosterGaps(manifest, roster);
  const findings = [];
  if (gaps?.drivers.length) findings.push(`Unknown drivers: ${gaps.drivers.join(', ')}`);
  if (gaps?.constructors.length) findings.push(`Unknown constructors: ${gaps.constructors.join(', ')}`);
  const lines = findings.length > 0 ? findings : [roster
    ? 'Current roster is fully represented in the media manifest.'
    : 'Jolpica has not published current standings yet.'];

  if (findings.length === 0) lines.forEach(line => console.log(line));
  else if (reportOnly) findings.forEach(line => console.log(`::warning title=Roster media gaps::${line}`));
  else {
    findings.forEach(line => console.error(line));
    process.exitCode = 1;
  }
  if (process.env.GITHUB_STEP_SUMMARY) {
    await appendFile(process.env.GITHUB_STEP_SUMMARY, `### F1 roster media\n\n${lines.map(line => `- ${line}`).join('\n')}\n`);
  }
}

async function downloadImage(url, destination) {
  const expectedFormat = path.extname(destination).slice(1).toLowerCase();
  const acceptedType = expectedFormat === 'svg' ? 'image/svg+xml' : `image/${expectedFormat}`;
  const response = await fetch(url, { headers: { accept: acceptedType } });
  if (!response.ok) throw new Error(`Image request failed (${response.status}): ${url}`);
  const contentType = response.headers.get('content-type') ?? '';
  if (!contentType.toLowerCase().startsWith('image/')) {
    throw new Error(`Expected an image but received ${contentType || 'unknown content'}: ${url}`);
  }
  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.length < 256) throw new Error(`Image response is suspiciously small (${bytes.length} bytes): ${url}`);
  const detectedFormat = detectImageFormat(bytes);
  if (detectedFormat !== expectedFormat) {
    throw new Error(
      `Downloaded ${detectedFormat} media for a .${expectedFormat} destination: ${url}`,
    );
  }

  await mkdir(path.dirname(destination), { recursive: true });
  const temporary = `${destination}.download`;
  await writeFile(temporary, bytes);
  await rename(temporary, destination);
  console.log(`Updated ${path.relative(projectRoot, destination)} (${bytes.length} bytes)`);
}

async function syncDrivers() {
  const rows = await fetchJson(OPENF1_DRIVERS_URL);
  const index = buildMediaIndex(manifest.drivers);
  const discoveredSources = new Map();

  for (const row of rows) {
    if (!row?.headshot_url) continue;
    const candidates = [
      row.last_name,
      `${row.first_name ?? ''}_${row.last_name ?? ''}`,
      row.full_name,
    ].map(normalizeMediaId);
    const canonicalId = candidates.map((candidate) => index.get(candidate)).find(Boolean);
    if (canonicalId) discoveredSources.set(canonicalId, row.headshot_url);
  }

  for (const [canonicalId, url] of Object.entries(sources.driverOverrides ?? {})) {
    discoveredSources.set(canonicalId, url);
  }

  for (const [canonicalId, url] of discoveredSources) {
    const entry = manifest.drivers[canonicalId];
    if (!entry) {
      console.warn(`Skipping undeclared driver source: ${canonicalId}`);
      continue;
    }
    await downloadImage(
      url,
      path.join(projectRoot, 'public', 'images', 'drivers', entry.file),
    );
  }
}

async function syncConstructors() {
  for (const [canonicalId, url] of Object.entries(sources.constructorsOnDark ?? {})) {
    const entry = manifest.constructors[canonicalId];
    if (!entry?.darkFile) throw new Error(`Missing dark logo declaration: ${canonicalId}`);
    await downloadImage(url, path.join(projectRoot, 'public', 'images', 'constructors', entry.darkFile));
  }
  for (const [canonicalId, url] of Object.entries(sources.constructors ?? {})) {
    const entry = manifest.constructors[canonicalId];
    if (!entry) {
      console.warn(`Skipping undeclared constructor source: ${canonicalId}`);
      continue;
    }
    await downloadImage(
      url,
      path.join(projectRoot, 'public', 'images', 'constructors', entry.file),
    );
  }
}

const discoverOnly = process.argv.includes('--discover-only');
await reportRoster(await discoverRoster(), discoverOnly && process.argv.includes('--report-only'));

if (!discoverOnly) {
  await syncDrivers();
  await syncConstructors();
  const errors = await auditLocalMedia(manifest, path.join(projectRoot, 'public'));
  if (errors.length > 0) {
    errors.forEach((error) => console.error(`- ${error}`));
    process.exitCode = 1;
  } else {
    console.log('F1 media sync and local audit completed successfully.');
  }
}
