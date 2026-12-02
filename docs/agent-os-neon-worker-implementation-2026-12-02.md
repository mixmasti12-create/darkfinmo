# DarkFinMo Agent OS — Neon worker prototype (2 December 2026)

## Status

The worker prototype and bounded public-source adapter are merged into GitHub `main`. Production Neon migrations 0010 and 0011 are installed, providing consent-bound RPCs, the restricted NOLOGIN worker role and per-account queue quotas. The website release containing the adapter is live on Render deploy `dep-dc7skamq1p3s73eirplg` (mirror commit `57b64099e3e33e273a9c737e5b66d9e04f51741b`); its configured build passed typecheck, 715 tests (715 passed, 0 failed), production build and built-server smoke checks. GitHub PR #131 merged as `e7f36795f83d86e9318bf7bab294f7f40af03fe8`; workflow run `46835767978` passed the full validation suite (715/715 tests, zero failures) and generated a dependency-complete Node 24 ZIP using esbuild 0.28.2. The bundle passed an import smoke test and a test that an unauthenticated trigger request is rejected with HTTP 401. ZIP SHA-256: `911b91d1909f5c59b56c26b60d356e6d5fba21f382d31ee3af9ee28f6a5f5b44`. Neon Function `agentosworker` deployment 3 on isolated child branch `br-autumn-silence-bi9cfjdj` now reports **completed**. The prior deployment 2 failure was a packaging error and is retained as historical evidence. The current isolated Function still has `AGENT_OS_WORKER_ENABLED=false`, no dedicated worker DB URL and no trigger; no authenticated trigger invocation or leased job has been run. Production has no Function, trigger or worker LOGIN credential.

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
- GitHub PR #131 merged as `e7f36795f83d86e9318bf7bab294f7f40af03fe8`. CI run `46835767978` passed both jobs: the full application verification (715 tests passed, 0 failed) and the Function-bundle build. The bundle job used `esbuild@0.28.2`, externalized only Node-native `pg@8.23.1` and included its dependency tree in the ZIP. The standalone import succeeded, the unauthenticated `POST /run` test returned 401 before any database access, ZIP integrity passed, and the ZIP SHA-256 matched the committed sidecar.

## Structured worker observability

The worker emits versioned JSON lifecycle events to the Function's standard log sink when a logger is configured. Events cover accepted invocations, configuration blocks, worker identity verification, idle queues, job start/completion/failure and worker errors. Correlation identifiers are one-way SHA-256 prefixes; the event allowlist excludes account IDs, raw job IDs, objectives, task inputs, source URLs, connection strings, credentials and exception messages. Logging failures are swallowed and cannot change queue state, lease decisions or task results. The isolated Function has not been configured with a worker credential or trigger, so these events have not yet been observed from an authenticated deployed invocation.

## Not yet implemented or authorized

No production `neon.ts` Function declaration, production Function deployment, schedule trigger, worker LOGIN credential, provider key, inference gateway, autonomous research loop or recovery scheduler is configured. The queue quotas (12 new tasks per UTC day and 3 non-terminal tasks per account) are enforced in production, but they do not cap future model/API usage.

The dependency-complete Function package is now deployed and loads successfully on isolated branch `br-autumn-silence-bi9cfjdj` (deployment 3, status `completed`). It remains disabled (`AGENT_OS_WORKER_ENABLED=false`), has no separate worker DB URL and no trigger. The automated standalone smoke test verifies module load and unauthenticated-trigger rejection, but no valid Neon schedule delivery, database connection or job lifecycle has been exercised against this deployed Function.

A temporary restricted LOGIN was previously accepted on a separate disposable Neon branch and then disabled with its worker membership revoked. The remaining isolated commissioning gate is a separately approved temporary restricted LOGIN on the Function's own child branch, followed by one authenticated synthetic trigger and a claim/start/renew/cancel-or-complete test. The login and any test trigger must be removed immediately afterward. This gate must not be done with the production branch, and it is not authorized by the database-migration approval alone.

Provider-backed AI analysis, model/token budgets, broader source discovery, source-specific rate/terms policies, evidence review, production metrics/dashboards, retry/restart/recovery drills and forecast outcome integration remain unfinished. Structured redacted lifecycle logging is implemented in source and covered by unit tests, but has not yet been exercised by an authenticated deployed invocation.

There is no real-money or paper trading execution path in this worker.
