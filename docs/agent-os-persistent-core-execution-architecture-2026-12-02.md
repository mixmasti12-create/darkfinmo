# Persistent Agent Core — server execution architecture

**Research and design checkpoint:** 2 December 2026  
**Status:** Migrations `0010_agent_os_persistent_execution.sql` and `0011_agent_os_account_quotas.sql`, plus the source-only Neon Function worker prototype, are merged into GitHub `main`. Both migrations passed isolated Neon acceptance but remain unapplied to production. The worker prototype has passing GitHub CI; no Neon Function is configured, deployed or scheduled.  
**Production boundary:** Production remains on migration `0009` with queue execution `manual_only`. No Neon Function, schedule trigger, worker login credential, model provider, secret or production database permission is enabled.

## 1. Executive decision

The lowest-cost technically plausible route to background execution remains a branch-scoped Neon Function invoked by a Neon schedule trigger. The database contract and deterministic-only Function source prototype are in GitHub `main`. Neither action deploys or activates the runtime. The current DarkFinMo Neon project is in `aws-ap-southeast-1` (Singapore), which is among the published Neon Functions regions. The current Render Free service must not be repurposed as a worker: Render documents that only web services, Postgres and Key Value are eligible for Free instances; its pricing page lists the smallest worker compute at USD 7/month.

Neon Functions are event-driven, not a permanent daemon. They can run when invoked and scale to zero between requests. The published Free allowance is 10 active Capacity-Hours, 400 waiting Capacity-Hours and 1 million invocations per month. These allowances are subject to account-wide and per-project limits. The schedule frequency and maximum work per invocation must be selected from measured CPU and waiting usage, not assumed from the allowance.

This is only an execution-host decision. It does not solve model inference. The browser's WebGPU/WebLLM kernel and browser IndexedDB are unavailable to a cloud Function after the page closes. The backend must therefore use either:
1. a server-side provider adapter whose credentials and terms have been explicitly approved; or
2. a deterministic, non-generative workflow that does not claim generative reasoning.

Neon's AI Gateway requires prepaid credits and is not a zero-cost default. Google's Gemini Developer API currently publishes a free tier for selected models, but marks free-tier submitted content as used to improve products. It is a candidate only for public-source research content after data-minimization and provider review. Private account data, authentication tokens, user secrets and personal records must not be sent to that free tier. A server-side API key would be required; none is configured or included here.

## 2. Verified production baseline

The following state was read from GitHub, Render and the live Neon production branch on 2 December 2026:

- GitHub repository: `mixmasti12-create/darkfinmo`; current `main` at the time of this update: `8a5ebd92d63aa4596ac1cbdc7f5577e57a322ab8`.
- Render website: `darkfinmo-production`, Free plan, region Singapore, linked to the GitLab mirror branch `deploy/github-main-snapshot-2026-11-11`, automatic deploy disabled.
- Render's latest deploy at this update was `dep-dc7qucm7bikc73eo7t0g`, status `live`, from mirror commit `113b2ac21f482dbf9543b5ad582db5dfbe716c8b`.
- Neon production project: `summer-thunder-19070390`; primary branch `br-withered-dust-big1cizz` (`main`); region `aws-ap-southeast-1`.
- Production queue tables `agent_os_job_queue` and `agent_os_job_events`, plus `agent_os_cloud_snapshots`, existed with the expected columns and constraints. Their row counts were all zero at review time.
- Live queue policies were owner-scoped. `authenticated` had queue SELECT/INSERT and event SELECT only; it had no direct queue UPDATE/DELETE or event INSERT/UPDATE/DELETE grant. The cancel RPC was executable by `authenticated`, not `anonymous`. The audit trigger function was not directly executable by either API role.
- Production still runs migration `0009_agent_os_job_queue.sql`, fixes `execution_policy='manual_only'`, and has no claim or execute function. Migration `0010_agent_os_persistent_execution.sql` is present in GitHub `main` but has not been applied to production. The Function source prototype remains on `feat/neon-agent-os-function-worker`.
- The current `server.mjs` has no server-side queue polling/claim route. Existing browser Agent OS execution and its Worker remain browser-local.

This design does not change the above baseline.

## 3. Target topology

```text
Signed-in browser
  ├─ explicit task creation and per-task background consent
  ├─ Neon Auth JWT → existing Neon Data API + owner RLS
  └─ task status / result reads (owner-scoped)
             │
             ▼
Neon Postgres
  ├─ durable queue + consent record
  ├─ append-only execution event ledger
  ├─ atomic claim / lease / complete / fail / cancel RPCs
  └─ bounded result + source-provenance records
             ▲
             │ least-privilege database role, RPC-only
             │
Neon Function (branch-scoped, scale-to-zero)
  └─ Neon schedule trigger → parseTriggerDelivery
       └─ one bounded invocation
            ├─ claim at most one authorized task
            ├─ Data Scout: source collection/provenance
            ├─ Quant Strategist: deterministic calculations
            ├─ Risk Auditor: independent checks/veto
            ├─ Commander: workflow sequencing/staging only
            └─ Evolution Agent: advisory post-mortem only
```

UX Intelligence remains a bounded observation/review role and is not a cloud execution route unless a future capability contract explicitly adds it. Evolution Agent may only analyze terminal task evidence and propose doctrine changes; it cannot create, claim, execute, approve or promote its own proposals.

The server-side runtime must not import browser IndexedDB, browser Worker, WebGPU or the local WebLLM kernel. Model and tool adapters must be server-specific and independently commissioned.

## 4. Consent and queue state machine

Candidate migration `0010_agent_os_persistent_execution.sql` now extends the queue while retaining `manual_only` as the default and the only client-insert policy. The only path that changes one job to `background_authorized` is the authenticated, owner-checked `authorize_agent_os_job` RPC after it records a per-job consent event. Consent is bound to the exact task type, specialist, objective and input JSON hash, uses a fixed policy version and expires within 24 hours. Changing task inputs invalidates the hash.

The migration creates a `NOLOGIN`, non-superuser, non-BYPASSRLS `agent_os_worker` role and a separate `agent_os_execution_owner` role that owns hardened `SECURITY DEFINER` routines. The worker role has execute-only access to those routines and no direct table grants. It also creates a single global slot row, locked with `SELECT ... FOR UPDATE`, so simultaneous claims serialize and a second invocation cannot start another task while a lease is active. Completion, failure, cancellation acknowledgement and lease expiry release or recover the slot.

The schema retains a deny-by-default policy. A background task requires explicit user consent attached to that exact job; a global setting does not authorize every existing or future task. Consent records the authenticated account, task id, policy version, provider/data class, exact objective/input digest, expiry and actor. Editing the objective, task type, specialist or input after consent invalidates that consent.

Proposed lifecycle:

- `queued_manual`: existing default; never claimable.
- `queued_authorized`: explicitly opted-in and eligible after policy validation.
- `leased`: atomically claimed by one worker invocation with a unique lease token and expiry.
- `running`: worker has started the bounded task.
- `cancel_requested`: account owner has asked a running task to stop.
- `succeeded`, `failed_retryable`, `failed_terminal`, `cancelled`, `expired`: terminal or recoverable states with explicit transitions.

The candidate database contract provides owner-independent worker RPCs for claim, lease renewal, completion, retry/failure and cooperative cancellation. Claim uses a row lock with `SKIP LOCKED`, also locks the singleton global execution slot, and returns at most one job with valid consent. A claim returns a random lease token; every subsequent mutation must match job id, worker id, token hash, active slot and unexpired lease. Attempts are limited to two; transient retries are delayed and invalid, revoked or mismatched consent expires the task.

No worker should have raw SELECT/UPDATE/DELETE rights on user tables. The candidate `agent_os_worker` role has no login, no superuser privilege, no RLS bypass and no table grants; it can call only the worker RPCs. It cannot yet be used as a connection identity. The production Function design must provision a separate server-side login that is a member of this restricted role, prove that Neon Function code cannot use an owner connection as an alternate path, and store/rotate its credential as a secret. Do not grant the worker role to `neondb_owner` in production.

## 5. Function and trigger security

A scheduled invocation must validate the Neon delivery using `parseTriggerDelivery(request)` from `@neon/functions/triggers` before touching Postgres. The Neon proxy strips client-supplied `x-neon-*` headers; the parser validates the trigger invocation header and body id. A trigger endpoint must not demand a user JWT or invented `X-Secret` header, because legitimate Neon trigger requests do not carry either.

The Function URL is public at the network layer. The handler must reject all non-trigger callers before database access, accept only the expected schedule trigger and function path, and avoid a second general-purpose/public API on the same route. Invocation ids are correlation identifiers, not secrets. Function logs must never include bearer tokens, database URLs, API keys, private account contents or raw prompts.

Every expensive task must have server-side limits:
- one claimed job per invocation and bounded wall-clock/CPU work;
- a hard maximum output and input size;
- per-job maximum attempts and an absolute expiry;
- per-account monthly task/token/request budgets;
- one global in-flight execution for the initial free-tier rollout;
- bounded network fetch count, response size, allowed source hosts and redirect policy;
- strict request timeout and retry/backoff rules;
- no shell, filesystem writes, arbitrary code, external account access, deployment or trading tools.

Do not use module-level counters as cross-invocation concurrency control. The database is the source of truth. A process-local lock cannot prevent concurrent invocations across Function isolates.

## 6. Model and data policy

The model adapter contract should be provider-neutral and expose only typed operations, for example `generateStructuredReview`, with explicit model id/version, deadline, token budget and output schema.

Provider selection rules:
- Prefer local/browser inference for interactive work while the page is open.
- For background tasks, use a server-side model only after the provider, model, account, privacy terms, quota, region and key custody have been reviewed.
- No API key belongs in browser code, IndexedDB snapshots, task JSON, result JSON, source control or audit events.
- Public filings and public web sources may be candidates for a free-tier provider only after source licensing and terms are checked. Never send private account data to a provider whose free tier may use submitted content for product improvement.
- A provider outage, missing key, exhausted quota or rejected request must produce a blocked/retryable state. Do not silently substitute deterministic fallback output and label it model reasoning.
- No paid Neon AI Gateway, Render background worker, paid market-data feed or new paid service is assumed in the zero-cost path.

The agent system must preserve source provenance: original URL, retrieved-at timestamp, content hash, publisher/filing identity, source classification, data adjustments, parser/tool version and a compact evidence excerpt/reference. The LLM is an untrusted analyst, not a source of financial facts. Quantitative calculations should remain deterministic and separately tested. Risk Auditor must independently validate evidence, calculations, policy and output contracts before a task may be marked successful.

## 7. Execution budgets and financial safety

Initial rollout limits, all configurable only after isolated tests:
- maximum one task per Function invocation;
- maximum one in-flight task across the project;
- default one attempt, with at most one retry for clearly transient failures;
- no automatic retry for invalid input, policy rejection, expired consent or provider privacy refusal;
- bounded fetch and model-token budgets per task;
- per-account daily and monthly ceilings;
- circuit breaker on repeated provider, database or validation failures.

The only permitted job outputs are research notes, deterministic calculations, risk reviews, forecast methodology reviews and source-linked evidence bundles. No order generation, brokerage API, account credential use, real-money transaction, portfolio mutation or simulated paper order is permitted. Forecast results must not be described as validated or profitable without the separate time-ordered benchmark and promotion criteria.

## 8. Audit and recovery

Every state transition must append an immutable event containing a job id, account id, attempt number, event type, server timestamp, policy version, worker build identity, provider/model identifier (when relevant), duration and a non-sensitive failure code. Result payloads and logs must be bounded. Store a digest of the evidence/result bundle so later verification can detect modification.

The worker must be restart-safe:
- duplicate trigger delivery is harmless;
- a duplicate task claim is prevented in the database;
- result persistence and the success event commit atomically;
- a crash after a lease expires can be recovered without double-completing the job;
- retries are idempotent and retain an immutable attempt ledger;
- cancellation is cooperative and checked before/after every expensive stage;
- terminal records remain owner-readable and exportable.

A separate populated-synthetic-data recovery drill must validate both account isolation and restore continuity before activation. Empty-table schema checks do not demonstrate populated-user recovery.

## 9. Verification gates

**Gate A — source and schema design (substantially drafted):** per-job consent, task hashing, bounded lease/retry states, cancellation, audit ledger, owner/worker roles and global slot are defined in merged migration `0010`. Merged migration `0011` adds 12/day and 3-active queue admission limits and has passed isolated Neon testing. Neither migration is applied to production. Remaining review items include model/provider usage budgets, provider/data-class enforcement and final SECURITY DEFINER review.

**Gate B — isolated branch implementation (initial acceptance passed):** migration `0010` was applied to a fresh child branch `br-noisy-rain-bixa945l` from production `main`. Catalog inspection confirmed the two roles are NOLOGIN, NOSUPERUSER and NOBYPASSRLS; authenticated/anonymous cannot execute worker RPCs; the worker role has no direct queue or consent-table privileges; authenticated INSERT is restricted to six request fields; and owner RLS remains scoped. Synthetic tests covered successful completion with a matching result digest, stale-token rejection, per-account row isolation, objective/consent expiry, lease expiry, retry/failure, cooperative cancellation and concurrent claim serialization (one global job only). Test-only role membership was revoked after execution. This is not production application.

**Gate C — non-production Function validation (source prototype, CI and restricted-login SQL acceptance complete; isolated Function deployment pending):** the Neon Function handler and `parseTriggerDelivery` validator, strict schedule-name, branch-ID and exact database-host pins, worker role inspection, one-claim-per-invocation behavior, cancellation/lease/result handling and deterministic-only calculator are merged into GitHub `main` and included in the web-source snapshot; the Neon Function itself has not been deployed. Contract tests pass, and a real temporary restricted LOGIN on isolated branch `br-noisy-rain-bixa945l` successfully assumed only `agent_os_worker`, passed the identity policy, claimed/started/renewed/completed a synthetic deterministic calculation, and released the global slot. Direct profile-table reads, owner-role escalation and claim without `SET ROLE` were denied. The temporary test login was disabled and its worker membership revoked. GitHub PR-head CI passed runs `46827553535` and `46827597439` for head `679d32068ed17844fe5400b2e4cf69da6829bf1d`. Still required: deploy the Function to that child branch without any schedule trigger, configure only the isolated restricted connection, and invoke it with synthetic data through a real `parseTriggerDelivery`-authenticated trigger simulation. No Function or trigger exists on production.

**Gate D — explicit activation review:** show the final migration diff, role privileges, Function source, trigger schedule, provider terms, quota estimates, budget defaults, rollback plan and observability. Require separate user approval before applying production migration, installing a production credential, deploying a production Function or enabling a production trigger. Each action is a distinct approval point.

**Gate E — limited production pilot:** only after Gate D, enable a low-frequency trigger with one global concurrency, one task per invocation, strict budgets and a short pilot window. Prove a task can be queued with consent, claimed exactly once, cancelled, completed, recovered after worker interruption, and read only by its owner. Disable the trigger automatically when budget, error-rate or safety thresholds are crossed.

No gate is passed by a successful build alone. No always-on claim is permitted until production evidence verifies the full lifecycle.

## 10. Decision for this release

Migrations 0010 and 0011, their static regression tests, and the deterministic-only Function source prototype have been merged to GitHub `main`; the worker source has passing GitHub CI. The implementation supports only `finance_calculation` using the existing deterministic calculator; unsupported research tasks fail terminally as `source_rejected`. Trigger parsing, branch ID, exact database hostname, schedule name and a separate restricted login are required. The production Function config, login credential, Neon deployment and schedule trigger do not exist. Production Neon remains unchanged on `0009`; current browser Agent OS behaviour remains as before. A code merge or website deploy must not apply the migration, create a worker login, deploy a Function, add a schedule or enable background execution. The queue admission quota migration (`0011`) is merged to GitHub `main` and passed isolated Neon acceptance, but is not applied to production. Provider-backed research adapters, model/API cost budgets and an approved credential path remain blockers before any pilot.

## 11. Research references checked on 2 December 2026

- Neon Functions overview, supported regions, Node.js 24 runtime, branch scoping and scale-to-zero: https://neon.com/docs/compute/functions/overview.md
- Neon Function Triggers, schedule payload and `parseTriggerDelivery`: https://neon.com/docs/compute/functions/triggers.md
- Neon Function security / production hardening: https://neon.com/docs/compute/functions/authentication.md
- Neon pricing and free Function allowances: https://neon.com/docs/introduction/plans.md
- Render Free service types: https://render.com/docs/free
- Render current worker compute pricing: https://render.com/pricing
- Gemini Developer API pricing and free-tier data-use caveat: https://ai.google.dev/gemini-api/docs/pricing
