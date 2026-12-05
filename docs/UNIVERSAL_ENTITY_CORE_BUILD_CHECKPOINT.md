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
- Candidate Render website: `https://darkfinmo-entity-core-release-candidate.onrender.com`; latest inspected live deploy commit `422269c523395522d547980768c8d03441788ae8`, source tree previously verified identical to main at inspection time.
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
- **Active task:** Complete the extraction behind the new route-scoped executor registry. Replace its shared legacy callback with independently implemented, separately permissioned capability handlers where supported; verify route-specific permissions and task dispositions; preserve task/trace/conversation IDs, evidence/checkpoints and same-chat progress. Add chat-level selected GitHub/Render read-only acceptance (including missing authentication, missing selection, unselected resource and unauthorized resource). Unsupported/unauthenticated requests must remain waiting or blocked, never be reported as successful. Phase 1 is not complete until each supported route is actually dispatched and its real executor result is returned to the originating conversation.
- **Current branch:** `feat/universal-entity-core-orchestration`.
- **Working PR:** [#155 — unify Entity Core chat orchestration](https://github.com/mixmasti12-create/darkfinmo/pull/155), open, draft, clean/mergeable, not yet merged.
- **Latest verified branch head:** `5754fd31a839920f769e25bc4d6bec7ddb4ea869`.
- **Key implementation commits in this continuation:** `4b99fdb2f3472bcd8f16b02abfc3de2ce8c4b0e3` (route/capability-scoped adapter registry); `7ee13ba37b61a660a2ddca30c52b6d3940648d6c` (typed executor registry); `327f943d44e1a9b11bbd7e632f3da2cd2dfdfd35` (chat dispatch integration); `315653ce3bb8d14f9f5b2c2162eba89175ed8709` (adapter scope and fail-closed unit tests); `73121f5c91153239f54b87b22191b53525905616` (persist selected executor identity in task trace); `e37f1b85766b479546e460a77ccb5f30a5a32394` and `1a1f2a5df66bd95d601b4b4e9826baaab094de6a` (route-specific E2E and local-file recovery); `103759dd60b16258ba8ceb938ae181a95309beaa` (trace schema assertion correction); `e52bb8d9574d11a272e78eac8fc18207ff31d297` and `5754fd31a839920f769e25bc4d6bec7ddb4ea869` (stable recovery button/card selectors).
- **Implemented so far:** Provider-neutral task envelope and ordered-step orchestrator; six specialist role identifiers and Commander-first planning; sequenced task/trace events; fail-closed executor authorization; same-chat progress and result persistence; bounded typed capability checkpoints; session-owned interruption recovery with explicit user resume; completed public-search/evidence checkpoint reuse without duplicate search; safe handling of Commander handoffs; original local-file reattachment requirement; correction for interface/developer acronyms being misclassified as stock tickers. The chat now registers separate executor identities for ten routes: general conversation, coding assistance, public research, local document/source-code review, UX review, local task history, GitHub read-only, Render read-only, connected-app review and Finance & News. Each route is bound to its capability ID and lead specialist; mismatched task/step/capability combinations fail before the shared callback runs. The selected executor ID is persisted in the task trace. **These executor identities still share the transitional legacy handler callback; independently implemented capability handlers and six autonomous agent runtimes are not complete.**
- **Verification state (2026-12-05, branch head `5754fd3...`):**
  - Push CI [47453538068](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47453538068): success. TypeScript passed; full test suite **1,064 passed, 0 failed**; production build, built-server/API smoke and full browser regression passed.
  - PR CI [47453542702](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47453542702): success, including the same full browser regression and the isolated Agent OS Function packaging job. The standalone bundle import check passed; unauthenticated worker trigger was rejected (HTTP 401); bundle, checksum and manifest were published to the dedicated `automation/agent-os-worker-build` branch. This is packaging only, not worker activation or deployment.
  - Workspace browser suite: push [47453538044](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47453538044) and PR [47453542757](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47453542757) passed, covering Mission Control/Entity Core, responsive mobile navigation/accessibility, SEC filing/Stock Intelligence, Forecast Intelligence and mocked-account isolation.
  - Android companion workflow [47453542719](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47453542719): success for debug APK build and native shell security tests. This does not establish physical-device installation, pairing, background execution or real-device task acceptance.
  - Focused Entity Core browser acceptance passed: general research; persisted task/trace; interruption recovery and checkpoint reuse; Finance & News synthesis; UX review; local task history; route-specific executor/lead-agent traces; local document upload, interruption, required reattachment and resume of the same task without duplication; conversation isolation and mobile overflow.
  - Required CircleCI status `ci/circleci: verify`: success.
- **Regression diagnosis:** Earlier runs found and fixed (a) the Finance/UX acronym collision in ticker detection, (b) stale tests expecting the removed monolithic executor ID, (c) a trace assertion using the wrong stored field instead of `orchestrationEventType`, and (d) unstable document-recovery selectors that depended on the missing-file warning disappearing after reattachment. Current-head CI and browser acceptance pass after these corrections.
- **Next actions:** (1) Extract independent route-specific handler functions from the shared legacy callback, without changing current safe behavior. (2) Add selected GitHub/Render chat browser tests for unauthenticated, no selection, unselected target and denied resource states. (3) Assert general/model-unavailable fallback and coding/static-review dispositions through the universal orchestrator. (4) Review the whole PR diff for scope and permissions; then mark PR ready and merge only after the latest required checks remain green. (5) Re-run Phase 1 acceptance; do not proceed to Phase 2 until the main chat actually dispatches all supported routes through real registered handlers and returns truthful results.
- **Not yet done:** Phase 1 is not accepted. Six independent autonomous agent runtimes with private memory and real delegation are incomplete; the unified tool/skill registry and unified Model Centre are incomplete; task history/evidence are not yet a canonical cross-device account-owned ledger. Physical Android execution acceptance, candidate deployment and production release are not complete. No production deployment, database migration or worker activation was performed in this continuation.

## Resume protocol

1. Read this file before doing any new work.
2. Check the current branch/PR and its latest commit; do not assume a previous tool call or partially completed action succeeded.
3. Inspect the relevant source and tests on the current branch.
4. Continue only the active phase and its acceptance criteria; do not skip ahead or add unrelated features.
5. Update this file after each durable code/test milestone: commit SHA, changed files, test commands/results, known blockers and the next exact task.
6. If work is interrupted, leave the active phase, current task and resume instructions accurate.
7. Do not touch production, databases, secrets, permissions, paid providers or background activation without explicit phase-specific review and authorization.
8. Delete this checkpoint only after Phase 8 is accepted and a final release record captures the completed implementation and verification results. Do not delete it merely because an individual phase or PR is complete.
