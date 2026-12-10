# DarkFinMo Digital Workforce Charter

**Status:** Permanent architectural direction  
**Checkpoint:** 10 December 2026  
**Product identity:** Finance-first, governed AI-operated digital organization

## 1. Strategic principle

DarkFinMo is to evolve from an AI-powered finance application into an AI-operated digital organization: a coordinated Digital Workforce whose agents take bounded responsibility for real jobs, operate permitted systems, collaborate, produce verifiable deliverables and improve through evaluated evidence.

An agent is not operational merely because it can describe a job, has a persona, exposes a tool manifest or completes a synthetic demonstration. It is operational only when it:

1. receives an authorized task with a clear objective and completion criteria;
2. executes the work through its permitted tools and assigned model/runtime;
3. persists the task, run, checkpoints, evidence and deliverable;
4. verifies the result using an independent reviewer or deterministic verifier appropriate to the task;
5. communicates what it completed, what failed, what remains uncertain and what evidence supports the result.

The human owner remains the authority. Employee-level operational capability is the target; human-equivalent judgment, accountability or unrestricted authority is not claimed.

## 2. Architecture that must be preserved

This charter extends the existing DarkFinMo architecture. It does not create another product and does not replace or collapse any existing core.

- **DarkFinMo Entity Core — central command:** owner-facing interface, identity, shared organizational context, task coordination, communications, approvals and cross-runtime status projections. It remains distinct from execution runtimes.
- **Universal Agent Runtime — execution and coordination:** task lifecycle, scheduling primitives, event/handoff contracts, tool authorization, skills, model invocation attribution, checkpoints, evidence, receipts and runtime adapters.
- **Six specialist identities:** Commander, Data Scout, Quant Strategist, Risk Auditor, UX Intelligence and Evolution Agent. Each retains an explicit role mandate and scoped permissions, private memory, workspace, task queue, skills/tools, model policy, execution history and evaluation records.
- **Model Centre:** replaceable model adapters, specialist/local models, task-complexity routing, cost/reliability policy and deterministic fallback. Model changes must not require redesigning employee identities or task contracts.
- **Business Capability Layer:** reusable operational capabilities exposed through governed tools and workflows. A capability is not a new personality or chatbot; it is a bounded, testable way to perform work.

Node Agent OS, Browser Agent OS and Entity Core keep separate authoritative stores, identities, private memory and permissions. Cross-runtime projections may coordinate and reference work, but do not merge ledgers or copy private memory without an explicit governed contract.

## 3. Six roles and job boundaries

| Employee | Primary responsibility | Expected deliverables |
|---|---|---|
| Commander | Leadership, planning, task delegation, prioritization and accountable closeout review | Mission plan, assignments, status, readiness assessment and owner-facing report |
| Data Scout | Research and evidence acquisition | Timestamped source records, provenance, source limitations, missing-data report and research brief |
| Quant Strategist | Deterministic financial analysis, scenario work and forecasting | Reproducible calculations, assumptions, scenario ranges, uncertainty and model limitations |
| Risk Auditor | Independent integrity, provenance, policy and output verification | Invocation-bound verification receipts, failed checks, objections and explicit unresolved claims |
| UX Intelligence | Product experience, user workflow and finance/news interface analysis | Bounded UX audits, observation indexes, news triage and improvement findings |
| Evolution Agent | Post-mortems, failure-pattern learning and bounded improvement proposals | Evidence-linked lessons, targeted research follow-ups, inactive doctrine proposals and outcome evaluations |

The separation is intentional. Commander does not replace Risk review. Evolution proposes improvements but does not directly grant itself permissions, silently change production code or activate doctrine. Risk review of artifact integrity does not, by itself, establish factual truth, source independence or legal content-reuse rights.

## 4. Eight employee capabilities

Every employee should develop these capabilities, within its assigned role and permissions:

1. **Intelligence:** research, interpret, reason, plan and make bounded recommendations.
2. **Memory:** maintain identity, durable role knowledge, private memory, task history and lessons, with explicit scope and retention boundaries.
3. **Execution:** use authorized tools and systems to perform assigned work rather than merely describe possible actions.
4. **Communication:** report progress, blockers, decisions and evidence to the owner and other agents through auditable channels.
5. **Ownership:** maintain responsibility for the assigned task through completion, escalation or explicit hand-back; ownership does not imply human legal accountability.
6. **Collaboration:** delegate bounded subtasks, accept handoffs, preserve origin references and integrate verified results.
7. **Accountability:** record actions, inputs, model/tool invocations, evidence, outcomes, failures, checkpoints and independent review results.
8. **Improvement:** learn only from eligible, traceable outcomes; test proposed changes; obtain Risk review and the required owner/Commander approval before activation.

## 5. Agent operational contract

Every agent implementation and task type must make the following explicit:

- immutable employee identity, role mandate and task eligibility;
- objective, acceptance criteria, required inputs and permitted output schema;
- runtime, model assignment/routing policy and deterministic fallback conditions;
- private memory and workspace boundaries;
- skills, tool contracts, authorization scope and resource limits;
- task claim, run identity, execution loop, checkpoint and resume semantics;
- communication, delegation and handoff lineage;
- source/evidence provenance and freshness status where relevant;
- independent verification route and receipt linkage;
- terminal states, retry/exception handling and owner escalation;
- execution history, metrics and measurable acceptance evidence.

For each business workflow, the acceptance test must prove the actual task-to-tool-to-artifact-to-verifier path. A green UI, a role prompt, a mocked tool manifest or an isolated unit test is not enough to claim a live operational capability. Synthetic end-to-end fixtures are useful for control-flow and safety testing, but must be labelled synthetic and cannot establish live source truth or production capability.

## 6. Business Capability Layer

DarkFinMo remains finance-first. The initial capability portfolio is:

| Capability area | Initial operational scope |
|---|---|
| Research and intelligence | Public-source discovery/capture, timestamped provenance, company and market research, evidence-gap reporting |
| Financial analysis | Financial-statement analysis, deterministic calculations, scenario sensitivities, forecast evaluation and uncertainty reporting |
| Risk and verification | Artifact integrity, source lineage, independent recalculation, claim-review workflow and approval gating |
| Software development | Repository inspection, scoped code changes, tests, review preparation and deployment recommendations; deployment itself remains approval-gated |
| Data management | Import, validation, transformation, lineage, retention controls and reproducible outputs |
| Workflow automation | Owner-approved routines, task queues, reminders, retry/resume and exception routing |
| Operations and monitoring | Service health inspection, bounded incident diagnosis, audit trails and owner-facing status reports |
| Customer operations | A future capability only; no customer-facing action authority is implied by this roadmap |

Non-finance capabilities may be added as governed adapters once the finance-first foundation is reliable. They must not silently broaden the platform's product identity, data access or permissions.

Each capability must declare inputs, tools, output schema, evidence requirements, independent verifier, execution budget, retry policy, approval tier, failure states and measurable success criteria.

## 7. Four autonomy levels

Autonomy is a measure of workflow independence, not permission to bypass policy or owner approval.

| Level | Operating standard | Acceptance boundary |
|---|---|---|
| **L1 — Assisted employee** | Understands tasks, researches, reasons, drafts plans and recommends actions. | Human directs and performs/approves execution; evidence and limitations remain visible. |
| **L2 — Operational employee** | Claims an assigned task, uses permitted tools, writes its deliverable, verifies the result, records evidence and checkpoints, and resumes within the tested runtime. | Accepted only for the exact role, task type, runtime and workflow tested. A synthetic test proves plumbing, not real-world quality. |
| **L3 — Autonomous department** | Coordinates multiple employees, runs approved recurring workflows, monitors objectives and handles routine exceptions within explicit budgets and policies. | Requires durable scheduling/queue recovery, measured reliability, bounded resource controls, auditability and approved commissioning. |
| **L4 — Governed AI organization** | Coordinates departments against owner-set objectives, proposes priorities/resource allocations, detects opportunities and recommends strategic changes. | Strategic and high-impact authority remains with the human owner. L4 does not mean unrestricted autonomous operation. |

## 8. Authority and approval matrix

The following remain outside autonomous employee authority:

- **Real-money trading or financial transactions:** prohibited as autonomous actions. No broker execution or autonomous order placement.
- **Production deployments:** require explicit owner approval and release checks.
- **Security, identity, permission, credential or account changes:** require explicit owner approval.
- **External communications or commitments:** require explicit owner approval before sending or publishing.
- **High-impact financial, legal, compliance or customer decisions:** agents may research and recommend; the owner retains the decision.
- **Destructive data operations, exports or retention changes:** require an explicit scoped approval.
- **Evolution activation:** proposals remain inactive until independently reviewed and approved under the relevant policy.

A task's successful completion is not an approval for a subsequent high-impact action. Tool access must remain least-privilege, scoped to the assigned job and auditable.

## 9. Current implementation maturity — 10 December 2026

The repository has a substantial operating foundation, but the whole roadmap is not complete.

### Verified integrations after the charter baseline

- **PR #477 — Entity Core positive owner-review click-through [MERGED as `16352b578e68ac54f252a153b47a35911b818ce5`]:** the built application was exercised with a synthetic authenticated session and synthetic Data Scout evidence. The test submitted an owner disposition through the actual Entity Core panel and verified that its append-only, browser-local record survived page reload without duplication. This does not establish production Neon Auth behaviour, account-wide/cross-device sync, source truth or publisher authenticity.
- **PR #478 — Entity Core v4 cohort complexity correction [MERGED as `eef9c938ee35b6a411fd6f1ed00ee0fb1c6a60d8`]:** omitted or invalid task complexity now stays `unclassified`; it cannot silently use the `routine` evidence cohort. The change does not alter Model Centre scoring.
- **PR #481 — Entity Core real-source Data Scout→Risk capture [MERGED as `578fbe78aea255dd605c9f918a6113de02fb4316`]:** one built-app acceptance retrieves the SEC EDGAR Apple Inc. Form 10-K filing index through the same-origin public-page reader, persists excerpt/hash and separate search/page retrieval timestamps, and links the source memory to the exact Data Scout task and invocation-bound Risk provenance receipt across same-profile reload. Search inputs are fixed test leads. This accepts metadata/provenance handling only; publisher authenticity, claim truth, independent corroboration, source independence, content reuse rights and real-source owner disposition remain open.
- **PR #485 — Node Agent OS real-source Data Scout→Risk→Quant→Risk workflow [MERGED as `8356ec970a95b09fd3ab25991db4518597bab5e1`]:** Data Scout retrieved the real RBI Payments Regulatory Board release through its registered allowlisted source adapter; Risk verified source/evidence integrity and invocation lineage; Quant ran an exact Commander-supplied hypothetical sensitivity; a second Risk task verified the Quant artifact/calculation. The RBI source remained contextual evidence and did not supply the numeric base. Evidence, artifacts, calculation and both receipts survived SQLite close/reopen. Search discovery and model actions were fixed deterministic test inputs, so this is bounded real-page execution/review plumbing, not model reasoning quality or claim-truth acceptance.
- **PR #486 — Node Agent OS abrupt-process-loss recovery [MERGED as `b2a0bbeaec71ba5756f4f20609b6265e9249b06b`]:** a separate child process was killed with operating-system `SIGKILL` after committing a task tool checkpoint. After lease expiry, a fresh process reopened the same SQLite database and resumed the task without repeating the completed search invocation. Dedicated acceptance, full CI, browser/account checks and CircleCI passed. This does not establish host power-loss, disk-corruption, cross-device or hosted-worker recovery.
- **PR #490 — Browser Agent OS real-source Data Scout→Risk→Quant→Risk workflow [MERGED as `15a8b8183f350c4a5dd2a423e75dd8555afa90f4`]:** the owner-approved manual research path retrieved the SEC EDGAR Apple Form 10-K filing-index page through the production same-origin reader, persisted the exact source evidence and Data Scout artifact, and passed a separate invocation-bound Risk integrity review. Quant then executed a deterministic three-case sensitivity from explicit Commander-supplied hypothetical inputs; the SEC index remained contextual evidence and did not supply the numeric base. A second Risk task independently recalculated the stored result and verified the Quant artifact/calculation hashes. Both Risk receipts, tool/run lineage and artifacts survived same-profile IndexedDB reload. Search and model outputs were deterministic qualification inputs; this proves bounded execution/review/recovery, not claim truth, publisher authenticity, source independence, reuse rights, model quality or investment merit.
- **PR #491 — Entity Core real-source Data Scout→Risk→Quant→Risk workflow [MERGED as `aef1f990f578b9e8cb8474aa7731e8bd9e37c117`]:** Entity Core's built Finance & News flow retrieved an SEC EDGAR Apple FY 2026 fourth-quarter Form 8-K exhibit through the production same-origin page reader, persisted its bounded excerpt/hash and separate date/retrieval provenance, and linked Data Scout's exact source output to a Risk provenance receipt. Quant completed the registered instrument-analysis step using the captured evidence and explicit provider limitations; market data and historical prices were unavailable, and forecast status remained `abstain`. A separate Risk Auditor review verified Quant's exact invocation/output integrity. The source/task/Risk lineage survived same-profile IndexedDB reload. Search and instrument metadata were fixed test inputs; no live quote or price history was included. This does not establish issuer-claim truth, publisher authenticity, independent corroboration, source independence, content-reuse rights, forecast skill or broad all-role L2. Post-merge main validation on `aef1f990f578b9e8cb8474aa7731e8bd9e37c117` passed GitHub CI, isolated Function packaging [48361909495](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48361909495), browser/auth/account regression [48361909262](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48361909262) and CircleCI [workflow/job](https://app.circleci.com/workflow/dacc5da0-6e1e-4a88-adb7-8aadaf7af679/job/8715f45b-f482-4025-8df1-bd9584a3d183).
- **PR #495 — Entity Core adjacent issuer/period context binding [MERGED as `09bac9e96095fbf6ea81ec20fb7aab582305b8f8`]:** the real SEC EDGAR Apple FY 2026 fourth-quarter Form 8-K exhibit now yields one source-bound quarterly revenue candidate only when the immediately preceding sentence in the same paragraph supplies matching issuer and reporting-period context. The structured Entity Core issuer hint, context sentence and captured excerpt are hash-bound, preserved with the illustrative sensitivity, and independently re-extracted/recalculated by Risk. Forecast generation remains `abstain` because market prices and validated forecast inputs are unavailable. This accepts the tested extraction and arithmetic path only; claim truth, publisher authenticity, source independence, event-date accuracy, reuse rights and forecast skill remain unassessed.
- **PR #496 — Entity Core registered domain identities in captured-value comparison [MERGED as `6f74be561735f298dfd4097130029fdea34bd515`]:** captured source hostnames are enriched from the existing curated finance-source registry, known host aliases are grouped under canonical organization labels, unregistered hosts are counted, and Risk recomputes the metadata and receipt independently. Legacy comparison receipt verification is retained. The report labels this as hostname mapping only; claim truth and source independence remain `not_assessed`. This is not publisher authentication, ownership verification, legal reuse clearance or independent corroboration. Exact PR-head GitHub CI [48532264146](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48532264146), browser/account checks [48532264271](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48532264271), signed-in Entity Core owner-review acceptance [48532264152](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48532264152) and CircleCI [workflow/job](https://app.circleci.com/workflow/4a6fa4ba-aacf-4e07-ae7e-8485eec95eed/job/8a183cf8-3bf0-44f0-86b8-18d24f832d53) passed before merge. Post-merge main validation also passed: GitHub CI [48532934195](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48532934195), browser/auth/account regression [48532934211](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48532934211) and CircleCI [workflow/job](https://app.circleci.com/workflow/063ca6fe-74f9-4045-9814-cec925a84961/job/3fd331e7-d039-437c-98a4-cef7e1fa5ce8). The Function bundle/checksum were published as a build artifact only; no worker or production service was activated.
- **PR #498 — Entity Core comparison-to-capture chronology links [MERGED as `493fb7865e7b6eab990e66b1cf7d3688d4b23071`]:** each captured-value comparison source now references the original accepted-source index of its numeric candidate(s). The owner-facing research report joins this source index to the separately Risk-verified source-date lineage and displays the source title, excerpt hash, original URL, unverified search/publisher publication metadata, retrieval timestamp and resolved/canonical URL metadata beside the compared values. Event dates remain unextracted and source rights remain unassessed. Risk independently recomputes candidate extraction, comparison links and receipt hashes, rejects tampered indices, and retains compatibility with identity-registry and older pre-registry receipts. Exact-head GitHub CI [48535213187](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48535213187), browser/auth/account regression [48535213039](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48535213039), signed-in owner-review click-through [48535213429](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48535213429) and CircleCI [workflow/job](https://app.circleci.com/workflow/e8f46a3f-d073-452e-88f6-16089326ad0d/job/91736cfe-f01c-45ae-97a4-c765ff13ad75) passed before merge. This is traceability, not claim verification or source-independence evidence. Post-merge main validation passed: GitHub CI [48535848652](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48535848652), browser/auth/account regression [48535848580](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48535848580) and CircleCI [workflow/job](https://app.circleci.com/workflow/0f78b6d8-8c5e-4816-b8ae-879a23ed86c9/job/b74455a9-a1b6-4e4e-a9c1-d0dd52dd6330). The isolated Agent OS Function bundle was published as a build artifact only; no worker or production service was activated. See the [Acceptance Matrix](DIGITAL_WORKFORCE_ACCEPTANCE_MATRIX.md) for the exact evidence boundary.
- **Android foreground execution lineage:** PR #171 merged the allowlisted, user-approved Android foreground task runner; PR #173 merged the optional Termux local Model Centre bridge; PR #189 added 30-second canonical lease heartbeat/fencing. The companion remains candidate-pinned and foreground-only. Lease heartbeats renew ownership but are not ordered progress checkpoints. The debug APK build is automated; physical-device acceptance, candidate environment matching and cross-device recovery remain open. Background execution remains disabled.
- The detailed current acceptance, exact-head/mainline verification and unresolved gates are maintained in the [Digital Workforce Acceptance Matrix](DIGITAL_WORKFORCE_ACCEPTANCE_MATRIX.md).


| Roadmap phase | Current evidence | Status |
|---|---|---|
| 1. Six-role foundation and shared architecture | Entity Core, Universal Agent Runtime, six role identities, task/handoff contracts, Model Centre and separate runtime stores exist. | **Foundation established; ongoing hardening** |
| 2. Independent tool execution | Node Agent OS has a real RBI Data Scout→Risk→Quant→Risk workflow (PR #485) and process-kill recovery (PR #486). Browser Agent OS has a real SEC Data Scout→Risk→hypothetical Quant→Risk workflow (PR #490). Entity Core has a real SEC Data Scout→Risk→Quant analysis→Risk workflow (PR #491), with issuer/period context binding and independent Risk re-extraction (PR #495), registered-domain labels (PR #496), and exact-source-index chronology links (PR #498). PR #511 additionally preserves bounded publisher-declared byline/site metadata in Node and Browser source capture. The six-role end-to-end Node and Browser missions remain synthetic acceptances (PR #451/#460). | **Partial; three bounded real-source paths and metadata provenance are implemented, but broad all-six-role/all-task L2, verified claim truth and real model-quality evidence remain open** |
| 3. Persistent memory and workspaces | Node private workspaces survive tested process SIGKILL/reopen; PR #486 also proves Data Scout task checkpoint resume after an abrupt process kill and lease expiry. Browser workspaces survive reload/fresh Worker; Entity Core workspaces survive tested IndexedDB and process-recovery paths. | **Runtime-specific process/reload recovery accepted; host-power-loss/device-loss/cross-device recovery remains open** |
| 4. Department collaboration | Commander mission planning/readiness, specialist delegation, verified handoffs, Risk review and Evolution governance exist in selected Node, Browser and Entity Core workflows. The six-role Node and Browser mission acceptances use synthetic inputs. | **Bounded collaboration established; real department autonomy not accepted** |
| 5. Real-world business capabilities | PR #485, #490 and #491 qualify one bounded real-page workflow in each execution runtime. PR #495 adds same-paragraph issuer/period context binding and Risk re-extraction; PR #496 adds curated domain labels; PR #498 links comparison values to exact captured pages and source chronology; PR #511 preserves publisher-declared author/site metadata as unverified attribution. These are provenance and traceability capabilities, not claim-level corroboration. | **Partial; publisher authenticity, document authorship, source independence, claim truth, reuse rights, production model quality, owner-reviewed factual outcomes and broad business execution remain unproven; catalogue entries do not imply execution authority** |
| 6. Continuous monitoring and recurring tasks | Foreground/browser runtimes, durable checkpoints and an isolated worker bundle build exist. No production worker, trigger or recurring schedule is commissioned. | **Not accepted** |
| 7. Evaluated learning and bounded self-improvement | Eligible failure evidence, Risk-reviewed/Commander-approved inactive doctrine and descriptive before/after cohort evaluators exist in separate runtime ledgers. PR #512 (Node), #517/#519 (Browser Agent OS) and #520 (Entity Core) now provide separate read-only, invocation-bound outcome reports. These measure recorded execution and integrity-review lineage; they do not prove factual truth, model quality, forecast skill, causal learning or business impact. | **Outcome reporting established per runtime; measured improvement and causal attribution unproven** |
| 8. Autonomous organizational management | No department has passed the real-work, reliability, monitoring and resource-control gates required for commissioning. | **L3/L4 not achieved** |

### Explicit evidence limits

- PR #451 accepts one **synthetic Node Agent OS six-role mission** with four distinct invocation-bound Risk receipts; it does not prove all six roles perform real permitted work.
- PR #460 accepts one **synthetic Browser Agent OS six-role mission**, with separately attributed deliverables, Risk receipts and governed Evolution review. It does not establish live-source quality or real model quality.
- PR #454 adds the Node Agent OS append-only SQLite owner-disposition ledger. PR #462 adds a separate Browser Agent OS append-only, IndexedDB-local owner-disposition ledger; Browser decisions are excluded from cloud snapshots. PR #463/#466 add the separate Entity Core account-bound, browser-profile-local service and UI. All three records are human review positions bound to source and Risk lineage—not claim truth, source independence, legal reuse clearance or Quant approval. No runtime ledger is merged into another.
- PR #463 adds Entity Core's own account-bound, append-only owner-disposition service; PR #466 adds its owner-facing review interface, persisted Data Scout source-manifest checkpoint and exact source-memory binding. Entity Core records remain in its local browser-profile store; signed-in account identity is checked, but records are not synchronised across devices. Each source must match exactly one saved Entity Core research memory also referenced by the task and passing Risk receipt. This is human review—not claim verification.
- PR #477 adds synthetic positive-path browser acceptance for that Entity Core owner-review interface: a synthetic authenticated session can submit a rationale-gated owner disposition, and the local append-only record survives page reload. Production Neon Auth and real-source owner review remain open; the test does not prove source truth or cross-device persistence.
- PR #478 keeps absent or invalid Entity Core task complexity unclassified for Model Centre v4 cohort evidence. This prevents routine task records from entering an unclassified request and preserves the shared evidence contract.
- PR #495's issuer/period extraction is constrained to the adjacent previous sentence in the same paragraph and binds the context and structured entity hint by hash. It proves that the captured numeric candidate is scoped to the tested issuer/period context; it does not prove the claim itself.
- PR #496's registered-domain labels are curated hostname mappings only. Multiple URLs, hostnames or registered organization labels must not be presented as independent publishers or corroborating truth without separate evidence for document authorship, ownership/editorial relationships and claim-level agreement. Risk and the UI keep `claimTruthStatus` and `sourceIndependenceStatus` unassessed.
- PR #498's comparison capture links are references to exact entries in the Risk-verified source-date lineage, not verification of the reported dates themselves. Search-provider and publisher-page publication metadata remain unverified; the event date is not extracted and content-reuse rights are not assessed. Claim truth and source independence remain unassessed.
- PR #481 accepts one real SEC filing-index metadata/provenance capture in Entity Core. PR #485, #490 and #491 extend the Node, Browser and Entity Core paths respectively through real SEC/RBI page retrieval, Data Scout evidence, an independent source Risk review, a bounded Quant stage and a separate Quant Risk review. In Browser and Node, scenario values are explicit Commander-supplied hypothetical inputs; in Entity Core, Quant abstains from forecast generation because market data are unavailable. Search discovery/model actions remain deterministic qualification inputs. None of these acceptances establishes search quality, publisher authenticity, source independence, claim truth, legal reuse rights, investment merit or model reasoning quality.
- PR #486 accepts process-level Node recovery after `SIGKILL` and lease expiry by resuming from the committed SQLite checkpoint. Host power-loss, disk-corruption, cross-device and hosted-worker recovery remain unproven.
- Android PRs #171, #173 and #189 integrate a user-approved foreground device runner, optional phone-local Termux model bridge and canonical lease heartbeat/fencing. This is a debug/candidate path only: no physical-device acceptance, background worker or production deployment is claimed. A 30-second lease heartbeat is not a resumable progress checkpoint.
- Entity Core, Node Agent OS and Browser Agent OS keep separate authoritative stores and private memory. No cross-runtime ledger merge is implied.
- Workspace recovery evidence is limited to the exact tested SQLite process restart, IndexedDB page reload/fresh Worker and Entity Core recovery paths. Host power-loss, cross-device and commissioned hosted-worker recovery remain unproven.
- Search/page capture, hashes, source allowlists and Risk integrity receipts do not establish publisher authenticity, claim truth, editorial independence or permission to reproduce/reuse content.
- Model Centre readiness benchmarks and descriptive cohort reports do not establish factual accuracy, forecast skill, causal model improvement or qualifying real settled-task cohorts.
- Synthetic tests establish tested control-flow and safety invariants only. They must not be represented as live-market or production acceptance.

## 10. Immediate implementation order

1. Extend real-source owner review beyond metadata capture. Entity Core PR #481 proves one SEC filing-index capture and Risk provenance receipt; qualify permitted real financial claims for owner disposition, with production Neon Auth and account/cross-device persistence as separate gates. Preserve publisher identity, source URL, publication date, event date and retrieval time as distinct fields; assess publisher authenticity, source independence, corroboration and rights separately. Keep human disposition separate from factual truth.
2. Extend all three accepted real-source paths into broader all-six-role, all-task L2 acceptance by runtime, using permitted real work, independent verification and measurable outcome criteria. Qualify failure/cancellation and resume paths for Browser and Entity Core beyond same-profile reload. Keep synthetic acceptance labelled separately; do not merge runtime ledgers.
3. Validate Model Centre v4 against eligible real settled-task cohorts, publishing sample sizes, cohort definitions, latency, reliability and limitations. Keep recommendations advisory until thresholds are met.
4. Prove host power-loss and cross-device durability for Entity Core, Node and Browser without relying on an always-running paid worker; physically install and test the Android candidate for pairing, explicit queue approval, local inference, lease heartbeat, pause/resume, expiry, revocation and account isolation. Keep Android background execution disabled until separately reviewed and approved.
5. Commission free-tier monitoring, recurring workflows or hosted-worker recovery only after explicit owner approval, least-privilege review and tested restart/resume behaviour. No paid always-on dependency.
6. Only after the preceding gates, commission bounded L3 department workflows. Treat L4 as a governed, owner-directed target rather than a current capability.

## 11. Completion rule

A roadmap item is complete only when its required production or test environment, exact role/task/runtime scope, inputs, tools, persisted artifacts, independent verification, failure handling, security boundaries and acceptance checks are all documented and pass. A merge is not equivalent to deployment; a deployment is not equivalent to commissioning; a working synthetic workflow is not proof of live-source quality. Report each separately.



## PR #501 — explicit claim-assessment boundary — 10 December 2026

PR #501 is merged to `main` as `0cfe262ea65d814793e95fff74eb66eac784cacd`. Entity Core now attaches a Risk-recomputable, machine-readable claim assessment to each captured-value comparison scope. The status distinguishes single-source-only, matching-but-unverified values, cross-source value conflicts and within-source conflicts.

The assessment does **not** claim that matching values are independent corroboration. Corroboration, publisher authenticity, document authorship, source independence, claim truth and content-reuse rights remain explicitly `not_assessed`. Publication and event chronology remains source-reported/unverified, while retrieval time is kept separate. Risk re-extracts the comparison and assessment, rejects tampered status fields and retains compatibility with previous PR #498 capture-lineage receipts.

This improves evidence classification and accountability; it is not source authentication, legal reuse clearance, independent corroboration or a financial recommendation. PR-head GitHub Actions and CircleCI passed. Post-merge mainline GitHub Actions and CircleCI were still running when this checkpoint was recorded. No worker, trigger, permission, external-write or trading authority was activated.



## PR #502 — Business Capability Layer accountability enforcement — 10 December 2026

PR #502 is merged to `main` as `ce159f75f35a0fcfced0adce998a15a60779aced`. The shared Business Capability Layer now exposes a strict resolver for each runtime's unique work-unit/accountable-agent tuple. Node Agent Runtime checks the mapping before model inference; Browser Agent OS rechecks it at the local tool-execution authorization boundary. Missing or ambiguous mappings fail closed. Commander receives only an internal mission-coordination capability; Evolution receives only its distinct advisory learning-review assignment.

This resolver enforces organizational accountability, not permission. It does not authorize models or tools, bypass runtime permissions, change Entity Core's registered-executor role checks, merge private memories or enable external actions. PR-head GitHub Actions and CircleCI passed; post-merge checks on the current main head are recorded as pending until complete.

**Updated acceptance boundary:** this closes a bounded BCL accountability gap in Node and Browser; it does not establish general all-six-role L2, real-work department autonomy or recurring operation.


## Owner claim-disposition acceptance boundary — 10 December 2026

The owner-disposition workflow now exists independently in Node Agent OS, Browser Agent OS and Entity Core. Node uses its own SQLite ledger (PR #454); Browser Agent OS uses its own append-only IndexedDB ledger and Mission Control panel (PRs #462, #468 and #471); Entity Core uses its own current-account-checked, Risk-lineage-bound append-only service and owner panel in local IndexedDB (PRs #463, #466 and #477).

These ledgers are not shared. Browser and Entity Core owner history is local to the current browser profile and is not synced across devices. Entity Core's positive owner-review browser acceptance exercises a synthetic authenticated session and synthetic evidence; this does not establish production Neon Auth acceptance. Node's SQLite ledger is owned by its runtime and must not be mistaken for a central account ledger.

An owner disposition records a human review position only. It does not establish claim truth, source independence, publisher authenticity, document authorship, reuse rights or Quant approval. Those evidence dimensions remain independently assessed or not_assessed. Cross-device durability, account portability and any server-backed owner-history persistence require separate design, security review and acceptance; no cross-runtime ledger merge is authorized.

## PR #505 — Entity Core BCL executable-handler accountability — 10 December 2026

PR #505 extends the shared Business Capability Layer to the currently executable Entity Core handlers. The catalogue contains thirteen versioned business capabilities and now rejects duplicate runtime/work-unit assignments or more than one accountable owner for a work unit. Entity Core's executable owner-assistance, code-assistance and local task-history handlers have explicit Commander assignments; an unassigned future executable handler fails closed. This is organizational accountability only; runtime permissions and user-opt-in gates remain authoritative.


## Mainline continuation checkpoint — PR #510 and PR #511 — 10 December 2026

**Verified main commit:** `9e8664007cabd484b3ec48355a6d29a99eb0a365`.

### PR #510 — Node Agent OS task-intake accountability [MERGED]

PR #510 is merged as `824bc48b8179812a28b1521a0d3a397b41bc08a2`. Node Agent OS now applies the Business Capability Layer's runtime/work-unit/accountable-agent mapping before persisting root or delegated tasks. Role-appropriate defaults are explicit for Commander mission planning, Data Scout finance research, Quant financial calculation, Risk review and UX audit. Mismatched or unregistered work units fail closed; Evolution remains advisory and is not admitted to the ordinary specialist queue. The recurring-schedule dispatch path also validates the target specialist and work-unit mapping before creating a task.

This is task ownership enforcement, not a grant of tool permission or proof of scheduled operation. Existing model/tool authorization, independent Risk review and owner approval remain in force. It does not activate recurring schedules, background workers or external actions.

### PR #511 — publisher-declared attribution provenance [MERGED]

PR #511 is merged as `9e8664007cabd484b3ec48355a6d29a99eb0a365`. Node and Browser source-capture paths now preserve bounded page-declared author/byline and publisher/site metadata where available. The values are normalized, deduplicated and bounded; missing metadata remains `not_reported`, while present metadata is labelled `self_declared_unverified`.

This is provenance enrichment only. Page metadata does not authenticate a person, publisher, document or claim; it does not demonstrate editorial independence, source independence, claim truth or reuse rights. Search leads and excerpts remain subject to the existing source allowlist, Risk review and owner approval boundaries.

**Validation note:** the original PR head's CircleCI check failed and its GitHub CI run was cancelled; the Browser smoke succeeded. The merged main commit subsequently passed the available DarkFinMo CI and CircleCI checks. The merge-commit check is the relevant mainline validation and must not be confused with a fully green original PR-head run.

### PR #512 — invocation-bound workforce outcome metrics [MERGED]

PR #512 merged to main as `12d32204fe9d52e51bfd010412c87aecb5d768f7`. It adds a bounded, read-only Node Agent OS performance sample that distinguishes completed deliverables from deliverables with the exact invocation-bound Risk receipt accepted by Commander closeout. It separately reports Risk review task completion, verifier invocations and passed/failed receipts, and flags bounded samples that may be truncated. Browser Agent OS and Entity Core still require separate source-owned adapters; their stores are not combined into a cross-runtime ledger.

The first PR head failed one report-test assertion because the aggregate was read from the wrong response path; the test was corrected at head `143b3d26966639b23fadc5f2d019fc2955b9c75b`. Corrected exact-head GitHub Actions passed the full test/typecheck/build/server smoke/browser regression and isolated Function package workflows; CircleCI passed. Post-merge mainline GitHub Actions (including the 1,749-test/typecheck/build/server-smoke job and isolated Agent OS Function package) and CircleCI all passed on the exact merge commit. A passed task status alone is not counted as verified delivery. This metric proves task-to-review receipt lineage and integrity disposition, not claim truth, model quality or financial outcome quality.

**Updated next implementation order:** (1) expand measured L2 acceptance across all six roles and registered work units in each runtime; (2) complete a real UX Intelligence news workflow that consumes Data Scout work only after exact child Risk verification; (3) qualify cross-device task/workspace reconstruction and host-loss recovery; (4) prove physical Android foreground acceptance and free-tier resource/restart limits; (5) measure Model Centre calibration and Evolution improvement on sufficient settled cohorts; (6) only then consider owner-approved recurring L3 departments. The existing eight-phase roadmap and authority gates remain unchanged.

### PR #517 — Browser Agent OS invocation-bound outcomes [MERGED]

PR #517 merged as `86cec1155bd1ab83541e660d734c9aee0680a41a`. It adds a Browser Agent OS-owned read-only outcome report and Mission Control panel. A completed task-level status is not enough: verified-delivery credit requires the exact target run and artifact, Risk review task and run, successful verifier invocation, matching verification record and terminal trace. The report exposes aggregate per-agent measures only; it does not disclose private memory, inputs, raw evidence or artifact bodies. Its acceptance proves stored review lineage and integrity checks, not claim truth, source independence, investment merit or model quality.

### PR #519 — bounded Browser report reads [MERGED]

PR #519 merged as `bc1ca0886e92260e61aa4c54ee812ee37437e21e`. It replaces full IndexedDB store reads with bounded index-based selection for recent missions, mission task/artifact/verification/trace/veto rows, and recent run/Risk-invocation rows. Read limits and truncation flags are explicit. It uses existing IndexedDB indexes without schema migration, and it does not combine Browser records with Node or Entity Core.

PR #519's exact PR-head GitHub validation passed **1,759/1,759 tests**, TypeScript, build, server/API smoke, full browser regression and authenticated mock-account isolation; Browser acceptance and isolated Agent OS Function packaging also passed, as did CircleCI. The merge-commit validation is tracked separately from those PR-head results.

**Updated next implementation order:** (1) complete Entity Core's account-bound outcome report, using canonical account-owned tasks plus matching local tool and Risk evidence and excluding unscoped legacy records; (2) expand measured L2 acceptance across six roles and registered work units in Node, Browser Agent OS and Entity Core; (3) qualify host-loss and cross-device recovery; (4) validate free-tier limits and operational stop controls; (5) evaluate Model Centre calibration and bounded Evolution improvement on sufficient settled cohorts; (6) commission L3 and L4 only after owner-governed reliability gates pass.


### PR #520 — Entity Core account-bound verified step outcomes [MERGED]

PR #520 merged to main as `b970b665beb7a877bb24f0f8ff5d325708372ff3`. It adds a read-only Entity Core outcome report that joins only local execution records to the signed-in account's canonical task ledger using the exact canonical task ID and local client-task ID. Canonical server task assignments, not local execution-plan claims, drive assigned-agent metrics. A completed step earns Risk-verified credit only when the target task/trace/run/step/tool invocation, its output hash, the assigned Risk Auditor task/step/tool invocation, the verification record and the Risk step's completed trace all match within the active account boundary.

The report keeps canonical account task totals separate from locally linked execution context, and exposes the count of account tasks without a matching local execution record. Unscoped legacy rows, other accounts and other runtimes are excluded. It returns bounded aggregate metrics only; it does not expose task identifiers, objectives, source text, memory or artifact bodies. A passing receipt establishes execution/integrity lineage, not publisher authenticity, source independence, claim truth, reuse rights, investment merit or model quality. Entity Core's canonical task ledger and local browser-profile execution store remain separate; no cross-device local artifacts are implied.

Exact PR-head GitHub Actions passed TypeScript, the full test suite, production build, server/API smoke, full browser regression, authenticated account-isolation and Entity Core owner-review acceptance; the Android companion and CircleCI checks passed. Post-merge mainline checks on the exact merge commit are tracked separately.
