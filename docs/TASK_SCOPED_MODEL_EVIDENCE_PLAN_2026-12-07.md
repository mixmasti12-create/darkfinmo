# Task-Scoped Model Evidence and Complexity Benchmarks

**Status:** Stages 0–3 implemented on `main`; standard-suite definitions and the shared Risk-receipt contract are present; runtime commissioning, policy receipt consumption and real-cohort qualification remain open  
**Original plan:** 7 December 2026  
**Last verified:** 11 December 2026  
**Main checkpoint:** `1f2cdeff9475865b25a17db79e702460f5b87440`

## Objective

Provide task-specific model telemetry and complexity-specific benchmark evidence to Node Agent OS, Browser Agent OS/Mission Control and Entity Core. Each runtime owns its task records, invocation history and benchmark history. A shared pure policy consumes only a normalized, runtime-scoped projection; underlying private ledgers are never copied or merged.

The staged evidence adapters and advisory v4 policy are implemented. This plan records their architecture, accepted exit evidence and remaining workload-qualification gates. Policy v3 remains unchanged.

## Source audit

| Runtime | Task owner record | Existing task identity | Invocation lineage | Remaining evidence |
|---|---|---|---|---|
| Node Agent OS | Local SQLite `agent_tasks` | `task_type` plus explicit complexity on new tasks | Runtime-owned invocation projection with task/run/step linkage | Real settled routine cohorts and exact standard/complex benchmark receipts |
| Browser Agent OS | Its own IndexedDB task store | `taskType` plus explicit complexity on new tasks | Runtime-owned mission/task/run/step invocation projection | Real settled routine cohorts and exact standard/complex benchmark receipts |
| Entity Core | `EntityTaskRecord` in its private IndexedDB state | `capabilityId` plus explicit complexity on new tasks | Private model/tool invocation projection with task/step and account lineage | Real settled routine cohorts and exact standard/complex benchmark receipts |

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

The existing seven-case suite remains role-level readiness evidence, not a task-type/complexity benchmark. A task-specific receipt must bind suite ID/version, runtime, agent, exact task profile, complexity, provider/model/artifact identity, bounded case IDs, expected assertions, critical-case markers, outcomes, quality score, evaluator, UTC time and immutable receipt hash. Risk Auditor review is required for benchmark qualification.

Routine v4 uses an exact-cohort minimum of five distinct settled tasks, a 30-day freshness window, at least 80% equal-weight per-task invocation reliability and finite measured latency. Those are advisory qualification gates, not proof of model quality. Standard and complex workloads remain blocked until exact profile-specific benchmark suites and Risk-reviewed receipts are commissioned.

Deterministic synthetic fixtures can measure structured-output compliance, evidence discipline, calculation reproducibility, abstention, permission boundaries, uncertainty reporting and task-process quality. They do not prove factual market accuracy, profitability or live research effectiveness; those require separate time-stamped, permitted real-source acceptance runs.

## Implementation stages and exit evidence

### Stage 0 — Shared contract and pure policy [IMPLEMENTED]

Implemented in PR #278. Runtime IDs, task-profile namespaces, complexity labels, settled statuses, normalizer and v4 cohort key are frozen in the shared evidence contract. Tests cover ID collisions, owner/role mismatch, invalid complexity, stale/duplicate records and missing lineage. Policy v3 remains unchanged.

**Exit evidence:** contract tests pass; runtime stores and recommendation behavior remain separate.

### Stage 1 — Node Agent OS [IMPLEMENTED]

The additive Node SQLite task-complexity field and runtime-owned evidence projection preserve historical rows as unclassified. Task type/complexity derive from the authoritative local task row, with task/agent ownership enforced; foreign task IDs are not resolved locally. The task-scoped recommendation path filters by runtime, role, type, complexity, provider, model and bounded time range.

**Exit evidence:** SQLite migration/restart and runtime-isolation tests are present.

### Stage 2 — Browser Agent OS [IMPLEMENTED]

Browser-owned tasks carry optional explicit complexity; legacy rows remain unclassified. Task type/complexity are recorded from the active task/run in the Browser Agent OS evidence projection. Mission-only Commander planning calls remain outside task-specific cohorts; Browser evidence stays in its own IndexedDB store.

**Exit evidence:** IndexedDB upgrade, active-run ownership, reload-persistence and isolation tests are present.

### Stage 3 — Entity Core [IMPLEMENTED]

Entity Core task records carry explicit complexity while retaining `capabilityId` in their own namespace. Browser WebGPU evidence resolves the task from Entity Core state; paired-local invocation lineage retains `sourceRuntime=entity-core` and is not counted in Node Agent OS cohorts. The browser-local provider restriction remains. PR #478 ensures missing/invalid complexity stays `unclassified`, not routine.

**Exit evidence:** Entity Core IndexedDB reload/migration, companion source-runtime and private-ledger boundary tests are present.

### Stage 4 — Workload benchmark commissioning and policy v4 [PARTIALLY IMPLEMENTED]

The v4 advisory policy is implemented in `agent-os/model-selection-policy-v4.mjs`. Routine selection requires at least five distinct recent settled tasks in the exact runtime/role/profile/complexity/provider/model cohort, fresh role-readiness evidence, at least 80% equal-weight per-task invocation reliability and finite measured latency. The Node Data Scout standard suite is executable (#413). Standard Quant suite definitions now exist for Node, Browser Agent OS and Entity Core (#540–#542); the shared suite-profile/Risk-receipt contract registers four exact profiles (#544). Definitions and contract fixtures are not commissioned model runs. Node Quant execution plus an independent Risk artifact-replay and receipt-qualification path merged in PR #547; the runner is implemented, but no physical/on-device model was executed during this audit. Browser and Entity Core runtime execution must be commissioned separately. The Node v4 entry point still returns `task_benchmark_required` for every standard/complex profile; consuming qualified receipts in the selection policy remains open. V4 cannot assign a model, load/download a model, start inference or enable fallback.

**Remaining exit evidence:** qualifying real routine cohorts; commission the Node Quant runner against an inspected on-device model; commission the Browser and Entity Core standard Quant suites in their own runtimes; wire exact, fresh, qualified receipts into the v4 advisory policy without borrowing across runtime/profile/model identity; define complex suites; measure quality and latency on the exact workload profile.

### Stage 5 — Cross-runtime acceptance [PARTIALLY IMPLEMENTED]

Runtime isolation, role/task ownership, explicit unclassified-history behavior and selected reload/restart cases are tested. Full cross-device/host-loss reconstruction and exact all-work-unit acceptance remain open. Real-source quality must be tested separately from synthetic receipts. Physical Android acceptance and production worker commissioning remain independent gates.

**Remaining exit evidence:** no cross-runtime/type/complexity borrowing; every supported role/work-unit tuple exercised; host/device-loss restoration; separate private-store recovery and isolation.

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
- **Task-specific v4 policy:** present in `agent-os/model-selection-policy-v4.mjs`. It remains advisory and cannot assign models, load/download a model, start inference, or enable cloud fallback. Its current Node standard/complex branch fails closed before inventory/evidence evaluation; it does not yet consume the new receipt-contract output.

### Current v4 acceptance gates

- Routine selection requires at least five distinct settled tasks in the exact runtime/role/task-profile-or-capability/complexity/provider/model cohort within the 30-day freshness window, valid role-readiness evidence, at least 80% equal-weight per-task invocation reliability and finite measured latency.
- Standard and complex profiles currently remain blocked with `task_benchmark_required`. A registered suite or a passing synthetic fixture alone is insufficient; Node Quant runner code is merged, but an actual inspected on-device model still needs commissioning; v4 receipt consumption is not implemented. Complex workload suites are still absent.
- Synthetic benchmark fixtures qualify contract and plumbing behavior only. They do not qualify a real cohort, establish factual accuracy or prove that a model caused an outcome.
- The evidence projection remains privacy-minimized; Node, Browser Agent OS and Entity Core keep separate task, invocation and benchmark stores.

### Remaining implementation and qualification work

1. Qualify at least five permitted real settled tasks per relevant exact routine cohort and inspect data quality, sample freshness, task outcomes and latency before treating a recommendation as eligible.
2. Execute and commission the exact registered standard suites for every runtime/profile. The Node Data Scout path exists (#413); Node Quant execution is merged in PR #547; Browser and Entity Core Quant suite definitions exist (#541/#542) but still need runtime-specific commissioning. Add exact invocation-bound Risk receipts and integrate their validation into v4. Define separate complex suites; never let role-wide readiness substitute for an exact profile benchmark.
3. Measure model quality and before/after outcomes on eligible cohorts; Evolution remains advisory until an independent evaluation supports a measured improvement claim.
4. Complete cross-runtime acceptance of isolation, history migration, restart/reload and host/device-loss behavior. Local-store persistence is not cross-device durability.

## Parallel work split

Stages 1–3 are separate, implemented runtime workstreams. Further adapter fixes should remain isolated by runtime; benchmark suites should be commissioned per exact runtime/role/task profile; and cross-runtime acceptance should run after those pieces. Do not combine private ledgers or infer runtime parity from a shared policy module.

## Current limits

- v3 routine latency samples are agent-wide, not task-specific.
- v3 standard ranking is quality-first against general readiness evidence.
- Complex v3 requests remain intentionally unbenchmarked.
- Monetary inference cost is unmeasured.
- Historical invocation records have no trustworthy complexity label and remain `unclassified`; no retroactive complexity inference or backfill is permitted.
- Current Android checks validate bridge boundaries and APK compilation, not a physical device session.
- No production worker, scheduled trigger, new credential, permission change or recurring department is commissioned by this plan.
