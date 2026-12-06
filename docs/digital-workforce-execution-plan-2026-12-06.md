# DarkFinMo Digital Workforce — Execution Plan
Date: 6 December 2026
Status: active implementation plan

## Product objective

Evolve DarkFinMo into a governed AI-operated digital organization. The six specialist agents are operational employees, not chat personas. Each has a stable identity, objective, private memory, workspace, skills, tools, permission boundaries, execution records and recovery state. Shared organizational infrastructure coordinates work without collapsing the agents into one identity.

The initial organization remains finance-focused: financial research, quantitative analysis, risk review, financial-news intelligence, product experience quality and organizational learning. Broader business workflows are added only when their data and action boundaries are explicitly designed and tested.

## Target organization

- **Commander — organization manager:** receives objectives, decomposes work, assigns dependencies, coordinates handoffs and accepts verified outcomes. Commander retains mission and doctrine approval authority.
- **Data Scout — research department:** searches approved public sources, inspects filings and market data, and records provenance, publication/event dates, retrieval times and freshness.
- **Quant Strategist — analysis department:** performs deterministic calculations, scenarios, statistical work and uncertainty-aware forecasts.
- **Risk Auditor — independent assurance:** challenges evidence, recalculates material figures, records objections and may veto unsupported or unsafe results.
- **UX Intelligence — product experience:** evaluates first-party UX evidence, accessibility, task clarity, error recovery and financial-news communication quality.
- **Evolution Agent — organizational learning:** reviews completed and failed mission evidence, identifies repeated failure patterns, proposes bounded operational improvements and preserves private learning notes. It cannot execute ordinary tasks, acquire tools, change permissions, edit code, deploy, access credentials or trade.

## Shared Core architecture

1. **Entity Core:** one chat-first user interface for requests, files, research, coding, tasks, approvals, status and final results.
2. **DarkFinMo Core:** account identity, permissions, canonical task ownership, scheduler, event bus, evidence, audit trail, evaluation and bounded evolution.
3. **Universal Agent Runtime:** a separate execution loop for each operational employee, with a fixed identity, task input, selected skills, tool permission checks, bounded steps, checkpointing and verified completion.
4. **Model Centre:** provider-neutral model registry and gateway. Every invocation records provider, model, purpose, assignment, input/output hashes, status, latency and budget metadata. No silent hosted fallback or paid dependency.
5. **Tool/Skill Registry:** versioned definitions with schemas, owning agents, permissions, executor availability, data boundaries, rate/cost controls and tests. Registration never grants permission by itself.
6. **Coordination bus:** typed requests, evidence handoffs, objections, status and results. Private memory stays private unless an explicit bounded handoff is created.
7. **Persistent records:** canonical account-owned tasks, events, evidence, checkpoints, memory and workspaces. Browser storage is a cache/offline workspace, not a competing cross-device source of truth.
8. **Android companion:** uses the same task identity and authorization contract after physical pairing, interruption, recovery and revocation tests pass.

## Implementation phases and gates

### Phase 1 — Six employee identities and role separation [MERGED]
- Ensure Entity Core and the persistent Agent OS use the same six canonical role IDs.
- Seed Evolution Agent as a first-class persistent identity without changing the legacy `ux-intelligence` primary key or linked tasks/memory/messages.
- Give Evolution only its review and private-memory permissions; no task execution, tool bindings, approval privileges or permission-management rights.
- Make Evolution own post-mortem analysis; Risk Auditor independently reviews each proposal; Commander alone approves/rejects doctrine.
- Persist Evolution's bounded post-mortem result in its own private memory.
- Acceptance: six identities survive a database restart; legacy identity and records are preserved; separation-of-duties and least-privilege tests pass.

### Phase 2 — Universal Tool and Skill Registry
- Unify Entity Core capability executors and Agent OS tool adapters behind one typed registry contract.
- Require schema validation, ownership, input size bounds, permissions, executor health, evidence requirements and explicit execution location.
- Separate descriptive skills from executable skills; only tested, approved skills can be activated.
- Acceptance: each invocation proves the bound agent, tool, permission and validated result; disabled or unregistered tools fail closed.

### Phase 3 — Independent employee runtimes
- Give each employee a distinct task loop, model assignment, private memory namespace, skill list, workspace, checkpoint and run history.
- Keep Evolution on its dedicated review loop rather than giving it ordinary operational tool access.
- Add per-step progress, cancellation, lease renewal, recovery and bounded retry semantics.
- Acceptance: interrupt a real task after a checkpoint, restart the runtime, resume from the exact verified step and reject stale owners.

### Phase 4 — Organizational coordination
- Formalize task requests, dependencies, handoffs, objections and acceptance contracts.
- Commander coordinates; specialists own their outputs; Risk Auditor retains independent review.
- Publish only explicit evidence/results across private workspaces.
- Acceptance: multi-agent mission completes with traceable dependency graph, evidence lineage and no private-memory leakage.

### Phase 5 — Runnable Model Centre
- Complete model inventory, capability declarations, per-agent assignments, health checks, commissioning and invocation history.
- Support browser-local and approved local providers first; retain deterministic fallback for operations that do not require inference.
- Prevent silent provider changes and clearly report missing models.
- Acceptance: model used for every agent step is auditable and a missing model produces a visible blocked state, not fabricated output.

### Phase 6 — Business workflow departments
- Deliver end-to-end finance research, market-data analysis, company/issuer research, quantitative scenario analysis, risk/compliance review and first-party product-quality workflows.
- Add software-engineering and business-operations tools only with repository/service scope, branch isolation, tests and approval gates.
- Acceptance: each workflow produces a user-visible deliverable, source evidence, verification result and recorded execution history.

### Phase 7 — Persistent operations
- Add durable recurring schedules, account quotas, job fairness, monitoring, lease recovery and operational dashboards.
- Keep scheduling opt-in and compatible with free-tier hosting; do not assume an always-on free worker.
- Acceptance: duplicate delivery is idempotent, failed jobs recover safely, account isolation holds and disabled schedules do not execute.

### Phase 8 — Bounded evolution
- Evaluate repeated operational failures from recorded mission evidence.
- Evolution may propose at most three source-linked process/skill improvements per review window.
- Risk Auditor independently challenges proposals. Commander explicitly approves, rejects or holds them.
- No self-modifying code, model weights, permission escalation, secrets, deployment or trading.
- Acceptance: every active improvement has evidence references, reviewer, approver, version and measurable before/after evaluation.

### Phase 9 — Governed organizational autonomy
- L1 Assisted: user-triggered preparation and execution.
- L2 Operational: explicitly authorized jobs execute with evidence and review.
- L3 Department autonomy: recurring bounded jobs and multi-agent delegation after monitoring/recovery gates.
- L4 Governed organization: cross-department objectives and continuous evaluation while humans retain authority over high-impact actions.
- Acceptance: each level has a separate release checklist, measurable reliability criteria, kill switch and rollback plan.

## Non-negotiable boundaries

- No autonomous real-money trading; do not reintroduce paper trading.
- No arbitrary shell, unrestricted device access or credential exposure.
- No permission expansion by a model or agent.
- No production database changes, provider spend, repository writes, merges, deployments, external communication or high-impact action without the required explicit approval.
- Data Scout records facts separately from interpretation; source publication date, event date and retrieval timestamp remain distinct.
- No unsupported claim of execution, verification, scheduling or deployment.

## Completed foundation and current implementation slice

**Phase 1 — six employee identities [MERGED]:** PR #190 was merged on 6 December 2026 as `41c1d310a6ea58b225470d7610c0dd3df8628cb5`. The persistent Agent OS registers all six canonical employee roles. Evolution has a distinct advisory-learning role and private memory with no ordinary task execution, tool management or skill-approval permission. Risk Auditor remains independent reviewer; Commander remains the doctrine approver. The migration preserves the legacy `ux-intelligence` identity and linked records.

**Phase 2A — Node Agent OS registry hardening [MERGED]:** PR #200 was merged as `bc974457989d073081bf8b22787f2e62896c7230`. SQLite schema v2 stores skill-test attestations bound to the skill definition, agent permission set and tool schema/version/enabled/binding manifest. A caller cannot submit `testStatus: passed`; Commander approval requires a current passed server-generated preflight. Node runtime tool/skill availability is filtered by trusted local executor presence. Authenticated `GET /tool-contracts` now exposes the Node runtime's shared contract envelope. The preflight validates schema, live authorization and adapter presence but does not invoke tools or make network calls.

**Phase 2B — Browser Agent OS registry alignment [MERGED]:** PR #201 was merged as `c9eef7bca3e7d302a87282d2c5d0aeca89abfcae`. Browser Agent OS uses one versioned tool manifest for task routing, tool ownership, permissions, input-contract references and adapter IDs. The browser runtime contract and legacy adapter resolve through that manifest. Startup validation prevents a skill from claiming another employee's tool; Data Scout's provenance skill no longer references Risk Auditor's verifier. Routes cover Data Scout, Quant Strategist, Risk Auditor and both UX Intelligence task paths.

**Phase 2C — Shared cross-runtime tool contract envelope [ACTIVE]:** branch `feat/shared-agent-tool-contract-envelope`.

A metadata-only shared schema now defines a consistent envelope for runtime, tool ID/version, owning agents, currently executable owner IDs, runtime-specific permission-key sets, input/output contract references, executor identity, execution mode, data boundary, approval gate, evidence policy and availability state. The shared library validates and freezes envelopes; it does not own runtime JSON Schemas, invoke adapters, authorize work or store private memory.

- **Node Agent OS:** generates envelopes from persistent tool definitions, actual owner bindings, permission checks and the trusted executor map. It passes only the current specialist's executable contracts to that specialist's planning context; the authenticated local API exposes the full runtime catalogue.
- **Browser Agent OS:** exports shared envelopes from its canonical versioned tool manifest and exposes owner-scoped contract lists while retaining browser-specific schemas, routing and adapter logic.
- **Entity Core:** derives envelopes from the live capability descriptors and actual registered handler map. It attaches only owner-matched required contracts to the skill loaded for each agent. Permission-key sets come from Entity Core's own `ENTITY_CORE_AGENT_PROFILES`, not Node Agent OS permission names; Quant, Risk Auditor and Commander auxiliary executors also declare their execution modes explicitly.
- **Availability semantics:** disabled, unregistered/unbound, missing-adapter, user-opt-in, handoff-only and session-only states remain distinguishable. Session-only tools may execute only within the current owner session and are not described as cross-device persistent. An envelope never grants permission or overrides the runtime's final authorization check.

This milestone aligns metadata and skill-to-tool references without merging the three runtimes, tool adapters, identities or private memory namespaces. It is not yet a claim of unified task persistence, event-bus semantics or universal execution.

**Phase 2 acceptance still outstanding:** exact-head shared-envelope tests, full typecheck/test/build/built-server/browser regression and CircleCI must pass; then the PR can be reviewed and merged. After this, continue with contract conformance for task/evidence handoffs and model invocation metadata. No candidate or production release is implied.

No worker is activated. No production or candidate database, Render service, credentials, permission grant, Android release, paid provider or trading capability is changed by this slice.

## Resume and release protocol

1. Read this plan and `docs/UNIVERSAL_ENTITY_CORE_BUILD_CHECKPOINT.md`.
2. Re-check the exact branch head, open PRs and required CI before every continuation.
3. Inspect source and tests before changing a module.
4. Complete one phase gate at a time; do not use a successful unit test as proof of deployment or device acceptance.
5. Update the checkpoint with exact commit SHA, files, workflow results, unresolved risks and the next task.
6. Keep candidate/production database, Render, Android physical acceptance and worker activation as separate explicit release gates.
