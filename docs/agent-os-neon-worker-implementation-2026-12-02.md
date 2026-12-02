# DarkFinMo Agent OS — Neon worker prototype (2 December 2026)

## Status

The source-only worker prototype is on `feat/neon-agent-os-function-worker`. GitHub CI passed typecheck, the complete test suite, the production client build and built-server smoke checks. The prototype is not merged to `main`, not configured in `neon.ts`, not deployed to Neon, and has no schedule trigger. No production database, credentials or environment variables were changed.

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
- The isolated Neon branch `br-noisy-rain-bixa945l` was used to apply the schema migration and test the SQL identity probe. A temporary membership grant to `neondb_owner` allowed `SET ROLE agent_os_worker`; the identity query correctly showed the login retained owner/superuser-like and user-table privileges, so it must be rejected. The temporary membership was revoked. This was not a test of a real restricted login.
- The full GitHub CI run for branch head `076e8e70c8e4e37e736602c601300d60fdc6258b` passed.

## Not yet implemented or authorized

No `neon.ts` Function declaration, Function deployment, trigger, worker login/password, production secret, provider key, inference gateway, persistent autonomous research loop or automatic recovery scheduler is configured. A candidate per-account queue quota migration (`0011_agent_os_account_quotas.sql`) is being validated separately on an isolated Neon branch; its limits are 12 newly inserted jobs per UTC day and 3 non-terminal jobs per account. It is not merged or applied to production. The code cannot run until a separate worker login and exact expected host are provisioned and the enable flag and trigger are explicitly set.

Before even an isolated Function deployment, create and test a dedicated LOGIN role on a disposable child branch, verify it can assume only `agent_os_worker`, and prove it cannot access account/user tables. Then deploy the Function without a trigger and test it against synthetic data. Trigger creation and production migration/credentials are separate activation gates.

There is no real-money or paper trading execution path in this worker.
