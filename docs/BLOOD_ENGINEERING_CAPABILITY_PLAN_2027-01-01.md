# Blood Engineering Capability Plan

**Date:** 1 January 2027  
**Repository:** `mixmasti12-create/darkfinmo`  
**Placement:** the existing DarkFinMo website, Entity Core, Universal Agent Runtime and Business Capability Layer  
**Status:** approved for isolated evaluation and automatic engineering-agent assessment; not approved for production runtime use  
**Baseline assessed:** Blood `0.0.30` (latest published release observed on 1 January 2027)

## 1. Objective

Add Blood as a selectively used engineering and verification technology inside the current DarkFinMo plan. Entity Core should eventually be able to discover eligible work, decide automatically whether a qualified Blood capability offers a benefit, invoke it within its permission and resource limits, verify the result, and fall back to the established TypeScript/Node.js implementation whenever Blood is unavailable or not qualified.

Blood is an optional implementation capability. It is not a new product, repository, website, chatbot, agent identity, or replacement for the six permanent employees. It does not replace the Universal Agent Runtime, the three distinct Agent OS/evidence stores, the Model Centre, or the Business Capability Layer.

The initial target is scheduler-contract verification and deterministic, side-effect-free computation. Blood must not delay the current P0 originating-chat repair work, including the active PR #874 path, or other higher-priority release and acceptance work.

## 2. Why this technology is being evaluated

Blood provides a native compiler and WebAssembly targets, a compile-time ownership system, property-based testing and model-checking facilities. These capabilities may be useful for verifying finite task-state models, generating adversarial test cases, and implementing selected deterministic workloads.

The language is still pre-alpha. Its releases warn that compatibility is not guaranteed before 1.0, its ownership checker can still accept unsafe programs, and its cryptography/TLS packages are unaudited. Therefore, the initial evaluation must pin an exact toolchain version and treat Blood as untrusted experimental infrastructure until it passes DarkFinMo's own acceptance gates.

Official references:
- Blood repository and platform/toolchain notes: https://github.com/anomalyco/blood
- Blood 0.0.30 release notes and published artifact checksums: https://github.com/anomalyco/blood/releases/tag/v0.0.30
- Blood language website: https://blood-lang.org/

## 3. Automatic task selection and dispatch

The intended product behavior is **policy-driven automatic selection**, not a user-facing language selector and not arbitrary code generation in the live application.

For every task, Commander and the existing runtime classify the task using its registered capability ID, execution surface, risk tier, data classification, required permissions, resource budget and acceptance criteria. The Business Capability Layer consults a versioned engine-capability registry.

A Blood implementation may be selected automatically only when all of the following are true:

1. The requested operation maps to an explicitly allowlisted capability and versioned Blood module.
2. The module has passed the required source, compiler, artifact-hash, ABI, platform, test, resource-limit and security qualification checks.
3. Its declared imports and permissions are no broader than the calling task's existing permission ceiling.
4. The task's data classification and execution surface are supported by that module's qualification record.
5. The module is available within the task's deadline and resource budget.
6. Risk Auditor can independently validate the module receipt and the operation's output contract.

If every condition passes, the runtime may choose the qualified Blood module without asking the owner to choose a programming language or approve each routine low-risk invocation. The choice, exact toolchain version, module digest, capability/import manifest, resource usage, output digest, fallback status and verification result must be recorded as task evidence.

If any condition fails, the runtime must use the existing qualified TypeScript/Node.js implementation or abstain with a clear reason. Fallback is explicit and observable; a failed or unqualified Blood execution must never be presented as a successful Blood-backed result.

No employee may bypass the registry or widen permissions to force Blood selection. Commander coordinates; the six existing roles retain their identities and responsibilities; Risk Auditor remains the independent verifier; Evolution Agent may propose but cannot self-promote a module or amend its own policy.

## 4. Initial pilot: scheduler verification

Start with a pure, deterministic model of the existing Entity Core scheduler contract. Do not connect the first Blood pilot to production queues, Neon, IndexedDB, Render, account data, secrets, external network access or live worker claims.

The pilot should express and test finite-state invariants already required by the TypeScript scheduler contract:

- Terminal task states cannot transition back to active states.
- A task has at most one valid lease holder for a given fencing epoch.
- Expired or superseded leases cannot authorize progress or completion.
- Cancellation invalidates earlier claims and prevents stale workers from committing.
- Idempotency prevents duplicate logical work from being accepted as separate completion.
- Checkpoint and resume data is bound to the correct task, step and execution run.
- A task requiring independent Risk Auditor verification cannot complete without a valid, task-bound review receipt.
- Resource budgets, deadlines, retry limits and state-transition rules are enforced.

Use Blood property-based testing and model checking where its current APIs support the required model. Keep a TypeScript reference implementation as the executable oracle. Compare generated transition traces and outcomes across both implementations. Add deterministic regression fixtures for any counterexample.

A model-checking result proves only the properties of the finite model and assumptions supplied to that model. It does not prove that PostgreSQL, Neon, distributed leases, host isolation or production workers satisfy those assumptions. Those require separate database and deployment conformance tests.

## 5. Runtime and isolation boundaries

**Build location:** compile Blood sources in an isolated CI job or disposable engineering workspace, using a pinned and checksum-verified compiler. Do not compile model-generated or user-supplied Blood source inside the production web process.

**Initial execution:** tests and model checking run in isolated CI. Later runtime experiments may use a prebuilt WebAssembly artifact with a narrow, versioned ABI and an explicit import allowlist. Native executables are for disposable CI/benchmark work only during the evaluation stage.

**Sandbox:** any future runtime invocation must have bounded memory, fuel/instruction budget, wall-clock time, input/output bytes and concurrency. It receives only explicit capability handles. It has no ambient filesystem, process, shell, environment-variable, credential, network, database-write, deployment or repository-write authority. Native FFI is excluded from the initial and production qualification scope. A WebAssembly module is not considered safe merely because it is WebAssembly; host imports, runtime configuration and denial tests must be reviewed.

**Prohibited initial uses:** cryptography, TLS, authentication, key management, secret handling, authorization decisions, production database mutation, queue claiming/lease mutation, model-policy changes, broker/trading operations, arbitrary plugin loading and self-modifying production code. Blood's unaudited crypto/TLS packages must not be used.

**Failure handling:** a timeout, panic/trap, invalid output, digest mismatch, policy/import violation, resource-limit breach or unavailable runtime fails closed. The task either uses a separately qualified TypeScript fallback or becomes blocked/failed with the reason preserved. No partially produced output is treated as verified.

## 6. Automatic toolchain and module lifecycle

The Entity Core Engineering Agent may monitor official Blood releases as part of its normal engineering work, but must not silently float production to the newest version.

1. Keep the currently evaluated compiler pinned to `0.0.30`, with the exact archive SHA-256 recorded for each supported CI platform.
2. On a newly published upstream release, automatically create an isolated evaluation task and branch; inspect release notes, breaking changes, compiler/source revision, checksums, platform requirements, API changes and dependency/licence implications.
3. Fetch only the pinned official artifact, verify its checksum before execution, and use the toolchain's pinned-version behavior. Any automatic download setting is scoped to trusted CI checkouts and cannot select an unpinned latest version.
4. Run the full Blood qualification suite, DarkFinMo differential/property tests, scheduler model checks, sanitizers where available, artifact reproducibility checks and regression suites.
5. If validation fails, retain the existing pin, record the failed release and counterexample, and continue using the established runtime.
6. If validation passes, produce a reviewable PR that updates the toolchain pin, checksums, compatibility evidence and migration notes. Promotion still requires the applicable Risk/security and release gates; a green compiler test alone does not authorize production use.
7. Retain the previous qualified artifact and TypeScript fallback so a promoted version can be rolled back without losing task history or evidence.

The Engineering Agent may perform these T0/T1 research, branch, test and PR-preparation steps autonomously when the existing governance policy permits them. It must not disable tests, read secrets, change permission ceilings, edit its own qualification rules, or deploy around release controls. Until verified branch protection and release controls support safe automatic integration, the agent stops at a reviewable PR.

## 7. Qualification stages and acceptance criteria

| Stage | Deliverable | Acceptance criteria |
|---|---|---|
| B0 — Toolchain intake | Pinned compiler, platform checksums, source/licence/dependency review and reproducible CI install. | Exact release is verified; no unpinned installer or live-production dependency is introduced. |
| B1 — Scheduler model | Isolated Blood model of task transitions, leases, fencing, cancellation, retries and checkpoints. | Required invariants are exhaustively checked within declared bounds; counterexamples are reproducible. |
| B2 — Differential verification | TypeScript oracle plus Blood property/model tests. | Both implementations agree for generated traces; seeded invalid transitions are rejected; test suite is deterministic and repeatable. |
| B3 — Capability registry | Versioned registration of qualified Blood modules and their digests, imports, ABI, platform and test receipts. | Unknown, stale, altered, unsupported or over-privileged modules fail closed. |
| B4 — Automatic dispatch pilot | Policy-based routing in an isolated test harness, with explicit TypeScript fallback. | Eligible routine tasks select the qualified module automatically; ineligible tasks use TypeScript/abstain; evidence records selected engine and verification outcome. |
| B5 — Sandboxed WASM evaluation | Prebuilt WASM execution using a constrained host/runtime. | Import-denial, resource-exhaustion, timeout, malformed-output, cancellation and rollback tests pass; host isolation is independently qualified. |
| B6 — Production consideration | A narrow module-specific release proposal. | Measurable benefit over TypeScript, reproducible artifacts, security/licence review, risk evidence, observability, rollback and all existing production gates pass. |

No stage automatically unlocks the next. In particular, B4 is a test-harness pilot, not production activation; B5 does not by itself qualify the Render host; B6 requires a separate module-specific decision.

## 8. Measurement and promotion rules

Compare Blood against the existing TypeScript implementation using identical test inputs and hardware. Measure correctness, invariant coverage, counterexample quality, cold/warm build time, execution latency, memory, artifact size, CPU, reproducibility, failure recovery and maintenance cost. Record the compiler version, host/target, test seed and benchmark method.

Promote only when Blood offers a demonstrated reliability or performance benefit that outweighs its pre-1.0 compatibility and supply-chain costs. If there is no material advantage, keep the verifier as an isolated experiment or remove it; do not retain technology for novelty.

All evidence is attached to the same Entity Core task and evidence ledger. User-facing chat reports the useful conclusion, source/toolchain provenance, timestamps, limitations, fallback/degraded mode and Risk Auditor status—not raw compiler logs.

## 9. Explicit non-goals

- Rewriting DarkFinMo, Entity Core, the six employees or the Node/Browser Agent OS in Blood.
- Replacing React, TypeScript, Node.js, Vite, Neon or the existing scheduler architecture.
- Creating a separate Blood application, repository, website, worker service or agent identity.
- Generating and executing arbitrary Blood code during an ordinary user conversation.
- Treating compile-time ownership, WebAssembly, model checking or a passing test as proof of complete system security.
- Changing production permissions, database schema, credentials, hosting plan, worker schedule, autonomy level or owner authority as part of this plan.

## 10. Current implementation status

This document adds a planned capability only. At the time of adoption, no Blood compiler, Blood source module, runtime dispatch path, production WebAssembly module or production setting has been installed or enabled in DarkFinMo. The existing TypeScript/Node.js implementation remains authoritative.

The current P0 chat-result work and other higher-priority release gates remain ahead of this experiment. Initial Blood work is isolated, non-blocking and evidence-gated.
