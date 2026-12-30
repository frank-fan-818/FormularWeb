import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { parseReplaySnapshot } from '../src/types/raceReplay.ts';
import { isCompleteFastF1Payload, hasCompleteSplitTelemetry } from './fastf1-payload-completeness.ts';
import { findIncompleteEligibleSessions } from './fastf1-manifest-policy.mjs';

export async function loadCompleteSessions(root, season, round, replayOnly = false) {
  const sessions = [];
  const rejected = [];
  async function entries(directory) {
    try { return await readdir(directory, { withFileTypes: true }); }
    catch (error) { if (error.code === 'ENOENT') return []; throw error; }
  }
  const years = season ? [String(season)] : (await entries(root)).filter((e) => e.isDirectory() && /^\d{4}$/.test(e.name)).map((e) => e.name);
  for (const year of years) {
    for (const entry of await entries(path.join(root, year))) {
      if (entry.isSymbolicLink()) throw new Error('Symlink in private export tree');
      if (!entry.isDirectory() || !/^[1-9]\d*$/.test(entry.name) || (round && entry.name !== String(round))) continue;
      const directory = path.join(root, year, entry.name);
      const names = await entries(directory);
      if (names.some((e) => e.isSymbolicLink())) throw new Error('Symlink in private export tree');
      for (const name of names.filter((e) => e.isFile() && /^(R|Q|S|SQ|SS|FP[123])\.json$/.test(e.name))) {
        const code = name.name.replace('.json', '');
        if (replayOnly && (code !== 'R' || !names.some(e => e.name === 'R-replay.json' && e.isFile()))) continue;
        const key = `${year}/${entry.name}/${code}`;
        try {
          const expected = { season: year, round: entry.name, session: code };
          const bytes = await readFile(path.join(directory, name.name));
          const payload = JSON.parse(bytes);
          if (replayOnly) {
            const replay = await readFile(path.join(directory, 'R-replay.json'));
            if (replay.length > 10485760) throw new Error('Replay too large');
            const parsed = parseReplaySnapshot(JSON.parse(replay), year, entry.name);
            const winner = payload.sessionResults.find(r => Number(r.position) === 1);
            // Replay files contain their own position and car samples. Never publish
            // the analytics snapshot or depend on its separate fastest-lap telemetry.
            if (String(payload.season) !== year || String(payload.round) !== entry.name || payload.session !== 'R'
                || !winner || Number(winner.laps) !== parsed.laps.length
                || !parsed.cars.some(car => car.id === winner.driver && car.end.length === parsed.laps.length)) {
              throw new Error('Replay classification mismatch');
            }
            sessions.push({ key: key + '-replay', files: [{ key: key + '-replay.json', bytes: replay }] });
            continue;
          }
          const files = [];
          let splitComplete = false;
          if (code === 'R' && names.some((e) => e.name === 'R-telemetry.json')) {
            const telemetry = await readFile(path.join(directory, 'R-telemetry.json'));
            const split = JSON.parse(telemetry);
            splitComplete = hasCompleteSplitTelemetry(split, expected);
            if (!splitComplete) throw new Error('Invalid split telemetry');
            files.push({ key: `${key}-telemetry.json`, bytes: telemetry });
          }
          if (!isCompleteFastF1Payload(payload, expected, splitComplete)) throw new Error('Incomplete snapshot');
          files.push({ key: `${key}.json`, bytes });
          sessions.push({ key, files });
        } catch (error) {
          if (error.code && error.code !== 'ENOENT') throw error;
          rejected.push({ key, reason: 'Snapshot failed parsing, identity or completeness checks' });
        }
      }
    }
  }
  return { sessions, rejected };
}

export async function publishSessions(sessions, upload) {
  const published = [];
  const failed = [];
  for (const session of sessions) {
    try {
      for (const file of session.files) await upload(file);
      published.push(session.key);
    } catch (error) {
      failed.push({ key: session.key, reason: error.message });
    }
  }
  return { published, failed };
}

export function nextHealth(previous, manifest, report, now) {
  const sessions = manifest.generatedAt ? {} : { ...previous.sessions };
  for (const race of manifest.rounds || []) {
    for (const session of race.sessions || []) {
      const key = `${race.round}/${session.session}`;
      const last = previous.sessions?.[key] || {};
      const result = (report.results || []).find((r) => Number(r.round) === Number(race.round) && r.session === session.session);
      const pending = !session.eligible && result?.status === 'pending';
      if (!session.eligible && !pending) continue;
      const failed = !pending && (!session.complete || result?.status === 'failed');
      sessions[key] = {
        complete: session.complete, lastChecked: now,
        category: failed || pending ? result?.diagnostic?.category || 'missing_snapshot' : 'complete',
        consecutiveFailures: failed ? (last.consecutiveFailures || 0) + 1 : 0,
        missingSince: failed ? last.missingSince || session.scheduledStart || now : null,
        lastSuccess: failed || pending ? last.lastSuccess || null : session.generatedAt || last.lastSuccess || now,
      };
      if (failed && last.category === sessions[key].category && last.lastAlertAt) {
        sessions[key].lastAlertAt = last.lastAlertAt;
      }
    }
  }
  return { updatedAt: now, sessions };
}

// The exporter and manifest must agree on the exact known data gaps. Any other
// failure defaults to the normal failing workflow and notification.
export function providerDelayAlert(previous, health, manifest, report, steps, now) {
  if (steps.export !== 'failure' || steps.verify !== 'failure'
    || [steps.restore, steps.database, steps.storage].some(outcome => outcome !== 'success')) return null;
  const categories = new Set(['archive_pending', 'openf1_pending', 'provider_incomplete']);
  const incomplete = new Set(findIncompleteEligibleSessions(manifest).map(session => `${session.round}/${session.session}`));
  const failures = (report.results || []).filter(result => result.status === 'failed');
  if (!incomplete.size || failures.length !== incomplete.size) return null;
  for (const failure of failures) {
    const key = `${failure.round}/${failure.session}`;
    if (!categories.has(failure.diagnostic?.category) || !incomplete.delete(key)) return null;
  }

  const checkedAt = Date.parse(now);
  const due = failures.map(failure => `${failure.round}/${failure.session}`).filter(key => {
    const last = previous.sessions?.[key];
    const alertedAt = Date.parse(last?.lastAlertAt);
    return last?.category !== health.sessions[key].category
      || !Number.isFinite(alertedAt) || alertedAt > checkedAt || checkedAt - alertedAt >= 86_400_000;
  });
  for (const key of due) health.sessions[key].lastAlertAt = now;
  return due.length ? 'alert' : 'repeat';
}
