# DarkFinMo Universal Entity Core — Temporary Build Checkpoint

> This is the canonical resume record for the approved Universal Entity Core implementation. Read it before continuing any work after an interruption. Update it after each durable implementation or verification unit. This file is temporary: delete it only when every phase is complete, the live website and APK are on the same verified release, and the final acceptance checklist passes.

## Product outcome

DarkFinMo is one universal, chat-first AI operating system. Entity Core is the single user-facing entry point. The user types a request once; Core understands it, chooses the required models, tools and agents, executes approved work, records evidence/progress, verifies the result and returns the answer in the same conversation. Users should not have to open separate search panels, manually activate skills, route ordinary requests to Commander, or manage individual agents.

The platform includes a strong Finance & News department but is not finance-only. Universal Entity Core and the specialist Agent OS are separate responsibilities connected through a shared Core, task contract and event bus.

## Non-negotiable architecture

1. **Entity Core:** one chat interface, conversation history, uploads, projects/workspaces, research, coding, tasks, activity, memory, models and connections.
2. **DarkFinMo Core:** identity/account ownership, stable task ledger, permissions, scheduler, event bus, shared evidence, checkpoints, audit trail, evaluation and bounded evolution.
3. **Universal Orchestrator:** receives every chat request; decomposes objectives; selects tools, models and agents; manages dependencies/retries/cancellation; returns a final result to the original conversation.
4. **Agent OS:** independent roles with identity, objectives, reasoning loop, private memory, skills/tools, workspace, permissions, execution history and checkpoints. Initial six roles:
   - Commander — plans, delegates, coordinates and synthesizes.
   - Data Scout — research, source discovery and evidence extraction.
   - Quant Strategist — calculations, quantitative analysis and scenario modelling.
   - Risk Auditor — challenges assumptions, checks sources and can veto unsafe/unsupported results.
   - UX Intelligence — interface, usability, accessibility and workflow quality.
   - Evolution Agent / Meta-Improver — studies failures and proposes evaluated improvements.
5. **Shared Core / Event Bus:** routes tasks and approved evidence between agents without merging their identities or private memories.
6. **Model Centre:** one provider-neutral registry and gateway for browser-local WebLLM, compatible Android-local runtimes where supported, Ollama, llama.cpp and optional compatible remote providers. Every model has capabilities, hardware requirements, cost/privacy classification, permissions, availability, assignment, usage and fallback. No frontend API-key exposure. Free-first default; no paid dependency without explicit approval.
7. **Tool and Skill Registry:** all current and future adapters registered with schema, executor, permissions, data boundary, execution location, health, rate/cost limits and evidence requirements. A capability is not marked available merely because it appears in a registry.
8. **Shared persistence:** one canonical account-owned task/evidence/event record. IndexedDB is a browser cache/offline workspace, not a competing master ledger. Neon/Postgres may be the shared persistence layer after exact candidate-branch binding and migration validation.
9. **Website + Android:** same Core APIs, task lifecycle, permissions, task IDs, event stream, evidence and conversation linkage. Android becomes an execution companion after secure pairing, session-renewal design, approved task executor and real-device testing.
10. **Safety boundary:** no autonomous real-money trading or paper trading. No arbitrary shell, unrestricted device access, credential disclosure, unapproved repository writes, merges, deployments, service changes or production database mutation. External write actions require least-privilege permissions and per-action approval. Evolution cannot change its own permissions or silently deploy changes.

## Standard task lifecycle

`message → task → plan → permission check → execution → evidence → verification → final answer`

Required durable fields: task ID, conversation ID, account/user owner, objective, plan/version, selected agents/tools/models, permission decisions, status, timestamps, checkpoints, evidence references, outputs, errors and final response reference.

Statuses: `created`, `planned`, `running`, `waiting_for_input`, `waiting_for_approval`, `blocked`, `completed`, `failed`, `cancelled`.

Support idempotency, bounded retries, leases, cancellation, pause/resume, reconnect recovery and traceable agent/tool/model events.

## Approved implementation phases

### Phase 1 — Universal Core execution contract and chat orchestration [ACTIVE]

- Define the canonical task/event/evidence contract and typed request/result schemas.
- Build one universal request orchestration entry point.
- Make every normal Entity Core chat message enter that entry point (not a separate hard-coded route tree).
- Plan task steps, inspect available capabilities, resolve dependencies and assign one or more agents/models/tools.
- Keep simple questions lightweight; complex tasks become coordinated missions.
- Route progress, checkpoints, blockers and final outputs back to the originating conversation.
- Persist and resume safely; no silent task completion.
- Add deterministic fallback and explicit unavailable/blocked states.
- Add tests for direct chat-to-orchestrator routing, task lifecycle, permissions, duplicate messages, errors and resume.

**Phase 1 acceptance:** A message submitted in the main chat creates one canonical task, the orchestrator plans it, dispatches available work through real registered executors, streams progress to that conversation and returns a truthful final result. No manually opened tools panel or separate Commander handoff is needed for ordinary tasks.

### Phase 2 — Universal Tool and Skill Registry

- Inventory existing adapters and distinguish implemented, connected, permissioned, tested and live.
- Register public research, page retrieval, scholarly data, finance/instrument/filing/market adapters, local analysis, documents, coding/static review, data science, GitHub, Render, memory, storage and Android capabilities.
- Normalize input/output schemas and evidence/provenance.
- Health-check each executor and report precise capability state.
- Add safe tool selection, policy checks, timeout/rate limits, retries and audit events.

### Phase 3 — Unified six-agent runtime

- Connect Commander, Data Scout, Quant Strategist, Risk Auditor, UX Intelligence and Evolution Agent to the same mission/task contract.
- Preserve independent agent identity, objective, reasoning loop, private memory, skills/tools, workspace, permissions and checkpoints.
- Add delegation, dependency graph, parallel execution where safe, agent-to-agent messages and Commander synthesis.
- Add Risk Auditor review/veto and evidence-linked output validation.
- No department should exist only as a UI demo, static status card or inbox message.

### Phase 4 — Unified Model Centre

- Replace fragmented model selection paths with one registry/gateway.
- Integrate WebLLM; compatible Android local inference; Ollama; llama.cpp; and optional OpenAI-compatible/other providers when configured.
- Discover model capabilities and actual availability; benchmark latency/quality/resource use where possible.
- Support per-agent primary/fallback assignments, structured outputs, tool calling, routing policy and usage traces.
- Keep credentials server-side and remote provider costs disabled by default.
- If no generative model is available, continue safe deterministic tasks and say which steps require a model.

### Phase 5 — Shared memory, persistence, event bus and autonomy

- Unify Entity Core task history, browser Agent OS and persistent Agent OS around one canonical account-owned ledger.
- Keep local browser storage as cache/offline only with explicit sync and conflict handling.
- Validate the exact isolated Neon branch bound to the candidate before any migration or pairing E2E.
- Build durable event stream, scheduler, leases, worker health, restart recovery and idempotent task execution.
- Add opt-in, visible autonomy while the website is open; persistent background work is separately permissioned and observable.
- Maintain evidence provenance, private agent memories and account isolation.

### Phase 6 — Android execution companion

- Reuse the same Core APIs and task/event/evidence contracts as the website.
- Finish secure pairing/revocation E2E against the verified isolated database.
- Add device capability detection, secure session renewal/rotation and account-bound task authorisation.
- Implement allowlisted task executors, checkpoints, pause/resume/cancel and result return.
- Add WorkManager for deferrable tasks and user-started foreground execution with persistent notification and stop control.
- Verify APK install, sign-in, pairing, task execution, interruption/recovery and revocation on a physical Android device.
- Do not enable unrestricted shell/device/file access.

### Phase 7 — Evolution Agent and continuous evaluation

- Collect task outcomes, tool/model failures, agent disagreements, verification errors and user feedback.
- Perform targeted re-research on failures and create evidence-backed learning records.
- Propose versioned prompt/skill/model/routing changes.
- Evaluate changes in isolated tests/benchmarks and require review for permission or release changes.
- Never silently self-modify production code, permissions, secrets or deployment settings.

### Phase 8 — End-to-end acceptance and release

Required scenarios: general question; current research; multi-agent investigation; document intake; coding/static review; data analysis; selected GitHub/Render diagnosis; finance/news with clear provider/licence limits; model unavailable fallback; offline/reconnect; duplicate submission; cancellation/resume; account isolation; permission denial; Android pairing and physical task execution.

- Run typecheck, complete unit/integration tests, built-server smoke, browser regression, API/worker tests and security tests.
- Test the candidate website and APK against the same backend release and task IDs.
- Verify health, database branch binding, worker status, model/tool availability and release provenance.
- Only after all acceptance checks pass, prepare one matching website/APK release. Production deployment and any database migration remain separate, explicitly reviewed release actions.

## Current inspection baseline (2026-12-05)

- GitHub repository: `mixmasti12-create/darkfinmo`; default branch `main`; starting main SHA `24fdaddbf18485a48565c25401e533a16b75c63b`.
- Candidate Render website: `https://darkfinmo-entity-core-release-candidate.onrender.com`; current deploy `dep-dc9pe8nlk1mc7382h9jg` is live on GitLab candidate commit `8c0a682e56a8c4fc894a8425f0f142c9b7c68d7c`. Its five application/test file blobs match the all-provider-verified GitHub code head `3e89f304d143c4f9ea903474ddbe8823da157a1b`; the only difference in the release commit is the checkpoint/documentation sync. Render's configured typecheck → test → build → built-server command completed successfully. External HTTP/UI retrieval remains unavailable from this session, so live browser inspection is still outstanding.
- Production Render website: `https://darkfinmo-production.onrender.com`; still on older commit `5fd6d5dc66d85cb2ce3cc2384b34607e96bfeb23`; auto deploy is off. Do not change in Phase 1.
- Android APK: debug artifact exists and is candidate-domain bound. Current source has Keystore-backed explicit pairing UI but no executor or background worker. Exact candidate Neon branch binding and physical Android acceptance are unverified.
- Browser Agent OS: IndexedDB-backed worker; runtime reports manual user-triggered execution, automatic execution false, one task per click and bounded tool steps.
- Main chat baseline: `src/entity-core-chat.tsx` still contains legacy route-specific executors for finance research, selected read-only GitHub/Render calls, local documents and local-model chat. The working branch now creates a provider-neutral universal task envelope for each new message, persists the same task/trace IDs into the Entity Core ledger, records selected agent roles and ordered step dependencies, and displays the planned roles in chat. This is planning/ledger integration only; the specialist executors are not yet dispatched by the new orchestrator.
- Browser-local model: WebLLM shared kernel, separately loaded and used by chat; no unified Model Centre route.
- Node Agent OS: `agent-os/core.mjs`, `runtime.mjs`, `model-centre.mjs`, `tool-adapters.mjs`, `round-table.mjs`, `learning-engine.mjs`, `server.mjs`; Model Centre currently supports Ollama and llama.cpp via loopback. It is not the candidate website's universal chat backend.
- Neon persistent worker source exists at `functions/agent-os-worker/index.mjs`, but worker activation, schedule and exact live DB binding are not verified. Existing finance worker safety restrictions remain.
- Capability registry currently marks external actions as not enabled, Finance & News Commander as handoff-only, and GitHub/Render as selected-resource read-only.
- Open existing PRs at baseline: #154 (Android candidate docs correction; separate) and #150/#146 (older work; review individually, do not merge blindly).
- No current physical Android session, live user task trace or successful candidate chat E2E evidence has been collected in this inspection.

## Resume protocol

1. Read this file before doing any new work.
2. Check the current branch/PR and its latest commit; do not assume a previous tool call or partially completed action succeeded.
3. Inspect the relevant source and tests on the current branch.
4. Continue only the active phase and its acceptance criteria; do not skip ahead or add unrelated features.
5. Update this file after each durable code/test milestone: commit SHA, changed files, test commands/results, known blockers and the next exact task.
6. If work is interrupted, leave the active phase, current task and resume instructions accurate.
7. Do not touch production, databases, secrets, permissions, paid providers or background activation without explicit phase-specific review and authorization.
8. Delete this checkpoint only after Phase 8 is accepted and a final release record captures the completed implementation and verification results. Do not delete it merely because an individual phase or PR is complete.

## Current work pointer

- **Active phase:** Phase 1 — Universal Core execution contract and chat orchestration.
- **Active task:** Finish the Phase 1 close-out review on the already deployed candidate. Verify the remaining task-failure and concurrent-session behaviors, confirm the final response/event/checkpoint ordering across the acceptance scenarios, and retain explicit blockers where a physical device, user-loaded model or independent public UI inspection is required. Run one clean all-provider acceptance pass after any further code changes. Do not call Phase 1 accepted until every required scenario is evidenced.
- **Current branch:** `main`.
- **Latest all-provider-verified code commit:** `3e89f304d143c4f9ea903474ddbe8823da157a1b` (2026-12-05; synchronous duplicate-submit suppression, try/finally protection for initial chat persistence, and authenticated all-route task/trace/conversation identity assertions. GitHub CI, browser workflows and CircleCI all pass).
- **Prior all-provider-verified code commit:** `983416f8650cc9e54eb54a089d293a30903b1eeb` (2026-12-05; Finance & News specialist DAG).
- **Previous checkpoint documentation commit:** `9e26fef21ea394d1b9179bdde089509db1bb1b85`.
- **Prior verified code commit:** `f26876f5f9ddd0d3aac2eff83b6cced81954e25a` (2026-12-05; public-research multi-agent DAG and durable audit checkpoint implementation). PR history #159–#165 remains the earlier handler-extraction baseline; both multi-agent flows were committed directly to `main`.
- **Latest public-research integration commits:** `e9ba28c` (DAG plan), `22d02e0` (chat step handlers), `eb2dbf8`/`fb0a9b1`/`412fa05` (dispatcher/chat/browser coverage), `60c96d2`/`f26876f` (bounded durable audit metadata and tests).
- **Merged PR #165:** [refactor(core): extract coding assistance handler](https://github.com/mixmasti12-create/darkfinmo/pull/165), squash-merged 2026-12-05 as `1410247eea2e0546381da677730fa88e1036fa1c`.
- **Merged PR #164:** [refactor(core): extract general conversation assistance handler](https://github.com/mixmasti12-create/darkfinmo/pull/164), squash-merged 2026-12-05 as `6cf1e5f0cdcc529bf4ee9919ea25d36ae6fba4d3`.
- **Merged PR #163:** [refactor(core): extract Finance and News direct research handler](https://github.com/mixmasti12-create/darkfinmo/pull/163), squash-merged 2026-12-05 as `babca2ab22adda054605ea62ed687b6ca7480db1`.
- **Merged PR #162:** [refactor(core): extract GitHub and Render read-only Data Scout handlers](https://github.com/mixmasti12-create/darkfinmo/pull/162), squash-merged 2026-12-05 as `a9f5989714070682af947c4cb045d9667eb2453b`.
- **Merged PR #161:** [test(connectors): verify chat-level GitHub and Render read-only boundaries](https://github.com/mixmasti12-create/darkfinmo/pull/161), squash-merged 2026-12-05 as `e06b56bd3ee0ad51f3bcc8129a98cfb58f1535dc`.
- **Merged PR #160:** [refactor(core): extract local-document capability handler](https://github.com/mixmasti12-create/darkfinmo/pull/160), squash-merged 2026-12-05 as `aa7cb648a03f3a3b131ae1c8cacff693b856af5c`.
- **Merged PR #159:** [fix(core): preserve Data Scout checkpoints through completion](https://github.com/mixmasti12-create/darkfinmo/pull/159), squash-merged 2026-12-05 as `0ff2d7e8c0c7325d25a51c7484adb006ec52c968`.
- **Earlier merged PR #157:** [refactor(core): extract Data Scout public research handler](https://github.com/mixmasti12-create/darkfinmo/pull/157), squash-merged 2026-12-05 as `13db6c9002e3f6b55fca68e8ac29143879d42f64`.

### Dedicated capability handlers now present

Nine capability areas have distinct behavioral implementations registered with the shared dispatcher. Each remains an internal executor behind the same user-facing chat:

1. **General conversation assistance — `entity-core-general-assistance` / Commander.** Uses bounded recent conversation and relevant local memories with the explicitly user-loaded browser-local model. No public research, connector reads, coding or file intake. When the model is unavailable, the task waits and states that no answer was invented.
2. **Coding assistance — `entity-core-coding-assistance` / Commander.** Handles code generation and debugging proposals. Plain coding prompts stay local; public Data Scout research is used only when current documentation/references are explicitly requested. No code execution, shell, subprocess, repository writes or local file changes. The model-unavailable response is a persisted wait state. The wait-stage trace is committed before the assistant response is surfaced, avoiding a trace-read race.
3. **Finance & News — Data Scout → optional Quant Strategist → Risk Auditor → Commander.** The shared dispatcher creates a dependency-linked graph for Finance & News. Data Scout retrieves public finance/news leads and relevant World Bank macro series, retaining `public-search` and `macro-data` checkpoints. Quant Strategist is added only for instrument-specific requests and reuses the existing issuer/instrument research adapter, retaining `instrument-research`; broad macro/news prompts do not create a synthetic Quant step. Risk Auditor validates HTTPS URLs, retrieval timestamps and duplicate records, then writes only accepted source leads to the originating task's evidence ledger. Its checkpoint explicitly sets `sourceClaimsIndependentlyVerified: false`: metadata checks do not prove publisher claims or market-data accuracy. Commander synthesizes the reviewed report into the same conversation. Ordinary deterministic reports do not require a local model. The separate Agent OS Commander handoff is created only when explicitly requested and remains waiting for human acceptance; it does not auto-dispatch a mission.
4. **Public web research — Data Scout → Risk Auditor → Commander.** The shared capability plan now creates three separate dependency-controlled executor steps: `entity-core-public-research` collects public source leads; `entity-core-public-research-risk-audit` checks HTTPS URLs, retrieval timestamps and duplicates before the evidence ledger is written; `entity-core-public-research-synthesis` lets Commander synthesize only after the audit step. Each step has its own agent/executor identity and persisted trace. Audit checks validate source metadata only; they do not claim publisher assertions are independently true. Evidence checkpoints preserve bounded audit counts, evidence-memory references and the explicit `sourceClaimsIndependentlyVerified: false` flag. Without a local model, Commander leaves the task waiting for input while retaining the completed collection/audit checkpoints.
5. **Local documents and source review — Data Scout → Commander.** The shared capability plan now creates two dependency-controlled executor steps: `entity-core-local-documents` validates and extracts bounded text from supported browser-local attachments; `entity-core-local-documents-synthesis` allows Commander to synthesize only after Data Scout's completed intake checkpoint. Each step has a separate executor/agent identity and trace. File contents remain in the browser and are never stored in durable checkpoints; metadata only is retained, and files must be reattached after reload. Source/config text remains untrusted review-only data and is never executed, imported, compiled or transmitted. If the local model is not loaded, the Commander step leaves the task waiting for input without losing Data Scout's intake checkpoint.
6. **GitHub read-only — `entity-core-github-readonly` / Data Scout.** Requires explicit repository selection and authorization; performs bounded GET-only reads, protects secrets and preserves source URLs/retrieval timestamps. Missing, unselected or absent resources wait rather than substituting another resource.
7. **Render read-only — `entity-core-render-readonly` / Data Scout.** Requires explicit service selection and authorization; performs bounded GET-only reads of permitted service/deploy/log evidence. No deploy, restart, rollback, configuration or secret access.
8. **UX review — `entity-core-ux-review` / UX Intelligence.** Uses supplied first-party observations only and discloses the boundary; it does not claim to inspect an unprovided live site or telemetry.
9. **Local task history — `entity-core-task-history` / Commander.** Reads the bounded local task ledger and trace history, disclosing that hosted/other-device activity is excluded.

- **Checkpoint repair in PR #159:** Prevented the shared completion pipeline from rehydrating a stale task snapshot and downgrading completed Data Scout checkpoints.
- **Connector guardrails in PR #161/#162:** Added chat-level acceptance and provider-specific executors. Explicit resource identity is preserved; a different selected resource is never silently substituted. Resume re-authorizes and refetches rather than replaying possibly stale connector data.
- **Finance checkpoint semantics in PR #163:** Kept instrument and macro stages distinct; persisted source evidence into the originating task and kept Commander handoff separate from direct reports.
- **General/coding wait-state ordering in PR #164/#165:** Model-unavailable dispositions are recorded before the assistant wait response is made visible, so the persisted task trace cannot lag behind the displayed response.
- **Public research multi-agent DAG (2026-12-05):** Replaced the one-step public-research dispatcher with Data Scout collection, dependent Risk Auditor provenance review/evidence-ledger write, and dependent Commander synthesis. Capability executors read their own step outcome and Core authorizes each planned executor/agent pair. The checkpoint sanitizer retains only bounded audit counts, evidence references and the literal false claim-verification flag.
- **Local-document multi-agent DAG (2026-12-05):** Split the former Data Scout handler at its synthesis boundary. Data Scout now validates/extracts files and checkpoints safe metadata, then the dependent Commander executor performs model-backed analysis. The no-model path remains a persisted wait state. Browser acceptance verifies both `step_started` identities, Data Scout checkpoint ownership, local-file privacy boundaries and reattachment recovery.
- **Finance & News specialist DAG (2026-12-05):** Replaced the monolithic Finance & News handler with separate Data Scout, optional instrument-only Quant Strategist, Risk Auditor and Commander executors. The dispatcher links each stage by dependency, so broad macro/news work skips Quant Strategist while stock/instrument research includes it. Risk Auditor filters unsafe, missing-timestamp and duplicate source records before evidence is saved, and records that publisher claims have not been independently verified. Commander report output remains attached to the originating task/conversation, and explicitly requested Agent OS handoffs remain human-approval gated. Unit, chat-orchestration and browser tests cover the graph, stage ownership, report checkpoint identity and handoff boundary. These three workflows are concrete multi-agent collaboration, not yet six fully autonomous agent runtimes.

### Verification

- **PR #165 head `31652fad0d5dd4eb83aa9e446a224f8abfc07ed4`:**
  - GitHub CI [47468245665](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47468245665): success, including TypeScript, full automated tests, production build, built-server/API smoke, full browser regression, isolated Agent OS Function bundle/import and publication.
  - Workspace/browser [47468245578](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47468245578): success, including responsive/mobile/accessibility, Forecast Intelligence, Stock Intelligence, Mission Control/Entity Core, ordinary chat/coding no-model states, plain coding without web search, explicit current-documentation research with task-linked timestamps, and account isolation.
  - Required CircleCI status `ci/circleci: verify`: success on the code-bearing head.
- **Render candidate deployment (2026-12-05):**
  - GitLab main sync commit: `6346891be2bf8429a703eaf60f8b7279b0366f2a` (before the final release-record-only checkpoint update).
  - Candidate branch commit: `57c817ad8cad834044e236fee5ac5767e4213ca3`.
  - Render service `darkfinmo-entity-core-release-candidate`, deploy [`dep-dc9oshh7lnhs739aeisg`](https://dashboard.render.com/web/srv-dc9c3grm8hqs738uid6g), terminal status `live`; exact deployed source commit `57c817ad8cad834044e236fee5ac5767e4213ca3`.
  - Render build passed TypeScript, **1,099 tests (0 failed)**, production build and built-server smoke. Runtime logs confirm the new Node instance started; the deploy-ended event reported success; no post-cutover runtime error logs were returned.
  - Candidate URL: https://darkfinmo-entity-core-release-candidate.onrender.com
  - External browser checks could not retrieve the public candidate hostname in this session. Render's deploy state and runtime log confirm the service is live, but independent public HTTP/UI inspection remains outstanding.
  - GitLab candidate pipeline `3156564060` is marked failed with zero jobs; it provides no job/test result and remains an unresolved GitLab CI configuration/runner issue, not a failure of the successful Render build checks.
  - Production service `darkfinmo-production` was not modified or deployed.
- **Post-merge main commit `1410247eea2e0546381da677730fa88e1036fa1c`:**
  - GitHub CI [47468554190](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47468554190): success, including full tests, typecheck, build, built-server, full browser regression and isolated Agent OS Function bundle/import/publication.
  - Workspace/browser [47468554176](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47468554176): success, including authenticated account flows and account isolation.
  - GitHub workflow [47476081376](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47476081376) on the following documentation-only main commit `a528114dbe72d5293d7aed8a8703eda68755aa89`: success, including the full browser regression.
  - CircleCI reported failure for that documentation-only commit (job URL: https://app.circleci.com/workflow/6d2d821c-5837-4a81-8dea-d41312e27675/job/6b9d8e68-ec60-497f-931a-edd0101bdcc9); the connected environment does not expose CircleCI job logs, so the failure cause remains unverified. The same CircleCI check passed on the code-bearing commit `f26876f`.
- PR #165's account-browser failure during an intermediate revision was fixed by persisting the model-synthesis wait event before the chat message. A static ordering test was added; the final PR-head and post-merge workflows passed.
- **Verified main head `f26876f5f9ddd0d3aac2eff83b6cced81954e25a` (2026-12-05):**
  - GitHub CI [47475550963](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47475550963): success; typecheck, full tests, production build, built-server/API checks, full browser regression and isolated Agent OS Function packaging/publication all passed.
  - Workspace/browser [47475540270](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47475540270): success; mobile/accessibility, Forecast Intelligence, Stock Intelligence, Mission Control/Entity Core, public-research three-step chat flow, no-model wait/recovery and disposable mock-auth account isolation passed.
  - Required CircleCI status `ci/circleci: verify`: success.
- **Verified main head `05b84cce857c3877adac71f9b7ad6791935bb6cd` (2026-12-05):**
  - GitHub CI [47476731136](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47476731136): success; TypeScript, full tests/smoke, production build, built-server/API checks and complete browser regression all passed.
  - Workspace/browser [47476731175](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47476731175): success; responsive/mobile/accessibility, Forecast Intelligence, Stock Intelligence, both Entity Core multi-agent chat flows and disposable mock-auth account isolation passed.
  - Required CircleCI status `ci/circleci: verify`: success.

- **Verified code head `983416f8650cc9e54eb54a089d293a30903b1eeb` (2026-12-05):**
  - GitHub CI [47478611800](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47478611800): success; TypeScript, **1,100 tests (0 failed)**, production build, built-server/API smoke, full browser regression and isolated Agent OS Function bundle/test/publication all passed.
  - Workspace/browser [47478611833](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47478611833): success; mobile/accessibility, Forecast Intelligence, Stock Intelligence, Mission Control/Entity Core Finance & News acceptance, and disposable mock-auth sign-up/sign-in/persistence/sign-out/account-isolation tests passed.
  - Required CircleCI status `ci/circleci: verify`: success.
  - Finance & News is a dependency-linked Data Scout → optional Quant Strategist → Risk Auditor → Commander graph. This commit is deployed on the separate candidate service at `c6e56d04f3e86cfc97439b998a462fe00079d174`; production remains untouched.

- **All-provider-verified code head `3e89f304d143c4f9ea903474ddbe8823da157a1b` (2026-12-05):**
  - GitHub CI [47480073837](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47480073837): success; TypeScript, **1,101 tests (0 failed)**, production build, built-server/API smoke, full browser regression and Agent OS Function bundle/test/publication all passed.
  - Workspace/browser [47480073860](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47480073860): success; local analysis, mobile navigation/accessibility, Forecast Intelligence, Stock Intelligence, Mission Control/Entity Core acceptance, canonical task/trace/conversation identity checks on the chat routes, and disposable mock-auth sign-up/sign-in/persistence/sign-out/account-isolation tests passed.
  - Required CircleCI status `ci/circleci: verify`: success.
  - Added a synchronous `submitInFlightRef` guard so two same-turn form submissions cannot both pass the busy-state gate. Initial user-message persistence is inside the submission try/finally, so a failed initial save releases the lock and busy state. The browser race test issues two synchronous `requestSubmit()` calls and verifies exactly one user message and one canonical waiting task.
  - Extended authenticated route assertions: each tested handler now must retain a non-empty task ID, trace ID and originating conversation ID, with exactly one matching task in that conversation. Resume separately retains the original IDs and checkpoint/evidence references.
  - Candidate Render deploy `dep-dc9pe8nlk1mc7382h9jg` is live on GitLab branch commit `8c0a682e56a8c4fc894a8425f0f142c9b7c68d7c`. The GitLab branch's blob IDs exactly match GitHub code head `3e89f304d143c4f9ea903474ddbe8823da157a1b` for `src/entity-core-chat.tsx`, `src/entity-core-capability-dispatch.mjs`, `scripts/entity-core-capability-dispatch.test.mjs`, `scripts/entity-core-chat-orchestration.test.mjs` and `.qa/entity-core-chat-browser.mjs`.
  - Render build `bld-dc9pe8nlk1mc7382h9kg` checked out that exact candidate commit and ran the configured `npm ci`, `npm run typecheck`, `npm test`, `npm run build` and `npm run test:built` command chain; the build-ended event reported success and the deployment ended live. Runtime logs confirm `npm start`, `node server.mjs`, and the research web/API listener started. Render returned no application error logs after the cutover window.
  - GitLab main is synced through `a2dcdac41d07f6cfc5098e8dedd9727b012af30b`; the candidate branch is synced through `8c0a682e56a8c4fc894a8425f0f142c9b7c68d7c`. The candidate pipeline `3156633884` remains `failed` with zero jobs; it supplies no CI test result and is treated as a GitLab pipeline configuration/runner issue, not as a failed application test.
  - Independent HTTP checks of `/` and `/api/health` returned Internal Error in this session. The Render dashboard confirms the service is live, but independent public HTTP/UI inspection remains outstanding.

### Phase 1 acceptance matrix — active

- [x] All nine authenticated main-chat handler scenarios assert a non-empty task ID, trace ID and originating conversation ID, and exactly one matching canonical task in that conversation; recovery also preserves the same identifiers.
- [x] The universal orchestrator plans the request and dispatches it through the registered behavioral executor; authenticated browser acceptance exercises the main-chat routes without requiring a separate tools-panel or Commander handoff for ordinary requests.
- [x] General public research executes independent Data Scout collection → Risk Auditor provenance review/evidence ledger → Commander synthesis steps with dependency barriers and persisted per-step traces.
- [x] Local-document intake executes independent Data Scout validation/extraction → Commander synthesis steps; files remain browser-local and the no-model path waits with the intake checkpoint preserved.
- [x] Finance & News executes Data Scout collection → optional instrument-specific Quant Strategist → Risk Auditor provenance/evidence review → Commander synthesis, with broad macro/news requests correctly skipping Quant and ordinary reports returning to the original chat.
- [x] All nine handler routes above are exercised end-to-end through the authenticated main chat suite, including no-model wait states, research completion, read-only connector success/denial/unselected/missing-resource behavior, UX review, and task history.
- [x] Progress events and capability checkpoints are persisted before dependent chat output; browser trace checks and the orchestration ordering test cover event flushing, while source publication dates and retrieval timestamps remain separate fields.
- [x] Successful and failed responses are saved to the originating conversation; explicit no-model states and connector boundaries avoid claims of searches, code execution or external actions that were not performed.
- [ ] User-loaded local-model behavior is verified; unavailable-model requests wait without inventing factual, coding or financial output.
- [x] Local files remain bounded, browser-local and untrusted; tests verify that document contents are not stored in durable checkpoints and require reattachment after reload. Credentials/secrets and repository/service writes remain excluded.
- [x] GitHub/Render reads enforce explicit resource selection, current authorization and GET-only scopes; missing, denied and unselected resources wait without fallback substitution.
- [x] Explicitly requested current-documentation research works for coding; ordinary code-generation does not initiate web research.
- [x] Task resume is limited to the originating chat, requires reattachment of lost local files, enforces a three-resume cap and invalidates reusable checkpoints when the input fingerprint changes while retaining historical evidence links.
- [x] Re-entrant same-turn duplicate form submissions are synchronously suppressed; browser regression submits the same form twice before React rerenders and verifies one user message plus one canonical task.
- [ ] Event persistence, task errors, interruptions and concurrent chat activity have deterministic, non-duplicating outcomes.
- [x] Disposable account/browser tests prove account isolation and use fixtures rather than contacting real providers.
- [ ] Combined GitHub+Render requests remain a deterministic clarification until an explicit multi-provider evidence contract is implemented; no partial combined read is misrepresented as completed comparison.

- **Phase 1 is not yet accepted:** The nine behavioral handlers are extracted and the PR-level browser workflows pass, but the complete acceptance matrix above still needs a single reviewed close-out run and any gaps fixed.
- **Not yet done:** The universal Tool/Skill Registry and fully runnable/traceable Model Centre remain incomplete. Actual multi-agent collaboration is currently implemented for general public research and local-document analysis only; the six named specialist roles do not yet each have fully independent runtime loops, private memory/workspaces/permissions and verified delegation across all routes. Task/evidence history is not yet a canonical cross-device account-owned ledger. The current live Render candidate now contains public-research, local-document and Finance & News specialist workflows plus the verified duplicate-submit guard; independent public HTTP/UI inspection remains outstanding. Physical Android task execution and production release remain outstanding.
- **Next after Phase 1:** Phase 2 — Universal Tool/Skill Registry and capability contracts, then Phase 3 — independently runnable specialist agent runtimes. Keep Entity Core and Agent OS separate but connected through the shared task/event/evidence contract and Model Centre.
- **Release boundary:** Public research and Finance & News specialist graphs, plus the synchronous duplicate-submit guard and route-level canonical identity assertions, are verified on GitHub `main`. The all-provider-verified code is synced to GitLab and deployed to the separate Render release-candidate service. Production remains on its isolated historical snapshot and has not been changed. No database migration, worker activation, background autonomy, paid provider, connector permission expansion, broker/order API, real-money trade or paper-trading feature was introduced. Browser acceptance used disposable fixtures; external providers were not contacted by the fixtures. Android companion was not changed.

## Resume protocol

1. Read this file before doing any new work.
2. Check the current main/PR state and latest commit; do not assume a previous tool call succeeded.
3. Inspect the relevant source and tests before changing them.
4. Continue only the active phase and its acceptance criteria; do not skip ahead or add unrelated features.
5. Update this file after each durable code/test milestone: commit SHA, changed files, test results, known blockers and next exact task.
6. If work is interrupted, leave the active phase, current task and resume instructions accurate.
7. Do not touch production, databases, secrets, permissions, paid providers or worker activation without explicit phase-specific review and authorization.
8. Delete this checkpoint only after Phase 8 is accepted and a final release record captures full website + Android acceptance. Do not delete it merely because an individual phase is complete.


---

## Current continuation update — 2026-12-05 16:12 UTC

This section supersedes older current-head, resume-pointer and completion statements above where they conflict. Historical commit and deployment records are retained for auditability.

### Current repository and latest durable change

- **GitHub main:** 6e89aee033005349aa7a6e497a2d1858187c46c2.
- **Merged PR #183:** https://github.com/mixmasti12-create/darkfinmo/pull/183 — fix(core): deduplicate concurrent Entity Core task execution; squash-merged at 2026-12-05 16:11:34 UTC.
- Changed src/entity-core-orchestrator.mjs and scripts/entity-core-orchestrator.test.mjs.
- The orchestrator now shares one in-flight promise for repeated execute() calls with the same task ID and trace ID in the same orchestrator instance. Waiting callers receive independent structured-clone result snapshots. Different task/trace identities can continue concurrently.
- PR-head validation on c911f70f5bfadf29a9496e103f2c9dae9d11ed1c passed: GitHub CI 47540251266, browser smoke 47540251130, and required CircleCI status ci/circleci: verify.
- Post-merge workflows on 6e89aee033005349aa7a6e497a2d1858187c46c2 were still running at the time of this checkpoint refresh: GitHub CI 47540564003, browser smoke 47540563977, and CircleCI was pending. Recheck these before treating the post-merge commit as fully verified.
- Scope limitation: PR #183 is an in-memory, single-orchestrator-instance execution claim. It does not coordinate claims between browser tabs, separate browser instances, server workers or Android devices. It is not a durable distributed lease.

### Recent integration milestones now on main

- **PR #169 — Entity Core chat dispatch:** connects the normal chat capability executors through the Universal Agent Runtime while preserving task-scoped memory and checkpoints.
- **PR #170 — Model Centre:** adds a provider-neutral Model Centre boundary and browser WebLLM integration for Entity Core chat and related local-model tasks. Agent OS model adapters remain distinct and require runtime pairing/configuration; this does not yet prove one fully unified cross-device inference gateway.
- **PR #171 and #173 — Android foreground/local model path:** add a restricted foreground device runner and opt-in local Agent OS pairing bridge. This is not a background worker or unrestricted device executor; physical-device acceptance remains outstanding.
- **PR #172 and #174 — Connectors/capability readiness:** connect the GitHub and Render read-only integration path and derive skill availability from registered executors, failing closed where a real handler is missing.
- **PR #175–#178 — Task ledger and Android task linkage:** add the canonical account-owned task/event/checkpoint schema and authenticated RPC/adapter path, local durable outbox, and explicit Android-to-Entity-Core task linkage. The new ledger migration is source code only until the exact candidate database branch and migration state are reviewed and verified. Do not apply it to production.
- **PR #179 — No-model progress state:** corrects the stalled/empty progress behavior when no local model is enabled.
- **PR #180 — Agent workspaces:** adds bounded task-scoped, per-agent browser-local workspaces with isolation and sensitive-value checks. These workspaces are not cross-device/cloud-synced storage.
- **PR #181–#182 — Evolution reviews:** add user-triggered post-task and completed Finance-mission reviews with task/mission scoping, evidence validation, secret redaction and Risk Auditor/human-review boundaries. These are governed review actions, not continuous automatic self-modification or background learning.
- **PR #183 — Runtime duplicate execution claim:** prevents repeated same-task execution inside one live orchestrator instance, as described above.

### Phase 1 — current acceptance status

- [x] Main chat creates the universal task envelope and dispatches through registered real capability executors.
- [x] The supported main-chat handlers preserve task ID, trace ID and originating conversation linkage in authenticated browser acceptance.
- [x] General public research has the dependency-linked Data Scout → Risk Auditor → Commander workflow.
- [x] Local document analysis has Data Scout intake → Commander synthesis; documents remain bounded and browser-local.
- [x] Finance & News has Data Scout → optional instrument-specific Quant Strategist → Risk Auditor → Commander.
- [x] Selected GitHub and Render reads enforce explicit resource choice, account authorization and read-only scope.
- [x] Model-unavailable routes use explicit wait states rather than fabricating model output; task progress is persisted before dependent visible responses.
- [x] Same-turn repeated chat form submissions are suppressed by the chat-level submission guard.
- [x] Same-task/trace concurrent orchestrator calls are now deduplicated within one orchestrator instance by PR #183.
- [x] Separate task identities retain independent concurrent execution; PR #183 adds a regression test for this behavior.
- [x] Combined GitHub+Render requests are handled deterministically by asking the user to choose a provider before any connector read. This is safe clarification, not a multi-provider comparison executor.
- [ ] Actual user-loaded browser-model behavior and device compatibility are not yet independently verified on the user's target environment.
- [ ] Cross-tab and cross-device duplicate claims are not solved by PR #183. Browser IndexedDB still stores a shared state snapshot under a single key; simultaneous writes from separate tabs need explicit conflict/merge or transactional version handling and acceptance tests.
- [ ] Full interruption/reconnect/retry/concurrent-session behavior still needs one end-to-end close-out run. Existing component/unit/browser tests cover many individual states but do not replace cross-tab and real deployment acceptance.
- [ ] Account-ledger integration must be revalidated against the exact candidate Neon branch with the new migration state. A migration's presence in GitHub source does not mean it has been applied to a live database.
- [ ] Candidate public UI, loaded-model execution and Android task return must pass independent acceptance on the same release.
- **Phase 1 remains ACTIVE and is not accepted.**

### Later phase status

- **Phase 2 — Universal Tool/Skill Registry: PARTIAL.** Dedicated capability handlers and executor-derived skill registration exist. A complete normalized registry for every adapter, including consistent schemas, auth/permission contract, execution location, health, cost/rate limits, observability and provenance, is not complete.
- **Phase 3 — six independently runnable agents: PARTIAL.** The runtime and all six identities exist; public research, local-document and Finance & News have real multi-step specialist DAGs. Every role does not yet have a complete, independently verifiable reasoning loop, private memory/workspace/permissions and broad task delegation across all routes.
- **Phase 4 — unified Model Centre: PARTIAL.** Browser WebLLM and provider-adapter seams exist; Node Agent OS has local Ollama/llama.cpp paths, and an Android/Termux bridge is opt-in. Model loading, assignment, structured/tool capability, fallback and tracing are not yet proven through one shared live website + APK gateway.
- **Phase 5 — shared persistence/event bus: PARTIAL.** Canonical task/event/checkpoint RPCs and an authenticated account-scoped adapter/outbox exist in source. Exact isolated-database migration application, runtime binding, cross-device history and cross-tab state conflict handling are not yet accepted.
- **Phase 6 — Android companion: PARTIAL.** Pairing UI, restricted foreground runner, local inference bridge and task linkage exist in source. Physical Android pairing/task execution/recovery/revocation, release signing and shared release version are outstanding. Background service/WorkManager support is not active.
- **Phase 7 — Evolution: PARTIAL.** User-triggered task and Finance-mission review is implemented with bounded, governed artifacts. Continuous evaluation, automatic failure-driven targeted re-research, versioned improvement trials and approved promotion are not complete.
- **Phase 8 — end-to-end release: NOT ACCEPTED.** Passing GitHub/CircleCI/browser workflows do not prove that the public candidate UI is reachable or that the APK and website run the same verified release.

### Candidate and production release boundary

- The last specifically documented candidate deployment in the earlier checkpoint was built from the code line at 3e89f304d143c4f9ea903474ddbe8823da157a1b (GitLab candidate mirror commit 8c0a682e56a8c4fc894a8425f0f142c9b7c68d7c). That snapshot predates the later PR #169–#183 integrations. **Do not claim that the current main head is deployed to the candidate website until a new Render deploy is observed and independently checked.**
- The prior external HTTP checks of the candidate root and /api/health returned Internal Error, while Render's recorded deployment state was live. Independent public HTTP/UI inspection remains a release blocker.
- Production remains on its older historical snapshot and must remain untouched until explicit release authorization.
- No database migration, worker activation, background autonomy, paid provider, permission expansion, production deployment, real-money trading or paper trading is authorized by this checkpoint.

### Exact resume pointer

- **Active phase:** Phase 1 — Universal Core execution contract and chat orchestration.
- **Next task:** design and test deterministic cross-tab local-state conflict handling and canonical task claim semantics. Start by inspecting IndexedDB state read/write call sites, the current task outbox/version fields, and browser multi-page test harness. Prefer a narrow revision/CAS or merge strategy with explicit ownership boundaries; do not solve it by making IndexedDB a competing master ledger. Add deterministic two-tab duplicate-submit, independent-task concurrency, interrupted-write and reload/recovery browser acceptance.
- **Do not move to Phase 2 or call Phase 1 accepted until the outstanding acceptance items above are evidenced.**
- **Before any public release work:** verify the selected Render workspace/service and exact candidate branch/commit, independently inspect public endpoints/UI, review exact Neon candidate database branch and pending migrations, then test the matching APK on a physical Android device. Production remains a separate explicitly approved release action.
