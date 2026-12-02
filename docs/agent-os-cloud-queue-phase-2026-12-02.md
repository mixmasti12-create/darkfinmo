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

## Validation status

- Migration `0009_agent_os_job_queue.sql` applied successfully to the isolated Neon validation branch `migration-acceptance-2026-11-27` (`br-twilight-truth-biamjtt8`).
- Catalog verification confirmed RLS enabled on both tables; queue policies are owner SELECT/INSERT; audit policy is owner SELECT; authenticated grants are queue SELECT/INSERT and audit SELECT; the cancel RPC and audit trigger exist; both tables contain zero rows in the validation branch.
- This isolated database validation is not production release evidence. The production database migration, GitHub CI, browser acceptance and Render deployment remain release gates.

## Remaining phases

A separate architecture and authorization review is required before adding lease/claim semantics, a server-side model adapter, execution orchestration, timeouts, retries, budgets, monitoring or any hosted worker. The execution runtime must not assume browser-local Ollama/WebGPU is available to a cloud process. No always-on capability should be claimed until that later phase passes its own tests and explicit activation gate.
