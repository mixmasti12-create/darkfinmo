# DarkFinMo Agent OS — Neon worker prototype (2 December 2026)

## Status

The worker prototype, bounded public-source adapter, redacted lifecycle telemetry and provider rate-limit retry-classification fix are merged into GitHub `main` at `9bafd5545c66e67dbc8ae99f417ef66b2e93a936` (PR #136). PR #136 fixes a mismatch where the SQL lifecycle allowed `provider_rate_limited` to retry but the worker translated it to terminal `output_invalid`; the worker now passes the retryable code through and has regression coverage. The production website release is live on Render deploy `dep-dc7thrtg1s2s7383kjd0`, built from GitLab mirror commit `92772a2e28f70c5eb3fab963b3dc21b497289570`; Render completed the build and reports the service live. GitHub main workflow run `46842699508` passed application validation and the standalone Node 24 Function packaging job. The matching Function ZIP uses esbuild 0.28.2 and has SHA-256 `4cfad0db60ae25e220ed14637eae6dd07eece4fc372a548a5004a0fb8a46571a`. Neon Function `agentosworker` deployment 6 on isolated child branch `br-autumn-silence-bi9cfjdj` reports **completed** (Node.js 24). It remains uncommissioned and disabled, with no dedicated worker database URL and no trigger; no authenticated schedule delivery or database-backed job has been run. Production has no Function, trigger or worker LOGIN credential.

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

The dependency-complete Function package from merged commit `9bafd5545c66e67dbc8ae99f417ef66b2e93a936` is deployed on isolated child branch `br-autumn-silence-bi9cfjdj` (deployment 6, status `completed`, runtime `nodejs24`). CI verified its standalone import and unauthenticated-trigger rejection. Tests cover the provider rate-limit failure classification. The branch has no trigger and remains uncommissioned and disabled; no authenticated delivery or database-backed job has been run. Production Function and trigger lists remain empty.

A temporary restricted LOGIN was previously accepted on a separate disposable Neon branch and then disabled with its worker membership revoked. The remaining isolated commissioning gate is a separately approved temporary restricted LOGIN on the Function's own child branch, followed by one authenticated synthetic trigger and a claim/start/renew/cancel-or-complete test. The login and any test trigger must be removed immediately afterward. This gate must not be done with the production branch, and it is not authorized by the database-migration approval alone.

Provider-backed AI analysis, model/token budgets, broader source discovery, source-specific rate/terms policies, evidence review, production metrics/dashboards, retry/restart/recovery drills and forecast outcome integration remain unfinished. Structured redacted lifecycle logging is implemented in source and covered by unit tests, but has not yet been exercised by an authenticated deployed invocation.

There is no real-money or paper trading execution path in this worker.
