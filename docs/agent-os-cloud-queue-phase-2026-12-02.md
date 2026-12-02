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
- There is no claim function, lease acquisition, dispatch loop, retry scheduler, cron, hosted worker, model gateway, service secret or agent runtime attached to this queue.
- Existing browser-local Agent OS execution and local companion remain separate. This queue does not copy tasks into local SQLite or launch a run. Queued work remains queued until a later, separately reviewed and authorized server execution phase.

## Candidate persistent execution phase — 2 December 2026

The database schema contract is now merged to GitHub `main`, but it remains **unapplied to production**. The Function implementation and its tests are on a separate feature branch.

- Migration: `db/migrations/0010_agent_os_persistent_execution.sql` in GitHub `main`; production Neon still runs `0009`.
- Isolated Neon schema acceptance branch: `agent-core-migration-fresh-acceptance-2026-12-02` (`br-noisy-rain-bixa945l`), forked from production `main`.
- The schema adds per-job consent with exact objective/input hashing and expiry; bounded lease/attempt/result fields; claim/start/renew/stop/cancel/complete/fail RPCs; a NOLOGIN worker role; a NOLOGIN SECURITY DEFINER owner role; and a locked singleton slot that serializes claims globally.
- Isolated synthetic database checks covered successful completion and result digest validation, stale-token rejection, per-account row isolation, objective/consent expiry, lease expiry, retry/failure, cooperative cancellation and two concurrent claims (one global slot only). The temporary grant used to test the NOLOGIN worker RPC was revoked.
- Function prototype branch: `feat/neon-agent-os-function-worker`. It authenticates schedule deliveries with `parseTriggerDelivery`, pins the Neon branch, exact database hostname and expected trigger name, requires a separate restricted database login, verifies role/table privileges at runtime, and supports only deterministic finance calculations using user-supplied inputs. Unsupported research fails closed as `source_rejected`.
- Function unit tests and the complete repository CI passed on the branch head at the time of this update. The isolated Neon SQL identity probe was run with a temporary owner membership and correctly identified the connection as `neondb_owner`; the membership was revoked. A real restricted login was not provisioned or tested.
- No `neon.ts` Function configuration, Neon Function deployment, schedule trigger, worker credential, provider key or hosted executor exists. Production schema, secrets, environment variables and database roles were not changed.
- Remaining blockers: provision and test a separate login on a disposable branch, account-level quotas, provider-backed research adapters, isolated Function deployment without a trigger, delivery/restart/recovery drills, observability and explicit activation review.

The exact current production boundary remains unchanged: the durable inbox is not an active agent executor.

## Production release verification

- Migration `0009_agent_os_job_queue.sql` passed the isolated Neon validation branch `migration-acceptance-2026-11-27` (`br-twilight-truth-biamjtt8`) before production application.
- The migration is now applied to the dedicated production Neon `main` branch `br-withered-dust-big1cizz`. Catalog verification confirmed 16 public base tables; RLS enabled on both queue tables; queue policies limited to owner SELECT/INSERT; audit policy limited to owner SELECT; authenticated grants limited to queue SELECT/INSERT and audit SELECT; one audit trigger; and the authenticated owner-checked cancel RPC. The snapshot, queue and audit tables contained zero rows at release time.
- GitHub PR #119 merged as `9639a95d0e57b0dacc899df864454c7955dadcdc`. Final PR head `b27a9ae284603cb19546be752e38f298e4bd20cc` passed full CI run `46813364574` and browser acceptance run `46813364538`.
- The exact 13-file release snapshot is synchronized byte-for-byte to the GitLab Render mirror at commit `0b3988bc6d39da414f649e5dac51eb0231d8674e`. GitLab pipeline `3141236595` was created but returned zero jobs because the existing runner/identity-verification restriction remains; it is not counted as a passing CI result.
- Render service `darkfinmo-production` deployed mirror commit `0b3988bc6d39da414f649e5dac51eb0231d8674e` as deploy `dep-dc7qcr15efls739e01p0`. Render marked the build and deployment successful, ran the configured typecheck/test/build/built-server checks, started `npm start`, and logged the API listening on port 10000. The service is LIVE at `https://darkfinmo-production.onrender.com`; automatic deploy remains disabled.
- The public homepage and `/api/health` response were not independently fetched during this release audit. Deployment status, Render build/deploy events and server startup logs are the verified evidence.



## Account quota phase — 2 December 2026

A separate candidate migration, `db/migrations/0011_agent_os_account_quotas.sql`, is on `feat/agent-os-account-quotas`. It follows migration `0010` and has been applied only to the isolated Neon child branch `br-autumn-silence-bi9cfjdj`, which was created from production `main`.

The admission policy is deliberately small and predictable:
- Maximum **12 newly inserted queue tasks per account per UTC calendar day**.
- Maximum **3 non-terminal tasks per account at a time**. This includes queued, leased, running, cancel-requested and retryable-failure states.
- A successful terminal transition releases one active slot. It does not refund the daily creation count.
- The quota trigger fires after a row is actually inserted. An idempotent retry resolved by `ON CONFLICT DO NOTHING` does not consume another daily or active slot.
- Daily usage and active state are stored in separate private per-account ledger tables. Conditional updates make each admission decision atomic under concurrent requests.
- Existing queue rows are backfilled before triggers are installed. The counters remain protected by RLS and are writable only by the restricted execution-owner role; the worker and signed-in API roles receive no direct access.

Isolated Neon acceptance covered:
- Two existing queued jobs were backfilled as daily usage 2 / active 2.
- A repeated idempotency key did not increment usage.
- The third active task was accepted; a fourth was rejected with SQLSTATE `54000`.
- Cancelling an existing task released an active slot, and a new task was then admitted.
- Eight insert-and-cancel cycles brought the daily counter to 12 with active count 0; a new task was rejected while a duplicate retry still returned without consuming usage.
- Two concurrent inserts with one daily slot remaining produced one accepted job and one quota rejection, with the daily counter exactly 12.
- Two concurrent inserts with two active tasks already present produced one accepted job and one active-limit rejection, with active count exactly 3.
- A different account retained its own separate counters.

The candidate migration, UI disclosure and regression tests are **not merged into `main` yet**. Production Neon remains on `0009`; no production table, trigger, role, secret or environment setting was changed. These are queue-admission limits only: they do not yet cap future LLM token usage, paid inference or third-party API costs, and they do not activate a worker.

## Remaining phases

A separate architecture and authorization review is required before adding lease/claim semantics, a server-side model adapter, execution orchestration, timeouts, retries, budgets, monitoring or any hosted worker. The execution runtime must not assume browser-local Ollama/WebGPU is available to a cloud process. No always-on capability should be claimed until that later phase passes its own tests and explicit activation gate.
