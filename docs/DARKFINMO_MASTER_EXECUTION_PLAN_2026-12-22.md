# DarkFinMo Master Execution Plan — Backend-First Entity Core

**Plan version:** 2.0  
**Date:** 22 December 2026  
**Repository:** `mixmasti12-create/darkfinmo`  
**Product boundary:** the existing DarkFinMo website only  
**Primary product:** Entity Core — the owner's central intelligence, command and governance surface  
**Status:** authoritative integrated execution plan proposed for review; implementation status must be revalidated against GitHub `main`, exact-head checks and production evidence at every continuation.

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

Phases are acceptance gates, not dates. Dependency-ready work may proceed in parallel; a later phase must not be declared complete merely because an earlier branch merged.

### P0 — Owner-visible correctness and current release hygiene

Keep the immediate product problem first: a normal search/research question must return its useful answer in the same Entity Core conversation.

Work:
- trace chat submission through intent, capability, task, research, model, normalization, persistence, streaming and transcript rendering;
- maintain one canonical chat-result contract: direct answer, deliverable, source links/timestamps, verification status, uncertainty, failure reason and inspectable task reference;
- correct relevance screening, bounded parallel retrieval, response limits, cancellation and partial/zero-result handling;
- preserve same-turn correlation, streaming, retry, reload and out-of-order-event protection;
- retain clear owner controls to stop model loading and cancel buffered/streaming inference while the browser provider exists;
- simplify the existing website UI: remove redundant buttons, duplicate status panels and unnecessary model controls; expose only the controls needed for the current task and owner governance, and keep the answer/result in the existing chat surface;
- complete the clean publisher-safety base and dependency-aware rebase/exact-head verification for the active chat/model changes.

Acceptance:
- user-level browser test enters a real query and sees the useful answer in the transcript;
- partial results, no results, stale/malformed sources, timeouts and cancellation are truthful;
- no generic status panel or raw internal JSON substitutes for an answer;
- no stale result overwrites a newer turn;
- CI, browser/account isolation and CircleCI pass on the exact final PR head.

### P1 — Finish the work already in progress (current execution priority)

**Priority rule:** complete this phase before beginning backend Model Centre implementation in P2. The backend-first architecture is approved and documented, but it must not displace existing work or trigger a premature model migration.

Work in this phase:
1. **CI/release-safety base — PR #798:** complete independent workflow/security review and exact-head checks for the read-only pull-request validator and main-only publisher separation. Merge only when all gates pass.
2. **Chat/search quality — PR #799:** after #798 is integrated, rebase and validate the relevance filter, bounded parallel source retrieval, cancellation, warnings, partial/no-result handling and same-turn chat deliverable. Confirm the actual answer appears in the originating Entity Core conversation.
3. **Current model reliability — PR #800:** after #798 is integrated, rebase and validate owner-visible stop-model-load plus task-driven cancellation of streaming/non-streaming WebLLM inference. This is required to make the current provider safe while it remains in use; it is not the backend migration.
4. **Durable scheduler — PR #801:** after #798 is integrated, complete the exact-head PostgreSQL adapter, migrations and disposable PostgreSQL 18 conformance. Do not apply the proposal to production Neon.
5. **Storage and independent review evidence — PRs #803 and #805:** once #801 is accepted, rebase and validate the Neon object-storage adapter and separately persisted Risk Auditor task-provenance flow. Close the private bucket policy, atomic ledger binding/reconciliation and server-authenticated distinct reviewer identity gaps.
6. **Recovery — PR #806:** after the storage parent is integrated, validate the read-only S4 assessment, bounded privacy-safe observation and current-schema isolated rehearsal. It must remain assessment-only until separately commissioned.
7. **Sandbox — PR #807:** complete the clean S2–S4 successor to #780, including per-task cgroup v2 enforcement, Bubblewrap namespaces, seccomp hardening, secret/network/filesystem denial, cancellation/deadline termination, artifact redaction/digest and injected evidence-writer contract. Obtain independent review and qualify the actual target host separately.
8. **Legacy queue cleanup:** #807 is the clean-history successor to draft #780; preserve #780 as audit history and close it as superseded only after #807's exact-head validation and review are complete. #795/#796 and #786 are legacy predecessors to #806/#805/#803; do not merge duplicate branches. Keep #476 (branding) separate from this critical path; do not merge it unchanged if it rolls back current artwork.

The dependencies are not all parallel: #798 is the clean parent; #799, #800 and #801 must be reconciled on the resulting main; #803 and #805 follow #801 and may progress independently after the parent is stable; #806 follows #803; #807 follows the clean S2/storage/S4 chain. Rebase each child to the actual current main after a parent merge and rerun exact-head checks. A green check from an old head does not validate a rebased head.

**P1 acceptance:**
- Every active PR above is merged safely or explicitly closed/superseded with its replacement proven; no duplicate implementation remains active.
- All required exact-head GitHub Actions and CircleCI results pass; independent review is recorded for CI/security, database, storage, Risk identity and sandbox boundaries.
- P0 chat/search browser acceptance passes on the integrated main branch; current browser model loading/inference can be cancelled safely.
- S2/S3/S4 work is validated to its documented scope; no production Neon migration, model host, worker, poller, timer, recovery executor or recurring schedule is enabled without separate commissioning.
- Post-merge tests and Render production deployment are verified on the resulting exact main SHA.
- Only after this completion gate is satisfied may P2 backend Model Centre implementation become the next major architecture workstream.

### P2 — Backend-first Model Centre contract and model lifecycle (deferred until current work is complete)

Work:
- define the internal Model Centre provider-neutral API and typed request/response/error contract;
- define task/role/model assignment policy and the exact attestation/receipt required for every invocation;
- extend the existing Node Agent OS Ollama/llama.cpp adapters into an authenticated backend model-service boundary without weakening their current loopback safety checks;
- implement registry, approved artefact manifest, explicit bounded download, SHA-256 verification, staging, load/unload, cache inventory and quarantine;
- implement lifecycle states, locks/single-flight loading, health checks and safe restart;
- add resource-aware inference queues, bounded concurrency, deadlines, cancellation, token/context limits and backpressure;
- support streamed and non-streamed output with identical authorization and receipt semantics;
- report when actual memory/GPU usage cannot be measured;
- make the website show backend readiness, loaded model identity, progress, queue state and last error without exposing secrets;
- design private, authenticated connectivity from Render control plane to a resource-qualified model host. Do not rely on Render Free capacity, browser-local storage or a public model API.

Acceptance:
- repeated employee requests reuse one approved loaded model where safe;
- a browser reload does not trigger a model download or unload the backend model;
- partial/corrupt/oversized/unapproved artifacts never become loadable;
- concurrent load, unload, cancellation, timeout, host restart and memory pressure behave deterministically;
- one account cannot inspect or invoke another account's private task context;
- exact runtime/model/artifact identity is recorded;
- backend path passes real host qualification before becoming default.

### P3 — Governed provider cutover and chat integration (after backend acceptance)

Work:
- route Entity Core and the six canonical roles through the shared Model Centre contract;
- keep role-specific instruction, memory, task scope, tool policy and privacy boundaries outside the shared model cache;
- move the backend provider to the default only after P1 acceptance and backend host commissioning;
- keep Browser WebLLM as optional explicitly selected provider during transition; do not remove it until real end-to-end acceptance completes;
- keep phone-local/Termux path optional, explicitly paired and non-required;
- prohibit silent provider substitution; surface backend-unavailable/degraded states clearly;
- migrate benchmark, quality and usage evidence to per-runtime/model-profile cohorts with exact model provenance;
- verify all six roles' call-time authorization and independent Risk path on backend inference.

Acceptance:
- one website-native conversation uses backend-managed inference without downloading weights to the browser;
- all model calls retain task/run/role/account/provider receipts;
- selected browser/phone providers cannot be activated by an employee or task without an authorized policy decision;
- backend failure does not trigger an unapproved cloud or paid fallback;
- browser remains responsive while backend inference runs.

### P4 — Durable scheduler, artifact binding and recovery foundation

Continue S0–S6 as one integrated governed runtime, not a second orchestrator.

- **S0/S1:** preserve and harden the deterministic in-memory lifecycle simulator, lease rules, fencing, task/dependency contracts and cancellation.
- **S2:** complete the owner-scoped PostgreSQL durable adapter, migrations, serializable transaction boundary, least-privilege service role, idempotency reservation, control/cancellation epochs, checkpoints, leases and database conformance. Run a current-schema isolated Neon rehearsal; do not migrate production as part of development.
- **S2 Risk provenance:** require a separately persisted Risk Auditor task for tasks that require independent review; bind exact target task, deliverable digest, source-evidence references, reviewer start/completion events and authenticated distinct reviewer principal. Caller-supplied worker labels are not trusted identity.
- **S2/S3 storage:** finish bounded streaming object storage, artifact metadata/digest/chunk/byte checks and a verified atomic binding or explicit reconciliation protocol to the canonical ledger. Private bucket policy and permissions must be attested; model weights are separate.
- **S3 execution:** integrate the Linux sandbox only after disposable process/workspace, namespace, filesystem/network/secret denial, cgroup memory/PID/CPU, seccomp, hard cancellation/deadline, bounded stdout/stderr and artifact redaction/integrity are proven on a qualified host. A passing generic CI container is not production-host proof.
- **S4:** make recovery assessment owner-scoped and read-only first; test classifications and privacy-safe observability. Recovery mutation/execution requires separate review and explicit commissioning.
- **S5:** independent database, model-host, runtime, artifact, permission and governance review; enforced branch protection/required checks.
- **S6:** separate owner commissioning decision. Until then no hosted scheduler worker, queue poller, recurring timer, recovery executor or autonomous background department.

Acceptance:
- disposable PostgreSQL conformance and current-schema rehearsal pass;
- leases/fencing, cancellation epochs, idempotency races, control epochs, role membership, counters and recovery classifications have failure-path tests;
- task completion cannot bypass independent Risk requirements;
- model/runtime/artifact calls correlate to the canonical task without merging stores;
- no production migration or worker is activated by a PR that only proposes an adapter.

### P5 — Universal Agent Runtime intelligence and Business Capability Layer

Work:
- use one task lifecycle; do not build a hidden orchestration loop inside the chat component;
- classify simple answer, research, multi-source investigation, document analysis, deterministic calculation, coding/review and approval-required workflows;
- plan against deliverables, evidence, capabilities, role/model assignments, dependency graph, budgets, deadlines and stop conditions;
- resolve capabilities through typed registry contracts rather than brittle keyword routing;
- run dependency-safe steps concurrently under bounded concurrency and owner policies;
- expose meaningful short progress updates in the same originating chat turn;
- perform read-back and verification before publication;
- retain pause, revoke, cancellation, retry, interruption and recovery behaviour at every relevant capability boundary.

Acceptance:
- one multi-step finance task and one non-finance task complete through the same runtime and chat-result contract;
- permissions are checked before every tool and model invocation;
- missing capability yields a bounded truthful result, not fabricated tool access or success.

### P6 — Six permanent employees: real operational acceptance

For each employee, prove exact role × task type × runtime × model profile × source class. Do not accept a role because a persona, profile, tool manifest or synthetic fixture exists.

- Commander: planning, assignment, orchestration, blocker handling, synthesis and accountable closeout.
- Data Scout: permitted discovery/capture, source limits, provenance, timestamp handling and evidence-gap reporting.
- Quant Strategist: reproducible deterministic calculations, assumptions, sensitivity, uncertainty and no unsupported forecast.
- Risk Auditor: separate authenticated reviewer execution, exact digest/evidence binding, pass/fail/veto and visible unresolved facts.
- UX Intelligence: relevance, clarity, completeness, usability and exact-deliverable review.
- Evolution: separate terminal post-mission review, evidence-linked proposal and measured effect; no ordinary execution permission expansion.

Acceptance:
- every in-scope role completes a real bounded owner-assigned task, persists its deliverable and evidence, passes independent/deterministic verification, reports limitations and can be inspected by the owner;
- synthetic results and human owner-run results remain clearly separate;
- negative paths cover paused/revoked role, unavailable model/tool, stale evidence, Risk veto, cancellation, timeout, retry and recovery.

### P7 — Bounded dynamic specialists and adaptive capability

Work:
- identify genuine capability gaps before creating a specialist;
- create only from reviewed templates and bind unique identity, mandate, scoped tools/model, private task memory/workspace, supervisor and independent reviewer;
- enforce concurrency, depth, time, token, memory and tool quotas;
- expire/close/archive temporary specialists and preserve only approved reusable templates;
- prevent identity impersonation, memory leakage, authority escalation, recursive creation and unreviewed persistence.

Acceptance:
- one real non-finance capability gap is handled by a single bounded specialist and independently reviewed;
- the specialist cannot access unrelated memory or exceed its mandate and expires correctly.

### P8 — Free-first research, deterministic capability and domain generalization

Work:
- audit and reuse existing same-origin public research adapters before adding providers;
- keep search/page retrieval provider-neutral with official/public pages, RSS/Atom and permitted free public sources;
- preserve discovery, retrieval, publication, event and validation timestamps independently;
- use primary sources and independent corroboration where needed; distinguish retrieval integrity from claim truth;
- respect terms, rights, quotas, rate limits, robots/access controls and copyright; accessibility does not imply redistribution permission;
- use deterministic local code for calculations, parsing, validation and transforms where suitable;
- expose source/provider health, limits, failure and degraded-mode status;
- extend the capability registry to justified non-finance domains without widening permissions;
- follow the existing [Public Practitioner Research and Safe Benchmarking Protocol](./ENTITY_CORE_PUBLIC_PRACTITIONER_RESEARCH_PROTOCOL_2026-12-14.md) when researching public documentation, videos, developer discussions, community experience and open-source approaches; validate claims against primary sources, respect licenses/terms, do not copy code or bypass access controls, and convert findings into controlled experiments rather than a competing product.

Acceptance:
- finance and at least one non-finance workflow return useful chat deliverables with timestamped source evidence and explicit uncertainty;
- no paid key is mandatory and no hidden paid/cloud fallback exists.

### P9 — Evolution, measurement and continuous improvement

Work:
- capture outcome, failures, user correction and review findings as bounded runtime-specific evidence;
- separate observation, hypothesis, proposal, approved experiment and measured result;
- propose improvements with evidence, expected effect, risk, test plan, rollback and cost/resource impact;
- test offline or in isolated environments against a documented baseline;
- require independent review and owner approval for impactful changes;
- do not allow Evolution to grant itself permissions, alter Risk policy, rewrite model weights, deploy or change production.

Acceptance:
- at least one proposal is evaluated against a settled independent outcome cohort with documented before/after measures;
- synthetic benchmark pass is not described as causal learning or real-world improvement.

### P10 — System reliability, security, backup and governance

Work:
- verify end-to-end trace correlation across chat, parent/child tasks, employees, tools, model calls, artifacts, Risk and final answer;
- test model host/network loss, runtime restart, corrupted/partial downloads, OOM, GPU unavailable, queue overload, stale cache, secret exposure attempts, account switching and provider refusal;
- test browser reload, Node process kill, host power loss, disk failure, encrypted backup/restore and second-device recovery;
- qualify production-host sandbox capabilities separately from CI;
- enforce branch protection and required checks, independent PR review, secret scanning, license review and dependency policy;
- publish privacy-safe operational metrics without private prompts, credentials or cross-runtime data pooling;
- commission only with documented identity, consent, resource budgets, quotas, pause/stop, audit, recovery and rollback.

Acceptance:
- independent security/governance review completed;
- all required negative-path and recovery tests pass on the exact production-like host/runtime;
- offsite backups and an actual restore exercise are verified;
- no L3/L4 authority is inferred from green CI or merged code.

### P11 — Final owner-operated verification and staged commissioning

This remains the last acceptance phase and must not block independent source-side work, tests, documentation or mocked-auth acceptance.

One owner-operated session on the existing production website must:
1. sign in to the correct owner account;
2. confirm the backend Model Centre status and actual loaded model/artifact/runtime attestation;
3. run a research query through Entity Core chat and see the useful answer in the same conversation;
4. inspect Commander parent and specialist child tasks, model/tool calls, Data Scout evidence, Quant calculations, independent Risk receipts, UX report review and publication;
5. trigger Evolution separately after terminal completion and inspect its evidence-linked proposal;
6. reload the website and confirm the answer and permitted records remain available;
7. run a non-finance task using a bounded temporary specialist and verify expiry;
8. verify provider failure, stop/cancel and recovery behaviour;
9. provide explicit owner feedback and accept or reject the release.

L3/L4 commissioning is a separate subsequent decision after all relevant evidence exists. No one owner test grants permission for recurring schedules, hosted workers, external effects, paid spend or production changes by default.

## 8. Parallel workstreams and integration order

Run independent work in parallel only after shared contracts and file ownership are clear.

| Workstream | Scope | Dependencies | Output |
|---|---|---|---|
| A — Chat/search correctness | P0 transcript, search relevance, bounded retrieval, cancellation and reload | canonical chat-result and task contracts | useful same-turn answer with evidence |
| B — Backend Model Centre | registry, artifact lifecycle, private host, Ollama/llama.cpp adapters, queue, attestation | model-service contract, identity and permission contract | backend inference with no browser weight download |
| C — Scheduler/database | PostgreSQL S2, Risk provenance, object storage, S4 read-only recovery | scheduler transaction contract and clean publisher base | durable task/evidence/recovery foundation |
| D — Secure executor | sandbox, cgroups, secrets, filesystem/network controls, artifact redaction | canonical task budget and atomic evidence writer | bounded isolated capability execution |
| E — Runtime/capabilities | intent, plan, capability registry, orchestration and deterministic tools | Universal Agent Runtime contracts | one governed execution path |
| F — Six employees | role-specific real-work tasks, model routing and review | A, B and E interfaces | independently verified work |
| G — Dynamic specialists | templates, private scope, permissions, quotas and expiry | task identity and permission contracts | safe bounded specialist creation |
| H — Research and domains | free/public sources, provenance and non-finance capabilities | source/evidence contract | reliable multi-domain tasks |
| I — Evolution | post-mortem, experiments and measurement | settled task outcomes and independent review | evidence-backed improvement |
| J — Quality/governance | integration, negative paths, branch protection, backup and owner acceptance | all relevant workstreams | release/commissioning evidence |

The current PR dependency map is part of this schedule:
- **#798** is the clean publisher-safety base; it requires independent review and exact-head checks before merge.
- **#799** combines search relevance and bounded source retrieval; it is stacked on #798.
- **#800** combines owner-visible browser model-load cancellation with task-driven inference cancellation; it is stacked on #798. It is transition-path safety work, not the target backend architecture.
- **#801** is the clean PostgreSQL durable scheduler base on #798.
- **#803** is the clean Neon object-storage successor stacked on #801.
- **#805** is the clean persisted independent Risk Auditor provenance successor stacked on #801.
- **#806** is read-only S4 recovery assessment stacked after #803.
- **#795/#796** and **#786** are legacy dependent branches with clean successors; rebase or close as superseded only after successor proof and dependency reconciliation.
- **#780** remains a draft sandbox proposal on an older base. Preserve its useful test evidence, but rebase/replace it onto the current clean scheduler chain and rerun all exact-head/host tests before acceptance.
- **#476** is an old branding proposal; do not merge unchanged if it would roll back current artwork. Restage only a still-required delta from current main.

Do not duplicate the same feature across PRs. Do not merge a dependent PR before its parent; after parent merge, rebase/reconcile each child and rerun exact-head checks. A green result on a superseded SHA is not validation for the current head. Require independent review for security, scheduler, model-host and permission-boundary work. No production migration, Render configuration change, new worker or commissioning action is authorized by the existence of these PRs.

## 9. Acceptance scoreboard — what exists versus what remains

| Area | Existing evidence | Still required |
|---|---|---|
| Website and Entity Core | website-native command surface, task/chat lineage and shared runtime | end-to-end owner acceptance across command, assignment, monitoring and governance |
| Six employees | canonical roles, tool paths, identity/provenance tests and selected workflows | real task cohorts for every role/runtime/task type |
| Chat/search | answer-first presentation and bounded public search work are in main; #799 improves relevance/retrieval | current exact-head merge, real owner usefulness and truthful degraded modes |
| Browser model | WebLLM worker, artifact manifest/attestation, preflight, explicit loading and cancellation branch | no longer the primary required path once backend parity is accepted |
| Node Model Centre | local Ollama/llama.cpp adapters, loopback enforcement, model inventory and inference plumbing | central authenticated backend service, managed download/load lifecycle, remote-private connectivity and host qualification |
| Model quality | task/model provenance and benchmark scaffolding | real settled cohorts for exact runtime/model/role/task combinations |
| Scheduler | in-memory S0/S1 and transaction contract; #801 proposes PostgreSQL S2 | exact-head review, isolated schema rehearsal, production-like durability proof |
| Evidence storage | bounded object-store adapter proposal #803 | private bucket policy, atomic ledger binding/reconciliation and security review |
| Independent Risk | separate Risk role and persisted provenance proposals | authenticated distinct reviewer principal, spoof/replay test and review acceptance |
| Sandboxing | #780 contains Linux namespace/cgroup/security test work | current-base integration, per-task enforcement, production-host proof, independent review |
| Recovery | browser reload/process recovery coverage and read-only S4 proposal | durable recovery, power-loss/cross-device restore and recovery exercise |
| Evolution | advisory owner-triggered proposals and outcome projections | measured before/after improvement against settled outcomes |
| Autonomy | L1 and selected L2 workflows | broad L2 evidence first; L3/L4 independent governance and commissioning |
| Production | current website deployment | confirm each merged SHA's exact post-merge checks and live Render SHA; no PR is deployed automatically before merge |

**Current verified repository/deployment baseline:** GitHub `main` is `d7557d94d38cdb83fda96f6808a91577c651ee77`. Render service `darkfinmo-production` (`srv-dc4l60e1egvs738s0r2g`) is live on that exact SHA via deployment `dep-dckru6s9v7es739ju7n0`. The service remains the existing Free Singapore web service, auto-deploying after checks pass. This baseline is a source/deployment fact, not proof that all acceptance stages are complete.

## 10. Daily continuation and execution cadence

**Standing priority:** P0 and P1 existing work must be completed before P2 backend Model Centre implementation. Documentation, research and architecture preparation for P2 may remain available, but do not move implementation effort away from P0/P1 unless the user explicitly changes this order.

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
- [Scheduler, continuation and recovery checkpoints](./CONTINUATION_CHECKPOINT.md), [RECOVERY.md](../RECOVERY.md)

These supporting records must be reconciled when implementation changes. Historical snapshots remain historical; this master plan and the live repository/deployment state govern current priority and status.
