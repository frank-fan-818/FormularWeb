import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { loadCompleteSessions, publishSessions, nextHealth, providerDelayAlert } from './fastf1-publication.mjs';
import { importIndependently } from './fastf1-session-import.ts';
import { parse } from 'yaml';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';

function gitBash() {
  if (process.platform !== 'win32') return 'bash';
  const git = execFileSync('where.exe', ['git.exe'], { encoding: 'utf8' }).trim().split(/\r?\n/)[0];
  let directory = path.dirname(git);
  // Git is exposed through cmd/, bin/ or mingw64/bin/, depending on the shell.
  for (let level = 0; level < 3; level++, directory = path.dirname(directory)) {
    for (const relative of ['bin/bash.exe', 'usr/bin/bash.exe']) {
      const candidate = path.join(directory, relative);
      if (existsSync(candidate)) return candidate;
    }
  }
  throw new Error('Git for Windows Bash was not found beside the active Git installation');
}

const qualifying = { season: '2026', round: '13', session: 'Q', generatedAt: '2026-09-06T12:00:00Z',
  sessionResults: [{}], lapTimeSeries: [{}], tyreStrategies: [{}], qualifyingAnalysis: { bestLaps: [{}] } };

test('private replay publication checks identity and timing without republishing analytics', async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'race-replay-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const dir = path.join(root, '2024/1');
  await mkdir(dir, { recursive: true });
  const identity = { season:'2024', round:'1', session:'R' };
  const car = {
    id:'AAA', name:'A', team:'Ferrari', grid:1, end:[1], finish:1, retired:false, dns:false,
    pit:[], tyres:[], feed:[[0,1,null,null]], lapTimes:[1], samples:Buffer.alloc(40).toString('base64'),
  };
  const replay = { ...identity, version:1, cars:[car,{...car,id:'BBB'}], step:0.25, duration:1, flags:[],
    laps:[1], track:Array.from({ length:20 }, (_,i)=>[i,i]), pit:[], turns:[] };
  await writeFile(path.join(dir,'R.json'), JSON.stringify({...identity,sessionResults:[{driver:'AAA',position:1,laps:1}]}));
  const select = () => loadCompleteSessions(root, '2024', '1', true);
  await writeFile(path.join(dir,'R-replay.json'),JSON.stringify(replay));
  assert.deepEqual((await select()).sessions[0].files.map(f=>f.key),['2024/1/R-replay.json']);
  assert.equal((await loadCompleteSessions(root,'2024','1')).sessions.length,0);
  await writeFile(path.join(dir,'R-replay.json'),JSON.stringify({...replay,round:'2'}));
  assert.equal((await select()).rejected.length,1);
});

test('a rejected database row does not stop other session imports', async () => {
  const seen = [];
  const result = await importIndependently([{ season: 2026, round: 13, session: 'R' }, { season: 2026, round: 13, session: 'Q' }], async (row) => {
    seen.push(row.session);
    if (row.session === 'R') throw { code: '23514' };
  });
  assert.deepEqual(seen, ['R', 'Q']);
  assert.equal(result.imported, 1);
  assert.deepEqual(result.failed, [{ key: '2026/13/R', code: '23514', status: null, transient: false, attempts: 1 }]);
});

test('publication selects complete sessions in scope and rejects an incomplete race pair', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'fastf1-publish-'));
  try {
    await mkdir(path.join(root, '2026/13'), { recursive: true });
    await mkdir(path.join(root, '2026/14'), { recursive: true });
    await writeFile(path.join(root, '2026/13/Q.json'), JSON.stringify(qualifying));
    await writeFile(path.join(root, '2026/13/R.json'), JSON.stringify({ ...qualifying, session: 'R', weather: { points: [{}] } }));
    await writeFile(path.join(root, '2026/13/R-telemetry.json'), JSON.stringify({ season: '2026', round: '99', session: 'R', telemetry: { drivers: [{}] } }));
    await writeFile(path.join(root, '2026/14/Q.json'), JSON.stringify({ ...qualifying, round: '14' }));
    const selected = await loadCompleteSessions(root, '2026', '13');
    assert.equal(selected.sessions.length, 1);
    assert.equal(selected.sessions[0].files[0].key, '2026/13/Q.json');
    assert.equal(selected.rejected.length, 1);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('one failed upload does not prevent other complete sessions from publishing', async () => {
  const calls = [];
  const result = await publishSessions([
    { key: '2026/13/Q', files: [{ key: 'bad' }] },
    { key: '2026/14/Q', files: [{ key: 'good' }] },
  ], async (file) => { calls.push(file.key); if (file.key === 'bad') throw new Error('HTTP 503'); });
  assert.deepEqual(calls, ['bad', 'good']);
  assert.equal(result.failed.length, 1);
  assert.deepEqual(result.published, ['2026/14/Q']);
});

test('health preserves last success, counts consecutive failures and resets on recovery', () => {
  const manifest = { rounds: [{ round: 13, sessions: [{ session: 'Q', eligible: true, complete: false,
    scheduledStart: '2026-09-05T14:00:00Z' }] }] };
  const report = { results: [{ round: 13, session: 'Q', status: 'failed', diagnostic: { category: 'fetch_error' } }] };
  const first = nextHealth({}, manifest, report, '2026-09-13T12:00:00Z');
  const second = nextHealth(first, manifest, report, '2026-09-13T15:00:00Z');
  assert.equal(second.sessions['13/Q'].consecutiveFailures, 2);
  assert.equal(second.sessions['13/Q'].missingSince, '2026-09-05T14:00:00Z');
  manifest.rounds[0].sessions[0].complete = true;
  manifest.rounds[0].sessions[0].generatedAt = '2026-09-13T16:00:00Z';
  const recovered = nextHealth(second, manifest, { results: [] }, '2026-09-13T18:00:00Z');
  assert.equal(recovered.sessions['13/Q'].consecutiveFailures, 0);
  assert.equal(recovered.sessions['13/Q'].lastSuccess, '2026-09-13T16:00:00Z');
  const again = nextHealth(recovered, { rounds: [{ round: 13, sessions: [{ session: 'Q', eligible: true, complete: false }] }] }, report, '2026-09-13T21:00:00Z');
  assert.equal(again.sessions['13/Q'].lastSuccess, '2026-09-13T16:00:00Z');
});

test('fresh provider pending state replaces an earlier failure in the same scope', () => {
  const manifest = { rounds: [{ round: 22, sessions: [{ session: 'R', eligible: false, complete: false }] }] };
  const prior = { sessions: { '22/R': { category: 'fetch_error', consecutiveFailures: 2, lastSuccess: null } } };
  const result = { results: [{ round: 22, session: 'R', status: 'pending', diagnostic: { category: 'archive_pending' } }] };
  const health = nextHealth(prior, manifest, result, '2026-11-30T05:00:00Z');
  assert.equal(health.sessions['22/R'].category, 'archive_pending');
  assert.equal(health.sessions['22/R'].complete, false);
  assert.equal(health.sessions['22/R'].consecutiveFailures, 0);
});

test('removed sessions stop failing a valid scheduled calendar, while a failed calendar preserves history', () => {
  const previous = { sessions: { '22/R': { consecutiveFailures: 3 } } };
  const now = '2026-11-30T05:00:00Z';
  assert.deepEqual(nextHealth(previous, { rounds: [] }, {}, now).sessions, previous.sessions);
  assert.deepEqual(nextHealth(previous, { generatedAt: now, rounds: [] }, {}, now).sessions, {});
});

test('the same confirmed overdue provider gap alerts once per day while newly affected sessions alert immediately', () => {
  const manifest = { rounds: [{ round: 21, sessions: [{ session: 'FP1', eligible: true, complete: false }] }] };
  const report = { results: [{ round: 21, session: 'FP1', status: 'failed', diagnostic: { category: 'provider_incomplete' } }] };
  const steps = { restore: 'success', export: 'failure', verify: 'failure', database: 'success', storage: 'success' };
  let previous = {};
  function run(now) {
    const health = nextHealth(previous, manifest, report, now);
    const result = providerDelayAlert(previous, health, manifest, report, steps, now);
    previous = health;
    return result;
  }

  assert.equal(run('2026-11-29T03:00:00Z'), 'alert');
  assert.equal(run('2026-11-29T06:00:00Z'), 'repeat');
  assert.equal(previous.sessions['21/FP1'].consecutiveFailures, 2);
  assert.equal(run('2026-11-30T02:59:59Z'), 'repeat');
  assert.equal(run('2026-11-30T03:00:00Z'), 'alert');
  manifest.rounds[0].sessions.push({ session: 'FP2', eligible: true, complete: false });
  assert.equal(run('2026-11-30T04:00:00Z'), null, 'an unreported missing session must fail closed');
  report.results.push({ round: 21, session: 'FP2', status: 'failed', diagnostic: { category: 'archive_pending' } });
  assert.equal(run('2026-11-30T05:00:00Z'), 'alert');
  assert.equal(run('2026-11-30T06:00:00Z'), 'repeat');
  steps.storage = 'failure';
  assert.equal(run('2026-11-30T07:00:00Z'), null, 'publication failures are never deduplicated');
  steps.storage = 'success';
  report.results[0].diagnostic.category = 'exporter_error';
  assert.equal(run('2026-11-30T08:00:00Z'), null, 'a parser error is a new actionable failure');
});

test('workflow publishes healthy sessions before strict verification and never masks failed steps', async () => {
  const workflow = parse(await readFile(new URL('../.github/workflows/refresh-fastf1-analytics.yml', import.meta.url), 'utf8'));
  const steps = workflow.jobs.refresh.steps;
  const index = (id) => steps.findIndex((s) => s.id === id);
  assert.ok(index('restore') < index('export'));
  assert.ok(index('database') < index('verify'));
  assert.ok(index('storage') < index('verify'));
  assert.ok(index('verify') < index('health'));
  for (const id of ['restore', 'export', 'database', 'storage', 'verify']) {
    assert.equal(steps[index('health')].env[`FASTF1_${id.toUpperCase()}_OUTCOME`], '${{ steps.' + id + '.outcome }}');
  }
  assert.ok(steps.find(s => s.name === 'Upload sanitized diagnostics').with.path.includes('/database-report.json'));
  const final = steps.find(s => s.name === 'Reject unresolved pipeline failures');
  for (const id of ['restore', 'export', 'database', 'storage', 'health', 'verify']) {
    assert.ok(final.if.includes(`steps.${id}.outcome == 'failure'`));
  }
  for (const id of ['restore', 'export', 'database', 'storage', 'health', 'verify']) {
    assert.ok(steps[index(id)].run.includes('"$ROUND"'));
    assert.ok(steps[index(id)].run.includes('"$FASTF1_ROOT"'));
  }
});

test('runner failover repeats the full verified pipeline and fails closed when neither attempt passes', async () => {
  const workflow = parse(await readFile(new URL('../.github/workflows/refresh-fastf1-analytics.yml', import.meta.url), 'utf8'));
  const { refresh, recovery, result } = workflow.jobs;
  assert.equal(refresh['continue-on-error'], true);
  assert.equal(recovery['continue-on-error'], true);
  assert.equal(recovery.needs, 'refresh');
  assert.match(recovery.if, /!cancelled\(\)/);
  assert.match(recovery.if, /needs.refresh.outputs.passed != 'true'/);
  assert.match(recovery.if, /data_source.*== 'fastf1'/);
  assert.deepEqual(recovery.steps, refresh.steps);
  assert.match(refresh['runs-on'], /== 'fastf1'.*&&.*fastf1-collector.*\|\| 'ubuntu-24.04'/);
  assert.equal(recovery['runs-on'], 'fastf1-collector');
  const checkout = refresh.steps.find(s => s.uses?.startsWith('actions/checkout@'));
  assert.equal(checkout.with.ref, '${{ github.sha }}');
  assert.equal(checkout.env.GIT_CONFIG_COUNT, '1');
  assert.equal(checkout.env.GIT_CONFIG_KEY_0, 'http.https://github.com.proxy');
  assert.equal(checkout.env.GIT_CONFIG_VALUE_0, '');
  assert.match(refresh.outputs.passed, /steps.result.outputs.passed/);
  assert.match(refresh.outputs.repeated_provider_delays, /steps.result.outputs.repeated_provider_delays/);
  assert.equal(refresh.steps.at(-1).if, '${{ always() }}');
  assert.match(refresh.steps.at(-1).env.PASSED, /job.status == 'success'/);
  assert.match(refresh.steps.find(s => s.name === 'Upload sanitized diagnostics').with.name, /github.job/);
  assert.deepEqual(result.needs, ['refresh', 'recovery']);
  assert.equal(result.if, '${{ !cancelled() }}');
  assert.equal(result['continue-on-error'], undefined);
  assert.match(result.steps[0].run, /PRIMARY_PASSED.*!= "true".*RECOVERY_PASSED.*!= "true"/);
  assert.match(result.steps[0].run, /exit 1/);
  assert.match(result.steps[0].env.REPEATED_PROVIDER_DELAYS, /needs.refresh.outputs.repeated_provider_delays/);
});

test('workflow shell executes a script from a runner path containing spaces', async () => {
  const workflow = parse(await readFile(new URL('../.github/workflows/refresh-fastf1-analytics.yml', import.meta.url), 'utf8'));
  const bash = gitBash();
  const root = await mkdtemp(path.join(tmpdir(), 'fastf1 shell '));
  try {
    const script = path.join(root, 'step with spaces.sh');
    await writeFile(script, 'printf "script-path-ok"\n');
    for (const job of Object.values(workflow.jobs)) {
      for (const step of job.steps.filter(s => s.run)) {
        const shell = step.shell || job.defaults?.run?.shell || workflow.defaults.run.shell;
        // Reproduce the runner's raw {0} substitution in its shell template.
        const template = shell === 'bash' ? 'bash --noprofile --norc -e -o pipefail {0}' : shell;
        const command = `"${bash.replaceAll('\\', '/')}"` + template.slice(4).replace('{0}', script.replaceAll('\\', '/'));
        const result = spawnSync(bash, ['-c', command], { encoding: 'utf8' });
        assert.equal(result.status, 0, `${step.name}: ${result.stderr}`);
        assert.equal(result.stdout, 'script-path-ok');
      }
    }
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('the actual final gate rejects exhausted recovery, missing outputs and non-boolean success', async () => {
  const workflow = parse(await readFile(new URL('../.github/workflows/refresh-fastf1-analytics.yml', import.meta.url), 'utf8'));
  // Git for Windows supplies bash; do not accidentally invoke the WSL launcher.
  const bash = gitBash();
  const root = await mkdtemp(path.join(tmpdir(), 'fastf1-gate-'));
  try {
    for (const [primary, recovery, expected] of [
      ['true', '', 0], ['false', 'true', 0], ['', 'true', 0],
      ['false', 'false', 1], ['', '', 1], ['TRUE', 'success', 1], ['false', 'skipped', 1],
    ]) {
      const result = spawnSync(bash, ['--noprofile', '--norc', '-e', '-c', workflow.jobs.result.steps[0].run], {
        encoding: 'utf8',
        env: { ...process.env, PRIMARY_PASSED: primary, RECOVERY_PASSED: recovery,
          GITHUB_STEP_SUMMARY: path.join(root, 'summary').replaceAll('\\', '/') },
      });
      assert.equal(result.status, expected, `${primary}/${recovery}: ${result.error || result.stderr}`);
    }
  } finally { await rm(root, { recursive: true, force: true }); }
});
