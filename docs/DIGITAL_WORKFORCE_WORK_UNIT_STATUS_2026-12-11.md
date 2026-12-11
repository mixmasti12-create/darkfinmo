# DarkFinMo Digital Workforce — Work-unit status register

**Checkpoint:** 11 December 2026 — after PRs #588–#591  
**Verified implementation main commit:** `1bcaab3a85cc0c6692c839365c047540d6a11e84`  
**Purpose:** distinguish registered responsibility from operationally accepted work. This register is subordinate to the shared Business Capability Layer (BCL), the main acceptance matrix and the Digital Workforce Charter.

## How to read this register

A BCL assignment means exactly one role is accountable for a runtime work unit. It does not grant a tool, model, permission or execution authority. The maturity labels below apply to the specific work unit and scope described, not to the employee identity as a whole.

- **Selected workflow accepted:** a bounded end-to-end path has a persisted result and a task-appropriate verification or receipt.
- **Partial / limited:** the executor or capability exists and has tests or a narrow demonstration, but the full operational path is not established for the whole work-unit family.
- **Advisory / owner-controlled:** the work is a recommendation, owner-initiated action or read-only assistance; it is not autonomous specialist execution.
- **Not commissioned:** identity/assignment exists, but the required L2 execution and independent outcome evidence have not been accepted.

Synthetic fixtures, integrity receipts and deterministic tests are not represented as real-world factual accuracy or model-quality evidence.

## Latest integrated acceptance — 11 December 2026 (PRs #588–#591)

**Main commit:** `1bcaab3a85cc0c6692c839365c047540d6a11e84`. PR #591 is merged. Exact PR-head DarkFinMo CI passed typecheck, the complete test suite, production build, built-server/API smoke and full browser regression; CircleCI passed. Post-merge DarkFinMo CI `48823508074`, CircleCI and GitLab backup mirror `48823508302` also passed. Render deployment `dep-dce26jqvcj2c73cql0k0` is live on this exact commit as of 16:24:28 UTC. Service remains Free / Singapore / one instance / checks-pass auto-deploy.

- **PR #588 — Entity Core complex Quant execution:** adds the five-case synthetic complex Quant task route, an exact account/task/run/model-attested artifact, a separate Risk Auditor verification and a private Entity Core receipt. It verifies synthetic calculation/artifact integrity, not real market accuracy or forecast quality.
- **PR #589 — Model Centre v4 complex gate:** requires a fresh exact-profile complex benchmark receipt with its same-runtime Risk review and at least five distinct settled complex tasks before a complex recommendation can qualify. The five-task reliability/latency cohort is a real-task gate; synthetic benchmark cases do not count toward it.
- **PR #590 — Browser Agent OS v4 complex receipt projection:** consumes only Browser-owned complex receipts with exact suite, model digest, task/run/invocation lineage and independent Risk review. Browser, Node and Entity Core receipt stores remain separate.
- **PR #591 — Entity Core Finance & News / Evolution integration regression:** exercises the production dispatch-plan builder for an instrument-specific report: Data Scout research → source Risk → Quant analysis → Quant Risk → Commander synthesis → UX Intelligence report review → final Risk report audit → Commander publication. It then invokes Evolution separately on the terminal task and checks same-task/trace/checkpoint references, a distinct Risk review of proposals, BCL ownership and the Commander-human-approval boundary. Evolution remains out of the ordinary specialist dispatch graph.

**Acceptance limitation:** PR #591 uses synthetic task/checkpoint/trace records and a deterministic fake Model Centre. It proves the orchestration and governance contracts are connected; it does not claim that a real owner session has run all six employees using a loaded browser-local model and real permitted sources. The live six-employee acceptance remains pending until an owner-initiated real mission produces persisted artifacts/invocations, independent Risk receipts, the UX review and the separate terminal Evolution review on the same task lineage.

**Production boundary:** Render deployment `dep-dce26jqvcj2c73cql0k0` is live on `1bcaab3a85cc0c6692c839365c047540d6a11e84`. PR #591 changes regression tests only and adds no runtime capability or permission.

## Node Agent OS

| Accountable role | BCL work units | Current acceptance |
|---|---|---|
| Commander | `mission_planning`, `mission_closeout_review` | **Selected workflow accepted.** Bounded mission planning/delegation and invocation-bound closeout measurement exist (#451, #510, #512). Commander remains the coordinator; the specialist tasks execute under their own identities. This is not autonomous department management. |
| Data Scout | `finance_research` | **Selected workflow accepted.** Real permitted source collection is accepted in the Node Data Scout → Risk → Quant → Risk path (#485). Search discovery and some qualification inputs remain deterministic fixtures; source integrity does not prove claim truth. |
| Quant Strategist | `finance_calculation`, `scenario_analysis`, `quantitative_review` | **Partial.** The deterministic `scenario_analysis` path is accepted in #485. PR #547 adds a five-case synthetic standard `finance_calculation` runner and independent Risk replay; PR #551 lets Node v4 consume an exact fresh qualified receipt. This does not establish live market-data analysis, forecasting quality or investment skill, and no physical model was run in this audit. Browser and Entity Core have suite definitions but no accepted runtime-specific standard runner/receipt path yet. |
| Risk Auditor | `risk_review` | **Selected workflow accepted.** Invocation-bound independent verification is accepted in the Node source and Quant path (#485), and in the staged UX/Data Scout news path (#524/#529). Receipt integrity is not factual truth. |
| UX Intelligence | `news_research`, `ux_audit`, `ux_observation_review`, `first_party_experience_review` | **Partial.** `news_research` is accepted for the staged Data Scout → Risk → UX sequence (#524/#529). Other UX observation/audit work units have narrower first-party scope and must be qualified separately; they do not imply site-wide telemetry or customer-data access. |
| Evolution Agent | `learning-review` | **Advisory / owner-controlled.** Can review eligible outcomes and propose bounded improvements; it has no normal task-execution tool authority. Doctrine remains inactive until independent review and owner approval. |

## Browser Agent OS

| Accountable role | BCL work units | Current acceptance |
|---|---|---|
| Commander | `mission-planning` | **Partial.** Bounded mission preview/planning and the owner-opted-in automatic news lifecycle exist (#460, #535). The Browser news trigger remains foreground/owner controlled; this is not unattended department dispatch. |
| Data Scout | `finance_research` | **Selected workflow accepted.** Bounded real-source capture/research exists in the Browser Data Scout → Risk → Quant → Risk path (#490) and the Risk-gated news workflow (#531/#535). The evidence is scoped to its exact source path. |
| Quant Strategist | `finance_calculation` | **Selected workflows accepted; complex profile guarded.** The standard deterministic finance workflow and Risk review are accepted (#490). The complex five-case synthetic runner and same-runtime Risk receipt are present; PR #590 connects Browser v4 to its own exact complex receipt. PR #589 still requires at least five distinct settled complex tasks for reliability/latency qualification. No real settled complex cohort or market-forecast quality is established. |
| Risk Auditor | `risk_review` | **Selected workflow accepted.** Exact target run/artifact and reviewer invocation lineage are checked in the Browser finance and news paths (#490/#531/#535). Risk verifies the record and checks, not external publisher truth. |
| UX Intelligence | `news_research`, `ux_audit` | **Partial.** `news_research` is accepted in the manual and owner-opted-in foreground Browser paths (#531/#535). `ux_audit` remains bounded to registered owner-supplied observations and synthetic acceptance; broad product/customer telemetry review is not enabled. |
| Evolution Agent | `learning-review` | **Advisory / owner-controlled.** Stable role identity and review scaffolding exist, but Browser Evolution has no normal task-execution tools and does not autonomously create follow-up jobs or modify doctrine. |

## Entity Core

| Accountable role | BCL work units | Current acceptance |
|---|---|---|
| Commander | `entity-core-public-research-synthesis`, `entity-core-public-research-publish`, `entity-core-finance-news-synthesis`, `entity-core-finance-news-publish`, `entity-core-local-documents-synthesis`, `entity-core-local-documents-publish`, `entity-core-github-synthesis`, `entity-core-github-publish`, `entity-core-render-synthesis`, `entity-core-render-publish`, `entity-core-general-assistance`, `entity-core-coding-assistance`, `entity-core-task-history` | **Mixed.** The public-research, Finance & News, local-document and selected GitHub/Render read-only reporting paths include Commander synthesis/publication after Data Scout and Risk steps (#326/#327/#331/#491). General assistance is model-opt-in conversation, coding assistance is patch guidance without shell or repository write, and task history is current-profile read-only—not cross-device durable memory. |
| Data Scout | `entity-core-public-research`, `entity-core-finance-news`, `entity-core-local-documents`, `entity-core-github-readonly`, `entity-core-render-readonly` | **Selected workflows accepted.** Bounded public/finance research, local document analysis and selected GitHub/Render reads are accepted with the corresponding Commander/Risk review paths (#326/#327/#331/#491). File parsing remains bounded and local; GitHub/Render access is read-only. |
| Quant Strategist | `entity-core-finance-news-quant` | **Selected workflow accepted; complex benchmark path added.** Deterministic finance analysis is part of the Entity Core Finance & News path (#491), with independent quantitative-output Risk review. PR #588 adds a five-case synthetic complex Quant runner, exact task/run/model lineage and a separate account-bound Risk receipt; PR #589 applies the exact-complexity v4 gate. At least five settled complex tasks are still required before a complex model recommendation can qualify. This is not a validated probabilistic forecast or investment-performance result. |
| Risk Auditor | `entity-core-public-research-risk-audit`, `entity-core-public-research-commander-risk-audit`, `entity-core-finance-news-risk-audit`, `entity-core-finance-news-commander-risk-audit`, `entity-core-local-documents-commander-risk-audit`, `entity-core-github-commander-risk-audit`, `entity-core-render-commander-risk-audit`, `entity-core-ux-review-risk-audit` | **Selected workflow accepted.** Each verifier is capability-specific and bound to its target task/run/output and reviewer invocation. The paths cover public research, finance news, local documents, GitHub/Render reports and UX review (#314/#326/#327/#331/#491). PR #570 extends the existing Commander Finance & News verifier with an exact-report UX binding check; it does not add a separate Risk executor. A passing receipt establishes integrity and reviewer lineage, not source truth or authenticity. |
| UX Intelligence | `entity-core-ux-review`, `entity-core-finance-news-ux-review` | **Selected workflow accepted, narrow scope.** Reviews explicitly supplied first-party UX observations and receives independent Risk output-integrity verification (#253/#314); it does not inspect private customer telemetry, arbitrary live sites or claim WCAG conformance. Finance & News report-quality UX is merged in PR #570. PR #572 adds exact browser acceptance: the UX task-local artifact and successful tool invocation are required for the same task/run, and the final Risk receipt must include a passing `ux_review_bound_to_exact_report` check before publication. Exact-head PR #572 DarkFinMo CI `48691707199` and broad browser smoke `48691707240` passed; post-merge main CI `48692222603`, browser smoke `48692222576` and GitLab mirror `48692222655` passed. This accepts the bounded UX/Risk stage, not a broader all-six-role mission or live usability/accessibility conformance. |
| Evolution Agent | `entity-core-evolution-review` | **Advisory / owner-initiated.** Entity Core registers the role-bound Model Centre invocation and owner-started review path (#537/#538). PR #573 keeps the governance regression in the default suite; PR #591 adds synthetic integration coverage for the five-specialist Finance & News task followed by a separate Evolution terminal review on the same task/trace/checkpoints. This does not add Evolution to the ordinary specialist plan or prove a real user mission. Evolution still cannot grant itself permissions, create follow-up tasks, change model weights, write production code or activate doctrine. The review remains subject to Risk review and Commander-human approval. |

## Website-native Entity Core surface — PR #560

The Entity Core website home no longer exposes the separate Native Companion Status / Device Runner / Termux setup panel. The website continues to provide Entity Core Chat, Digital Workforce Outcomes and the Autonomous Entity Console (memory, skills, Model Centre, document intake and task ledger). The underlying companion protocol, schema/migrations and Android implementation remain in the repository; removing setup controls from the website does not mean that the companion implementation was deleted. No external installation or device pairing is required for the website-native Entity Core path. This is a navigation/setup-boundary change, not evidence of additional autonomous execution capability.

## Entity Core command-centre controls and activity evidence — PRs #564, #566 and #567

- **PR #564 — employee pause/resume:** six distinct Entity Core role controls are persisted in a dedicated browser-profile IndexedDB record and enforced at the next step/model authorization boundary. An in-flight operation is not force-terminated.
- **PR #566 — cooperative task cancellation:** Entity Core owner cancellation is exposed only while the current chat owns the active task. The active step/wave settles; completed evidence is retained; later steps do not start; a distinct terminal `cancelled` status is persisted.
- **PR #567 — employee activity evidence:** the six employee cards read Entity Core task assignments, checkpoints, tool invocation receipts and Risk review metadata. Private memory and workspace contents are not projected. Node Agent OS and Browser Agent OS stores remain separate.
- These are real owner governance and observability controls, but they do not establish background execution, cross-device persistence or blanket L2 capability for all six roles.

## Entity Core Finance & News UX and terminal Evolution lifecycle — PRs #570, #572 and #591

PR #570 implements the UX Intelligence report-quality step after Commander synthesis, and the existing final Risk Auditor verifier requires the UX review to bind to the exact Commander report hash/evidence references. PR #572 adds full browser acceptance: the task-local UX workspace artifact and successful UX tool invocation must match the exact task/run; the final Risk receipt must contain a passing `ux_review_bound_to_exact_report` check before publication. Exact-head #572 DarkFinMo CI `48691707199` and broad browser smoke `48691707240` passed; post-merge main CI `48692222603`, browser smoke `48692222576` and GitLab mirror `48692222655` passed.

This closes the narrow same-task UX/Risk binding and adds a regression for the complete specialist dispatch graph plus Evolution's separate terminal review. PR #591 verifies five roles inside the Finance & News task and Evolution only after completion, reusing the same task/trace/checkpoints with a distinct Risk review and Commander-human-approval boundary. Its model/task evidence is synthetic; it does **not** accept the broader operational six-employee mission criterion. That still requires a real owner-session run with permitted source retrieval, the loaded/attested local model, persisted Quant and UX outputs, exact Risk receipts and the separate Evolution terminal review. Evolution must not auto-create follow-up work, change doctrine or acquire authority.

## Browser model artifact identity — PRs #561, #563 and #580

PR #561 rejects caller-supplied model digests. PR #563 (`4a8a928ffecf924019ebf5966d5f7f55610d696f`) pins the four approved Browser model repositories to immutable Hugging Face revisions and their WebLLM 0.2.89 WASM libraries to immutable `binary-mlc-llm-libs` revision `146ed9cd4b4062e967b017fd2291f7106b50599f`. PR #580 adds the worker-side full-manifest verification path: config, tensor-cache metadata and tokenizer are checked against exact Git blob SHA-1 identities plus byte lengths; LFS tensor shards and the WASM library are checked against pinned SHA-256 identities, with tensor-shard sizes enforced. Network responses and Cache API reads/writes are guarded. The worker emits a composite manifest attestation only after all expected files have verified, and the Browser Agent OS registry revalidates coverage and digest before storing the attested identity.

PR #580 is merged and live, but the engineering validation did not load a model in a human user's browser profile. The feature provides a trusted first-party browser-worker path; it does not prove an installed model on every user's device has already passed the path. Caller-supplied digest strings remain rejected. No benchmark result or model-quality qualification is implied by the attestation infrastructure.

## PR #573 — Evolution regression in the default test suite [MERGED]

`package.json` now runs `scripts/entity-core-evolution-review.test.mjs` in the ordinary `npm test` sequence. Exact PR-head `1beaad96b938dd939da9f2444dec6de0bb15716c` passed DarkFinMo CI `48692480673`, including typecheck, full npm test suite, production build, built-server/API smoke and full browser regression. This change adjusts test registration and test fixtures/assertions only. Evolution remains owner-initiated and advisory; no task-dispatch, permission, deployment, doctrine-activation or follow-up-task authority was added.


## PR #580 — Browser model full-artifact attestation [MERGED AND LIVE]

Merged to `main` as `2d2c0682057739a0fcbef1e88ff2f24040bb97f2`; exact validated PR head `319a68f04142fbafc003c2b3c44c59ef505c7337`. PR: https://github.com/mixmasti12-create/darkfinmo/pull/580

- Changed files: `src/browser-agent-os/browser-model-integrity.ts`, `src/browser-agent-os/model-artifact-identity.mjs` and its type declaration, `src/browser-agent-os/core.ts`, `src/browser-model-artifact-manifest.ts`, `src/browser-model-kernel.ts`, `src/browser-model-kernel-status.ts`, `src/mission-control.tsx`, and the Browser Model Centre / identity regression tests.
- Network and Cache API paths validate every expected manifest file before use. Git-blob-pinned config/tensor metadata/tokenizer are checked using Git SHA-1 plus exact byte length; LFS weight shards and WASM are checked using pinned SHA-256. The registry validates the complete file set and recomputes the composite manifest digest; arbitrary caller-supplied digest values remain rejected.
- The code produces attestation on a model load in a real browser profile only after all expected assets have been read and verified. No physical user-device model load occurred during this validation; do not claim a real local model is already attested or benchmark-qualified.
- Exact PR-head GitHub Actions: DarkFinMo CI [48706605327](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48706605327) passed TypeScript, 1,861 tests, build, API smoke and browser regression; browser/account acceptance [48706605318](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48706605318) passed; CircleCI passed.
- Post-merge GitHub Actions: DarkFinMo CI [48707087179](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48707087179), browser/auth/account isolation [48707087259](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48707087259), GitLab mirror [48707087336](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48707087336), and CircleCI all passed.
- Render production deployment `dep-dcdn1ijtqb8s739evbm0` is live on the exact merge commit. Its independent build reported 1,861 tests passed, zero failures, production build and built-server/API smoke passed. Free plan / Singapore / one instance / checks-pass auto-deploy were unchanged.
- No standard Quant runner, same-runtime Risk receipt, v4 consumption, worker activation, recurring schedule, permission expansion or trading action is included in #580.

## Organization-wide gates

1. **Work-unit evidence:** every BCL tuple still requires its own accepted execution evidence. A passing sibling workflow or a shared agent persona cannot substitute for it.
2. **Negative paths:** broaden acceptance for wrong-role tasks, paused agents, revoked permissions, disabled/unavailable tools, stale or mismatched evidence, failed reviewer receipts, cooperative cancellation, bounded retry and interruption/restart.
3. **Persistence:** Node SQLite and the Browser/Entity Core IndexedDB or account-linked projections have runtime-specific recovery; full host-loss and cross-device workspace/checkpoint reconstruction is still open. Do not merge private stores.
4. **Model Centre:** exact-complexity v4 gating is implemented (#589). Entity Core has a separate five-case complex Quant runner and same-run Risk receipt (#588); Browser Agent OS now projects its own complex receipts into Browser v4 only after exact invocation/Risk checks (#590). A complex recommendation remains blocked until the exact same-runtime Risk-qualified complex receipt and at least five distinct settled complex task samples satisfy reliability and latency gates. Those five settled task outcomes have not been accepted as completed in this checkpoint. Synthetic benchmark cases do not count. Node standard Quant execution/Risk/v4 receipt consumption remains accepted (#547/#551); do not infer a Node complex runner from the shared complexity policy alone. No model is automatically assigned.
5. **Evolution:** Entity Core's terminal Evolution review is owner-initiated and advisory. PR #591 tests the separate same-task terminal review after the five-role Finance & News plan, but uses synthetic task/trace/checkpoint records and a fake Model Centre. Measure subsequent settled outcomes independently before claiming improvement; owner approval is required before any doctrine activation.
6. **Free-tier operation:** bounded worker code and controls exist, but recurring autonomous departments are not commissioned. Prove budgets, quotas, stop/pause, lease fencing, bounded retries, monitoring and restart behavior under free-tier constraints.
7. **Autonomy:** L1 assisted workflows are substantially present; L2 is selective and work-unit-specific. Pause/resume, cancellation and activity visibility improve governance, but do not commission L3 autonomous departments or L4 governed-organization autonomy.
8. **Six-role Entity Core acceptance:** the instrument-specific Finance & News plan has an exact tested five-role specialist graph, and Evolution is checked as a separate post-terminal owner action (#591). The broader operational criterion still requires a real owner-session run with persisted permitted-source work, Quant outputs, exact UX/Risk verification and the separate Evolution terminal review.

## Evidence and implementation links

- [Digital Workforce Acceptance Matrix](DIGITAL_WORKFORCE_ACCEPTANCE_MATRIX.md)
- [Permanent Digital Workforce Charter](DIGITAL_WORKFORCE_CHARTER_2026-12-09.md)
- [Digital Workforce Execution Plan](digital-workforce-execution-plan-2026-12-06.md)
- [Task-scoped Model Centre evidence plan](TASK_SCOPED_MODEL_EVIDENCE_PLAN_2026-12-07.md)
- [PR #535 — Browser Agent OS owner-opted-in automatic news lifecycle](https://github.com/mixmasti12-create/darkfinmo/pull/535)
- [PR #547 — Node Quant standard benchmark execution and independent Risk replay](https://github.com/mixmasti12-create/darkfinmo/pull/547)
- [PR #551 — Node v4 exact Risk-qualified standard-receipt consumption](https://github.com/mixmasti12-create/darkfinmo/pull/551)

This register is an engineering acceptance record, not a claim of human-equivalent judgment, general employee accountability, investment performance or unrestricted autonomy.
