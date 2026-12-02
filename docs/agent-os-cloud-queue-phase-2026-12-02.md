# Persistent Agent OS cloud queue — 2 December 2026

## Objective

Move task requests into durable authenticated account storage without misrepresenting the local model/runtime as a hosted always-on agent service.

## Scope implemented

- Add `public.agent_os_job_queue` and `public.agent_os_job_events`.
- Queue entries are scoped to the active Neon Auth user and use a per-user idempotency key. Client writes are bound to the verified session and re-check the account after every request.
- Supported job kinds are limited to finance research, finance calculation, risk review and forecast review. These map only to Data Scout, Quant Strategist and Risk Auditor. Commander remains the only mission creator/dispatcher, and the Evolution Agent remains advisory-only.
- Objectives are length-bounded and reject trade execution, credential access, shell/terminal operations and production deployments. Input JSON is limited to 12 KB in the client, a 16 KB database bound, nested depth is limited, arrays are bounded, and secret-like fields are rejected.
- Queue rows are permanently marked `manual_only`. Users can list their own queued tasks and cancel their own queued tasks. The cancel operation is a narrowly scoped server-side database function; it cannot claim or execute a task.
- Database triggers append a private audit event on enqueue and cancel. Authenticated users can read their own audit entries but cannot directly insert, update or delete them.
- The queue and audit tables are included in private account export. Browser UI clears its displayed queue when the account signs out or switches. Retry requests retain an idempotency key and return the existing record after a duplicate-key response.
- Mission Control includes an explicit task form and account-scoped queue view. This is a durable inbox, not an agent executor.

## Security and runtime boundaries

- RLS is enabled on both tables. Queue privileges for the authenticated role are SELECT and INSERT only; cancellation is through `cancel_agent_os_job(uuid)`, which checks the active account and only cancels a queued job owned by that account.
- Audit table privileges are SELECT only. Its insert path is the database trigger. The trigger function is not granted to API roles.
- Migrations 0010 and 0011 add consent-bound claim/lease/complete/fail/cancel RPCs, a NOLOGIN worker role, a single global execution slot and account quota triggers. The queue still defaults to `manual_only`; a task can become claimable only after explicit owner consent bound to its exact input hash. The RPCs are installed, but no hosted worker, Neon Function, schedule, model gateway, worker login credential or agent runtime is deployed to invoke them.
- Existing browser-local Agent OS execution and local companion remain separate. This queue does not copy tasks into local SQLite or launch a run. Queued work remains queued until a later, separately reviewed and authorized server execution phase.

## Persistent execution schema — production installed, worker inactive

Migrations 0010 and 0011 are merged into GitHub `main` and were applied to production Neon `main` on 2 December 2026, in order. Their isolated Neon acceptance preceded production application. Post-migration catalogue, RLS, function grants and trigger checks passed.

- Migration 0010 (`db/migrations/0010_agent_os_persistent_execution.sql`) adds per-job owner consent bound to the exact task type, specialist, objective and input hash; bounded leases/attempts/results; claim/start/renew/stop/cancel/complete/fail RPCs; a NOLOGIN worker role; a restricted SECURITY DEFINER execution owner; and a single global slot.
- Migration 0011 (`db/migrations/0011_agent_os_account_quotas.sql`) adds private account ledgers and database triggers enforcing 12 newly inserted tasks per UTC day and 3 non-terminal tasks per account.
- Production Neon verification confirmed the new consent and worker-slot tables, both quota ledgers, both quota triggers, RLS on all four new tables, no direct worker access to the queue/quota ledgers, and no authenticated claim privilege.
- Production queue, event, consent and quota ledger counts were zero at verification; the singleton slot was present and empty. The worker role remains `NOLOGIN`.
- The Function prototype and bounded Data Scout adapter are merged into GitHub `main` and the GitLab deployment mirror. The handler authenticates schedule deliveries with `parseTriggerDelivery`, pins the Neon branch, exact database hostname and expected trigger name, requires a separate restricted database login, and verifies role/table privileges at runtime. It supports deterministic Quant calculations and bounded Data Scout collection from a task-supplied HTTPS URL on the official-finance allowlist. The Data Scout result is explicitly source collection, not AI analysis.
- Function unit tests pass as part of the main CI suite. GitHub PR #136 merged as `9bafd5545c66e67dbc8ae99f417ef66b2e93a936`; main run `46842699508` passed application tests, typecheck, client build, built-server checks and the standalone Node 24 Function-bundle job. Bundle SHA-256: `4cfad0db60ae25e220ed14637eae6dd07eece4fc372a548a5004a0fb8a46571a`. PR #136 preserves `provider_rate_limited` in the worker failure translator; the regression test verifies that it reaches the database retry transition rather than becoming a terminal `output_invalid`. PR #132 introduced redacted lifecycle logging; PR #134 added explicit cancellation/stopped and lease-loss events.
- The dependency-complete Neon Function package is deployed on isolated child branch `br-autumn-silence-bi9cfjdj`; deployment 6 reports `completed` on Node.js 24 from merged source commit `9bafd5545c66e67dbc8ae99f417ef66b2e93a936`. Its CI-built ZIP contains the bundled Node 24 entry plus the Node-native `pg` runtime package and dependencies. Standalone import and unauthenticated-trigger rejection checks passed. The isolated environment remains uncommissioned and disabled, has no separate worker database URL and no trigger; no authenticated trigger delivery or database-backed job was invoked. Production has zero Functions and zero triggers, no worker LOGIN credential and no hosted executor. Production migrations do not start the worker. The queue remains manual-only by default; per-task owner consent is still required, and no production worker exists to execute tasks.
- Remaining blockers: run the authenticated synthetic trigger and full database-backed lifecycle on the deployed isolated Function, using a separately authorized temporary restricted login and immediate cleanup. Broader provider-backed search, AI summarization, source licensing/rate policies, model/API budgets, live authenticated worker telemetry, production metrics/dashboards, delivery/restart/recovery drills and a separate production activation review remain outstanding.

The production database now contains the guarded execution contract, but the durable inbox is not an active hosted agent executor. Browser-local Agent OS and Entity Core behaviour remain foreground-only.

## Production release verification

- Migration `0009_agent_os_job_queue.sql` passed the isolated Neon validation branch `migration-acceptance-2026-11-27` (`br-twilight-truth-biamjtt8`) before production application.
- The migration is now applied to the dedicated production Neon `main` branch `br-withered-dust-big1cizz`. Catalog verification confirmed 16 public base tables; RLS enabled on both queue tables; queue policies limited to owner SELECT/INSERT; audit policy limited to owner SELECT; authenticated grants limited to queue SELECT/INSERT and audit SELECT; one audit trigger; and the authenticated owner-checked cancel RPC. The snapshot, queue and audit tables contained zero rows at release time.
- GitHub PR #119 merged as `9639a95d0e57b0dacc899df864454c7955dadcdc`. Final PR head `b27a9ae284603cb19546be752e38f298e4bd20cc` passed full CI run `46813364574` and browser acceptance run `46813364538`.
- The exact 13-file release snapshot is synchronized byte-for-byte to the GitLab Render mirror at commit `0b3988bc6d39da414f649e5dac51eb0231d8674e`. GitLab pipeline `3141236595` was created but returned zero jobs because the existing runner/identity-verification restriction remains; it is not counted as a passing CI result.
- Render service `darkfinmo-production` deployed mirror commit `0b3988bc6d39da414f649e5dac51eb0231d8674e` as deploy `dep-dc7qcr15efls739e01p0`. Render marked the build and deployment successful, ran the configured typecheck/test/build/built-server checks, started `npm start`, and logged the API listening on port 10000. The service is LIVE at `https://darkfinmo-production.onrender.com`; automatic deploy remains disabled.
- The public homepage and `/api/health` response were not independently fetched during this release audit. Deployment status, Render build/deploy events and server startup logs are the verified evidence.



## Account quota phase — 2 December 2026

Migration `db/migrations/0011_agent_os_account_quotas.sql` is merged into GitHub `main` by PR #130 (commit `493e16b`). It follows migration `0010`, passed isolated validation on `br-autumn-silence-bi9cfjdj`, and is now applied to production Neon `main`.

The admission policy is **12 newly inserted queue tasks per account per UTC calendar day** and **3 non-terminal tasks per account at a time**. A task that becomes succeeded, failed-terminal, cancelled or expired releases one active slot; it does not refund the daily creation count. A duplicate idempotency retry resolved by `ON CONFLICT DO NOTHING` does not spend another slot.

The implementation uses private per-account daily and active-usage ledgers, atomic conditional updates, and AFTER triggers. Existing rows are backfilled under a queue table lock. Ledger tables are RLS-protected and accessible only to `agent_os_execution_owner`; authenticated API roles and `agent_os_worker` have no direct privileges.

Isolated Neon acceptance covered historical backfill, duplicate retry, the 3-active cap, cancellation release, the 12/day cap, and concurrent inserts with one available daily slot and one available active slot. Each concurrent race admitted exactly one request and rejected the other without exceeding its cap.

The quota migration is applied to production Neon. These limits apply to queue admissions only; they do not cap future model tokens, paid inference or external API costs, and do not activate a worker.

## Remaining phases

The production database contract and queue admission limits are installed. Structured redacted worker lifecycle observability—including cancellation/stopped and lease-loss outcomes—is implemented and unit-tested, but live authenticated invocation logging, production metrics/dashboards and crash/restart recovery drills remain outstanding. Provider-backed public-source research, privacy/terms review, per-provider/model budgets and a separate production activation review also remain outstanding. The worker must not reuse browser-local WebGPU/WebLLM or IndexedDB, and no always-on capability should be claimed until the full hosted task lifecycle is verified.
