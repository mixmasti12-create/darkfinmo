# DarkFinMo Digital Workforce — Execution Plan
Date: 6 December 2026
Status: active implementation plan

## Product objective

Evolve DarkFinMo into a governed AI-operated digital organization. The six specialist agents are operational employees, not chat personas. Each has a stable identity, objective, private memory, workspace, skills, tools, permission boundaries, execution records and recovery state. Shared organizational infrastructure coordinates work without collapsing the agents into one identity.

The initial organization remains finance-focused: financial research, quantitative analysis, risk review, financial-news intelligence, product experience quality and organizational learning. Broader business workflows are added only when their data and action boundaries are explicitly designed and tested.

## Central design principle: operational AI employees

DarkFinMo's agents are a **Digital Workforce**, not a collection of conversational assistants. Each employee is a bounded operational role within a governed organization. The design target is employee-level operational capability—not a claim that an AI agent has human judgment, human accountability, or unrestricted human-equivalent competence. The human owner remains the final authority.

An agent is not operational merely because it can describe a job, generate a plan or produce plausible prose. It is operational only when it can execute its assigned work through authorized capabilities, verify the outcome, preserve evidence and show what it accomplished.

### Eight fundamental employee capabilities

| Capability | Required operating behaviour |
| --- | --- |
| Intelligence | Understand objectives, research, reason over evidence and make bounded decisions within its role |
| Memory | Maintain identity, role knowledge, task history and private learning records with explicit retention and access boundaries |
| Execution | Invoke permitted tools, operate approved systems, handle errors and complete real workflow steps |
| Communication | Report progress, blockers, decisions, evidence and results to the owner and relevant colleagues |
| Ownership | Retain a named assignee for each task, track its outcome and escalate work it cannot complete safely |
| Collaboration | Request and accept delegated work through typed handoffs, with clear inputs, dependencies and acceptance criteria |
| Accountability | Preserve provenance, timestamps, tool calls, checkpoints, failures, review decisions and measurable results |
| Improvement | Learn from evaluated outcomes and propose bounded changes subject to independent review and human approval |

These capabilities are delivered through the shared Core and role-specific runtime, not simulated by personality prompts. Private memory remains private; collaboration uses explicit, bounded handoffs.

### Operational employee acceptance standard

A task counts as completed operational work only when its record demonstrates all of the following:

1. **Assignment and authority:** a canonical task, accountable employee, objective, scope, deadline and permission/approval boundary exist.
2. **Execution:** the employee used an available, authorized tool or deterministic capability; a plan or model response alone is not execution evidence.
3. **Verification:** the result passed the relevant schema, provenance, calculation, test or independent-review checks. Risk Auditor may reject or veto unsupported work.
4. **Deliverable:** a usable result is returned with its evidence, source dates, retrieval timestamps, limitations and unresolved questions.
5. **Accountability:** the task history records the executor, tool/model versions, progress, checkpoints, retries, exceptions, reviewer decision and final disposition.
6. **Outcome measurement:** the organization can measure task completion, first-pass verification, evidence completeness, tool reliability, recovery success, latency/resource use, rework and policy violations.

If a required tool, source, model, permission or approval is unavailable, the employee must report a blocked or partial outcome. It must not claim success, fabricate evidence or silently substitute a less reliable capability.

### Autonomy is earned by verified operating controls

| Level | Operating scope | Required control maturity |
| --- | --- | --- |
| L1 — Assisted employee | Understands requests, researches, prepares plans and recommends next steps | User-directed; no unapproved external side effects |
| L2 — Operational employee | Executes permitted tasks, verifies outcomes and maintains its workspace | Explicit task authorization, bounded tools, evidence, checkpoints, cancellation and audit history |
| L3 — Autonomous department | Coordinates multiple employees and handles recurring, bounded workflows and routine exceptions | Opt-in scheduling, quotas, monitoring, retry limits, escalation, independent review and a tested stop control |
| L4 — Governed organization | Coordinates departments against long-running objectives, allocates approved resources and proposes strategy/process improvements | Measured reliability, separation of duties, human approval gates, rollback, kill switch and periodic governance review |

Progression is a release decision backed by measured acceptance criteria, not an agent-selected status. High-impact decisions, financial transactions, security or permission changes, external communications and production deployments remain approval-gated. Autonomous real-money trading is prohibited.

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

**Phase 2C — Shared cross-runtime tool contract envelope [MERGED]:** PR #202 merged to `main` on 6 December 2026 as `5b25a72d23e863cea611a51f5a214bf3b88a4239` (PR head `e667137bf7b22a3c0bce5e908ed55a154e072bff`).

A metadata-only shared schema defines one versioned envelope for runtime, tool ID/version, owning agents, currently executable owner IDs, runtime-specific permission-key sets, input/output contract references, executor identity, execution mode, data boundary, approval gate, evidence policy and availability state. The shared library validates and freezes envelopes; it does not own runtime JSON Schemas, invoke adapters, authorize work or store private memory.

- **Node Agent OS:** generates envelopes from persistent tool definitions, actual owner bindings, permission grants and the trusted executor map. Only contracts executable by the current specialist are included in that specialist's planning context. Authenticated `GET /tool-contracts` exposes the runtime catalogue, optionally owner-scoped.
- **Browser Agent OS:** exports shared envelopes from its canonical versioned tool manifest and exposes owner-scoped contract lists while retaining browser-specific schemas, routing and adapters.
- **Entity Core:** derives envelopes from live capability descriptors and the actual registered handler map. It attaches only owner-matched required contracts to each loaded skill. Permission-key sets are drawn from Entity Core's own `ENTITY_CORE_AGENT_PROFILES`; Quant, Risk Auditor and Commander auxiliary executors carry their own declared execution modes.
- **Availability semantics:** disabled, unavailable/missing-adapter, user-opt-in, handoff-only and session-only states remain distinguishable. Session-only tools are explicitly local to the active owner session and are not described as cross-device persistent. Envelopes never grant permission or override each runtime's final authorization check.

This aligns tool metadata and skill-to-tool references without merging the three runtimes, tool adapters, identities, task ledgers or private memory namespaces. It is not a common executor or proof of unified task persistence/event-bus semantics.

**Pre-merge acceptance passed:** exact-head GitHub CI, duplicate push-triggered CI, full Playwright regression, extended browser acceptance, Android shell tests/debug APK and CircleCI all passed for PR #202. The PR-triggered GitHub workflow also successfully bundled and smoke-tested the isolated Agent OS Neon Function and published its package/checksum/manifest to the dedicated `automation/agent-os-worker-build` artifact branch. This did not deploy or activate a worker.

**Post-merge acceptance [PASSED]:** on merge commit `5b25a72d23e863cea611a51f5a214bf3b88a4239`, GitHub Actions full CI and isolated Agent OS Function packaging passed (run [47644285835](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47644285835)), extended browser acceptance passed (run [47644285832](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47644285832)), Android shell security/debug APK passed (run [47644285809](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47644285809)), and CircleCI `ci/circleci: verify` passed. This is code-level/build/browser acceptance; it does not prove physical Android pairing, signed-session access to the deployed Render candidate or persistent 24/7 background autonomy.

## Phase 2D — cross-runtime task, evidence and model-invocation handoffs [ACTIVE — CONTRACTS AND FIRST SOURCE PROJECTION MERGED]

**Shared metadata-only contracts [MERGED]:** PR #204 introduced `shared/agent-handoff-contract.mjs` and `.d.mts`, with `scripts/agent-handoff-contract.test.mjs` in the repository test suite. Three strict, immutable envelope types preserve runtime-local identifiers and carry references/hashes/metadata only:

- **Task handoff:** source/target runtime, local task/mission/parent/request/checkpoint/payload references, requester and assigned specialist roles, task/capability type, input-contract ID/hash, idempotency hash, status/disposition, execution policy, approval gate/state, and separate creation/update/deadline/lease/expiry timestamps. Evolution Agent remains advisory-only and cannot be assigned ordinary execution tasks.
- **Evidence handoff:** source runtime and local evidence/task/mission/artifact references, public or opaque source reference, owner/domain/publisher, distinct optional publication and event times plus required retrieval time, TTL/expiry, content hash, freshness, verification and reviewer/veto metadata. Missing source dates remain missing; no date is inferred.
- **Model invocation:** caller/provider runtimes, provider-owned invocation reference, optional task/step correlation, agent/provider/model identity and versions, execution location, prompt-template ID/hash (never prompt text), input/output contract IDs, status, output hash, bounded usage/duration, sanitized error code, safety disposition and timestamp.

The validators reject unknown fields, raw inputs, evidence claims/content, prompts, model responses, private memory, credentials and privileged-operation fields. These envelopes do not transfer payloads, permissions or runtime authority.

**First source adapter — Node Agent OS [MERGED]:** PR #209 merged on 6 December 2026 as `30824a0f83c04a846bf6b979037ad60be78ca693` (final PR head `60fec3036c5f1046f494de398b8f8909ad933d0e`). It adds `agent-os/handoff-projections.mjs`, bounded projection tests, and an authenticated loopback-only `GET /handoffs` route in `agent-os/server.mjs`. It reads through the existing Node Agent OS core methods; it does not query SQLite directly or write source records.

- **Tasks:** projects local task/mission/parent references, requester/assignee, task type/status, lease timestamp where available, and a SHA-256 hash of bounded input. Task objectives, raw inputs/outputs and private payloads are excluded. Since this source runtime does not persist an approval gate/state for these records, the envelope explicitly reports `approvalGate: not_recorded` and `approvalState: unknown`; it does not imply approval-free execution.
- **Evidence:** projects the local evidence reference, public HTTPS URL or opaque hash for a recorded read-only query, owner/domain, retrieval time, TTL/expiry, content hash and freshness. It explicitly remains `unverified`; raw claims and evidence content are excluded, and publication/event dates are not invented.
- **Model invocations:** projects local invocation reference, agent/model ID, bounded token usage/duration, status and output hash when present. It omits unrecorded task/step correlation and provider-specific metadata, and exports only a generic safe failure code rather than unstructured provider error text. Safety disposition remains `not_evaluated`.

Projection limits are bounded and the endpoint is read-only. Invalid or unsupported source rows are skipped with safe reason codes. The shared source ledgers and private workspaces remain authoritative.

**Exact PR-head validation [PASSED before merge]:** PR #209 final head `60fec3036c5f1046f494de398b8f8909ad933d0e` passed GitHub Actions full typecheck, 1,279/1,279 repository tests, production build, built-server/API smoke checks and full browser regression (run [47664332415](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47664332415)); Android shell security/debug APK (run [47664332504](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47664332504)); isolated Agent OS Function bundle/standalone-entry packaging; and CircleCI `ci/circleci: verify`. This is source/build acceptance, not a deployment or proof of a continuously running worker.

**Post-merge acceptance [PASSED]:** on main merge commit `30824a0f83c04a846bf6b979037ad60be78ca693`, GitHub Actions full CI run [47664665058](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47664665058) passed typecheck, 1,279/1,279 tests, production build, built-server/API smoke and full browser regression. The isolated Agent OS Function bundle/standalone-entry test and artifact publication also passed in the same run. Android shell/debug APK workflow [47664665099](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47664665099) passed, as did CircleCI `ci/circleci: verify`. This verifies the merged source/build pipeline; it does not establish physical Android pairing, a deployed Neon Function invocation, an active schedule or continuous background autonomy.

**Phase 2D source-projection completion [MERGED]:** the three source runtimes now have independent read-only task/evidence projections into the shared contracts. Node Agent OS landed in PR #209 (`30824a0f83c04a846bf6b979037ad60be78ca693`); Browser Agent OS landed in PR #212 (source-projection base `787fe9c392137bbf811c588fce214fe5f9458c2c`); Entity Core landed in PR #213 (`3f600d6149020e4413584dad8b87cc93d2978adb`). The adapters preserve runtime-local identifiers and authority, hash private task/evidence content, omit private agent memory/workspaces and skip unsupported or ambiguous rows with safe reason codes. Node Agent OS exports per-invocation metadata where the source ledger records it. Browser Agent OS and Entity Core currently export empty model-invocation arrays because neither has a durable per-invocation writer; aggregate model usage and tool calls are not misrepresented as invocation records. These are source projections, not a unified task ledger or a common executor.

**Next Phase 2E — durable Model Centre invocation history and handoff conformance [NEXT]:** inspect the Browser Agent OS and Entity Core Model Centre call paths and the existing Node Agent OS invocation ledger. Define the smallest source-native invocation record each runtime can actually persist (runtime-local invocation ID; agent/model/provider identity; task/step references only when explicitly available; prompt-template/input/output hashes rather than content; bounded token/duration data; status and safe failure code; recorded safety disposition). Add source-local writers and read-only projections only after call-site and privacy review. Do not infer missing correlations, copy prompts/responses, treat aggregate counters or tool invocations as model runs, or merge the three model executors. Add cross-runtime conformance tests for task/evidence/invocation references and account boundaries. Only after that review should a separate phase design a read-only organization-wide index or event delivery.

**Architecture boundary:** no shared event delivery, common task/evidence store, cross-runtime executor, scheduling or worker activation is introduced by this phase. Any later event delivery or persistence change is a distinct reviewed phase after all three read-only source projections and correlation checks are accepted.

No worker is activated. No migration or database mutation, Render candidate/production change, credential/permission change, scheduler activation, paid provider, external write, real-money trading or paper-trading feature is included.

## Resume and release protocol

1. Read this plan and `docs/UNIVERSAL_ENTITY_CORE_BUILD_CHECKPOINT.md`.
2. Re-check the exact branch head, open PRs and required CI before every continuation.
3. Inspect source and tests before changing a module.
4. Complete one phase gate at a time; do not use a successful unit test as proof of deployment or device acceptance.
5. Update the checkpoint with exact commit SHA, files, workflow results, unresolved risks and the next task.
6. Keep candidate/production database, Render, Android physical acceptance and worker activation as separate explicit release gates.
