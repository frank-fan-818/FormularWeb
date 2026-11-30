# FastF1 refresh reliability

## Data source without F1 TV

The scheduled refresh uses `auto` by default. After restoring complete snapshots, it tries [F1Archive](https://f1archive.org/docs) for each missing session. If the archive is pending, a request fails, or the snapshot lacks required fields, the exporter tries [OpenF1](https://openf1.org/docs/) for the same session. Both historical APIs work without a key. Each complete snapshot carries its provider in `source`, including its matching telemetry file. Database and Storage publication use the existing verification gates.

| Source | Benefit | Trade-off |
| --- | --- | --- |
| F1Archive | One historical API with race, qualifying and practice coverage, including lap telemetry and weather. | Archive timing depends on an independent provider. Confirm downstream use against its [data rights notice](https://f1archive.org/about). |
| OpenF1 | Automatic historical fallback with results, laps, stints, weather and car samples. | Live periods restrict anonymous access. Results and telemetry can fill at different times, and the free API permits 30 requests per minute. |
| FIA timing documents | Official results and useful independent checks for classification and lap times. | Document formats vary and the timing sheets lack the sampled car channels needed for the current race telemetry charts. |

OpenF1 matches the session type and scheduled UTC start, checks elapsed session time, and compares available laps with the published classification before converting the data. Race telemetry must cover the selected fastest laps. FIA timing sheets remain the independent classification check. No fields are copied across the two snapshots.

Scheduled runs allow up to 72 hours from the scheduled start for explicitly unpublished or incomplete archive data when OpenF1 also cannot supply a complete snapshot. The diagnostic summary and persistent health record show pending sessions. The next scheduled run retries them. After 72 hours, an overdue session fails verification and sends the usual failed-run notification. Once the health record captures the alert, the same unresolved provider data gap is retried with a warning and at most one reminder every 24 hours. A newly overdue session or known gap with a changed category can still trigger an immediate alert. This applies only when export diagnostics match every manifest gap and restore, database and Storage publication all succeeded. Manual repairs and other failures continue to fail the run.

In GitHub Actions, select **Refresh post-race FastF1 analytics**, then **Run workflow**. Choose `auto` to use both sources, or select `f1archive` or `openf1` to test a single provider. Specify a season and round to target one event. The repository variable `FASTF1_DATA_SOURCE` can override the scheduled provider. The `fastf1` selection keeps the existing direct exporter for environments with a usable FastF1 data source.

To validate a backfill locally, export to a scratch directory outside tracked data and run the manifest check. These commands do not write to Supabase.

```text
python scripts/export-fastf1-season-data.py --source auto --season 2026 --from-round 18 --to-round 20 --completed-only --output <scratch-dir> --cache <scratch-cache>
node scripts/verify-fastf1-manifest.mjs --season 2026 --input <scratch-dir>
```

## Previous FastF1 incident

The 2026-09-13 run loaded result rosters but failed every timing-source request for six sessions. The old wrapper called any incomplete snapshot `pending` and displayed only the first log line. All six sessions subsequently passed local completeness checks with the same FastF1 3.8.3 version. This proves current data availability, not hosted-runner reachability at the time of failure.

## Processing and publication

1. Restore complete snapshots from the private `fastf1-private` bucket into a unique run/attempt directory. Invalid snapshots are not restored. A restore failure remains a pipeline failure even if other work succeeds.
2. Skip already complete sessions; fetch only missing/incomplete eligible sessions. The eligibility window remains four hours after the scheduled start, not a claim that the session has actually finished.
3. Record the actual GET endpoint, final HTTP status or exception type, every attempt's status and retry count. No headers, response bodies, query strings, URL credentials or exception bodies are retained. Archive session selection uses the round and scheduled time and resolves reused records at the same time by the championship event name. Ambiguous matches fail before accessing the payload.
4. Retry timeouts, connection failures, HTTP 408/429/5xx up to **three total attempts** with exponential delay and jitter. Honor numeric/date `Retry-After`; if it exceeds 30 seconds, stop that request rather than retry early. Each request has connect/read timeouts, each session has a 900-second subprocess budget, and batch exports have a 2400-second budget to leave time for publication and diagnostics. Reports are checkpointed after each session. Request progress is flushed before/after each attempt so killing a timed-out child preserves endpoint evidence. Authentication/403/404 and certificate errors are not retried.
5. Stage exported files and check identity/completeness before replacing previous files. Missing fields with source errors are `fetch_error`; missing fields without observed request errors are `incomplete_snapshot`. A timeout is `session_timeout`; unexpected processing failures are `exporter_error`. None of these mean “not yet published”. Future sessions are excluded by the schedule.
6. Import and publish complete sessions independently. A failed database row or Storage session does not prevent later sessions from being attempted. Uploads are downloaded again and compared byte-for-byte. Every private download uses a fresh SDK cache nonce and disables fetch caching, so restore, health and immediate upload verification request the latest object. Invalid local snapshots never replace remote objects.
7. Run strict season/round completeness verification **after** healthy-session publication. Unresolved infrastructure, configuration, parser or publication errors make the run fail. A scheduled run with previously alerted provider data gaps within the reminder window keeps the failed checks in the health record and warns in the final summary.

The current Storage API uses separate main/telemetry objects, so the two-object update is not a database transaction. Only complete, identity-checked pairs are uploaded, telemetry first; an upload/verification failure is reported and repaired on a later run. A future requirement for atomic concurrent reads would require versioned objects and a reader-visible commit pointer; this change does not silently alter existing reader URLs.

## Health and diagnosis

The Actions summary and 14-day diagnostic artifact include the manifest, export report, publication report and health report. They contain no private lap/telemetry payloads. The private bucket keeps history at `health/<season>/<round-or-all>.json`: per-session consecutive failures, missing-since, last complete snapshot timestamp, last check and consecutive failed pipeline runs. Manual round repairs and full-season runs have separate scopes; a full-season run reconciles a successful manual repair on its next restore.

Check `export-report.json` for `diagnostic.requests` and `missingFields`:

- 403: investigate source restrictions and the trusted runner's route to that source. Repeated retries cannot repair access denial.
- 429: inspect `retryAfterSeconds`; allow the next scheduled run to retry if the delay exceeds the in-run budget.
- Timeout/connection errors/5xx: inspect attempt history and whether the next run recovers.
- 404: inspect the source path and schedule mapping; it is not automatically evidence of unpublished data.
- Successful requests plus missing fields: investigate upstream content and parsing. Do not disable completeness checks.
- Restore/health errors: check bucket existence and service-role access. Missing history is created only after a successful Storage listing; access errors do not reset failure counters.

GitHub's existing failed-workflow notification settings deliver failure notifications. This workflow adds durable evidence and summaries; it does not send new emails or messages or promise out-of-band alerts when GitHub itself does not schedule a run.

## Runner selection and acceptance

F1Archive and OpenF1 run on `ubuntu-24.04` by default. The registered Windows `fastf1-collector` is the default for the explicitly selected `fastf1` source. Both hosted macOS and Ubuntu returned 403 from official timing endpoints and 404 from the mirror during September 29 verification. November 29 logs showed repeated mirror 404 on the collector as well. A separate run failed both collector checkouts due to an unavailable local Git proxy. The checkout now uses the triggering SHA and a checkout-only override for the GitHub Git proxy. [November 29 export run](https://github.com/frank-fan-818/FormularWeb/actions/runs/46239409216) [Collector checkout failure](https://github.com/frank-fan-818/FormularWeb/actions/runs/46292688899)

Each attempt uses a separate export/cache directory, restores only complete private snapshots and applies the publication and health checks. Only the direct `fastf1` provider uses automatic recovery on the supervised collector. A manual run can select `primary_runner=ubuntu-24.04` with that provider to exercise hosted-to-collector recovery. Cancellation skips recovery.

The Windows runner needs Git for Windows Bash and provisioned Node/Python tool caches. All Bash script placeholders are quoted because the runner workspace may contain spaces. Register the runner first, then use `scripts/install-fastf1-runner-startup.ps1 -RunnerRoot <registered-runner-path>` to install the current-user supervisor. It restarts failed listeners and checks a stop marker; it does not guarantee service while the computer is off, disconnected or logged out. Inspect the scheduled task and GitHub runner status before relying on scheduled refreshes. An offline collector can leave jobs queued.

`FASTF1_RUNNER` can override the primary runner for the direct `fastf1` source. Provision Python before acceptance: direct GitHub release downloads timed out on this collector; downloading the same signed official installer through `gh release download` succeeded. See `docs/incidents/2026-09-29-fastf1-postmerge.md` for evidence and limits.

Acceptance requires a real missing-session export, successful database and Storage publication, verified read-back, and a successful full-season reconciliation. Local unit tests alone do not establish this. Import CLI arguments are strict; use direct `node --import tsx scripts/import-fastf1-session-analytics.ts ...` from PowerShell to avoid npm flag forwarding ambiguity.

Local checks (no production writes):

```text
npm run fastf1:automation-test
npm run workflows:verify
node scripts/upload-private-fastf1.mjs --season 2026 --input <local-export-root> --dry-run
npm run fastf1:import-sessions -- --season 2026 --input <local-export-root> --complete-only --dry-run
npm test
npm run build
```

## Local verification for this change

- Workflow verification: 44 tests pass and all six repository workflows validate, including retry fault injection, independent imports/uploads, cache replacement, health recovery, Windows paths and strict final gates.
- Production build and all 384 frontend tests pass. CI on `651606f3` passed lint, type checks, security and Browser QA; its Lighthouse LCP gate failed and requires final CI acceptance (see the incident report). Performance thresholds remain unchanged.
- Real collector run [36734942712](https://github.com/frank-fan-818/FormularWeb/actions/runs/36734942712) recovered the missing round-15 race and completed verified publication through recovery. Direct production read-back passed completeness and confirmed matching database/Storage payloads.
- Fresh single-round run [36821437481](https://github.com/frank-fan-818/FormularWeb/actions/runs/36821437481) and full-season run [36821708324](https://github.com/frank-fan-818/FormularWeb/actions/runs/36821708324) passed on the first attempt. All 75 eligible sessions were imported/published and strictly verified; production health has zero failed sessions and zero consecutive failed runs. See the incident report for provisioning, the preflight import mistake, production evidence and operational limits.
