# Task-Scoped Model Evidence and Complexity Benchmarks

**Status:** Stages 0–3 implemented on `main`; benchmark commissioning and real-cohort qualification remain open  
**Original plan:** 7 December 2026  
**Last verified:** 11 December 2026  
**Main checkpoint:** `e55c39abe15965bd01b9292a9b0da84894918c09`

## Objective

Add task-specific model telemetry and complexity-specific benchmark evidence to Node Agent OS, Browser Agent OS/Mission Control, and Entity Core. Each runtime continues to own its own task records, invocation history and benchmark history. A shared pure policy may consume a normalized, runtime-scoped projection, but the underlying private ledgers are never copied or merged.

Evidence capture comes first. Advisory policy v3 remains unchanged; v4 is a later gate after exact task/complexity evidence exists.

## Source audit

| Runtime | Task owner record | Existing task identity | Invocation lineage | Missing evidence |
|---|---|---|---|---|
| Node Agent OS | Local SQLite `agent_tasks` | `task_type` | `model_inference_runs.source_runtime/source_task_id/source_step_id` | No task complexity; task-scoped query does not yet verify the complete cohort |
| Browser Agent OS | Its own IndexedDB task store | `taskType` | `missionId/taskId/taskRunId/stepId` in its own invocation store | No task complexity; Commander planning may have only mission scope |
| Entity Core | `EntityTaskRecord` in its private IndexedDB state | `capabilityId` | Private `model-invocations` store has task/step IDs | No explicit complexity; Entity Core capability IDs are not Agent OS task types |

Node-side calls made by Entity Core already carry `sourceRuntime: entity-core`; they must not be counted as Node Agent OS task evidence. Entity Core browser-local invocations are restricted to its own WebGPU provider. Browser Agent OS has a separate IndexedDB ledger.

## Evidence contract

Each eligible record must resolve to an authoritative task in the same source runtime and role. The bounded projection contains:

- contract version and source runtime (`node-agent-os`, `browser-agent-os`, `entity-core`);
- agent ID, provider ID/kind, model ID and verified artifact identity where available;
- source task ID plus optional run/step ID;
- task type/profile namespace and explicit complexity;
- settled status, finite measured duration and UTC timestamp.

The cohort key is:

`sourceRuntime + agentId + taskType + complexity + providerId + modelId`

A task ID alone is not enough. Verify task ownership and task type in the owning runtime. Never resolve a foreign task ID against another runtime's task table. Entity Core capability IDs stay in an Entity Core namespace; they must not be silently relabelled as Agent OS finance workloads.

### Complexity is explicit

Allowed values: `routine`, `standard`, `complex`. Missing or invalid values remain `unclassified`, never default to `standard`.

Complexity is an explicit, validated attribute on the authoritative task record. Do not infer it from prompts, objective wording, model output, token counts, task duration or selected model. A Commander-generated plan may propose a label later, but it is not measured complexity until it passes an explicit approval/confirmation step. Historical tasks and invocations stay unclassified; no retroactive backfill.

### Runtime-private evidence

No replication or merging of Node, Browser Agent OS and Entity Core invocation or benchmark records. Each adapter reads only its own task and evidence stores. The paired-local Node endpoint may retain explicitly Entity Core-originated invocation metadata under `sourceRuntime=entity-core`, but must not mix it with Node Agent OS cohorts. The projection excludes prompts, responses, objectives, task inputs, source excerpts, credentials, raw errors and model output. Hashes are for audit, not a quality score.

### Preserve v3

Do not change `advisory-local-model-selection-v3` semantics or old receipts. Introduce v4 separately. Missing task lineage, unknown task type, unclassified complexity, stale benchmark, insufficient samples, provider/runtime mismatch or invalid artifact identity must fail closed for workload-specific ranking. Agent-wide measurements must never be substituted silently for task-specific performance.

## Workload benchmark design

The existing seven-case suite is role-level readiness evidence, not a task-type/complexity benchmark.

A separate receipt binds to suite ID/version, runtime, agent, exact task type/profile, complexity, provider/model/artifact identity, bounded case IDs, expected assertions, critical-case markers, outcomes, quality score, evaluator, UTC time and immutable receipt hash. Risk Auditor review status is recorded where required.

Start with deterministic synthetic fixtures. They can measure structured-output compliance, evidence discipline, calculation reproducibility, abstention, permission boundaries, uncertainty reporting and task-process quality. They do not prove factual market accuracy, profitability or live research effectiveness. Those require separate time-stamped, permitted real-source acceptance runs.

No scoring threshold is chosen here. Each suite must publish its cases, rubric, sample minima, critical failures, freshness window and reviewer requirements before its profile is eligible for v4.

## Staged implementation and exit evidence

### Stage 0 — Shared contract and pure policy [IMPLEMENTED]
Implemented in PR #278. Runtime IDs, task-profile namespaces, complexity labels, settled statuses, normalizer and v4 cohort key are frozen in the shared evidence contract. Tests cover ID collisions, owner/role mismatch, invalid complexity, stale/duplicate records and missing lineage. Policy v3 remains unchanged.

**Exit:** Contract tests pass; runtime stores and recommendation behavior are unchanged.

### Stage 1 — Node Agent OS [IMPLEMENTED]
Implemented: the additive Node SQLite task complexity field and runtime-owned evidence projection preserve historical rows as unclassified. Task type/complexity are derived from the authoritative local task row, with task/agent ownership enforced; foreign task IDs are not resolved locally. The task-scoped recommendation path filters by runtime, role, type, complexity, provider, model and bounded time range.

**Exit:** SQLite migration/restart tests and runtime-isolation tests pass.

### Stage 2 — Browser Agent OS [IMPLEMENTED]
Implemented: Browser-owned tasks carry optional explicit complexity; legacy rows remain unclassified. Task type/complexity are recorded from the active task/run in the Browser Agent OS evidence projection. Mission-only Commander planning calls remain outside task-specific cohorts; Browser evidence stays in its IndexedDB store.

**Exit:** IndexedDB upgrade, active-run ownership, reload persistence and isolation tests pass.

### Stage 3 — Entity Core [IMPLEMENTED]
Implemented: Entity Core task records carry explicit complexity while retaining `capabilityId` in its own namespace. Browser WebGPU evidence resolves the task from Entity Core state; paired-local invocation lineage retains `sourceRuntime=entity-core` and is not counted in Node Agent OS cohorts. The browser-local provider restriction remains.

**Exit:** Entity Core IndexedDB reload/migration, companion source-runtime and private-ledger boundary tests pass.

### Stage 4 — Workload benchmark commissioning and policy v4 [PARTIALLY IMPLEMENTED]
The v4 advisory policy is implemented in `agent-os/model-selection-policy-v4.mjs`. Routine selection requires at least five distinct recent settled tasks in the exact runtime/role/profile/complexity/provider/model cohort, fresh role-readiness evidence, at least 80% equal-weight per-task invocation reliability and finite measured latency. Standard and complex workloads remain blocked until exact profile-specific benchmark suites and Risk Auditor-reviewed receipts are commissioned. V4 cannot assign a model, load/download a model, start inference or enable fallback.

**Exit:** v4 fails closed without exact matching receipts/samples; v3 remains separately available.

### Stage 5 — Cross-runtime acceptance [PARTIALLY IMPLEMENTED]
Runtime isolation, role/task ownership, explicit unclassified-history behavior and selected reload/restart cases are tested. Full cross-device/host-loss reconstruction and exact all-work-unit acceptance remain open. Real-source quality must be tested separately from synthetic receipts. Physical Android acceptance and production worker commissioning remain independent gates.

## Required tests

1. Task ID resolves only in its owner runtime; same-valued IDs in another store never match.
2. Agent, task owner, type, runtime, provider and complexity agree.
3. Missing/invalid/unapproved complexity is unclassified and excluded from cohorts.
4. Historical rows remain unclassified after additive migrations.
5. Failed invocations affect reliability only within their exact cohort; only valid durations affect latency.
6. Duplicate/replayed IDs and stale timestamps cannot inflate samples.
7. No prompt, response, source excerpt, objective, raw input or raw provider error enters the projection.
8. Recommendation cannot assign, load, download, infer or enable cloud fallback.
9. A runtime's evidence cannot satisfy another runtime's gate.
10. Synthetic benchmark success is never represented as factual market accuracy or investment performance.

## Implementation status on main — 11 December 2026

The original stages 0–3 are implemented across the three runtime-owned stores and adapters:

- **Stage 0 — shared evidence contract and pure policy:** merged in PR #278. Runtime identifiers, task-profile namespaces, complexity normalization, settled states and exact cohort rules are shared as pure contracts; the v3 policy remains separate.
- **Stage 1 — Node Agent OS:** its SQLite task evidence projection and task-scoped v4 recommendation path are implemented. The authoritative Node task record supplies task type and explicit complexity; historical rows are not backfilled.
- **Stage 2 — Browser Agent OS:** its IndexedDB task/run/invocation evidence projection and v4 recommendation path are implemented in its own store. Mission-only planning calls do not become task evidence.
- **Stage 3 — Entity Core:** its account-bound task and private model/tool/Risk evidence projection and v4 recommendation path are implemented in the Entity Core namespace. Entity Core capability IDs remain separate from Agent OS task types. PR #478 corrected missing/invalid complexity to `unclassified` rather than silently treating it as routine.
- **Task-specific v4 policy:** present in `agent-os/model-selection-policy-v4.mjs`. It remains advisory and cannot assign models, load/download a model, start inference, or enable cloud fallback.

### Current v4 acceptance gates

- Routine selection requires at least five distinct settled tasks in the exact runtime/role/task-profile-or-capability/complexity/provider/model cohort within the 30-day freshness window, valid role-readiness evidence, at least 80% equal-weight per-task invocation reliability and finite measured latency.
- Standard and complex profiles remain blocked with `task_benchmark_required` until an exact profile-specific versioned benchmark suite and independent Risk Auditor-reviewed receipt exist.
- Synthetic benchmark fixtures qualify contract and plumbing behavior only. They do not qualify a real cohort, establish factual accuracy or prove that a model caused an outcome.
- The evidence projection remains privacy-minimized; Node, Browser Agent OS and Entity Core keep separate task, invocation and benchmark stores.

### Remaining implementation and qualification work

1. Qualify at least five permitted real settled tasks per relevant exact routine cohort and inspect data quality, sample freshness, task outcomes and latency before treating a recommendation as eligible.
2. Define, version and Risk-review task-specific benchmark suites for standard and complex work. Do not let a role-wide readiness result substitute for an exact task-profile benchmark.
3. Measure model quality and before/after outcomes on eligible cohorts; Evolution remains advisory until an independent evaluation supports a measured improvement claim.
4. Complete cross-runtime acceptance of isolation, history migration, restart/reload and host/device-loss behavior. Local-store persistence is not cross-device durability.

## Parallel work split

The Node, Browser Agent OS and Entity Core adapters are now separate, implemented runtime workstreams. Further adapter fixes should remain isolated by runtime; benchmark suites should be commissioned per exact runtime/role/task profile; and cross-runtime acceptance should run after those pieces. Do not combine private ledgers or infer parity from a shared policy module.

## Current limits

- v3 routine latency samples are agent-wide, not task-specific.
- v3 standard ranking is quality-first against general readiness evidence.
- Complex v3 requests remain intentionally unbenchmarked.
- Monetary inference cost is unmeasured.
- Historical invocation records have no trustworthy complexity label and remain `unclassified`; no retroactive complexity inference or backfill is permitted.
- Current Android checks validate bridge boundaries and APK compilation, not a physical device session.
- No production worker, scheduled trigger, new credential, permission change or recurring department is commissioned by this plan.
