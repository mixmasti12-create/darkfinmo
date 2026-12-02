# DarkFinMo Agent OS — Neon worker prototype (2 December 2026)

## Status

The source-only worker prototype is merged into GitHub `main` (source commit `b68c056d235e98503490119da7539bdcfe8ecdde`). GitHub CI passed typecheck, the complete test suite, the production client build and built-server smoke checks. Production Neon migrations 0010 and 0011 are now installed, providing consent-bound RPCs, the restricted NOLOGIN worker role and per-account queue quotas. The prototype is not configured in `neon.ts`, is not deployed as a Neon Function, and has no schedule trigger. Its presence in GitHub/Render source is not a deployed or running background worker. No production worker LOGIN credential, model/provider secret or worker environment variable was installed.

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

The only implemented task is `finance_calculation`, bound to `quant-strategist` with `provider_class=deterministic_only`. It reuses the existing deterministic finance calculator and records that inputs were user supplied. It does not call an LLM, access external market data or make a forecast.

`finance_research`, external data retrieval, review/model tasks and all trading, broker, paper-order, credential, account, admin or production operations are not supported by this worker. Unsupported tasks fail terminally as `source_rejected`; no generic AI output is fabricated. Research adapters require a separate source-policy and inference-provider review.

## Tests and evidence

- `agent-os/persistent-worker.test.mjs` exercises the actual `parseTriggerDelivery` parser, trigger name/path policy, database host/branch pins, owner-role rejection, deterministic calculation, cancellation, lease renewal, result hashing and unsupported-task rejection.
- `scripts/persistent-agent-os-worker.test.mjs` adds configuration abuse cases, role/privilege probes, idle-queue behaviour, failure and completion handling.
- The isolated Neon branch `br-noisy-rain-bixa945l` was used for schema and role acceptance. The first identity probe via `neondb_owner` correctly failed the worker security policy; that temporary owner membership was revoked.
- A separate temporary `agent_os_function_login` was then created directly on the isolated branch with `LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS`, and granted membership only in `agent_os_worker`. Neon executed the identity query while connected as that login and after `SET ROLE agent_os_worker`: login role was the dedicated login, effective role was `agent_os_worker`, owner membership was false, RLS bypass and schema CREATE were false, and direct access to queue, events, snapshots, profiles, watchlists, workspace, research, forecast and paper-order tables was false.
- The restricted login claimed a synthetic `finance_calculation` job, started it, passed stop checks, renewed the lease, and completed it through `complete_agent_os_job` with a SHA-256-checked result. The final state was `succeeded` and the singleton slot was empty. Negative checks confirmed that direct `user_profiles` SELECT, `SET ROLE agent_os_execution_owner`, and a claim RPC call before `SET ROLE agent_os_worker` were all denied. The test login was then set `NOLOGIN` and its membership in `agent_os_worker` was revoked. No credential was stored in Function configuration or production.
- The latest full GitHub CI run for the merged worker prototype head `679d32068ed17844fe5400b2e4cf69da6829bf1d` passed both push and pull-request workflows: run `46827553535` and run `46827597439`.

## Not yet implemented or authorized

No `neon.ts` Function declaration, Function deployment, trigger, worker login/password, production secret, provider key, inference gateway, persistent autonomous research loop or automatic recovery scheduler is configured. The queue-admission migration (`0011_agent_os_account_quotas.sql`) is merged into GitHub `main` by PR #130, passed isolated Neon acceptance and is applied to production. It defines 12 new tasks per UTC day and 3 non-terminal tasks per account. It does not cap future model/API usage. The worker still cannot run until an isolated Function deployment, a separate restricted login, exact branch/host pins, required settings and a separately reviewed schedule/activation gate are completed.

Before even an isolated Function deployment, create and test a dedicated LOGIN role on a disposable child branch, verify it can assume only `agent_os_worker`, and prove it cannot access account/user tables. This exact restricted-role SQL acceptance was completed on an isolated branch using a temporary login which was then disabled and revoked. Next deploy the Function without a trigger and test it against synthetic data. Production login provisioning, Function deployment, provider credentials and trigger creation remain separate activation gates.

There is no real-money or paper trading execution path in this worker.
