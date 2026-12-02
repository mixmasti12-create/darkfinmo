# Persistent Agent Core — server execution architecture

**Research and design checkpoint:** 2 December 2026  
**Status:** Migrations `0010_agent_os_persistent_execution.sql` and `0011_agent_os_account_quotas.sql`, the worker, bounded Data Scout adapter, redacted lifecycle telemetry, provider rate-limit retry handling and lease-rejection reporting guard are merged into GitHub `main` at `1d57030215642a8f9cfc977a474c66a905e0964f` (PR #138). Both migrations passed isolated Neon acceptance and were applied to production Neon `main` on 2 December 2026. The live website release is Render deploy `dep-dc7tnfjm8hqs73djjo7g` (mirror commit `2efbc83ae582fa53c79da5028d3aab77dac5a17e`). GitHub main CI run `46844934767` passed application verification and the dependency-complete Node 24 Function bundle job. Bundle SHA-256: `33284d4901ab7d6dfc0935a315d85d54d4bcbe648c72a4d73103a25427ab64dc`. Neon Function `agentosworker` deployment 7 on isolated branch `br-autumn-silence-bi9cfjdj` reports `completed`. It remains uncommissioned and disabled, has no dedicated worker database URL and has no trigger. Production has no Function or schedule.
**Production boundary:** Production queue execution remains manual-only by default. The restricted worker role is `NOLOGIN`; no worker LOGIN credential, Neon Function, schedule trigger, model provider or provider secret is installed.

## 1. Executive decision

The lowest-cost technically plausible route to background execution remains a branch-scoped Neon Function invoked by a Neon schedule trigger. The database contract and deterministic-only Function source prototype are in GitHub `main`. Neither action deploys or activates the runtime. The current DarkFinMo Neon project is in `aws-ap-southeast-1` (Singapore), which is among the published Neon Functions regions. The current Render Free service must not be repurposed as a worker: Render documents that only web services, Postgres and Key Value are eligible for Free instances; its pricing page lists the smallest worker compute at USD 7/month.

Neon Functions are event-driven, not a permanent daemon. They can run when invoked and scale to zero between requests. The published Free allowance is 10 active Capacity-Hours, 400 waiting Capacity-Hours and 1 million invocations per month. These allowances are subject to account-wide and per-project limits. The schedule frequency and maximum work per invocation must be selected from measured CPU and waiting usage, not assumed from the allowance.

This is only an execution-host decision. It does not solve model inference. The browser's WebGPU/WebLLM kernel and browser IndexedDB are unavailable to a cloud Function after the page closes. The backend must therefore use either:
1. a server-side provider adapter whose credentials and terms have been explicitly approved; or
2. a deterministic, non-generative workflow that does not claim generative reasoning.

Neon's AI Gateway requires prepaid credits and is not a zero-cost default. Google's Gemini Developer API currently publishes a free tier for selected models, but marks free-tier submitted content as used to improve products. It is a candidate only for public-source research content after data-minimization and provider review. Private account data, authentication tokens, user secrets and personal records must not be sent to that free tier. A server-side API key would be required; none is configured or included here.

## 2. Verified production baseline

The following state was read from GitHub, Render and the live Neon production branch on 2 December 2026:

- GitHub repository: `mixmasti12-create/darkfinmo`, source of truth `main`. Migrations 0010 and 0011 and the worker source prototype are merged.
- Render website: `darkfinmo-production`, Free plan, region Singapore, linked to the GitLab mirror branch `deploy/github-main-snapshot-2026-11-11`, automatic deploy disabled. Render auto-deploy is disabled; source releases are synchronized from GitHub `main` to the GitLab mirror and deployed manually after the configured validation command passes.
- Neon production project: `summer-thunder-19070390`; primary branch `br-withered-dust-big1cizz` (`main`); region `aws-ap-southeast-1`; subscription `free_v3`.
- Production Neon migrations 0008, 0009, 0010 and 0011 are applied. The public schema contains 20 base tables.
- Production queue and event records were empty at verification. Migration 0010 installed the consent-event table, single worker-slot row, bounded lease/result fields, claim/consent/cancel lifecycle RPCs, and restricted NOLOGIN roles. Migration 0011 installed private daily/active quota ledgers and two quota triggers.
- Post-migration verification confirmed RLS on the consent, worker-slot and quota tables; `agent_os_worker` is NOLOGIN and non-privileged, has no direct queue or quota-table privileges, and can call only its worker RPC contract. `authenticated` cannot execute the claim RPC or directly read quota ledgers. The slot is empty and no task has been moved out of `manual_only`.
- Isolated Neon Function `agentosworker` deployment 7 on child branch `br-autumn-silence-bi9cfjdj` reports `completed` with Node.js 24, from merged `main` commit `1d57030215642a8f9cfc977a474c66a905e0964f`. The CI-built bundle passed standalone import and unauthenticated-trigger rejection checks. The worker now checks the boolean returned by `fail_agent_os_job`; a rejected transition returns HTTP 409 and a redacted lease-loss event instead of a false failed status. Tests cover task-error and oversized-output rejections. The Function remains disabled and uncommissioned, has no dedicated worker database URL and no trigger; no authenticated trigger or database-backed job has been invoked. Production Function and trigger lists are empty. No production worker LOGIN credential, model/provider secret or automatic execution service exists.
- The current `server.mjs` has no server-side queue polling/claim route. Existing browser Agent OS execution and Entity Core remain foreground/browser-local.

This is the verified production boundary: guarded database execution primitives are installed, but no hosted worker is operating.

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

**Gate A — source and schema design and production schema installation:** migrations 0010 and 0011 are merged and applied to production Neon after isolated acceptance. Production verification confirms consent-bound lifecycle RPCs, private RLS-protected quota ledgers, 12/day and 3-active limits, quota triggers and restricted NOLOGIN roles. Remaining review items include independent SECURITY DEFINER review, provider/data-class enforcement and model/API usage budgets.

**Gate B — isolated branch implementation (initial acceptance passed):** migration `0010` was applied to a fresh child branch `br-noisy-rain-bixa945l` from production `main`. Catalog inspection confirmed the two roles are NOLOGIN, NOSUPERUSER and NOBYPASSRLS; authenticated/anonymous cannot execute worker RPCs; the worker role has no direct queue or consent-table privileges; authenticated INSERT is restricted to six request fields; and owner RLS remains scoped. Synthetic tests covered successful completion with a matching result digest, stale-token rejection, per-account row isolation, objective/consent expiry, lease expiry, retry/failure, cooperative cancellation and concurrent claim serialization (one global job only). Test-only role membership was revoked after execution. This is not production application.

**Gate C — isolated Function package deployed; authenticated commissioning still pending:** the Neon Function handler uses `parseTriggerDelivery`, strict schedule-name, branch-ID and exact database-host pins, worker role inspection, one-claim-per-invocation behavior, cancellation/lease/result handling and bounded deterministic/source-collection adapters. Structured JSON telemetry is allowlisted and redacted; events cover accepted/config-blocked invocations, identity, idle queues, start, cancellation, lease loss, failure, completion and worker errors. PR #138 checks failure-RPC booleans: a rejected task-failure or oversized-output transition now emits `job_lease_lost` and returns HTTP 409 `lease_not_failed`, not a false HTTP 200 failed status. The outer error handler also records when its best-effort failure transition is rejected. Regression tests cover both rejected transition paths. GitHub PR #138 merged as `1d57030215642a8f9cfc977a474c66a905e0964f`; main run `46844934767` passed application verification and Function packaging. Neon Function `agentosworker` deployment 7 on isolated branch `br-autumn-silence-bi9cfjdj` is `completed`, with worker enablement retained disabled, no dedicated worker DB URL and no trigger. No live authenticated invocation has verified its deployed output or database lifecycle. On separate isolated branch `br-noisy-rain-bixa945l`, a temporary restricted LOGIN had previously completed a synthetic deterministic task and was then disabled/revoked. Still required: separately authorize a temporary restricted LOGIN on the Function's own branch, run one authenticated trigger delivery and verify a synthetic job's claim/start/renew/cancel-or-complete lifecycle, then remove the login and trigger. No production Function, credential or trigger exists.

**Gate D — explicit activation review (worker activation still blocked):** review the production schema, role privileges, Function source, trigger schedule, provider terms, quota estimates, budget defaults, rollback plan and observability. The user has authorized and migrations 0010/0011 are installed. Separate approval is still required before provisioning a production worker LOGIN credential, deploying the production Function, configuring a provider credential or enabling a production schedule trigger. Each action is a distinct approval point.

**Gate E — limited production pilot:** only after Gate D, enable a low-frequency trigger with one global concurrency, one task per invocation, strict budgets and a short pilot window. Prove a task can be queued with consent, claimed exactly once, cancelled, completed, recovered after worker interruption, and read only by its owner. Disable the trigger automatically when budget, error-rate or safety thresholds are crossed.

No gate is passed by a successful build alone. No always-on claim is permitted until production evidence verifies the full lifecycle.

## 10. Decision for this release

Migrations 0010 and 0011 are merged and applied to production Neon with post-migration checks passed. Production enforces per-account queue limits of 12 new tasks per UTC day and 3 non-terminal tasks at a time; queue execution remains manual-only by default and consent-bound. The worker source supports deterministic `finance_calculation` plus bounded Data Scout source collection from a user-supplied official-finance URL; it does not yet produce AI summaries or forecasts. A dependency-complete Neon Function package is deployed successfully on an isolated branch, but remains disabled without a DB login or trigger. Production has zero Functions and triggers. Provider-backed AI analysis, model/API budgets, authenticated isolated lifecycle testing, observability, recovery drills and a separate production worker activation review remain blockers before any hosted pilot.

## 11. Research references checked on 2 December 2026

- Neon Functions overview, supported regions, Node.js 24 runtime, branch scoping and scale-to-zero: https://neon.com/docs/compute/functions/overview.md
- Neon Function Triggers, schedule payload and `parseTriggerDelivery`: https://neon.com/docs/compute/functions/triggers.md
- Neon Function security / production hardening: https://neon.com/docs/compute/functions/authentication.md
- Neon pricing and free Function allowances: https://neon.com/docs/introduction/plans.md
- Render Free service types: https://render.com/docs/free
- Render current worker compute pricing: https://render.com/pricing
- Gemini Developer API pricing and free-tier data-use caveat: https://ai.google.dev/gemini-api/docs/pricing
