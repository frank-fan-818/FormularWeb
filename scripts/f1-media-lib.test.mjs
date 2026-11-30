import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  auditLocalMedia,
  buildMediaIndex,
  detectImageFormat,
  findRosterGaps,
  readStandingsRoster,
  validateManifest,
} from './f1-media-lib.mjs';

const manifest = {
  version: 1,
  season: 2026,
  drivers: {
    antonelli: { file: 'kimi_antonelli.png', aliases: ['kimi_antonelli'] },
    lindblad: { file: 'lindblad.png', aliases: ['arvid_lindblad'] },
  },
  constructors: {
    audi: { file: 'audi.webp', aliases: [] },
  },
};

test('validateManifest rejects duplicate aliases and unsafe filenames', () => {
  const invalid = structuredClone(manifest);
  invalid.drivers.lindblad.aliases.push('kimi_antonelli');
  invalid.constructors.audi.file = '../audi.webp';

  const errors = validateManifest(invalid);
  assert.ok(errors.some((error) => error.includes('Duplicate driver ID or alias')));
  assert.ok(errors.some((error) => error.includes('Unsafe media filename')));
});

test('buildMediaIndex resolves aliases', () => {
  const index = buildMediaIndex(manifest.drivers);
  assert.equal(index.get('kimi_antonelli'), 'antonelli');
  assert.equal(index.get('arvid_lindblad'), 'lindblad');
});

test('detectImageFormat identifies supported binary signatures', () => {
  assert.equal(detectImageFormat(Buffer.from('89504e470d0a1a0a', 'hex')), 'png');
  assert.equal(detectImageFormat(Buffer.from('524946460000000057454250', 'hex')), 'webp');
  assert.equal(detectImageFormat(Buffer.from('000000206674797061766966', 'hex')), 'avif');
  assert.equal(detectImageFormat(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>')), 'svg');
});

test('auditLocalMedia reports missing and duplicate driver assets', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'f1-media-test-'));
  await mkdir(path.join(root, 'images', 'drivers'), { recursive: true });
  await mkdir(path.join(root, 'images', 'constructors'), { recursive: true });
  const duplicate = Buffer.alloc(1024, 7);
  Buffer.from('89504e470d0a1a0a', 'hex').copy(duplicate);
  await writeFile(path.join(root, 'images', 'drivers', 'kimi_antonelli.png'), duplicate);
  await writeFile(path.join(root, 'images', 'drivers', 'lindblad.png'), duplicate);
  await writeFile(path.join(root, 'images', 'constructors', 'audi.webp'), duplicate);

  const errors = await auditLocalMedia(manifest, root);
  assert.ok(errors.some((error) => error.includes('format does not match')));
  assert.ok(errors.some((error) => error.includes('Duplicate driver assets')));
});

test('findRosterGaps exposes unknown future IDs', () => {
  const gaps = findRosterGaps(manifest, {
    driverIds: ['antonelli', 'future_driver'],
    constructorIds: ['audi', 'future_team'],
  });

  assert.deepEqual(gaps, {
    drivers: ['future_driver'],
    constructors: ['future_team'],
  });
});

const rosterPayload = {
  MRData: { total: '1', offset: '0', StandingsTable: { season: '2026', StandingsLists: [{
    season: '2026', DriverStandings: [{ Driver: { driverId: 'future_driver' }, Constructors: [{ constructorId: 'mercedes' }] }],
  }] } },
};

test('roster requires a complete single standings list and recognizes an explicit empty season', () => {
  assert.deepEqual(readStandingsRoster(rosterPayload), { driverIds: ['future_driver'], constructorIds: ['mercedes'] });
  const invalid = structuredClone(rosterPayload);
  invalid.MRData.total = '2';
  assert.throws(() => readStandingsRoster(invalid), /Incomplete/);
  invalid.MRData.total = '1';
  invalid.MRData.StandingsTable.StandingsLists[0].DriverStandings[0].Constructors = [];
  assert.throws(() => readStandingsRoster(invalid), /Invalid driver or constructor/);
  assert.throws(() => readStandingsRoster({}), /Invalid Jolpica/);
  assert.equal(readStandingsRoster({
    MRData: { total: '0', offset: '0', StandingsTable: { season: '2026', StandingsLists: [] } },
  }), null);
});

test('the scheduled roster CLI summarizes findings while the manual audit and invalid responses fail', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'f1-roster-test-'));
  try {
    const summary = path.join(directory, 'summary');
    const script = fileURLToPath(new URL('./sync-f1-media.mjs', import.meta.url));
    const run = (payload, args) => {
      const fixture = `globalThis.fetch = async (url, init) => {
        if (url.searchParams.get('limit') !== '100' || !/^FormularOneWeb\\/\\d/.test(init.headers.get('user-agent'))) {
          return new Response('', { status: 403 });
        }
        return Response.json(${JSON.stringify(payload)});
      };`;
      const source = `data:text/javascript,${encodeURIComponent(fixture)}`;
      return spawnSync(process.execPath, ['--import', source, script, '--discover-only', ...args], {
        env: { ...process.env, GITHUB_STEP_SUMMARY: summary }, encoding: 'utf8', timeout: 10000,
      });
    };
    const scheduled = run(rosterPayload, ['--report-only']);
    assert.equal(scheduled.status, 0, scheduled.stdout + scheduled.stderr);
    assert.match(scheduled.stdout, /::warning .*Unknown drivers: future_driver/);
    assert.match(await readFile(summary, 'utf8'), /Unknown drivers: future_driver/);
    const manual = run(rosterPayload, []);
    assert.equal(manual.status, 1);
    assert.match(manual.stderr, /Unknown drivers: future_driver/);
    const broken = run({}, ['--report-only']);
    assert.equal(broken.status, 1);
    assert.match(broken.stderr, /Invalid Jolpica standings response/);
  } finally { await rm(directory, { recursive: true, force: true }); }
});
