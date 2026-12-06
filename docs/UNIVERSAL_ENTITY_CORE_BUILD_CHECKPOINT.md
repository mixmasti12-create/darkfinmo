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

- GitHub repository: `mixmasti12-create/darkfinmo`; default branch `main`; latest merged code/QA SHA `6e6ad43f5b9503aa8fac34da24a3c2b257b9e497` (2026-12-05, PR #188; stabilizes a browser regression wait, with no application runtime changes or deployment).
- Candidate Render website: `https://darkfinmo-entity-core-release-candidate.onrender.com`; latest deploy `dep-dca44od9el5s7385b6v0` is `live` on GitLab commit `8ec10edeea5888655b28b941d12dba1bcbd09c1f` (PR #185 mirror). The deployed build passed typecheck, 1,182 automated tests, Vite production build and built-server smoke. A read-only GitHub Actions probe run `47548614238` (run #8) subsequently reached the public candidate: homepage and both built assets returned HTTP 200, health/release branch and commit identity matched, and the compiled JavaScript contained the exact isolated Neon Auth and Data API hosts for `br-snowy-mountain-ao4nw3an`. The probe also confirmed the guarded financial-data/forecast APIs still abstain and wrote no user data. Candidate auto-deploy remains off; no new Render deploy was initiated. The deployed candidate still runs `8ec10ede`; the GitLab source branch has since been synced through `d54774ce254ab117379ba4762f4589a0f6ecaea0` with the PR #186 source, read-only probe, workflow and checkpoint changes.
- Production Render website: `https://darkfinmo-production.onrender.com`; still on older commit `5fd6d5dc66d85cb2ce3cc2384b34607e96bfeb23`; auto deploy is off. Do not change in Phase 1.
- Android APK: a debug artifact exists and is candidate-domain bound. Source contains Keystore-backed pairing, the bounded foreground device runner and task linkage to the canonical Entity Core task identity. PR #178 was closed without merge; the exact live candidate Neon binding and physical Android installation/pairing/task acceptance remain unverified. No Android background worker/service is enabled.
- Browser Agent OS: IndexedDB-backed worker; runtime reports manual user-triggered execution, automatic execution false, one task per click and bounded tool steps.
- Main chat: `src/entity-core-chat.tsx` routes the normal user request through a universal task envelope, registered capability handlers and the Universal Agent Runtime. Public research, local-document intake and Finance & News have dependency-linked specialist execution graphs. Other routes still use their dedicated single-handler executors; this is not yet a fully general tool/skill planner or six independently running agents.
- Model Centre: browser WebLLM is routed through the shared provider-neutral Entity Core Model Centre for chat and other supported flows. The local Agent OS provider adapter exists, but loopback inference remains opt-in and its live website/Android registration and real-device execution are not verified.
- Node Agent OS: `agent-os/core.mjs`, `runtime.mjs`, `model-centre.mjs`, `tool-adapters.mjs`, `round-table.mjs`, `learning-engine.mjs`, `server.mjs`; Model Centre currently supports Ollama and llama.cpp via loopback. It is not the candidate website's universal chat backend.
- Neon persistent worker source exists at `functions/agent-os-worker/index.mjs`, but worker activation, schedule and exact live DB binding are not verified. Existing finance worker safety restrictions remain.
- Capability registry currently marks external actions as not enabled, Finance & News Commander as handoff-only, and GitHub/Render as selected-resource read-only.
- Historical older PRs remain open (#154, #150, #146); they are not part of the current active Phase 1 implementation and must not be merged blindly.
- Candidate Render deployment and local CI acceptance are evidenced separately; no independent public website interaction or physical Android session has been captured. No live user-task trace has been collected from the deployed candidate.

## Latest follow-up — 2026-12-05

- **PR #183 merged:** [fix(core): deduplicate concurrent Entity Core task execution](https://github.com/mixmasti12-create/darkfinmo/pull/183), squash merge commit `6e89aee033005349aa7a6e497a2d1858187c46c2`.
- **Files changed:** `src/entity-core-orchestrator.mjs` and `scripts/entity-core-orchestrator.test.mjs`.
- **Behavior:** the Universal Orchestrator keeps an in-flight promise per task ID + trace ID. Repeated calls sharing the same planned task and same orchestrator instance join one execution; callers receive independent cloned result objects. Separate task identities remain independently concurrent.
- **Tests:** new regression tests cover same-task concurrent calls invoking one executor only once, and different tasks starting concurrently. PR-head typecheck, complete automated suite, production build, built-server/API smoke, full browser regression, isolated Agent OS Function bundle/import/publication and CircleCI passed. The post-merge GitHub CI, browser workflow and CircleCI also passed.
- **Important limit:** PR #183's in-memory claim remains local to one orchestrator instance. PR #185 adds Web Locks across tabs within the same browser profile and same origin; it does not coordinate different browser profiles, physical devices, or Android WebViews with different lock/storage partitions. Cross-device task idempotency/history still depends on the canonical account-owned task ledger and verified database migration.
- **Canonical task ledger:** schema migration 0017, authenticated RPCs and a browser-local outbox are present in source. The migration has not been applied to production and the exact current candidate DB binding/acceptance is not verified. Until that is proven, do not describe cross-device task history as operational.
- **Candidate vs main:** Render service `darkfinmo-entity-core-release-candidate` is live on deployment `dep-dca44od9el5s7385b6v0`, sourced from GitLab candidate commit `8ec10edeea5888655b28b941d12dba1bcbd09c1f`. All eight PR #185 file blobs were verified identical to GitHub `main`; Render passed 1,182 tests, production build and smoke checks. Auto-deploy is disabled; later branch changes require another explicit candidate deployment.
- **Production:** `darkfinmo-production` remains on its separate older branch/snapshot, with auto-deploy disabled. No production deploy or database change was made.
- **Next exact task:** verify the account-owned task-ledger migration and authenticated cross-device task/event/checkpoint recovery on the candidate database; verify user-loaded WebLLM behavior; complete independent public HTTP/UI acceptance; and test APK pairing/task execution on a physical Android device. Keep production isolated. Only after these remaining Phase 1 gates are evidenced should Phase 2's universal Tool/Skill Registry become active.

### Candidate refresh — 2026-12-05 16:22 UTC

- Render candidate deploy `dep-dca3jgm8bjmc738qqm90` on commit `ba96a2b303b12ce875fdd3012c171bbd6b9626c5` ended `live`; event `deploy_ended` reports succeeded.
- Build ID `bld-dca3jgm8bjmc738qqma0` ended succeeded. Render logs report **1,174 tests, 1,174 pass, 0 fail**, Vite production build output, and the configured built-server smoke command; the app reports “DarkFinmo smoke checks passed: UI, search, market-source disclosures, canonical OHLCV provenance and deployment boundaries.”
- Runtime logs confirm `npm start`, `node server.mjs`, and “DarkFinMo research web/API listening on port 10000.” No runtime error logs appeared in the inspected startup window.
- GitLab pipeline `3158106464` remains failed with **zero jobs**; it did not run tests. Render's own build/test pipeline succeeded independently.
- External browser inspection could not retrieve either `/` or `/api/health` from this session. Treat the candidate as Render-live and build-verified, not independently browser-accepted.
- Production service `darkfinmo-production` and production database were not touched. No migration or APK deployment was performed.

### Profile-wide execution protection — PR #185 — 2026-12-05

- PR [#185](https://github.com/mixmasti12-create/darkfinmo/pull/185) was squash-merged as `1760ac95977f727428281b0254b45babfd00dcea`.
- **Changed files:** `.qa/entity-core-chat-browser.mjs`, `package.json`, `scripts/entity-core-chat-orchestration.test.mjs`, `scripts/entity-core-execution-lock.test.mjs`, `src/autonomous-entity-console.tsx`, `src/entity-core-chat.tsx`, `src/entity-core-execution-lock.d.mts`, `src/entity-core-execution-lock.mjs`.
- **Concurrency policy:** one foreground Entity Core operation per browser profile/origin. The shared browser snapshot is single-record IndexedDB state, so per-task locks would not prevent different tabs/conversations from overwriting each other. Specialist agent steps inside the active task remain concurrent by their dependency graph.
- **Lock ordering:** chat acquires the Web Lock before loading/appending the newest conversation transcript or mutating task state. Waiting-task and interrupted-task continuation revalidate against the latest locked snapshot. Startup interruption recovery, 30-second stale-task recovery, Finance handoff reconciliation, Evolution workspace reviews and legacy Autonomous Entity Console writes acquire the same profile lock before mutation.
- **Durability:** Entity Core task-state persistence, agent workspace/checkpoint writes and canonical outbox acknowledgements now fail closed if IndexedDB does not confirm a durable commit. A competing tab cannot mark the active task failed or write a stale transcript. The Web Lock is released automatically by the browser when its owning document closes/crashes.
- **Autonomy-cycle retry:** when the console's Start action briefly owns the profile lock, the first cycle now reports temporary contention and retries after one second instead of waiting the normal five-minute cycle interval. This fixed the dedicated browser workflow's earlier timeout waiting for “Completed: Refresh platform audit after environment change”.
- **Limits:** this lock coordinates tabs/surfaces within one same-origin browser profile. It does not coordinate separate browser profiles or physical Android WebViews. Cross-device task idempotency/history still requires the canonical account-owned ledger migration and authenticated database verification.
- **PR-head validation:** GitHub CI [47544575156](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47544575156) passed typecheck, **1,182 tests (0 failed)**, production build, built-server/API smoke, full browser regression and isolated Agent OS Function bundle/test/publication. Dedicated browser [47544575186](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47544575186) passed Mission Control/Entity Core and authenticated account isolation after the retry fix. Android Companion [47544575185](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47544575185) passed the debug APK build. Required CircleCI status `ci/circleci: verify` passed.
- **Candidate deployment:** Render deploy `dep-dca44od9el5s7385b6v0`, build `bld-dca44od9el5s7385b700`, GitLab source commit `8ec10edeea5888655b28b941d12dba1bcbd09c1f`; deployment ended `live` and build/deploy events succeeded. Render reports **1,182 tests passed, 0 failed**, Vite bundle built, built-in smoke checks passed, `npm start`/ `node server.mjs` started and API listener served on port 10000. Independent public HTTP/UI retrieval still remains unavailable from this session.
- **Production/DB boundary:** production website and database were not changed; no DB migration was applied; worker activation, paid providers, permission changes and broker/trading APIs were not introduced.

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

- **Active phase:** Phase 1 — Universal Core execution contract and chat orchestration (still active; not accepted).
- **Active task:** Close the remaining Phase 1 gates. PR #187 now verifies real signed-token website task creation, event/checkpoint writes and reads, cross-account denial, and same-account history recovery in a fresh browser context on the isolated live candidate. Cross-device recovery, user-loaded WebLLM inference and physical Android pairing/task execution remain unverified. The candidate Render public homepage/assets/health identity and exact browser-bundle Neon Auth/Data API hosts are now verified by a read-only GitHub Actions probe. The isolated candidate task-ledger RPC/RLS ownership test is complete under PostgreSQL authenticated-role plus simulated PostgREST claims; this is not a real browser JWT session. Same-browser-profile write serialization and fail-closed persistence are implemented in PR #185. Keep combined GitHub+Render requests in deterministic clarification mode until a permission-scoped multi-provider evidence contract exists. Do not call Phase 1 accepted until every required scenario is evidenced.
- **Current branch:** `main`.
- **Latest main source commit:** `36c14b20e5711ba6988f0044974486af378373cc` (2026-12-05; includes PR #186 merge `41898b583ce2f119c2f1dcee88c18a627e3d6ead`, the read-only candidate Neon endpoint probe, and a stricter mixed-provider regression that asserts a GitHub+Render request returns clarification without issuing any provider HTTP request. PR #185's origin-scoped browser-profile Web Lock, fail-closed persistence and contention retry remain included.)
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

### Canonical task-ledger database acceptance and RPC repair — 2026-12-05

- Inspected isolated Neon project `wild-pond-33123863`, branch `br-snowy-mountain-ao4nw3an` (`darkfinmo-entity-core-candidate-e2e-2026-12-04`). Migration 0017 is installed there: the task, event and checkpoint tables exist; row-level security is enabled with owner-scoped SELECT policies; authenticated users have table SELECT only, while direct client table writes are revoked; the six task-ledger RPCs are security-definer functions granted to `authenticated`.
- First two-account database test used Neon Auth-created synthetic users, the actual PostgreSQL `authenticated` role, and manually set PostgREST `request.jwt.claims` for each identity. This is a database-level role/claim-context test, **not** a browser login using a signed Neon Auth JWT. Account A created a task, recorded a progress event and saved a Data Scout checkpoint. Account A read its records; Account B saw zero task/event/checkpoint rows and its cross-account event write was rejected with SQLSTATE 42501.
- That first run exposed a defect in `list_entity_core_task_events` and `list_entity_core_task_checkpoints`: their owner-existence queries used an unqualified `task_id`, ambiguous with each function's `RETURNS TABLE` output column.
- **PR #186 merged to GitHub main** as `41898b583ce2f119c2f1dcee88c18a627e3d6ead`. It qualifies both owner-existence lookups through the task-table alias and adds a migration regression test. PR run [47547015764](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47547015764) passed typecheck, **1,183 tests**, production build, built-server/API smoke, full browser regression and isolated Agent OS Function bundle/test/publication. CircleCI `ci/circleci: verify` passed.
- Runtime verification of the fixed functions was performed on disposable Neon child branch `br-square-mud-aodoqx7y`, cloned from the isolated E2E branch. Only the two `CREATE OR REPLACE FUNCTION` definitions were installed on that temporary child. Account A successfully created a task, appended an event, saved a checkpoint and read task/event/checkpoint history through all three RPCs. Account B's task list was empty; its event-history and checkpoint-history RPCs and event mutation were rejected as “task not found for this account” (SQLSTATE 42501). Both synthetic Auth users and all test rows were deleted; the disposable child branch was deleted.
- **Candidate database function update and acceptance — 2026-12-05:** Following explicit approval, only the two corrected `CREATE OR REPLACE FUNCTION` definitions were applied to isolated candidate branch `br-snowy-mountain-ao4nw3an`; no full migration was replayed. Post-update SQL inspection confirms both functions use the qualified task alias, remain `SECURITY DEFINER`, and remain executable by `authenticated`.
- Repeated the two-account test directly on that parent candidate branch. Account A created task `72c95849-42d9-4215-8a98-fc362aabd298`, appended a version-checked progress event, saved a Data Scout checkpoint, and read its task/event/checkpoint history through the corrected RPCs. Account B's task list and direct RLS reads were empty; the event-history RPC, checkpoint-history RPC, event-write RPC and checkpoint-write RPC all rejected access with SQLSTATE 42501. Returning to Account A showed the original task, all three events and its checkpoint still intact.
- Both synthetic Auth users were deleted. A final query confirmed zero remaining test users, tasks, events or checkpoints. The two corrected history-reader functions remain installed on the isolated candidate branch. The production Neon branch `br-withered-dust-big1cizz` was not modified. The Render candidate service's actual Neon branch binding is still not independently verified.
- **Authentication/device boundary:** these tests validate PostgreSQL authenticated-role privileges, request-claim identity handling, RPC ownership checks and RLS behavior. They do not establish a real signed-token browser session, cross-device recovery through the deployed website, or physical Android task execution.

### Combined-provider boundary regression — 2026-12-05

- The Entity Core connector dispatcher recognizes a request that names both GitHub and Render and returns a clarification before either provider adapter is invoked.
- The regression for this behavior now injects a recording `fetch` implementation and asserts exactly zero outbound connector requests for the combined-provider request. This does not implement a combined-evidence contract; it prevents accidental partial reads until that contract exists.
- The change is in `scripts/entity-chat-connectors.test.mjs`, passed the full GitHub CI run `47549002076` (1,183 tests, 0 failures), and is synced to candidate GitLab branch head `774037a6f3648f59a9bad511cd559c6c5c20fa7d`.

### Candidate Neon configuration and deployment boundary — 2026-12-05

- The isolated candidate branch's Neon Auth base URL is `https://ep-wandering-star-aohabc9j.neonauth.c-2.ap-southeast-1.aws.neon.tech/neondb/auth`; its Data API URL is `https://ep-wandering-star-aohabc9j.apirest.c-2.ap-southeast-1.aws.neon.tech/neondb/rest/v1`. Both integrations are active on `br-snowy-mountain-ao4nw3an`.
- Neon Auth trusted origins and Data API CORS both include `https://darkfinmo-entity-core-release-candidate.onrender.com`.
- **Live binding verified:** GitHub Actions release probe `47548614238` passed. It fetched the live candidate homepage and compiled assets, confirmed the candidate release identity, and asserted that the deployed browser JavaScript embeds both exact hostnames above. This confirms the Render browser client is configured for the isolated candidate branch; it does not yet prove signed-in user reads/writes or cross-device task-history recovery.
- Render's environment API exposes only the names of `VITE_NEON_AUTH_URL` and `VITE_NEON_DATA_API_URL`, not their values; the public compiled-bundle check is the independent evidence of the effective browser configuration.
- Candidate Render service `srv-dc9c3grm8hqs738uid6g` remains configured with auto-deploy off. Its live deploy `dep-dca44od9el5s7385b6v0` runs source commit `8ec10edeea5888655b28b941d12dba1bcbd09c1f`. The candidate GitLab source branch is synced through `d54774ce254ab117379ba4762f4589a0f6ecaea0`, but no redeploy was initiated. Production Render and production Neon remain untouched.

### Signed-session website task-ledger acceptance — 2026-12-05

- **PR #187 merged:** `a55c5e4489d113d8c4466d4f1490756a93e7bc97`. It adds `.qa/entity-core-candidate-signed-session.mjs`, a candidate-only GitHub Actions workflow and a CircleCI job filtered to `qa/candidate-signed-session-e2e`. No application runtime code was changed by this PR.
- The test targeted only `https://darkfinmo-entity-core-release-candidate.onrender.com`, expected Render branch `release/entity-core-main-2026-12-04` and deployed commit `8ec10edeea5888655b28b941d12dba1bcbd09c1f`. Before signup it checked the live health/release identity and compiled browser bundle, asserting the candidate Neon Auth/Data API hosts were present and production hosts absent.
- GitHub Actions run [47551146407](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47551146407) passed. Logs confirm: Account A created a chat task with a signed browser JWT; task, event and checkpoint writes and reads succeeded; Account A signed in from a fresh browser context and recovered the same task/events/checkpoints; Account B saw an empty task list and event/checkpoint history reads plus both mutation attempts were rejected with SQLSTATE `42501`. The run reported no browser page errors.
- CircleCI statuses on the final PR head `9a88a45a58aaf4e96ae966f635b552a61a391a15` both passed: `ci/circleci: candidate_signed_session` and `ci/circleci: verify`. The candidate job is branch-filtered and will not run on ordinary `main` or production branches.
- The candidate Render service was not redeployed; auto-deploy remains disabled. The live test confirms the deployed candidate's current browser session and Neon candidate binding. It does not establish cross-device recovery or physical Android execution.
- All six synthetic test users created by the candidate-test attempts were deleted from isolated Neon branch `br-snowy-mountain-ao4nw3an`. Final SQL counts were zero for matching Auth users, `entity_core_tasks`, `entity_core_task_events` and `entity_core_task_checkpoints`. Production Neon and Render were not modified.
- The first attempt exposed a free-plan Render cold-start timeout in the health preflight. The candidate health check now allows up to 120 seconds for the service to wake; the database assertions themselves are not retried. The final signed-session run passed with the same deployed candidate commit.

### Interrupted-task browser recovery test synchronization — 2026-12-05

- The merged-source GitHub CI run `47551634423` (#6673) passed typecheck, unit/integration tests, production build and built-server/API smoke, but its browser regression timed out waiting for `[aria-label="Interrupted task recovery"]` immediately after the chat shell became visible. The identical recovery assertion had also passed on a retry in the prior CI run, indicating a startup-order race rather than a deterministic task-recovery failure.
- Inspection found the chat shell renders before two independent startup hydration paths finish: local conversation history and the shared Entity Core task state. The recovery panel depends on both. The composer is disabled until both loading flags clear, so the test did not previously wait for the state it was asserting.
- **PR #188 merged:** `6e6ad43f5b9503aa8fac34da24a3c2b257b9e497`. File changed: `.qa/entity-core-chat-browser.mjs`. Before asserting on the interrupted-task recovery panel after reload, the test now waits for the Entity Core composer to become enabled (bounded 30 seconds), then waits for the panel (bounded 10 seconds). Application runtime behavior was not changed.
- PR-head checks passed: GitHub Actions full CI browser regression run `47552012108`; authenticated-workspace/browser workflow `47552012001`; CircleCI `ci/circleci: verify`. The full browser regression and broader workspace workflow both completed successfully. Post-merge main-branch GitHub CI run `47552306997` (#6677) also completed successfully, including the full browser regression; CircleCI verification passed on the checkpoint commit. The hydration-race regression gate is now closed.
- No Render deployment, database change, account creation, permission modification, or background worker activation was performed for PR #188.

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
- [x] Same-browser-profile foreground task/event/checkpoint mutations are serialized across tabs and shared Entity Core surfaces through one origin-scoped Web Lock; acquisition precedes transcript writes, stale-task recovery, mission reconciliation and Evolution/console mutations. Failed IndexedDB writes stop execution instead of claiming durable progress. Unit and browser tests cover two-page lock contention, lock release, durable-write failure and contention recovery. Separate browser profiles, physical Android WebViews and cross-device duplicate suppression remain outside this Web Lock and depend on the canonical account-owned ledger.
- [x] Disposable account/browser tests prove account isolation and use fixtures rather than contacting real providers.
- [x] Live candidate release probe verifies the public homepage/assets, health/release identity and exact isolated Neon Auth/Data API hostnames embedded in the deployed browser bundle; it confirms financial-data/forecast capability gates remain disabled and performs no user-data writes.
- [x] The live candidate signed-session browser acceptance creates an account-owned task from the main chat, verifies signed-JWT task/event/checkpoint RPC writes and reads, recovers the same task history after re-authentication in a fresh browser context, and proves a second account cannot list, read or mutate that history (SQLSTATE 42501). All synthetic accounts and ledger rows are removed after the run.
- [ ] Combined GitHub+Render requests remain a deterministic clarification until an explicit multi-provider evidence contract is implemented; no partial combined read is misrepresented as completed comparison.

- **Phase 1 is not yet accepted:** The signed-session website task-ledger gate now passes on the live isolated candidate, but user-loaded WebLLM inference, cross-device/physical Android acceptance and a permission-scoped GitHub+Render evidence contract remain incomplete. The entire acceptance matrix still needs a reviewed close-out.
- **Not yet done:** The universal Tool/Skill Registry and fully runnable/traceable Model Centre remain incomplete. Multi-agent collaboration now exists for general public research, local-document analysis and Finance & News, while all six roles do not yet have fully independent runtime loops and verified delegation across every route. The account-owned task ledger schema/RPCs and corrected history-reader definitions are installed and two-account tested on isolated Neon branch `br-snowy-mountain-ao4nw3an`; the candidate Render browser bundle is verified to target that branch, and real signed-token website task/event/checkpoint writes, reads, account isolation and same-account recovery after a fresh browser context are now verified by PR #187; cross-device history recovery remains unverified. User-loaded local-model inference, physical Android pairing/task execution and production release remain outstanding. Application source commit `36c14b20e5711ba6988f0044974486af378373cc` passed GitHub CI run `47549002076`: 1,183 tests (0 failed), typecheck, production build, built-server/API smoke, full browser regression and Agent OS Function bundle/test/publication; CircleCI `ci/circleci: verify` passed. Read-only live-candidate endpoint probe `47548614238` passed. The strengthened mixed-provider no-partial-read test passed in the full CI suite. Latest main source/QA commit is `6e6ad43f5b9503aa8fac34da24a3c2b257b9e497` (PR #188, test-only). Its PR-head GitHub CI browser regression `47552012108`, authenticated-workspace browser workflow `47552012001` and CircleCI verification all passed; run `47551634423` exposed the recovery-test hydration race that PR #188 corrected. No runtime source or candidate deployment changed in PR #188.
- **Next after Phase 1:** Phase 2 — Universal Tool/Skill Registry and capability contracts, then Phase 3 — independently runnable specialist agent runtimes. Keep Entity Core and Agent OS separate but connected through the shared task/event/evidence contract and Model Centre.
- **Release boundary (verified 2026-12-05):** PR #185's browser-profile serialization guard is deployed only on the separate Render release-candidate service. PR #186's qualified task-history RPC definitions and migration regression test are merged to GitHub `main` as `41898b583ce2f119c2f1dcee88c18a627e3d6ead` and are synced to the GitLab candidate source branch. Following explicit approval, only the two corrected history-reader function definitions were applied to isolated Neon candidate branch `br-snowy-mountain-ao4nw3an`; the two-account RPC/RLS test passed and all synthetic users/test rows were cleaned up. No full migration was replayed. Production Render service and production Neon branch remain untouched. No worker activation, background autonomy, paid-provider adoption, connector permission expansion, broker/order API, real-money trade or new paper-trading capability was introduced. The Android source was not changed by PR #185; only the existing debug build workflow was re-run.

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
