# DarkFinMo Agent OS — Neon worker prototype (2 December 2026)

## Status

The worker prototype, bounded public-source adapter, redacted lifecycle telemetry, provider rate-limit retry fix and lease-rejection reporting guard are merged into GitHub `main` at `1d57030215642a8f9cfc977a474c66a905e0964f` (PR #138). PR #138 fixes a stale-lease reporting defect: if `fail_agent_os_job` returns `false`, the worker no longer reports HTTP 200 `failed` or emits `job_failed`; it emits the existing redacted `job_lease_lost` event and returns HTTP 409 `lease_not_failed`. The same guard covers oversized result artifacts, and the outer error handler records a rejected failure transition. New regression tests cover task errors and oversized outputs with a rejected failure RPC. The production website release is live on Render deploy `dep-dc7tnfjm8hqs73djjo7g`, built from GitLab mirror commit `2efbc83ae582fa53c79da5028d3aab77dac5a17e`. GitHub main workflow run `46844934767` passed application checks and Node 24 Function packaging. The matching Function ZIP uses esbuild 0.28.2 and has SHA-256 `33284d4901ab7d6dfc0935a315d85d54d4bcbe648c72a4d73103a25427ab64dc`. Neon Function `agentosworker` deployment 7 on isolated child branch `br-autumn-silence-bi9cfjdj` reports **completed** (Node.js 24). It remains uncommissioned and disabled, with no dedicated worker database URL and no trigger; no authenticated schedule delivery or database-backed job has been run. Production has no Function, trigger or worker LOGIN credential.

## Runtime contract

Entry point: `functions/agent-os-worker/index.mjs`. Orchestration: `agent-os/persistent-worker.mjs`.

The handler accepts only `POST /run` and only a valid Neon schedule-trigger delivery authenticated by `parseTriggerDelivery`. It additionally requires the schedule name to match `AGENT_OS_EXPECTED_TRIGGER_NAME` (default `agent-os-worker`).

Before opening a database connection, it requires all of the following:

- `AGENT_OS_WORKER_ENABLED=true`.
- `NEON_BRANCH_ID` exactly matches `AGENT_OS_EXPECTED_BRANCH_ID`.
- `AGENT_OS_WORKER_DATABASE_URL` is present and differs from the injected `DATABASE_URL`.
- `AGENT_OS_EXPECTED_DATABASE_HOST` is an exact hostname pin matching the worker URL; the URL must use TLS (`sslmode=require` or `verify-full`), a Neon hostname and a dedicated login. Owner and NOLOGIN role names are rejected.
- `AGENT_OS_WORKER_ID` is bounded and valid. `AGENT_OS_WORKER_LEASE_SECONDS` must be 30–300 seconds.

The database login must be provisioned separately and be able to `SET ROLE agent_os_worker`, while not being a member of `agent_os_execution_owner` or `neondb_owner`. Runtime checks reject login/effective-role superuser, RLS-bypass, create-database/create-role or schema CREATE rights, plus direct access to queue-control, audit, account, research, forecast and paper-order tables. The handler never falls back to the injected owner connection.

The database singleton slot provides global concurrency of one job. Each invocation claims at most one job, starts it, checks cancellation, renews its lease, executes the task, checks cancellation again, computes the result digest in Postgres and completes through the worker RPC. The worker uses a single pooled client with a maximum pool size of one and resets `SET ROLE` before release.

## Supported work

**Quant Strategist — `finance_calculation`:** uses the existing deterministic finance calculator for user-supplied inputs, with a provenance record and SHA-256-checked result. It does not call an LLM, access market data or make a forecast.

**Data Scout — `finance_research`:** supports bounded collection from a URL explicitly supplied in the task input. The URL must be HTTPS on the built-in official finance-source allowlist (RBI, SEBI, NSE, BSE, SEC, Federal Reserve, ECB, Bank of England, BIS, IMF, World Bank, Treasury, FCA, ESMA or IOSCO). Fetches are capped at 1 MB, text extraction at 16 KB, timeouts at 8 seconds and redirects at two; redirects must stay on the same hostname. The output stores the URL, title, content type, retrieval timestamp and SHA-256 content hash. Its status is `source_collected_not_ai_summarized`; it does **not** call an LLM, independently verify claims, resolve instruments, search multiple providers automatically, create forecasts or recommendations, or execute trades. This is a source-ingestion primitive, not a complete universal research engine.

The Data Scout adapter also accepts a bounded `sourceUrls` bundle of two or three URLs on distinct official hosts. It validates the complete URL list before issuing requests, then retrieves the sources concurrently under the same per-source HTTPS allowlist, 1 MB response, 8-second timeout, and same-host redirect limits. Each stored text excerpt is capped at 6,000 characters; the SHA-256 digest is calculated over the full extracted text before excerpt truncation. The bundle is still marked `source_collected_not_ai_summarized`; it does not reconcile claims, establish agreement, or independently verify facts. The legacy single `sourceUrl` task shape remains supported.

The Data Scout result now also includes a deterministic evidence-triage section. HTML pages may contribute an explicit publication date from recognized publication metadata or a `time[datetime]` element; it is labelled `metadata_extracted_not_independently_verified`, and modification dates are not substituted for publication dates. The reader extracts at most four candidate financial sentences per source when a sentence contains a recognized finance topic and numeric mention. Each candidate retains its text, topic tags, numeric mentions, optional reporting-period text, source URL/title, retrieval timestamp and page-provided publication date. Candidate extraction is lexical triage only. Candidates remain `candidate_unverified`; the engine does not interpret their numeric meaning, prove the statement, reconcile entities/periods, or compare sources. Cross-source agreement and conflicts are explicitly `not_assessed`. The output remains within the worker's existing 32 KB result limit; source excerpts remain capped at 6,000 characters and hashes cover the full extracted source text.



Other review/model tasks and all trading, broker, paper-order, credential, account, admin or production operations are unsupported. Unsupported tasks fail terminally as `source_rejected`; no generic AI output is fabricated.

## Tests and evidence

- `agent-os/persistent-worker.test.mjs` exercises the actual `parseTriggerDelivery` parser, trigger name/path policy, database host/branch pins, owner-role rejection, deterministic calculation, cancellation, lease renewal, result hashing and unsupported-task rejection.
- `scripts/persistent-agent-os-worker.test.mjs` adds configuration abuse cases, role/privilege probes, idle-queue behaviour, failure and completion handling.
- The isolated Neon branch `br-noisy-rain-bixa945l` was used for schema and role acceptance. The first identity probe via `neondb_owner` correctly failed the worker security policy; that temporary owner membership was revoked.
- A separate temporary `agent_os_function_login` was then created directly on the isolated branch with `LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS`, and granted membership only in `agent_os_worker`. Neon executed the identity query while connected as that login and after `SET ROLE agent_os_worker`: login role was the dedicated login, effective role was `agent_os_worker`, owner membership was false, RLS bypass and schema CREATE were false, and direct access to queue, events, snapshots, profiles, watchlists, workspace, research, forecast and paper-order tables was false.
- The restricted login claimed a synthetic `finance_calculation` job, started it, passed stop checks, renewed the lease, and completed it through `complete_agent_os_job` with a SHA-256-checked result. The final state was `succeeded` and the singleton slot was empty. Negative checks confirmed that direct `user_profiles` SELECT, `SET ROLE agent_os_execution_owner`, and a claim RPC call before `SET ROLE agent_os_worker` were all denied. The test login was then set `NOLOGIN` and its membership in `agent_os_worker` was revoked. No credential was stored in Function configuration or production.
- GitHub PR #136 merged as `9bafd5545c66e67dbc8ae99f417ef66b2e93a936`. Main workflow run `46842699508` passed typecheck, tests, production build, built-server/API checks and the Node 24 Function bundle job. PR #136 preserves `provider_rate_limited` when translating task errors so the existing SQL retry policy can operate; its regression test asserts the worker sends that exact retryable failure code and does not complete the task.

## Structured worker observability

The worker emits versioned JSON lifecycle events to the Function's standard log sink when a logger is configured. Events cover accepted invocations, configuration blocks, worker identity verification, idle queues, job start/completion/failure and worker errors. Correlation identifiers are one-way SHA-256 prefixes; the event allowlist excludes account IDs, raw job IDs, objectives, task inputs, source URLs, connection strings, credentials and exception messages. Logging failures are swallowed and cannot change queue state, lease decisions or task results. The isolated Function has not been configured with a worker credential or trigger, so these events have not yet been observed from an authenticated deployed invocation.

## Not yet implemented or authorized

No production `neon.ts` Function declaration, production Function deployment, schedule trigger, worker LOGIN credential, provider key, inference gateway, autonomous research loop or recovery scheduler is configured. The queue quotas (12 new tasks per UTC day and 3 non-terminal tasks per account) are enforced in production, but they do not cap future model/API usage.

The dependency-complete Function package from merged commit `1d57030215642a8f9cfc977a474c66a905e0964f` is deployed on isolated child branch `br-autumn-silence-bi9cfjdj` (deployment 7, status `completed`, runtime `nodejs24`). CI verified standalone import; the bundle SHA-256 is `33284d4901ab7d6dfc0935a315d85d54d4bcbe648c72a4d73103a25427ab64dc`. Regression coverage verifies that a rejected failure transition does not produce a false failed response. The branch has no trigger and remains uncommissioned and disabled; no authenticated delivery or database-backed job has been run. Production Function and trigger lists remain empty.

A temporary restricted LOGIN was previously accepted on a separate disposable Neon branch and then disabled with its worker membership revoked. The remaining isolated commissioning gate is a separately approved temporary restricted LOGIN on the Function's own child branch, followed by one authenticated synthetic trigger and a claim/start/renew/cancel-or-complete test. The login and any test trigger must be removed immediately afterward. This gate must not be done with the production branch, and it is not authorized by the database-migration approval alone.

Provider-backed AI analysis, model/token budgets, broader source discovery, source-specific rate/terms policies, formal Risk Auditor review, production metrics/dashboards, retry/restart/recovery drills and forecast outcome integration remain unfinished. The deterministic candidate extraction and conservative context-comparison layer described below are not claim verification. Structured redacted lifecycle logging is implemented in source and covered by unit tests, but has not yet been exercised by an authenticated deployed invocation.

There is no real-money or paper trading execution path in this worker.

## Conservative evidence context normalization (candidate-only)

The evidence review module now attaches a versioned `candidate_context_v1` record to each lexical claim candidate. Candidate source metadata is bounded to a 512-character URL prefix and 120-character title, with truncation flags and a `sourceIndex` pointing to the full source record. It uses a deliberately small set of recognized regulator/institution aliases and explicit corporate legal-name suffixes; entity extraction that yields zero or multiple matches remains unresolved. Metric context is comparable only when exactly one finance topic tag and one exact matched metric phrase are present; broad topic aliases such as “repo rate” and “policy rate” are not conflated. Reporting periods are normalized only when exactly one supported explicit period is present; fiscal-year ranges, fiscal quarters, calendar quarters and month-year periods remain distinct labels.

A single numeric mention is made comparable only for explicitly supported units: percentages/basis points, or ISO-coded INR/USD/EUR/GBP amounts with a recognized scale (lakh, million, crore, billion or trillion), or a currency amount without a scale. Ambiguous dollar symbols and unitless values are not comparable. Currency scale and basis-point conversions are deterministic arithmetic normalizations, not interpretations of accounting semantics.

A pair comparison is emitted only when the two candidates have an exact match on explicit entity key, single topic and metric phrase, normalized reporting period and comparable unit, and their source URLs use different HTTPS hosts. The output reports only whether the extracted normalized numbers are equal or different. Different values are not labelled contradictions; equal values are not evidence of truth or source independence. `crossSourceConflicts` remains `not_assessed`, all candidates remain `candidate_unverified`, and human review remains required. The compact comparison output is capped at six pairs to limit growth under the worker's 32 KiB artifact ceiling.

This layer does not verify entity aliases, source independence, reporting conventions, accounting definitions, publication dates, or truth. It does not provide risk approval, AI synthesis, forecasts, recommendations or execution. All of those remain separate work and authorization gates.