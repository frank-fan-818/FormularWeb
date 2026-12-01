# Prediction automation reliability

The 2026-11-30 investigation found that Jolpica returned HTTP 403 to GitHub runners using Node's default User-Agent. Cached responses sometimes succeeded, while uncached schedule, results and qualifying requests could fail. Observation capture also exhausted retries on HTTP 429 from concurrent page requests. Synchronization, publication and capture now send the project's versioned User-Agent and share request pacing within each process. Page retries respect the upstream Retry-After value up to two minutes. Required input and publication failures still surface in Actions. [Jolpica's User-Agent requirement](https://github.com/jolpica/jolpica-f1/discussions/386) · [Jolpica rate limits](https://github.com/jolpica/jolpica-f1/blob/main/docs/rate_limits.md)

2026-10-18 second-round update: shared recent/circuit inputs, optional timestamped roster/grid observations and conservative model selection are implemented. See [second-round experiments and active-model decision](qa/2026-10-18-prediction-second-round.md). The tested challenger was not promoted because its 2026 winner-ranking metrics regressed.

2026-10-18 update: production now uses shared features and separate phase models. See [first-round results and activation steps](qa/2026-10-18-prediction-first-round.md). The results below describe the earlier publisher and should not be treated as validation of the new model's accuracy.

Validated 2026-09-06, version 0.18.4.

The publisher reads every Jolpica page using the server's effective limit and merges races split across pages. Daily training-data refresh uses the same reader and now checks out `main`.

The scheduled publisher checks eligibility every 15 minutes on every UTC day, including Thursday/Friday qualifying and Saturday races. Publishing is limited to the 72 hours before the next race. It generates a preliminary forecast from the latest completed race field, then uses qualifying entrants when available. GitHub schedules can be delayed; the interval is a requested cadence, not a delivery-time guarantee.

Jolpica page requests retry transient failures. The workflow retries failed publication three times and has a 12-minute timeout. Both prediction workflows share a concurrency group with cancellation disabled, so a refresh cannot interrupt another publisher. A missing candidate field fails the run; it no longer reports a successful skip. Actions step summaries distinguish generated, published, unchanged, skipped and failed outcomes.

A run record without its expected driver candidate rows is repaired on retry. A complete publication with identical inputs remains unchanged. If qualifying temporarily disappears upstream, an already published post-qualifying forecast is preserved instead of being replaced with a preliminary forecast.

Validation:

- Real 2026 schedule audit: all 11 remaining rounds have a selectable future target and 22 candidate feature rows with the current available history. This checks readiness, not future driver changes or forecast accuracy.
- Current Italian GP dry run generates a post-qualifying forecast for 22 drivers.
- Publication tests cover incomplete-write recovery, idempotency and prevention of phase downgrade.
- 333 unit tests, TypeScript/production build, strict lint, workflow checks and secret scan passed.

Operational requirements: merge the changes to `main`, retain valid Supabase workflow secrets and enabled Actions schedules, and inspect failed Actions runs. A permanent upstream outage or unavailable credentials cannot be solved by retries. Changes to future entrants are incorporated when their qualifying results become available; the preliminary roster is an estimate based on the latest completed race.
