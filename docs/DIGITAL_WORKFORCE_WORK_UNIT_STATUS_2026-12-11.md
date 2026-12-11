# DarkFinMo Digital Workforce — Work-unit status register

**Checkpoint:** 11 December 2026  
**Last verified implementation main commit:** `f494780bd665a0ef08acc5d08010e19cdb7f56d9`  
**Purpose:** distinguish registered responsibility from operationally accepted work. This register is subordinate to the shared Business Capability Layer (BCL), the main acceptance matrix and the Digital Workforce Charter.

## How to read this register

A BCL assignment means exactly one role is accountable for a runtime work unit. It does not grant a tool, model, permission or execution authority. The maturity labels below apply to the specific work unit and scope described, not to the employee identity as a whole.

- **Selected workflow accepted:** a bounded end-to-end path has a persisted result and a task-appropriate verification or receipt.
- **Partial / limited:** the executor or capability exists and has tests or a narrow demonstration, but the full operational path is not established for the whole work-unit family.
- **Advisory / owner-controlled:** the work is a recommendation, owner-initiated action or read-only assistance; it is not autonomous specialist execution.
- **Not commissioned:** identity/assignment exists, but the required L2 execution and independent outcome evidence have not been accepted.

Synthetic fixtures, integrity receipts and deterministic tests are not represented as real-world factual accuracy or model-quality evidence.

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
| Quant Strategist | `finance_calculation` | **Selected workflow accepted.** Deterministic finance calculation and dependent Risk review are accepted in the bounded Browser finance workflow (#490). This is not a validated market forecast or profitability result. |
| Risk Auditor | `risk_review` | **Selected workflow accepted.** Exact target run/artifact and reviewer invocation lineage are checked in the Browser finance and news paths (#490/#531/#535). Risk verifies the record and checks, not external publisher truth. |
| UX Intelligence | `news_research`, `ux_audit` | **Partial.** `news_research` is accepted in the manual and owner-opted-in foreground Browser paths (#531/#535). `ux_audit` remains bounded to registered owner-supplied observations and synthetic acceptance; broad product/customer telemetry review is not enabled. |
| Evolution Agent | `learning-review` | **Advisory / owner-controlled.** Stable role identity and review scaffolding exist, but Browser Evolution has no normal task-execution tools and does not autonomously create follow-up jobs or modify doctrine. |

## Entity Core

| Accountable role | BCL work units | Current acceptance |
|---|---|---|
| Commander | `entity-core-public-research-synthesis`, `entity-core-public-research-publish`, `entity-core-finance-news-synthesis`, `entity-core-finance-news-publish`, `entity-core-local-documents-synthesis`, `entity-core-local-documents-publish`, `entity-core-github-synthesis`, `entity-core-github-publish`, `entity-core-render-synthesis`, `entity-core-render-publish`, `entity-core-general-assistance`, `entity-core-coding-assistance`, `entity-core-task-history` | **Mixed.** The public-research, Finance & News, local-document and selected GitHub/Render read-only reporting paths include Commander synthesis/publication after Data Scout and Risk steps (#326/#327/#331/#491). General assistance is model-opt-in conversation, coding assistance is patch guidance without shell or repository write, and task history is current-profile read-only—not cross-device durable memory. |
| Data Scout | `entity-core-public-research`, `entity-core-finance-news`, `entity-core-local-documents`, `entity-core-github-readonly`, `entity-core-render-readonly` | **Selected workflows accepted.** Bounded public/finance research, local document analysis and selected GitHub/Render reads are accepted with the corresponding Commander/Risk review paths (#326/#327/#331/#491). File parsing remains bounded and local; GitHub/Render access is read-only. |
| Quant Strategist | `entity-core-finance-news-quant` | **Selected workflow accepted.** Deterministic finance analysis is part of the Entity Core Finance & News path (#491), with independent quantitative-output Risk review. It is not a validated probabilistic forecast. |
| Risk Auditor | `entity-core-public-research-risk-audit`, `entity-core-public-research-commander-risk-audit`, `entity-core-finance-news-risk-audit`, `entity-core-finance-news-commander-risk-audit`, `entity-core-local-documents-commander-risk-audit`, `entity-core-github-commander-risk-audit`, `entity-core-render-commander-risk-audit`, `entity-core-ux-review-risk-audit` | **Selected workflow accepted.** Each verifier is capability-specific and bound to its target task/run/output and reviewer invocation. The paths cover public research, finance news, local documents, GitHub/Render reports and UX review (#314/#326/#327/#331/#491). PR #570 extends the existing Commander Finance & News verifier with an exact-report UX binding check; it does not add a separate Risk executor. A passing receipt establishes integrity and reviewer lineage, not source truth or authenticity. |
| UX Intelligence | `entity-core-ux-review`, `entity-core-finance-news-ux-review` | **Selected workflow accepted, narrow scope.** Reviews explicitly supplied first-party UX observations and receives independent Risk output-integrity verification (#253/#314). It does not inspect private customer telemetry, arbitrary live sites or claim WCAG conformance. **Finance & News report-quality UX merged in PR #570** as main commit `9c515de478c380b29dd2468a900f64c5fca01f68`: the distinct UX step checks the exact Commander report hash, source/evidence attribution and required disclosures; the existing final Risk Auditor report verifier requires the exact UX hash before publication. Exact PR-head typecheck, npm tests, build, built-server, full browser regression, broad auth/account-isolation browser smoke and signed-in owner-review all passed. Post-merge main CI is still running its full browser regression; broad browser smoke passed. The code is merged but not yet observed in Render production. A same-mission all-six-role closeout remains not accepted. |
| Evolution Agent | `entity-core-evolution-review` | **Advisory / owner-initiated.** Entity Core registers the role-bound Model Centre invocation and owner-started review path (#537/#538). It may propose findings; it cannot grant itself permissions, create follow-up tasks, change model weights, write production code or activate doctrine. |

## Website-native Entity Core surface — PR #560

The Entity Core website home no longer exposes the separate Native Companion Status / Device Runner / Termux setup panel. The website continues to provide Entity Core Chat, Digital Workforce Outcomes and the Autonomous Entity Console (memory, skills, Model Centre, document intake and task ledger). The underlying companion protocol, schema/migrations and Android implementation remain in the repository; removing setup controls from the website does not mean that the companion implementation was deleted. No external installation or device pairing is required for the website-native Entity Core path. This is a navigation/setup-boundary change, not evidence of additional autonomous execution capability.

## Entity Core command-centre controls and activity evidence — PRs #564, #566 and #567

- **PR #564 — employee pause/resume:** six distinct Entity Core role controls are persisted in a dedicated browser-profile IndexedDB record and enforced at the next step/model authorization boundary. An in-flight operation is not force-terminated.
- **PR #566 — cooperative task cancellation:** Entity Core owner cancellation is exposed only while the current chat owns the active task. The active step/wave settles; completed evidence is retained; later steps do not start; a distinct terminal `cancelled` status is persisted.
- **PR #567 — employee activity evidence:** the six employee cards read Entity Core task assignments, checkpoints, tool invocation receipts and Risk review metadata. Private memory and workspace contents are not projected. Node Agent OS and Browser Agent OS stores remain separate.
- These are real owner governance and observability controls, but they do not establish background execution, cross-device persistence or blanket L2 capability for all six roles.

## Entity Core six-role finance mission — remaining acceptance gap

The existing Finance & News route now includes the merged PR #570 UX Intelligence report-quality step after Commander synthesis. The existing final Risk Auditor report verifier requires the review's exact Commander report hash and evidence references before publication. PR #570 exact-head code/tests/browser/signed-in owner-review acceptance passed; post-merge main browser smoke passed, while the full main CI browser regression remains in progress. The implementation is merged but has not yet been observed in Render production. Evolution remains owner-initiated/advisory and must not create follow-up jobs or change doctrine autonomously. Therefore the broader acceptance criterion “one Entity Core finance mission demonstrates all six employees exchanging task-linked information, Risk verification, persisted evidence and a verified Commander closeout” remains **not accepted**.

## Browser model artifact identity — PR #561

PR #561 is merged as `dabeb39bfb6bff2e6d2eebdc8501be7ed85e8528` and live in production. Browser Agent OS model registration now rejects caller-supplied digest values and keeps the stored digest `null` until an approved loader can attest exact artifact bytes. This is a provenance fail-closed guard only: it does not yet verify model configuration, WASM, tokenizer or model-weight bytes, and it does not qualify model cohorts. The next engineering unit is a trusted browser-local artifact pipeline with immutable source revisions and cryptographic verification for every loaded file, especially each weight shard.

## Organization-wide gates

1. **Work-unit evidence:** every BCL tuple still requires its own accepted execution evidence. A passing sibling workflow or a shared agent persona cannot substitute for it.
2. **Negative paths:** broaden acceptance for wrong-role tasks, paused agents, revoked permissions, disabled/unavailable tools, stale or mismatched evidence, failed reviewer receipts, cooperative cancellation, bounded retry and interruption/restart.
3. **Persistence:** Node SQLite and the Browser/Entity Core IndexedDB or account-linked projections have runtime-specific recovery; full host-loss and cross-device workspace/checkpoint reconstruction is still open. Do not merge private stores.
4. **Model Centre:** v4 exact-cohort policy and all three runtime projections are implemented, but real settled routine cohorts are not quality-qualified. At least five distinct recent settled tasks are required per exact routine cohort. Standard Quant suite definitions exist for all three runtimes (#540–#542) and the shared exact-profile/Risk-receipt contract exists (#544); Node Quant execution and independent Risk replay merged in #547, and Node v4 receipt consumption merged in #551. Browser and Entity Core execution/receipt consumption remain open. Complex suites and receipts remain open across runtimes. Synthetic suites are eligibility gates only; they do not establish real market-data accuracy, forecasting quality or investment skill. No model is automatically assigned.
5. **Evolution:** proposals are advisory. Measure subsequent settled outcomes independently before claiming an improvement; owner approval is required before any doctrine activation.
6. **Free-tier operation:** bounded worker code and controls exist, but recurring autonomous departments are not commissioned. Prove budgets, quotas, stop/pause, lease fencing, bounded retries, monitoring and restart behavior under free-tier constraints.
7. **Autonomy:** L1 assisted workflows are substantially present; L2 is selective and work-unit-specific. Pause/resume, cancellation and activity visibility improve governance, but do not commission L3 autonomous departments or L4 governed-organization autonomy.

## Evidence and implementation links

- [Digital Workforce Acceptance Matrix](DIGITAL_WORKFORCE_ACCEPTANCE_MATRIX.md)
- [Permanent Digital Workforce Charter](DIGITAL_WORKFORCE_CHARTER_2026-12-09.md)
- [Digital Workforce Execution Plan](digital-workforce-execution-plan-2026-12-06.md)
- [Task-scoped Model Centre evidence plan](TASK_SCOPED_MODEL_EVIDENCE_PLAN_2026-12-07.md)
- [PR #535 — Browser Agent OS owner-opted-in automatic news lifecycle](https://github.com/mixmasti12-create/darkfinmo/pull/535)
- [PR #547 — Node Quant standard benchmark execution and independent Risk replay](https://github.com/mixmasti12-create/darkfinmo/pull/547)
- [PR #551 — Node v4 exact Risk-qualified standard-receipt consumption](https://github.com/mixmasti12-create/darkfinmo/pull/551)

This register is an engineering acceptance record, not a claim of human-equivalent judgment, general employee accountability, investment performance or unrestricted autonomy.
