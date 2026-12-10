# Task-Scoped Model Evidence and Complexity Benchmarks

**Status:** Stages 0–3 implemented on `main`; benchmark commissioning and real-cohort qualification remain open  
**Original plan:** 7 December 2026  
**Last verified:** 11 December 2026  
**Main checkpoint:** `dabeb39bfb6bff2e6d2eebdc8501be7ed85e8528`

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

The v4 advisory policy is implemented in `agent-os/model-selection-policy-v4.mjs`. Routine selection requires at least five distinct recent settled tasks in the exact runtime/role/profile/complexity/provider/model cohort, fresh role-readiness evidence, at least 80% equal-weight per-task invocation reliability and finite measured latency. Standard and complex workloads remain blocked until exact profile-specific benchmark suites and Risk Auditor-reviewed receipts are commissioned. V4 cannot assign a model, load/download a model, start inference or enable fallback.

**Remaining exit evidence:** qualifying real routine cohorts; pre-registered standard/complex suites; independent Risk-reviewed receipts; measured quality and latency on the exact workload profile.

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
- **Task-specific v4 policy:** present in `agent-os/model-selection-policy-v4.mjs`. It remains advisory and cannot assign models, load/download a model, start inference, or enable cloud fallback.

### Current v4 acceptance gates

#### Browser model artifact identity guard

PR #561 is merged and deployed in `dabeb39bfb6bff2e6d2eebdc8501be7ed85e8528`. Browser Agent OS rejects caller-supplied model digest values and records `digest: null` until a trusted browser-local loader attests the exact artifact bytes. PR #561 is only the registration-side fail-closed control; it does not yet establish artifact integrity or qualify a model cohort.

Source inspection of the project's pinned `@mlc-ai/web-llm@0.2.89` tag found that its built-in `ModelIntegrity` SRI contract covers only `config`, `model_lib` (WASM) and named `tokenizer` files. The engine then delegates weight loading to `tvm.fetchTensorCache` without passing an SRI or per-shard verification contract. Some MLC `tensor-cache.json` files include `md5sum` values, but MD5 is not accepted as the SHA-256 identity proof required for qualification. No model digest may be produced from a model name, repository URL, mutable branch name, manifest-only hash or MD5 checksums.

The next loader work must: (1) pin each supported Hugging Face model repository to a reviewed immutable commit; (2) pin the WebLLM WASM library to an immutable repository commit; (3) verify configuration, tokenizer and WASM with strong SRI; (4) verify every downloaded and cached model-weight shard against an independently reviewed SHA-256 manifest before those bytes can enter the runtime cache; and (5) derive and persist the artifact identity only after all required bytes pass verification. The exact artifact hashes and source revisions are not yet fully collected, so the loader is not implemented or commissioned.


- Routine selection requires at least five distinct settled tasks in the exact runtime/role/task-profile-or-capability/complexity/provider/model cohort within the 30-day freshness window, valid role-readiness evidence, at least 80% equal-weight per-task invocation reliability and finite measured latency.
- Standard Quant suite definitions exist for Node Agent OS, Browser Agent OS and Entity Core (#540–#542); the shared contract validates exact runtime/profile/model/suite/artifact identity plus a fresh same-runtime Risk Auditor receipt (#544). Node Data Scout standard execution was implemented earlier in #413. Node Quant standard execution and independent Risk artifact replay merged in #547; Node v4 now reads and revalidates persisted exact Risk-qualified standard receipts in #551. Browser and Entity Core still require runtime-specific standard-suite execution, Risk review, durable receipt persistence and v4 policy consumption.
- Complex profiles remain blocked until exact runtime/role/work-unit complex suites, independent Risk receipts and policy consumption are implemented and tested.
- Synthetic benchmark fixtures qualify contract and plumbing behavior only. They do not qualify a real cohort, establish factual accuracy or prove that a model caused an outcome.
- The evidence projection remains privacy-minimized; Node, Browser Agent OS and Entity Core keep separate task, invocation and benchmark stores.
### Remaining implementation and qualification work

1. Qualify at least five permitted real settled tasks per relevant exact routine cohort and inspect data quality, sample freshness, task outcomes and latency before treating a recommendation as eligible.
2. Commission the Browser Agent OS and Entity Core standard Quant suites within their own authoritative runtimes: execute the local model, persist the exact task/run/artifact, obtain an independent same-runtime Risk receipt, revalidate the receipt and feed only the qualified projection into the v4 advisory policy.
3. Define and commission exact runtime/role/work-unit complex suites and Risk-reviewed receipts; keep complex workloads fail-closed until the full path is verified.
4. Measure model quality and before/after outcomes on eligible settled cohorts; Evolution remains advisory until an independent evaluation supports a measured improvement claim.
5. Complete cross-runtime acceptance of isolation, history migration, restart/reload and host/device-loss behavior. Local-store persistence is not cross-device durability.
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
