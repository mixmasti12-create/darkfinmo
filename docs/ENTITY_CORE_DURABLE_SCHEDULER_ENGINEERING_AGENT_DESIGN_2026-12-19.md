# Entity Core Durable Scheduler and Engineering Agent — Design Proposal

## Verified continuation update — 21 December 2026 (post-PR #778)

**Current GitHub main:** `8df4bc8bb86d183b9f6aca62be652356122d5c7c` (PR #778 merge).
**Current-main verification:** DarkFinMo CI [50804281679](https://github.com/mixmasti12-create/darkfinmo/actions/runs/50804281679), browser smoke [50804281670](https://github.com/mixmasti12-create/darkfinmo/actions/runs/50804281670), GitLab mirror [50804281725](https://github.com/mixmasti12-create/darkfinmo/actions/runs/50804281725), and CircleCI all passed.
**Production deployment:** Render deployment `dep-dcki2g8473hc73e5c620` for exact main `8df4bc8…` is `build_in_progress` at this checkpoint. The last confirmed live deployment remains `dep-dckhp0c9v7es73bmupa0` on prior documentation commit `be33315f36ffe712001334cd3e158f1d7d53d351`. Do not call `8df4bc8…` live until Render reports that exact deployment `live`.

### Latest merged application/runtime change

- **PR #775:** cancellation now propagates through public, Finance & News, instrument, World Bank, source-page and technical research paths. Merged as `0af11b61427229c1e47becfbbc3ca788ecd2f873`.
- **PR #778:** simulator heartbeat renewal now caps expiry at the earlier of the task deadline and `issuedAtMs + maxLeaseDurationMs` (five minutes). Repeated heartbeats cannot extend a lease beyond its original five-minute tenure; the regression tests cover near-cap renewal and rejection at expiry. Merged as `8df4bc8bb86d183b9f6aca62be652356122d5c7c`.
- PR #778 exact-head push/PR core checks passed (typecheck, 2,204 tests, production build, built-server/API smoke); PR browser/account-isolation, isolated Agent OS Function package publication, Android Companion and CircleCI passed.

### Scheduler gates

- **S0/S1:** in-memory simulator and heartbeat lease tenure now use the same five-minute absolute lease ceiling enforced by S4 recovery validation.
- **S2:** transaction contract only; no production durable scheduler adapter or migration.
- **S3:** manual single-shot in-process runner only; disposable OS isolation, secret denial, hard resource controls and artifact redaction remain open.
- **S4:** PR [#769](https://github.com/mixmasti12-create/darkfinmo/pull/769) remains open and unmerged. Its last verified head was `cf1811dbee9859d70a19c21c8e2d2b2b43adb6f8` on base `be33315…`; that head had passed core, browser, Android and CircleCI checks, but `main` has since advanced to `8df4bc8…`. Rebase and rerun exact-head checks before merge. Independent review remains outstanding (zero review submissions and no inline review threads at the last check); do not self-approve or merge.
- **S5/S6:** independent security/governance review and a separate commissioning decision remain mandatory. No DB binding, scheduler worker, queue poller, timer, recovery executor or recurring schedule is enabled.

Older checkpoint text below this update is retained as dated history and must not override the verified current state above.


**Date:** 19 December 2026  
**Status:** Proposed; documentation only. No worker, recurring job, runner, production setting, or external side effect is commissioned by this document.  
**Scope:** Existing DarkFinMo Entity Core and Universal Agent Runtime only.

## 1. Purpose and boundary

This proposal defines the product-native continuity layer needed for Entity Core to resume bounded work without depending on a founder being continuously present. It is separate from the existing daily ChatGPT development cadence. It does not claim continuous execution or authorize production activation.

The scheduler is a control-plane capability of the existing Universal Agent Runtime. It must not become a second agent framework, a second identity system, or an independent chatbot. Entity Core remains the command surface; Commander owns task coordination; Risk Auditor remains an independent reviewer with veto authority.

Initial implementation should be an isolated, deterministic queue/state-machine library and test harness. Production persistence, authentication, infrastructure, hosted workers, and recurring execution are T2 commissioning work and remain out of scope until the designated governance path approves them.

## 2. Canonical work item

A scheduler work item must be a versioned, typed envelope containing:

- immutable task ID, tenant/owner scope, originating conversation/turn reference, parent/root task IDs, trace ID and schema version;
- objective, bounded plan revision, acceptance criteria and declared deliverable type;
- canonical employee or reviewed temporary-specialist identity, supervisor and independent reviewer;
- capability/tool allowlist and permission ceiling inherited from the existing authorization system;
- model policy/profile reference, privacy classification and allowed execution environment;
- creation time, not-before time, absolute deadline, maximum attempts, retry policy and execution budget;
- idempotency key, payload digest, evidence requirements and checkpoint version;
- cancellation/pause epoch and terminal reason.

Secrets, bearer tokens, raw credentials, private model prompts and unrestricted personal data must not be embedded in queue payloads. The queue carries references to authorized stores, not copied private memory. Node Agent OS, Browser Agent OS and Entity Core records remain separate.

## 3. State machine

Allowed states:

`created → queued → leased → running → checkpointed → queued`

Terminal states are `completed`, `failed`, `cancelled`, and `expired`. A task may also enter `paused` or `blocked` without losing its last durable checkpoint.

Every transition must be validated against the prior state, task version, owner scope, cancellation epoch and lease fencing token. Terminal states are immutable except for an append-only administrative correction event that does not rewrite prior evidence. A retry creates a new attempt record under the same task lineage; it does not erase failed attempts.

A task is complete only when its acceptance criteria have evidence-backed results and the required independent review has passed. A worker exit code, model response, progress event or empty result is not completion evidence.

## 4. Lease, fencing and idempotency

- Workers acquire a lease using an atomic compare-and-set transaction over task state/version. A lease contains worker identity, lease ID, monotonically increasing fencing token, acquisition time and expiry.
- Heartbeats extend only the currently held lease and cannot extend the task's absolute deadline or budget.
- Every write from a worker must present the current fencing token and expected task version. A stale worker is rejected even if it resumes after a network partition or long pause.
- Lease expiry makes work eligible for recovery; it does not itself prove that the prior worker stopped. Recovery must increment the fencing token before another worker may write.
- Idempotency keys are scoped to owner, task, capability and canonical input digest. A unique constraint/atomic reservation prevents duplicate external or durable effects.
- For non-idempotent operations, retries are prohibited unless the capability adapter supplies a verified deduplication or reconciliation contract. High-impact external actions remain separately human-authorized and disabled by default.
- Tool invocation reservations, receipts and evidence references are append-only and linked to task/attempt/employee/run identity.

## 5. Checkpoint and resume contract

A checkpoint is a bounded, versioned, integrity-checked record containing task and plan revision, current step, completed dependency IDs, durable evidence references, retry counters, remaining budget, cancellation epoch and a safe resume token. It must not contain credentials or unredacted private memory.

Checkpoint commit must be atomic with the state/version update. A checkpoint is valid only if its digest, schema, task binding, owner scope and evidence references validate. Unsupported schema versions fail closed and enter a recoverable blocked state.

On restart, recovery must:

1. enumerate expired leases and nonterminal tasks within the authorized scope;
2. fence the old worker before inspecting or reassigning work;
3. validate task, checkpoint and evidence integrity;
4. reconcile any in-flight invocation using its idempotency contract;
5. resume from the last committed checkpoint, not from model-generated recollection;
6. preserve failed/uncertain receipts and never synthesize success;
7. stop and surface a bounded failure if safe reconciliation is impossible.

A model switch or unload must not change Entity Core identity, task ID, accepted plan, permission ceiling or evidence lineage. The model is an inference adapter, not the source of task truth.

## 6. Pause, cancellation and stop controls

Controls must exist at task, employee, queue and system scope. A stop request increments a monotonic control epoch and prevents new leases immediately. Running tasks receive cancellation; adapters that ignore cancellation are fenced so late results cannot become successful evidence or write private stores.

Pause prevents new work and checkpoint-safe tasks from resuming. Resume requires a fresh policy/permission check and a current budget. Kill-switch operation must be independent of the model and worker process. Stop/pause events are durable, observable and tested during network partitions and worker crashes.

No agent, including Evolution, can change its own permission ceiling, disable the stop mechanism, remove audit evidence or override a Risk veto.

## 7. Budgets, fairness and free-first operation

Enforce per-task, per-employee, per-owner and global ceilings for wall time, attempts, concurrency, CPU/memory where measurable, storage, network bytes, model downloads and inference tokens where exposed. Unknown resource measurements must be labelled unknown; they must not be treated as unlimited capacity.

Scheduling should use bounded fair queues and priority aging to prevent starvation. Reserve capacity for cancellation, recovery and safety work. Apply backpressure when storage, queue depth, memory or provider quota crosses configured thresholds.

No paid fallback, hidden spend, quota evasion, account rotation or unmetered model download is permitted. Large model downloads require explicit user consent and successful resource preflight. Deterministic computation is preferred for arithmetic, parsing and validation. A quota or resource limit produces a clear blocked/degraded result, not an unapproved provider switch.

## 8. Engineering Agent workflow

The Engineering Agent is a bounded capability within Entity Core/Universal Agent Runtime:

1. read current main, open PRs, branch heads, exact-head checks, reviews, mergeability and verified deployment evidence;
2. read the authoritative execution plan and operating-model charter;
3. select the earliest dependency-ready work unit using impact, risk, dependencies and duplicate detection;
4. produce a file-scoped plan with acceptance tests, budget, rollback and independent reviewer;
5. create an isolated branch/workspace from a verified base SHA;
6. edit only the approved file set and run tests/builds in an isolated ephemeral runner;
7. diagnose failures with bounded retries; preserve logs and receipts with secrets redacted;
8. create a reviewable PR and bind CI evidence to the exact tested head SHA;
9. monitor checks/reviews and revalidate the head before any further action;
10. checkpoint all state needed to resume after interruption.

It must never execute arbitrary repository code on the production web server. GitHub, Render and database secrets must be unavailable to model context, tool output and build logs. CI artifacts must be access-controlled and scrubbed. The agent cannot approve its own PR. A PR is not merged merely because CI is green; release controls, independent review, branch protection, rollback/canary and all applicable governance gates must be verified.

## 9. Observability and evidence

Expose bounded operational metrics: queue age/depth, lease acquisition/expiry, heartbeat failures, stale-write rejections, checkpoint success/failure, retry counts, cancellation latency, recovery outcomes, budget consumption, model load/download bytes, task completion and independent-review outcomes.

Every status projection must link to a durable task/attempt/evidence reference. Logs must be structured, redacted and retention-limited. Never expose private memory, credentials, raw environment variables or unrelated tenant data in user-facing chat. Entity Core chat should present the useful deliverable and concise limitations, not raw worker logs.

## 10. Backup, recovery and disaster testing

Before commissioning, define encrypted backup scope, key custody, retention, restore permissions, recovery-point objective and recovery-time objective. Backups must preserve task/evidence consistency and tenant boundaries. Test restore in an isolated environment, including interrupted writes, duplicate delivery, stale leases, clock skew, schema mismatch, corrupted checkpoint, unavailable model artifact and unavailable external source.

A restore must not replay external side effects. Non-idempotent operations require reconciliation and remain blocked pending human authorization. Record measured recovery results; do not claim durability from design documentation alone.

## 11. Security and governance gates

Production activation is prohibited until independent reviewers verify:

- authenticated worker identity, tenant isolation and least-privilege tool scopes;
- secret isolation from models, logs and artifacts;
- fencing, idempotency, atomic state transitions and safe late-result rejection;
- independent Risk veto and non-self-approval;
- quotas, resource metering, free-tier acceptance and no-paid-fallback tests;
- task/queue/system stop and pause controls under fault injection;
- monitoring, alerting, backup, restore and incident response;
- isolated execution runner and artifact retention controls;
- branch protection, required checks, independent review and rollback/canary controls for Engineering Agent PRs;
- explicit commissioning by the designated governance path.

If an authorized steward is unavailable, T2 decisions remain queued while unrelated T0/T1 work continues. The founder is not assumed to be the only possible steward.

## 12. Incremental implementation and acceptance sequence

**S0 — Pure contracts:** define typed work item, state transitions, lease/fencing and idempotency interfaces without production persistence. Unit tests cover illegal transitions, duplicate reservations, stale fencing tokens and terminal immutability.

**S1 — Deterministic in-memory simulator:** fault-inject worker crash, duplicate delivery, clock skew, lease expiry, late tool return, cancellation race and checkpoint corruption. Synthetic evidence only.

**S2 — Durable adapter contract:** define transactional requirements and conformance tests for a future persistence adapter. Do not modify production schema or apply migrations.

**S3 — Isolated runner contract:** prove disposable workspace execution, secret denial, bounded retries, artifact redaction and exact-head CI binding using synthetic repositories or safe fixtures.

**S4 — Recovery and observability:** measure checkpoint/restart correctness, stop latency, queue fairness, restore behavior and budget enforcement.

**S5 — Independent security and governance review:** close all T2 findings and document steward/maintainer approval route.

**S6 — Commissioning decision:** only after every gate above passes may the designated governance path consider activation. This document itself is not approval to activate.

Evidence classes must remain separate: design review, unit tests, synthetic fault-injection, isolated-runner acceptance, real-device tests, production operational measurements and owner acceptance. No class substitutes for another.

## 13. Explicit non-goals

This proposal does not authorize production workers, hosted schedules, Android background execution, production database changes, Render changes, manual deployments, paid services, broker access, real-money or paper trading, purchases, external communications, credential changes, destructive operations, or any weakening of the existing Entity Core architecture and governance.
## 14. S0/S1 implementation tracking — 21 December 2026

PR #760 has merged into GitHub main as `4d8d21f1ab4c19d6e1861b2b0c9a02f97576f46a`. This completes the initial isolated scheduler contract/simulator slice:
- `src/entity-core-scheduler-simulator.mjs` defines a pointer-only versioned work envelope, state graph, bounded resource budgets, in-memory lease/fencing simulator, checkpoint references, owner-scoped cancellation, pause/stop and deterministic queue ordering with priority aging.
- `scripts/entity-core-scheduler-simulator.test.mjs` covers pointer-only envelope validation, rejected unknown payloads/credentials/unbounded budgets, terminal immutability, owner-scoped idempotency, starvation protection, stale-lease rejection after replacement claims, deadline-bounded heartbeat, checkpoint/requeue, evidence-bound completion with an independent Risk Auditor receipt, owner cancellation and pause/stop.
- Type declarations are provided in `src/entity-core-scheduler-simulator.d.mts`; the focused test suite is included in the existing `npm test` command.
- Exact PR-head validation passed on `d12b3139258bd7e551193a65442181ce3a90ab28`: DarkFinMo CI run [50772715704](https://github.com/mixmasti12-create/darkfinmo/actions/runs/50772715704), broad browser smoke [50772715691](https://github.com/mixmasti12-create/darkfinmo/actions/runs/50772715691), Android Companion [50772715690](https://github.com/mixmasti12-create/darkfinmo/actions/runs/50772715690), and CircleCI `ci/circleci: verify` passed.

**Evidence boundary:** This is a pure-contract and in-memory deterministic simulation only. It performs no network or filesystem I/O, creates no timers or workers, connects to no IndexedDB or production persistence, does not register with the Universal Agent Runtime, polls no queue, schedules no recurring work and grants no permissions. Passing unit tests do not establish durable persistence, transactional compare-and-set, cross-process fencing, crash recovery, isolated runner security, production monitoring, backup/restore, device compatibility or any background execution. Synthetic simulation outcomes are not operational evidence. It does not activate existing Node Agent OS recurring schedule machinery or add a second scheduler service.

**Remaining sequence:** S2 defines and tests a transactional durable-adapter contract without applying a production migration. S3 qualifies a disposable isolated runner and secret/artifact boundaries. S4 fault-tests recovery, observability, budgets and fairness. S5 requires independent security/governance review. S6 remains a separate explicit commissioning decision. No production worker or schedule is authorized by S0/S1.

The scheduler remains a control-plane capability of the existing Entity Core / Universal Agent Runtime. Entity Core remains the command surface; Commander coordinates; Risk Auditor retains independent veto; Evolution stays advisory and owner-triggered. The six permanent employee identities and the three distinct stores/workspaces remain unchanged.


## 15. Verified implementation update — 21 December 2026 (post-PR #775)

**Repository:** `mixmasti12-create/darkfinmo`.  
**GitHub main:** `be33315f36ffe712001334cd3e158f1d7d53d351` (PR #776 documentation reconciliation).  
**Application-source change:** `0af11b61427229c1e47becfbbc3ca788ecd2f873` (PR #775).  
**Verified live production:** Render deployment `dep-dckhp0c9v7es73bmupa0` is live on exact GitHub-main SHA `be33315f36ffe712001334cd3e158f1d7d53d351`, confirmed 21 December 2026.

- **PR #775:** merged cancellation propagation through public research, Finance & News, instrument search, World Bank retrieval and page capture. Exact-head CI, browser smoke, signed-in owner-review, real-source/Evolution qualification and CircleCI passed. Post-merge main CI, browser smoke, real-source/Evolution qualification, GitLab mirror and CircleCI passed.
- **S0/S1:** in-memory simulator and deterministic lifecycle tests are in main.
- **S2:** serializable durable-adapter contract is in main; no real DB adapter, migration or database conformance proof.
- **S3:** manual one-task runner is in main but remains an injected in-process executor. Disposable isolation, secret denial, filesystem/network/resource controls, forceful cancellation, artifact protections and isolated fault injection are not accepted.
- **S4:** PR [#769](https://github.com/mixmasti12-create/darkfinmo/pull/769) is open at head `cf1811dbee9859d70a19c21c8e2d2b2b43adb6f8`, based on current GitHub main `be33315f36ffe712001334cd3e158f1d7d53d351`. It provides read-only recovery assessment and allowlisted aggregate observations. Restored queued records at the attempt ceiling now fail closed as `attempt_limit_reached`, with regression coverage. Exact-head DarkFinMo CI, browser/workspace smoke, Android Companion, CircleCI and isolated Agent OS Function bundle publication all passed. No independent review is recorded.
- **S5/S6:** independent security/governance review and a separate commissioning decision remain mandatory.
- **Repository governance:** main branch metadata reports `protected=false` and required status-check enforcement off.

The S4 module does not mutate scheduler state, connect to a durable adapter, persist telemetry, execute recovery, register a worker, create timers, poll queues or activate production scheduling. A green test suite, merge or Render deployment does not commission background execution. Continue only after S3 isolation, real adapter conformance, adapter-backed recovery/fault tests, independent review and explicit commissioning. Final owner sign-in/verification stays P9.
