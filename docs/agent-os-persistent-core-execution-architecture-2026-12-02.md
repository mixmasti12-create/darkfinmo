# Persistent Agent Core — server execution architecture

**Research and design checkpoint:** 2 December 2026  
**Status:** Architecture reviewed; implementation and activation are not authorized by this change.  
**Production boundary:** The existing account queue remains `manual_only`. No worker, Function, trigger, migration, model provider, secret, environment variable or database permission is enabled or changed by this document.

## 1. Executive decision

The lowest-cost technically plausible route to background execution is a branch-scoped Neon Function invoked by a Neon schedule trigger. The current DarkFinMo Neon project is in `aws-ap-southeast-1` (Singapore), which is among the published Neon Functions regions. The current Render Free service must not be repurposed as a worker: Render documents that only web services, Postgres and Key Value are eligible for Free instances; its pricing page lists the smallest worker compute at USD 7/month.

Neon Functions are event-driven, not a permanent daemon. They can run when invoked and scale to zero between requests. The published Free allowance is 10 active Capacity-Hours, 400 waiting Capacity-Hours and 1 million invocations per month. These allowances are subject to account-wide and per-project limits. The schedule frequency and maximum work per invocation must be selected from measured CPU and waiting usage, not assumed from the allowance.

This is only an execution-host decision. It does not solve model inference. The browser's WebGPU/WebLLM kernel and browser IndexedDB are unavailable to a cloud Function after the page closes. The backend must therefore use either:
1. a server-side provider adapter whose credentials and terms have been explicitly approved; or
2. a deterministic, non-generative workflow that does not claim generative reasoning.

Neon's AI Gateway requires prepaid credits and is not a zero-cost default. Google's Gemini Developer API currently publishes a free tier for selected models, but marks free-tier submitted content as used to improve products. It is a candidate only for public-source research content after data-minimization and provider review. Private account data, authentication tokens, user secrets and personal records must not be sent to that free tier. A server-side API key would be required; none is configured or included here.

## 2. Verified production baseline

The following state was read from GitHub, Render and the live Neon production branch on 2 December 2026:

- GitHub repository: `mixmasti12-create/darkfinmo`; current `main` at the time of review: `9a43eb4debe9fcf0a0d4c1222be783e4183f8fad`.
- Render website: `darkfinmo-production`, Free plan, region Singapore, linked to the GitLab mirror branch `deploy/github-main-snapshot-2026-11-11`, automatic deploy disabled.
- Render's latest deploy at review time was `dep-dc7qpd97lnhs73828550`, status `live`, from mirror commit `560bb6ae9e367f47947ab3e0fbadd9d436279dbb`.
- Neon production project: `summer-thunder-19070390`; primary branch `br-withered-dust-big1cizz` (`main`); region `aws-ap-southeast-1`.
- Production queue tables `agent_os_job_queue` and `agent_os_job_events`, plus `agent_os_cloud_snapshots`, existed with the expected columns and constraints. Their row counts were all zero at review time.
- Live queue policies were owner-scoped. `authenticated` had queue SELECT/INSERT and event SELECT only; it had no direct queue UPDATE/DELETE or event INSERT/UPDATE/DELETE grant. The cancel RPC was executable by `authenticated`, not `anonymous`. The audit trigger function was not directly executable by either API role.
- Existing migration `0009_agent_os_job_queue.sql` fixes `execution_policy='manual_only'` and status to `queued | cancelled`; there is no claim or execute function.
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

The current schema is intentionally immutable for this phase. A later migration (provisionally `0010_agent_os_execution_control.sql`) must be reviewed on an isolated Neon branch before it can be applied anywhere.

The next schema should retain a deny-by-default policy. A background task must require explicit user consent attached to that exact job; a global setting must not silently authorize every existing or future task. Consent should record the authenticated account, task id, consent timestamp, policy version, execution purpose and provider/data class. Editing the objective or changing task type after consent must invalidate consent.

Proposed lifecycle:

- `queued_manual`: existing default; never claimable.
- `queued_authorized`: explicitly opted-in and eligible after policy validation.
- `leased`: atomically claimed by one worker invocation with a unique lease token and expiry.
- `running`: worker has started the bounded task.
- `cancel_requested`: account owner has asked a running task to stop.
- `succeeded`, `failed_retryable`, `failed_terminal`, `cancelled`, `expired`: terminal or recoverable states with explicit transitions.

The future database contract must provide atomic, owner-independent worker RPCs for claim, lease renewal, completion, retry/failure and cooperative cancellation. Claim must be transactionally serialized (for example, row locking with `SKIP LOCKED`) and must only return jobs with valid per-job consent. A claim returns a cryptographically random lease token; every subsequent mutation must match both job id and lease token. An expired lease may be reclaimed only within a fixed attempt limit.

No worker should have raw SELECT/UPDATE/DELETE rights on user tables. Preferred shape: a separate, least-privilege worker database role which can execute a small set of hardened `SECURITY DEFINER` functions, and nothing else. The current Neon Function-injected `DATABASE_URL` must not be assumed least-privileged; the deployment design must prove the identity and privileges of its actual database connection. Any worker credential would be a server-side secret and requires an explicit setup/rotation plan. Do not reuse the `neondb_owner` credential as an unreviewed worker identity.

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

**Gate A — source and schema design (not complete):** finalise state transitions, account consent model, worker role, grants, function auth path, budgets and failure semantics. Review all SECURITY DEFINER SQL, pinned search paths, object qualification, function ownership and grants.

**Gate B — isolated branch implementation:** write migration `0010`; apply only to a fresh child branch; inspect all columns, indexes, RLS policies, grants, default privileges, function ACLs and trigger definitions. Verify that `authenticated` still cannot claim, update or delete queue records and that a worker credential cannot read user profile/snapshot/watchlist tables.

**Gate C — non-production Function validation:** implement the Function and unit tests, but deploy only on an isolated branch with no production trigger. Exercise forged headers, malformed bodies, duplicate delivery, duplicate claims, concurrency, expired lease, user cancellation, worker restart, timeouts, quota exhaustion, provider denial and output validation. Verify logs contain no secrets.

**Gate D — explicit activation review:** show the final migration diff, role privileges, Function source, trigger schedule, provider terms, quota estimates, budget defaults, rollback plan and observability. Require separate user approval before applying production migration, installing a production credential, deploying a production Function or enabling a production trigger. Each action is a distinct approval point.

**Gate E — limited production pilot:** only after Gate D, enable a low-frequency trigger with one global concurrency, one task per invocation, strict budgets and a short pilot window. Prove a task can be queued with consent, claimed exactly once, cancelled, completed, recovered after worker interruption, and read only by its owner. Disable the trigger automatically when budget, error-rate or safety thresholds are crossed.

No gate is passed by a successful build alone. No always-on claim is permitted until production evidence verifies the full lifecycle.

## 10. Decision for this release

This change records the architecture and guards the existing manual-only contract. It does **not** implement or activate Gate B–E. The current queue and production Neon schema remain unchanged; current browser Agent OS functionality continues to work as before. The next code phase should implement the worker contract and isolated migration only after the design/security review is complete. No production worker or trigger should be enabled implicitly by a merge or deploy.

## 11. Research references checked on 2 December 2026

- Neon Functions overview, supported regions, Node.js 24 runtime, branch scoping and scale-to-zero: https://neon.com/docs/compute/functions/overview.md
- Neon Function Triggers, schedule payload and `parseTriggerDelivery`: https://neon.com/docs/compute/functions/triggers.md
- Neon Function security / production hardening: https://neon.com/docs/compute/functions/authentication.md
- Neon pricing and free Function allowances: https://neon.com/docs/introduction/plans.md
- Render Free service types: https://render.com/docs/free
- Render current worker compute pricing: https://render.com/pricing
- Gemini Developer API pricing and free-tier data-use caveat: https://ai.google.dev/gemini-api/docs/pricing
