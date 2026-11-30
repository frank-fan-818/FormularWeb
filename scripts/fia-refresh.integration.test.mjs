import assert from 'node:assert/strict';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const fixture = new URL('./fixtures/fia-refresh-fetch.mjs', import.meta.url).href;
const refreshCommand = ['--import', import.meta.resolve('tsx'), '--import', fixture,
  fileURLToPath(new URL('./refresh-fia-upgrades.ts', import.meta.url)), '--season', '2026'];

for (const [scenario, expected, status, extra] of [
  ['missing-event', 'awaiting_event', 0, []],
  ['no-pdf', 'awaiting_publication', 0, []],
  ['403', 'source_deferred', 0, []],
  ['maintenance', 'source_deferred', 0, []],
  ['overdue', 'run_failed', 1, []],
  ['broken', 'run_failed', 1, []],
  ['missing-event', 'run_failed', 1, ['--round', '15']],
]) {
  test(`FIA CLI ${scenario} ${extra.join(' ')} reports ${expected}`, async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), 'fia-refresh-'));
    try {
      const result = spawnSync(process.execPath, [...refreshCommand, ...extra], {
        cwd: directory, encoding: 'utf8', timeout: 30000,
        env: { ...process.env, FIA_TEST_SCENARIO: scenario, GITHUB_STEP_SUMMARY: '', SUPABASE_URL: 'https://example.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'test-only-key' },
      });
      assert.equal(result.status, status, result.stdout + result.stderr);
      const report = JSON.parse(await readFile(path.join(directory, 'artifacts/fia-refresh/run-report.json'), 'utf8'));
      assert.ok(report.outcomes.some(row => row.event === expected), JSON.stringify(report));
      assert.equal(report.outcomes.some(row => row.event === 'published'), false);
    } finally { await rm(directory, { recursive: true, force: true }); }
  });
}

test('FIA refresh reuses the validated race window calendar without a second upstream request', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'fia-calendar-handoff-'));
  try {
    const output = path.join(directory, 'window-output');
    const env = { ...process.env, FIA_TEST_SCENARIO: 'missing-event', EVENT_NAME: 'schedule',
      REQUESTED_SEASON: '2026', REQUESTED_ROUND: '', GITHUB_OUTPUT: output, GITHUB_STEP_SUMMARY: '' };
    const gate = spawnSync(process.execPath, ['--import', fixture,
      fileURLToPath(new URL('./race-window.mjs', import.meta.url)), 'fia'], { cwd: directory, env, encoding: 'utf8' });
    assert.equal(gate.status, 0, gate.stdout + gate.stderr);
    const values = Object.fromEntries((await readFile(output, 'utf8')).trim().split('\n').map(line => line.split('=')));
    assert.equal(values.eligible, 'true');
    assert.equal(values.source, 'live');

    const result = spawnSync(process.execPath, [...refreshCommand, '--calendar', values.calendar, '--dry-run'], {
      cwd: directory, env: { ...env, FIA_TEST_CALENDAR_HANDOFF: '1' }, encoding: 'utf8', timeout: 30000,
    });
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.match(result.stdout, /awaiting_event/);
  } finally { await rm(directory, { recursive: true, force: true }); }
});
