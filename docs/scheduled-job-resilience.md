# Scheduled data job recovery

## November 2026 failure investigation

The 250 most recent GitHub Actions runs inspected on November 30 contained 53
FastF1 failures in 53 runs, 15 prediction refresh failures in 19, 12 prediction
publication failures in 65, 19 FIA refresh failures in 64, 14 production health
failures in 40, and two roster audit failures in two. Scheduled samples were
attributed to the repository owner. GitHub can send a notification for each
failed run, so a single persistent dependency failure can generate several
messages as independent schedules keep running.

- FastF1 runs [46292688899](https://github.com/frank-fan-818/FormularWeb/actions/runs/46292688899)
  and [46329482239](https://github.com/frank-fan-818/FormularWeb/actions/runs/46329482239)
  show Windows checkout failing against an unavailable loopback proxy. Run
  [46239409216](https://github.com/frank-fan-818/FormularWeb/actions/runs/46239409216)
  also shows missing files on the legacy timing mirror for several rounds.
- Prediction runs [46283062750](https://github.com/frank-fan-818/FormularWeb/actions/runs/46283062750)
  and [44918873290](https://github.com/frank-fan-818/FormularWeb/actions/runs/44918873290),
  FIA run [46334160292](https://github.com/frank-fan-818/FormularWeb/actions/runs/46334160292),
  and roster audit [45180416385](https://github.com/frank-fan-818/FormularWeb/actions/runs/45180416385)
  show upstream HTTP rejections. An uncached Jolpica read returned 403 with the
  default Node identity and 200 with an identified client. Prediction also hit a
  429 while collecting concurrent paginated inputs. Scheduled callers identify
  the project explicitly and prediction requests are paced. [Jolpica request guidance](https://github.com/jolpica/jolpica-f1/blob/main/docs/README.md#custom-user-agent)
- In health run [46307684157](https://github.com/frank-fan-818/FormularWeb/actions/runs/46307684157),
  the release checks passed and the season proxy failed. A direct production
  probe verified HTTP 403 served from the Vercel cache. The proxy identifies its
  upstream requests and lets Vercel honor Jolpica's own cache directives. The
  health summary records the HTTP status and still requires valid season data.
  [Vercel transform rules](https://vercel.com/docs/project-configuration/vercel-json#routes)

After this change reaches the default branch and production, verify the scheduled
workflow summaries and run the production probe against the released origin.
Review FastF1 per-session evidence after the next race and confirm deferred
sessions publish when the providers have data.

## Calendar and storage retries

Prediction and FIA race-window checks request the season calendar with a 30-second
timeout and up to four attempts, waiting 5, 15 and 30 seconds between transient
failures. HTTP 408, 429, 5xx and network/timeouts are retryable; authentication,
schema and input failures remain errors.

Each workflow saves validated live calendars using a pinned GitHub cache action.
After exhausted transient failures, a same-season calendar fetched within the last
24 hours can be used. A cache fallback never refreshes its timestamp or saves a new
cache entry. Future timestamps, malformed data, incomplete responses and old caches
are rejected. Run summaries record the source, original fetch time and eligibility;
fallback also emits a warning. The first run has no fallback until a live fetch
succeeds. Cache eviction or sustained outages still produce a failed run.

The calendar determines when work is due. FIA uses the same validated calendar to
identify races and independently validates each official FIA document before
publishing. Prediction publication still validates its live results and entries.
Manual prediction dispatch and explicit FIA rounds bypass the date window after
input validation. Race dates may change within the fallback window. The next
successful live fetch replaces the calendar.

FastF1 private storage listing, downloads and explicitly upserting uploads retry
transient failures with the same bounded backoff. Permission errors are not retried.
Snapshot completeness and read-back verification are unchanged, and exhausted
failures still reach the existing health report and failing-job checks. This reduces
unnecessary upstream refetching after a temporary snapshot-store outage; it cannot
remove an upstream 403 or recover data that has never been successfully cached.

Run `npm run workflows:verify` for outage, cache, boundary, CLI and storage tests.

## FastF1 database recovery (0.20.5)

Run 35820302554 exported/verified all 70 eligible sessions and published them to
Storage, but imported only 69 database rows: `2026/1/FP2` failed once with the
generic `database_error`. The old importer discarded the HTTP status and had no
retry. The same revision's next three scheduled runs succeeded; the old diagnostic
does not establish which transport/server error caused that individual failure.

Database upserts now retry the identical row on transport failures (including the
Supabase SDK's status 0), HTTP 408/429/5xx, and transient PostgreSQL errors. There
are at most four attempts, separated by 5/15/30 seconds, with a fresh 60-second
timeout per attempt and a ten-minute total import budget. Requests use the smaller
remaining timeout; unattempted rows are reported as `runtime_budget` instead of
exhausting the whole job before diagnostics. Conflict keys remain `season,round,session`, so an ambiguous
response followed by a retry cannot create duplicate rows. Permission, schema and
constraint errors still fail, and other complete sessions continue importing.

Each season import writes `database-report.json`, including empty imports and
fatal input failures. Reports contain counts, session keys, safe codes, HTTP
statuses, attempts and recovered sessions, without raw upstream errors. The
health summary shows database failures separately from snapshot completeness and
includes restore/export/database/storage/verify step outcomes. Verification runs
before health reporting; missing import reports and unresolved failures still
fail the job. Diagnostics include the database report for future investigations.

Offline tests use the real Supabase SDK and importer CLI with controlled network,
503 and 403 responses, and verify both recovery and failure summaries. They run
in pull-request workflow checks and in the scheduled FastF1 automation checks.

## FIA publication lifecycle (0.20.4)

The five-day pre-race polling window can begin before the FIA adds the event to
its document selector. A missing event in a recognizable directory is now
`awaiting_event`; an event without a PDF is `awaiting_publication`. Public FIA
403/404 responses, maintenance pages and exhausted transient requests are
`source_deferred` before the race starts. These are polling outcomes, not
successful data publications. Existing snapshots remain untouched and the next
scheduled run retries. Each run writes `artifacts/fia-refresh/run-report.json`
and a GitHub summary, including runs with no published document.

The race start is the deadline: missing/unavailable documents at or after that
time fail. Explicit round repairs also fail immediately when unavailable, even
before the race. Unrecognized page structure, invalid PDFs and database failures
always remain errors. The policy applies only to public FIA sources; database
403/authentication errors are never treated as public-source deferrals.

Offline CLI tests reproduce the missing Azerbaijan option and public-source 403,
and verify deferred outcomes do not write to the database. They also verify the
deadline, malformed-page and explicit-repair failure paths. This fixes recurring
pre-publication failures without disabling the workflow or its notifications.
