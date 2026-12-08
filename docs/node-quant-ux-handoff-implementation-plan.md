# Node Agent OS Quant Strategist and UX Intelligence Handoff — Implementation Plan

**Status — 8 December 2026:** PRs #355, #357–#370 are merged. This includes the Node Data Scout, Quant and UX specialist handoffs; source-capture integrity and deterministic numeric candidate extraction; multi-provider free search and Research Desk coverage; restart-checkpoint validation; owner-approved Evolution follow-up preparation; and owner-facing Mission Control/Android source-candidate selection for Quant. Candidate truth, source independence and cross-source conflicts remain unassessed.  
**Latest main base incorporated:** `e0dab9e74152690e4bf794fd1db627fae892ebc2`  
**Scope:** Extend the existing Entity Core-origin, native-owner-approved Node mission handoff with two separate, narrow specialist task contracts.

## 1. Current verified foundation

- PR #355 provides a finance-only Node mission linked to one accepted Entity Core source task, coordination message and dispatch receipt.
- Android native code requires a distinct owner confirmation for each specialist handoff. A confirmation gates creation/recovery and execution of only the exact approved task, with the source mission revalidated before execution. Approval is not inherited across specialist tasks. The generic WebView-to-Node request path does not grant task creation or run authority.
- Node handoff task creation is idempotent by source-message-derived dispatch key. Exact-task execution does not claim unrelated queued work or recover unrelated expired leases.
- Node Agent Runtime rechecks the assigned agent's current permission, enabled tool binding, schema and trusted local executor before invoking a tool. The local assigned model must be available; a missing model leaves work queued.
- Node persists task/run/tool/model/evidence and invocation-bound Risk receipts in its own SQLite ledger. Entity Core consumes a bounded mission-scoped projection and closes its source task only after terminal target receipts and independent Risk verification.
- The Entity Core Quant Strategist synthesis contract already exists as a constrained, non-directional commentary step over versioned deterministic quantitative material and supplied source records. It forbids numeric restatement, directional calls and investment instructions; it does not fetch sources or calculate metrics.
- The Entity Core UX review contract already exists for explicitly supplied first-party observations. Its deterministic report is six-dimension coverage indexing, not live-site inspection, usability testing or WCAG conformance. The independent Risk verifier recomputes the report from the same ephemeral observation.

## 2. Non-negotiable invariants

1. Preserve separate Entity Core, Browser Agent OS and Node Agent OS ledgers, private memories, task IDs, runs and receipts. The handoff projection remains metadata-only and bounded.
2. Preserve the exact accepted Entity Core source tuple and Node finance-only mission boundary. No free-standing or cross-account mission may use these routes.
3. Each specialist handoff requires its own Android native owner confirmation. That confirmation gates creation/recovery and execution of the exact assigned task; it does not authorize another specialist or another mission.
4. Execute only the exact task ID approved by the owner. Revalidate mission/source lineage, task role/type, target task, task state, role pause state, permissions, tool binding and local model immediately before execution.
5. Keep Commander as coordinator/approval authority. Do not grant Commander specialist tools. Evolution Agent remains advisory-only and receives no dispatch or execution authority.
6. No hosted/background worker, recurring schedule, paid provider, automatic model loading/fallback, external write action, broker action, real-money trading or paper trading.
7. A Risk Auditor review is a separate task and invocation, not a self-review or a boolean supplied by the worker. Closeout requires the exact reviewer receipt and output hash.
8. A completed integrity review is not proof of source truth, financial correctness, accessibility conformance or real-world usability.

## 3. Proposed bounded specialist contracts

### 3.1 Quant Strategist

**Proposed role/task pair:** `quant-strategist` / `quantitative_review`.

- Accept only an exact Entity Core-origin Node mission and a bounded request tied to deterministic quantitative material already present in that mission's Node-owned evidence/calculation ledger.
- The request must identify the exact Data Scout evidence/task lineage when external source records are used. Do not silently import Entity Core or Browser Agent OS private records into Node.
- Use existing registered deterministic `quant.*` tools for calculations and validation. Do not introduce an arbitrary code, shell, network or model-selected tool executor.
- If model commentary is used, adapt the existing constrained Quant synthesis rules: source refs must resolve to supplied records; commentary must be non-directional; it must not restate numeric outputs, issue buy/sell/hold instructions, forecast prices or claim that publisher statements are true.
- Persist the deterministic calculation references, source references, model invocation (if any), output hash and exact task/run/tool invocation receipts in Node's own ledger.
- Require a separate Risk Auditor task against the exact completed Quant task. The reviewer must validate the registered quantitative-output integrity checks and invocation-bound hashes; it must not be the Quant worker.
- Do not let Quant Strategist publish a Commander report or close the originating Entity Core task.

### 3.2 UX Intelligence

**Implemented role/task pair merged in PR #358:** `ux-intelligence` / `first_party_experience_review`.

- Accept only one bounded, explicitly owner-supplied first-party observation through the paired native bridge (20–5,000 characters). Reject credentials, contact details and personal account data; multiline prose is allowed.
- The Node companion normalizes the observation in process memory, computes a SHA-256 hash and persists only the hash plus exact dispatch lineage in task input. Raw text is held in a bounded eight-entry process-local map for at most 15 minutes; it is deleted after successful completion.
- Resubmitting the exact observation after expiry or a local-process restart reuses the same idempotent task and repopulates its in-memory observation entry. If it cannot be resubmitted, execution fails closed with an explicit expiry response; it does not invent or reconstruct content.
- The trusted ux.observation.review adapter receives only an observationHash field in the model action. It requires the exact task-bound hash and emits a deterministic six-dimension mention index with fixed labels/prompts/caveats; it stores no excerpts, raw observations or evidence fact containing the text.
- The Android companion shows the exact observation in a native approval dialog and separately validates the accepted Entity Core source tuple before task creation and exact-task execution. The Coordination panel receives only task state, output hash and observation hash, not the Node bearer.
- Risk Auditor uses a separate exact-task review invocation. It validates the output hash, the task-bound observation hash, timestamp/character-count bounds, exact ordered dimension metadata and fixed caveats, and absence of extra/raw-text fields. It does not recompute semantic coverage from the raw observation, inspect a live page, inspect telemetry/customer data, or certify WCAG/usability conformance.
- UX Intelligence cannot publish reports on behalf of Commander or claim observed interface properties that were not explicitly supplied.

## 4.1 Quant Strategist implementation slice added to this branch

- The exact accepted Entity Core-origin finance-only mission remains mandatory.
- Quant task creation is accepted only for an exact completed Data Scout `finance_research` task whose independent Risk Auditor verification has passed and whose output hash is valid.
- The owner supplies one registered deterministic calculation (`quant.decimal.calculate` or `quant.scenario.create`). Its schema is checked at task creation and rechecked immediately before exact-task execution.
- The Quant runtime exposes only the specific calculation tool bound into the approved task. The trusted adapter compares the tool input to the owner-approved input; the agent cannot alter or supplement numeric inputs.
- Quant completion requires the calculation to have been recorded with its calculation ID. The task remains non-directional: no buy/sell/hold recommendation, price forecast, probability estimate or investment instruction.
- Risk Auditor may separately create and run a review task against the exact completed Quant artifact. The verifier checks the artifact hash, calculation hashes and independent recalculation; this is integrity/arithmetic verification, not validation of market assumptions or external source truth.
- Each specialist handoff requires a separate Android native owner confirmation that gates creation/recovery and execution of only its exact task. The Coordination panel exposes only the bounded calculation envelope and status metadata; the Node bearer token remains in the native companion.
- The Node mission snapshot includes the exact target-task reference for Quant tasks so Android can recover and correlate the task without importing another runtime ledger.

## 4.2 Source-bound Quant scenario extension merged in PR #369

- In addition to the owner-supplied deterministic calculation path in PR #357, Quant may now accept one exact claim candidate from the completed Data Scout task only after that task has a passed, invocation-bound Risk Auditor receipt covering source-capture integrity and claim-candidate lineage.
- The server resolves the candidate from the persisted Risk artifact and Data Scout source fact. It derives `baseValue` from the candidate's normalized numeric value; the request supplies only bull/base/stress percentage changes. Caller-supplied base values, forged candidate IDs, mismatched sourceFact IDs and expired evidence are rejected.
- The Quant tool re-resolves the source binding at execution, stores the original source fact in the Quant artifact and preserves candidate ID, entity, metric, reporting period, unit and unverified status with an explicit `illustrative_sensitivity_not_forecast` interpretation.
- A distinct Risk Auditor task validates the exact Quant calculation, base value, source fact, tool result and artifact binding before the Quant task receives a passing verification receipt.
- The exact PR #369 head `205dc7940ace8f18d8e6a4f235138c87965f5153` passed two GitHub Actions runs (TypeScript, repository tests, production build, built-server/API smoke and browser regression) and CircleCI. Merge commit: `4899d6813dc8af7bc8b78cb21536500eff50be1c`.
- The candidate remains `candidate_unverified`; claim truth, source independence and cross-source conflicts remain `not_assessed`. The calculation is a hypothetical sensitivity, not a forecast, probability estimate or investment instruction. PR #370 subsequently adds owner-facing selection through the existing Node Mission Control/Android approval path; Browser Agent OS and cross-runtime parity remain open.

## 4.3 Owner-facing candidate selection merged in PR #370

- The Node handoff mission projection exposes at most three candidates from the latest completed Data Scout finance-research task only after the exact passed, invocation-bound Risk Auditor receipt, official-page capture integrity and candidate/source lineage are rechecked. It omits the raw publisher excerpt and includes bounded candidate/source identifiers, entity, metric, reporting period, normalized value/unit, source domain/URL and retrieval timestamp.
- The Coordination/Mission Control panel displays the eligible options. Selecting one prepares a hypothetical Quant scenario using only bull/base/stress percentage changes; the base value is derived again by Node from the persisted claim candidate, never supplied by the UI or model.
- The Android Companion forwards only the candidate and source-fact IDs. Native code revalidates them against the current mission snapshot, presents the entity/metric/period/base/source/retrieval time and unverified caveats in a native owner-approval dialog, then revalidates again before task creation/run.
- Candidate-specific task idempotency and recovery are correlated by the exact selected candidate identity. The backend remains authoritative for task lineage, source freshness and calculation base.
- Exact PR #370 head `c774305ba73052091913801e76fca1cd82628d25` passed TypeScript, repository tests, production build, built-server/API smoke, browser/auth/account-isolation, Android native-shell checks/debug APK build and CircleCI. Merge commit `e0dab9e74152690e4bf794fd1db627fae892ebc2`.
- A debug APK build validates compilation and CI contracts, not physical Android operation. The workflow remains Node Agent OS only; Browser Agent OS parity, real-source field acceptance and physical-device recovery remain open. Candidate truth/source independence remain unassessed and sensitivity cases are not forecasts or investment instructions.

## 4.4 UX Intelligence implementation slice merged in PR #358

- The native-approved UX task pair, hash-only task input, bounded process-memory observation map, expiry/recovery route, specialist-scoped runtime prompt, trusted deterministic adapter, Coordination UI and Android approval dialog are implemented on `main`.
- Raw observation text is not stored in task input, evidence, model prompt, model invocation, artifact, checkpoint, trace or mission projection. The only source-derived content persisted is the SHA-256 hash, character count and six-dimension metadata generated by the trusted adapter.
- Risk Auditor can create a separate review task for the exact completed UX artifact. Its checks cover artifact/run integrity, observation-hash lineage, fixed review metadata and absence of unknown/raw-text fields; semantic accuracy and real-world UX quality remain unverified.
- A restart/expiry requires the owner to resubmit the same observation through native confirmation. The Node process does not promise durable raw-observation storage or unattended L3 recovery.

## 4.5 Remaining acceptance gates

- PR #359 [MERGED]: the explicit Entity Core terminal-closeout regression passes for a completed UX `first_party_experience_review` task plus a distinct completed Risk `risk_review` task; a passing UX verification issues the terminal receipt, and an unverified UX result does not.
- PR #360 [MERGED]: idempotent recovery prunes expired observations and checks the eight-entry process-memory cap before restoring raw text; recovery and ninth-entry overflow fail closed at a full cap. Exact PR head `f4f3e500ea7292f7ccdec3cf6f7a8654b68399e9` passed 1,557/1,557 tests, TypeScript, build, server/API smoke, browser regression, isolated Function packaging and CircleCI; merge commit `9b47d159063c9fc1605c5e5194eacd363f10c0dc`.
- PR #361 [MERGED]: new search/page evidence binds source URL and retrieval timestamp into hashed content; Risk Auditor recomputes hashes and checks URL/allowlist, timestamp, Data Scout ownership, finance-research domain and freshness. Claim truth remains unassessed.
- Financial claim-candidate review [MERGED in PR #363]: Risk Auditor re-runs deterministic numeric financial sentence extraction over up to three exact official page captures; candidate references map to sourceFactIds. Numeric matches remain unverified; differing candidate values require human review; source independence, factual truth and conflicts remain unassessed.
- PR #369 [MERGED]: source-bound Quant scenarios consume one exact Risk-passed Data Scout candidate and preserve its evidence lineage through a separate Quant Risk review.
- PR #370 [MERGED]: owner-facing candidate selection is integrated into the existing Mission Control/Android approval path for Node Agent OS. Permitted real-source task acceptance, physical Android execution/recovery, Browser Agent OS parity and cross-runtime parity remain open.
- Physical paired-Android field acceptance remains open. CI has passed native-shell security tests and built the debug APK, but no physical handset run has been established.
- Broader cross-device durability and all-six-role/all-runtime operational acceptance remain open. After a local companion restart the owner must resubmit the observation; raw text is intentionally not durably stored.

## 5. Implementation sequence

1. **Contract audit:** inspect the current Node agent manifest, permissions, registered tool schemas, executor map, task-type allowlists, exact-handoff route, Android native approval bridge and tests. Confirm whether Quant deterministic tools and UX review tools are actually registered and executable for their respective roles. A skill description or Entity Core executor is not proof of a Node adapter.
2. **Quant slice [MERGED in PR #357]:** add only the Quant task creation allowlist and exact native approval path; bind one owner-supplied deterministic calculation to the task; require a separate Risk review and receipt.
3. **UX slice [MERGED in PR #358]:** add the separate hash-bound UX task contract, native approval dialog and Node-owned deterministic adapter; keep raw observations in a bounded, expiring process-memory map; add exact Risk review and receipt validation.
4. **Entity Core reconciliation [MERGED in PR #359]:** preserve the shared source-linked terminal receipt gate and exercise the UX `first_party_experience_review` + separate `risk_review` pair. Require complete task/receipt coverage, exact Node runtime references and a passed invocation-bound Risk verification; reject incomplete/failed/mismatched receipts.
5. **Data Scout source-capture integrity [MERGED in PR #361]:** bind source URL and retrieval timestamp into newly persisted evidence hashes; independently check content hashes, official URL allowlist, metadata binding, Data Scout ownership, finance-research domain and freshness. Keep publisher truth and cross-source corroboration explicitly unassessed.
6. **Financial claim-candidate review [MERGED in PR #363]:** independently extract bounded numeric financial statement candidates from up to three verified official page captures. Preserve candidate-to-sourceFactId mapping, conservative entity/metric/period/unit normalization, unverified numeric comparisons and mandatory human review for differing values. Do not claim truth, independence or verified conflicts.
7. **Multi-source search aggregation [CURRENT BRANCH]:** query configured public SearXNG nodes and DuckDuckGo concurrently; preserve provider status and per-result provider lineage; deduplicate exact publisher URLs; retain Google News RSS only as an explicit news-only fallback; record unverified search leads in Core only after the official-finance HTTPS allowlist check. Provider overlap is not source independence. See `docs/multi-source-finance-research-collection.md`.
8. **Acceptance:** run unit/integration tests for idempotency, body/schema rejection, wrong role/type, wrong source tuple, wrong mission, wrong target, unrelated queued task isolation, unrelated expired lease isolation, paused/revoked agent, missing model, missing tool binding, blocked/failed Risk review, duplicate approval, cancellation, process interruption and retry/resume. Run TypeScript, full tests, production build, built-server/API smoke, Chromium/auth/account-isolation, Android native-shell/debug APK and CircleCI.
7. **Evidence and limitations:** update the acceptance matrix with exact PR head and actual workflow results. Clearly distinguish deterministic fixture acceptance from live public-source truth, physical-device acceptance and measured real-task cohorts.

## 5. Explicitly deferred

- Generic multi-role handoff payloads or a generic "run any agent" endpoint.
- Commander or Evolution specialist execution.
- Browser Agent OS or Entity Core ledger unification.
- Cross-device sync/restart durability claims not proven by signed-session tests.
- Hosted worker deployment, trigger activation, recurring scheduling or always-on operation.
- Automatic Model Centre assignment, model loading or fallback.
- Any financial transaction, broker integration, trading or paper trading.

## 6. Definition of done

The Quant or UX role is operational in this Node handoff only when its exact owner-approved task can be created idempotently, run by the exact assigned specialist through currently authorized trusted tools, produce a source-owned artifact and complete invocation history, receive a distinct passing Risk Auditor receipt bound to the exact task/run/output, survive the specified interruption/retry tests, and reconcile to Entity Core through the bounded read-only projection. Anything less remains a documented capability gap.
