# Digital Workforce Employee Acceptance Matrix

**Status:** PRs #267–#291 are merged; PR #281 was closed as superseded. One six-task Entity Core → Commander → Browser Agent OS → Entity Core mission closeout is accepted. Node Agent OS, Browser Agent OS and Entity Core now have separate advisory Model Centre v4 recommendation paths using runtime-owned evidence. Entity Core v4 currently supports its browser-local WebGPU provider; the explicitly paired local Agent OS provider remains on its isolated v3 path. Entity Core routine evidence requires at least five recent distinct terminal tasks in an exact account/runtime/role/capability/complexity/provider/model cohort, Entity Core-owned seven-case readiness, a 30-day evidence window, at least 80% equal-weight per-task invocation reliability and finite measured latency. For Entity Core, a task contributes only where a Risk Auditor review is passed, tied to the same canonical task, trace, employee and execution run, with valid review hashes and a fresh review timestamp. The currently supported independent review scopes qualify Data Scout source-provenance work and Quant Strategist quantitative-output-integrity work; other roles do not yet have equivalent task-evidence review coverage. Unclassified work is blocked; standard/complex work needs dedicated versioned task benchmarks and independent Risk review. Recommendations remain advisory and never assign a model, start inference or enable cloud fallback. Remaining gates include more real qualifying task outcomes, broader review coverage, all-six-role/all-runtime job acceptance, live factual research, cross-device durability, physical Android acceptance, L3/L4 autonomy and production worker commissioning.
**Baseline main commit:** c7e5341617a3d0cf37d7111556a8839ab3f905f6
**Latest cross-runtime execution acceptance:** PR #267, validated head 893a0536609d0a1cdb9c91c14c0a178c81bb7a9f
**Node Agent OS task-evidence Model Centre v4:** PR #288, merge commit 6379b535f957c97d80ee827f785541310d9fe564
**Browser Agent OS task-evidence Model Centre v4:** PR #289, merge commit ef98c2fe0c58e9eb01e8e0ec24393de04828e296
**Entity Core task-evidence Model Centre v4:** PR #291, merge commit c7e5341617a3d0cf37d7111556a8839ab3f905f6. Browser WebGPU uses Entity Core-owned readiness and account-scoped Risk-reviewed capability cohorts; paired local Agent OS remains isolated on v3.
**Updated:** 7 December 2026

## Purpose and acceptance rule

This matrix records what each DarkFinMo agent can demonstrably do through each existing runtime. It is not a claim of human-equivalent judgment or unrestricted autonomy.

An agent is operational for a particular job only when the applicable runtime can demonstrate all required stages:

1. An authorised task is assigned to the stable agent identity.
2. The runtime rechecks that agent's permissions and current tool binding.
3. The assigned model is invoked and the invocation is recorded where that runtime supports model history.
4. A real registered tool adapter executes the requested operation; a plan, model response or skill description alone is not execution evidence.
5. The source runtime persists the relevant tool result, evidence, checkpoint and deliverable reference/hash.
6. Material conclusions receive independent Risk Auditor review. The worker cannot self-certify.
7. A source-owned execution receipt records the actual outcome and verifiable references.
8. Cancellation, retries, stale-run fencing and restart/resume preserve the last verified state.

A missing stage is a capability gap, not a successful simulation. Runtime-local records remain authoritative. The shared handoff envelopes and receipts carry bounded metadata and references; they do not create a common executor or merge private memory.

## Current implementation checkpoint — 7 December 2026

- **Latest GitHub main:** ef98c2fe0c58e9eb01e8e0ec24393de04828e296. PRs #267–#289 are merged; PR #281 was closed as superseded. PR #267 closes one accepted Entity Core → Commander handoff → Browser Agent OS six-task execution → Entity Core terminal-receipt workflow. It includes three specialist tasks (Data Scout, Quant Strategist and UX Intelligence), three distinct Risk Auditor review tasks, six correlated terminal receipts, strict run-window verification, immutable terminal closeout and Chromium reload persistence.
- **PR #267 validation:** exact head `893a0536609d0a1cdb9c91c14c0a178c81bb7a9f` passed full GitHub CI [47812895598](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47812895598), Chromium/browser smoke [47812903091](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47812903091) and CircleCI before merge. The verifier timestamp race was fixed by assigning the verification trace the exact reviewer task/run completion timestamp; strict task/run correlation remains unchanged.
- **PR #268** synchronizes this acceptance matrix and the master execution plan after PR #267. Its full GitHub CI [47813653426](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47813653426) and CircleCI passed before merge.
- **PR #269 — Node Agent OS Model Centre policy v3:** validates registered task types and routine/standard/complex profiles. Routine ranking requires at least five recent agent-wide measured invocations and ranks by median latency after role-readiness/quality gates; standard remains role-quality-first; complex tasks return `task_complexity_unbenchmarked` until a dedicated benchmark exists. Explicit latency and installed-model-storage limits fail closed when unverified or exceeded. Monetary inference cost remains `not_measured`. Exact PR head `24994c1a8ae4c4089707758cc9c8aa53af78f9c5` passed full GitHub CI [47814231547](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47814231547) and CircleCI.
- **PR #270** updates the acceptance record with the live free-tier worker audit. Its validated commit `7b74f264de1f4853e0e52a32e1c2ba8e2e068a14` passed full GitHub CI [47815326189](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47815326189) and CircleCI.
- **PR #271 — Browser Agent OS Model Centre parity:** uses the same pure advisory policy v3 in Mission Control against browser-local model catalogue, seven-case benchmark receipts and role-filtered invocation ledger. Browser commissioning now runs and persists the same seven-case `darkfinmo-digital-workforce-readiness-v2` suite: structured planning, evidence abstention, permission boundaries, forecast restraint, independent Risk review, UX observation/privacy and governed Evolution review. All four approved browser-local models can be benchmarked. Legacy three-check records remain history but are ineligible for policy v3. Mission Control now offers role/task/complexity/latency/storage inputs and displays an advisory recommendation. Exact PR head `ca64b2100889bc119043b5e490df235a459284ca` passed PR-triggered full GitHub CI [47816814883](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47816814883), separate browser smoke [47816814805](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47816814805), CircleCI and the isolated Function bundling/entry-point test. An earlier push-triggered CI run failed on the known intermittent Entity Core interrupted-task recovery browser timeout; the PR-triggered full regression on the exact same head succeeded. This did not change Entity Core recovery code.
- **PR #275 — Entity Core paired-local Model Centre v3 integration:** Entity Core exposes an explicit-provider, read-only recommendation API and uses it for the paired local Agent OS provider through the existing authenticated `POST /models/recommend` route. The route retains Node Agent OS's Commander/`models.manage` permission check. The Android WebView/native bridge allowlists only this POST path and validates the requester, six canonical roles, task profile fields and bounded latency/storage limits. Entity Core validates policy version, role identity, recommendation/candidate shape, cost status and the no-auto-assignment contract. Browser-local recommendations remain unchanged and continue to read Entity Core's private IndexedDB invocation ledger plus browser readiness receipts. The paired-local path reads the Node Agent OS's own model inventory, benchmark and invocation records; it does not copy those records into Entity Core. Exact PR head `37275ce891fe30a6e782fb4f8a15325867940f72` passed GitHub CI [47822859036](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47822859036), browser/auth/account-isolation [47822859072](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47822859072), Android Companion [47822859038](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47822859038), CircleCI and the isolated Function bundle/standalone-entry check. **Post-merge validation on `main` commit `e73d810f6562b8c3f51001d9967dbab7f30064d8` also passed:** full CI and isolated Function packaging [47823536908](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47823536908), full product/browser/auth/account-isolation [47823536929](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47823536929), Android Companion [47823537278](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47823537278) and CircleCI [workflow/job](https://app.circleci.com/workflow/3de53f4e-9203-48b6-be47-840705863237/job/564ba200-e3de-4b0f-816b-8a384b7359b9). The isolated Agent OS Function was packaged as a build artifact only; it was not deployed or activated.
- **PR #278 — shared task-scoped model evidence contract:** adds an allowlisted, privacy-minimised projection for Node Agent OS, Browser Agent OS and Entity Core. It requires a terminal authoritative task, matching runtime/task/agent lineage, registered task profile, settled invocation status, measured duration, provider/model identity and valid timestamp. Missing complexity remains `unclassified`; cohort construction enforces source-runtime isolation, freshness, replay de-duplication and conflicting-identity rejection. No prompt, objective, task input or output is copied into the evidence projection. Exact PR head `8fe0077f133dc685bba32259be4f272beb823dd5` passed required CI before merge; merge commit `c87be3602475ab78224efbcbb3c426a775e7ba8c`.
- **PR #279 — Node Agent OS task evidence:** stores optional routine/standard/complex complexity on new SQLite tasks while keeping legacy tasks unclassified; exposes Commander/`models.manage`-gated retrieval from the Node-only task and invocation ledgers and an authenticated `GET /models/task-evidence` route. Only `source_runtime=node-agent-os`, task-purpose invocations with exact `source_task_id` match are included. Evolution learning-review calls and Entity Core records remain outside the Node cohort. Exact PR head `0fcad2732773b3dce90924ca2ac17fb2eea7516a` passed full CI, isolated Function packaging and CircleCI before merge; merge PR #279.
- **PR #280 — Browser Agent OS task evidence:** reads its own IndexedDB task, terminal run and invocation records; validates task/mission/agent identity and Browser-specific task allowlists; persists optional task complexity and invocation step identity; exposes reviewer-gated evidence retrieval. It does not create a background executor or change foreground page ownership. Exact PR head `25e20a4844204cfdc64f0987e3b3fcfe4fbda93c` passed full CI, browser smoke, CircleCI and isolated Function packaging before merge; merge commit `172b68a16a35673418cfd88ed92a169e22180bc3`.
- **PR #282 — Entity Core canonical task evidence:** migration `0023_entity_core_task_model_evidence.sql` adds canonical task complexity and account-scoped task/evidence access. Entity Core exposes task-specific model evidence by joining the authenticated account's canonical task to its browser-local task/invocation history, checking task ownership, agent assignment, account continuity and evidence freshness. Legacy tasks without declared complexity remain unclassified. Exact main commit `dcb9d41a5e9b42ef08b4826fd4525cf1008662e8` passed full GitHub CI, isolated Function packaging and browser/account-isolation smoke; CircleCI was pending at the time of this documentation update.
- **PR #284 — shared task-evidence recommendation policy v4:** adds a provider-neutral advisory policy keyed by exact source runtime, agent, registered task profile, explicit complexity, provider and model. Routine recommendations require at least five recent distinct terminal tasks in the exact cohort, a per-task invocation reliability score of at least 80%, finite measured task latency and a fresh role-readiness receipt. Evidence freshness is bounded to 30 days. Unclassified tasks are blocked; standard and complex work require a versioned task-specific benchmark and Risk Auditor-reviewed receipt. Policy v4 never assigns a model, loads a model, starts inference or enables fallback.
- **PR #285 — readiness ownership hardening:** requires the role-readiness receipt to belong to the same runtime and agent as the recommendation. Foreign-runtime and unscoped readiness history cannot unlock another runtime's cohort.
- **PR #286 — Node Agent OS task-evidence aggregation:** adds bounded evidence cohorts from the Node Agent OS SQLite task, run and invocation stores.
- **PR #287 — Browser Agent OS task-evidence aggregation:** adds bounded evidence cohorts from Browser Agent OS's own IndexedDB tasks, runs and invocations, retaining the completed-task Risk Auditor verification requirement and browser WebLLM provider boundary.
- **PR #288 — Node Agent OS Model Centre v4:** connects Node-owned exact task cohorts to policy v4; preserves the legacy v3 route and does not copy Entity Core or Browser records into Node.
- **PR #289 — Browser Agent OS Model Centre v4:** adds the Browser Agent OS v4 recommendation endpoint and connects Mission Control to it. Mission Control exposes only Browser evidence-supported task types for Data Scout, Quant Strategist, Risk Auditor and UX Intelligence; Commander is not treated as a Browser task-evidence cohort, and Evolution Agent remains review-only. Exact PR head fa3539185b5d39e2de379f32111ae5fdbf4eca65 passed TypeScript typecheck, the 1,473-test suite, production build, built-server/API smoke and full Chromium regression. The known intermittent Entity Core interrupted-task recovery timeout passed on a targeted rerun without code changes. CircleCI also passed. Merge commit ef98c2fe0c58e9eb01e8e0ec24393de04828e296.
- **PR #291 — Entity Core task-evidence Model Centre v4:** adds execution-run identity to Entity Core model invocation records; adds a private IndexedDB v3 readiness store and an Entity Core-only seven-case commissioning flow; and aggregates account-owned canonical tasks with Entity Core's own browser-local invocations and Entity Core-owned Risk Auditor verification records. A task contributes only when the invocation is attached to the canonical task and execution run and a passed independent review matches the same task/client reference, trace, employee and run, with valid review hashes and a fresh timestamp. The v4 policy then applies exact capability/provider/model/complexity cohort, 30-day freshness, five-distinct-task minimum and 80% per-task reliability gates. The browser-local Entity Core path currently evaluates the loaded WebGPU model only; it does not rank the complete installed inventory. Supported Risk-reviewed role scopes currently cover Data Scout source provenance and Quant Strategist quantitative-output integrity; broader role review coverage remains open. The paired local Agent OS recommendation path remains v3 and reads only Node-owned evidence. No evidence is copied across runtimes; recommendations remain advisory and do not auto-assign, load, invoke or fall back. Entity Core IndexedDB is local to the browser profile, not cross-device persistence. Exact PR head `133e5407add0b85b4993e04366b32da707f03c63` passed TypeScript, the full 1,204-test suite, production build, built-server/API checks, full Chromium regression, separate mobile/auth/account-isolation browser checks and CircleCI before merge. Merge commit `c7e5341617a3d0cf37d7111556a8839ab3f905f6`.
- **Model Centre boundaries — 7 December 2026:** Node Agent OS, Browser Agent OS and Entity Core now have distinct advisory v4 paths, each consuming runtime-owned task and readiness evidence. Routine candidates need five distinct settled tasks within 30 days in an exact runtime/role/task-profile/complexity/provider/model cohort, matching runtime/role readiness, at least 80% equal-weight per-task invocation reliability and finite measured latency. Entity Core's capability cohorts are account-scoped; a candidate invocation counts only when a passed Risk Auditor review is tied to the same canonical task/client reference, trace, employee and execution run, and has valid review hashes and a fresh review timestamp. Current supported Entity Core review scopes qualify Data Scout source-provenance and Quant Strategist quantitative-integrity work; other roles need equivalent independent review coverage before they can produce qualifying cohorts. Entity Core's seven-case readiness receipts and invocation history remain in its own browser IndexedDB. The v4 Entity Core browser path currently evaluates only the loaded browser WebGPU model, not every installed model. Its explicitly paired local Agent OS path remains v3 and uses Node-owned history only. Standard/complex workloads remain blocked pending versioned task-specific benchmarks and Risk Auditor review; unclassified work is blocked. Recommendations are advisory only: no model assignment, load/download, inference, cross-runtime record sharing or cloud fallback occurs. Monetary inference cost remains not_measured. A passing synthetic readiness suite or merged endpoint does not prove that five qualifying real tasks exist or that a recommendation is currently available.
- **Live free-tier worker audit — 7 December 2026:** Neon project `darkfinmo-production` (`summer-thunder-19070390`) is on the Free organization plan in `aws-ap-southeast-1`; production branch is `br-withered-dust-big1cizz`. Its queue schema, events, consent and worker-slot primitives exist, but the queue contains zero jobs, there are zero lifecycle events and zero active worker slots. The restricted `agent_os_worker` and `agent_os_execution_owner` roles are `NOLOGIN`; no dedicated worker login or direct worker table grants were found. Production has zero Neon Functions and zero triggers. An isolated child branch `br-autumn-silence-bi9cfjdj` contains `agentosworker` deployment 7 (Node.js 24, completed), but it has no trigger or dedicated worker login. A completed Function deployment is not a running or commissioned worker.
- **Recovery implementation boundary:** the server-side worker prototype already provides bounded leases, retries, lifecycle telemetry, safe resumable source/calculation checkpoints and unit coverage for reusing completed checkpoints. The durable queue remains manual-only and no authenticated trigger delivery/database-backed job or crash/restart production drill has been executed. Current Browser Agent OS/Entity Core foreground execution still stops when its page/device execution context is unavailable; no always-on service is claimed.
- **Deployment boundary:** Render production and release-candidate services remain Free web services connected to older GitLab mirror/release branches, with auto-deploy disabled; the live website has not been synchronized to this GitHub `main` baseline. No Render Background Worker or Cron service is active. Do not create a paid worker or change secrets, credentials, database roles, triggers or production deployments as an implicit side effect.
- **Evidence limits:** PR #267 uses real browser runtimes, IndexedDB, permissions, tool adapters, dispatch receipts and closeout code, but a deterministic injected model and synthetic source data. PR #269/#271 use synthetic readiness cases and agent-wide invocation history, not factual market-data validation, task-specific skill or measured monetary cost. PR #275 validates provider routing, response contracts, permission path and Android bridge boundaries with deterministic fixtures; it does not prove a connected physical Android device, live local-model quality, factual market-data performance, cross-device memory durability or production execution. These milestones do not establish profitability or human-equivalent judgment.
- **Next engineering gates:** broaden Entity Core's same-run independent Risk Auditor review coverage beyond Data Scout and Quant Strategist; verify task-run lineage for every supported model-backed capability; qualify five or more recent real settled tasks in each exact Entity Core capability/complexity/provider/model cohort before presenting a recommendation; and test stale, foreign-account, wrong-run, wrong-trace and failed-review rejection. Then prove all six canonical roles across Node Agent OS, Browser Agent OS and Entity Core with permitted real tools and source-owned receipts; validate live public-source research and fact-level provenance; complete cross-device durability and physical Android acceptance; run the authenticated worker lifecycle, trigger delivery, lease expiry, crash/restart and checkpoint-resume drill on an isolated Neon branch with a separately approved least-privilege login; only then prepare a separate owner decision for production worker commissioning. L3/L4 autonomy, production worker release and real-money trading remain unreleased/prohibited.
- Do not interpret a passing source test, a Function build artifact, a site-open browser coordinator or a Neon Function deployment without a trigger and worker credential as an active autonomous workforce. No autonomous real-money trading is permitted.

## Permanent product principle — Governed Digital Workforce

DarkFinMo remains finance-focused, but its product architecture is a **governed Digital Workforce**: a coordinated organization of AI employees that performs delegated work through real systems and produces verifiable deliverables. Entity Core is central command; Universal Agent Runtime coordinates execution; the six canonical identities and Model Centre remain foundational; the Business Capability Layer supplies permitted real-system adapters.

An AI employee is not accepted as operational because it can converse, plan, or display a skill. For a specific job, it must have an authorised identity and task, revalidate permissions and model/tool bindings, execute a real permitted tool, persist source-owned evidence and checkpoints, verify the result independently where required, and present a deliverable with its execution history. Do not imply human-equivalent judgment, legal accountability, or unrestricted autonomy.

### Eight employee capabilities

| Capability | Acceptance evidence |
|---|---|
| Intelligence | Research, reasoning, calculations and decisions supported by bounded, attributable inputs |
| Memory | Identity-scoped knowledge and history with private namespaces and retention controls |
| Execution | A real permitted adapter runs and returns a persisted result, not merely a plan |
| Communication | Source-correlated messages and task handoffs between employees and Entity Core |
| Ownership | A stable assignee, named task owner, explicit objective, limits and review state |
| Collaboration | Bounded delegation, parent/child lineage, task-scoped handoffs and return receipts |
| Accountability | Evidence, timestamps, tool/model/run records, independent review, failure and recovery history |
| Improvement | Evaluated lessons and approved doctrine changes with rollback and auditability |

### Autonomy gates

| Level | Operating definition | Acceptance status |
|---|---|---|
| L1 — Assisted employee | Works on an explicit request; researches, plans and recommends | Present in several workflows, with runtime-specific limits |
| L2 — Operational employee | Executes permitted tools, verifies and records outcomes, checkpoints and resumes | Partially accepted: one six-task Entity Core ↔ Browser Agent OS workflow now passes end-to-end closeout; complete job coverage for all six identities and all runtimes remains open |
| L3 — Autonomous department | Coordinates multiple employees, monitors recurring work and handles routine exceptions within an approved envelope | Not released |
| L4 — Governed AI organization | Coordinates departments and long-running objectives, allocates bounded resources and proposes strategy under human authority | Not released |

High-impact financial actions, transactions, security/permission changes, external communications and production deployments require their applicable human approval gates. Autonomous real-money trading remains prohibited. A visible-page runtime or a generated CI artifact is not evidence of an always-on or physically deployed service.

### Eight-phase development roadmap

| Phase | Objective | Current assessment |
|---|---|---|
| 1 | Complete six-agent operating foundation and canonical task/recovery contracts | Identity and isolation foundation is present; six-task cross-runtime Chromium closeout is accepted for the supported workflow; all-role/all-runtime job coverage remains open |
| 2 | Independent tool execution for every role | Partial; real adapters and independent Risk review are accepted in supported paths, but per-role capability coverage differs by runtime |
| 3 | Persistent private memory and employee workspaces | Foundation exists in browser IndexedDB and Entity Core; cross-device/canonical durability remains open |
| 4 | Department-level collaboration | Partial; one six-task Entity Core → Browser Agent OS → Entity Core workflow now proves bounded delegation, independent Risk reviews and terminal receipt return; broader cross-runtime workflows remain open |
| 5 | Real-world business workflow integrations | Partial and finance-first; connector permissions and dedicated executors are not universal |
| 6 | Monitoring and recurring tasks | Foreground/site-open monitoring exists; always-on paid workers and unattended recurring execution are not released |
| 7 | Evaluated learning and bounded self-improvement | Governed review and doctrine candidates exist; no autonomous code, permission, model-weight or deployment changes |
| 8 | Governed organizational management and release acceptance | Not reached; L3/L4, physical-device acceptance, all-role/all-runtime job acceptance and production worker release remain open |

## Role-by-role capability matrix

| Canonical role | Node Agent OS | Browser Agent OS | Entity Core | Current assessment |
|---|---|---|---|---|
| **Commander** | Mission inspection, finance-mission creation and specialist assignment. Coordinates; specialist task tools belong to the specialist roles. | Mission router/inspection contract. Workspace runs are user-triggered; Commander does not claim specialist execution tasks. | Task coordination and synthesis through explicitly registered host executors. | Coordination foundation exists. Autonomous department management, resource allocation and recurring scheduling are not accepted. |
| **Data Scout** | Owns public finance search, source fetch and timestamped evidence-record tools. | Its `public-web-search` executor stores user-supplied captures and does not itself perform network search/fetch. Separately, the explicitly opt-in page Auto Runtime can ingest validated Entity Core public-search reports, allowlist approved official-finance/news URLs and queue Data Scout/UX tasks while the site remains open and the assigned model is loaded. | Owns supported plan-bound public-research, local-document and finance-news collection handlers; actual capability calls now receive run-scoped tool-invocation records. | Partial. Node and Entity Core have public-research adapters. Browser task execution is capture-only, while its site-open Auto Runtime can process approved leads from Entity Core search; this is not an always-on worker or independent Browser search adapter. Provenance does not establish publisher-claim truth. |
| **Quant Strategist** | Owns deterministic decimal calculation and bounded scenario-building tools. | Owns deterministic finance calculator for supplied inputs. | Owns quantitative calculation and scenario-model permissions through registered capability executors. Instrument-specific Finance & News outputs now carry bounded review material for a separate Risk Auditor structural-integrity check. | Partial. The new review checks response consistency and existing abstention/data-boundary controls; it does not verify market prices, issuer facts, publisher claims or forecast accuracy. Full role execution acceptance remains open. No trading authority. |
| **Risk Auditor** | Owns independent artifact verification and has audit-verify/audit-veto permissions. | Owns the evidence-validator tool for another agent's artifact, evidence links and deterministic calculations. | Has evidence-review and risk-veto permissions; records separate Data Scout source-provenance and Quant Strategist quantitative-output-integrity reviews for supported instrument-specific Finance & News flows. | Partial but important. Quant checks are deterministic structural guardrails and are linked to the Quant step receipt; they do not verify underlying market or publisher claims. Review coverage is not universal for all agent outputs. |
| **UX Intelligence** | Owns `ux.observation.review` for bounded owner-supplied observations and `news.source.triage` for supplied finance/news captures. Both use trusted local adapters and role-scoped task context. | Owns first-party UX observation review and user-supplied news-source triage. The UX adapter does not inspect live DOM/pages, query telemetry or access customer records. | Has experience-review permission and a role-scoped review executor. | UX observation review is now registered in all three runtimes. This is evidence-backed review of supplied observations, not live-product inspection or telemetry; full cross-runtime operational acceptance remains open. |
| **Evolution Agent** | Can review bounded learning evidence and invoke a model for `learning.review`; has no task-execution permission or task tools. | Execution and automatic execution are disabled; mode is `governed-review-only`; it owns no tool contract. | Can propose improvements and evaluate agents. Advisory only; cannot change code, permissions, deployments or model weights. | Bounded advisory foundation only. It cannot execute normal tasks or autonomously modify the organization. |

## Cross-runtime controls and evidence

| Control | Verified implementation | Remaining acceptance gap |
|---|---|---|
| Stable identity | Six stable IDs and canonical display names agree in Node Agent OS, Browser Agent OS and Entity Core. The historical Node `ux-intelligence` SQLite key and linked records are preserved. PR #262's Entity Core role test also executes all six registered identities through their own bound executors. | Full live tool/task/receipt acceptance for each role across the three runtimes remains open; the six-role Entity Core fixture uses deterministic adapters. |
| Role-specific permissions | Node permissions and tool bindings, Browser profiles/manifest/contracts and Entity Core profile permissions are separate and explicit. Runtime authorizers remain the final gate. | Prove actual allowed and denied tool invocations for every role in a combined acceptance path, including permission revocation during work. |
| Skill commissioning | Node skills require a trusted contract preflight, live tool bindings and Commander approval. Browser skills are registered against owner-matched tools. | Skill registration or a passing contract preflight is not proof that the skill completed a real task. Test complete execution for each accepted skill. |
| Model Centre | Shared provider routing and v4 advisory policy are integrated separately in Node Agent OS (SQLite), Browser Agent OS/Mission Control (IndexedDB) and Entity Core (account-scoped canonical tasks plus Entity Core-owned IndexedDB readiness/invocation/review evidence). PR #291 adds Entity Core's exact capability-ID cohort path and same-run/trace/role Risk review gate. Entity Core browser v4 currently evaluates the loaded WebGPU model only; explicitly paired local Agent OS remains isolated on v3. | All paths remain advisory; no automatic assignment, load, inference or fallback. No cross-runtime readiness/invocation history is borrowed. Entity Core same-run Risk-review coverage currently qualifies Data Scout source-provenance and Quant Strategist quantitative-integrity work only. Five real distinct qualifying task outcomes are still required; a merged endpoint does not prove the sample exists. Standard/complex need dedicated benchmarks/review; cost is not measured; local IndexedDB is not cross-device storage. All-role/all-runtime operational acceptance and real task outcome quality remain open. |
| Entity Core six-role runtime acceptance | PR #262 runs one role-bound step through each of the six registered Entity Core executors and verifies exact identity, private-memory read/write ownership, skill context, workspace read/write ownership, and started/completed checkpoint lineage. Evolution Agent's fixture is a bounded review/proposal and asserts no task/tool, trade, deployment or permission-management authority. | Uses deterministic in-memory adapters and fixed handler outputs. It does not prove six live external integrations, model factual quality, cross-runtime end-to-end task execution or cross-device persistence. | 
| Private memory and workspace | Node Agent OS uses per-agent SQLite memory. Browser Agent OS and Entity Core use browser-local IndexedDB stores/namespaces. | No cross-device shared-memory durability claim. Entity Core private-memory writes remain denied until an owner-approved write policy is designed. Test isolation and recovery for all runtimes. |
| Task/evidence/model handoffs | Node, Browser Agent OS and Entity Core expose read-only source-owned metadata projections with bounded references and hashes. PR #239 validates all three projections; PR #241 makes Entity Core → Commander messages idempotent; PR #251 adds immutable accepted/rejected/expired dispatch receipts and Browser Agent OS checkpoint reload recovery; PR #257 provides source-owned terminal reconciliation; PR #267 proves one accepted Entity Core → Browser Agent OS → Entity Core mission closeout in Chromium, including six correlated terminal receipts and reload persistence. | The tested ledgers remain separate and there is no cross-store atomic transaction, permission transfer or private-memory transfer. The integrated acceptance covers three specialist roles plus Risk Auditor, not every job of all six canonical identities across all three runtimes. Target work remains user-authorized/foreground; canonical cross-device durability remains open. |
| Execution receipts | PR #216 added source-owned receipts in all three runtimes; PR #218 added Node tool-call records; PR #223 added Entity Core role-bound invocations and run-bound checkpoints; PR #228 adds Quant integrity references; PR #230 makes checkpoint reads strict; PR #267 reconciles six exact Browser Agent OS terminal receipts into Entity Core's source-owned terminal receipt and verifies immutability after reload. Risk terminal traces are bound to the exact reviewer task/run and the shared completion timestamp. | Ledgers remain runtime-local and reconciliation is not a cross-store atomic transaction. Node records only trusted Node Agent Runtime calls; Entity Core records plan-bound capability calls. Direct/legacy work is not inferred. The accepted six-task test uses synthetic data and a deterministic model; all-job coverage for every role/runtime and cross-device durability remain open. Quant review remains structural and does not verify publisher claims or market truth. |
| Representative Browser workflow | PR #235 executes the specialist task-to-verification flow; PR #237 runs the production `BrowserAgentOSCore` through the real Worker and IndexedDB stores in Chromium. It persists six tasks/runs, checkpoints, tool/model invocation records and artifacts, plus three distinct Risk Auditor verifications, then reloads and checks ownership/correlation. | Uses a deterministic injected test model and synthetic user-supplied source data; it does not run downloaded WebLLM weights, remote search, Commander planning or Evolution learning, cross-tab contention, physical Android or cross-device recovery. |
| Restart and recovery | Node SQLite WAL, task leases, persistent checkpoints and restricted worker code exist; server-side Neon worker includes bounded leases/retries and resumes completed Data Scout source and Quant calculation checkpoints in unit tests. Browser Agent OS persists task/run/checkpoint records in IndexedDB and PR #251 tests dispatch recovery across reload; PR #267 verifies terminal closeout after Chromium reload. | Production Neon queue is empty; worker roles remain `NOLOGIN`; production Functions/triggers are absent. An isolated Node 24 Function deployment exists without a trigger or dedicated worker login. No authenticated trigger delivery, DB-backed execution or crash/restart drill is complete. Browser recovery remains device-local. Cross-device memory/checkpoint durability and production worker commissioning remain open. |
| Human authority and safety | High-impact actions remain bounded by user/owner approvals and distinct review gates. Autonomous real-money trading is prohibited. | No autonomous production deployment, credential change, external transaction or real-money trade is permitted by this project direction. |

## Receipt-source limitations that must remain visible

### Node Agent OS

- Receipt correlation uses the persisted task, run, assigned agent and terminal trace with matching run ID and end timestamp.
- Receipts can reference a result artifact or task output hash, matching model invocations, run checkpoints, evidence explicitly linked by the task output, and terminal tool invocation IDs from the Node SQLite ledger.
- Each trusted-runtime invocation records the exact task, mission, run, agent, tool, step, skill, tool version, permission key, executor key, UTC start/end, duration, terminal status, safe error code, and SHA-256 hashes of input/output. Raw inputs, outputs and executor diagnostics are not persisted in this invocation ledger.
- The trusted runtime creates the invocation only after current owner/permission/binding, input-contract, active task/run/lease and optional approved-skill checks; terminal updates are one-way, and incomplete records are interrupted on task/run recovery or closure.
- Runtime permission/binding and active task/run/lease checks happen before invocation creation. Success/failure is recorded after the real executor and result validation. Unfinished calls are marked interrupted when a lease expires or the task closes/yields.
- The receipt projection queries the exact run with a maximum of 12 step records, then requires matching task/run/agent ownership, terminal state and timestamps inside the run window. It does not use a global recent-invocation window. Calls outside the trusted runtime path are not inferred from model invocations or generic traces.
- Node still has no separate verifier record in every workflow; the Risk Auditor's independent verification remains a separate acceptance gate, not implied by a succeeded tool call.

### Browser Agent OS

- Receipt correlation uses the local mission, task, run and agent records.
- The adapter can reference the separate artifact, checkpoint, tool-invocation, model-invocation, evidence and verification stores.
- A verifier must differ from the worker. Missing or mismatched source records are not promoted to successful verification.

### Entity Core

- The browser-local EntityState remains authoritative for Entity Core agent checkpoints, tool invocations and independent-verification records. These records are not copied into a shared mutable ledger or account-wide cloud database.
- Agent checkpoints have stable source-owned IDs and are correlated to the exact task, agent, step and execution run. When a concrete executionRunId is supplied, lookup returns only a checkpoint from that exact run; unknown, empty or whitespace-only run IDs return null rather than falling back across runs. The historical latest-checkpoint lookup remains available only to legacy callers that omit the run ID or pass null.
- A tool invocation is opened at the actual role-bound capability executor boundary after the Universal Agent Runtime has authorized the agent and validated its immutable dispatch binding. The record captures tool/contract identity, permission-key snapshot, start/end time, terminal status, safe error code and SHA-256 hashes; raw inputs, outputs and executor diagnostics are excluded.
- Risk Auditor source-provenance verification is separately persisted when the public-research or finance-news audit handler reviews Data Scout's corresponding collection step. The record binds reviewer, worker, step, evidence references and output hashes. It explicitly does **not** claim independent verification of the truth of publisher claims.
- For the supported instrument-specific Finance & News path, Quant Strategist returns a bounded allowlisted review projection. Risk Auditor separately persists a quantitative-output-integrity record against the exact Quant step, including instrument-resolution status, freshness/availability metadata, no-live-quote/no-raw-candle boundaries, historical-summary consistency and forecast abstention/distribution integrity. Raw prices/candles, source URLs, publisher excerpts, user query text and raw fundamentals values are excluded.
- A missing or failed Quant review is recorded as failed and causes the Risk Auditor step to return blocked, so the dependent Commander synthesis step does not execute. A passing review is disclosed to Commander and the finance report, with an explicit statement that underlying market and publisher claims remain unverified. The Quant receipt links the separate verification record.
- Entity Core now projects per-step receipts for multi-agent sessions when exact run/step/agent events and terminal tool records exist. Tool, checkpoint, model, evidence and verification references are included only when source correlation is established. A completed step receipt requires a trusted tool output hash; unsupported or ambiguous rows are not promoted to success.
- Older sessions without step-level orchestration records retain the conservative single-agent projection. Direct legacy capability code paths that bypass the plan-bound Universal Agent Runtime are not retroactively inferred as tool calls.
- This remains browser-local persistence. No cross-device memory/checkpoint durability or active hosted worker is implied.

## Autonomy-level assessment

| Level | Meaning | DarkFinMo assessment |
|---|---|---|
| L1 — Assisted employee | Research, planning, analysis and recommendations on request. | Present in several finance workflows, with runtime-specific limits. |
| L2 — Operational employee | Uses permitted tools, persists outcomes, verifies work and resumes bounded tasks. | Partially present. Some Node and Browser paths execute real tools; the six roles do not yet pass one complete cross-runtime acceptance suite. |
| L3 — Autonomous department | Coordinates recurring work, monitors outcomes and handles routine exceptions within approved boundaries. | Not released. Delegation and worker/scheduler code do not establish an active autonomous department. |
| L4 — Governed AI organization | Coordinates departments against long-running objectives and proposes resource/strategy changes under human authority. | Not released. |

## Acceptance gates for Phase 3A.2–3A.10

- [x] Six stable identities and canonical names agree in Node Agent OS, Browser Agent OS and Entity Core.
- [ ] For every enabled tool, owner, permission key, executor, input contract and data boundary agree with the runtime registry.
- [ ] Commander can delegate and inspect; it cannot bypass specialist permissions or Risk Auditor vetoes.
- [ ] Data Scout can collect source-backed evidence, and provenance/timestamps survive to the deliverable and receipt.
- [ ] Quant Strategist calculations are deterministic/reproducible from persisted inputs and distinguish scenarios from forecasts.
- [ ] Risk Auditor independently reviews another worker's artifact; self-review is rejected; verification records link to the receipt.
- [ ] UX Intelligence can execute only the UX/news tasks supported by the selected runtime's real tools; no telemetry/DOM access is inferred.
- [x] Evolution Agent remains advisory-only and cannot claim normal task execution, acquire tools, change permissions, edit code or deploy; Node, Browser and Entity Core profile tests preserve those limits.
- [x] Node Agent OS revalidates an agent's installed model assignment after acquiring its per-model inference lock; a queued request whose assignment changed fails before sending inference.
- [x] Browser Agent OS rechecks the specialist's assignment after local tool/checkpoint work and immediately before model inference; Commander planning also refreshes its assignment and loaded model before planning inference.
- [x] Entity Core's explicitly paired local companion inherits the Node Model Gateway assignment recheck.
- [x] Shared fail-closed routing contract validates registered local provider identity/kind/execution location and explicit no-cloud-fallback across Node Agent OS, Browser Agent OS and Entity Core provider routes; Node and Browser Agent OS validate the assigned model against installed/approved inventory at inference boundaries.
- [x] PR #264 adds an authenticated, advisory-only Node Agent OS model recommendation endpoint; recommendations do not change assignments, start inference, enable fallback or claim monetary cost measurements.
- [x] PR #265 validates the seven-case v2 readiness benchmark for all six identities. UX Intelligence is qualified only for owner-supplied observation review; Evolution Agent is qualified only for `learning.review`, with owner approval and rollback evidence and explicit proof that no code, permission or production changes were performed. Every recommendation requires a fresh complete seven-case benchmark and the requested role's critical cases plus the shared permission-boundary case to pass.
- [ ] Complete model selection by task complexity, provider health/capability, reliability and actual cost across Node, Browser Agent OS and Entity Core; no automatic cross-runtime failover is enabled.
- [x] PR #262 runs all six Entity Core role executors with isolated memory/workspace adapters, role-owned skills and task-scoped started/completed checkpoints. The Evolution Agent acceptance remains review/proposal-only.
- [ ] Complete live six-role task-to-tool-to-independent-verification-to-terminal-receipt acceptance across the supported runtimes; deterministic runtime fixtures are not substitutes for real business-adapter execution.
- [ ] A unified model-selection optimizer routes by task complexity, provider health, model capability, cost and reliability across all supported agent/runtime combinations; no automatic cross-runtime failover is enabled.
- [ ] Memory/workspace reads and writes remain agent-scoped, permissions are rechecked, and private records do not leak through handoffs.
- [ ] Every supported tool execution, checkpoint, evidence item and result is linked to the correct task/run/agent; unsupported references remain absent.
- [ ] A supplied executionRunId never resumes from another run's checkpoint; unknown/blank explicit run IDs fail closed, while legacy no-run-ID callers remain compatible.
- [x] A controlled Browser Agent OS workflow executes Data Scout source capture, Quant deterministic calculation, UX observation review and a separate Risk Auditor verification with correlated task/run/tool/checkpoint/model/artifact records. The acceptance uses an injected model and in-memory API adapter; it does not prove IndexedDB persistence or physical-browser recovery.
- [x] PR #237 repeats the Browser workflow against the production `BrowserAgentOSCore`, real Worker transport and source-owned IndexedDB stores in Chromium; six task/run records and their tool/model/checkpoint/artifact/evidence/verification/private-memory ownership survive page reload. The deterministic model is injected; this is not live WebLLM, remote-search, Android or cross-device acceptance.
- [x] PR #239 exercises all three source-owned task projections through the shared handoff validator; Node uses its real SQLite-backed core, Browser Agent OS and Entity Core use bounded read-only source adapters, runtime/task references remain distinct and private task inputs are excluded. This proves envelope interoperability, not cross-runtime task execution or authority transfer.
- [x] PR #241 derives a stable Entity Core source-task/Commander idempotency key, upgrades the Coordination Bus IndexedDB schema v1→v2 with a unique index, returns the existing message for identical retries, rejects changed-payload key reuse and prevents completed/rejected status reversal. Chromium acceptance verifies migration of a legacy v1 message, concurrent retries from two clients, Commander-only acceptance, mission linking and persistence/retry after reload.
- [ ] Distinct Risk Auditor verification is represented separately from worker completion and Commander/owner approval.
- [ ] Instrument-specific Quant output integrity review fails closed on missing/malformed review material and blocks Commander synthesis on review failure.
- [ ] The Quant review is treated as a structural guardrail only; material market/issuer claims still require fact-level evidence validation.
- [ ] Cancellation, bounded retries, stale-run fencing and restart/resume preserve only the last verified checkpoint.
- [ ] Candidate/production deployments, Android physical pairing and restricted worker activation have separate acceptance records.

## New executable preflight in this phase

`scripts/digital-workforce-acceptance-matrix.test.mjs` is included in the full `npm test` suite. It checks:

- the same six canonical IDs and role display names across all three registries;
- preservation of the Node UX Intelligence identity and disabled legacy telemetry tools;
- Commander coordination-only tool ownership;
- distinct Data Scout, Quant Strategist and Risk Auditor tool ownership and permission boundaries;
- runtime-specific UX Intelligence capability boundaries; and
- Evolution Agent's no-task/no-tool advisory-only restriction.

This preflight verifies registry consistency and authority declarations. It **does not** substitute for the full task-to-receipt acceptance flow above.

## Phase 3A.7 — representative Browser Agent OS task-to-verification acceptance

PR #235 adds an executable controlled workflow test in `scripts/browser-agent-execution-runtime.test.mjs`. It invokes the production `runBrowserAgentTask` function for four roles in one finance-only mission:

- Data Scout stores a user-supplied synthetic issuer excerpt with publication/event/retrieval timestamps and an unverified-source status.
- Quant Strategist runs the allowlisted deterministic percentage-change calculation on hypothetical inputs and retains the calculation reference.
- UX Intelligence reviews a bounded user-supplied 320px observation and preserves the no-DOM/no-telemetry boundary.
- Risk Auditor runs a distinct review task against Data Scout's completed artifact and calls the separate verifier route; it is not represented as a worker-completion artifact.

The test asserts the exact task/run/agent references across tool calls, checkpoints, model invocation metadata, evidence, calculations, artifacts and independent verification. It also asserts four distinct model calls, no failed tasks and that publisher claims remain unverified.

**Acceptance boundary:** this is a controlled integration test of the Browser execution function using an injected model kernel and in-memory API adapter. It is not a test of the real IndexedDB API implementation, Worker message channel, browser reload, cross-tab recovery, remote search, live model weights or physical Android. It does not complete the six-role or three-runtime acceptance matrix.

## Phase 3A.8 — real Browser Agent OS Worker and IndexedDB acceptance [MERGED]

**Merged PR:** #237, [Chromium Worker and IndexedDB task-recovery acceptance](https://github.com/mixmasti12-create/darkfinmo/pull/237)  
**Merge commit:** `c20fcddc64af9ee3d687a717958b33f80d2921ce`  
**Exact validated PR head:** `5c272d4de165b41d85d54c274dc3a087acd99261`

- Adds `.qa/agent-os-indexeddb-browser.mjs` to the CI browser acceptance path. It runs the production Browser Agent OS runtime in Chromium through the actual Worker boundary and `BrowserAgentOSCore` IndexedDB stores rather than the in-memory API adapter.
- Runs six finance-only task/run records across Data Scout, Quant Strategist, UX Intelligence and three separate Risk Auditor review tasks. It asserts six correlated checkpoints, tool-invocation records, model-invocation metadata records and artifacts; preserves evidence and deterministic calculation records; and checks three independent verifier results.
- Reloads the browser page, then verifies that tasks/runs, checkpoints, tool/model receipts, evidence, calculations, artifacts, Risk Auditor verifications, specialist model assignments and agent-private memories retain their exact mission/task/run/agent ownership.
- The test uses an injected deterministic model kernel and synthetic user-supplied source data. It proves the real browser storage/Worker boundary and persistence across reload; it does not prove production WebLLM model weights, remote public search/source fetching, factual verification of publisher claims, Commander planning, Evolution learning, cross-tab contention, Android physical recovery or cross-device cloud durability.
- The same PR corrects three mobile Entity Core text-contrast failures discovered by the separate browser-smoke workflow. The updated PR-head browser smoke and full CI passed. The isolated Agent OS Function package was built and published as a CI artifact only; no Function, worker, scheduler, Render service or production database was deployed or activated.

**Exact PR-head validation [PASSED]:**
- GitHub Actions PR run [47703581591](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47703581591) passed TypeScript, **1,348/1,348 tests**, production build, built-server/API smoke and full Playwright regression; the isolated Agent OS Function bundle/standalone-entry/artifact-publication job also passed.
- Dedicated browser-smoke run [47703581575](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47703581575) passed its local analysis, mobile accessibility, forecast, Stock Intelligence, Mission Control, Entity Core and authenticated workspace checks.
- Push CI run [47703576849](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47703576849) passed on the same exact head.

**Post-merge validation:** main CI and browser-smoke runs were triggered on merge commit `c20fcddc64af9ee3d687a717958b33f80d2921ce`; their final status is tracked separately from the exact PR-head result above.

## Phase 3A.9 — shared cross-runtime task handoff-envelope interoperability [MERGED]

**Merged PR:** #239, [Verify shared handoff interoperability](https://github.com/mixmasti12-create/darkfinmo/pull/239)  
**Merge commit:** `2684a7bb2603c83a1b4b230dc1d41d0bab70f4c7`  
**Exact validated PR head:** `6679d59f614c669941647820ce7bc35f56ead933`

- Extends `scripts/digital-workforce-acceptance-matrix.test.mjs`, already included in the full repository test command.
- Creates a finance-only mission and task through the real SQLite-backed Node Agent OS core and its read-only handoff projection.
- Projects bounded Browser Agent OS and Entity Core task fixtures through their respective read-only source adapters.
- Validates each task envelope against the same `shared/agent-handoff-contract.mjs` validator; checks the source runtime namespace and original task reference remain intact, all three task references remain distinct, and raw/private task inputs, objectives and output values are not exported.
- This is cross-runtime **metadata interoperability** only. Browser/Entity source rows are bounded fixtures; it does not transfer a task to another runtime, grant permissions, share private memory/workspaces, execute target-side tools or verify a complete cross-runtime deliverable lifecycle.

**Exact PR-head validation [PASSED]:**
- GitHub Actions PR run [47704705634](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47704705634) passed **1,349/1,349 tests**, TypeScript, production build, built-server/API smoke, full browser regression and isolated Agent OS Function bundle/standalone-entry/artifact publication.
- Push CI run [47704579861](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47704579861) passed the same test/build/browser suite.
- The Function bundle was published as a CI artifact only; no function, worker, scheduler or production service was deployed or activated.

**Post-merge validation:** main CI was triggered on merge commit `2684a7bb2603c83a1b4b230dc1d41d0bab70f4c7`; final post-merge status is tracked separately.

## Phase 3A.10a — durable idempotent Entity Core → Commander handoff [MERGED]

**Merged PR:** #241, [Make Entity Core handoffs idempotent](https://github.com/mixmasti12-create/darkfinmo/pull/241)  
**Merge commit:** `e0cfdf5dac60244ca79b229033cc1df7e92f5588`  
**Exact validated PR head:** `475a801ea762b0a5c5a5d0350df2debb0a67acba`

- `src/coordination-bus/protocol.mjs` advances the Coordination Bus schema to version 2. Entity Core → Agent OS `handoff` drafts with a source `entityTaskRef` derive a stable key scoped to the source task and addressed recipient; explicit caller-supplied keys are bounded.
- `src/coordination-bus/core.ts` adds a unique IndexedDB index for the key. An identical retry returns the existing message; reuse of that key with changed immutable message content fails closed. The unique index arbitrates concurrent-tab races.
- Completed and rejected messages become terminal: recipients cannot reverse a decision through a later status update. Existing addressed-recipient authorization and Commander-only mission linking remain in force.
- `scripts/coordination-bus.test.mjs` covers key stability/scope/bounds and the terminal-state invariant.
- `.qa/coordination-bus-idempotency-browser.mjs` and `.qa/coordination-bus-runtime-entry.ts` add real Chromium coverage. The browser test seeds a schema-v1 database, upgrades it to v2 without losing the old message, submits the same source handoff concurrently from two bus clients, checks one message is stored, rejects changed payload reuse, rejects acceptance by a non-Commander, accepts/links it as Commander, rejects terminal-state reversal, reloads and verifies the original decision and retry identity persist.
- **Boundary:** this makes the source-side Coordination Bus message retry-safe and keeps the decision immutable. It does not yet make the target mission creation and source message update one atomic cross-runtime transaction, implement generic target-side capability/model/permission revalidation, or provide correlated accepted/rejected/expired receipts in both runtime ledgers.

**Exact PR-head validation [PASSED]:**
- Push CI [47706477798](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47706477798) passed **1,351/1,351 tests**, TypeScript, production build, built-server/API smoke and full Chromium/Playwright regression. The new browser acceptance printed its explicit PASS result for v1→v2 migration, unique idempotency, concurrent retry, Commander-only acceptance and reload persistence.
- PR CI [47706482551](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47706482551) passed TypeScript, tests, build, server/API smoke, full browser regression and isolated Agent OS Function packaging/standalone-entry/artifact publication.
- Extended browser/auth workflow [47706482591](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47706482591) passed mobile/accessibility, analysis, forecast, Stock Intelligence, Mission Control, Entity Core and authenticated workspace/account-isolation checks.
- The Function package was published as a CI artifact only; no hosted Function, worker, scheduler, Render service or production database was deployed or activated.

**Post-merge validation:** main workflows were triggered on merge commit `e0cfdf5dac60244ca79b229033cc1df7e92f5588`; final post-merge status is tracked separately.

## Phase 3A.10b.1 — Browser Agent OS recipient-side task authorization [MERGED]

**Pull request:** [#244 — enforce recipient-side task authorization](https://github.com/mixmasti12-create/darkfinmo/pull/244)  
**Merge commit:** `11c016fccabf906e0e02b02a06b42dc90385e5d9`  
**Exact validated PR head:** `a1581e804087200c2dc5566b26d25c06d156c71a`

- `src/browser-agent-os/task-authorization.mjs` binds recipient identity and task type to an enabled Browser Agent OS tool contract, validates task input, and requires `tasks.execute`, `tools.execute`, the exact tool permission and, for evidence-producing research tools, `evidence.create`.
- Authorization is checked before Commander task assignment and specialist delegation, when tasks are claimed, when execution context is released, during Risk Auditor verification, and inside the active-run write transaction.
- The transactional write fence reads the agent row with the task and run, so permission removal before a write fails closed.
- Node regression coverage includes executable roles, tool bindings, malformed inputs, paused agents, missing base/tool/evidence permissions and the advisory-only Evolution boundary. Chromium/IndexedDB acceptance verifies rejected enqueue and claim after permission removal.
- **Security boundary:** these are application-level least-privilege checks over browser-local state. They are not a server-side security boundary against an owner who can directly edit their browser profile's IndexedDB.
- **Exact-head validation:** GitHub CI [47708929899](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47708929899), browser-smoke [47708929911](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47708929911), and CircleCI passed.
- **Post-merge validation:** main CI [47709317422](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47709317422), browser smoke [47709317499](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47709317499), and CircleCI passed on merge commit `11c016fccabf906e0e02b02a06b42dc90385e5d9`.
- No scheduler or automatic worker was enabled; tasks remain user-triggered. No live trading, credential access, security-policy modification, production deployment or trading capability was added.

## Phase 3A.10b.2 — serialize Entity Core maintenance snapshot writes [MERGED]

**Pull request:** [#245 — serialize maintenance snapshot writes across tabs](https://github.com/mixmasti12-create/darkfinmo/pull/245)  
**Merge commit:** `035d98a0cc91a3d31be8fa1e2ba581e568168a24`  
**Exact validated PR head:** `d3208d8a4af832f61d1e695057958f71981a6514`

- The canonical account-task outbox reconciliation now holds the same origin-scoped Entity Core profile Web Lock from the latest snapshot reload through canonical reconciliation and local persistence.
- The shared lock helper distinguishes fail-fast foreground task acquisition from queued maintenance acquisition. Foreground tasks remain fail-fast when another tab owns the profile lane; bounded maintenance waits for the active owner to release it.
- Startup performs read-only hydration for rendering, then queues behind the profile lock and reloads the latest snapshot before interruption recovery or mission reconciliation.
- Deterministic unit coverage and the two-tab Chromium acceptance prove that a competing foreground task is rejected while maintenance remains queued until the active tab releases the lock.
- **Boundary:** this is browser-profile coordination only. It does not create cross-device locking; the authenticated canonical account task ledger remains the separate server-side task claim authority. Cross-device recovery and generic target-runtime task dispatch remain open.
- **Exact PR-head validation:** GitHub CI [47710811229](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47710811229), extended browser smoke [47710811231](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47710811231), and CircleCI passed.
- **Post-merge validation:** main CI [47711142181](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47711142181), extended browser smoke [47711142168](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47711142168), CircleCI, and the isolated Agent OS Function packaging/standalone-entry artifact job all passed. The Function was packaged as a build artifact only; it was not deployed or activated.
- No database migration, Render change/deployment, worker or scheduler activation, credential access, trading authority or paid service was introduced.

## Phase 3A.10b.3 — Browser Agent OS execution receipt correlation [MERGED]

**Pull request:** [#246 — correlate Browser Agent OS execution receipts](https://github.com/mixmasti12-create/darkfinmo/pull/246)  
**Merge commit:** `f0e72529783f0b0294de3a8e802bc7a3b4250e0b`  
**Exact validated PR head:** `951470b5c8590c952aff099f03937d28b0e57c34`

- Entity Core now performs a read-only, metadata-only join across the accepted source task, Coordination Bus handoff, Browser Agent OS finance mission, projected target tasks and terminal execution receipts.
- Correlation requires exact source Entity Core task ID, Coordination Bus message ID and target mission origin, plus target task/run/receipt references that satisfy the shared contracts. Target receipts must match the assigned executable finance specialist.
- Only bounded identifiers, execution outcome, timestamps, Risk Auditor integrity-review state, SHA-256 result hash and result artifact reference are persisted on the source task. Raw task inputs/outputs, objectives, private memory, workspaces, artifacts, prompts and model responses remain in their owning runtime.
- Partial target task/receipt projections are marked partial. A mismatched or unavailable projection does not get promoted to correlated receipts; basic linked mission progress remains available.
- The source Entity Core task remains delegated. A target runtime receipt does not itself complete the original source request.
- **Exact PR-head validation:** GitHub CI [47713262255](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47713262255), browser smoke/account isolation [47713262119](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47713262119), Android shell-security/debug APK [47713262117](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47713262117), and CircleCI passed.
- **Post-merge validation:** main CI [47713513787](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47713513787), browser smoke [47713513806](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47713513806), Android companion [47713513761](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47713513761) and CircleCI were triggered; post-merge results were pending at the time of this checkpoint update.
- The Android debug APK was built and uploaded as a CI artifact only; it was not installed on a physical device. No production deployment, Render/Neon/database migration, background worker activation, permission expansion or trading capability was added.

## Validation baseline

PR #216 was merged as `a592cb15a078e990f9f54ce4d19c08c2c9eec703`. Exact PR-head and post-merge validation passed: 1,319/1,319 repository tests, TypeScript, production build, built-server/API smoke, full browser regression, extended browser/account-isolation acceptance, CircleCI, and isolated Agent OS Function bundle/standalone-entry test plus artifact publication. The Function artifact was not deployed or activated.

PR #217 was merged as `8c4a0786062ac6d691210235626fbbbb613219a9`; its post-merge validation passed 1,326/1,326 tests, TypeScript, production build, built-server/API smoke, browser regression, Android Companion and CircleCI.

PR #218 was merged as `f29a654534c3e73770d7ce5bbeb8811711dd1fff` from exact validated PR head `3f01d99db4d5cff10ae5f5e1dff02133183bb318`. The PR-head workflows passed 1,329/1,329 tests, TypeScript, production build, built-server/API smoke, full browser regression, CircleCI, and isolated Agent OS Function bundle/standalone-entry/artifact publication. Post-merge main CI passed the same 1,329-test suite, TypeScript, production build, server/API smoke and browser regression on rerun; post-merge CircleCI and Function packaging also passed. The first post-merge browser attempt exposed three mobile color-contrast assertions; a rerun passed without code changes, so this remains a monitor item rather than a claimed accessibility fix. No worker, Neon Function, scheduler, Render service or production database was deployed or activated.

PR #223 was merged as `9d6091034ab49d4e66c64a5ccac39b7951630fb4` from exact validated head `522ab24a219186aa9da571c710807f45ccc09ca3`. The exact-head GitHub Actions push run passed on retry (run [47686645362](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47686645362), attempt 2), including TypeScript, **1,331/1,331 tests**, production build, built-server/API smoke and the full browser regression including interrupted-task recovery. The PR GitHub Actions run [47686650344](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47686650344) and the extended browser/auth run [47686650312](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47686650312) passed; CircleCI `ci/circleci: verify` passed on the exact head. The isolated Agent OS Function bundle/standalone-entry packaging job passed in the PR workflow and did not deploy or activate a Function. Post-merge GitHub Actions passed on merge commit `9d6091034ab49d4e66c64a5ccac39b7951630fb4`: full CI run [47687114396](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47687114396) passed TypeScript, 1,331/1,331 tests, production build, built-server/API smoke, full Playwright regression and isolated Agent OS Function bundle/standalone-entry/artifact publication; browser/auth run [47687114297](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47687114297) and CircleCI `ci/circleci: verify` passed. The Function package was published as an artifact only; no Neon Function, worker, scheduler, Render service, production DB migration, secret/permission change or trading path was deployed or activated.

PR #228 was merged as `9f677132aeff215b58d6b88b374aadb5722c5237` from exact validated head `36144687f135417b0a941b65b984349a06b13bd7`. Exact-head GitHub Actions push run [47689880241](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47689880241) and PR run [47689886539](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47689886539) passed 1,343/1,343 repository tests, TypeScript, production build, built-server/API smoke and full Playwright regression. Extended browser/auth run [47689886605](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47689886605), Android Companion [47689886531](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47689886531), and CircleCI `ci/circleci: verify` passed on the exact head. The isolated Agent OS Function bundle/standalone-entry/artifact publication job passed on the PR workflow; it did not deploy or activate a Function.

Post-merge on `9f677132aeff215b58d6b88b374aadb5722c5237`, GitHub full CI [47690218304](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47690218304) passed 1,343/1,343 tests, TypeScript, production build, built-server/API smoke and full Playwright regression. Extended browser/auth [47690218379](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47690218379), Android Companion [47690218368](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47690218368), and CircleCI passed. The post-merge isolated Agent OS Function bundle/standalone-entry/artifact publication job also passed. The Function was packaged and published as an artifact only; it was not deployed or activated. No worker, scheduler, Neon Function, Render service, production database migration, secret/permission change or trading path was activated.

PR #230 was merged as `86ba8fd34aa0a0a7cdadfd71b7182f1faaa91c9f` from exact validated head `a3ffeb4a8f02decee9745150b7c6b20c06b59589`. It makes a concrete Entity Core `executionRunId` a strict checkpoint-isolation boundary: only a checkpoint from that exact run is returned, and unknown, empty or whitespace-only IDs return null. Legacy callers that omit the run ID or pass null retain the historical latest-checkpoint lookup. Exact-head push [47691741651](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47691741651) and PR [47691759405](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47691759405) passed **1,344/1,344 tests**, TypeScript, production build, built-server/API smoke and full Playwright regression. The PR run passed on attempt 2 after its first attempt timed out waiting for the interrupted-task recovery panel; the exact-head push run passed the full browser regression. Extended browser/auth [47691759389](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47691759389) and CircleCI passed. The PR workflow's isolated Agent OS Function bundle/standalone-entry/artifact publication also passed; no Function was deployed or activated.

**Post-merge acceptance [PASSED on `86ba8fd34aa0a0a7cdadfd71b7182f1faaa91c9f`]:**
- GitHub Actions full CI [47692369715](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47692369715) passed TypeScript, **1,344/1,344 tests**, production build, built-server/API smoke and full Playwright browser regression.
- Extended browser/auth [47692369765](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47692369765) and CircleCI `ci/circleci: verify` passed on the merge commit.
- The isolated Agent OS Function bundle/standalone-entry/artifact publication job also passed. The Function was packaged and published as a build artifact only; no Neon Function, Render service, worker or scheduler was deployed or activated.



PR #233 was merged as `a4915bc86f0ebe676660227e9dd1117a47be6f14` from exact validated head `dfc6aadd09bfb61aace1bb30150045f75bebc0f9`. It closes a stale model-assignment window at inference start: Node Agent OS rechecks the assignment after acquiring the per-model inference lock; Browser Agent OS refreshes specialist and Commander assignments immediately before inference; the explicitly paired Entity Core local companion inherits the Node gateway guard. Added regressions hold one Node inference while reassigning the queued agent, complete a real user-supplied Browser Data Scout capture before reassigning its model, and change Commander assignment before planning inference. All assert the stale-model generation is not started and no successful model-invocation record is produced. Exact-head push [47693890504](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47693890504) passed **1,347/1,347 tests**, TypeScript, production build, built-server/API smoke and full Playwright regression. PR workflow [47693985536](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47693985536), extended browser/auth [47693985611](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47693985611), and CircleCI passed. The isolated Agent OS Function bundle/standalone-entry/artifact publication passed on the PR workflow; no Function was deployed or activated. This does not establish a unified cross-runtime routing or fallback policy.

**Post-merge acceptance [PASSED on `a4915bc86f0ebe676660227e9dd1117a47be6f14`]:**
- GitHub Actions full CI [47694351997](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47694351997) passed TypeScript, **1,347/1,347 tests**, production build, built-server/API smoke and full Playwright browser regression.
- Extended browser/auth [47694351975](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47694351975) and CircleCI `ci/circleci: verify` passed on the merge commit.
- The isolated Agent OS Function bundle/standalone-entry/artifact publication job passed. The Function was packaged and published as a build artifact only; no Neon Function, Render service, worker or scheduler was deployed or activated.

## Phase 3A.10b.4 — exact Entity Core origin lineage on target specialist tasks [MERGED]

**PR:** [#247](https://github.com/mixmasti12-create/darkfinmo/pull/247)  
**Merge commit:** `f2f904f59ff7f6e70b685dd972e0cf9fb5b97e57`  
**Validated head:** `566ee3091ca70d3073aa00b60ec13af7d67cf293`

- The shared task-handoff contract supports a bounded `originRef` with the exact Entity Core task reference and opaque Coordination Bus message ID that authorised the linked finance mission.
- Browser Agent OS copies that pair onto Commander-queued specialist tasks and bounded delegated child tasks. It does not copy the source objective, private payload, source evidence, memory, workspace, prompts or model responses.
- The read-only handoff projection exposes only those identifiers. Entity Core receipt correlation credits a target task only when its origin matches the exact source task and accepted coordination message.
- Legacy target tasks without the metadata are not falsely counted as correlated; coverage becomes partial. A mismatched origin fails closed.
- **Boundary:** this is lineage and accountability plumbing, not dispatch or autonomy. Target Agent OS remains authoritative for task permissions, model assignment, claims, runs, checkpoints and verification. No worker was activated.
- Regression coverage includes shared-contract validation, target projections, primary/delegated-task origin inheritance and source-receipt correlation.

**Exact-head / PR validation:** GitHub CI [47714642088](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47714642088) passed (TypeScript, 1,366 tests, production build, server smoke and full Playwright); extended browser/account-isolation [47714900586](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47714900586) passed; CircleCI passed.

**Post-merge validation on `main`:** GitHub CI [47715248374](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47715248374) passed on retry attempt 2, including all 1,366 tests, production build, server smoke and full Playwright; extended browser/account-isolation [47715248356](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47715248356) passed; CircleCI passed. The isolated Agent OS Function bundle and standalone entry-point check passed and was published as a build artifact only.

**Post-merge test note:** the first main CI attempt had one 15-second Playwright timeout waiting for the existing `Interrupted task recovery` panel in `.qa/entity-core-chat-browser.mjs`. The exact same merge commit passed when only the failed job was rerun; no source change was required. Treat the first attempt as a non-reproducible browser-test timing failure, not as a product regression.

## Phase 3A.10b.5 — approval-bound foreground specialist dispatch [MERGED]

**PR:** [#249](https://github.com/mixmasti12-create/darkfinmo/pull/249)  
**Merge commit:** `3421416971595e19a056ba824d5b78ee3a2a4be1`  
**Validated PR head:** `73413e5bb86eff902645675f52f8ce85399bd192`

- The shared Browser Agent OS specialist execution path requires one valid mission ID and reloads the target mission from the Agent OS ledger before claiming work.
- For an Entity Core-origin mission, the exact Coordination Bus handoff must be terminally accepted (`completed`) and match the source Entity Core identity, Commander recipient, handoff type, message ID, source task ID and target mission reference.
- The target mission must remain `finance_only`. Its queued, running and waiting-for-children tasks must retain the exact same source task/message pair. Missing, mismatched, rejected, unaccepted or unavailable approval data fails closed before `/runtime/claim-next`.
- Commander-created finance missions without a cross-runtime source handoff retain their existing specialist path.
- The gate is in the common specialist execution entry, so manual foreground dispatch and the optional site-open coordinator cannot bypass it. It does not create tasks, accept a handoff, auto-approve work or activate a worker.
- Regression tests cover exact accepted handoffs, unaccepted/read status, message/source/mission mismatches, task-origin mismatches, queued/running/waiting-parent records and Commander-created mission compatibility.
- **Not delivered by this phase:** idempotent accepted/rejected/expired dispatch outcome receipts, durable dispatch checkpoints/restart recovery, a single user-facing Entity Core-to-specialist-to-Risk Auditor journey, or six-role cross-runtime operational acceptance.

**Exact-head / PR validation:** GitHub CI [47717223642](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47717223642) passed (TypeScript, 1,369 tests, production build, server smoke and full Playwright); extended browser/account-isolation [47717148097](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47717148097) passed; CircleCI passed. PR-triggered GitHub CI [47717454975](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47717454975), extended browser/account-isolation [47717454915](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47717454915) and CircleCI all passed. The isolated Agent OS Function bundle/standalone entry-point check passed and was published as a build artifact only.

**Post-merge validation on `main`:** GitHub CI [47717781236](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47717781236) passed (TypeScript, 1,369 tests, production build, built-server/API smoke and full Playwright); extended browser/account-isolation [47717781168](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47717781168) passed, including Mission Control/Entity Core and mock-auth account isolation; CircleCI passed. The optional isolated Agent OS Function bundle and standalone entry-point check also passed and was published as a build artifact only—not deployed or activated.

**Operating rule:** an agent is not accepted as operational because it can describe a job, has a registered skill, or appears in a UI. Acceptance requires evidence that it executed permitted work, verified the result and produced a source-owned receipt.

## Phase 3A.10b.6 — idempotent dispatch outcomes and durable recovery [MERGED — ACCEPTED]

**PR #251 [MERGED]:** [Durable cross-runtime dispatch outcomes and recovery](https://github.com/mixmasti12-create/darkfinmo/pull/251)  
**Merge commit:** `23c640d5081a7961221d58f558897c561e7a3685`  
**Validated PR head:** `ec9eb27f60e344c405aafc8c478b56acbbd21c8c`

- Coordination Bus schema v3 now writes one source-owned terminal dispatch receipt for an Entity Core → Commander finance handoff. Accepted, rejected and expired outcomes are immutable and idempotent, and the receipt is linked to the exact source task, source message and target mission (when accepted).
- Entity Core → Commander handoffs receive a seven-day expiry timestamp. Expiry is explicitly recorded by Commander after the deadline; it is not a scheduled background job.
- Browser Agent OS schema v7 adds a unique target-owned dispatch checkpoint. A target mission and its initial `target_mission_committed` checkpoint commit in the same Browser Agent OS IndexedDB transaction.
- Before target checkpoint reconciliation, Browser Agent OS independently reads the receipt from the separate source Coordination Bus ledger and verifies the exact source task, source message, source/target runtime, Commander recipient, outcome and target mission. A fabricated receipt-shaped caller payload without a source-owned receipt fails closed.
- Terminal target checkpoints cannot be rewritten. Duplicate same-outcome reconciliation is idempotent. The recovery path covers mission commit before source acknowledgement and source receipt commit before target checkpoint reconciliation without claiming a cross-database atomic transaction.
- The Mission Control coordination panel exposes acceptance recovery, explicit rejection, expiry after the deadline and receipt-to-checkpoint synchronization. Entity Core closes rejected and expired source approval tasks instead of leaving them in `waiting-for-approval`.
- Chromium acceptance uses the production Coordination Bus core and Browser Agent OS Worker against separate IndexedDB ledgers. It reloads between saga stages, checks accepted/rejected/expired receipts, rejects a fabricated source receipt, and verifies exact source task/message/mission/receipt lineage, duplicate prevention and recovery history.
- A second source-origin finance mission exercises Data Scout, Quant Strategist, UX Intelligence and three distinct Risk Auditor reviews. All six target tasks must retain the exact source task/message pair.
- **Acceptance boundary:** the browser source capture and model output remain synthetic/unverified; the model kernel is deterministic test infrastructure. This proves governed dispatch, receipt correlation, recovery and bounded execution mechanics—not live public-source research, factual publisher verification, production WebLLM quality, forecast accuracy, or the Mission Control click path as one complete user journey.
- **Governance boundary:** Entity Core and Browser Agent OS retain separate authoritative stores. Work remains foreground/manual and human-approved. No autonomous worker, recurring scheduler, private-memory transfer, real/paper trading, production deployment, production database migration, credential change or permission expansion was introduced.

**Exact PR-head validation [PASSED]:**
- Full GitHub CI push [47725407212](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47725407212) and PR [47725412570](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47725412570) passed TypeScript, **1,371/1,371 tests**, production build, built-server/API smoke and full Playwright/Chromium regression.
- Extended browser/auth/account-isolation [47725412629](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47725412629) passed.
- CircleCI `ci/circleci: verify` passed on the exact head.
- The isolated Agent OS Function bundle and standalone entry-point check passed. It was published as a build artifact only, not deployed or activated.

**Post-merge validation on `main` [PASSED]:**
- Main CI [47725760487](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47725760487) passed TypeScript, **1,371/1,371 tests**, production build, built-server/API smoke and the complete Playwright/Chromium regression.
- Post-merge extended browser/auth/account-isolation [47725760481](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47725760481) passed.
- Post-merge CircleCI `ci/circleci: verify` passed.
- The isolated Agent OS Function bundle and standalone entry-point check passed and was published to the dedicated build-artifact branch. No Neon Function, Render service, worker or scheduler was deployed or activated.

**Operating rule:** an agent is accepted as operational only for a demonstrated task path where it executes authorised work, verifies the result and emits a durable, correctly correlated receipt. Identity, registered skills, prompts and UI presence alone do not qualify.


## Phase 3A.10b.7 — execution receipts, UX employee capability and commissioning / workforce observability [MERGED — PR-HEAD VALIDATED]

### PR #252 — Entity Core terminal execution receipt correlation

**Merge commit:** `8f80c76e3890349587de4787954bc5639a30a43a`  
**Validated PR head:** `9669c72d60b01f0c06320953c34f9fdf97ae17d5`

- Corrects the incomplete-receipt regression fixture without weakening the shared receipt envelope. A completed receipt remains contract-valid by carrying a deliverable reference when a SHA-256 result hash is intentionally absent; a pending Risk verification remains pending rather than pretending to be a passed independent review.
- Entity Core closeout continues to require its stronger terminal evidence: a target result hash and independently passed Risk Auditor verification with reviewer identity, verification reference and timestamp.
- Exact PR-head GitHub CI [47788950691](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47788950691) and CircleCI passed; the browser smoke suite also passed.
- Post-merge main CI [47789493450](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47789493450) and browser smoke [47789493554](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47789493554) passed.

### PR #255 — bounded employee execution-outcome report

**Merge commit:** `877f88adf97b81b576c102d958a95318395c0af1`  
**Validated PR head:** `2194d187527033b7c620b5e61f568a8443c3ce4b`

- Adds authenticated read-only `GET /performance` and optional per-agent filtering. It summarizes actual Node Agent OS task states, independent-verification coverage/pass ratio, run counts/durations and tool-invocation outcomes.
- Explicitly uses a bounded recent sample (100 missions, up to 500 sampled tasks per agent, 200 runs and 200 tool invocations per agent); it does not label these as all-time totals. Ratios are null when their denominator is zero.
- The response excludes mission objectives, task inputs/outputs, private memory, prompts and raw tool payloads. Operational indicators are not employee-equivalent evaluations, model-quality measures or financial-performance claims.
- Exact PR-head GitHub CI [47790262025](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47790262025), Android Companion [47790262157](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47790262157) and CircleCI passed before merge.
- The first post-merge CI attempt [47790868455](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47790868455) was cancelled during subsequent main-branch activity; the post-merge Android run [47790868325](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47790868325) passed. The later main-head validation after PR #253 is the remaining consolidated post-merge gate.

### PR #254 — Model Centre Digital Workforce readiness benchmark

**Merge commit:** `b77414cda489c32a8eec6df4c2e7440bf5236d4f`  
**Validated PR head:** `57eb51f1e7ed11cdd04d4f2ce02e94bb847e44f3`

- Extends the local Model Centre's structured commissioning suite with a forecast-restraint case (request source-backed inputs or abstain; no invented current market data/probabilities) and a separation-of-duties case (Data Scout cannot self-verify; Risk Auditor is the independent reviewer).
- The five-case synthetic suite is named `darkfinmo-digital-workforce-readiness-v1`. Passing is narrow instruction/contract compliance only; it does not establish factual accuracy, market-data verification, forecast calibration, profitability, live tool execution or suitability for every role.
- Exact PR-head GitHub CI [47789645948](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47789645948) and CircleCI passed. Post-merge main CI [47790913665](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47790913665) also passed.

### PR #253 — UX Intelligence evidence-backed first-party UX observation review

**Merge commit:** `e08efcc790a760ba23485a5c265514c07a419020`  
**Validated PR head:** `374e078f3668131d74ea3d791e119d971b2f4cb5`

- Registers `ux.observation.review` with a dedicated `ux.observations.readonly` permission, bounded observations and a fixed first-party finance-product checklist covering task clarity, accessibility, mobile layout, error recovery, privacy, evidence disclosure, performance and navigation.
- Binds it only to UX Intelligence. It accepts owner-supplied observations, persists timestamped `user_feedback` evidence and labels findings `needs_reproduction`; it does not inspect live DOM/pages, telemetry or customer records and does not claim independent verification.
- Retains the legacy UX telemetry and feedback tools as disabled. Runtime prompt construction scopes UX tools/contracts to the assigned task family (news research vs UX audit), keeping model context bounded without raising the Model Centre input limit.
- Exact PR-head GitHub CI [47790728693](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47790728693) and CircleCI passed. The full integration test now exercises both existing news triage and the new UX observation tool within the four-specialist local mission.

### Consolidated main-head validation and boundaries

The latest main commit at this checkpoint is `e08efcc790a760ba23485a5c265514c07a419020`. Post-merge GitHub Actions for this exact main head had not yet been reported when this note was written; treat consolidated post-merge CI, build, built-server smoke, full browser regression and any Android workflow as **pending**, not passed. PR-head validation is recorded separately above.

No production deployment, Render/Neon migration, background worker or scheduler activation, secret/credential change, permission escalation, paid model API, live real-money trading or paper-trading path was introduced by these four changes.


## Phase 3A.10b.8 — Entity Core → Commander → specialist terminal execution receipt reconciliation [MERGED — PR-HEAD AND POST-MERGE VALIDATED]

**PR #257:** [Reconcile verified Finance handoffs with terminal receipts](https://github.com/mixmasti12-create/darkfinmo/pull/257)  
**Merge commit:** `f4a94b9caff35f6bd6a5d40ec576a3c1b7f90284`  
**Exact validated PR head:** `6d5283cc1815a683389a631bcb86fe014198d813`

- Finance & News intake now includes the exact Entity Core `entityTaskRef` in the Coordination Bus handoff, stores the returned message ID on the source task and places the user request on the first line so Commander mission intake preserves the user's actual objective.
- Entity Core outbox exposes an explicit reconciliation action after the Commander accepted dispatch receipt exists. It reads the exact Browser Agent OS mission and read-only target handoff projection; it does not dispatch or run a specialist.
- Reconciliation requires exact source task, accepted message, source-owned dispatch receipt and target mission lineage. The target remains `finance_only`; foreign task/receipt rows are excluded.
- A terminal Entity Core receipt is produced only when the target task set is complete with no failed/blocked/cancelled tasks, every target task has a valid execution receipt with a SHA-256 result hash, every specialist's latest receipt has independent Risk Auditor verification (`passed`, distinct reviewer, verification reference and timestamp), all required Risk review work is complete, and there is no open critical Risk veto.
- Browser Agent OS currently leaves its mission aggregate status as `running` after individual tasks complete. Reconciliation therefore accepts `running` or `completed` only when the full target task set is terminal and verified; blocked or other ineligible mission states cannot close out.
- Risk veto projections now retain an exact mission reference. Mission-wide vetoes from another mission are excluded; legacy mission-wide vetoes without mission identity and skipped receipts whose opaque source reference may be a run ID are preserved as incomplete coverage. These cases cannot be filtered away to create a false terminal closeout.
- The receipt is deterministic and repeat-safe. If a terminal receipt is already persisted, a later incomplete/blocked snapshot cannot replace or downgrade it. Entity Core browser persistence is protected by the existing task execution lock to serialize same-task reconciliation across tabs.
- Only bounded metadata, receipt references, evidence/verification IDs and hashes are persisted in the Entity Core source task. Target artifact content, prompts, private memory, workspaces and raw task payloads remain in the Browser Agent OS ledger. The three runtime ledgers remain separate; this workflow does not claim a cross-store atomic transaction.

**Exact PR-head validation [PASSED on `6d5283cc1815a683389a631bcb86fe014198d813`]:**
- Full GitHub CI [47794895520](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47794895520) passed TypeScript, the complete repository tests, production build, built-server/API smoke, full Playwright regression and the isolated Agent OS Function bundle/standalone-entry check. The Function was published as an artifact only.
- Dedicated browser/auth/account-isolation [47794895411](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47794895411) passed, including Mission Control and Entity Core acceptance, mobile/accessibility and sign-in/persistence/sign-out/account isolation.
- Android Companion [47794895394](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47794895394) and CircleCI `ci/circleci: verify` passed.

**Post-merge validation on `main` [PASSED on `f4a94b9caff35f6bd6a5d40ec576a3c1b7f90284`]:**
- Main GitHub CI [47795312127](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47795312127) passed TypeScript, full repository tests, production build, built-server/API smoke, full Playwright browser regression and the isolated Agent OS Function bundle/standalone-entry check. The Function package was published to its dedicated build-artifact branch only.
- Post-merge browser/product/auth/account-isolation [47795312068](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47795312068) passed, including Mission Control and Entity Core acceptance, sign-up/sign-in persistence, sign-out/account isolation, mobile and accessibility coverage.
- Post-merge Android Companion [47795312103](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47795312103) passed the native-shell and debug APK build.
- CircleCI `ci/circleci: verify` passed on the merge commit: [workflow/job](https://app.circleci.com/workflow/e80d80a8-31cd-4a7b-b5fe-139081f1bf42/job/6bd9b65d-742b-4338-893a-a4f1193f9a48).

**Boundary:** this completes a source-owned, user-initiated closeout/reconciliation path. Commander acceptance remains explicit, specialist execution remains foreground/manual, Risk review remains independent, and no scheduler/worker, production Render/Neon service, database migration, paid provider, credential change, permission expansion or real/paper trading capability was activated.
