# Entity Core Adaptive Intelligence (ECAI) — Extension to the Intelligence Platform Plan

**Version:** 1.0  
**Date:** 1 January 2027  
**Parent plan:** [Entity Core Intelligence Platform Execution Plan](ENTITY_CORE_INTELLIGENCE_PLATFORM_EXECUTION_PLAN_2026-12-14.md)  
**Scope:** Existing DarkFinMo website and its Entity Core / Universal Agent Runtime only.  
**Status:** Adopted product direction; implementation and acceptance remain evidence-gated.

## 1. Relationship to the parent plan

This document extends the existing P0–P9 execution plan. It does not replace that plan, reorder its priorities, create a second application, repository, chatbot, scheduler, agent framework or runtime, or authorize production activation.

The parent plan remains controlling. P0 chat-result correctness, current release-safety work and active dependency chains take priority over ECAI work. ECAI stages are cross-cutting implementation work units that enter the queue only when their dependencies are ready. P9 owner sign-in and real owner verification remain the final owner-acceptance phase.

Entity Core is the continuous, model-independent intelligence and control system. Foundation models are replaceable inference engines; they do not define Entity Core's identity, memory, objectives, authority or task history. Finance remains the first proving domain, not the product boundary.

## 2. Invariants and architecture boundaries

Preserve the existing architecture and canonical lifecycle:

`Message → Intent → Task → Plan → Permission Check → Execution → Evidence → Independent Verification → Chat Deliverable → Outcome Review`

- **One owner surface:** all work is initiated and delivered through Entity Core chat in the existing DarkFinMo website.
- **One orchestration system:** use the existing Entity Core and Universal Agent Runtime. Do not add a competing agent loop or scheduler.
- **Canonical employees:** retain Commander, Data Scout, Quant Strategist, Risk Auditor, UX Intelligence and Evolution Agent with distinct identities, private workspaces/memory, scoped tools and accountability.
- **Temporary specialists:** create only from reviewed templates, for a bounded task and expiry. Bind identity, objective, model profile, tools, memory scope, permission ceiling, budget, deadline, supervisor, evidence requirements and independent reviewer. No impersonation, recursive unbounded spawning or self-granted permissions.
- **Runtime separation:** do not merge Node Agent OS, Browser Agent OS and Entity Core private memory, task or evidence stores. Cross-runtime coordination uses explicit references and verified contracts, not copied or impersonated receipts.
- **Governance:** Commander coordinates; Risk Auditor independently reviews and can veto. No agent reviews and approves its own change, expands its own authority, weakens policy, disables tests or hides failed evidence.
- **Safety tiers:** T0 observation/research/tests and T1 reversible isolated repository changes may proceed within policy. T2 identity, permission, privacy, secrets, licensing, database/RLS, infrastructure and security changes require independent Risk review and designated maintainer/steward approval. T3 high-impact external actions remain disabled or separately human-authorized. No autonomous trading or broker execution.

## 3. ECAI subsystems

### 3.1 Cognitive Kernel

Maintain persistent Entity Core identity, objectives, task controller, memory policy, capability awareness and operational state outside any model prompt or provider conversation. Identity and task continuity must survive model switching/unload, browser reload and interrupted execution.

The kernel consumes and emits typed runtime contracts. It must not silently adopt model-generated statements as verified memory or authority. Persistence must preserve owner scope, provenance, timestamps, confidence, retention and deletion rules.

### 3.2 Self-Model and Device Capability Profiler

Inspect only supported, permissioned environment metadata. Produce a typed Device Capability Profile with explicit unknown values, confidence, source and measurement timestamp. Candidate fields include:

- application/runtime version and registered capabilities;
- available models and immutable artifact identity where verified;
- granted permissions and supported browser/OS features;
- approximate memory, processor, GPU and storage information where exposed;
- network state and measured runtime latency/resource behaviour.

Do not use invasive fingerprinting or treat browser hardware estimates as exact. Unsupported or unavailable measurements remain unknown; selection must fail safely rather than infer a device tier from a marketing name.

### 3.3 Adaptive Model Centre and resource scheduler

Use the existing Model Centre. Select a model or deterministic execution profile using task requirements, measured device compatibility, artifact integrity, context limits, weight size, estimated KV cache/runtime overhead, available headroom, quality evidence, latency, privacy, network and free-tier quotas.

Perform resource preflight before downloading or loading an artifact. Obtain user consent before large downloads. A catalogue entry is not permission to download or load. Prefer deterministic local computation for arithmetic, parsing and validation. Under pressure, reduce concurrency/context, select a smaller already-qualified local model, checkpoint and resume, or return a safe partial result with an explicit limitation. Never add paid fallbacks, hidden spend or quota evasion.

### 3.4 Autonomous Coordination Protocol

Use a stable typed contract for each employee and temporary specialist: immutable identity, objective, task scope, approved model profile, registered skills/tools, private-memory boundary, permission ceiling, budget, deadline, supervisor, evidence requirements, independent reviewer and expiry.

Different employees may use different approved models. Model choice does not change role authority. Commander remains accountable for orchestration and final delivery; Risk Auditor remains independent and may veto. Specialist retirement, cancellation, expiry, account switching, interruption/recovery and purge must be idempotent and fail closed.

### 3.5 Adaptive Memory

Separate working, episodic, semantic and operational memory. Retrieve only task-relevant authorized records. Keep source provenance, confidence, timestamps, retention/deletion policy and runtime ownership. Never merge Node Agent OS, Browser Agent OS and Entity Core private stores. A model response is a generated claim, not a verified source record.

### 3.6 Expressive communication

Keep chat as the primary owner interface. Communicate progress, operational state, confidence, uncertainty, urgency, resource constraints, failure and recovery in natural language grounded in actual runtime evidence. Empathetic language may be used as a communication convention, but the system must not state subjective feelings, sentience or consciousness as fact. UI status, cards and logs must not replace the useful answer in the originating chat turn.

### 3.7 Governed Evolution

Analyze verified outcomes, user corrections, failure patterns, model/device performance and approved benchmarks. Produce evidence-linked proposals stating expected impact, risks, cost, test plan, baseline comparison and rollback. Validate proposals in isolated environments. Evolution cannot self-approve, grant permissions, alter the charter/security policy, change credentials, modify production or deploy, or change model weights without the established separate approval path.

## 4. Device adaptation and graceful degradation

Qualify supported environments through measured profiles rather than device names alone: very-low-end and low-end mobile, mid-range mobile/laptop, high-end PC and dedicated host. These are test cohorts, not assumptions about a particular device.

Before loading, estimate weights + context/KV cache + runtime overhead + concurrency + safety headroom. During work, monitor supported resource signals. On degradation, reduce concurrency/context, checkpoint safely, switch only to a compatible approved profile, or return a safe partial result. Record unknown or unavailable measurements honestly. Do not promise universal compatibility with arbitrary electronics.

## 5. Implementation stages and dependency order

| Stage | Work unit | Required evidence before acceptance |
|---|---|---|
| ECAI-0 | Complete current dynamic-specialist lifecycle acceptance: cancellation, expiry, account switching, Risk veto, interruption/recovery, idempotent retirement and purge. | Exact lifecycle tests, owner-scope isolation and fail-closed recovery; no unbounded specialist retention. |
| ECAI-1 | Typed Self-Model / Device Capability Profile and runtime-health profile. | Tests for unavailable/inaccurate APIs, explicit unknowns, unsupported GPU, low memory/storage, browser restrictions and resource exhaustion. |
| ECAI-2 | Adaptive preflight/scheduling through the existing Model Centre. | Compatible/incompatible artifacts, insufficient memory, context limits, switch/unload failures, network loss, quota boundaries and no-paid-fallback tests. Depends on ECAI-1 and existing Model Centre contracts. |
| ECAI-3 | Model-independent Cognitive Kernel contract and persistence. | Identity/task continuity across model switch, unload/reload and interrupted sessions without cross-runtime store merging. |
| ECAI-4 | Typed coordination protocol for six permanent employees and reviewed temporary specialists. | Distinct model profiles, permission ceilings, memory boundaries, budgets, deadlines, supervisors, evidence and reviewers. Depends on established runtime identity/permission/evidence contracts. |
| ECAI-5 | Evidence-grounded expressive communication. | UI tests for uncertainty, failure, resource degradation and recovery; no unsupported emotion/consciousness claims. Must preserve the canonical chat-result contract. |
| ECAI-6 | Governed memory and Evolution evaluation. | Provenance/retention tests, isolated experiments, independent review and measurable before/after outcomes. |
| ECAI-7 | Cross-device qualification of the same Entity Core identity/task contract. | Separate mocked-device, synthetic, real-device and owner-acceptance evidence; graceful degradation and recovery on supported environments. |

Parallel streams are permitted only when shared contracts are agreed and file ownership is isolated. Do not edit shared interfaces concurrently or create duplicate PRs. Adaptive model scheduling depends on the Device Profile and Model Centre contracts; coordination depends on runtime identity/permission/evidence contracts; memory/Evolution depends on provenance contracts.

## 6. Evidence and completion vocabulary

Every work unit must be labelled with the strongest evidence actually obtained, without collapsing evidence classes:

1. **Planned** — design or acceptance criteria exist.
2. **Implemented** — source change exists on a named branch/commit.
3. **Unit-tested** — exact commit's unit tests passed.
4. **Synthetic-accepted** — mocked or synthetic integration/browser tests passed.
5. **Real-device-tested** — measured supported physical-device evidence exists.
6. **Owner-verified** — the required real owner session/acceptance occurred.
7. **Deployed** — verified production deployment runs the exact main commit.

A successful mocked browser, synthetic fixture, public-source test or workflow does not prove real-device operation, owner acceptance or production deployment. Record exact commit SHA, workflow/run URL, test scope, limitations and timestamps. Never reuse results from a superseded head.

## 7. Relationship to P0–P9 and open-source continuity

- P0 chat-result correctness and the existing search/recovery/release-safety queue remain first. Every research deliverable must return a useful answer, sources/timestamps, limitations and evidence status to the originating chat turn.
- P1/P2 public retrieval, provenance, intent/planning and capability execution remain ahead of specialist expansion where dependencies require.
- P3 specialist lifecycle is the ECAI-0 entry point; P4 six-employee operational acceptance is extended by ECAI-4.
- P5 local-first/free controls are extended by ECAI-1/ECAI-2/ECAI-7.
- P6 governed Evolution is extended by ECAI-6; P7 reliability/recovery underpins ECAI-0/ECAI-3; P8 non-finance proving work must qualify the same runtime contract.
- P9 real owner sign-in and owner verification remain last. Do not request an owner session during earlier source-side implementation.

The Engineering Agent and product-native scheduler are required roadmap capabilities inside the existing runtime, not commissioned services. They must use isolated CI/runner execution, durable queues/leases/idempotency/checkpoints, bounded retries, resource budgets, pause/kill controls, monitoring and tested backup/recovery. Never run arbitrary repository code on the production web server or expose GitHub/Render secrets to a model. Production activation requires all identity, least-privilege, authentication, budget, stop, monitoring, recovery and free-tier gates plus the designated governance approval. The daily ChatGPT development cadence is separate and does not provide continuous execution between runs.

The project must not be described as formally open source until a recognized compatible licence, contribution/security guidance, dependency/source licence review and reproducible self-hosting path are complete. A public repository alone is insufficient. No paid mandatory provider, hidden spend, quota evasion, autonomous financial execution or paper trading is permitted.

## 8. Acceptance summary

ECAI is accepted only when measurable device/runtime evidence, exact model/artifact identity and applicable integrity evidence, safe preflight, useful same-turn chat deliverables, task/evidence continuity, employee permission isolation, independent Risk review, graceful degradation/recovery and honest limitations are demonstrated. Synthetic tests, mocked devices, real-device tests, owner verification and deployment must be reported separately. Documentation alone is not implementation evidence.

**Current status of this extension:** planned/adopted direction only. This document does not claim that any ECAI stage is implemented, tested, accepted, owner-verified or deployed.
