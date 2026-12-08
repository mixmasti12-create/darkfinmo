# Node Agent OS Quant Strategist and UX Intelligence Handoff — Implementation Plan

**Status:** Quant Strategist Node handoff implemented on this branch; awaiting CI and native acceptance. UX Intelligence slice remains pending  
**Base:** `main` at `f4391d15cf18a637c19f72c00659dba63906f629`  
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

**Proposed role/task pair:** `ux-intelligence` / `first_party_experience_review`.

- Accept only a bounded, explicitly user-supplied first-party observation. Preserve the existing 60–5,000 character observation boundary and the six declared dimensions: task clarity, accessibility, mobile layout, error/loading states, privacy/consent, and evidence/risk disclosure.
- Do not accept URLs as permission to browse, inspect live DOM, take screenshots, access telemetry/customer accounts, or claim WCAG conformance/usability-study results. No new browser automation authority is part of this task.
- Reuse the deterministic UX report generator and independent recomputation verifier where compatible with Node's tool contracts. If an equivalent trusted Node adapter does not exist, define and test a narrow adapter; do not expose generic Entity Core executors.
- Keep the raw observation ephemeral to the task execution path. Persist only the minimum report artifact, hashes, dimension/check status and exact source task/run/step/tool lineage required for audit; do not copy the raw observation into the handoff projection or shared ledger.
- Require a separate Risk Auditor task bound to the exact UX output and reviewer invocation. Completion requires the independent recomputation receipt.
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

## 4.2 Still pending

- UX Intelligence `first_party_experience_review` native-owner-approved task creation/run and separate Risk review.
- End-to-end native Android acceptance for the Quant and UX slices.
- Full CI, TypeScript, production build, Android debug build and complete regression results for this implementation branch.
- Entity Core end-to-end closeout acceptance for the expanded Quant → Risk task pair. The existing read-only projection and correlation contract already support the relevant specialist identity and separate receipt pattern, but that alone does not prove the whole UI flow.

## 4. Implementation sequence

1. **Contract audit:** inspect the current Node agent manifest, permissions, registered tool schemas, executor map, task-type allowlists, exact-handoff route, Android native approval bridge and tests. Confirm whether Quant deterministic tools and UX review tools are actually registered and executable for their respective roles. A skill description or Entity Core executor is not proof of a Node adapter.
2. **Quant slice:** add only the Quant task creation allowlist and exact native approval path; implement the smallest trusted Node adapters needed; bind source/calculation references and outputs; add exact Risk review and receipt closeout. Test all failure paths before adding UX.
3. **UX slice:** add the separate UX task contract and native approval path; reuse only deterministic review logic with a Node-owned adapter; keep observations ephemeral; add exact Risk review and receipt closeout.
4. **Entity Core reconciliation:** extend the bounded projection and closeout verifier only with allowlisted metadata for these two role/task pairs. Preserve runtime identity and reject mixed-runtime IDs, mismatched source tuple, missing receipts, stale receipts, failed checks and empty missions.
5. **Acceptance:** run unit/integration tests for idempotency, body/schema rejection, wrong role/type, wrong source tuple, wrong mission, wrong target, unrelated queued task isolation, unrelated expired lease isolation, paused/revoked agent, missing model, missing tool binding, blocked/failed Risk review, duplicate approval, cancellation, process interruption and retry/resume. Run TypeScript, full tests, production build, built-server/API smoke, Chromium/auth/account-isolation, Android native-shell/debug APK and CircleCI.
6. **Evidence and limitations:** update the acceptance matrix with exact PR head and actual workflow results. Clearly distinguish deterministic fixture acceptance from live public-source truth, physical-device acceptance and measured real-task cohorts.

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
