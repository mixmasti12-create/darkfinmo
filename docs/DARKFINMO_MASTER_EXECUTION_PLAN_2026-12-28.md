> **Current live-state record (28 December 2026):** [Verified GitHub/Render/PR/CI snapshot](./CURRENT_LIVE_STATE_2026-12-28.md) is authoritative for the present repository, deployment, open-PR and validation state. Re-query those sources before later decisions; this plan records strategic sequencing and acceptance, not a substitute for live evidence.
>
> **Verified baseline:** GitHub `main` `7b9178dfe9472bda9386f0e41a7bcb38db92aa41`; Render deployment `dep-dcp750s9v7es73ecbf60` is live on the same SHA. Main DarkFinMo CI `52314946401`, GitLab backup mirror `52314946450` and CircleCI passed on this exact main SHA. PR #846 is a documentation-only merge; the application-code baseline remains `5c684fd30278daba882f06c25097c1c5b575ccd7`.
>
> **Priority remains unchanged:** complete and accept P0–P10 before implementing P11 backend Model Centre or P12 provider cutover. This is one existing DarkFinMo website and one Entity Core command surface. No new product or standalone application is created by this plan.
>
# DarkFinMo Master Execution Plan — Backend-First Entity Core

**Plan version:** 2.1  
**Date:** 28 December 2026  
**Repository:** `mixmasti12-create/darkfinmo`  
**Product boundary:** the existing DarkFinMo website only  
**Primary product:** Entity Core — the owner's central intelligence, command and governance surface  
**Status:** current strategic execution plan; implementation, acceptance and commissioning status must be revalidated against the live-state record and exact evidence at every continuation.

> **Supersession rule:** This document unifies and supersedes conflicting execution-order statements in earlier Entity Core plans. It does not erase accepted implementation, historical evidence, the Digital Workforce Charter, the Business Capability Layer, or the independent acceptance requirements. Older documents remain useful as detailed evidence registers, but this is the single current plan for priority, dependencies and completion.

---

## 1. Executive decision

DarkFinMo's target architecture is a **backend-first Model Centre**, but its implementation is deliberately deferred until the currently active chat/search, CI, scheduler, storage, Risk-provenance, recovery and sandbox work is completed and verified. Model discovery, approved artifact download, integrity verification, loading, unloading, resource management, inference queuing and model health will ultimately be owned by a controlled backend model runtime. Entity Core and the Universal Agent Runtime will request model work through one governed interface. Browser clients will send tasks and receive streamed or completed results; they will not be required to download or host large model weights for the primary website workflow. This is an approved future direction, not the next implementation priority.

This is **not** a decision to load a large model inside the existing Render web service. The verified production service is on Render's Free plan and remains the website/control plane. Model weights and inference must run in a separately managed, resource-qualified runtime with a private, authenticated connection to the application. The current Node Agent OS local Ollama/llama.cpp integration is a starting implementation to extend, not proof that a remote backend connection or production model host already exists.

The existing browser WebLLM provider remains available during migration as a bounded, explicitly selected compatibility/optional local provider. Do not remove it or silently switch providers until the backend path has passed the acceptance gates in this plan. The optional Android/phone-local route remains an explicitly paired edge option, not a prerequisite for using the website and not a separate Entity Core product.

**Target topology:**
- Render hosts the existing DarkFinMo website, authenticated API/control plane and owner-facing Entity Core UI.
- Entity Core owns intent, objectives, organizational context, planning, permissions, employee assignment, owner approvals and final communication.
- Universal Agent Runtime owns task lifecycle, execution coordination, capability authorization, task budgets, cancellation, checkpoints, evidence references and receipts.
- Backend Model Centre owns approved model registry, model artifact lifecycle, runtime loading, model health, queues, inference limits, usage accounting and provider selection enforcement.
- A private model execution host runs the selected local/open model runtime (initial supported adapters: Ollama and llama.cpp; other open runtimes only after equivalent conformance).
- Node Agent OS, Browser Agent OS and Entity Core keep separate authoritative task/evidence stores, identities, permissions and private-memory boundaries. Shared model infrastructure does not mean shared employee memory or merged ledgers.
- Neon/PostgreSQL and object storage persist canonical task/evidence metadata and permitted deliverables. Model weights are not placed in the task ledger or treated as ordinary deliverable objects.

## 2. Product north star and permanent decisions

DarkFinMo is one governed, adaptive AI organization inside one existing website: **Digital Workforce → Autonomous Departments → Governed AI Organization**. Entity Core is not a standalone chatbot, a set of six persona bots, a new mobile app or a group of disconnected dashboards.

The owner communicates objectives through Entity Core. Entity Core understands the request, plans work, chooses the right permanent employee or bounded temporary specialist, checks permission, invokes tools and models, verifies outputs, records evidence, and delivers the useful answer in the originating chat. The owner retains ultimate authority.

The six permanent employees remain:
1. **Commander** — interprets objectives, plans and assigns work, coordinates dependencies, owns parent-task closeout and presents the result.
2. **Data Scout** — discovers and captures evidence, preserves source identity and timestamps, identifies gaps and distinguishes retrieved from verified claims.
3. **Quant Strategist** — performs reproducible calculations, modelling, sensitivity and scenarios; makes assumptions and uncertainty explicit.
4. **Risk Auditor** — independently checks evidence integrity, calculations, permissions, deliverables and policy; can reject or veto. It must not verify its own work.
5. **UX Intelligence** — checks that the deliverable answers the owner's question and is understandable, complete, relevant and accessible; it does not certify factual truth.
6. **Evolution Agent** — analyses outcomes and failures, researches improvements, proposes tests and measures results. It remains advisory and cannot grant itself permissions or activate production changes.

Every employee retains a stable role identity, mandate, private memory, workspace, skills, tools, model policy, permission ceiling, task/execution history, checkpoints and evaluation history. A shared inference runtime may serve several employees, but each invocation must retain employee, account, task, run, step, provider and model provenance.

Entity Core may create a temporary specialist only when the planner identifies a real capability gap. It must be instantiated from a reviewed template with an exact mandate, permitted skills/tools, scoped model policy, isolated task memory/workspace, supervisor, independent reviewer, budget, timeout, delegation-depth cap and expiry. Temporary specialists cannot impersonate permanent employees, self-expand authority or spawn an unbounded tree.

Finance is the first proving domain, not the permanent boundary. The same governed architecture must support public research, documents, software review, operations and other justified capability areas without creating separate apps or permission shortcuts.

**Foundational ethic:** kindness and equal dignity are operating requirements, not decorative tone. Apply consistent standards fairly without stereotyping; evaluate through policy reviews and representative tests. No synthetic test or model output proves fairness. Honest uncertainty, accountability, evidence and boundaries remain mandatory.

## 3. Architecture to preserve and clarify

### 3.1 Control plane and execution plane

**Control plane**
- Existing DarkFinMo website and authenticated API.
- Entity Core owner command surface, chat, organizational context, approvals and status projections.
- Universal Agent Runtime orchestration contracts.
- Employee registry, capability registry and Business Capability Layer.
- Policy, permission, consent, quotas, stop/pause and audit controls.

**Execution plane**
- Backend Model Centre and private model runtime.
- Node Agent OS and its tools/workspace.
- Browser Agent OS and its browser-specific tools/workspace.
- Entity Core task-scoped execution adapters and its own records.
- Sandboxed capability processes and approved external read adapters.

The control plane must never treat a model response as proof that a tool ran. A model proposes or structures work; authorized executors perform it; deterministic or independent verifiers inspect the result.

### 3.2 Model Centre as a governed backend service

One provider-neutral Model Centre contract will be used by Entity Core and the approved runtime adapters. The service owns the model lifecycle, not employee identity or task authority.

Required capabilities:
- **Registry:** approved model ID, version/revision, runtime/adapter, architecture, quantization, context limit, artifact manifest, exact sizes and digests, license/source, suitability labels, minimum memory/compute profile, known limitations and approval state.
- **Artifact manager:** explicit approved-catalogue download, bounded streaming, cancellation, redirect/domain restrictions, safe path handling, exact byte-size and digest validation, staged/atomic activation, quarantine on mismatch, cache inventory and owner-approved deletion. No arbitrary URL downloads or unverified weights.
- **Lifecycle manager:** states such as absent, queued, downloading, validating, staged, loading, ready, unloading, failed and quarantined; idempotent requests; single-flight loading; per-model locks/refcounts; explicit unload and cleanup.
- **Runtime adapters:** first Ollama and llama.cpp, behind a narrow internal interface. Provider-specific payloads and metrics stay inside adapters.
- **Inference scheduler:** bounded queue, per-task deadline, cancellation, priority/fairness, maximum concurrency, token/context/output limits, memory budgets, backpressure and explicit overload responses. Concurrent employees may reuse an approved loaded model without sharing prompts, memory or authority.
- **Health and observability:** readiness versus liveness, model loaded identity, runtime version, queue depth, load/inference latency, token usage, memory/VRAM where measurable, failures, cache status and last health check. Unknown metrics must remain unknown, not guessed.
- **Routing:** task-type and complexity policy, role assignment, model availability, local-resource suitability and measured benchmark evidence. Preserve a provider-neutral contract so the model can change without rewriting employee logic.
- **Attestation:** record actual runtime/provider, approved model identity, artifact digest/revision, load state, runtime version and invocation correlation. A selected model name is not proof that the model is loaded.
- **Lifecycle control:** explicit owner-visible load/unload/status and cancellation controls. Model downloads and heavyweight model loads do not start merely because the website opens or a task is composed.

### 3.3 Model host placement — explicit safety decision

Do not run large model weights or inference inside the current Render Free web-service process or its ephemeral application filesystem. Keep Render as the light web/control plane.

The private backend runtime must be placed on an independently resource-qualified host. The first implementation should extend the existing Node Agent OS Model Centre and support a user-controlled/local open-source runtime. A deployment option is not accepted until it proves:
- enough RAM/VRAM and persistent model storage for the selected model and workload;
- private reachability from the application with authenticated service identity;
- no public model-management or inference listener;
- bounded access, quotas and concurrency;
- health, restart and cancellation behaviour;
- secure model artifact retention and integrity;
- measurable cost/usage and no surprise paid fallback.

If a model host cannot be made securely reachable without opening a public listener or weakening current loopback restrictions, keep the backend provider unavailable and report that state. Do not quietly route requests to arbitrary LAN hosts, a cloud inference API, a user's phone or a paid provider. A deliberate private connector/tunnel or same-host private network may be evaluated, but it must be independently authenticated, least-privilege, revocable and reviewed. Never reinterpret 127.0.0.1 on the Render server as the owner's device.

### 3.4 Provider migration policy

- **Target primary:** backend-managed local/open model runtime.
- **Transition provider:** existing browser WebLLM, retained until backend parity and acceptance are proven.
- **Optional edge provider:** explicitly paired phone-local runtime, never required for website access.
- **Deterministic execution:** preferred for arithmetic, schema checks, parsing, transformations and other tasks where an LLM is unnecessary.
- **Paid/cloud inference:** disabled by default; no automatic fallback, hidden subscription or key requirement.

No silent fallback between providers. If the selected runtime is unavailable, return a useful, truthful degraded response, deterministic partial result where safe, or a clear blocked state. Any provider change must be authorized by policy and recorded in the invocation receipt.

## 4. Canonical task and evidence lifecycle

Preserve the canonical lifecycle:

`Message → Intent → Task → Plan → Permission Check → Model/Tool Route → Execution → Evidence → Independent Verification → Chat Deliverable → Outcome Review`

Every task has an owner/account scope, originating conversation/turn, objective, acceptance criteria, assigned role(s), capability/tool list, model policy, dependency graph, budgets, deadline, cancellation state, task/run/step identifiers and terminal state.

Required states remain: created, planned, running, waiting, blocked, completed, failed and cancelled. Completion requires the exact deliverable and required evidence/verifier receipts; no UI status or model statement is sufficient.

Every model call is bound to the exact authenticated account, employee identity, canonical task, execution run, step, authorized capability, selected provider/model and active permission snapshot. Authorization is rechecked at call time, including streaming continuation. Cancellation reaches both model load/inference and tool/page retrieval; a cancelled operation must not be converted into a normal provider failure or successful fallback.

The model runtime is an untrusted computation component. It must not receive broader secrets, private memory or tool authority than its task requires. It may return structured proposals; only the Universal Agent Runtime's separately authorized executor may invoke a capability.

Evidence distinguishes:
- source discovery time, page retrieval time, publication time and event time;
- model artifact identity, runtime load attestation and invocation time;
- raw/normalized result, exact digest and storage reference;
- deterministic calculation inputs, outputs and reproducibility metadata;
- Risk Auditor's exact review task, worker identity, source evidence set and review result;
- final chat answer and its originating conversation/task reference.

Integrity is not factual truth. A hash, source receipt or Risk receipt alone does not prove publisher authenticity, independent sources, claim truth, content reuse rights, investment merit or model quality.

## 5. Data, identity and storage boundaries

Keep these stores independent:
- **Entity Core:** owner/account-scoped chat, canonical organization/task projections and Entity Core's own execution/evidence records.
- **Node Agent OS:** its own worker identity, private workspace/memory, tool invocations, task/evidence ledger and local model receipts.
- **Browser Agent OS:** its own browser identity, IndexedDB/private workspace, browser-specific task and evidence records.
- **Model Runtime:** model registry/cache/health and bounded operational telemetry; it is not a shared employee-memory store.
- **Neon/PostgreSQL and object storage:** canonical owner-scoped scheduler metadata, task state, events, checkpoints, leases/fencing, idempotency and approved deliverable/evidence metadata/objects.

Cross-runtime views are read-only projections with explicit references and timestamps. Do not merge ledgers, pool private memories, accept one runtime's identifier as another runtime's identity, or allow a model-host service to read unrelated account records. Store model weights in a dedicated approved model artifact/cache path, not the canonical task/evidence bucket.

Any object-store write must be safely bound to the canonical task/evidence transaction or have an explicit two-stage commit/reconciliation protocol. An object reference is not visible as committed evidence until the owner-scoped ledger authorizes it.

## 6. Security, privacy and authority

Non-negotiable controls:
- authenticated service-to-service identity between control plane and model host; no unauthenticated public inference endpoint;
- least-privilege per-service and per-employee permissions; model runtime has no general repository, production, shell, account or secret-management authority;
- account/task/run/step scoping and privacy class checked on every call;
- strict input/output size, context, token, concurrency, time, memory and disk budgets;
- approved model catalogue and pinned artifact digests; license/terms review before enabling a model;
- no arbitrary code execution through model output, no unrestricted shell, no arbitrary model host, no arbitrary download URL;
- secrets are excluded from prompts unless explicitly required and authorized; never store credentials in model prompts, task records, artifacts or logs;
- request, cancel, timeout, unload, restart and host loss must fail closed;
- diagnostic views expose metadata and safe error summaries, not private prompts, raw memory or secrets;
- independent Risk Auditor review of required deliverables; reviewer principal identity must be server-authenticated, not a caller-supplied label;
- security, credentials, permission changes, external communication, production deployments, destructive operations and high-impact financial/legal decisions remain owner-approval gated.

**Real-money trading, broker execution and paper-trading workflows remain prohibited.** No self-granted permission, self-approval, unbounded specialist spawning, autonomous paid spend or production change.

## 7. Integrated execution phases

Phases are acceptance gates, not dates. The pre-existing DarkFinMo roadmap is completed first. The new backend-first Model Centre initiative is explicitly a later enhancement and does not displace existing roadmap work.

### P0 — Owner-visible correctness and current release hygiene

Keep the immediate product problem first: a normal search/research question must return its useful answer in the same Entity Core conversation.

Work:
- trace chat submission through intent, capability, task, research, model, normalization, persistence, streaming and transcript rendering;
- maintain one canonical chat-result contract: direct answer, deliverable, source links/timestamps, verification status, uncertainty, failure reason and inspectable task reference;
- correct relevance screening, bounded parallel retrieval, response limits, cancellation and partial/zero-result handling;
- preserve same-turn correlation, streaming, retry, reload and out-of-order-event protection;
- retain clear owner controls to stop model loading and cancel buffered/streaming inference while the browser provider exists;
- simplify the existing website UI: remove redundant buttons, duplicate status panels and unnecessary model controls; keep essential task/owner controls and useful results in the existing chat;
- test successful, partial, zero-result, malformed-source, timeout, unavailable-model, cancellation, retry, reload and account/turn mismatch cases.

Acceptance: a real user-level browser test enters a normal research query and the useful answer appears in the correct conversation. Source evidence and limitations are inspectable. No internal status dump or generic card replaces the answer.


**Current implementation evidence (28 December 2026):** the mainline chat path now runs public research through Data Scout collection, Risk Auditor source-metadata review, Commander report synthesis, a second Risk review and gated publication into the originating conversation. The browser acceptance covers answer-first transcript output, collapsed source/trace disclosures, search and page retrieval timestamps, no-source and provider-unavailable explanations, and reload persistence. This is strong deterministic acceptance evidence; search fixtures do not prove that every live external provider is available or that all publisher claims are true.

### P1 — Integrate and accept the existing in-flight implementation queue

**The implementation queue that was outstanding in the December 22 plan is now integrated on main.** Its merge history is recorded below; exact production and check receipts are in the [28 December live-state record](./CURRENT_LIVE_STATE_2026-12-28.md).

Merged foundations and follow-on work:
1. **Release and search correctness:** #798 (PR publisher isolation), #799 (relevance filtering and bounded source retrieval), #809 (research stop controls), #812 (server cancellation on client disconnect), and #816 (failed search-body classification).
2. **Model cancellation and browser acceptance:** #800 (load/inference cancellation), #811 (neutral owner-cancel UX), #813 (device-profiler error isolation), and #814 (specialist account-switch browser acceptance).
3. **Durable scheduler, storage, recovery and sandbox:** #801 (PostgreSQL durable scheduler), #803 (Neon object-storage adapter), #806 (read-only S4 recovery assessment), #807 (Linux scheduler sandbox), and #810 (UTF-8 artifact-size guard).
4. **Identity and independent Risk:** #818 (authenticated PostgreSQL worker principals), #819 (separate authenticated Risk Auditor task provenance), #820 (PostgreSQL claim-fixture isolation), and #824 (deterministic worker-principal resolver tests).
5. **Research and recovery verification:** #821 (long-query normalization and Data Scout synthesis), #822 (Node Agent OS SIGKILL recovery qualification), and #823 (private-memory/workspace restore across profiles).

The current documentation/release main is `7b9178dfe9472bda9386f0e41a7bcb38db92aa41`. Its exact-main DarkFinMo CI `52314946401`, GitLab backup mirror `52314946450` and CircleCI passed; Render deployment `dep-dcp750s9v7es73ecbf60` is live on that exact SHA. The application-code baseline remains `5c684fd30278daba882f06c25097c1c5b575ccd7` because PR #846 changed documentation only. Do not infer PostgreSQL, scheduler-host, Android or owner-acceptance qualification from a documentation-only release; use the individual test receipts and commissioning gates.

**Superseded branches:** retain PR #805 for audit only; its scheduler/Risk work was replaced by authenticated successor #819 and it must not be merged. PR #808 is the old 15-file documentation branch with stale main/dependency assertions; use this clean master-plan document instead. PR #817 is an older one-file operating-model refresh; the current live-state reconciliation is merged at `docs/CURRENT_LIVE_STATE_2026-12-28.md` by documentation PR #846. Neither old documentation branch is an implementation blocker.

**Remaining P1 boundary:** integration and release CI are complete for the merged queue, but this does not mean all P0–P10 acceptance is complete. Real external-provider availability, live owner-operated workflows, production Neon migration rehearsal, production worker-principal provisioning, target-host commissioning, backup restoration and owner acceptance remain separate gates in P2/P5/P8/P9/P10. Do not start recurring workers, pollers, schedules or recovery executors based solely on merged code or CI.

**P1 acceptance:**
- the previously outstanding application queue is integrated or explicitly superseded by a clean merged successor;
- exact-main GitHub Actions and CircleCI pass, with the specific PostgreSQL, sandbox, Android and browser qualifications recorded for their tested scope;
- answer-first same-turn public-research browser acceptance passes, including reload persistence, source timestamps, no-source handling and provider-failure disclosure;
- Render is verified live on the exact resulting main SHA;
- residual production commissioning remains disabled until isolated rehearsal, independent security review and owner authorization are completed.

### P2 — Provider-independent, free-first research and information access

Continue the existing research plan before any model-host redesign:
- audit existing search, page-reading, source-capture and research adapters; repair/reuse them before adding providers;
- maintain a provider-neutral registry for public discovery and retrieval, including permitted public pages, official issuer/regulator/government sites, RSS/Atom feeds, public repositories and no-key public data where lawful;
- prefer primary sources and use multiple independent sources when a claim needs corroboration;
- preserve discovery time, retrieval time, publication time, event time and validation time separately; never invent missing dates;
- keep provider health, last success, request budgets, source coverage, rate limits and transparent fallback order;
- impose URL/domain/protocol, response-size, timeout, parsing and retry/backoff limits; retain retrieval timestamps when caching;
- respect robots/access restrictions, authentication, terms, rate limits, copyright and source-reuse rights. Public accessibility does not grant redistribution rights;
- label retrieved leads separately from verified claims, and preserve missing/conflicting evidence in final chat outputs;
- use the existing Public Practitioner Research and Safe Benchmarking Protocol for research into public documentation, videos, public developer discussions and open-source methods; verify against primary sources, do not copy code, probe protected services or bypass access controls, and turn findings into controlled experiments.

Acceptance: a public research question returns a useful chat deliverable using permitted free/public sources without a mandatory paid key; source timestamps, provenance, gaps and provider failures survive into the answer.

### P3 — Entity Core intelligence and Universal Agent Runtime orchestration

- keep one canonical task lifecycle; do not add a second orchestration loop inside the chat component;
- improve intent classification for simple answers, public research, multi-source investigation, calculations, documents, code/repository review and approval-required workflows;
- plan against objectives, acceptance criteria, deliverables, evidence, tool/model policies, assigned employees, dependencies, budget, deadlines and stop conditions;
- resolve typed Business Capability Layer contracts rather than relying on brittle keyword-only routing;
- run independent steps concurrently only where dependencies and permissions allow; bound concurrency, wall time, active time, tokens, memory and external requests;
- stream meaningful short progress into the same originating chat turn; publish only complete, verified deliverables;
- preserve task/run/step identity, idempotency, checkpoints, cancellation, retry, pause and recovery;
- require read-back and independent/deterministic verification for consequential outputs; Risk Auditor remains independent of the employee under review.

Acceptance: one multi-step Finance & News task and one non-finance task use the same governed lifecycle and answer contract; missing capabilities fail truthfully without permission bypass or fabricated tool access.

### P4 — Dynamic specialist employee factory

- retain the six permanent employees; create temporary specialists only for a demonstrated capability gap;
- instantiate only from reviewed templates, never an arbitrary unrestricted prompt;
- bind every specialist to a unique execution identity, precise task mandate, approved tools/skills/model policy, private task-scoped workspace/memory, parent, supervisor, independent reviewer, resource/time limits and expiry;
- enforce least privilege, maximum concurrency, delegation-depth limits and non-recursive creation rules;
- prevent impersonation of canonical roles, memory leakage, authority escalation and self-promotion to permanent status;
- archive/expire temporary specialists and promote reusable templates only through Evolution proposal, tests and owner-controlled review.

Acceptance: one real non-finance task creates one bounded specialist, completes with permitted tools and evidence, receives independent review, and expires/archives correctly. Attempts to exceed mandate or spawn unbounded children fail closed.

### P5 — Six permanent employees: real operational acceptance

Every role must be assessed by exact role × task type × runtime × model profile × source class. A role manifest, persona, tool list or synthetic test alone is not operational acceptance.

- **Commander:** objective interpretation, decomposition, assignment, dependency coordination, progress, closeout and owner-facing delivery.
- **Data Scout:** source discovery/capture, provenance, time semantics, source limitations and evidence-gap reporting.
- **Quant Strategist:** reproducible deterministic calculations, assumptions, sensitivity, scenario range and uncertainty; no unsupported forecasts.
- **Risk Auditor:** separate authenticated execution identity, exact task/deliverable/evidence binding, review result, veto and unresolved claims.
- **UX Intelligence:** relevance, clarity, completeness, accessibility and review of the exact final deliverable; not factual truth certification.
- **Evolution Agent:** post-task diagnosis, evidence-linked proposals, independent review and settled outcome measurement; it cannot self-authorize tools or production changes.

Acceptance: each in-scope role executes a real bounded task, persists deliverable and evidence, has independent/deterministic verification, reports uncertainty, and can be inspected through Entity Core. Synthetic cohorts and owner-run work stay separate.

### P6 — Existing local-first model and deterministic capability maturity

This phase completes the current model strategy; it does not start the new backend migration.

- keep the current explicitly selected Browser WebLLM provider functional and safely cancellable while the current roadmap relies on it;
- complete model artifact identity, pinned manifests, byte/hash verification, device preflight, safe cache ownership, explicit user load/unload, worker isolation and Android/WebGPU qualification where required;
- retain the optional paired phone-local provider only as an edge option; do not make Termux, Device Runner or a separate app mandatory for the website;
- use deterministic local code for arithmetic, parsing, schema checks, transformations and other suitable workloads;
- retain provider-neutral employee/model assignment contracts and record exact provider/runtime/model identity per invocation;
- measure actual usage, limits, latency, download size and resource impact; clearly mark metrics the runtime cannot measure;
- keep paid APIs, paid models, hidden cloud fallback, mandatory API keys and paid upgrades disabled by default.

Acceptance: existing in-scope work operates reliably on its accepted current provider or deterministic capability, no silent provider switch occurs, and users receive transparent model/resource limitations. No backend migration is started in this phase.

### P7 — Evolution as a governed improvement process

- capture completed outcomes, failed steps, corrections and review findings with runtime-specific provenance;
- distinguish observation, hypothesis, proposal, approved experiment and measured result;
- create proposals with supporting evidence, expected effect, risk, test plan, rollback and resource/cost impact;
- run offline or isolated tests against a documented baseline;
- require independent review and owner approval for impactful changes;
- never let Evolution change permissions, Risk policy, production code, model weights, credentials or deployed configuration itself.

Acceptance: at least one improvement proposal is evaluated against a settled independent outcome cohort, with before/after evidence. A synthetic benchmark pass alone is not measured learning.

### P8 — Persistence, reliability, security, observability and recovery completion

Build on the P1 scheduler/storage/sandbox PRs and close their residual acceptance gaps:
- perform isolated current-schema Neon rehearsal; confirm database-enforced transaction boundaries, owner scoping, idempotency races, fencing, control/cancellation epochs, checkpoint consistency and safe counters;
- authenticate worker identities in a server-owned registry; reject caller-supplied worker labels as trusted identity; exercise spoof/replay and same-worker Risk attempts;
- validate private object-store policy and atomic evidence-ledger binding or explicit two-stage commit/reconciliation; keep model weights separate from deliverable/evidence storage;
- qualify the actual target execution host for Bubblewrap, namespaces, per-task cgroups, memory/swap/PID/CPU limits, seccomp, filesystem/network/secret denial and hard cancellation. CI-host success is not production-host qualification;
- test browser reload, worker/process termination, host/power loss, disk pressure, queue overload, stale locks, model/source outage, OOM, GPU unavailable and interrupted artifact downloads;
- verify encrypted export, offsite backup, cross-device restore and a real restore exercise;
- add privacy-safe metadata diagnostics and end-to-end trace correlation across parent/child tasks, tools, model calls, evidence, Risk receipts and final chat;
- enforce main branch protection, required status checks, independent code/security review, license/secret/dependency policy and rollback readiness;
- keep hosted workers, recurring jobs, background Android work and recovery executors disabled until explicit identity, consent, quota, stop/pause, monitoring, recovery and commissioning gates are accepted.

Acceptance: fault injection and restore exercises pass on the appropriate production-like host; no unauthorized action occurs; logs do not expose secrets/private prompts; branch protection is enforced. L3/L4 are still not commissioned by these tests.

### P9 — Finance-first proving mission and domain generalization

Finance is the first proving domain, not permission to trade.
- complete a bounded Finance & News workflow with current primary sources, timestamp semantics, evidence gaps and independent claim/source review;
- verify company/instrument identification and filing/source provenance; make market-data availability explicit;
- keep Quant results reproducible, assumption-bound and uncertainty-aware; no broker, order or paper-trading workflow;
- ensure Risk identifies unsupported facts, stale/conflicting evidence and integrity limitations;
- have UX verify that the final deliverable answers the owner's original question;
- publish through Commander only after required Risk/verifier gates; run Evolution as a separate terminal review;
- use the same Entity Core lifecycle, chat result contract and BCL to prove at least one non-finance domain (for example public research, document analysis or software inspection) with a bounded temporary specialist where needed.

Acceptance: a real bounded finance task and a real non-finance task produce useful chat deliverables with task lineage, exact evidence, independent verification and limitation records.

### P10 — Existing-roadmap final owner verification

This completes the pre-existing plan before the new model-host architecture is started. One owner-operated session on the existing website must:
1. sign in and confirm the correct account/session;
2. run the accepted current-provider Finance & News workflow through Entity Core;
3. inspect Commander, Data Scout, Quant, independent Risk and UX task lineage, evidence and final delivery;
4. trigger Evolution only after terminal task completion and inspect its separate proposal/review;
5. reload the site and verify the permitted result/evidence remains available;
6. run one non-finance task with a bounded temporary specialist and verify expiry;
7. verify pause/stop, cancellation, retry and available recovery behaviour;
8. record actual owner feedback and defects; do not claim acceptance without explicit owner confirmation.

The owner remains final authority. This phase does not imply L3/L4 activation, recurring departments, external side effects, paid spend, production changes or trading.

**Gate:** P0–P10 form the previously running DarkFinMo roadmap. They must be completed and accepted before P11 starts. This ordering is the user's explicit priority decision.

### P11 — Later architecture evolution: backend-first Model Centre

Only after P0–P10 are complete and verified does this new initiative begin. This is the user's new model-loading architecture, not an in-flight priority.

- define the provider-neutral backend Model Centre API and typed request/response/error contracts;
- create an approved model registry containing revision, license, quantization, context, capability profile, minimum RAM/VRAM, artifact size/digests and limitations;
- implement bounded model artifact download, exact integrity validation, quarantine, staging, persistent cache, load/unload, lifecycle states, single-flight locks, health and resource governance;
- extend existing Node Agent OS Ollama/llama.cpp support behind a private authenticated least-privilege service boundary; never weaken current loopback-only protections or expose an unauthenticated public endpoint;
- keep Render as the existing website/control plane, not the host for weights or inference. Qualify a separate private model runtime with persistent storage, RAM/VRAM, usage/cost limits, private reachability, restart and cancellation behaviour;
- implement centralized inference queues, bounded concurrency, priority/fairness, deadlines, token/context limits, cancellation, memory budgets, backpressure and overload responses;
- retain separate employee identity, role memory, private workspace, tool authority and store; shared inference does not merge employee context or ledgers;
- attest exact loaded runtime/model/artifact digest and bind each call to account, employee, task, run, step, authorization snapshot and usage receipt;
- preserve no-paid/no-cloud fallback by default and clear degraded mode when the private model host is unavailable;
- keep Browser WebLLM and the optional phone-local provider available during migration; no premature removal.

Acceptance: browser reload does not reload weights; multiple employees can safely share one loaded model while retaining separate task contexts; corrupt/unapproved artifacts cannot load; cancellation, restart, memory pressure and host outage behave predictably; private connectivity and actual host capacity are independently qualified.

### P12 — Backend provider cutover and final backend owner verification

Only after P11 host, service identity, security, resource and multi-role gates pass:
- route Entity Core and all accepted employees through the backend Model Centre by default;
- require actual load attestation, task-scoped authorization and independent Risk lineage for every invocation;
- keep Browser WebLLM as an explicit fallback/optional path only when policy permits; never silently switch provider;
- verify backend failure produces transparent degraded/blocked output, never paid cloud fallback;
- repeat the owner-operated end-to-end Finance & News and non-finance acceptance on the backend provider;
- test browser reload, task cancellation, streaming, host outage/restart, account isolation, model unload and recovery;
- remove or deprecate Browser WebLLM as the default only after owner acceptance and documented rollback readiness; do not remove the optional path without evidence it is no longer needed.

Acceptance: the owner explicitly accepts backend inference in the existing DarkFinMo website. This does not automatically commission L3/L4 departments or authorize production side effects. Those remain separate governance decisions.

## 8. Parallel workstreams and integration order

Parallelism is allowed only among work that belongs to the **existing P0–P10 roadmap** and has stable contracts/file ownership. The backend Model Centre workstream is P11 and is explicitly deferred until all existing milestones pass.

| Workstream | Scope | Dependency / sequence |
|---|---|---|
| A — Chat/search correctness | Transcript result pipeline, relevance, bounded retrieval, cancellation, reload and answer-first browser acceptance | P0; integrated on main via #798/#799/#800/#809/#811/#812/#816/#821/#824; live-provider and owner acceptance remain |
| B — Current scheduler and safe execution | PostgreSQL scheduler, authenticated worker principals, separate Risk Auditor tasks, object storage, read-only S4 and Linux sandbox | P1 implementation integrated on main; production database rehearsal, principal provisioning and target-host commissioning remain in P8 |
| C — Free/public research | Provider-neutral public discovery/page retrieval, timestamp semantics, source rights and independent corroboration | P2; can proceed alongside stable P0/P1 interfaces |
| D — Entity Core runtime and BCL | Intent planning, task lifecycle, capability registry, bounded dependencies, progress, cancellation and verification | P3; depends on canonical chat/task/evidence contracts |
| E — Specialist factory | Reviewed templates, isolated identities/workspaces, permissions, budgets and expiry | P4; depends on runtime identity and permission contract |
| F — Six employee real-work acceptance | Role-specific tasks, model invocation provenance, independent review and deliverables | P5; depends on tested model path and runtime/BCL |
| G — Current local-first model and deterministic capability | Existing Browser WebLLM/optional phone-local provider reliability, deterministic tools, artifact integrity and cost controls | P6; complete current provider before any migration |
| H — Evolution | Evidence-linked post-mortems, controlled experiments and settled outcome measurement | P7; depends on stable task/evidence outcomes |
| I — Reliability, recovery and governance | Host/process loss, backups, cross-device restore, security, branch protection and production-like acceptance | P8; builds on P1 code without premature worker activation |
| J — Domain proving | Finance and at least one non-finance end-to-end owner task | P9; depends on research, employees and independent review |
| K — Final pre-backend owner session | Signed-in acceptance of the existing roadmap on the current provider | P10; must be complete before P11 begins |
| L — Backend Model Centre redesign | Backend registry/artifact lifecycle, private model host, centralized loading/queue/resource controls and attestation | P11 only, after every P0–P10 acceptance gate is complete |
| M — Backend provider cutover | Governed switch to backend as primary, browser transition/rollback path and final backend owner acceptance | P12 only, after P11 host, security and multi-role gates pass |

Use separate branches for independent changes, avoid concurrent edits to shared contracts, and do not duplicate features across PRs. Exact-head validation and independent review must be repeated after every rebase. No workstream may merge around an unresolved prerequisite. The daily execution cadence prioritizes P0/P1 and then the next unfinished pre-backend milestone; P11/P12 must not displace current work.

## 9. Acceptance scoreboard — what exists versus what remains

| Area | Existing evidence | Still required |
|---|---|---|
| Website and Entity Core | website-native command surface, task/chat lineage and shared runtime | end-to-end owner acceptance across command, assignment, monitoring and governance |
| Six employees | canonical roles, tool paths, identity/provenance tests and selected workflows | real task cohorts for every role/runtime/task type |
| Chat/search | answer-first originating-chat research path, bounded retrieval, cancellation, timestamp/error provenance, Risk-gated publication and reload persistence are in main | live-provider availability across external sources, real owner usefulness and truthful degraded modes |
| Browser model | WebLLM worker, artifact manifest/attestation, preflight, explicit loading and cancellation branch | no longer the primary required path once backend parity is accepted |
| Node Model Centre | local Ollama/llama.cpp adapters, loopback enforcement, model inventory and inference plumbing | central authenticated backend service, managed download/load lifecycle, remote-private connectivity and host qualification |
| Model quality | task/model provenance and benchmark scaffolding | real settled cohorts for exact runtime/model/role/task combinations |
| Scheduler | PostgreSQL durable adapter, lease fencing, authenticated database worker principals, separate persisted Risk Auditor task and PostgreSQL 18 conformance are integrated on main | isolated production-Neon schema rehearsal, least-privilege production role/principal provisioning, credential lifecycle, production-host qualification and explicit commissioning |
| Evidence storage | bounded object-store adapter is integrated on main and covered by tests | verify private bucket policy and owner authorization, atomic evidence-ledger binding/reconciliation, production credentials and isolated production rehearsal |
| Independent Risk | separate persisted Risk Auditor task, distinct authenticated PostgreSQL principals, database-backed attestation and deterministic resolver tests are integrated on main | production principal provisioning, revocation/rotation rehearsal, actual least-privilege review and independent commissioning assessment |
| Sandboxing | Linux namespace, secret-denial, hard-kill and scheduler sandbox qualification are integrated and passed in CI | qualify the actual target production host, verify per-task resource enforcement and complete independent security review |
| Recovery | browser reload, Node Agent OS SIGKILL recovery, private-memory/workspace restore and read-only S4 assessment are integrated and tested | production backup/restore exercise, power-loss/cross-device recovery acceptance and separately authorized recovery executor commissioning |
| Evolution | advisory owner-triggered proposals and outcome projections | measured before/after improvement against settled outcomes |
| Autonomy | L1 and selected L2 workflows | broad L2 evidence first; L3/L4 independent governance and commissioning |
| Production | Render deployment is live on current main `7b9178df`; main GitHub Actions, GitLab mirror and CircleCI passed | external owner-operated browser/API acceptance; Render has no configured explicit health-check path; do not infer a health-probe pass from deploy status |

**Current verified repository/deployment baseline (28 December 2026):** GitHub `main` is `7b9178dfe9472bda9386f0e41a7bcb38db92aa41`. Render service `darkfinmo-production` (`srv-dc4l60e1egvs738s0r2g`) is live on that exact SHA via deployment `dep-dcp750s9v7es73ecbf60`. Main DarkFinMo CI `52314946401`, GitLab backup mirror `52314946450` and CircleCI passed on this exact main SHA. PR #846 was documentation-only; the application-code baseline remains `5c684fd30278daba882f06c25097c1c5b575ccd7`, which includes the merged parser classification correction #841. The service remains the existing Free Singapore web service, auto-deploying after checks pass. Deployment state is verified, but this is not a substitute for owner-operated browser acceptance or proof that every provider is available.

## 10. Daily continuation and execution cadence

**Standing priority:** finish the existing roadmap phases P0–P10 first. Backend Model Centre implementation is P11 and provider cutover is P12. Do not move implementation effort to P11/P12 while any P0–P10 acceptance work remains open. Documentation may be maintained, but architecture preparation must not displace current engineering.

At every continuation:
1. Re-read this master plan and check current GitHub `main` SHA.
2. List open PRs and dependency graph; identify duplicates, stale bases and overlapping edits.
3. Inspect exact-head GitHub Actions, CircleCI and required reviews for every candidate integration. GitHub Actions is the authoritative repository CI; keep the GitLab backup mirror aligned where practical, but do not treat unavailable GitLab CI as a required gate.
4. Verify current Render production deployment and ensure the live SHA matches the intended main SHA.
5. Reconcile the roadmap, charter, acceptance matrix, work-unit status, checkpoints and recovery documents.
6. Choose the highest-priority unfinished work unit with no unresolved prerequisite. Use multiple independent workstreams where safe.
7. Run targeted tests; wait for and inspect exact-head CI evidence. Separate passed, failed, running, skipped and unavailable.
8. Merge only when the standing merge rule is satisfied: exact current head/base, complete diff review, no duplicate/conflicting code, all required tests/statuses green, independent review where required, clean mergeability and no safety/security/permission/licensing/acceptance blocker.
9. After merge, verify new main SHA, post-merge checks and Render live deployment separately.
10. Update this plan and status registers only when source and verification evidence justify the new status.
11. Keep final owner sign-in and real owner workflow as P10. If owner acceptance is unavailable, continue safe independent work and never fabricate acceptance.
12. Report exact main SHA, PRs/branches touched, tests and reviews, production SHA, newly accepted work, blockers and next dependency-ready unit.

The user's requested ChatGPT continuation cadence is a development reminder, not a DarkFinMo-hosted scheduler. It does not imply work continues between sessions. Do not promise background execution.

## 11. Definition of done for every work unit

Every work unit must include:
- clear user-visible objective, exact scope and acceptance criteria;
- source modules/contracts it extends and architecture boundaries it must preserve;
- role, task, account and runtime identity;
- least-privilege tool/model/data access;
- model/provider selection, artifact provenance and limits where relevant;
- timeout, cancellation, pause, retry, failure and stop behaviour;
- persisted task/run/checkpoint/evidence/deliverable references where applicable;
- independent Risk or deterministic verification appropriate to impact;
- automated positive and negative tests, browser/account isolation and runtime-specific tests where relevant;
- exact-head GitHub Actions and CircleCI evidence plus independent review when required;
- deployment evidence distinguished from merge/build evidence;
- documentation that marks implemented, tested, merged, deployed, owner-verified and commissioned separately;
- no paid dependency, secret, production change, worker, external effect or authority expansion without separate explicit approval.

## 12. Hard boundaries and release rules

- Existing DarkFinMo repository and one website only.
- Entity Core remains the sole owner command/intelligence surface.
- Preserve Universal Agent Runtime, Model Centre, Business Capability Layer, six canonical employees and bounded specialist factory.
- Preserve separate Node Agent OS, Browser Agent OS and Entity Core identities, stores, task histories, evidence and private memory.
- Backend-first does not mean large inference inside the Render Free web service.
- Free/open-source/local-first by default. No mandatory paid API/model, hosting upgrade, paid fallback or surprise spend.
- No arbitrary public model endpoint, unrestricted shell, arbitrary file/network access, unverified model artifact or secret in prompts/logs.
- No self-granted permissions, self-approval, unbounded specialists, hidden recurring worker or unauthorized data pooling.
- No real-money trading, broker execution or paper trading.
- No production Neon migrations, Render settings/secrets/roles, worker activation, recurring schedule or autonomous execution without the separate applicable owner approval and commissioning process.
- High-impact finance/legal/customer decisions, external communication, production deployment, security/identity/credential/permission changes and destructive data actions remain owner-gated.
- Never report a task, employee, stage, deployment, model or autonomy level complete without its specific evidence. Tests prove only their tested scope.
- Main-branch protection and required checks must be enforced before any L3/L4 commissioning. Independent review is not self-approval.
- A browser provider may be retired as default only after backend real-host acceptance; no premature removal that leaves Entity Core without a working inference path.

## 13. Completion definition

DarkFinMo is ready for owner acceptance when:
- the same website presents a reliable answer-first Entity Core conversation;
- the backend Model Centre loads and attests an approved local model independently of the browser session;
- all employee model calls pass through governed routing with exact identity and provenance;
- the Universal Agent Runtime provides durable, recoverable, bounded task execution;
- the six permanent employees demonstrate real owner-relevant work, persisted deliverables and independent verification;
- temporary specialists are created only within approved scope and expire correctly;
- finance and at least one non-finance domain complete end-to-end;
- Evolution demonstrates a measurable, independently reviewed improvement proposal;
- security, privacy, host isolation, backup/restore, branch protection and stop controls pass independent review;
- the final owner session verifies the complete workflow.

Only after these are satisfied may the owner separately consider L3/L4 commissioning. A plan, UI, role manifest, green test suite, merged PR or running model alone does not satisfy this definition.

---

## Appendix A — current source-of-truth references

- [DarkFinMo roadmap](../DARKFINMO_ROADMAP.md)
- [Digital Workforce Charter](./DIGITAL_WORKFORCE_CHARTER_2026-12-09.md)
- [Digital Workforce Acceptance Matrix](./DIGITAL_WORKFORCE_ACCEPTANCE_MATRIX.md)
- [Digital Workforce Work Unit Status](./DIGITAL_WORKFORCE_WORK_UNIT_STATUS_2026-12-11.md)
- [Previous Entity Core Intelligence Platform Execution Plan](./ENTITY_CORE_INTELLIGENCE_PLATFORM_EXECUTION_PLAN_2026-12-14.md)
- [Model Centre provider implementation notes](./model-centre-phase2.md)
- [Browser Model Centre commissioning record](./local-model-commissioning-phase8.md)
- [Current live-state record — 28 December 2026](./CURRENT_LIVE_STATE_2026-12-28.md)
- [Scheduler, continuation and recovery checkpoints](./CONTINUATION_CHECKPOINT.md), [RECOVERY.md](../RECOVERY.md)

These supporting records must be reconciled when implementation changes. Historical snapshots remain historical; this master plan and the live repository/deployment state govern current priority and status.
