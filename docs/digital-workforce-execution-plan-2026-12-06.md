# DarkFinMo Digital Workforce — Execution Plan
Date: 11 December 2026
Status: active implementation plan

## Permanent architectural principle — Digital Workforce

DarkFinMo is to evolve from an AI-powered finance application into a governed, finance-first Digital Workforce: a coordinated organization of AI employees that performs delegated work through real, permissioned tools, verifies outcomes, keeps durable records and reports measurable results. This is an operating model, not a claim that AI has human-equivalent judgment, accountability or unrestricted autonomy.

The architecture remains additive. It must preserve DarkFinMo Entity Core as the central command and governance layer; the Universal Agent Runtime; the six canonical identities (Commander, Data Scout, Quant Strategist, Risk Auditor, UX Intelligence and Evolution Agent); the Model Centre; and separate Entity Core, Browser Agent OS and Node Agent OS identities, ledgers, private memory and tool authority.

Every employee capability must be demonstrable in its source runtime:

1. **Intelligence:** investigate, reason and make bounded decisions from supplied or retrieved evidence.
2. **Memory:** retain role-scoped knowledge, working context, history and checkpoints without merging private memories across runtimes.
3. **Execution:** invoke permitted, registered tools and verify that the intended operation actually completed.
4. **Communication:** send task requests, handoffs, progress and results through governed channels.
5. **Ownership:** carry an explicit task objective, scope, status and completion criteria; never claim completion because work was merely planned or delegated.
6. **Collaboration:** delegate bounded child tasks and consume only their completed, independently verified artifacts.
7. **Accountability:** preserve source lineage, inputs, timestamps, tool/model invocations, output hashes, failures, review receipts and restart/retry history.
8. **Improvement:** evaluate errors and failures, propose targeted changes and require controlled review before a change affects production authority.

The operating principle is: **an agent is operational only when it executes the assigned job, verifies the result and demonstrates what it accomplished.** A plan, model response, skill description, role prompt or completed-looking UI is not execution evidence.

## Latest implementation checkpoint — PRs #588–#591 (11 December 2026)

**Verified GitHub main:** `1bcaab3a85cc0c6692c839365c047540d6a11e84`. Post-merge DarkFinMo CI `48823508074`, CircleCI and GitLab backup mirror `48823508302` passed. Render deployment `dep-dce26jqvcj2c73cql0k0` is live on that exact commit as of 16:24:28 UTC. Production remains `darkfinmo-production` on the Free plan in Singapore with one instance and checks-pass auto-deploy.

### Complex Quant and Model Centre

- **Node Agent OS complex Quant — existing runtime path:** `agent-os/model-centre.mjs` registers and runs the Node-owned five-case synthetic complex Quant suite, persists the exact task/artifact and creates a distinct `risk.artifact.verify` task/receipt. The default `agent-os/model-centre.test.mjs` regression exercises the runner and v4 projection; after one qualified receipt and zero settled tasks, the recommendation remains `insufficient_task_samples`.
- **PR #588 — Entity Core complex Quant:** implements an owner-triggered five-case synthetic complex finance-calculation workflow through Entity Core's own task/run/model-invocation path, persists an exact account-bound artifact and requires a separate Risk Auditor review/receipt. This validates benchmark integrity and replay, not live market accuracy or forecasting skill.
- **PR #589 — Model Centre v4 complex gate:** matches receipts to exact task complexity/suite/runtime and keeps complex recommendations blocked until the matching same-runtime Risk-qualified receipt and at least five distinct settled complex tasks establish reliability and latency. The five benchmark cases are synthetic and do not count as five settled real tasks.
- **PR #590 — Browser Agent OS v4 complex projection:** adds Browser-owned complex receipt consumption only after exact suite, model digest, task/run/invocation lineage and same-runtime independent Risk checks. Browser, Node and Entity Core evidence stores remain separate.

### Entity Core Finance & News and Evolution

- **PR #591 — merged integration regression:** exercises the existing five-specialist Finance & News plan: Data Scout source capture; source Risk review; Quant analysis; Quant-output Risk review; Commander synthesis; UX Intelligence report review; final Risk report audit; Commander publication. Every executor is checked against the exact Business Capability Layer assignment.
- Evolution is invoked separately only after the same task is terminal. The test checks same-task/trace/checkpoint context, Commander/Evolution/Risk invocation lineage, a separate Risk review of the proposal and the Commander-human-approval boundary. It does not insert Evolution into the normal specialist dispatch graph.
- **Evidence limitation:** PR #591 uses synthetic task/checkpoint/trace records and a deterministic fake Model Centre. It proves that production dispatch-plan and Evolution review contracts are connected; it does not establish a real owner session that ran all six employees using permitted live source retrieval and a loaded browser-local model. That operational acceptance remains open until the real mission creates persisted specialist artifacts/invocations, exact Risk receipts, the report-bound UX review and the separate terminal Evolution review on the same task lineage.

### Current priorities

1. Run and verify one owner-initiated real Entity Core Finance & News mission through all five specialist roles using permitted source capture and an already-loaded/attested local model; require the complete task/run/artifact and Risk evidence before Commander publication.
2. Trigger Evolution separately against that exact terminal task. Verify the separate Evolution and Risk invocations and keep any proposal pending Commander/owner approval; no follow-up task, doctrine activation, permission, model-weight or production changes are permitted.
3. Collect at least five distinct settled complex tasks for each exact runtime/profile before a complex recommendation can qualify. Do not count synthetic benchmarks or import receipts from another runtime.
4. Continue negative-path, role-boundary, pause/revocation, unavailable-tool, stale-evidence, Risk-veto, cancellation, retry, interruption, host-loss and cross-device recovery acceptance per enabled Business Capability Layer work unit.
5. Measure Evolution proposals against subsequent settled outcomes before claiming improvement. Keep recurring schedules, hosted workers and L3/L4 commissioning inactive until free-tier budget, pause/stop, lease, retry, monitoring and recovery gates pass.

Earlier dated checkpoints below are historical implementation records; where their open/complete status differs from this section, this section is authoritative for the 11 December 2026 mainline.

### Current implementation checkpoint — post PR #490 and PR #491 (9 December 2026)

**Verified runtime application merge:** PR #466's Entity Core owner-review interface is merged on main as `883a9ffaa32507de65f8ace6007eaec6893dc5e7`. PR #464's nine-entry Business Capability Layer catalogue is merged as `a323b37095a29ee4187ed70a28486e6ea40aaa66`. The Entity Core owner-disposition service from PR #463 (`03b1a99d36c68be756c49e93d9fe195f29e13b0d`) remains separate from Node and Browser. PR #490 (`15a8b8183f350c4a5dd2a423e75dd8555afa90f4`) and PR #491 (`aef1f990f578b9e8cb8474aa7731e8bd9e37c117`) now add bounded real-source Quant/Risk execution acceptance to Browser Agent OS and Entity Core respectively.

**Accepted work:**
- **Node Agent OS:** synthetic six-role mission acceptance (PR #451), source-bound Quant workflow, Risk-gated readiness, process restart/checkpoint recovery, and a separate authenticated SQLite owner-disposition ledger (PR #454).
- **Browser Agent OS:** synthetic six-role Risk-gated mission acceptance (PR #460), source/candidate/Quant/Risk lineage, reload/fresh-Worker recovery, and a separate append-only IndexedDB-local owner-disposition ledger (PR #462). PR #490 adds a real SEC EDGAR Data Scout capture, a separate source Risk receipt, a Commander-supplied hypothetical deterministic Quant sensitivity, a second Risk recalculation/receipt and same-profile IndexedDB recovery. The SEC index did not supply the numeric assumptions.
- **Entity Core:** selected Data Scout → source Risk → Quant → quantitative Risk → Commander/report workflows; invocation-bound provenance; private workspaces and IndexedDB recovery; an account-bound append-only owner-disposition service (PR #463); and owner-facing review panel plus persisted Data Scout source-manifest/synthesis checkpoint (PR #466). PR #491 extends the real SEC EDGAR page-capture acceptance through Data Scout source Risk, Quant instrument-analysis and a distinct Quant Risk receipt. Market data/price history were unavailable, so forecast status remained `abstain`; no numeric market scenario was fabricated.
- **Business Capability Layer:** PR #464 defines nine capability entries and explicit accountable-role/runtime/work-unit assignments. The catalogue is a responsibility contract, not an executable permission grant and not proof that a capability has passed real-work L2 acceptance.
- **Shared governance:** six canonical identities, role-scoped workspaces, bounded tool contracts, independent Risk review, Evolution's evidence-gated proposals and descriptive cohort evaluators remain intact. Node, Browser and Entity Core keep independent authoritative stores, private memories and owner-decision histories.

**PR #466 validation:** exact head `f6a72718a803c940f94f09a8afb3f36220589b88` passed GitHub CI [48309503593](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48309503593): TypeScript, production build, built-server smoke and 1,708 tests (1,708 passed, zero failed). Browser regression [48309504571](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48309504571), CircleCI [workflow/job](https://app.circleci.com/workflow/38351975-88e1-49ca-84bd-c2d475084b62/job/bfd0548a-6d3a-4310-828c-57bcdb7f1550), and the isolated Agent OS Function bundle/standalone-handler package job also passed. The package workflow produced a build artifact only; no production Function, worker or trigger was deployed or activated. The general browser smoke workflow is not a dedicated UI interaction test of the new Entity Core owner-review panel; panel behavior is covered by source-contract tests and the full build, and should receive a dedicated owner-flow browser test in a later qualification increment if practical.

**PR #464 mainline checks:** GitHub CI [48307888567](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48307888567), Browser smoke [48307888642](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48307888642) and Android Companion [48307888447](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48307888447) passed. These prove the merged capability catalogue build and regression paths, not execution of all nine capabilities.

**Owner-disposition boundary:** Node PR #454 uses its own authenticated SQLite store; Browser PR #462 uses its own IndexedDB-local store and excludes owner decisions from cloud snapshots; Entity Core PRs #463/#466 use its own browser-profile-local state, signed-in account check, append-only service and owner UI. Entity Core candidate claims are reconstructed from the exact persisted Data Scout source manifest and must resolve to exactly one saved research memory referenced by both the task and passing Risk receipt. The memory ID, content hash and timestamp are retained. This does not establish claim truth, source independence, issuer authenticity, content reuse permission or Quant approval. Account binding is not cross-device sync.

**PR #490 validation:** exact head `6240969844bed2089bd68d4044965863ceb08573` passed dedicated Browser real-source acceptance [48359203284](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48359203284), full CI and isolated Function packaging [48359244578](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48359244578), Browser/account regression [48359244480](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48359244480) and CircleCI [workflow/job](https://app.circleci.com/workflow/cf7f8fba-692b-4ca1-ae6c-89df91f0e842/job/fbfe7203-c9cf-47d5-96b8-0e1dfd01dad1). Post-merge `main` CI [48360887357](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48360887357) and browser checks [48360887339](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48360887339) passed.

**PR #491 validation:** exact head `1750e861b86b2cc1b5ce21d689016d2e91b53227` passed the dedicated Entity Core real-source acceptance [48361128134](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48361128134), full CI/typecheck/tests/build/browser regression [48361128104](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48361128104) and [48361144338](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48361144338), Browser/product/auth/account-isolation checks [48361143798](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48361143798), and CircleCI [workflow/job](https://app.circleci.com/workflow/3df46699-2bef-450a-929e-e2c5bf0081f6/job/3d301a25-3878-49e6-847f-d50853f14e68). Both PR-head acceptances use deterministic search fixtures; the public SEC page itself was fetched through the production reader. A passing Risk integrity receipt does not prove external source truth, publisher authenticity, source independence or content-reuse rights. Post-merge main validation on `aef1f990f578b9e8cb8474aa7731e8bd9e37c117` passed full CI, TypeScript/tests/build/server smoke and isolated Function packaging [48361909495](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48361909495), browser/auth/account regression [48361909262](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48361909262) and CircleCI [workflow/job](https://app.circleci.com/workflow/dacc5da0-6e1e-4a88-adb7-8aadaf7af679/job/8715f45b-f482-4025-8df1-bd9584a3d183). The Function remained a build artifact only; no production worker/Function was deployed or activated.

**Operational maturity:** L1 and selected L2 workflows exist. Node and Browser synthetic six-role missions demonstrate bounded delegation, invocation, Risk review and evidence receipts; selected Entity Core finance research workflows are executable and now have owner review. Broad all-six-role real-work L2 acceptance across each runtime remains open. L3 autonomous departments and L4 organization management are not achieved.

**Next implementation sequence:**
1. Qualify the three independent owner-review paths on permitted real financial sources. Preserve publisher identity, source URL, publication date, event date and retrieval time separately; assess rights, authenticity, independence and corroboration independently.
2. Prove all-six-role L2 for real permitted work by role, task type and runtime, with persisted artifacts, independent verification and measured outcome quality. Keep synthetic acceptance labelled separately.
3. Qualify Model Centre v4 against eligible real settled-task cohorts with sample sizes, cohort definitions, reliability, latency and limitations. Do not promote models on synthetic results.
4. Prove host power-loss and cross-device persistence/recovery for Entity Core, Node and Browser; complete paired Android execution/recovery acceptance.
5. Keep monitoring, recurring schedules and hosted-worker commissioning inactive until explicit owner approval, least-privilege review, free-tier compatibility, restart/resume and rollback evidence. No paid always-on worker dependency.
6. Only after the earlier gates, commission bounded L3 department workflows; L4 remains a governed, owner-directed future target. No autonomous real-money trading.

### Earlier implementation checkpoint — 9 December 2026 (before PR #451 and later owner ledgers)

Verified `main` is `96a2a61ccf448901b7b5a031db55b08b5900476f`. Five bounded implementation increments are merged:

- **Commander failure diagnostics (PR #429, `0eefcc356a0653d25bdf2fc717fcca792862ee23`):** Node mission readiness exposes bounded terminal failures and Risk-rejected deliverables, full counts and truncation state; remains read-only.
- **Node Evolution outcome evaluation (PR #430, `debb33cfd3e2df2a0da3f1215b71a82077ab9dfc`):** Node-only metadata before/after indicators for Risk-passed, Commander-approved doctrine, using same-role/task-type/complexity cohorts, 30-day windows and five eligible terminal tasks per window. Descriptive, not causal.
- **Entity Core cross-runtime failure diagnostics (PR #432, `4afd5debbbf6a85022e052f422dec5a4c97d2e86`):** Browser/Node mission failures and completed Risk-rejected deliverables are distinguished, task references are mission-bound and visible detail is capped with explicit truncation.
- **Browser Evolution outcome evaluation (PR #434, `350ae20a25c68c2d07be1fa5ccdfc6e226907e12`):** separate Browser-ledger-only outcome report; it does not pool Node or Entity Core evidence.
- **Risk Auditor UX news provenance (PR #436, `96a2a61ccf448901b7b5a031db55b08b5900476f`):** independently verifies UX news evidence hashes, task/tool invocation lineage, allowlisted source URLs and publication/event/retrieval field preservation. It does not fetch or corroborate claims and leaves claim truth, publisher authenticity and source independence unassessed.

**Exact PR-head and post-merge validation passed** for PR #436: full tests, typecheck, production build, server/API smoke, Chromium regression, isolated Function package/standalone entry and CircleCI. Current `main` is fully green on GitHub CI [48232883436](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48232883436) and CircleCI [workflow/job](https://app.circleci.com/workflow/3c626fa2-21ba-44b9-aabd-9c33d93a449d/job/e3ae13df-a547-4178-975a-56af8f5c21d7). The isolated Function remains a build artifact; no worker is deployed or active.


## Autonomy levels and authority gates

- **L1 — Assisted employee:** understands work, researches, drafts, plans and recommends; the owner initiates and approves execution.
- **L2 — Bounded operational employee:** executes explicitly assigned tasks with its own permitted tools, checks results and persists work history/checkpoints. Each high-impact action still requires its defined approval.
- **L3 — Autonomous department:** coordinates multiple agents, monitors task outcomes and handles routine exceptions inside an approved mission, budget, policy and schedule. It is not equivalent to an always-on worker; it must be commissioned and measured.
- **L4 — Governed AI organization:** coordinates approved departments and long-running objectives, allocates only explicitly available resources, surfaces opportunities and proposes strategic improvements. It remains under the human owner's authority.

High-impact decisions, financial transactions, external communications, security/permission changes, paid resource consumption and production deployments require explicit approval appropriate to their risk. Autonomous real-money trading is excluded. Paper trading is also excluded from DarkFinMo's product scope.

### Free-tier and restart-resilience constraints

Initial deployment must remain free-first: no new paid APIs, always-on paid worker, automatic paid-model fallback or paid infrastructure dependency. Long-running work should be represented by durable source-owned task state, idempotency keys, append-only execution receipts and checkpoints so a process restart can resume from the last verified boundary. Foreground site-open execution and an explicit local companion are valid initial modes; neither may be described as an unattended L3 department. Recurring work remains opt-in and inactive until the owner commissions a supported scheduler.

### Eight-phase roadmap

1. Complete the six-role identity, permission, runtime, handoff and evidence foundation.
2. Give each executable role independently governed tool execution, exact-task run paths and separate Risk verification.
3. Establish role-scoped persistent memory, workspaces, durable checkpoints and restart/retry acceptance.
4. Introduce department-level collaboration with bounded task trees, handoffs and verified deliverable consumption.
5. Add real-world business workflow integrations within DarkFinMo's finance-first scope (research, financial analysis, software development, data management, operations, quality/compliance, monitoring and reporting); customer-facing or external actions remain approval-gated.
6. Add continuous monitoring and owner-enabled recurring workflows that remain compatible with free-tier hosting and process restarts.
7. Implement evaluated learning and bounded self-improvement with measurable before/after outcomes, independent review and rollback.
8. Develop organization-level coordination and resource allocation only after departments pass their operational, safety and reliability acceptance gates.

Progress through this roadmap is evidence-based, not percentage-based. Each phase is complete only for the roles, runtime and tasks that have passed their stated acceptance tests. Capability in one runtime does not imply the same capability in the other runtimes.

## Earlier validated repository checkpoint — 9 December 2026 (pre PR #451–#462)

**Verified main:** `7d7a02a1cc2cf9db11e3792ced6104ff68d5a66f` (PR #425 merge commit). The current post-merge checks for this exact main head remain pending/in progress: GitHub CI [48221950103](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48221950103), browser/account smoke [48221950100](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48221950100), and CircleCI [workflow/job](https://app.circleci.com/workflow/db756287-ec38-4097-bbb8-f64282a44f03/job/a830dd09-c55a-4409-9046-fc9248e18d7f). PR-head validation is recorded separately below. PR #425, PR #426 and PR #427 are merged; none changes the six canonical roles, Entity Core's central governance role, Universal Agent Runtime or the separation of Node, Browser and Entity Core ledgers/private memories.

- **Node Agent OS process-kill recovery — PR #407 [MERGED]:** exact head `7e71d1031d2a7b63f488838834661b711c2e65a7` passed GitHub CI [48189217481](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48189217481) and CircleCI. A synthetic Data Scout task and checkpoint survive worker SIGKILL and a fresh Node process reopening the same SQLite file after lease expiry; the old run is recovered, unfinished invocation interrupted and a new run created. This is a local process-recovery proof, not host power-loss, device or hosted-worker acceptance.

- **PR #409 — source chronology and rights boundary:** separate search-provider/page publication metadata and retrieval timestamps; reporting period distinct from event date; event dates and source reuse rights explicitly unassessed; chronology hash bound and independently re-extracted by Risk.
- **PR #410 — bounded source-value comparison [MERGED]:** exact-scope captured candidate comparison for agreement/conflict, within-source conflict identification, duplicate URL/candidate deduplication, hashed comparison receipt and independent Risk re-extraction. Multiple candidates remain ambiguous and no automatic Quant base is selected. Truth and source independence remain unassessed.

- **PR #413 — Data Scout standard-task Model Centre benchmark [MERGED as `761620ee67b23b844035a2b222c78cb124a1b1ca`]:** adds a versioned five-case synthetic benchmark for Node Agent OS Data Scout standard finance research. The benchmark runs only against an inspected installed local model with a valid SHA-256 digest, persists an actual Data Scout task/artifact and does not fetch live sources or execute research tools. Risk Auditor now invokes the registered `risk.artifact.verify` executor, independently replays the case scoring, checks suite/task/model/artifact identity and binds the receipt to the exact completed Data Scout run. The separate Risk task stores the real verifier tool result and invocation ID. Synthetic benchmark tasks are explicitly excluded from real settled-task cohorts and cannot unlock recommendations or model assignment. A passing Risk receipt proves deterministic scoring/artifact integrity only; it does not prove model factual accuracy, source truth, source-rights clearance, live research quality or forecast skill. Exact-head GitHub CI [48200250804](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48200250804) and CircleCI passed before merge.

- **PR #414 — Commander operational mission-planning acceptance [MERGED as `6cfc05841b86eb1edbc1bcb7deebc288f42d593b`]:** adds a deterministic end-to-end Node Agent OS test for one Commander `mission_planning` workload. Commander inspects a finance-only mission and uses its registered assignment tool to create a bounded Data Scout `finance_research` task. Commander task/run/checkpoint/tool-invocation evidence is persisted and a distinct Risk Auditor task invokes the actual registered artifact verifier and records an invocation-bound receipt for the Commander deliverable. The specialist assignment remains queued for separate authorised execution. Exact-head GitHub CI [48200105500](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48200105500) and CircleCI passed before merge. This proves one narrow Node Commander workload, not every Commander responsibility or department autonomy.


- **PR #416 — Commander Risk-gated mission closeout [MERGED as `82d72d77cfdb38640d37f357fff2f18af1f4a892`]:** adds a synthetic Node runtime lifecycle acceptance from Commander specialist assignment through Data Scout execution, pending Risk, a persisted exact Risk verifier invocation/receipt and a separate Commander closeout-review task. Readiness progresses `work_in_progress` → `awaiting_independent_risk_review` → `ready_for_commander_review` only after the target Risk receipt passes. A second Risk review verifies the closeout deliverable. The readiness projection never closes the mission and does not grant external-action authority. Exact-head GitHub Actions [48201774941](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48201774941), full browser regression, isolated Function packaging and CircleCI passed before merge. The synthetic search result proves orchestration and receipt lineage only, not live-source truth or quality.
- **PR #417 — Evolution terminal learning-evidence governance [MERGED as `bbcbb36409cf7a62744937b9830440fed35786d0`]:** makes the learning source index and persistent ledger reject queued/running/waiting-child tasks, unfinished runs and traces attached to nonterminal tasks. A completed task is not an eligible learning source until its independent Risk disposition is `passed` or `failed`; completed-but-pending deliverables and their runs/traces are omitted and rejected. Terminal failed/blocked/cancelled/expired outcomes remain available for operational post-mortems, and Risk-rejected completed work is distinguished from Risk-verified deliverables. Eligibility is rechecked when candidates are recorded and when Commander approves doctrine. Evolution stays advisory-only; no task execution or code/permission/deployment/model-weight authority was added. Exact-head GitHub Actions [48203577575](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48203577575), full browser regression, isolated Function packaging and CircleCI passed before merge.
- **PR #420 — Commander multi-deliverable closeout integrity [MERGED as `2dcc5274e7bc2ef9b7fa762f8b708ec70edd7305`]:** extends the Node Agent OS Commander readiness gate across multiple deliverables and separate Risk reviews. A review task is accepted only when its persisted `targetTaskId` matches the deliverable referenced by the invocation-bound receipt; evidence facts linked from the deliverable artifact are rechecked for current freshness at closeout, and stale or unavailable facts block readiness until the work is refreshed and reviewed again. Commander inspection now returns bounded task/trace summaries, keeps mission-wide counts and marks truncated detail arrays so its output remains within the Agent Runtime's 12 KB tool-result limit. Acceptance tests cover two deliverables/two independent Risk receipts, reviewer-target mismatch, evidence expiry, unchanged mission lifecycle and a 30-task bounded-inspection case. Exact-head GitHub CI passed typecheck, full repository tests, production build, built-server/API smoke and full browser regression; Android shell/debug APK, isolated Function packaging/standalone entry and CircleCI also passed. This is synthetic Node Agent OS acceptance, not live-source truth, all-role L2 or autonomous department management. Post-merge main GitHub CI is tracked separately and was still running at this documentation checkpoint.
- **PR #421 — Digital Workforce documentation checkpoint [MERGED as `b0bcbbcf031a333fc78fab2266ad3fc1a33b5f96`]:** docs-only refresh of the acceptance matrix and execution plan for PR #420. It did not change runtime behavior, permissions, workers, schedules, databases or deployment.
- **PR #422 — Browser Agent OS source-bound Quant/Risk recovery [MERGED as `7a420e28bebfd9712f31f17e6f2a3e1db7606297`]:** adds a real Worker/IndexedDB Chromium acceptance for the synthetic Data Scout → source Risk → exact candidate-derived `scenario_sensitivity` → page reload → separate Quant-output Risk verification → second reload receipt check. The test confirms persisted source/candidate lineage, deterministic input/result hashes, independent recalculation, exact reviewer invocation, Risk artifact and receipt. The synthetic fixture is explicitly not an RBI publication; claim truth and source independence remain `not_assessed`. Exact PR-head and post-merge core GitHub CI, parallel browser/account workflow, isolated Function artifact packaging and CircleCI all passed. The Function bundle was published only to the dedicated build-artifact branch, not deployed or activated.

- **PR #425 — Entity Core resolved source URL provenance [MERGED as `7d7a02a1cc2cf9db11e3792ced6104ff68d5a66f`]:** preserves original/requested, reader-reported final and publisher-declared canonical URLs as distinct values with explicit status metadata. Source-page URL lineage is hash-bound into chronology receipts, candidate review and Quant sensitivity; Risk independently re-extracts it and fails closed when source metadata changes. The reader's fallback URL is not represented as a publisher-declared canonical URL. Exact-head GitHub CI [48221521625](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48221521625), browser/account smoke [48221521622](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48221521622) and CircleCI passed before merge.
- **PR #426 — Evolution repeated tool-failure analysis [MERGED as `29700a6d6e90895b468cd2be5914bb45fc16ba69`]:** exposes exact failed invocation receipts to Evolution only when the same agent/tool/executor/error code appears in at least two distinct terminal tasks. Same-task retries do not count as independent recurrence. The learning engine and persistent core both revalidate the pattern; proposals remain inactive until independent Risk review and explicit Commander approval.
- **PR #427 — Data Scout public-page capture [MERGED as `235fdb1eaec212ee2d61facdcd95c37eecb31735`]:** extends owner-approved, manually claimed Data Scout re-research to use the existing same-origin bounded public-page reader. It applies the shared finance/news source allowlist; stores bounded retrieved page text as unverified evidence; preserves snippet-only results and failure reasons; excludes off-allowlist results; and keeps page-publication dates separate from search-index metadata. Exact-head GitHub CI/package artifact [48221068754](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48221068754), browser [48221068731](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48221068731), Android [48221068819](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48221068819) and CircleCI passed. The PR-head package was published as an isolated build artifact only; no production Function, worker, schedule or trigger was deployed or activated.

These additions preserve the six canonical identities, Entity Core, Universal Agent Runtime, Model Centre and separate runtime ledgers/private memories. PRs #413, #414, #416 and #417 do not activate a worker, recurring schedule, trigger, production deployment, external write capability, permission change or trading authority.

- **Entity Core Data Scout/source Risk:** captures a bounded HTTPS publisher-page excerpt with retrieval timestamp and SHA-256; candidate extraction excludes search snippets, rejects stale/invalid/tampered captures, and allows only one unambiguous entity/metric/period/unit candidate. The candidate remains unverified.
- **Entity Core Quant:** the trusted executor derives the sensitivity base from the exact Risk-passed candidate rather than accepting client/model input. Bull/base/stress values use deterministic arithmetic and are hypothetical, not forecasts, probabilities, price targets or recommendations.
- **Entity Core output Risk and Commander:** Risk independently re-extracts the candidate, recomputes sensitivity and checks the result digest. Commander closeout remains blocked until source Risk and quantitative-output Risk pass; report-level Risk still gates publication.
- **PR #404 reload acceptance:** exact head `d2631db8ed37d24063fadc67971371d8deb69d51` passed the synthetic end-to-end Finance & News workflow through actual app IndexedDB reload. It preserved task/trace/run identity, captured page hash, Risk-reviewed candidate, sensitivity, exact invocation hashes and verification receipts without repeating source reads.
- **Entity Core process-kill recovery — PR #405 [MERGED as `2af0e040b991d71e0fa8bceeef8ad9eea70a44f3`]:** exact head `33443fb81d1d478104b7a1387f16254964140ad5` implements a document-scoped execution identity and startup interruption of prior-document tasks after the exclusive profile lock is acquired. The persistent-profile Chromium acceptance SIGKILLs the Node worker and its Chromium descendants, restarts against the same browser profile, and explicitly resumes the original task. It verifies unchanged task/trace identity, a new execution-run ID, reuse of the completed public-search checkpoint (including a legitimate empty `sources: []` result without repeating the request), and completion of the existing Risk-reviewed report. Test inputs are synthetic and the proof is Linux/Chromium-specific; host power-loss and cross-device recovery remain unproven. **PR #405 validation:** exact-head GitHub CI [48189579992](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48189579992), browser smoke [48189579947](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48189579947), and CircleCI all passed before merge. The full CI included typecheck, repository tests, production build, built-server smoke, the complete browser regression and the isolated Function bundle/import/unauthenticated-trigger check. The bundle was published to the dedicated GitHub build-artifact branch only; it was not deployed to Neon. The post-merge main CI [48190103692](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48190103692) and browser smoke [48190103758](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48190103758) were pending/queued at this documentation checkpoint; CircleCI was pending.
- **Other runtime recovery:** PR #392 verifies Node SQLite close/reopen within one OS process; PR #394 verifies Browser Agent OS IndexedDB page reload, and PR #422 extends the Browser path through candidate-derived `scenario_sensitivity`, separate Risk verification and persisted receipt across two page reloads. These remain same-profile synthetic persistence tests, not OS process-kill recovery. Entity Core's tested same-profile Linux/Chromium process-kill recovery is accepted through PR #405. These fixtures do not prove source truth or market accuracy.
- **Remaining release gates:** finish post-merge validation of the latest `main` commit `7d7a02a1cc2cf9db11e3792ced6104ff68d5a66f`; validate permitted real-source claims, publisher corroboration, reuse rights and date provenance; complete all-six-role/all-runtime L2 acceptance and physical paired-Android UX/Risk acceptance; establish five distinct recent real settled tasks for every advertised Model Centre v4 cohort; prove cross-device durability; and complete isolated free-tier worker lifecycle, authentication, lease-expiry, retry and checkpoint-resume tests. L3/L4 autonomy and hosted worker activation remain unreleased.

**Safety and product scope:** Entity Core, Universal Agent Runtime, six specialist identities and Model Centre remain the canonical architecture. Runtime task/evidence stores and private memories stay separate. High-impact actions remain approval-gated; there is no autonomous real-money trading, and paper-trading is not part of the product. No worker/schedule, production secret, permission, database or Render setting is commissioned by this acceptance work.


## Live free-tier worker audit — 9 December 2026

The connected Neon organization reports the **Free** plan. Read-only inspection of the DarkFinMo production project's default `main` branch found the Agent OS queue and lifecycle tables present, but `agent_os_job_queue`, `agent_os_job_events` and `agent_os_job_execution_consent_events` each contained zero rows. The worker-slot table contains one empty sentinel row (`job_id`, `worker_id`, lease hash and lease expiry all null), not an active lease. Production has no deployed Neon Function and no function triggers. The `agent_os_worker` and `agent_os_execution_owner` Postgres roles are both `NOLOGIN`, non-superuser and cannot create roles.

An `agentosworker` Function package is deployed only on the isolated `agent-os-account-quota-validation` branch; that branch's compute is idle/suspended, has no triggers and has no dedicated worker credential. The production database compute being active is not evidence of an Agent OS background worker. No queue data, credentials, roles, triggers, functions, production settings or deployments were changed during this audit.

**Conclusion:** the free-tier design boundary is currently respected: no always-on production worker or recurring schedule is commissioned. The next worker step remains an isolated free-tier resilience test for authenticated enqueue/claim, lease expiry, retry and checkpoint resume. Any hosted worker or trigger activation still requires separate explicit approval.

## Prior repository checkpoint — 8 December 2026 (historical)

**Verified main:** `f35a4d402591d51b79bd05a87b04b5b7f7eda6dc` (PR #377 merged).

- **PRs #361–#365 — Data Scout research quality:** source-capture integrity is bound to exact URL/time/content hash; deterministic numeric financial-statement candidates are extracted for independent triage but remain unverified; free public-search aggregation records per-provider availability and discovery coverage; Research Desk displays that metadata without claiming provider independence.
- **PR #366 — restart checkpoint integrity:** Data Scout reuses a completed official-source checkpoint only when its source URL, research query, bounded extracted text, retrieval metadata and SHA-256 are internally consistent. Invalid saved content is refetched through the existing official-finance HTTPS allowlist. Regression tests exercise corrupted snapshots and interruption/retry of a multi-source bundle, ensuring only a verified completed source is reused.
- **PR #367 — governed Evolution follow-up:** a Risk-passed Data Scout research proposal can prefill a new owner-initiated request in Entity Core. The owner reviews the prompt and presses Send; the Evolution review itself never creates or dispatches a task. No doctrine, permissions, model weights or model assignments are changed.
- **PR #369 — source-bound Quant scenario:** Quant can derive a hypothetical sensitivity's base value only from one exact numeric claim candidate in the completed Data Scout artifact after that task passes its invocation-bound Risk source-integrity review. The source evidence fact is attached to the Quant artifact and a separate Risk review validates the exact candidate → calculation → output lineage. Candidates remain unverified and claim truth/source independence/cross-source conflicts remain `not_assessed`; the cases are not forecasts or investment recommendations. PR #370 adds the owner-facing Mission Control selector and Android approval/revalidation; that task executes through Node Agent OS.
- **PR #370 — Mission Control source-candidate selection and Android approval:** adds an owner-facing selector for exact Risk-reviewed Data Scout claim candidates, bounded candidate metadata in the Node mission projection, a derived-base bull/base/stress sensitivity template, native approval that displays the source lineage, and revalidation before task creation and execution. The Node server derives the base value from the exact source candidate; client-supplied base values are not accepted for this path. Candidate truth and source independence remain unassessed, and the result is a hypothetical sensitivity, not a forecast. The specialist task runs on Node Agent OS; Browser Agent OS parity was added separately in PR #374. Exact PR head c774305ba73052091913801e76fca1cd82628d25 passed GitHub CI, browser smoke and CircleCI before merge; merge commit e0dab9e74152690e4bf794fd1db627fae892ebc2.
- **PR #374 — Browser Agent OS source-bound Quant workflow:** adds an independent Browser Agent OS candidate projection and Mission Control selector. Candidates require the latest completed Data Scout task, exact task/run/artifact integrity, fresh hash-consistent evidence and a passed Risk receipt bound to the reviewer task/run/artifact/invocation with recomputed hashes. Quant derives its base value from the exact Browser-ledger candidate, stores source lineage, re-resolves it at execution and bypasses cached source-bound checkpoints. Risk Auditor re-resolves and checks the exact candidate → evidence → calculation → output chain. A newer completed but unreviewed Data Scout task suppresses older candidates. Browser uses its own IndexedDB ledger; no Node or Entity Core ledger is shared. Exact PR head `5faa5df605742d555fb5737f4277eead54259a9d` passed 1,580 repository tests, TypeScript, build/API smoke, browser/auth/account isolation, Android shell tests/debug APK and CircleCI before merge. Merge commit `b3e64cba58224dcc0c303fec10e593fabfbbf1f9`.
- **PR #375 — source-capture eligibility hardening:** restricts Browser Quant candidates to Data Scout artifacts whose trusted tool output is marked `user_supplied_local_import`; free public-search snippets remain discovery leads and cannot provide a Quant sensitivity base. A hash-consistent negative test covers the exclusion. Exact PR head `ea03929bb64f1370b76345eeefc5128622ee7863` passed GitHub CI, browser/auth/account-isolation and CircleCI before merge. Merge commit `5bf28cff64375c22e6eb7bb1ce9d472885084e64`. Post-merge main GitHub CI, browser/account-isolation smoke and CircleCI also passed.
- **PR #377 — evidence-bound Commander mission readiness:** adds a read-only readiness projection to Node Agent OS mission inspection and the Node/Android handoff snapshot. A deliverable counts as Risk-verified only when its target artifact/hash/run, Risk reviewer task/run/final artifact and exact persisted verifier invocation/output are bound to one passed receipt; the invocation output hash is kept distinct from the reviewer task's final artifact hash. Mission Control displays verified/total deliverables, pending/failed work, completed Risk reviews, critical veto and stale-evidence warnings. Readiness explicitly returns missionCompletionChanged=false; it does not close or complete the mission or authorize external action. Node Agent OS only; no cross-runtime ledgers are merged. Exact PR head cc84961a415e02d508d5eabc475d642e4b34fc2c passed GitHub CI, full browser/auth/account-isolation, CircleCI and isolated Function bundle/entry-point validation before merge. Merge commit f35a4d402591d51b79bd05a87b04b5b7f7eda6dc. Post-merge main CI/browser workflows were running at this checkpoint.
- **Operational status:** L1 is substantially present. PR #451 now exercises all six role-specific model paths in one synthetic Node finance mission and reaches read-only Commander readiness only after four separate invocation-bound Risk receipts; this strengthens mission-level acceptance but does not establish all-six-role L2 on real permitted work or cross-runtime parity. L3/L4 remain unreleased. There is no qualifying five-task real Model Centre v4 cohort, and no physical Android field trial is claimed.
- **Free-tier worker boundary:** production Neon remains uncommissioned (no production worker Function or trigger). The isolated `agentosworker` Function is a validation deployment only; no trigger or separate restricted worker login is configured. No always-on worker, paid infrastructure or recurring schedule was activated.

The Node/Android and Browser Agent OS owner-facing source-candidate workflows are merged, and Commander has a read-only evidence-bound closeout-readiness projection. PR #420 now accepts synthetic multi-deliverable closeout, exact reviewer-task target binding, stale-evidence withdrawal and bounded inspection output. The next gate is to validate these controls on permitted real mixed-task missions, including failure/cancellation, pending work, critical vetoes and restart/recovery; the accepted synthetic regression does not prove the behaviour against live-source workloads. Continue permitted real-source validation of both Quant paths, including source-mode eligibility, source expiry/change, newer-unreviewed-task suppression, tampered receipts and recovery. Entity Core integration remains a separate future scope. Continue with all-six-identity real work, claim-level corroboration, qualifying Model Centre cohorts, cross-device/restart and physical-device tests, and isolated least-privilege worker validation. Synthetic tests and deterministic examples are necessary code evidence but do not replace real-task operational acceptance.

## Prior detailed implementation checkpoint — PR #360 baseline (8 December 2026)

**Latest main checkpoint after PR #360:** `9b47d159063c9fc1605c5e5194eacd363f10c0dc`. PR #351/353 provide native-confirmed Entity Core → Node mission creation and bounded Node-native receipt reconciliation. PR #355 provides native-approved Node Data Scout → separate Risk Auditor execution; PR #357 adds owner-approved Quant calculation after the exact Data Scout Risk pass, followed by a separate Risk review of Quant output. **PR #358 is now merged:** it adds the native-approved UX Intelligence Node lane to the same source-linked finance-only mission. The owner supplies a bounded first-party observation in the Coordination panel; Android displays the exact text in a native approval dialog; Node persists only the SHA-256 hash and exact dispatch lineage; raw text is held in a bounded eight-entry process-local map for at most 15 minutes and actively deleted; successful completion deletes it immediately. The model receives only the task-bound hash and can call only the registered deterministic six-dimension mention-index adapter. A separate Risk task checks the output hash, observation-hash binding, fixed labels/prompts/caveats, timestamp/character bounds and absence of extra/raw-text fields. It does not establish semantic accuracy, inspect a live site, or certify accessibility/usability. PR #358 passed 1,554/1,554 tests, TypeScript, production build, built-server/API smoke, full Chromium regression, authenticated browser/account-isolation, Android native-shell security tests/debug APK and CircleCI; exact-main post-merge CI, browser/auth and Android workflows also passed. Merge commit `fa586e4d91cd58a7a8f69493e1306f71ac35b62f`. The integration fixture is deterministic; physical Android field execution is not claimed. No worker, trigger, hosted scheduler, paid infrastructure or production deployment was activated.

**PR #357 — Quant Strategist native Node handoff [MERGED]:** Adds an owner-approved Quant task to the exact Entity Core-origin Node mission, only after the exact Data Scout task has passed a separate Risk Auditor artifact-integrity review. The owner supplies one registered deterministic calculation; Node exposes only that calculation tool, and the trusted adapter enforces exact input equality. A separate Risk task verifies the Quant artifact, stored calculation hashes and independent recalculation. The task remains a bounded arithmetic/scenario operation; it does not consume raw research to produce general financial analysis, price forecasts, probabilities or investment instructions. Merge commit `413eca7a70ebdf5db6bb5e6614e9c8c9b0f33ef7`.
**PR #358 — UX Intelligence native Node handoff [MERGED]:** Implements owner-approved `first_party_experience_review` in the existing Entity Core-origin Node mission. Raw observation text is sent through the paired native approval bridge, normalized and hashed by Node, then held only in an eight-entry process-local map with a 15-minute deletion timer. Only the observation hash and dispatch lineage are persisted in task input; the model receives no raw text and can call only `ux.observation.review`. That trusted adapter returns a deterministic six-dimension mention index with fixed metadata and caveats. The owner must resubmit the same observation through native approval after process restart/expiry; the Node service recovers only the exact task after its own persisted lease expires. A separate Risk Auditor task validates exact artifact/run integrity, hash lineage and the fixed sanitized schema. **Exact PR head** `55f7cba023325a91f9e05c0c4026a94666d65324` passed 1,554/1,554 tests, TypeScript, build, server/API smoke, Chromium/browser regression, authentication/account isolation, Android native-shell security tests/debug APK and CircleCI. **Post-merge exact-main CI, browser/auth and Android workflows passed** on merge commit `fa586e4d91cd58a7a8f69493e1306f71ac35b62f`. The review indexes topics mentioned in the supplied text; it is not semantic UX evaluation, live-site inspection, a usability study or WCAG conformance. Physical-device field execution is not claimed.

**PR #359 — Entity Core terminal closeout for Node UX + Risk [MERGED]:** Adds two deterministic reconciliation cases for the exact `ux-intelligence` / `first_party_experience_review` task and separate `risk-auditor` / `risk_review` task. A complete task/receipt set produces a terminal Entity Core receipt only when the UX execution receipt carries a passed Risk verification reference; a completed Risk task without that passed UX verification does not close the source task. Exact PR head `4fd7b0c8817125c6d7354f42f4f42ae19dbf47dc` passed 1,556/1,556 tests, TypeScript, production build, server/API smoke, full Chromium regression, isolated Function packaging and CircleCI. Merge commit `0d7a7da012a0a0c1a0f6ce0293002b590677dd0e`. The fixture validates Entity Core reconciliation logic; it is not a physical Android run.

**PR #360 — UX observation memory-cap recovery [MERGED]:** Closes a boundary edge case where retrying an existing idempotent UX task after its observation expired could exceed the eight-entry process-local map. The server now prunes expired entries and, if the existing task is not already represented and all eight slots are occupied, rejects recovery with HTTP 429. The regression test fills the eight entries, attempts recovery of the expired original, then attempts a ninth unique observation; both are rejected, while the original persisted task input remains hash-only. Exact PR head `f4f3e500ea7292f7ccdec3cf6f7a8654b68399e9` passed 1,557/1,557 tests, TypeScript, production build, server/API smoke, full Chromium regression, isolated Function packaging and CircleCI. Merge commit `9b47d159063c9fc1605c5e5194eacd363f10c0dc`.

**Post-#293 workforce checkpoint — 7 December 2026:** The following changes are now present on `main` after the earlier Model Centre/Data Scout checkpoint.

**PR #297 — Quant Strategist synthesis in governed execution:** The real Finance & News instrument-analysis path may invoke bounded local synthesis through the scoped Model Centre only when the owner-selected browser WebGPU model is already loaded. Deterministic quantitative analysis remains authoritative. The synthesis is non-directional, source-referenced commentary; it cannot introduce numeric market claims, targets, trading instructions or buy/sell/hold recommendations. The execution run, persisted invocation ID and output hash are exact-linked, and Risk Auditor reviews the same synthesis and hashes its output. Merge commit `5b5c2be362f6ef6e05c82c9663ce65dfa8248eac`. This is a bounded optional commentary path, not forecast validation or investment advice.

**PR #302 — local recovery ordering and mobile accessibility test stability:** Entity Core now surfaces its durable local recovery snapshot before waiting for optional Commander/Agent OS handoff reconciliation. The profile execution lock remains held until that reconciliation completes. The mobile Axe test waits for the page transition to settle before evaluating contrast. Merge commit `6d433e98a420d309c062808f0051571dc588ee35`.

**PR #306 — site-open auto-run boundary clarification:** This was a documentation correction describing the already-present opt-in Browser Agent OS coordinator, not activation of a hosted worker. It starts in Assist mode; an owner must explicitly enable auto-run. While the page is visible and online, it checks at 60-second intervals, uses an exclusive cross-tab lock, and processes at most one explicitly marked finance task per tick. It requires the already-loaded browser-local model to match the task's model assignment, never loads/downloads a model or performs hosted fallback, and pauses when the page is hidden/closed/offline or prerequisites fail. The scoped path can ingest validated finance-search results and allowlisted public source leads, create separate Risk review work, and invoke a bounded Evolution learning review after the required mission tasks are terminal. Evolution proposals remain inactive until Commander approval. This is foreground, site-open browser coordination—not an unattended service, 24/7 executor or L3 department. Merge commit `f22061a165c62c0bea8603b53b3b00301b8bccf2`.

**PR #310 — startup recovery and conversation hydration:** Entity Core now exposes a readiness barrier during startup. It resolves after the durable local task snapshot is applied but before the optional cross-runtime handoff read finishes. The profile execution lock remains held through that reconciliation, so the barrier only enables read-only conversation hydration; it does not allow another task to start early. Conversation history is refreshed after recovery, and the app opens the exact originating conversation for the newest eligible interrupted task before falling back to the newest history row. Eligibility requires a saved execution plan, an eligible local capability, no Commander handoff linkage and fewer than three resume attempts. The browser regression waits for the original submit callback to settle, verifies the task's waiting state before simulating interruption, creates a newer empty conversation, and proves reload reopens the older interrupted task's conversation with its recovery panel visible. Merge commit `aaccd52a5ebe81be8798cb25106090fd68061368`; exact PR head `333aa615ea71a9537dafc538323b349942dc013f`. PR-head validation passed push CI [47891874881](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47891874881), pull-request CI [47891888112](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47891888112), dedicated browser/auth/account-isolation [47891888191](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47891888191), CircleCI [workflow/job](https://app.circleci.com/workflow/637d4ed7-5c58-4468-ae6f-838e92bdddf8/job/dd36b1d7-1dea-48a3-85b0-d9b1e33e87ed), and isolated Agent OS Function packaging/standalone-entry artifact checks. Post-merge validation passed main CI and the Function artifact publication [47892593208](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47892593208), browser/auth/account-isolation [47892593229](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47892593229), and CircleCI [workflow/job](https://app.circleci.com/workflow/c72ed288-db1b-4396-83a2-553e19082a14/job/415b7742-6e31-4301-a386-2f8616f5367a). The Function package was published as a build artifact only; no worker or Function was deployed or activated.

**PR #314 — Entity Core UX report integrity [MERGED]:** The UX Intelligence first-party observation index now runs as a dependent two-role workflow. Risk Auditor recomputes the six-dimension report from the same ephemeral observation and records a task/run/step-bound integrity result; Entity Core refuses completion without a persisted passing review. This verifies report integrity only, not live-site behavior, WCAG conformance, usability or underlying financial claim truth. Merge commit `874bb9bf4effab25658189a0105502d37f59ee62`.

**PR #315 — exact Browser Agent OS automatic task claim [MERGED]:** The site-open coordinator passes its exact selected task ID to the persistent IndexedDB claim transaction, which validates that ID and explicit `autoDispatch === true` before changing task status and creating a lease. Manual dispatch remains backward-compatible. During validation, two Entity Core UX workflow defects were also corrected: a legitimate first-turn input wait is preserved only after both task and prompt are persisted; and the bounded observation is now built before dispatch and passed unchanged to both UX Intelligence and Risk Auditor. Exact PR head `44bef058fa577ba843b329647cea28d7fa4e80a0` passed TypeScript, the 1,495-test suite, production build, built-server/API smoke, full Chromium regression, authenticated account-isolation, CircleCI and isolated Neon Function bundling/standalone-entry tests. Merge commit `4c495bd4248274f7593ef73a76a3731ca9c978fe`. The Function was packaged as a build artifact only; no worker, trigger, hosted scheduler, production deployment or trading capability was activated. Post-merge validation on exact main commit `4c495bd4248274f7593ef73a76a3731ca9c978fe` passed repository CI (1,495/1,495 tests, TypeScript, production build, built-server/API smoke and full Chromium regression), authenticated browser/account-isolation, isolated Function bundle/standalone-entry/artifact publication, and CircleCI.

**Current release boundary:** Entity Core has risk-gated Finance & News and general research publication flows, browser-local document analysis, and selected read-only GitHub/Render reporting. Browser Agent OS has owner-opt-in visible-page execution and targeted Data Scout/Risk/Quant/Evolution gates. Node Agent OS now supports three bounded Entity Core-origin operational lanes: (1) native-approved Data Scout public finance research followed by a separate Risk Auditor artifact review; (2) native-approved Quant Strategist deterministic arithmetic/scenario execution against the exact Data Scout task after its Risk review, followed by a separate Risk review of Quant output; and (3) native-approved UX Intelligence first-party observation indexing followed by separate Risk artifact/hash/schema review. All three preserve source-owned Node task/run/tool/model/verification receipts, read-only Entity Core projections and runtime-local ledgers. PR #359 is merged and its regression tests now prove the UX task plus separate Risk task can issue an Entity Core terminal receipt only with a passed UX verification reference; the pending-verification case is refused. This is a deterministic reconciliation test, not a physical-device field test. PR #360 is merged: the Node service prunes expired process-local observations and checks the eight-entry cap before an existing idempotent UX task can repopulate expired raw text. When all eight entries are occupied, recovery and a ninth distinct observation both fail closed with HTTP 429. Persisted task input remains limited to the observation hash and dispatch key. Node handoff evidence uses deterministic local model/search fixtures and synthetic source content; search leads are not claims verified against original publishers. No hosted worker, recurring schedule, production trigger, paid always-on worker or production deployment has been enabled. Model Centre v4 advice remains gated on real role/runtime/task cohorts; no qualifying five-task real cohort has been established. L3/L4 autonomy, all-six-role/all-runtime acceptance, claim-level factual corroboration, cross-device durability, physical Android execution/recovery acceptance and hosted-worker commissioning remain open. No real-money trading or paper trading is authorized.

**Latest main in this checkpoint:** `4899d6813dc8af7bc8b78cb21536500eff50be1c` (PR #369 merge). The older implementation history below is retained as historical context.

PR #267 closes one bounded Entity Core → Commander → Browser Agent OS → Entity Core mission loop. Chromium exercised the browser runtimes, IndexedDB stores, permission gates, registered tools, Browser Coordination Bus and Entity Core terminal-closeout code. Three specialist tasks and three separate Risk Auditor reviews yielded six correlated terminal receipts; the source-owned receipt persisted in Entity Core IndexedDB, remained immutable and survived reload. The Risk verification trace uses the exact reviewer task/run completion timestamp, preserving strict run-window checks while eliminating a clock-boundary race. Exact PR head `893a0536609d0a1cdb9c91c14c0a178c81bb7a9f` passed full GitHub CI, Chromium/browser smoke and CircleCI before merge.

PR #268 synchronized the acceptance matrix and execution plan after that closeout.

PR #269 added Node Agent OS Model Centre advisory policy v3: role-specific task validation; routine recommendations require at least five recent agent-wide measured invocations and rank by median latency after quality gates; standard tasks remain quality-first; complex tasks remain blocked pending a dedicated complexity benchmark. Optional latency and installed-model-storage ceilings fail closed; cost is not measured. No model is auto-assigned or invoked.

PR #270 records the free-tier worker acceptance boundaries.

PR #271 brings the same pure task-aware policy v3 into Browser Agent OS/Mission Control. Browser commissioning now runs and persists the same seven-case synthetic Digital Workforce readiness suite as Node. Mission Control can recommend from the browser's own installed-model list, benchmark receipts and role-filtered invocation ledger, while preserving that browser-local private history and performing no assignment, model loading, inference or fallback. The same routine/standard/complex policy and optional measured latency/storage bounds apply; task-specific performance and complexity-specific benchmarks remain open. Exact PR head `ca64b2100889bc119043b5e490df235a459284ca` passed PR-triggered full GitHub CI [47816814883](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47816814883), dedicated browser smoke [47816814805](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47816814805), CircleCI and isolated Function package/entry-point tests.

PR #275 adds Entity Core task-aware recommendations for the browser-local WebGPU and explicitly paired local Agent OS providers. The browser path remains bound to Entity Core's own private IndexedDB invocation ledger and shared browser readiness receipts. The paired-local path delegates to Node Agent OS `POST /models/recommend`, preserving its own inventory, benchmark and invocation history and Commander/`models.manage` authorization. The Android bridge's exact POST allowlist and request validator protect the added route. No recommendation changes an assignment, loads a model, starts inference or enables fallback. Exact PR head `37275ce891fe30a6e782fb4f8a15325867940f72` passed GitHub CI [47822859036](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47822859036), browser/auth/account-isolation [47822859072](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47822859072), Android Companion [47822859038](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47822859038), CircleCI and the isolated Function bundle/standalone-entry test. Post-merge main validation on `e73d810f6562b8c3f51001d9967dbab7f30064d8` passed full CI and isolated Function packaging [47823536908](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47823536908), full browser/product/auth/account-isolation [47823536929](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47823536929), Android Companion [47823537278](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47823537278) and CircleCI [workflow/job](https://app.circleci.com/workflow/3de53f4e-9203-48b6-be47-840705863237/job/564ba200-e3de-4b0f-816b-8a384b7359b9). The isolated Function bundle was published as a build artifact only, not deployed or activated.

**Task-scoped model-evidence checkpoint — 7 December 2026:** PR #278 adds the shared evidence projection contract; PR #279 adds the Node Agent OS SQLite adapter; PR #280 adds the Browser Agent OS IndexedDB adapter; and PR #282 adds the Entity Core canonical task-evidence migration/read path. The three runtime histories remain separate. Node, Browser and Entity Core can now produce task-linked evidence with explicit task complexity where the corresponding task store supports it, terminal outcome and model-invocation outcome kept distinct, privacy-minimised metadata, runtime ownership checks and freshness/replay handling. This is observability, not yet task-specific model selection: Model Centre v3 still does not consume those cohorts. PR #281 was closed as superseded after PR #282 landed; none of its conflicting code was merged.

**Model Centre v4 rollout — 7 December 2026:** PR #284 adds the shared advisory v4 policy, PR #285 hardens runtime/role ownership for readiness receipts, PR #286 adds Node Agent OS task-evidence cohorts, PR #287 adds Browser Agent OS task-evidence cohorts, PR #288 connects Node Agent OS to v4, and PR #289 connects Browser Agent OS and Mission Control to v4. Node and Browser v4 use their own local task, run, invocation, model and readiness records. Routine recommendations require at least five recent distinct tasks in the exact runtime/role/task-profile/complexity/provider/model cohort, a 30-day evidence window, same-runtime/same-role readiness, at least 80% equal-weight per-task invocation reliability and finite measured latency. Unclassified tasks are blocked; standard and complex tasks require dedicated versioned benchmarks and Risk Auditor-reviewed receipts. Recommendations remain advisory: no model assignment, download/load, inference or cloud fallback occurs. Monetary inference cost remains not_measured.

**Entity Core Model Centre v4 — PR #291 merged:** Entity Core now has a browser-local WebGPU v4 recommendation path. It persists its own seven-case readiness receipts in an IndexedDB v3 store, records execution-run identity on model invocations, and builds routine cohorts from authenticated account-owned canonical tasks plus Entity Core's own invocation and independent-review records. A task contributes only when the model invocation is attached to its canonical task/run and the Risk Auditor has passed a review of the same employee output in the same run and trace, with valid review hashes and a fresh review timestamp. The path uses the shared advisory v4 policy, exact capability/provider/model/complexity cohorts, a 30-day evidence window, five-distinct-task minimum, 80% equal-weight per-task reliability and measured latency. No Node or Browser Agent OS private history is reused. The explicitly paired local Agent OS provider remains on its separate v3 path and uses Node-owned evidence. The browser v4 selector evaluates the currently loaded WebGPU model only, not the full installed inventory. Entity Core's v4 evidence adapter now recognises six explicit Risk review scopes across four producer roles: Data Scout source provenance, Quant Strategist quantitative-output integrity, UX Intelligence experience-report integrity, and Commander report/public-research/connected-system report integrity. Risk Auditor remains the independent verifier and Evolution remains advisory-only. This expands scope eligibility, not real-task evidence: each exact cohort still needs five recent distinct settled tasks, matching readiness, at least 80% per-task invocation reliability and finite measured latency. Entity Core readiness/invocations remain local to that browser profile and are not cross-device synced. Exact PR head `133e5407add0b85b4993e04366b32da707f03c63` passed TypeScript, the 1,204-test suite, production build, built-server/API smoke, full Chromium regression, separate mobile/auth/account-isolation checks and CircleCI before merge. Merge commit `c7e5341617a3d0cf37d7111556a8839ab3f905f6`. The merged endpoint does not prove that a five-task real cohort exists or that a model recommendation is currently available.

**Agent-specific Model Centre boundary — PR #292 merged:** The Universal Agent Runtime no longer exposes the mutable shared Model Centre to each handler. It gives each execution step a scoped facade that binds generate and streaming calls to the immutable employee ID, task ID, execution run ID, exact step ID and owner's selected provider. Calls without an execution run are refused; handlers do not receive provider-mutation or recommendation methods. This secures invocation attribution for future and current model-backed handlers; it does not claim every specialist job is already model-backed. PR #292 exact head `a9584b944c195785f9e772c3abd4264ac44cfce6` passed full repository CI, browser/product/auth/account-isolation acceptance, Android Companion, CircleCI and the isolated Agent OS Function package/entry-point artifact check. Merge commit `d93ad975697530a17a13a9d802f9120ac4719b45`.

**Data Scout local synthesis — PR #293 merged:** Entity Core's general public-research and Finance & News Data Scout steps now pass already-retrieved HTTPS source records, bounded excerpts/snippets and separate publication/retrieval timestamps to the role-scoped Model Centre when the explicitly selected browser WebGPU model is already loaded. The model cannot browse or fetch URLs, use outside knowledge, invent missing figures/dates, or return investment instructions. Summary and findings each require citations to the exact S1–S6 source set; unsupported citations and unrecognized fields are rejected. Evidence gaps remain explicit. The synthesis is accepted only when the Model Centre confirms that the model invocation is persisted and returns the exact invocation ID and SHA-256 output hash. Bounded report content, model identity, citations and invocation references persist in a task checkpoint; Risk Auditor stores hashes/invocation references and the cohort reader requires an exact match to the same Data Scout step, invocation and model output. If no loaded browser-local model exists, source retrieval still succeeds but synthesis is recorded as unavailable; there is no auto-load, hosted fallback or provider switching. Exact PR head `b602158aaa942d0ff9049fa1a4a21ea711f9b748` passed typecheck, full repository tests, build, server/API smoke, full Chromium regression, browser/product/auth/account-isolation, Android Companion, CircleCI and the isolated Function bundle/standalone-entry artifact check. Merge commit `0010f873729d506a4cb067fea1fe48153b5bd0bd`. This is source-linked local-model synthesis, not independent proof that publisher, issuer or market claims are true; factual corroboration remains open.
 
**Live worker checkpoint — 7 December 2026:** Neon production is a Free-plan project in `aws-ap-southeast-1`. Its production branch contains the durable queue, consent, event and worker-slot schema, but live read-only queries found zero queue jobs, zero lifecycle events and zero active slots. Worker and execution-owner roles are non-login; there is no dedicated worker login, production Function or production trigger. An isolated child branch has `agentosworker` deployment 7 on Node.js 24, but no trigger or worker login. The worker code includes bounded leases, retries and resumable source/calculation checkpoints; tests confirm completed checkpoints can be reused. This is prototype/test evidence, not a live hosted executor. Render's current Free website services remain connected to older GitLab mirror/release branches with auto-deploy disabled; no Render background worker or cron service is active.

PR #318 closes the site-open Browser Agent OS lifecycle acceptance gate with a deterministic, synthetic Chromium workflow and exact post-merge validation. PR #332 and PR #335 now add invocation-bound Risk receipt lineage in Node and Browser Agent OS respectively. The remaining implementation slices are listed under “Next implementation gate — real evidence, all-role execution and restart acceptance” below; these gates remain open.

The cross-runtime browser acceptance uses a deterministic injected model and synthetic source content. It does not prove live research quality, factual market truth, physical Android acceptance, cross-device durability or always-on execution. It covers one six-task workflow, not every job of all six identities across all runtimes.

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

## Business Capability Layer

The Business Capability Layer turns the six canonical employee roles into governed business workflows. It defines what DarkFinMo can deliver; it does not add new agent identities or replace Entity Core, the Universal Agent Runtime, the six specialist roles or Model Centre. Capabilities are composed across employees according to task ownership, specialist permissions and independent review.

### Capability domains and rollout order

| Capability domain | Intended work | Current implementation position |
|---|---|---|
| Research and intelligence | Market, issuer, company, industry and finance-news research with source provenance, publication/event dates and retrieval timestamps | Partial: Data Scout has public-research and Finance & News collection paths; Browser Agent OS adds a narrow same-origin free-search adapter for approved manual follow-ups, but search results remain unverified leads and claim-level factual corroboration and qualifying real-task cohorts remain open |
| Software development | Inspect repositories, explain code, prepare scoped changes, run tests and prepare reviewed deployments | Partial: repository/service integrations and coding assistance exist; unrestricted repository writes, production changes and autonomous deployments are not enabled |
| Data management | Import, profile, validate, transform, retain and trace datasets and documents | Partial: bounded browser-local file/document analysis and finance data workflows exist; broader governed data lifecycle automation remains open |
| Financial analysis | Fundamentals and market analysis, deterministic calculations, risk/reward, scenarios and uncertainty-aware forecasts | Finance-first: selected analysis paths exist; PR #344 demonstrates one synthetic deterministic calculation with independent Risk review after browser reload. Deterministic calculations remain authoritative; this does not validate live forecasts or prices, and no trade execution or broker-order capability is enabled |
| Workflow automation | Decompose objectives, route tasks, coordinate handoffs, run approved bounded workflows and recover from interruption | Partial: typed handoffs and owner-opt-in site-open browser execution now include DS/UX research and completed Quant calculation Risk reviews before Evolution learning; the Chromium acceptance proves a synthetic reload-recovery path. Hosted always-on workers and recurring schedules remain uncommissioned |
| Compliance and verification | Review evidence, provenance, calculation integrity, policy boundaries and deliverable quality | Partial: Risk Auditor independently reviews selected Data Scout, Quant Strategist and UX outputs, and Commander Finance & News report integrity before publication; coverage is not universal and deterministic report integrity is not proof of underlying claim truth |
| Customer operations | Triage customer requests, prepare support research and draft owner-reviewed responses | Planned: no broad customer-record access or autonomous external customer communication is enabled |
| Monitoring and reporting | Monitor permitted services/workflows, detect exceptions, measure completion/reliability and publish operational reports | Partial: task traces, receipts, checkpoints and selected dashboards exist; unattended cross-service monitoring and alerting remain open |

Finance & News Intelligence remains the first specialist department and the primary product identity. Other capability domains may be introduced incrementally as reusable, permissioned workflows; they must not turn DarkFinMo into an unrestricted general-purpose operations agent.

### Mandatory capability contract

Every capability must declare and pass review for:

1. **Purpose and ownership:** named business outcome, accountable role, task type, scope, success criteria and acceptance owner.
2. **Inputs and data rights:** permitted sources, source terms, provenance, timestamps, sensitivity, retention and privacy boundary.
3. **Tools and authority:** allowlisted tool/skill IDs, executor, input/output contracts, required permissions and execution location. A registry entry alone grants no authority.
4. **Side-effect policy:** read/write separation, explicit owner approval for external communications, repository writes, production changes, credential or permission changes and other high-impact actions.
5. **Verification:** deterministic checks and, where material, independent Risk Auditor review bound to the exact task, run, step, invocation and output hash.
6. **Deliverable and evidence:** source-linked output, limitations, exceptions, execution receipts and a clear completed/partial/blocked disposition.
7. **Outcome measurement:** task success, first-pass verification, evidence completeness, error/rework rate, latency, resource use, recovery success and policy violations.
8. **Operational controls:** cancellation, quotas, bounded retries, idempotency, checkpoint/resume, monitoring, escalation, rollback and a tested stop control.

A department is not considered operational because it has agents assigned or a workflow configured. Its capability contracts must be satisfied by real permitted execution and evidence-backed outcomes. Synthetic tests validate code paths but do not substitute for qualifying real business-task evidence.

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

### Phase 5 — Runnable Model Centre [PARTIAL — V4 ADVISORY PATHS MERGED]
- Provider-neutral routing, model inventory, capability declarations, assignments, health and invocation history foundations exist.
- Node Agent OS, Browser Agent OS/Mission Control and Entity Core browser-local WebGPU now expose separate advisory task-evidence v4 paths using their own private evidence stores.
- Entity Core v4 uses account-owned canonical tasks, exact capability-ID cohorts, Entity Core-owned seven-case readiness receipts, execution-run-linked invocations and same-run/same-trace independent Risk Auditor reviews. No Node or Browser Agent OS readiness/invocation history is borrowed.
- The paired local Agent OS route from Entity Core remains isolated on v3. Entity Core browser v4 currently evaluates the loaded browser-local model only, not the entire installed inventory.
- Routine recommendations require five distinct settled tasks in an exact cohort, fresh within 30 days, same-runtime/role readiness and at least 80% equal-weight per-task invocation reliability with finite measured latency. For Entity Core, only task outputs with a fresh passed same-run Risk Auditor review qualify. Current review scopes cover Data Scout source provenance and Quant Strategist quantitative integrity; broader coverage remains open.
- Unclassified tasks fail closed; standard/complex profiles require dedicated versioned task benchmarks and independent Risk Auditor receipts. No real qualifying cohort is presumed to exist merely because the endpoint is integrated.
- Recommendations never auto-assign, load/download, invoke or silently fall back. Monetary inference cost remains not_measured.
- Acceptance still open: broaden supported Entity Core Risk review scopes; establish five or more real qualifying tasks for each advertised cohort; demonstrate insufficient/stale/foreign-account/wrong-run rejection; compare all approved installed models rather than only the loaded one; verify model invocation traceability for every accepted role/runtime; and prove actual task outcome quality.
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

**Current implementation:** PR #417 enforces terminal-task and completed-Risk evidence eligibility; PR #426 adds same-pattern tool failure grouping across at least two distinct terminal task IDs and exact invocation citations. This is an operational-analysis improvement, not autonomous self-improvement. Measurable before/after outcome evaluation, proposal activation history and routine review cadence remain open.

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

## Phase 2D — cross-runtime task, evidence and model-invocation handoffs [MERGED]

**Shared metadata-only contracts [MERGED]:** PR #204 introduced `shared/agent-handoff-contract.mjs` and `.d.mts`, with strict immutable envelopes for task handoffs, evidence handoffs and model invocations. The envelopes preserve runtime-local identifiers and carry references, hashes and bounded metadata only. They do not transfer task payloads, source excerpts, prompts, model responses, private memory or permissions.

**Task and evidence projections [MERGED]:**
- Node Agent OS projection: PR #209, merge commit `30824a0f83c04a846bf6b979037ad60be78ca693`.
- Browser Agent OS projection: PR #212.
- Entity Core projection: PR #213, merge commit `3f600d6149020e4413584dad8b87cc93d2978adb`.
- Each adapter reads from its own runtime's authoritative records and preserves local IDs. Entity Core tasks are represented as user-originated, not as Commander-originated. Ambiguous evidence ownership, linkage or missing retrieval metadata is skipped rather than inferred. Private agent workspaces and memories are excluded.

## Phase 2E — durable Model Centre invocation history [MERGED]

**Merged PR #214:** [feat(agent-os): persist governed model invocation history across browser runtimes](https://github.com/mixmasti12-create/darkfinmo/pull/214). Merge commit: `e83f63b0a0a208d273d3033d5e20969a59191693`; exact validated PR head: `c7ff15e5c40f646bc466df9c8cb5811fffa9daab`.

- **Node Agent OS:** extends the existing SQLite inference ledger with source runtime/task/step correlation when explicit, provider/model identity, prompt-template and input/output contract IDs, hashes, bounded duration/usage, status, safety disposition and generic failure code. New records omit raw provider diagnostics; invocation reads redact legacy free-form error text.
- **Browser Agent OS:** writes browser-local WebLLM invocations to its existing IndexedDB `invocations` store. Task-run IDs and inference IDs remain distinct. Tool calls remain in the separate tool-invocation store. Task-bound writes are fenced by active task/run identity and checked against assigned model, provider, hashes and idempotency content.
- **Entity Core:** uses IndexedDB schema v2 with a dedicated local `model-invocations` store. Its Model Centre persists observed browser-local WebLLM metadata and hashes only. Entity Core local clear also clears this history.
- **Paired local provider:** an Entity Core call executed by the paired local Agent OS remains recorded by Node Agent OS; Entity Core does not double count that inference.
- **Read-only handoffs:** all three runtime projections can now expose source-owned invocation metadata. Correlation is included only when explicit and resolvable. Aggregate model usage and tool invocations are not treated as inference runs.
- **Privacy:** new invocation records and cross-runtime envelopes exclude raw prompts/responses, user inputs, source excerpts, private memory/workspaces, credentials and raw provider diagnostics. Successful runs require output hashes and observed model identity; failures use a generic safe code.

**Exact PR-head acceptance [PASSED]:** PR head `c7ff15e5c40f646bc466df9c8cb5811fffa9daab` passed TypeScript, 1,306 repository tests (1,306 passed / 0 failed), production build, built-server/API smoke, full browser regression, extended browser acceptance including mock-auth account isolation, isolated Agent OS Function bundling/standalone-entry test/artifact publication, and CircleCI `ci/circleci: verify`. The isolated Function artifact job did not deploy or activate a Neon Function.

**Post-merge acceptance [PASSED; isolated packaging distinction recorded]:** on merge commit `e83f63b0a0a208d273d3033d5e20969a59191693`, GitHub Actions full CI [47673658226](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47673658226) passed TypeScript, 1,306/1,306 repository tests, production build, built-server/API smoke and full browser regression. Extended browser/auth acceptance [47673658188](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47673658188) passed Entity Core/Mission Control, responsive/accessibility, finance workflow and mock-auth account-isolation checks. CircleCI `ci/circleci: verify` passed on the merge commit. The isolated Agent OS Function packaging job in the post-merge workflow was cancelled, not failed; its bundle/standalone-entry test and artifact publication had passed on the exact validated PR head before merge. No Neon Function was deployed or activated.

## Phase 3A — independent employee runtime acceptance [ACTIVE — RECEIPTS, CROSS-RUNTIME MATRIX, NODE AND ENTITY CORE EXECUTION EVIDENCE, QUANT INTEGRITY REVIEW, STRICT CHECKPOINT ISOLATION, INFERENCE-BOUNDARY MODEL ASSIGNMENT GUARDS AND FOUR-ROLE BROWSER TASK-TO-VERIFICATION FLOW MERGED; FULL ACCEPTANCE REMAINS]

**Phase 3A foundation — PR #215 [MERGED]:** [Governed agent execution receipt contract](https://github.com/mixmasti12-create/darkfinmo/pull/215), merge commit `ce24f9e034bca8704ce01b8236e6921c9436bb05`; exact validated PR head `77806746e5b1412c9e38854cd63a40343a993b4b`.

- Adds the shared metadata-only `AgentExecutionReceiptEnvelope` with runtime-owned task/run/step references, agent identity, outcome, UTC timestamps, deliverable reference/hash and bounded model/tool/checkpoint/evidence references.
- Completed receipts require a deliverable reference or hash. Failed, blocked and interrupted receipts require a safe code. Verification requires a reviewer distinct from the worker, a review reference and timestamp.
- Unknown fields—including task/result text, prompts, responses, credentials, private memory and permissions—are rejected. The shared envelope does not transfer authority or unify local runtime ledgers.

**PR #215 validation [PASSED]:** TypeScript, 1,312/1,312 tests, production build, built-server/API smoke, browser regression, CircleCI and isolated Agent OS Function bundle/standalone-entry/artifact publication passed. No Function was deployed or activated.

### Phase 3A.1 — source-runtime receipt writers [MERGED]

**PR #216 [MERGED]:** [Source-owned execution receipt adapters](https://github.com/mixmasti12-create/darkfinmo/pull/216), merge commit `a592cb15a078e990f9f54ce4d19c08c2c9eec703`, exact validated PR head `51fd1868bc7740895e66f1b4b9a285fe7c0ce564`.

- Adds read-only, source-owned receipt projections in Node Agent OS, Browser Agent OS and Entity Core. Runtime-local task/run/trace/artifact/checkpoint/model/evidence/tool/verification records remain authoritative.
- Node Agent OS originally had no separate tool-call ledger; PR #218 below closes that specific gap. Browser Agent OS has distinct local tool-invocation rows. At the time PR #216 merged, Entity Core still lacked distinct tool-invocation IDs, unique checkpoint IDs and dedicated independent-verification records; PR #223 below closes that source-record gap.
- Entity Core receipts require unambiguous single-agent run IDs and persisted task start/end transitions. Multi-agent shared sessions are not synthesized into invented per-agent receipts.
- Adapters are bounded and read-only. Raw task text, prompts, responses, private memory/workspaces, credentials and permission grants are not exported.

**PR #216 exact-head and post-merge validation [PASSED]:** 1,319/1,319 tests, TypeScript, production build, built-server/API smoke, full browser regression, extended browser/account-isolation acceptance, CircleCI and isolated Agent OS Function bundle/standalone-entry/artifact publication passed. No Render deployment, Neon Function deployment/activation, production migration, secret change, scheduler activation, external write or trading action occurred.

### Phase 3A.2 — cross-runtime employee identity and authority matrix [MERGED]

**PR #217 [MERGED]:** [Cross-runtime employee acceptance matrix](https://github.com/mixmasti12-create/darkfinmo/pull/217), merge commit `8c4a0786062ac6d691210235626fbbbb613219a9`, exact validated PR head `b3de0ff1545745f5ee4e4e27d27f26b6dc8b1185`.

- Adds `docs/DIGITAL_WORKFORCE_ACCEPTANCE_MATRIX.md` and an executable preflight in `scripts/digital-workforce-acceptance-matrix.test.mjs`, included in the full suite.
- Tests six canonical IDs/display names across Node, Browser and Entity Core; checks actual tool ownership and permission/data-boundary contracts; keeps Commander coordination-only and Evolution advisory-only.
- Aligns the Node `ux-intelligence` persisted label/role to canonical UX Intelligence without changing its stable identity, historical SQLite ownership, existing permissions or enabled tools. Legacy UX telemetry remains disabled. Node's capability remains news-source triage; dedicated UX review is runtime-specific.
- Post-merge main validation passed: 1,326/1,326 tests, TypeScript/build/smoke, browser regression, Android Companion and CircleCI. The isolated Agent OS Function bundle was build-validated only and was not deployed.

### Phase 3A.3 — Node Agent OS durable tool invocation ledger [MERGED]

**PR #218 [MERGED]:** [Persist role-bound tool invocation receipts](https://github.com/mixmasti12-create/darkfinmo/pull/218)  
**Merge commit:** `f29a654534c3e73770d7ce5bbeb8811711dd1fff`  
**Branch:** `feat/node-agent-os-tool-invocation-ledger`  
**Exact validated PR head:** `3f01d99db4d5cff10ae5f5e1dff02133183bb318`

- Adds Agent OS schema v3 table `agent_tool_invocations`, with unique run/step identity and foreign-key links to the exact task, mission, run, agent and registered tool, plus optional approved skill.
- Persists the tool/adapter key, tool version, permission key, executor key, UTC start/end, duration, terminal state, safe error code and SHA-256 input/output hashes. Raw tool inputs, outputs and executor diagnostics are not stored in this ledger.
- Starts an invocation only after current tool ownership, permission/binding, input schema, task/run ownership, active lease and optional approved-skill checks. The source API rechecks authorization and task/run ownership transactionally.
- The trusted Node Agent Runtime wraps the actual executor and result/evidence validation, then closes the record as succeeded or failed. Lease recovery, task closure/failure, review handoff and parent yield/failure mark unfinished invocations interrupted.
- Node receipt projection reads invocation records by exact run, then links only terminal records matching task/run/agent ownership and timestamps inside the run window. It never infers tool execution from a model call or generic trace.
- Tests cover lifecycle, ownership/permission checks, raw-payload exclusion, safe error codes, one-time terminal transitions, real runtime success/failure, lease-expiry interruption and receipt correlation.

**Exact PR-head validation [PASSED on `3f01d99db4d5cff10ae5f5e1dff02133183bb318`]:**
- GitHub push run [47683066603](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47683066603) and pull-request run [47683071177](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47683071177) passed.
- 1,329/1,329 tests passed; TypeScript, production build, built-server/API smoke and full browser regression passed.
- CircleCI `ci/circleci: verify` passed for the exact head.
- The separate Agent OS Function packaging job passed its bundle/standalone-entry validation and published build artifacts to `automation/agent-os-worker-build`. Its log records a separately designated verified-main source commit `e375a360f1f235b4b797d65d966264051910dab8`; this is not a deployment or evidence that the PR code was activated.
- No Neon Function, Render service, recurring scheduler or worker was deployed or activated. No production database migration/mutation, secret or permission change, external write or trading action occurred.

**Remaining Node Agent OS limitation:** This ledger covers calls made through the trusted Node Agent Runtime. It does not automatically audit direct legacy calls outside that runtime. Browser Agent OS continues to retain its own source ledger. Entity Core's separate source-owned records are implemented in Phase 3A.4 below.

### Phase 3A.4 — Entity Core source-owned tool, checkpoint and verification evidence [MERGED]

**PR #223 [MERGED]:** [Run-bound Entity Core execution evidence](https://github.com/mixmasti12-create/darkfinmo/pull/223)  
**Merge commit:** `9d6091034ab49d4e66c64a5ccac39b7951630fb4`  
**Exact validated PR head:** `522ab24a219186aa9da571c710807f45ccc09ca3`

- Adds a metadata-only Entity Core capability-tool invocation ledger at the real role-bound executor boundary, after the Universal Agent Runtime authorization check and immutable specialist binding. Records bind invocation, task, trace, execution run, step, agent, tool/capability/contract and permission-key snapshot.
- Records start/end timestamps, duration, terminal status, bounded safe error codes and SHA-256 hashes. Raw tool inputs, outputs and executor diagnostics are not persisted in this ledger.
- Adds stable Entity Core agent checkpoint IDs and binds checkpoint history to the execution run. PR #230 hardens lookup: when a concrete executionRunId is supplied, only a checkpoint from that exact run is returned; an unknown, empty or whitespace-only ID returns null instead of falling back across runs. The legacy latest-checkpoint lookup remains available only when the run ID is omitted or null. Receipts continue to reference only checkpoints belonging to the exact run.
- Persists a separate Risk Auditor source-provenance verification for the supported Data Scout public-research and finance-news collection steps. It records the different reviewer/worker identities, reviewed step, evidence references and output hashes. It explicitly records that publisher claims were **not** independently fact-verified.
- Extends Entity Core execution receipts to emit per-step records for correlated multi-agent runs. Receipts link only source-owned tool/model/checkpoint/evidence/verification records matching the exact task/run/step/agent and timestamps. A completed step requires a trusted terminal tool output hash; unsupported rows are skipped rather than synthesized as successful work.
- Preserves the conservative legacy single-agent receipt projection for older sessions without step-level orchestration events. Direct legacy paths outside the plan-bound Universal Agent Runtime are not retroactively represented as role-bound tool invocations.
- The source-of-truth remains Entity Core's browser-local IndexedDB state. No shared mutable ledger, cross-device persistence guarantee, new permission grant, new provider, or common executor is introduced.

**Exact PR-head validation [PASSED on `522ab24a219186aa9da571c710807f45ccc09ca3`]:**
- GitHub PR run [47686650344](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47686650344) and push run [47686645362](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47686645362) passed. The push run passed on attempt 2 after one transient full-browser recovery-panel timeout on attempt 1; the same-head retry passed the full Playwright browser regression, including interrupted-task recovery.
- Extended browser/auth run [47686650312](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47686650312) passed. CircleCI `ci/circleci: verify` passed on the exact PR head.
- Full suite: **1,331/1,331 tests passed**; TypeScript, production build, built-server/API smoke and full browser regression passed.
- The PR workflow's isolated Agent OS Function bundle/standalone-entry/artifact publication job passed. It did not deploy or activate a Neon Function.
- No Render service, worker, scheduler, production database migration, secret/permission change, external write or trading path was deployed or activated.

**Post-merge acceptance [PASSED on `9d6091034ab49d4e66c64a5ccac39b7951630fb4`]:** GitHub Actions full CI [47687114396](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47687114396) passed TypeScript, 1,331/1,331 tests, production build, built-server/API smoke and full Playwright browser regression. The isolated Agent OS Function bundle/standalone-entry/artifact publication job also passed. Browser/auth acceptance [47687114297](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47687114297) and CircleCI `ci/circleci: verify` passed on the merge commit. The isolated Function artifact was not deployed or activated.

**Remaining Phase 3A acceptance:** PR #237 closes the Browser Agent OS real-IndexedDB/Worker/reload gap using Chromium. PR #239 proves that the three runtime-owned task projections validate against the same read-only handoff envelope while preserving runtime namespaces and excluding private task inputs. PR #241 adds durable idempotency for Entity Core → Commander source messages, including a unique IndexedDB key, identical retry handling, changed-payload rejection and immutable completed/rejected decisions. These are source-message and metadata guarantees; they do not yet make target mission creation and source-message completion one atomic cross-runtime operation. Complete six-role, three-runtime task-to-deliverable acceptance remains incomplete. Commander planning and Evolution learning are not part of the integrated Browser browser-reload workflow. Browser Data Scout's individual executor stores user-supplied captures and does not issue network search/fetch; separately, the explicitly opt-in page Auto Runtime can ingest validated Entity Core public-search reports, filter approved official-finance/news URLs and queue Data Scout/UX tasks for bounded processing while the site remains open and an assigned model is loaded. This is not an independent Browser search adapter or an always-on hosted worker. Node Agent OS has a local-HTTP end-to-end workflow, and Entity Core has supported plan-bound specialist paths, but generic target-runtime task creation, current role/capability/input/permission/model/approval revalidation, source/target receipt correlation, cancellation/retry/restart recovery and cross-device durability remain open. Phase 3A.5 Risk review is structural, not fact-level verification of market prices, issuer facts, publisher claims or forecast accuracy. PR #230 enforces Entity Core checkpoint run isolation; PR #233 closes stale assignment windows but does not establish unified model routing, eligibility or fallback. Private-memory isolation and independent review coverage beyond currently supported paths also require acceptance. Next complete the target-side acceptance/receipt protocol while retaining separate runtime ledgers, then unify Model Centre policy and bounded free-tier recurring operations.

**Architecture and release boundary:** These phases add source-owned ledgers and projections, not a shared mutable ledger or common executor. They do not activate a recurring scheduler, worker, autonomous department manager or L3/L4 organization. Human owner approval remains the final authority. Autonomous real-money trading remains prohibited.


### Phase 3A.5 — Entity Core Quant output integrity review [MERGED]

**PR #228 [MERGED]:** [Independently review Quant output integrity](https://github.com/mixmasti12-create/darkfinmo/pull/228)  
**Merge commit:** `9f677132aeff215b58d6b88b374aadb5722c5237`  
**Exact validated PR head:** `36144687f135417b0a941b65b984349a06b13bd7`

- Adds a deterministic Risk Auditor review module that receives an allowlisted, versioned reduction of Stock Intelligence output metadata. Raw prices/candles, source URLs, publisher titles/excerpts/claims, user query text and raw fundamentals values are excluded.
- Checks exact/unambiguous instrument resolution, explicitly unverified reference-catalog semantics, research status/result-count consistency, retrieval timestamps, publication-date limits, quote/candle exposure boundaries, historical-summary consistency, finite metrics and existing abstention gates.
- When experimental forecast output is present, checks the explicit validation state, positive sample count, bounded probability values with a total near 100%, and ordered percentile returns. Existing model-research horizons must remain abstentions while their trial/validation inventory is incomplete.
- Extends the source-owned verification ledger with a separate `quantitative-output-integrity` scope and bounded deterministic check records. It remains distinct from Data Scout `source-provenance` records, uses separate idempotency identity, rejects malformed checks, and cannot persist a passed result containing failed checks.
- Carries only the bounded review material through the Quant capability/checkpoint path. Legacy checkpoints without the material are re-fetched rather than silently accepted as reviewed.
- Risk Auditor reviews the exact Quant Strategist step for supported instrument-specific Finance & News tasks. Missing or failed review material is recorded as failed and converts the Risk step to blocked, preventing the dependent Commander synthesis step. A passing review is disclosed to Commander and the finance report and linked to the Quant step receipt.
- The review is a structural/safety guardrail, not a fact-checker: it does not independently verify market prices, issuer facts, source claims, or forecast accuracy. No permissions, provider, API key, trading capability or deployment path was added.

**Exact PR-head validation [PASSED on `36144687f135417b0a941b65b984349a06b13bd7`]:**
- GitHub push run [47689880241](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47689880241) and PR run [47689886539](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47689886539) passed **1,343/1,343 tests**, TypeScript, production build, built-server/API smoke and full Playwright browser regression.
- Extended browser/auth run [47689886605](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47689886605), Android Companion [47689886531](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47689886531), and CircleCI `ci/circleci: verify` passed.
- The PR workflow's isolated Agent OS Function bundle/standalone-entry/artifact publication job passed; it did not deploy or activate a Function.

**Post-merge acceptance [PASSED on `9f677132aeff215b58d6b88b374aadb5722c5237`]:**
- GitHub Actions full CI [47690218304](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47690218304) passed **1,343/1,343 tests**, TypeScript, production build, built-server/API smoke and full Playwright regression.
- Extended browser/auth [47690218379](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47690218379), Android Companion [47690218368](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47690218368), and CircleCI `ci/circleci: verify` passed.
- The post-merge isolated Agent OS Function bundle/standalone-entry test and artifact publication also passed. The Function was packaged as a build artifact only; no Neon Function, Render service, worker or scheduler was deployed or activated.

#### Phase 3A.5 follow-up — strict Entity Core checkpoint run isolation [MERGED]

**PR #230 [MERGED]:** [Isolate checkpoint lookup by execution run](https://github.com/mixmasti12-create/darkfinmo/pull/230)  
**Merge commit:** `86ba8fd34aa0a0a7cdadfd71b7182f1faaa91c9f`  
**Exact validated PR head:** `a3ffeb4a8f02decee9745150b7c6b20c06b59589`

- Fixes a recovery-isolation flaw: an explicit executionRunId previously preferred a matching checkpoint but, when none existed, silently returned the latest checkpoint for the same agent/task/step from another run.
- A non-null executionRunId is now a strict boundary. The lookup returns only the matching run's checkpoint; unknown, empty or whitespace-only run IDs return null. Legacy behavior is preserved only when callers omit the run ID or pass null.
- Adds regression coverage for exact run matching, unknown-run rejection, empty/whitespace-only rejection and legacy compatibility.
- The change is limited to the Entity Core checkpoint lookup and its unit test. No schema, permission, tool, provider, worker, scheduler or deployment behavior changed.

**Exact PR-head validation [PASSED on `a3ffeb4a8f02decee9745150b7c6b20c06b59589`]:**
- GitHub push [47691741651](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47691741651) passed the full repository suite, build, API smoke and Playwright regression.
- GitHub PR [47691759405](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47691759405) passed on retry attempt 2: **1,344/1,344 tests**, TypeScript, production build, built-server/API smoke and full Playwright regression.
- Extended browser/auth [47691759389](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47691759389) and CircleCI passed on the exact head.
- The isolated Agent OS Function bundle/standalone-entry/artifact publication job passed on the PR workflow. It did not deploy or activate a Function.

**Post-merge acceptance [PASSED on `86ba8fd34aa0a0a7cdadfd71b7182f1faaa91c9f`]:**
- GitHub Actions full CI [47692369715](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47692369715) passed TypeScript, **1,344/1,344 tests**, production build, built-server/API smoke and full Playwright browser regression.
- Extended browser/auth [47692369765](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47692369765) and CircleCI `ci/circleci: verify` passed on the merge commit.
- The isolated Agent OS Function bundle/standalone-entry/artifact publication job also passed. The Function was packaged and published as a build artifact only; no Neon Function, Render service, worker or scheduler was deployed or activated.

#### Phase 3A.6 — inference-boundary model-assignment revalidation [MERGED]

**PR #233 [MERGED]:** [Revalidate model assignment at inference boundary](https://github.com/mixmasti12-create/darkfinmo/pull/233)  
**Merge commit:** `a4915bc86f0ebe676660227e9dd1117a47be6f14`  
**Exact validated PR head:** `dfc6aadd09bfb61aace1bb30150045f75bebc0f9`

- Closes a time-of-check/time-of-use window in Node Agent OS. The Model Gateway now re-reads the target agent's installed assignment only after acquiring the per-model inference lock. If Commander changed the assignment while the request was queued, the call fails before sending inference to the stale model.
- Browser Agent OS specialist execution refreshes the assignment after the local tool/checkpoint phase and immediately before browser-model inference. It also refreshes the loaded model and Commander assignment immediately before Commander planning inference.
- Entity Core's explicitly paired local-companion provider routes through the Node Model Gateway and inherits the Node recheck. Browser-local Entity Core WebLLM remains a separate provider/location and is not conflated with that companion path.
- Adds an executable Node concurrency regression: hold the first inference, queue a second request, change the assigned model, then prove the queued request is rejected without a second local model request.
- Adds Browser regressions that complete a user-supplied Data Scout local source-capture tool before changing assignment and prove the model is not invoked, plus a Commander planning regression proving changed assignment blocks generation. Successful model-invocation evidence is not written for these blocked stale-assignment attempts.
- No model provider, permission, schema, database, tool contract, worker, scheduler or deployment capability was added. The guard closes assignment staleness at invocation start; it does not make all provider/runtime routing policy uniform.

**Exact PR-head validation [PASSED on `dfc6aadd09bfb61aace1bb30150045f75bebc0f9`]:**
- GitHub push [47693890504](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47693890504) and PR [47693985536](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47693985536) passed **1,347/1,347 tests**, TypeScript, production build, built-server/API smoke and full Playwright browser regression.
- Extended browser/auth [47693985611](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47693985611) and CircleCI `ci/circleci: verify` passed on the exact head.
- The PR workflow's isolated Agent OS Function bundle/standalone-entry/artifact publication job passed. It did not deploy or activate a Function.

**Post-merge acceptance [PASSED on `a4915bc86f0ebe676660227e9dd1117a47be6f14`]:**
- GitHub Actions full CI [47694351997](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47694351997) passed TypeScript, **1,347/1,347 tests**, production build, built-server/API smoke and full Playwright browser regression.
- Extended browser/auth [47694351975](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47694351975) and CircleCI `ci/circleci: verify` passed on the merge commit.
- The isolated Agent OS Function bundle/standalone-entry/artifact publication job passed. The Function was packaged as an artifact only; no Neon Function, Render service, worker or scheduler was deployed or activated.

#### Phase 3A.7 — Browser Agent OS four-role task-to-verification acceptance [MERGED]

**PR #235 [MERGED]:** [Exercise specialist task-to-verification flow](https://github.com/mixmasti12-create/darkfinmo/pull/235)  
**Merge commit:** `6d4e73f881929dd16eac7f000e9d05123395476f`  
**Exact validated PR head:** `7092f61d142785dd76d8d615adb18612f5c079b9`

- Adds a controlled end-to-end test of the production `runBrowserAgentTask` function for Data Scout, Quant Strategist, UX Intelligence and Risk Auditor in one finance-only mission.
- Data Scout stores a synthetic user-supplied issuer excerpt with explicit timestamps and unverified-source status. Quant runs the deterministic percentage-change tool on hypothetical values. UX reviews a bounded user-supplied 320px observation while preserving no-DOM/no-telemetry limits. Risk Auditor claims a separate review task and verifies Data Scout's completed artifact through the independent verifier route.
- The test asserts four model invocations and exact agent/task/run correlation for tool records, checkpoints and model invocation metadata; evidence/calculation references; three specialist artifacts; a separate verification transaction; and no failed tasks.
- **Boundary:** the harness uses an injected model kernel and controlled in-memory API adapter. It tests the Browser execution function and its contract sequencing, not the production IndexedDB storage implementation, Worker message transport, reload/restart, cross-tab recovery, remote search, physical device or factual publisher-claim verification. Commander planning and Evolution learning are not part of this integrated test.
- No runtime source, schema, permission, provider, deployment, worker, scheduler or trading capability changed.

**Exact PR-head validation [PASSED on `7092f61d142785dd76d8d615adb18612f5c079b9`]:**
- GitHub push [47696312667](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47696312667) and PR [47696318874](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47696318874) passed **1,348/1,348 tests**, TypeScript, production build, built-server/API smoke and full Playwright browser regression.
- CircleCI `ci/circleci: verify` passed on the exact head.
- The isolated Agent OS Function bundle/standalone-entry/artifact publication job passed on the PR workflow; no Function was deployed or activated.

**Post-merge acceptance [PASSED on `6d4e73f881929dd16eac7f000e9d05123395476f`]:**
- GitHub Actions full CI [47700007570](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47700007570) passed **1,348/1,348 tests**, TypeScript, production build, built-server/API smoke and full Playwright browser regression.
- CircleCI `ci/circleci: verify` passed on the merge commit.
- The isolated Agent OS Function bundle/standalone-entry/artifact publication job passed. The Function was packaged as a build artifact only; no Neon Function, Render service, worker or scheduler was deployed or activated.

#### Phase 3A.8 — real Browser Agent OS Worker and IndexedDB acceptance [MERGED]

**PR #237 [MERGED]:** [Chromium Worker and IndexedDB task-recovery acceptance](https://github.com/mixmasti12-create/darkfinmo/pull/237)  
**Merge commit:** `c20fcddc64af9ee3d687a717958b33f80d2921ce`  
**Exact validated PR head:** `5c272d4de165b41d85d54c274dc3a087acd99261`

- Adds a real Chromium browser test of the production Browser Agent OS runtime, actual Worker transport and `BrowserAgentOSCore` IndexedDB stores; it complements rather than replaces the existing injected/in-memory fast regression.
- Runs six finance-only tasks/runs: Data Scout, Quant Strategist, UX Intelligence and three distinct Risk Auditor review tasks. It verifies six correlated checkpoints, tool-invocation records, model-invocation metadata records and artifacts; retained evidence, deterministic calculation output, three independent verification records, model assignments and per-agent private memory.
- Reloads the page and confirms the persisted records retain exact mission/task/run/agent ownership; it separately verifies that Risk Auditor reviews are not conflated with worker completion.
- The model kernel is injected and deterministic; test source data is synthetic and remains explicitly unverified. It does not prove downloaded WebLLM weights, live public search/source fetching, publisher-claim truth, Commander planning, Evolution learning, cross-tab contention, physical Android or cross-device cloud durability.
- The same PR fixes three Entity Core mobile text-contrast issues discovered by the dedicated browser-smoke test. Exact-head full CI, browser smoke and isolated Agent OS Function packaging/artifact publication passed. No Function, worker, scheduler, Render service or production database was deployed or activated.

**Validation runs on exact PR head `5c272d4de165b41d85d54c274dc3a087acd99261`:**
- Full CI [47703581591](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47703581591): TypeScript, **1,348/1,348 tests**, production build, built-server/API smoke, full Playwright regression and isolated Agent OS Function package/standalone-entry/artifact publication passed.
- Dedicated browser smoke [47703581575](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47703581575): mobile accessibility, analysis, forecast, Stock Intelligence, Mission Control, Entity Core and authenticated workspace checks passed.
- Push CI [47703576849](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47703576849) passed on the same head.

#### Phase 3A.9 — shared cross-runtime task handoff-envelope interoperability [MERGED]

**PR #239 [MERGED]:** [Verify shared handoff interoperability](https://github.com/mixmasti12-create/darkfinmo/pull/239)  
**Merge commit:** `2684a7bb2603c83a1b4b230dc1d41d0bab70f4c7`  
**Exact validated PR head:** `6679d59f614c669941647820ce7bc35f56ead933`

- Extends `scripts/digital-workforce-acceptance-matrix.test.mjs`, which is part of the full test suite.
- Creates a finance-only mission/task through the real SQLite-backed Node Agent OS core; projects bounded Browser Agent OS and Entity Core fixtures through their respective read-only projection adapters.
- Validates all three task envelopes with the shared contract, preserving runtime-qualified task references and excluding private task inputs, objectives and outputs.
- **Boundary:** this is metadata interoperability, not a target-runtime dispatch. It does not transfer authority, permissions, private memory, workspace contents, or actual task execution.

**Exact PR-head validation [PASSED]:**
- GitHub Actions PR run [47704705634](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47704705634) passed **1,349/1,349 tests**, TypeScript, production build, built-server/API smoke, full browser regression and isolated Agent OS Function bundle/standalone-entry/artifact publication.
- Push CI run [47704579861](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47704579861) passed the same suite. The Function artifact was not deployed or activated.

#### Phase 3A.10a — durable idempotent Entity Core → Commander handoff [MERGED]

**PR #241 [MERGED]:** [Make Entity Core handoffs idempotent](https://github.com/mixmasti12-create/darkfinmo/pull/241)  
**Merge commit:** `e0cfdf5dac60244ca79b229033cc1df7e92f5588`  
**Exact validated PR head:** `475a801ea762b0a5c5a5d0350df2debb0a67acba`

- Advances the browser-local Coordination Bus IndexedDB schema from v1 to v2 with a unique `idempotencyKey` index.
- Entity Core → Agent OS handoffs with a source task reference derive a stable key scoped to the source task and addressed recipient. Identical retries return the original message; changed immutable content under the same key fails closed; concurrent writes are arbitrated by IndexedDB uniqueness.
- Completed and rejected messages are immutable terminal decisions. Existing addressed-recipient authorization and Commander-only mission linking remain enforced.
- Real Chromium acceptance covers v1→v2 migration with a pre-existing message, concurrent delivery from two clients, exactly one resulting handoff, changed-payload rejection, non-Commander rejection, Commander acceptance/mission linking, terminal-state reversal rejection and reload persistence.
- **Boundary:** source-side message retry and decision integrity are accepted. Atomic source-message/target-mission transaction, generic target role/capability/input/permission/model/approval revalidation and source/target accepted/rejected/expired receipts remain open.

**Validation on exact PR head:**
- Push full CI [47706477798](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47706477798) passed **1,351/1,351 tests**, TypeScript, production build, built-server/API smoke and full Chromium/Playwright regression.
- PR CI [47706482551](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47706482551) passed full CI and isolated Agent OS Function package/standalone-entry/artifact publication.
- Extended browser/auth [47706482591](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47706482591) passed mobile/accessibility, analysis, forecast, Stock Intelligence, Mission Control, Entity Core and authenticated workspace checks.
- The Function bundle was published as a CI artifact only; no runtime, worker, scheduler, Render service or production database was deployed or activated.

## Resume and release protocol

1. Read this plan and `docs/UNIVERSAL_ENTITY_CORE_BUILD_CHECKPOINT.md`.
2. Re-check the exact branch head, open PRs and required CI before every continuation.
3. Inspect source and tests before changing a module.
4. Complete one phase gate at a time; do not use a successful unit test as proof of deployment or device acceptance.
5. Update the checkpoint with exact commit SHA, files, workflow results, unresolved risks and the next task.
6. Keep candidate/production database, Render, Android physical acceptance and worker activation as separate explicit release gates.
7. **Current next acceptance task — governed Entity Core → Node specialist execution:** PR #351 provides native-confirmed mission creation and PR #353 provides exact Node receipt retrieval and terminal closeout. The remaining integration is a Commander/owner-approved, role-authorized path to create and dispatch specialist tasks into the Node-owned queue, with permission revalidation, accepted/rejected/expired receipts and idempotent restart recovery. Demonstrate one finance-only mission end-to-end using permitted real tools: specialist task creation, Node Agent Runtime execution, source-linked checkpoints/evidence/tool/model invocations, independent Risk Auditor review and Node terminal receipts reconciled into Entity Core. An empty mission must remain not-ready; failed, blocked, expired, permission-revoked and missing-verification cases must not produce terminal success. Keep the Node bearer in Android Keystore, preserve the trusted origin and never expose the token to page JavaScript. Do not use a generic HTTP proxy, merge runtime stores/private memory or enable unattended workers. Then complete six-role acceptance across Node Agent OS, Browser Agent OS and Entity Core with real permitted tasks and receipts; establish at least five distinct recent settled real tasks in each exact Model Centre v4 cohort before routine recommendations. Physical Android pairing, cross-device durability, hosted-worker commissioning and L3/L4 autonomy remain separate gates.

---

## Current implementation status and next phase — 2026-12-07

**Phase 3A.10b.6 is merged and accepted.** PR #251 was squash-merged to main as `23c640d5081a7961221d58f558897c561e7a3685`. It delivers idempotent source-owned accepted/rejected/expired dispatch receipts, unique target dispatch checkpoints, source-ledger receipt verification before target reconciliation, restart-safe two-ledger recovery, and Entity Core closure of rejected/expired approval tasks.

Post-merge main CI [47725760487](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47725760487) passed the 1,371-test suite, TypeScript, production build, server/API smoke and full Playwright browser regression. Extended browser/auth/account-isolation [47725760481](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47725760481) and CircleCI passed. The optional isolated Agent OS Function bundle/standalone-entry check was published as a build artifact only; it was not deployed or activated.

**Next: Phase 3A.10b.7 — complete the user-facing, source-owned execution receipt journey.** Exercise the real Mission Control acceptance path from an owner-approved Entity Core request through Commander mission planning, foreground specialist execution, independent Risk Auditor review and back to Entity Core. Add a terminal execution receipt only after the required work and verification are complete; include exact source/target task and mission references, output/evidence hashes and verification metadata. Entity Core must reconcile that receipt idempotently and close the original delegated task accurately.

The Phase 3A.10b.6 dispatch-acceptance receipt is not a terminal execution receipt. Current Chromium evidence remains synthetic and uses a deterministic model stub; live public research, factual publisher verification, production WebLLM quality, cross-device durability and physical Android acceptance are separate gates. Preserve separate ledgers/private memory, foreground/manual execution, human approval and the ban on autonomous real-money trading. Do not deploy or activate workers, schedulers, Neon Functions or production services as part of this phase.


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

## Phase 3A.10b.9 — Entity Core startup recovery and originating-conversation hydration [MERGED — PR-HEAD AND POST-MERGE VALIDATED]

**PR #310:** [Hydrate interrupted task conversation after startup recovery](https://github.com/mixmasti12-create/darkfinmo/pull/310)  
**Merge commit:** `aaccd52a5ebe81be8798cb25106090fd68061368`  
**Exact validated PR head:** `333aa615ea71a9537dafc538323b349942dc013f`

- Entity Core now exposes a startup readiness barrier and resolves it immediately after applying the durable local recovery snapshot. Conversation hydration waits for this barrier and refreshes conversation history before selection; it no longer races the task ledger or waits on the optional cross-runtime Commander handoff read.
- The profile execution lock remains held until handoff reconciliation finishes. The readiness barrier releases only read-only conversation hydration and does not allow a second execution to start while the first startup reconciliation remains active.
- The conversation loader selects the exact conversation ID stored on the newest eligible interrupted task, requiring its saved execution plan, a supported local capability, no Commander handoff linkage and fewer than three resume attempts. It falls back to the latest saved conversation only when no eligible task conversation can be opened.
- The browser test waits for the original submit callback to settle, confirms the task's durable `waiting-for-input` state, simulates a browser interruption, then creates a newer empty chat before reload. It verifies that startup reopens the older task conversation and renders the recovery panel, including durable task identity/eligibility diagnostics. This reproduces the case where a newer chat previously hid an interrupted task in another conversation.
- Exact PR-head push CI [47891874881](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47891874881), full PR CI [47891888112](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47891888112), dedicated browser/account-isolation [47891888191](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47891888191), CircleCI and isolated Function packaging/standalone-entry artifact checks passed.
- Post-merge main CI and artifact job [47892593208](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47892593208), browser/account-isolation [47892593229](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47892593229) and CircleCI passed on the merge commit. The Function package was published as a build artifact only; it was not deployed or activated.

**Boundary:** recovery is a browser-local foreground path. It does not add a scheduler, hosted worker, external write, provider change, permission expansion or trading capability.

## Phase 3A.10b.12 — site-open Browser Agent OS end-to-end lifecycle acceptance [MERGED — POST-MERGE VALIDATED]

**PR #318:** [Accept the site-open Browser Agent OS task lifecycle](https://github.com/mixmasti12-create/darkfinmo/pull/318)  
**Validated PR head:** `2e01e7532bb29fd0dc5d865aa15842aef966e093`  
**Merge commit:** `d8141d586f43cd34798bb834e6aa51d8e3f769d8`

- Adds a deterministic injection seam around the existing coordinator while preserving production defaults. The production start path still uses the Browser Agent OS client, browser-local model kernel, specialist executor and governed learning-review implementation; test construction can disable interval/initial-tick startup and advance ticks explicitly.
- Adds a headless Chromium lifecycle acceptance using the production Browser Agent OS worker and IndexedDB-backed runtime APIs. Synthetic search input includes allowlisted RBI and Reuters leads and an intentionally untrusted lead; no external publisher pages are fetched. Duplicate report delivery yields one research mission, and only explicitly opted-in tasks enter the automatic lane.
- The test checks visible/online, loaded-model, exact-assignment, Web Lock and pause/disable controls; it asserts that one tick executes at most one task and that a manually queued task remains queued.
- Data Scout and UX Intelligence execute registered tools and persist evidence/artifacts. Risk Auditor independently verifies each exact research task. A deliberately unsupported Quant Strategist calculator operation exercises the registered calculator's real failure handler and leaves a failed task, run and tool-invocation record. It is not counted as completed output.
- After a real page reload, completed/queued tasks and their source-owned evidence/artifact/review lineage remain available. Once the required research work is terminal and Risk-reviewed, the bounded Evolution review persists one evidence-linked candidate. The candidate remains inactive pending Commander approval; no code, permission, model-weight or deployment action is taken.
- Exact PR-head validation passed full GitHub CI (TypeScript, repository tests, production build, built-server/API smoke and full Chromium regression), companion browser/product/auth/account-isolation, isolated Neon Function bundling/standalone-entry/artifact publication and CircleCI. **Post-merge main validation [PASSED]:** repository CI [47916147089](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47916147089), browser/product/auth/account-isolation [47916147124](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47916147124), isolated Function package/standalone-entry publication and CircleCI [workflow/job](https://app.circleci.com/workflow/78a48a70-1d5c-4083-b0ec-922b0e075d37/job/7be4e996-20a1-40b3-a230-c46204117556) passed on the exact merge commit.
- **Boundary:** one deterministic synthetic owner-opt-in lifecycle is accepted. This does not prove live publisher/issuer/market claims, live-source retrieval accuracy, all-role/all-runtime execution, cross-device durability, always-on operation, L3/L4 autonomy or hosted-worker readiness. No worker, trigger, scheduler, production Function, credential, permission, model assignment or paid service was activated; no trading capability was added.

## Phase 3A.10b.13 — Entity Core Risk review invocation and account lineage [MERGED — POST-MERGE VALIDATED]

**PR #320:** [Bind Risk reviews to exact account-scoped execution receipts](https://github.com/mixmasti12-create/darkfinmo/pull/320)  
**Validated PR head:** `46657f66e9da8ee78b57a0753166d06dcd9a87e2`  
**Merge commit:** `16597d9d7354478d3e9983315eb023d202dcc5ac`

- Every persisted independent verification now identifies the reviewed specialist's exact successful tool invocation and the Risk Auditor's own tool invocation. It validates both against the task, trace, execution run, step and role. A passing review additionally requires each tool invocation's `resultDisposition` to be `completed`; a blocked final Risk result cannot leave a queued provenance review marked passed.
- Verification lineage keeps distinct hashes for the original target tool output, the complete reviewed report (including runtime-added metadata), the Risk verification output and the Risk Auditor tool output. The separate reviewed-tool hash is compared with the stored tool invocation receipt instead of assuming the full reviewed report is byte-identical to the underlying tool result.
- The browser Model Centre invocation record and tool-invocation record carry the authenticated account context. The agent runtime rejects an account ID supplied or overridden by an agent; account attribution must originate from the canonical signed-in task. Where a review references a model invocation, the verification adapter checks the persisted Model Centre record for matching agent, task, step, run, account, success status and output hash.
- The task-evidence cohort reader loads the local target and Risk tool receipts and refuses mismatched account, task/run/step/role, invocation ID, hash, stale review or non-completed disposition. This is an additional gate on top of the existing Model Centre v4 rule: at least five distinct recent real settled tasks, in the exact cohort, with at least 80% per-task invocation reliability and measured-latency eligibility. Synthetic fixtures remain ineligible.
- Test coverage includes wrong task/run/step, wrong target/reviewer invocation, wrong report/tool/model hashes, reviewer identity, foreign account, stale review, missing invocation, blocked target result and blocked Risk result. The browser harness uses deterministic account-owned mock RPCs for canonical task create/list/read, claim/renew/release, event recording and checkpoints; it does not simulate production execution evidence.
- **Current scope:** exact invocation binding is integrated into the existing Data Scout source-provenance, Quant Strategist quantitative-output-integrity and UX Intelligence experience-report-integrity paths. Commander and additional finance/business capability reviews still require separate integration through their actual execution handlers.
- Exact PR-head GitHub CI, full Chromium regression, authenticated account-isolation browser tests, isolated Neon Function package/standalone-entry/artifact publication and CircleCI passed before merge. **Post-merge main validation [PASSED]** on `16597d9d7354478d3e9983315eb023d202dcc5ac`: GitHub CI [47929183413](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47929183413), authenticated browser/account-isolation [47929183528](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47929183528) and CircleCI [workflow/job](https://app.circleci.com/workflow/e61e7bd8-f60f-443c-8876-c4ced9b22136/job/96243b9c-b781-4088-b7c3-6f64ae0754ad) passed. The isolated Neon Function bundle was published as a build artifact only; it was not deployed or activated.

**Not proven:** claim-level publisher truth, live public-source quality, a qualifying real five-task Model Centre cohort, all-six-role/all-runtime execution, physical Android acceptance, hosted-worker commissioning, always-on operation or L3/L4 autonomy. No production worker, schedule, trigger, secret/permission change, model reassignment, paid infrastructure or trading capability is enabled by this slice.

## Phase 3A.10b.14 — Entity Core Commander Finance & News publication gate [MERGED — EXACT PR-HEAD AND POST-MERGE CHECKS PASSED]

**PR #322:** [Gate Commander Finance & News publication on independent Risk verification](https://github.com/mixmasti12-create/darkfinmo/pull/322)  
**Validated PR head:** `d33eb4d0aab4dbeb033dc7685cb8660842a24858`  
**Merge commit:** `6a715124c64c0296b4ed751407e6b06a682af9d7`

- The Finance & News workflow now follows Data Scout collection → source-provenance Risk review → Commander unpublished draft → post-synthesis Risk Auditor review → Commander publication. The draft is not exposed as a completed deliverable before the final Risk gate.
- The deterministic Commander report verifier reconstructs the expected report from the accepted task evidence and checks exact report text, the accepted evidence-reference set, inclusion of accepted source URLs and required evidence/limitations language. It explicitly does not claim to prove issuer, publisher or market-data truth.
- The separate `commander-output-integrity` record is bound to the exact task, trace, execution run, canonical account, reviewed Commander step, Risk reviewer step, target/reviewer tool invocation IDs and separate output digests. The record retains `claimsIndependentlyVerified: false`.
- Commander publication requires the persisted passing review and exact target/Risk invocation receipts. The complete unique five-check suite must pass. Missing, failed, blocked, stale or mismatched evidence prevents publication and task closeout.
- Acceptance covers deterministic tampering, pass/blocked orchestration paths, interruption after the draft followed by resume, publication-order tracing and authenticated account/run/invocation/hash receipt assertions.
- **Exact PR-head checks [PASSED]:** GitHub repository CI [47935720429](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47935720429), browser/product/auth/account-isolation [47935720638](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47935720638), and CircleCI [workflow/job](https://app.circleci.com/workflow/8819ae7c-8073-4148-9f69-18bd4482159e/job/a66e86da-aa99-4f0f-a6f1-56e4ee8e71c1) passed on the exact validated PR head.
- **Post-merge checks [PASSED]:** main repository CI [47936191302](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47936191302), browser/product/auth/account-isolation [47936191274](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47936191274) and CircleCI [workflow/job](https://app.circleci.com/workflow/efc6b5f3-f8fc-4bdb-a5e3-68999704f8cf/job/790cae32-a415-4bff-a68b-9dafb216fab7) all passed on merge commit `6a715124c64c0296b4ed751407e6b06a682af9d7`.
- **Boundary:** this proves deterministic reconstruction, evidence linkage, account/run lineage and preservation of limitations. It does not verify the factual truth of publisher/issuer/market claims, live-source quality or other Commander output types. It does not establish a real five-task Model Centre cohort, always-on execution or L3/L4 autonomy. No trading, worker, schedule, trigger, permission or production-deployment capability is enabled by this slice.

## Phase 3A.10b.15 — retire trading terminology from Finance & News [MERGED — PR #324; EXACT PR-HEAD CHECKS PASSED]

**PR #324:** [Remove retired trading terminology from Finance & News workflows](https://github.com/mixmasti12-create/darkfinmo/pull/324)  
**Validated PR head:** `0fbb365b02fee2e01bad2d61e50f10bc4f884765`  
**Merge commit:** `d51354514c109e7118993594a6e7650b7d380e79`

- Removes the retired paper-trading phrasing from the Finance & News prompt, skill data boundary, report-verification helper, and associated deterministic/browser acceptance expectations.
- The active copy now states that no trade, broker order or external financial transaction is performed. This is a wording and test-consistency change only; no trading integration or execution capability is introduced.
- Changed seven files: Entity Core Finance & News prompt and report boundary, skill boundary, deterministic verifier, orchestration/runtime/browser tests and authenticated browser acceptance.
- A direct scan of all seven PR-head files confirmed no remaining paper-trading wording.
- **Exact PR-head checks [PASSED]:** GitHub repository CI [47936543525](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47936543525), authenticated browser/product/account-isolation [47936543468](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47936543468), and CircleCI [workflow/job](https://app.circleci.com/workflow/c86e8b37-7a42-4726-a186-a7253f498aa4/job/7f8bc4c3-0b78-4219-aa5c-66c9f4bd2a06) passed.
- **Post-merge checks:** main CI [47937087658](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47937087658), browser/product/auth/account-isolation [47937087851](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47937087851) and CircleCI were still running or pending at this documentation checkpoint.

**Boundary:** finance analysis remains read-only. The merge does not activate any order placement, trading, worker, schedule, trigger, secret, permission or production deployment action.

## Phase 3A.10b.16 — Node Agent OS mission receipt reconciliation [MERGED — PR #353]

**Merge commit:** `6dd20010965b4f1308a9d9a57bbee9497d79ba75`; [PR #353](https://github.com/mixmasti12-create/darkfinmo/pull/353). The Node companion exposes an authenticated exact-mission read-only handoff projection through the paired Android native bridge. It scopes task, evidence, model-invocation, execution-receipt and Risk-veto metadata to one finance-only Node mission, rejects query parameters and caps the response at 60 KB. Objectives, task inputs, artifact payloads and private Risk Auditor reasons are not projected. Node run/model reads are mission-scoped; source dispatch identity is checked against the exact mission's source task/message/receipt.

Entity Core now applies one runtime-aware terminal receipt verifier to Browser Agent OS and Node Agent OS without conflating their references or ledgers. Node closeout requires the exact accepted dispatch receipt, source-linked task/run/receipt metadata, terminal status for every target task, and independent Risk Auditor verification. Empty missions are explicitly not ready. Entity Core persists the runtime-native terminal receipt and only then transitions the original delegated source task to completed. The implementation reads/reconciles existing Node tasks; it does not create specialist tasks, start execution, commission a worker or deploy production.

Exact PR head `dbbbb67679ba967615b55295ea8d9e49bed97120` passed 1,546/1,546 tests, TypeScript, production build, server/API smoke, full Chromium regression, authenticated browser/account-isolation, Android security/debug APK, CircleCI and isolated Function packaging: push CI [48060313075](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48060313075), PR CI [48060320418](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48060320418), browser/auth [48060320358](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48060320358), Android [48060320408](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48060320408), CircleCI [workflow/job](https://app.circleci.com/workflow/b7a679b7-bee8-40fa-b48b-9410573d71fc/job/2078df82-8958-4cfb-a310-e04b6e7f6ef2). Post-merge test/typecheck/build/server-smoke CI [48060941516](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48060941516), browser/auth [48060941547](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48060941547), Android [48060941644](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48060941644) and CircleCI [workflow/job](https://app.circleci.com/workflow/0b913439-072f-43da-a12e-5d68747b7d20/job/ec86f94f-218c-46dd-ada5-a7b696378032) passed. The isolated Function packaging step was still running as an artifact build; it does not deploy or activate a worker. The isolated Function was packaged only, not deployed or activated.

## Phase 3A.10b.17 — native-approved Node specialist execution [MERGED — PR #355; EXACT PR-HEAD CHECKS PASSED]

**PR #355:** [Run approved Node specialist handoff tasks](https://github.com/mixmasti12-create/darkfinmo/pull/355)
**Validated PR head:** `efddaaf9fb60b1bde0f45024f2550fdf57a2a1cd`
**Merge commit:** `088b6b7a16b07143da92d7588f7690747fc10900`

- Adds idempotent, mission-scoped Data Scout `finance_research` task creation for an exact Entity Core-origin Node mission. The dispatch key is tied to the accepted source coordination message; a retry reuses the exact task and a conflicting reuse is rejected.
- Adds a second, separate Android native owner-confirmation action for Data Scout execution and another for Risk Auditor review. The Java bridge re-reads the mission and validates the source task/message/dispatch receipt before showing the dialog and again before execution. The local bearer stays in Android Keystore; the generic WebView-to-Node request path cannot create tasks or start runs.
- Adds a bounded Node endpoint for Risk Auditor `risk_review` creation only against the exact completed, unverified Data Scout task with an output hash. Quant Strategist, UX Intelligence and other task types are deliberately not accepted by this handoff slice.
- Adds exact-task foreground execution. The authenticated route verifies the task is bound to the exact finance-only Node mission, expected source dispatch key, expected role/task type and (for Risk) the exact Data Scout target. The runtime checks role permission, pause state and installed local model, then claims the specified task ID. It never falls through to another queued task; exact claiming also does not recover or mutate another task's expired lease.
- The Data Scout trusted tool path records the source/evidence metadata and the Risk Auditor trusted `risk.artifact.verify` path records a separate reviewer task/run/invocation-bound verification receipt. Entity Core consumes only a bounded read-only mission status/receipt projection and uses PR #353 reconciliation for terminal source-task closeout. Objectives, task query payloads, raw artifact contents and private Risk reasoning are not exported through the projection.
- Tests include idempotent task retry/conflict, invalid role/body/target rejection, unrelated queued task isolation, unrelated expired-lease isolation, exact-task claim/run, Risk verification receipt persistence and sanitized mission projection. The end-to-end integration uses deterministic local model/search fixtures; it does not prove external publisher truth or live market-data quality.
- **Exact PR-head validation [PASSED]:** 1,551/1,551 tests, TypeScript, production build, built-server/API smoke and full Chromium regression in [CI 48065049999](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48065049999); browser/product/auth/account-isolation [48065049925](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48065049925); Android native-shell/debug APK [48065049863](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48065049863); CircleCI [workflow/job](https://app.circleci.com/workflow/bd181b01-5332-4fc8-b0e1-1cb5cbcf872d/job/21066f89-b1a4-4725-8e60-f3c6a7af6eed); isolated Agent OS Function bundle/standalone-entry artifact validation within CI.
- **Boundary:** this is one narrow Node operational workflow, not all six roles or an autonomous department. It does not add hosted/background execution, recurring scheduling, automatic model loading/fallback, external write actions, real-money trading or paper trading. It does not establish physical Android runtime acceptance, cross-device recovery, claim-level source truth, measured real task cohorts or L3/L4 autonomy. The isolated Function remains an artifact, not an activated worker.

## Next implementation gate — physical acceptance, real work and organization foundation [OPEN]

The Entity Core Linux/Chromium process-kill recovery gate is accepted for the tested same-profile scenario by PR #405. Keep its limits explicit: synthetic fixtures only; no host power-loss or cross-device proof.

1. **Complete physical paired-Android acceptance:** execute UX `first_party_experience_review` end to end on a physical paired device, including owner approval, restart, expiry, exact-task lease recovery, resubmission requirements and Entity Core reconciliation. A CI debug APK is not a physical-device test.
2. **Complete all-six-role L2 and cross-runtime coverage:** PR #414 accepts one bounded Commander Node mission-planning/assignment workload; PR #416 adds the synthetic Risk-gated Commander closeout lifecycle; PR #413 exercises Data Scout's synthetic standard-task benchmark plus a real registered Risk verifier; PR #417 hardens Node Evolution learning-source eligibility. These do not establish real Data Scout research, broad Commander execution, all tasks for all six roles, measured real recurring-failure learning outcomes, or parity across Node Agent OS, Browser Agent OS and Entity Core. PR #432 makes linked failure-state reporting consistent across Browser/Node handoffs in Entity Core, but is a diagnostics and closeout-gating improvement—not proof of all-six-role L2 execution. PR #430 now supplies a Node-only descriptive before/after evaluator for approved doctrine, but real cohort samples have not yet demonstrated improvement; this evaluator does not establish causation and does not combine Browser or Entity Core ledgers. PR #434 now supplies a separate Browser-only evaluator with the same 30-day/five-task gate; neither runtime has a qualified real cohort demonstrating improvement, and the two ledgers remain separate. Demonstrate complete permitted work for Commander, Data Scout, Quant Strategist, Risk Auditor, UX Intelligence and Evolution Agent across supported runtimes, with role-owned memory/workspaces, exact run/tool/receipt lineage, independent review where required, and explicit failure/recovery cases.
3. **Extend real-source qualification:** PR #485, #490 and #491 now prove one bounded real-page research and Risk-reviewed Quant workflow in Node Agent OS, Browser Agent OS and Entity Core. Their search-discovery inputs and some model actions are deterministic qualification fixtures; the SEC/RBI publisher pages are retrieved through production adapters, but source retrieval/integrity is not claim verification. Next qualify live discovery quality, publisher identity-to-domain binding, claim-level corroboration, conflicting reports, source rights, and separate publication/event/retrieval dates. Search snippets and matching hashes alone do not prove truth.
4. **Qualify Model Centre cohorts:** establish at least five distinct recent real settled tasks in each exact account/runtime/role/capability/complexity/provider/model cohort before routine recommendations. Synthetic fixtures remain ineligible; retain the 80% per-task reliability, fresh role-readiness and finite measured-latency gates.
5. **Test free-tier worker resilience separately:** on an isolated branch, test authenticated trigger delivery, queue lifecycle, least-privilege identity, leases, crash/restart and checkpoint resume. Hosted worker or recurring schedule activation requires separate explicit owner approval and must not introduce paid always-on infrastructure implicitly.

Preserve explicit owner approval, separate runtime ledgers/private memory, foreground execution and the prohibition on autonomous real-money trading. Do not change credentials/roles, enable hosted workers/schedules or deploy production as a side effect. L3/L4 autonomy and production worker release remain unreleased.

## Historical validation record — UX Intelligence independent report verification (before PR #314 merge)

**PR:** [#314 — Add independent Risk Auditor verification to UX review](https://github.com/mixmasti12-create/darkfinmo/pull/314)  
**Validated code/test revision:** `3686cb10dd3479e9e809248a4729155c17b2a2a9` (CircleCI passed). The current PR head `0a64236e6ca7b11a40177b8769cf5b945fd7c075` contained documentation-only follow-up edits at that historical checkpoint.

- UX Intelligence produces a bounded six-dimension index from explicitly supplied first-party observations; Risk Auditor independently recomputes that index from the same ephemeral task context.
- A task/run/step-bound `experience-report-integrity` record carries deterministic checks and a hash of the reviewed output. The raw observation is not stored in the verification ledger.
- The originating Entity Core task remains incomplete unless the independent verification record is persisted with a passing result.
- The acceptance boundary is deliberately narrow: no live-site inspection, DOM/screenshots/telemetry, customer-account access, WCAG conformance result or usability-study claim.
- CircleCI passed on the code/test revision `3686cb10dd3479e9e809248a4729155c17b2a2a9`. PR #314 subsequently merged at `874bb9bf4effab25658189a0105502d37f59ee62`; its merged state is recorded in the acceptance matrix above.

**Next after that historical slice:** PR #318 has since accepted the visible-page Browser Agent OS lifecycle. The active next gate is broader independent Risk coverage and real settled task evidence, as listed above; hosted worker commissioning and L3/L4 autonomy remain separate release gates.


## Live Digital Workforce status checkpoint — 9 December 2026

This addendum supersedes older repository-head and “current status” statements elsewhere in this historical execution record. It is a status snapshot, not a declaration that every roadmap phase is complete.

**Verified `main`:** `473f45ce1ce2bf586e5ba96d54ef7da0498ba72a` (PR #451, Node Agent OS six-role Risk-gated mission acceptance). PR #443 adds Node private-workspace worker process-kill recovery; PR #444 adds all-six-role Browser IndexedDB reload persistence; PR #445 adds Browser specialist private workspace reuse/result writeback; PR #447 and PR #449 validate Entity Core workspace reload and process-kill recovery; PR #451 exercises all six role model paths in one Node finance mission and requires four distinct deliverables to have exact passing Risk receipts before read-only Commander readiness. Exact PR #451 head `711abb2e853d3e87bc01a9d8d800fef8fe23ada2` passed full repository tests, TypeScript, production build, built-server/API smoke, full browser regression, CircleCI and isolated Agent OS Function bundle/standalone-entry/artifact publication before merge. Post-merge checks are tracked separately; no production deployment or worker activation is implied.

### Roadmap phase assessment

| Phase | Current assessment | Evidence boundary / remaining gate |
| --- | --- | --- |
| 1. Six-role operating foundation | **Largely established** | Six persistent Node Agent OS identities, role permissions, Entity Core, Universal Agent Runtime, Model Centre and runtime-separated stores exist. Complete acceptance of every role and runtime remains open. |
| 2. Independent tool execution | **Six-role Node mission acceptance passed on synthetic fixtures; real-work L2 remains partial** | PR #451 exercises Commander, Data Scout, Quant Strategist, Risk Auditor, UX Intelligence and Evolution in one local Ollama-compatible scripted workflow. Four task deliverables each require a separate successful `risk.artifact.verify` invocation and exact target/reviewer/run/output-hash receipt before read-only Commander readiness. UX deliverables are specifically shown to block readiness until reviewed. The mission is not auto-closed. This does not establish live-source accuracy, actual model quality or full Node/Browser/Entity Core L2. |
| 3. Private memory, workspace and recovery | **Node restart, Browser reload/continuity and Entity Core resumed-task reload acceptance passed** | Node Agent OS private SQLite workspaces for all six roles survive worker SIGKILL and fresh-process reopen (PR #443). Browser Agent OS all-six-role IndexedDB workspaces survive page reload, and specialists reuse/write task-linked results privately (PRs #444/#445). Entity Core's resumed Finance & News workflow now proves task/trace-scoped workspace artifacts for Data Scout, Quant Strategist, Risk Auditor and Commander survive a subsequent page reload/fresh Worker initialization (PR #447). PR #449 now proves a pre-existing Entity Core Data Scout task/trace workspace artifact survives Chromium and the Node worker being SIGKILLed, is restored by a fresh process before task resume, and is supplied to a fresh specialist runtime. Host power-loss, cross-device recovery and hosted-worker resume remain unproven. The three runtimes keep separate ledgers. |
| 4. Department collaboration | **Bounded six-role Node mission accepted; autonomous department remains partial** | PR #451 demonstrates one mixed finance mission with role-specific Data Scout, Quant, UX, Risk, Evolution and Commander responsibilities; four business deliverables have independent Risk receipts before Commander-ready status. The workflow uses synthetic source/model fixtures, leaves the mission open and does not implement recurring or unattended department operations. Broad mixed-workload and cross-runtime acceptance remain open. |
| 5. Business workflow integrations | **Early / partial** | Finance research, source capture, deterministic quantitative analysis, UX observation, quality review and repository/operations integrations are available in bounded paths. A complete cross-department business capability layer, including customer operations, is not established. |
| 6. Monitoring and recurring work | **Partial; not continuously autonomous** | Owner-enabled foreground/site-open execution and persisted schedule/task state exist. The free-tier hosted worker prototype is not deployed or active; recurring hosted workflows are not commissioned. |
| 7. Evaluated learning and bounded improvement | **Partial** | Evolution has evidence-eligibility controls, repeat-failure analysis and descriptive Node/Browser outcome evaluators. It remains advisory; qualified real settled-task cohorts and demonstrated before/after improvement are not yet established. No self-modifying production code, permissions or deployment authority is granted. |
| 8. Organization-level autonomy | **Not released** | No L4 organization autonomy, autonomous resource allocation or self-directed cross-department operation is commissioned. |

### Eight employee capabilities — current evidence

- **Intelligence:** task-specific research and reasoning exist; factual quality still depends on source validation and independent verification.
- **Memory:** Node Agent OS has six-role private SQLite workspaces with worker process-kill/fresh-process recovery (PR #443). Browser Agent OS has six per-agent IndexedDB workspaces with reload persistence (PR #444) and accepted specialist task-context reuse/result writeback (PR #445). Entity Core has separate per-agent private memory, checkpoints and task/trace-scoped workspaces; PR #447 proves produced Finance & News artifacts survive a later page reload after task recovery, and PR #449 proves a pre-existing task artifact survives the actual Chromium/Node worker SIGKILL and is restored before resume. Cross-device and hosted-worker durability remain open. These stores remain separate.
- **Execution:** PR #451 demonstrates an integrated Node mission with registered Data Scout, Quant and UX tools, four separate Risk reviews and read-only Commander readiness. Browser Agent OS and Entity Core retain distinct accepted task paths. The six-role acceptance uses scripted synthetic fixtures and is not evidence of live-source truth or model quality.
- **Communication:** structured messages, handoffs and task-linked progress exist in the bounded orchestration paths.
- **Ownership:** mission/task ownership, explicit task state, run records, checkpoints and closeout gates exist; broad outcome ownership across all departments is not yet accepted.
- **Collaboration:** PR #451 demonstrates bounded six-role collaboration within one Node finance mission; nested delegation and verified-child consumption remain limited, and autonomous departments are not commissioned.
- **Accountability:** PR #451 requires a distinct passed Risk verifier task/invocation/output hash for every one of the four non-Risk deliverables before Commander readiness. A passing receipt establishes artifact-integrity checks and exact lineage, not publisher authenticity or financial claim truth.
- **Improvement:** Evolution can analyze eligible failures/outcomes and propose governed doctrine changes. It cannot directly rewrite production software, grant itself authority or deploy changes; measured real-world improvement remains unproven.

### Autonomy level assessment

| Level | Status |
| --- | --- |
| L1 — Assisted employee | **Available for defined workflows**, with role/runtime limitations. |
| L2 — Bounded operational employee | **Partially accepted for narrow task families and synthetic mission-level acceptance.** PR #451 exercises all six roles in one Node workflow and proves four deliverables are separately Risk-gated before read-only Commander readiness; real permitted work, model quality and cross-runtime parity remain open. |
| L3 — Autonomous department | **Not released.** Needs real-work reliability, opt-in scheduling, restart-safe operations, budget/policy enforcement and routine-exception acceptance. |
| L4 — Governed AI organization | **Not released.** Depends on proven L2 and L3 departments, measured resource controls and explicit owner governance. |

### Release and evidence constraints

DarkFinMo remains finance-first. The owner remains the authority. Autonomous real-money trading is prohibited; paper trading remains outside product scope. High-impact financial actions, external communications, credential/security changes, paid resource consumption and production deployment retain approval gates. Initial operation remains free-first. A successful synthetic integration test proves the tested orchestration and receipt contract only; it does not establish live-source truth, forecasting skill, physical-device behavior, a deployed worker or full organizational autonomy.

**Immediate implementation sequence:** (1) repeat the six-role Risk-gated mission on permitted real finance sources with claim-level corroboration and owner review; (2) establish equivalent bounded acceptance for Browser Agent OS and Entity Core while retaining separate ledgers; (3) qualify real settled-task Model Centre cohorts and demonstrate measured before/after outcomes; (4) validate the free-tier hosted worker's restart, quota, lease, resume and recurring-task controls as a separately approved release gate. L3/L4 remain blocked until these gates are met.


### PR #440 — Node Agent OS private per-agent workspaces [MERGED]

PR #440 adds a SQLite-backed private workspace to the Node Agent OS for Commander, Data Scout, Quant Strategist, Risk Auditor, UX Intelligence and Evolution Agent. Each identity has versioned list/read/write tools; the caller identity comes from the trusted runtime context rather than model-supplied input. Workspace data stays separate from shared evidence and trace content.

Acceptance coverage exercises all six identities through the trusted tool adapters, attempts to forge another agent identity, checks that Evolution has workspace access without `tasks.execute`, and verifies per-agent key namespaces. Core tests cover optimistic version conflicts, key/path validation, 7.5 KiB item bounds, 100-item per-agent limits, nesting limits, secret-like field-name rejection, content hashes and timestamps, plus persistence after closing and reopening the same SQLite database file. This close/reopen test is not evidence of host power-loss, cross-device durability or a killed production worker restart.

Exact PR head `863e831223d85c7be6feb523219f48c56f17f369` passed push [CI 48276401321](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48276401321) and PR [CI 48276413970](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48276413970): repository tests, TypeScript, production build, built-server/API smoke, browser regression and isolated Agent OS Function packaging/standalone-entry validation. Squash merge: `ba2fc3d280c141ac487de1c13ac9616ecb178f56`. Post-merge CI is tracked separately.

**Boundary:** this is a private workspace capability for the Node Agent OS, not a shared database across Node, Browser Agent OS and Entity Core. Evolution remains advisory-only and receives no ordinary task-execution authority. Workspace records are internal working context, not verified evidence. No hosted worker, recurring schedule, production deployment, external write action, real-money trading or paper-trading feature is activated.


### 9 December 2026 workspace recovery update

PR #443 (merged as `090117583ea4e6ec62a78f2ddf684710023aa6de`) adds a true Node Agent OS worker process-kill acceptance for private workspace persistence. The test terminates the worker with `SIGKILL`, opens the same SQLite database from a fresh process, and verifies the six role-scoped workspace records, hashes, versions, timestamps and privacy boundaries. This is a worker-process recovery test, not host power-loss, cross-device recovery or hosted-worker commissioning.

PR #444 (merged as `b8d126df1c1c8de6269bde50ac96e01d169968c7`) proves all six Browser Agent OS per-agent IndexedDB workspaces survive a page reload and fresh Worker initialization, with owner isolation and no private-content leakage into shared traces.

PR #445 (merged as `55828bc0c161364853c29985bb79e62066b6823b`; exact head `10593346834110512c4c2ead38dbde590b006ed5`) adds Browser specialist runtime continuity: each specialist receives only its own bounded workspace entries in its next task and persists its successful task result and Risk review outcome to that same private workspace. Task-result writes are idempotent and cross-agent ownership is rejected. The corrected head passed full GitHub TypeScript/test/build/API-smoke/browser regression, authenticated Browser/data-science checks, isolated Agent OS Function packaging/standalone-entry validation and CircleCI before merge.

Node Agent OS, Browser Agent OS and Entity Core continue to retain separate storage and identity boundaries. No common writable ledger, new permission, hosted worker, production deployment or autonomous trading authority is introduced by these workspace changes.


### PR #447 — Entity Core task-workspace artifact recovery acceptance [MERGED as `31f3ecca24c1e27b8a08df7be16184d1c811005c`]

The existing Entity Core process-recovery browser acceptance now reads actual task-local `agentWorkspaces` records from the persisted Entity Core state. It asserts non-empty workspace artifacts for the Data Scout, Quant Strategist, Risk Auditor and Commander participating in the Finance & News workflow; validates exact task/trace ownership, required step attribution and bounded evidence-reference shape; then reloads the browser application and requires the task/trace-scoped workspace artifact projection to be unchanged. The test retains the earlier SIGKILL/recovery, tool invocation, source evidence and independent Risk receipt assertions. Exact PR head `42753151a47e2ec50a24fdc3b19f31ebb389698b` passed the full TypeScript/test/build/API smoke/browser regression, authenticated Browser/data-science checks, isolated Agent OS Function bundle/standalone-entry validation and CircleCI before merge.

**Evidence boundary:** Chromium and the Node worker are SIGKILLed while Data Scout is still retrieving its first source, before its task-result workspace artifact has been written. The resumed run then produces workspace artifacts for the participating roles, and those artifacts survive a later page reload/fresh Worker initialization. This is not proof that pre-existing Entity Core workspace artifacts survive the SIGKILL itself, nor host power loss, cross-device recovery or hosted worker resumption. It introduces no new store or permissions and preserves separate Entity Core, Browser Agent OS and Node Agent OS ledgers.


### PR #449 — Entity Core pre-existing private workspace survives worker SIGKILL [MERGED as `0fdc4b4275672968f76c99359a54a0ea1ea2078c`]

The real Entity Core Chromium/Node process-recovery acceptance commits a synthetic Data Scout workspace artifact for the exact in-flight task/trace before SIGKILL. A fresh browser profile process must restore the same artifact ID, owner, task, trace, step and content before the interrupted task can be resumed. A separate state-adapter/runtime test writes the artifact before adapter reinitialization, then proves the fresh Data Scout handler receives the exact restored private workspace entry. The artifact remains internal working context, not verified evidence.

The test uses the existing Entity Core IndexedDB primary state and the production workspace record shape. It adds no store, permission, model dependency or production authority. The browser fixture is synthetic and is not market evidence. Exact PR head `6ad3e6eeae64689c8a368d7b95bb48afc86e7edf` passed full repository tests/typecheck/build/API smoke/browser regression, authenticated Browser/data-science checks, isolated Agent OS Function packaging/artifact publication and CircleCI before squash merge. This establishes the tested local browser-profile/worker restart boundary only; host power-loss, cross-device recovery and hosted-worker resume remain open.


### PR #451 — Node Agent OS six-role mission with Risk-gated Commander readiness [MERGED as `473f45ce1ce2bf586e5ba96d54ef7da0498ba72a`]

The existing local Ollama-compatible end-to-end finance workflow now exercises all six canonical role model paths within one mission: Commander, Data Scout, Quant Strategist, Risk Auditor, UX Intelligence and Evolution Agent. Data Scout captures a synthetic allowlisted official-domain page and receives a separate Risk review before Quant analysis. Quant's deterministic calculation receives its own independent Risk review. UX Intelligence completes two distinct deliverables—financial-news source triage and an owner-supplied UX observation—and each receives its own Risk task and registered verifier invocation.

The acceptance checks the incomplete state first: after Data Scout and Quant have passing receipts, Commander readiness remains `awaiting_independent_risk_review` because the two completed UX deliverables are not yet reviewed. After both UX Risk tasks pass, the read-only readiness projection returns `ready_for_commander_review`, with four verified deliverables and four completed Risk review tasks. Every receipt is checked against its exact target task, reviewer task, invocation ID and reviewer output hash. The mission remains `running`; no automatic closeout or external action is authorized. Evolution's governed doctrine proposal and Risk review, followed by Commander's staging-only decision and explicit approval, remain part of the same workflow.

**Evidence boundary:** the Ollama-compatible model endpoint, official-domain page, search response, numeric input and UX observation are scripted synthetic fixtures. The test proves registered tool execution paths, task ownership, receipt lineage and the Commander readiness gate—not live-source accuracy, actual LLM reasoning quality, real-market forecasting skill or all-six-role L2 on real work. The acceptance is Node Agent OS only; Browser Agent OS and Entity Core keep separate execution and evidence models. Exact PR head `711abb2e853d3e87bc01a9d8d800fef8fe23ada2` passed repository tests, TypeScript, production build, built-server/API smoke, full browser regression, CircleCI and isolated Agent OS Function bundling/standalone-entry/artifact publication before merge.

## Live Digital Workforce status checkpoint — 9 December 2026 (post PR #454)

**Verified `main`:** `e66893259b7d64fde78276c18bfef1b43b8b5ff2`. PR #146 merged as `ec07581fff21b9b09d62ac4c6d846a83bfd2746d`; PR #454 merged as `e66893259b7d64fde78276c18bfef1b43b8b5ff2`. The permanent Digital Workforce principle remains unchanged: employees are accepted by executed, verified and evidenced work—not by persona or generated plans. Entity Core, Universal Agent Runtime, all six roles and Model Centre remain foundational; Node Agent OS, Browser Agent OS and Entity Core retain separate authoritative stores.

### New claim-review capability

- **PR #146 — manual financial claim-review docket [MERGED]:** Risk's bounded source-review artifact now includes a compact docket for up to six extracted numeric claims. It carries six explicit review checks, status codes, source indexes and null dispositions. It is a manual handoff only: no automatic Risk dispatch, no automated claim verification and no implied human decision.
- **PR #454 — Node Agent OS owner-disposition ledger [MERGED]:** persists three owner-review outcomes—`supported_after_review`, `rejected_after_review` and `more_evidence_required`—in an append-only SQLite ledger. Each record is bound to the exact completed Data Scout finance-research task, source artifact/hash, official-page evidence fact/hash, Risk Auditor task/run/invocation, reviewer output/artifact and invocation-bound verification receipt. The selected source must have an exact passing official-page source-integrity check for allowlist, content hash, Data Scout ownership, source URL, retrieval timestamp, freshness and canonical source mapping. Search leads and unmatched facts are not eligible.
- The write/list API is bearer-authenticated and local to the Node Agent OS companion. Idempotency keys prevent duplicate writes; expected-previous-disposition checks prevent silent stale revisions; SQLite triggers enforce append-only history and the ledger survives database close/reopen.
- A disposition is a record of the authenticated local owner's review position only. It leaves `claimTruthStatus`, `sourceIndependenceStatus`, automated verification and quantitative approval unassessed/not approved. It does not automatically dispatch another agent, certify a factual claim, authorize an investment recommendation or place a trade.
- PR #454 exact-head GitHub Actions passed repository typecheck/tests, production build, built-server/API smoke, full browser regression and isolated Agent OS Function bundle/entry-point checks; CircleCI passed before merge ([run 48295093902](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48295093902)). Post-merge checks on `e668932` are tracked separately ([run 48295902163](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48295902163)). The Function package was published only to its dedicated build-artifact branch; no worker was activated and no production deployment occurred.

### Updated acceptance assessment

| Capability / phase | Current assessment | Remaining acceptance |
| --- | --- | --- |
| Six-role foundation | **Largely established** | Complete all-role, all-runtime operational acceptance remains open. |
| Independent tool execution | **Selected L2 workflows accepted; broad L2 partial** | Validate permitted real jobs and measured outcome quality across all six roles and all three runtimes. |
| Memory, workspaces and recovery | **Strong bounded acceptance** | Host power-loss, cross-device and commissioned hosted-worker recovery remain unproven. |
| Department collaboration | **One bounded six-role Node mission accepted on synthetic fixtures** | Real mixed-workload department, recurring operations and exception handling remain open. |
| Financial claim review | **Separate owner-disposition workflows accepted in Node, Browser Agent OS and Entity Core, each with runtime-specific storage and lineage checks** | Node SQLite is local to Node Agent OS; Browser and Entity Core history is IndexedDB-local. Server-backed/cross-device durability, profile-loss recovery, production Neon Auth positive path and independent claim corroboration remain open. |
| Monitoring and recurring work | **Partial / owner-controlled** | Free-tier worker, quotas, leases, restart/resume and recurring schedules need separate acceptance and approval. |
| Evaluated learning | **Advisory / partial** | Real settled cohorts and measured before/after improvement remain open. |
| Autonomous departments / organization | **L3/L4 not released** | Requires proven real-work L2, bounded department reliability, resource controls, monitoring and owner governance. |

### Immediate implementation sequence

1. Add an owner-facing review experience that consumes the Node ledger through its local authenticated boundary; do not imply the current Browser Agent OS Mission Control already reads this Node store.
2. Implement equivalent claim-disposition contracts independently inside Browser Agent OS and Entity Core, preserving each runtime's own owner-authority model, evidence lineage, append-only history and storage.
3. Add a read-only cross-runtime owner view only after the three source-owned projections exist; never create a shared mutable database or merge private memory.
4. Validate the full source-review path on permitted real financial sources, including publication/event/retrieval date distinction, source rights, identity, source independence, changed/stale pages and independent corroboration. Human dispositions remain distinct from factual truth.
5. Qualify real settled-task Model Centre cohorts and measured learning outcomes.
6. Keep free-tier worker commissioning, recurring schedules, L3/L4 autonomy and any production deployment behind separate explicit approval gates.

**Boundaries:** DarkFinMo remains finance-first. The human owner remains the final authority. Autonomous real-money trading is prohibited. No paid always-on worker, worker activation, production deployment, permission expansion or external action is authorized by these merges.


## Current follow-up — 10 December 2026

**Verified main:** `493fb7865e7b6eab990e66b1cf7d3688d4b23071`. The Digital Workforce principle is additive to the existing DarkFinMo architecture: Entity Core remains central command and governance; the Universal Agent Runtime, six canonical roles and Model Centre remain; Node Agent OS, Browser Agent OS and Entity Core retain separate identities, stores, private memory and tool authority.

**Completed since the previous checkpoint:**

- PR #495 (`09bac9e96095fbf6ea81ec20fb7aab582305b8f8`) added source-bound adjacent issuer/fiscal-period context to Entity Core's real SEC Form 8-K revenue candidate. The captured source excerpt, previous-sentence context and structured issuer hint are hash-bound. Risk independently re-extracts the candidate and recalculates the illustrative arithmetic. The test leaves forecast generation abstained because market prices and validated forecast inputs are unavailable. This is extraction and calculation integrity, not claim truth.
- PR #496 (`6f74be561735f298dfd4097130029fdea34bd515`) integrated the existing curated finance-source hostname registry into Entity Core's captured-value comparison. Registered hostname aliases receive canonical organization labels; unregistered hostnames are counted; Risk independently recomputes the identity metadata and comparison receipt; tampered labels are rejected; older comparison receipts remain verifiable. The UI treats this as hostname classification only. Claim truth and source independence remain `not_assessed`.
- PR #498 (`493fb7865e7b6eab990e66b1cf7d3688d4b23071`) links every Entity Core captured-value comparison source to the exact accepted source index and its independently Risk-verified date-lineage record. The research report places the excerpt hash, original source URL, unverified search-provider/publisher-page publication metadata, retrieval timestamp and unverified resolved/canonical URL metadata next to the numeric comparison. Risk recomputes source links and receipt hashes, rejects tampered indices, and continues to verify PR #496 and pre-registry legacy receipts. Event date remains not extracted, rights remain not assessed, and claim truth/source independence remain `not_assessed`; source chronology is traceability, not factual corroboration.
- PR #498 exact-head validation passed GitHub CI [48535213187](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48535213187), browser/auth/account regression [48535213039](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48535213039), signed-in owner-review acceptance [48535213429](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48535213429) and CircleCI [workflow/job](https://app.circleci.com/workflow/e8f46a3f-d073-452e-88f6-16089326ad0d/job/91736cfe-f01c-45ae-97a4-c765ff13ad75). Post-merge validation on the exact main commit also passed: GitHub CI [48535848652](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48535848652), browser/auth/account regression [48535848580](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48535848580) and CircleCI [workflow/job](https://app.circleci.com/workflow/0f78b6d8-8c5e-4816-b8ae-879a23ed86c9/job/b74455a9-a1b6-4e4e-a9c1-d0dd52dd6330). The isolated Function bundle/checksum were published as build artifacts only; no worker or production service was activated.
- PR #496 exact-head validation passed GitHub CI [48532264146](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48532264146), browser/auth/account regression [48532264271](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48532264271), signed-in owner-review acceptance [48532264152](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48532264152) and CircleCI [workflow/job](https://app.circleci.com/workflow/4a6fa4ba-aacf-4e07-ae7e-8485eec95eed/job/8a183cf8-3bf0-44f0-86b8-18d24f832d53). Post-merge mainline CI [48532934195](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48532934195), browser/auth/account checks [48532934211](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48532934211) and CircleCI [workflow/job](https://app.circleci.com/workflow/063ca6fe-74f9-4045-9814-cec925a84961/job/3fd331e7-d039-437c-98a4-cef7e1fa5ce8) passed. The isolated Agent OS Function package/checksum was published to its dedicated build-artifact branch; this does not deploy or commission a worker.

**Current completion assessment:** the six-role foundation, task/evidence contracts, Model Centre advisory paths, business capability catalogue and runtime-specific execution/storage paths are substantially scaffolded and tested. Three bounded real-source Data Scout→Risk→Quant→Risk chains have been accepted—one each in Node, Browser Agent OS and Entity Core. Entity Core now binds numeric claims to adjacent issuer/period context, labels registered source hostnames and links compared values to exact Risk-verified capture chronology. These improve extraction provenance and traceability; they do not yet prove broad all-six-role/all-task L2, live discovery quality, publisher authenticity, independent corroboration, factual claim truth, investment/forecast skill or cross-runtime parity. Node process-kill recovery and Browser/Entity Core reload/recovery paths have bounded evidence; host/device loss and cross-device durability remain open. The isolated worker bundle is not an activated hosted worker. Recurring operations, measured Evolution improvement, L3 autonomous departments and L4 governed organization remain unreleased.

**Next implementation sequence:**

1. Build a claim-level corroboration path over captured financial claims. It must compare issuer, metric, reporting period, unit, numeric values, source documents, source publication/retrieval chronology and conflicts. Keep hostname identity, publisher authentication, document authorship, beneficial ownership, editorial independence and claim truth as separately assessed dimensions; do not infer one from another.
2. Qualify live public-source discovery and retrieval beyond fixed search leads, preserve rights/reuse limits, then connect the evidence to the existing owner-disposition workflows without merging the three runtime ledgers.
3. Extend real permitted operational acceptance to all six roles and registered task types in Node, Browser Agent OS and Entity Core, including blocked, rejected, cancelled, stale, revoked, retried and resumed paths.
4. Qualify Model Centre v4 on eligible real settled-task cohorts and publish sample sizes, calibration/reliability measures and uncertainty. Evolution remains advisory until measured improvement is demonstrated.
5. Prove host/device-loss and cross-device recovery, then test free-tier worker budgets, quotas, lease fencing, retry/resume, monitoring, alerting and stop controls. Production trigger, worker and recurring schedule activation remain separately owner-approved.
6. Commission L3 departments only after real-work L2 and reliability gates pass. L4 remains an owner-directed governance target, not present capability.

**Non-negotiable boundaries:** finance-first product identity; owner remains final authority; no autonomous real-money trading; no paid always-on hosting dependency; no self-granted permissions; no unapproved external communications, security changes or production deployments; no claim that an agent is operational without a persisted deliverable and appropriate independent verification.



## Continuation checkpoint after PR #501 — 10 December 2026

**Verified main:** `0cfe262ea65d814793e95fff74eb66eac784cacd`. PR #501 is merged. The permanent Digital Workforce architecture remains unchanged: Entity Core remains the central command/governance interface; Universal Agent Runtime, six canonical roles and Model Centre remain; Node Agent OS, Browser Agent OS and Entity Core continue to own separate runtimes, stores and private memory.

### Delivered: PR #501 — Risk-verified claim-level assessment

Entity Core's captured-value comparison now carries a versioned assessment per issuer/metric/reporting-period/unit scope. It distinguishes a single-source-only observation, matching but unverified captured values, cross-source value conflict and within-source conflict. The owner-facing research report exposes the classification.

The assessment keeps corroboration, publisher authenticity, document authorship, source independence, claim truth and content-reuse rights separate and explicitly `not_assessed`. Risk recomputes the comparison and assessment from the captured source set, binds them to the receipt hash, rejects altered statuses and preserves compatibility with the previous PR #498 capture-lineage receipt. This does not verify external claims or establish independent publishers.

Exact PR-head checks passed: GitHub CI [48538105340](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48538105340), browser regression [48538105380](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48538105380), signed-in owner-review acceptance [48538105361](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48538105361), and [CircleCI](https://app.circleci.com/workflow/6ffb90d7-687f-4c7f-a73b-5a9baabfefbe/job/d33993ee-7de7-485f-8dd6-fda631ce87f3). Exact merge-commit post-merge validation was still pending at this checkpoint: GitHub CI [48538717334](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48538717334), browser regression [48538717342](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48538717342), and [CircleCI](https://app.circleci.com/workflow/c2d2ad1e-5546-4daf-a76c-665c9571b21c/job/c615056b-c4bf-4e06-8a1a-bd11dedd1197).

### Work in parallel: PR #502

PR #502 is a separate draft for Business Capability Layer enforcement. It introduces strict runtime/work-unit/accountable-agent resolution and checks Node and Browser task execution before specialist tool execution, with internal-only Commander mission coordination and a distinct Evolution learning-review mapping. Its authority boundary explicitly says BCL assignment is not a permission grant. It remains unmerged until its GitHub Actions, browser and CircleCI checks pass. It does not replace Entity Core's registered-executor checks or merge runtime ledgers.

### Next work sequence

1. Finish post-merge validation of PR #501 and record the exact outcome.
2. Complete PR #502 only after all required checks pass; audit every runtime's actual task types against the capability catalogue so strict enforcement does not reject legitimate registered work or permit ambiguous ownership.
3. Extend corroboration beyond structural value comparison. Require evidence for source document, issuer, metric, period, unit, chronology, authenticity, authorship and editorial independence; keep unknown states explicit and preserve conflicts.
4. Broaden real permitted L2 acceptance to all six agents and all three runtimes, with negative paths, failure, cancellation, retry and resume acceptance.
5. Validate Model Centre v4 on eligible real settled-task cohorts; measured Evolution improvement remains a release gate.
6. Keep recurring tasks, hosted workers, L3 departments and L4 organizational autonomy behind free-tier resource validation and separate explicit owner approval.

**Boundaries:** finance-first product identity, owner authority, no autonomous real-money trading, no paid always-on dependency, no self-granted permissions and no unapproved external writes, security changes or production deployments.



## Continuation update — PR #502 merged — 10 December 2026

**Verified main head:** `ce159f75f35a0fcfced0adce998a15a60779aced`. PR #502 adds strict Business Capability Layer tuple resolution for `(runtime, work unit, accountable agent)`. The Node Agent Runtime rejects missing/mismatched accountability before model inference. Browser Agent OS checks the tuple at its local tool-execution boundary. The catalogue includes internal-only Commander mission coordination, the previously missing Node Quant/UX mappings, and Evolution's separate advisory learning-review responsibility.

This is an accountability mapping, not an execution permission. Current runtime permissions, live schemas, trusted tool adapters, owner approvals, Risk verification and source-owned stores remain authoritative. Entity Core's separate registered-executor checks remain unchanged. No external actions, recurring automation, paid workers or autonomous trading were enabled.

Exact PR-head GitHub Actions and CircleCI passed. Post-merge runs on `ce159f7` were still pending at this checkpoint: GitHub CI [48539113576](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48539113576), browser regression [48539113597](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48539113597), and [CircleCI](https://app.circleci.com/workflow/8b313832-c719-45a6-aab0-257b22ef70e6/job/a870247d-ce50-4f68-89c5-dda7f001801f).

PR #501's merge-commit main CI had been cancelled when PR #502's mainline update began; its PR-head checks passed, and the PR #501 browser and CircleCI merge checks passed. The combined current-mainline validation is the next authoritative gate for the two changes together.

**Next:** verify all BCL assignments against actual runtime task types; broaden real permitted work and negative role-mismatch / failure / cancellation / retry / resume acceptance for all six roles across Node, Browser and Entity Core; only then move toward department commissioning.



## Entity Core Business Capability Layer executable-handler coverage — 10 December 2026

This continuation closes a remaining accountability gap in Entity Core's registered capability handlers. Three already-registered handler families now have explicit BCL work-unit ownership: owner conversation assistance (Commander), local code assistance (Commander), and local task-history/evidence-memory access (Commander). These assignments describe responsibility and deliverables; they do not grant model, tool, repository, network or other execution permissions.

Entity Core tool-contract construction now fails closed when an actually executable handler (available or session-only) has no BCL assignment. User-opt-in handlers that are not yet executable remain non-executable; if later enabled, they must have a matching BCL assignment before the runtime exposes them. The currently unregistered connected-app comparison handler is deliberately not assigned in this increment and is rejected if supplied as executable until its responsibility mapping is added. The change also makes the catalogue reject duplicate runtime/work-unit owners and work units with multiple accountable agents.

Acceptance adds a fully enabled Entity Core profile covering every executable registered handler and checks exact agreement between handler owner and BCL owner, including the previously unmapped chat, code-assistance and task-history handlers. A negative test proves a future executable handler without a mapping is refused. Exact-head and post-merge checks must be recorded only after their results complete.

**Authority boundaries remain unchanged:** role accountability is not a permission grant; existing registered-executor, Core permission, tool-adapter, user-opt-in and approval checks remain authoritative. No repository write, code execution, external action, recurring schedule, hosted worker, deployment or trading capability is introduced.


## PR #505 — Entity Core Business Capability Layer executable-handler coverage — 10 December 2026

PR #505 is merged to main as 7bd78e24ce39cc4ee57da2f85031182a56e2e97a. The Business Capability Layer now contains thirteen capabilities and validates that each runtime/work-unit tuple has exactly one accountable role. Entity Core tool-contract construction fails closed if an actually executable handler has no BCL assignment. This adds explicit Commander accountability for owner communication/task clarification, local code assistance and local task-history/evidence-memory access. The connected-app comparison handler remains unassigned and is not exposed as executable until its mapping is added.

The new mappings document responsibility and expected outputs only. They do not grant model, tool, repository, network, privileged or external-action permissions. Existing registered-executor checks, live permissions, user opt-in and approval gates remain authoritative.

Exact PR-head checks passed: GitHub CI 48542071067, authenticated browser regression 48542170262, and CircleCI. Post-merge mainline GitHub CI 48542911618, browser regression 48542911771, and CircleCI also passed.

## Claim-disposition runtime acceptance correction — 10 December 2026

The earlier statement that Browser Agent OS and Entity Core owner-disposition equivalents were still unimplemented is superseded. Node Agent OS, Browser Agent OS and Entity Core each have their own accepted owner-review path:

- Node Agent OS stores owner decisions in its own append-only SQLite ledger (PR #454).
- Browser Agent OS has a separate append-only IndexedDB ledger and Mission Control UI (PRs #462, #468, #471). Owner decisions are excluded from Browser cloud snapshots.
- Entity Core has a separate signed-in-account-checked, Risk-lineage-bound append-only service and owner panel (PRs #463, #466, #477). Its history is stored in darkfinmo-entity-memory IndexedDB in the local browser profile. Positive browser acceptance uses synthetic auth and synthetic evidence.

Page-reload persistence is not cross-device durability. Browser and Entity Core owner history is not uploaded or synced between devices. Node's SQLite history is owned by its Node runtime and is not a central account ledger. No cross-runtime ledger merge is authorized.

**Remaining:** account/device portability, profile-clear recovery, server-backed persistence where justified, production Neon Auth positive-path acceptance, and real-source owner outcomes plus independent factual corroboration. Human disposition remains a review position only; claim truth and source independence remain separate evidence questions.


## Browser Agent OS task accountability alignment — PR #508 — 10 December 2026

PR #508 is merged to main as af808acc513e37ec2f620a53475cf9b92741667d. Browser Agent OS now resolves the shared Business Capability Layer's exact runtime/work-unit/agent assignment before it persists root or delegated tasks, uses the same source for task-evidence cohort selection, and rechecks accountability immediately before local tool execution. This removes duplicate Browser task-type allowlists while retaining the independent permission, schema, tool-adapter and checkpoint checks. The accepted task families are Data Scout finance_research, Quant Strategist finance_calculation, Risk Auditor risk_review, and UX Intelligence news_research / ux_audit. Commander remains a coordinator; Evolution remains advisory-only.

Exact-head GitHub CI [48544856976](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48544856976), browser regression [48544857116](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48544857116), and CircleCI [workflow/job](https://app.circleci.com/workflow/3a818c8e-dc34-4086-bb80-1d2556060b8a/job/71f591eb-d0e1-4194-9c0c-b4bda5b57307) passed before merge. Post-merge mainline GitHub CI, browser regression and CircleCI are tracked separately; do not treat the PR-head result as post-merge validation.

This is task-accountability enforcement, not a permission grant. No automatic workers, recurring schedules, external writes, deployments or trading capability were enabled.

## Continuation checkpoint — PR #510/#511/#512/#517/#520 merged — 10 December 2026

**Verified main:** b970b665beb7a877bb24f0f8ff5d325708372ff3. This checkpoint records separately owned outcome reporting in Node Agent OS, Browser Agent OS and Entity Core. It does not replace Entity Core, Universal Agent Runtime, the six canonical roles, Model Centre, or any runtime's own task, memory, permission or evidence store.

### Completed on main

- **PR #510 — Node Business Capability Layer enforcement:** runtime/work-unit/accountable-agent ownership is resolved before Node task intake and rechecked when recurring Node schedules fire. This is a responsibility mapping only; permissions, registered tools, Risk checks and owner approvals remain independent authorities. It does not commission a recurring worker or create L3 autonomy.
- **PR #511 — publisher attribution provenance:** public-page readers retain bounded page-declared author and publisher/site metadata across Node and Browser capture paths. Attribution remains explicitly self-declared and unverified; it does not establish author identity, publisher authenticity, editorial independence or claim truth. Risk retains publisherAuthenticityStatus: not_authenticated.
- **PR #512 — Node invocation-bound workforce outcomes:** Node Agent OS distinguishes completed non-Risk deliverables from deliverables whose exact artifact/reviewer task/run/tool invocation/receipt lineage passes the read-only Commander closeout verifier. Risk task completion, successful verifier invocations and passed/failed receipts are separate indicators. This is a source-owned Node SQLite recent-sample report; it does not establish factual quality, model quality, investment merit or causal improvement.
- **PR #517 — Browser Agent OS invocation-bound workforce outcomes:** Browser Agent OS reports from its own IndexedDB missions, tasks, runs, artifacts, verifications, tool invocations and terminal traces. A verified deliverable requires the exact target task/run/artifact and Risk reviewer task/run/artifact/tool-invocation/terminal-trace chain with matching hashes and check dispositions. The aggregate omits task identifiers, objectives, source text and private memory, and flags bounded sampling. It does not combine Browser data with Node or Entity Core records.
- **PR #520 — Entity Core account-bound specialist-step outcomes:** Entity Core reads the live authenticated account identity and its canonical account task ledger, then joins only a unique matching local task by canonical task ID plus originating client task ID. Canonical assignedAgentIds, not local execution-plan claims, drive role assignment counts. Canonical account tasks without a unique local execution context are reported separately. Risk-verified results are counted at specialist-step granularity only when the exact target invocation/output hash, Risk verification, reviewer tool invocation and unique completed reviewer-step trace match the same account/task/run/step. Completed parent-task status is never a proxy for verified specialist output.

The three reports remain source-owned, read-only, bounded projections. They do not pool private memories or create a shared mutable workforce ledger. A Risk receipt proves recorded integrity/reviewer lineage only; it does not establish publisher authenticity, source independence, claim truth, reuse rights, investment merit or model quality.

### Exact-head validation and merge status

PR #512 exact-head GitHub CI passed 1,749/1,749 tests, TypeScript, production build, built-server smoke, the isolated Agent OS Function package check and CircleCI; it merged as 12d32204fe9d52e51bfd010412c87aecb5d768f7, with post-merge validation separately confirmed.

PR #517 exact-head DarkFinMo CI, full browser regression, Android Companion, broader browser smoke and CircleCI passed; its merge commit is 86cec1155bd1ab83541e660d734c9aee0680a41a. Post-merge GitHub Actions and CircleCI also passed on that exact merge commit.

PR #520 exact-head validation passed TypeScript, the full repository test suite, production build, built-server smoke, full browser regression, isolated Agent OS Function package build/import, signed-in Entity Core owner-review browser acceptance, broader browser smoke, Android Companion and CircleCI. It merged as b970b665beb7a877bb24f0f8ff5d325708372ff3. Post-merge DarkFinMo CI, Android Companion, broader browser smoke and CircleCI all passed on exact merge commit b970b665beb7a877bb24f0f8ff5d325708372ff3.

### Current maturity assessment

- **L1 — Assisted employee:** substantially present across planning, research and model-assisted workflows, with quality and task coverage varying by role.
- **L2 — Bounded operational employee:** demonstrated only for selected jobs and source/runtime combinations. The three reports improve measurement of recorded deliverables and Risk-review lineage; they do not establish all-six-role/all-task operational coverage, cross-device completeness or factual claim truth.
- **L3 — Autonomous department:** not commissioned. Schedule code, foreground execution or a packaged worker artifact is not an always-running department.
- **L4 — Governed AI organization:** not achieved; remains a future owner-governed objective.

### Next implementation sequence

1. Complete a real UX Intelligence news-research workflow that consumes Data Scout captures only after the exact child task has passed invocation-bound Risk review. Keep authority, memory and workspace boundaries intact.
2. Expand real permitted L2 acceptance across all six roles and supported work units in each runtime, including role mismatch, missing permissions, blocked/rejected, cancellation, stale evidence, retry, interruption, process/host loss and resume.
3. Prove host/device-loss and cross-device reconstruction of canonical task context, checkpoints and permitted workspaces. Browser and Entity Core reports are local-profile samples; canonical account linkage is not proof of portable local context or cross-device completeness.
4. Qualify Model Centre v4 on eligible real settled-task cohorts and publish sample sizes, calibration/reliability, latency, uncertainty and limitations. Evolution remains advisory until measurable improvement and causal attribution are independently evaluated.
5. Prove free-tier budgets, quotas, lease fencing, retry limits, monitoring, escalation, pause and stop controls. Hosted workers, triggers, recurring schedules and Android background execution require separate explicit owner approval.
6. Commission L3 departments only after real-work L2 and reliability gates pass. L4 organizational coordination follows later governance acceptance.

**Non-negotiable boundaries:** finance-first product identity; the human owner remains final authority; no autonomous real-money trading; no paper trading; no paid always-on hosting dependency; no self-granted permissions; no unapproved external communication, security changes, paid resource usage or production deployment. An agent is operational only for the specific job/runtime whose authorized execution, persisted deliverable, independent verification and measurable outcome have been demonstrated.


## Accepted cross-runtime outcome visibility — PR #526 — 10 December 2026

PR #526 is merged as `f398917cd0e4f50882409d33b01c57dda6b6c954`. Entity Core now presents owner-facing read-only outcomes from the Node Agent OS performance report, Browser Agent OS outcomes and Entity Core's own account-bound step report. Each projection retains its runtime identity, data scope, measurement unit, generated timestamp and sample/bounded warning; the panel does not pool private ledgers, memory, task content or source evidence. Completed and Risk-verified work remain distinct. The Android/Termux route to Node reporting is bodyless GET-only and narrowly allowlisted. Exact-head and post-merge CI, Browser smoke, Android Companion and CircleCI passed.

This is cross-runtime observability—not cross-runtime execution, all-six-role L2 coverage, cross-device persistence or a shared mutable ledger. It gives owners comparable status while preserving source-runtime authority and privacy boundaries.

### Accepted observability increment — PR #526 — 10 December 2026

PR #526 merged as `f398917cd0e4f50882409d33b01c57dda6b6c954`. Entity Core now displays separate read-only outcomes from the Node Agent OS performance endpoint, Browser Agent OS outcomes and Entity Core's own authenticated-account specialist-step records. Each source retains its runtime identity, measure, generated timestamp, bounded sample and persistence scope. The panel does not merge private ledgers, task content, memory or evidence. Completed work and Risk-verified work stay separate. The only mobile bridge added for Node reporting is an allowlisted bodyless GET. Exact-head/post-merge DarkFinMo CI, Browser acceptance, Android Companion and CircleCI passed.

This is owner-facing observability, not cross-runtime execution, all-six-role L2 acceptance, cross-device continuity or a common ledger. Preserve the independent runtime sources of truth.

## Mainline continuation checkpoint — PR #524 — 10 December 2026

**Current verified main:** `cbc7fd8fdb69b7b91774ae248d6c609c8e497b00`.

### Delivered: staged UX Intelligence finance-news research [MERGED]

PR #524 implements a bounded owner-initiated Node Agent OS news-research workflow. UX Intelligence receives one bounded finance-news query, delegates one Data Scout finance-research child, waits for its exact completed artifact, then delegates one Risk Auditor review child for that Data Scout task. The parent yields and resumes between stages. Only after the Data Scout task is Risk-passed and the completed Risk sibling exposes a receipt-bound reference to that exact target may UX Intelligence call `ux.news.consume_verified_scout`.

The consumer does not trust the UX model's summary alone. It reconstructs the brief from the exact persisted Data Scout artifact and requires each source fact to be present in the artifact, emitted by one public-search or official-source retrieval tool result, tied to one successful invocation in the same Data Scout run, hash-valid, fresh and on an allowed official finance-source URL. It then verifies the source-task Risk receipt, reviewer child, reviewer artifact and successful reviewer invocation. Publication, event and retrieval times remain distinct; event-date semantics are not inferred.

The result is a source-linked research brief, not a factual certification. Search snippets are leads; official-page extracts are publisher claims not independently corroborated. Publisher authenticity, authorship, source independence, claim truth, reuse rights and investment merit remain unassessed. No price forecast, investment recommendation, trade or external write is performed by this workflow. The legacy user-supplied `news.source.triage` path remains separate.

The shared BCL includes `news_research` accountability mappings for UX Intelligence in Node and Browser Agent OS. The workflow acceptance in PR #524 is Node Agent OS-specific; the Browser mapping does not by itself establish Browser execution acceptance.

**Post-merge validation:** GitHub Actions [48568841923](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48568841923) passed TypeScript, full repository tests/smokes, production build, built-server/API smoke, full browser regression and isolated Agent OS Function packaging. [CircleCI](https://app.circleci.com/workflow/03640279-b8bb-4d34-9097-6251fbe112d8/job/704e70ae-51e2-4eef-8c17-c31383c8d869) passed.

### Updated continuation priorities

1. Expand real permitted L2 acceptance across all six canonical roles and all supported work units in each runtime. Add explicit negative and recovery coverage for role mismatch, missing/revoked permission, blocked/rejected result, stale evidence, cancellation, retry, interruption, worker/process/host loss and resume.
2. Prove host/device-loss and cross-device reconstruction of canonical task context, checkpoints and permitted private workspaces. Keep runtime-owned stores separate; do not infer cross-device portability from browser reload or local SQLite durability.
3. Validate Model Centre v4 on eligible real settled-task cohorts. Publish cohort definitions, sample sizes, latency, reliability/calibration, uncertainty and known limitations. Evolution remains advisory until causal improvement is independently measured.
4. Prove free-tier resource budgets, quotas, lease fencing, retry ceilings, monitoring, alert/escalation, pause and stop controls. Do not commission always-on hosted workers or recurring L3 departments as a side effect of this work.
5. Consider L3 only after real-work L2 and recovery gates pass; L4 is a later owner-governed target.

**Acceptance boundary:** PR #524 closes the staged Node UX/Data Scout/Risk news-research workflow only. It does not prove all-six-role L2, autonomous departments, factual claim truth, cross-device continuity, Model Centre v4 quality or Evolution improvement. Finance-first identity, human owner authority, no autonomous real-money trading, no paper trading, no paid always-on hosting dependency, no self-granted permissions and no unapproved external communication/security/deployment actions remain unchanged.


## Continuation checkpoint — PR #529 and PR #531 merged — 10 December 2026

**Verified main:** `c6998febf9f04257050e8d2c79c6783721b89f12`.

- **PR #529** adds an end-to-end regression test through the local Node Model Centre for the Node Agent OS staged UX Intelligence → Data Scout → independent Risk Auditor → UX news workflow from PR #524. It strengthens proof of the existing Node path rather than introducing another worker or job implementation.
- **PR #531** implements the parallel bounded Browser Agent OS path. UX Intelligence accepts a manual public-news query, delegates one exact Data Scout child, waits for that child's independent Risk review, and consumes only the exact source artifact/evidence after the persisted Risk task/run/artifact/invocation receipt passes. It reuses the existing task lifecycle, checkpoint persistence and canonical UX news tool binding.
- Data Scout uses the existing free, fixed same-origin search and page-reader adapters with the finance/news allowlist and a three-result cap. Search snippets and captured page content remain unverified; publication and retrieval chronology are kept separate; event dates are not inferred. Risk proves recorded evidence and execution lineage, not publisher authenticity, source independence, factual truth or investment merit.
- PR #531 exact-head GitHub CI, full browser regression, Android Companion and CircleCI all passed. Browser acceptance included Entity Core/Mission Control and a disposable mock-auth flow for account isolation. PR #528's divergent branch was closed as superseded.

**Maturity update:** L2 now has two bounded staged news-research paths in different runtimes (Node via PR #524; Browser via PR #531), with PR #529 adding local Model Centre integration coverage for the Node path. This remains selected-job L2 only; all-six-role/all-work-unit commissioning, cross-device/host-loss recovery, measured Model Centre v4 quality and free-tier recurring-operation controls remain open. L3 and L4 are not commissioned.

**Next work:** broaden permitted real-work L2 across all six roles and each runtime; complete recovery and cross-device continuity; validate Model Centre v4 on settled cohorts and measure Evolution impact; establish free-tier resource budgets, quotas, monitoring, stop controls and recovery before any owner-approved recurring department.

**Non-negotiable boundaries:** Entity Core and Universal Agent Runtime remain distinct and connected; six specialist roles and Model Centre remain; the human owner remains final authority; no autonomous real-money trading, no paper trading, no paid always-on worker dependency, no self-granted permissions and no unapproved external writes, security changes or production deployments.


## Entity Core Model Centre provenance and live authorization — PRs #533/#534 — 10 December 2026

**PR #533** merged as `5f51972d85f5f6a60b55b54c1bbde1f3ed0fab2a`. It extends the Entity Core Model Centre provenance test across all six canonical role executors. Every test invocation is bound to the Entity Core runtime, exact role, authenticated canonical account, task ID, execution-run ID, step ID and selected provider. Handlers cannot choose another provider or use model-recommendation/provider-mutation APIs. Evolution remains advisory-only. This is identity/provenance acceptance in a deterministic fixture, not proof of model quality or settled-cohort performance.

**PR #534** merged as `5538314b82d51c39534bb8ebfcd03add376cf50b`. The Entity Core scoped Model Centre re-checks live role status and Core `agent.execute` authorization immediately before each buffered and streaming inference call. Regression tests revoke permission or pause the role after the task begins; in each case the provider is not called and the attempt becomes a failed checkpoint.

PR #533 PR-head Actions [48584317263](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48584317263), CircleCI and post-merge Actions [48585197576](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48585197576)/CircleCI passed. PR #534 PR-head Actions [48585582481](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48585582481), dedicated browser/account validation [48585589562](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48585589562), CircleCI and post-merge Actions [48586483453](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48586483453)/[48586483435](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48586483435) plus CircleCI passed.

### Updated next sequence

1. Broaden real permitted L2 acceptance across all six canonical roles and supported work units in Node Agent OS, Browser Agent OS and Entity Core; retain role-specific scope and advisory-only Evolution.
2. Exercise denied/revoked permissions, paused role, mismatched task/step, disabled/unavailable tools, stale evidence, failed reviewer, cancellation, retry, interruption and restart/resume for each accepted work-unit tuple.
3. Qualify host/device loss and cross-device reconstruction; keep the runtime-owned stores separate.
4. Validate Model Centre v4 using eligible settled-task cohorts, with sample sizes, reliability/calibration, latency, uncertainty and limitations. Identity/provenance tests do not count as settled performance outcomes.
5. Prove free-tier budgets, quotas, lease fencing, retry caps, monitoring, pause and stop controls before any recurring L3 commissioning.

**Boundary:** PRs #533/#534 do not grant new permissions, enable production deployment or workers, or change the human-owner/trading rules. L3/L4 remain uncommissioned.

## 11 December 2026 continuation — PR #535 merged

Main checkpoint: `e55c39abe15965bd01b9292a9b0da84894918c09`.

PR #535 completed the owner-opted-in Browser Agent OS automatic news lifecycle. The runner remains foreground-only and user-controlled. UX Intelligence delegates source capture to Data Scout, waits for the exact Risk Auditor receipt, and consumes only the reviewed child result. The workflow is bounded to three results. GitHub CI, Browser smoke and CircleCI passed on the exact post-merge commit. No always-on process, recurring worker, new model authority, external write, financial transaction or trading capability was enabled.

### Coverage is measured per work unit, not per persona

The shared Business Capability Layer currently contains 13 versioned capability definitions and maps each registered runtime work unit to one accountable role. That catalogue is an assignment contract, not evidence that the work unit has been commissioned. The new [work-unit status register](DIGITAL_WORKFORCE_WORK_UNIT_STATUS_2026-12-11.md) distinguishes:
- assignment and registration from actual tool execution;
- deterministic/synthetic acceptance from controlled-source workflow acceptance;
- completed deliverables from independently Risk-verified deliverables;
- advisory Evolution work from ordinary task-execution authority;
- local/profile persistence from account-backed or cross-device recovery.

The most advanced evidence is selected, end-to-end work in Node Agent OS, Browser Agent OS and Entity Core. The remaining gap is not adding more agent names. It is commissioning each supported work-unit/runtime combination with a real permitted task, persisted deliverable, independent review, negative-path evidence, restart/recovery proof and measurable outcomes.

### Next engineering sequence

1. Expand exact BCL work-unit L2 acceptance, preserving separate runtime stores and each role's tool boundaries.
2. Add/finish negative cases for wrong-role assignment, unavailable or disabled tools, revoked permissions, paused identities, stale evidence, failed review, cancellation, bounded retries and interrupted restart/resume.
3. Complete host/device-loss and cross-device reconstruction without merging private memories or unverified evidence.
4. Qualify Model Centre v4 on real settled routine cohorts; commission exact standard/complex suites with independent Risk receipts.
5. Measure Evolution proposals against subsequent settled outcomes; keep doctrine inactive until independent review and owner approval.
6. Prove free-tier resource limits, budgets, quotas, stop controls, leases, retries, observability and restart behavior before any recurring L3 department.

L3 and L4 remain uncommissioned. No production worker or recurring department is activated by this documentation checkpoint.
