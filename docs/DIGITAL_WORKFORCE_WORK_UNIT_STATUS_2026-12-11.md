# Digital Workforce work-unit status — verified mainline checkpoint — 17 December 2026

## Verified continuation update — 17 December 2026 (ECAI-2)

[PR #726](https://github.com/mixmasti12-create/darkfinmo/pull/726), exact head `7d57a60738449639529bd5a2c02bdd0cf204ba96`, implements the pure first-stage browser Model Centre preflight. Push CI [49983780567](https://github.com/mixmasti12-create/darkfinmo/actions/runs/49983780567), PR CI [49983839825](https://github.com/mixmasti12-create/darkfinmo/actions/runs/49983839825), browser/workspace suite [49983839872](https://github.com/mixmasti12-create/darkfinmo/actions/runs/49983839872), Agent OS Function bundle and CircleCI passed. The PR remains open/unmerged.

The helper totals exact pinned config/tokenizer/tensor/WASM bytes, applies a conservative origin-storage reserve (max 512 MiB or 20% of quota), and requires an owner-consent flag for fresh downloads above 100 MiB. The pinned WebLLM 0.2.89 runtime overrides all four models to 4,096 context tokens; KV cache is shown only as labelled FP16/FP32 scenarios. GPU available memory, headroom and runtime overhead remain unknown. It performs no storage reads, download, worker start, model assignment, persistence or paid fallback. It does not establish physical-device load readiness.

Next: integrate the preflight into the existing Model Centre load flow and qualify actual load behavior separately on physical devices. Main remains `521c7055...`, Render remains live on that same commit, and no merge/deployment or model download was made.


## Verified continuation update — 17 December 2026 (ECAI-0 lifecycle)

Verified main remains `521c7055da23252910ec33ff4244b5651c0c5d2d`; exact-main CI, GitLab mirror and CircleCI pass. Render deployment `dep-dchdnorl550s73eeltjg` is live on that same SHA. Main is unprotected and has no repository rulesets; no merges or deployments are authorized by this checkpoint.

Lifecycle work is now staged through #725: #720 late-result expiry fix (CI/browser/workspace/Circle green); #722 Chromium expiry-race acceptance (run [49977372746](https://github.com/mixmasti12-create/darkfinmo/actions/runs/49977372746), full CI and Circle green); #723 Chromium Risk-veto acceptance (run [49978114319](https://github.com/mixmasti12-create/darkfinmo/actions/runs/49978114319), full CI and Circle green); #724 Chromium retired-executor/repeat-closeout acceptance (run [49978648194](https://github.com/mixmasti12-create/darkfinmo/actions/runs/49978648194), full CI and Circle green); and #725 authenticated synthetic browser account-switch closeout (run [49982392215](https://github.com/mixmasti12-create/darkfinmo/actions/runs/49982392215), push CI [49982391824](https://github.com/mixmasti12-create/darkfinmo/actions/runs/49982391824), PR CI [49982396927](https://github.com/mixmasti12-create/darkfinmo/actions/runs/49982396927), Circle green). These are all open, review-only PRs except #721, which is closed without merge as superseded by #725.

#725 verifies exact former-owner root task/trace/run/execution-session matching and terminal-state gating before local cleanup. It revokes the former specialist binding, marks an unresolved tool reservation interrupted without fabricating a result receipt, purges only matching temporary private memory/workspace, leaves the new signed-in account and unrelated data intact, and keeps the old task assigned to its original owner. Direct state-adapter negative tests cover same-owner, signed-out, wrong-session, wrong-task and non-terminal refusal; retry is idempotent. Browser/auth/search fixtures are synthetic and do not prove production-owner authentication or source truth.

ECAI-0 still needs interruption/restart recovery beyond cancellation reload and further cross-tab/duplicate-closeout permutations. ECAI-1 remains CI Chromium only; no physical owner-device qualification. ECAI-2 remains open for adaptive local-model preflight, exact pinned artifact download bytes, clearly labelled KV-cache/runtime estimates, explicit unknown GPU headroom and owner consent before large downloads. No model downloads, paid fallback, workers or schedule were activated. P9 owner production acceptance remains last.


## Verified continuation update — 17 December 2026 (specialist lifecycle follow-up)

This update supersedes conflicting earlier lifecycle-status statements below. GitHub `main` remains `521c7055da23252910ec33ff4244b5651c0c5d2d`; exact-main DarkFinMo CI [49874584789](https://github.com/mixmasti12-create/darkfinmo/actions/runs/49874584789), GitLab backup mirror [49874584648](https://github.com/mixmasti12-create/darkfinmo/actions/runs/49874584648) and CircleCI passed. Render production remains the existing Free Singapore, one-instance `darkfinmo-production` service, tracking `main`, with `autoDeploy=yes` and `checksPass`; deployment [`dep-dchdnorl550s73eeltjg`](https://dashboard.render.com/web/srv-dc4l60e1egvs738s0r2g/deploys/dep-dchdnorl550s73eeltjg) is live on that exact SHA. Main remains unprotected and the repository has no rulesets; merge and deployment release gates remain closed.

- **PR #710 documentation plan:** latest head `58662539b2b59d3835ba20014d227558782795f0` passed exact-head DarkFinMo CI [49964794195](https://github.com/mixmasti12-create/darkfinmo/actions/runs/49964794195), isolated Agent OS Function bundle and CircleCI. It remains open and review-only.
- **PR #720 expiry fix:** exact head `002c9574bc05fd34b4129cef18fa262ce1d9694c` passed exact-head repository CI [49975502806](https://github.com/mixmasti12-create/darkfinmo/actions/runs/49975502806), browser/workspace suite [49975504238](https://github.com/mixmasti12-create/darkfinmo/actions/runs/49975504238), isolated Agent OS Function bundle and CircleCI. The runtime bridge now revalidates the specialist deadline after a tool provider returns and before creating a success receipt; late results are retained only as failed invocation receipts.
- **PR #721 owner account-switch acceptance:** exact head `db4849a7096c9be527bd20d7370bf3ae67e51139` passed exact-head CI [49976094673](https://github.com/mixmasti12-create/darkfinmo/actions/runs/49976094673), signed-in synthetic real-source/browser mission [49976094760](https://github.com/mixmasti12-create/darkfinmo/actions/runs/49976094760), browser/workspace suite [49976094961](https://github.com/mixmasti12-create/darkfinmo/actions/runs/49976094961) and CircleCI. Its browser scenario changes the authenticated synthetic owner during an in-flight specialist search and confirms that the late result is not accepted as successful evidence, Risk-reviewed or written to specialist private stores. Fixtures only; not production auth acceptance.
- **PR #722 browser expiry acceptance:** stacked on #720, with base `002c9574bc05fd34b4129cef18fa262ce1d9694c`; exact head `38c1a7028dc19742d03378b5da3913d5072daf84`. Dedicated Chromium workflow [49977372746](https://github.com/mixmasti12-create/darkfinmo/actions/runs/49977372746), exact-head pull-request CI [49977379407](https://github.com/mixmasti12-create/darkfinmo/actions/runs/49977379407) and duplicate push-triggered repository CI [49977372745](https://github.com/mixmasti12-create/darkfinmo/actions/runs/49977372745) all passed. Chromium executes the actual specialist factory/runtime bridge with an abort-ignoring fake tool and verifies an abort, one failed receipt, zero synthesis, zero Risk review and zero private memory/workspace writes. This is browser-runtime evidence with synthetic host adapters, not a signed-in chat mission, real provider, owner-device or production qualification.
- **PR #723 browser Risk-veto acceptance:** stacked on #722, latest exact head `f234e7977d79adad61ee94825fd7f848f646eb48`. Its first browser attempt exposed a fixture mistake that inspected the Risk request instead of the returned persisted receipt; the test was corrected to capture those separately. On the corrected head, dedicated Chromium run [49978114319](https://github.com/mixmasti12-create/darkfinmo/actions/runs/49978114319) and repository CI [49978114297](https://github.com/mixmasti12-create/darkfinmo/actions/runs/49978114297) were still running at the last observation, before test execution had started. Do not claim Risk-veto browser acceptance until these exact-head workflows pass.

**ECAI-0 status:** Browser acceptance now covers owner cancellation plus same-profile reload recovery (#705, merged), in-flight account switching (#721), and expiry/late-result fencing in the browser runtime (#722). ECAI-0 is not complete: browser-level Risk veto, interruption/restart recovery beyond the cancellation reload, and broader idempotent retirement/purge acceptance remain open. ECAI-1 capability profiling remains CI-Chromium-only, not physical-device-qualified. ECAI-2 adaptive Model Centre preflight remains outstanding: exact model download sizes, KV-cache/runtime overhead, conservative headroom, unknown-value handling and explicit owner consent before large downloads.

No PR was merged, no production data/settings were changed, and no deployment, paid service, hosted worker or recurring schedule was initiated. P9 owner-operated production acceptance remains the final gate.


**Document:** `docs/DIGITAL_WORKFORCE_WORK_UNIT_STATUS_2026-12-11.md`
**Repository:** `mixmasti12-create/darkfinmo`
**Verified GitHub main:** `521c7055da23252910ec33ff4244b5651c0c5d2d`
**Product:** Entity Core inside the existing DarkFinMo website. Older dated entries below are retained as historical checkpoints.

## Verified continuation update — 17 December 2026

**Live main baseline:** `521c7055da23252910ec33ff4244b5651c0c5d2d` (the #708 documentation reconciliation commit). This section supersedes only the stale 16 December baseline above; the earlier history below is retained.

**Production evidence:** Render service `darkfinmo-production` (`srv-dc4l60e1egvs738s0r2g`) reports deployment `dep-dchdnorl550s73eeltjg` as `live` on the exact main SHA above. The service remains on the existing free Singapore plan, one instance, tracking `main`, with automatic deployment configured for passing checks. No deployment was initiated in this run.

**Mainline verification:** GitHub Actions on the exact main SHA report DarkFinMo CI and GitLab backup mirror successful. Main branch metadata reports `protected: false`; the repository rulesets endpoint returns an empty list. No PR is merge-authorized while required branch protection, review and rollback/canary gates are absent.

**Current active pull requests and evidence:**
- #709 adds a same-origin chat transcript assertion for a public-research deliverable. Its exact-head DarkFinMo CI, synthetic real-source mission workflow and browser smoke checks passed. Its fixtures do not prove source-claim truth.
- #710 carries the autonomous open-source operating model and ECAI plan extension. Before this current checkpoint amendment, its head `f63b4ac55a267a89af84d5076ca4cd0c5437d3eb` passed DarkFinMo CI and CircleCI; the current amendment changes only the two checkpoint documents and requires fresh exact-head checks.
- #711 acronym-intent routing: exact-head DarkFinMo CI and browser smoke passed.
- #712 browser-local model loading progress: selected exact-head CI, browser, synthetic qualification and mocked owner-review workflows passed.
- #713 public search relevance ranking: exact-head DarkFinMo CI passed.
- #714 no-usable-source abstention: exact-head DarkFinMo CI, browser, synthetic qualification and mocked owner-review workflows passed. This is not on main yet.
- #715 targeted browser research deadlines/cancellation: exact-head DarkFinMo CI and browser smoke passed.
- #716 Finance & News source-identity coverage: the exact-head DarkFinMo CI, browser smoke, real-source qualification and mocked owner-review checks have now completed successfully.
- #717 publication/retrieval provenance validation: latest head `712049788402991a522448380d6ea34a7dd013e3`, three changed files, eleven commits ahead and zero behind main. Exact-head DarkFinMo CI [49963498390](https://github.com/mixmasti12-create/darkfinmo/actions/runs/49963498390) passed typecheck, the full test suite, production build, built-server/API smoke and full browser regression. Browser/workspace acceptance [49963498421](https://github.com/mixmasti12-create/darkfinmo/actions/runs/49963498421), Android companion build [49963498400](https://github.com/mixmasti12-create/darkfinmo/actions/runs/49963498400) and CircleCI all passed. The earlier predecessor-head matcher defect is corrected; tests remain synthetic metadata tests and do not establish source-claim truth.
- #719 real-Chromium device capability profile qualification: latest head `a6e2493fed496ed92dda5e77effe5007ceab01d3`, two files, two commits ahead and zero behind main. Dedicated browser workflow [49964189454](https://github.com/mixmasti12-create/darkfinmo/actions/runs/49964189454), DarkFinMo CI [49964189731](https://github.com/mixmasti12-create/darkfinmo/actions/runs/49964189731), browser/workspace suite [49964189488](https://github.com/mixmasti12-create/darkfinmo/actions/runs/49964189488), isolated Agent OS Function bundle and CircleCI all passed. The result qualifies the CI Chromium browser only.
- #718 stock catalog browser readiness: exact-head DarkFinMo CI, browser/workspace smoke and CircleCI completed successfully. This is a test-only wait/readiness fix; it does not change the instrument catalog or market-data source.
- #664 remains stale and not ready: exact-head checks include a successful and a failed DarkFinMo CI attempt, a failed browser smoke and successful CircleCI; its base remains behind current main.

**P0/P1 interpretation:** P0 answer-first transcript presentation is already merged/live, but this does not mean every public research request is accepted. The current no-source abstention, relevance ranking, browser timeout and transcript acceptance improvements remain open PR work until merged under the release gates. #717 specifically closes a report-formatting provenance gap: distinct search-provider and publisher-page publication metadata must not be conflated, malformed dates must not be echoed as facts, and retrieval times must carry an explicit timezone.

**ECAI and autonomous-operation acceptance:** The PR #710 plan extension records ECAI-0 through ECAI-7 as staged work, not completed capabilities. The device capability profiler now has unit coverage and a dedicated real-Chromium CI qualification: PR #719 passed exact-head DarkFinMo CI, full browser/workspace suite, isolated Agent OS Function bundle, CircleCI and browser-profile workflow. That browser test verifies typed observations, explicit unknowns, no permission queries, no geolocation/clipboard reads and no device fingerprint fields. This is CI-browser evidence only, not physical owner-device qualification. ECAI-0 has browser-level owner cancellation and same-profile reload recovery, while owner-switch and in-flight expiry negative paths remain unit-level rather than browser-accepted. Adaptive model preflight and physical low-end/mobile/PC qualification remain outstanding. The Codex-like Engineering Agent, product-native durable scheduler and continuous 24/7 execution are not commissioned; the daily ChatGPT schedule remains the only active development cadence.

**Next priority:** complete P0/P1 exact-head acceptance for research answer usefulness, empty-source abstention and provenance; then proceed with the earliest dependency-ready ECAI-0 lifecycle acceptance. P9 real owner-session acceptance remains final.

No PR was merged, no production settings or data were changed, no hosted worker/schedule was enabled, no paid provider was added, and no trading or external-write capability was introduced.

---

## Merged implementation since the 15 December checkpoint

- **PR #697 — task-scoped specialist persistence:** merged as `33c961b03d11075076934ce850f99f5c0561a31a`. Adds the bounded owner-bound specialist registry, task/trace/run lineage, durable invocation reservations and tool receipts, and task-ephemeral private memory/workspace with retirement and purge.
- **PR #700 — Universal Agent owner identity:** merged as `e596042a6a5f2c4560102df1553bee382f9af3fe`. Propagates the authenticated canonical owner account into root and child Universal Agent task envelopes.
- **PR #701 — specialist host-adapter exposure:** merged as `ee1c8f7d2d29a18153abea90e03ea963d38a8d55`. Exposes owner-bound specialist persistence through the existing Universal Agent capability dispatcher.
- **PR #702 — durable specialist Risk review receipts:** merged as `8f84b1058c9cfd1a2255f45d0b82680d2353aa7b`. Adds persisted pass/fail reviews bound to the specialist, task/run, exact deliverable digest and successful tool receipts.
- **PR #704 — bounded dynamic researcher dispatch from Entity Core chat:** merged as `2610b0f97b13ba8fefa96247b95876be3a7b008e`. Connects the reviewed specialist factory and runtime bridge to Commander in the existing Entity Core chat. A signed-in, non-finance deep-research request creates one temporary researcher from the reviewed template, uses one permitted read-only public-search invocation, receives a persisted Risk integrity review, participates in Commander synthesis and report review, then has its runtime binding revoked and both private stores purged. The six permanent employees remain unchanged.

## Current verification state

Verified GitHub `main` is `2610b0f97b13ba8fefa96247b95876be3a7b008e` (PR #704 merge commit). The post-merge workflows on this exact SHA all passed:

- DarkFinMo CI run [49863507425](https://github.com/mixmasti12-create/darkfinmo/actions/runs/49863507425): TypeScript, repository tests, production build, built-server/API smoke, full browser regression and isolated Agent OS Function bundle validation.
- Entity Core real-source mission and Evolution qualification run [49863507458](https://github.com/mixmasti12-create/darkfinmo/actions/runs/49863507458).
- Data Studio / ML Workbench / Scientist Lab / Forecast Intelligence browser smoke run [49863507390].
- Android companion build run [49863507515].
- GitLab backup mirror run [49863507507] and CircleCI `ci/circleci: verify` both passed.

The real-source workflow includes a successful signed-in temporary-specialist browser mission, but the public-search and Evolution inference content in that acceptance is synthetic. It is not evidence of claim truth, publisher authenticity, source independence or real model quality.

## Production deployment evidence

The existing Free Singapore Render service `darkfinmo-production` (`srv-dc4l60e1egvs738s0r2g`) remains on `main`, one instance, `autoDeploy=yes`, and `autoDeployTrigger=checksPass`. Render deployment [`dep-dchcuuu8bjmc7381op6g`](https://dashboard.render.com/web/srv-dc4l60e1egvs738s0r2g/deploys/dep-dchcuuu8bjmc7381op6g) is confirmed **live** on exact commit `2610b0f97b13ba8fefa96247b95876be3a7b008e`. Its build succeeded and the Render deployment API reports `status: live`.

Production website: https://darkfinmo-production.onrender.com

## Acceptance state and next implementation

P0 answer-first chat and bounded free/public search remain in place. P3 dynamic specialist creation now has its first accepted website-native Commander/chat path: one reviewed temporary researcher can be created for an explicitly requested non-finance deep-research mission, run inside the Universal Agent Runtime with exact owner/task/trace/run binding, receive a persisted Risk review, and be revoked/retired with both ephemeral stores purged.

**P3 remains incomplete.** Existing unit coverage exercises owner changes, expiry/wall-time limits, Risk veto, in-flight fencing, exact purge receipts and idempotent retirement. Live chat-level negative-path acceptance is still needed for owner cancellation during an in-flight specialist invocation, account switching, expiry/timeout, failed Risk review, reload/recovery and duplicate closeout.

- **PR #705 — owner cancellation of a dynamic specialist:** open on branch `test/entity-core-specialist-cancellation-acceptance-20261216`. It adds a signed-in browser mission that cancels the task while the specialist's single supplementary search is in flight, then verifies terminal cancellation, specialist retirement, runtime revocation, private-store purge and same-profile reload recovery. Exact-head GitHub Actions and CircleCI are pending.
- After the negative-path acceptance, continue P4: make the six permanent employees operational as a coordinated team, using real task/tool/evidence/review receipts and role × task × runtime acceptance rather than profiles or synthetic demos alone.
- Keep Evolution owner-triggered and advisory. The signed-in owner production session remains a final acceptance gate. L3/L4 autonomy, hosted workers and recurring schedules remain uncommissioned.

No separate Entity Core application, paid fallback, unlimited agent spawning, real-money trading or paper-trading workflow is introduced.

---

## Verified production release and Entity Core chat-result update — 14 December 2026

**Verified application-source release:** `2abad9b6c4c9abc0077e350c2e6d1626329a64cf` (PR #691).
**Production release evidence:** Render deployment [`dep-dcfo70afngtc73fmhdbg`](https://dashboard.render.com/web/srv-dc4l60e1egvs738s0r2g/deploys/dep-dcfo70afngtc73fmhdbg) successfully served that application-source SHA and recorded `deploy_ended: succeeded` at 05:51:35 UTC on 14 December 2026. The existing Free Singapore service remains on `main`, one instance, `autoDeploy=yes`, `autoDeployTrigger=checksPass`.
**Documentation checkpoint commit:** PR #693 merged as `3d31159637755cf1e7b6a6b1d5430e60b4f09688`. It changes only the five checkpoint documents; the application-source release above is unchanged. Render auto-deploys every qualifying `main` commit, so the deployment record for this documentation-only commit must be checked separately rather than assuming it is the same deployment.

### Newly merged work

- **PR #691 — answer-first Entity Core chat:** merged as `2abad9b6c4c9abc0077e350c2e6d1626329a64cf`. Removed the full execution-plan/resume boilerplate from permanent assistant messages and removed repeated internal task IDs/status labels from answer headers. Source metadata and the complete task execution trace are now compact disclosures that owners can open when needed. Task identity, plans, events, checkpoints, evidence, Risk review and the task ledger remain persisted and unchanged.
- **PR #692 — bounded public-search response:** merged immediately before #691 as `f6d72ef5fc05a2f0bb62fff01c3aae20fca6996a`. The DuckDuckGo HTML fallback now uses the shared 1 MB upstream response reader and cancels declared oversized bodies before buffering. This did not add a provider, API key, paid dependency or alter the existing SearXNG/DuckDuckGo/Google News RSS fallback policy.

### Verification evidence

PR #691 exact head `afa0ed6a6f27a17edfe9b6c39a1aef8f76ca80b6` passed DarkFinMo CI, full browser/workspace/account checks, answer-first chat/public-research/recovery browser acceptance, real-source five-specialist/Evolution qualification, signed-in owner-review acceptance and CircleCI. Post-merge checks on main `2abad9b` also passed: DarkFinMo CI including typecheck, repository tests, build, built-server smoke and full Chromium regression; the complete browser/workspace/account suite; real SEC-source five-specialist/Evolution qualification; GitLab backup mirror; and CircleCI. The answer-first chat browser test passed both on the PR head and after merge on main.

PR #692 exact head `acc3fa4b866a167c97f6248fc01c0cececfd6ff8` passed DarkFinMo CI, the full browser regression, isolated Agent OS Function package validation and CircleCI. The post-merge main workflows passed again after #691.

Render recorded a successful build, the exact checked-out release-manifest SHA `2abad9b`, built-server smoke success, application startup and `deploy_ended: succeeded`. Production is confirmed live; this is not merely a merged-PR or build-success claim.

### Current acceptance state and next work

P0 chat-result presentation is implemented, automated, merged and live. P1 free/public search response bounding is implemented, tested, merged and live. This does **not** establish that all research providers are continuously available or that search-result claims are factually verified; source discovery, page capture, independent claim verification and rights review remain distinct.

Proceed to **P2 — Entity Core as an intelligence and execution engine**, preserving the current Universal Agent Runtime and single website architecture. Open PR #686 (per-task execution budgets) is not merge-ready: it is based on an old mainline snapshot, GitHub reports it non-mergeable, and its earlier exact-head CI exposed an active-time budget test where an executor returned as completed instead of being marked failed after the budget abort. Reconcile its implementation with current main, repair the abort/terminal-state handling, and rerun all exact-head checks before integration. Do not merge the stale branch unchanged.

The remaining major owner-acceptance gates are unchanged: one signed-in human Finance & News session using an actually loaded and attested browser-local model; real owner inspection of specialist task/evidence/Risk/Quant/UX/publication/Evolution lineage; physical host/power-loss and second-device encrypted recovery; settled Quant cohorts; and measured Evolution improvement. L3/L4 autonomy, recurring schedules and hosted workers remain uncommissioned. Evolution remains advisory and owner-triggered. No paid service, real-money trading or paper-trading workflow is introduced.

---

## Verified mainline and Digital Workforce update — 13 December 2026

**Current GitHub main:** `9f78ee26f6d1f63ef36d895d5580261dde5d06e3` (PR #676).

**Current production:** Render `darkfinmo-production` is live on the exact main SHA above, deployment [`dep-dcfae5nlk1mc73afq9sg`](https://dashboard.render.com/web/srv-dc4l60e1egvs738s0r2g/deploys/dep-dcfae5nlk1mc73afq9sg). The existing Free Singapore service has one instance, `autoDeploy=yes` and `autoDeployTrigger=checksPass`. Render reports the deployment as `live` on `9f78ee26f6d1f63ef36d895d5580261dde5d06e3`.

### Merged implementation

### New implementation merged

- **PR #666 — bounded Entity Core parent/child task relationships:** merged into main. The existing task store now records parent and direct-child identities with bounded nesting, account/conversation scope and parent closeout protection.
- **PR #667 — Risk-reviewed child brief:** merged into main. Child handoffs preserve exact task, trace, execution-run, checkpoint and evidence lineage.
- **PR #673 — cross-task Risk receipts:** merged into main. Risk Auditor can verify the exact completed Data Scout sibling task and its successful tool invocation within the same running Commander parent and account.
- **PR #674 — bounded source manifests and checkpoints:** merged into main. Child briefs retain a bounded, validated source manifest with retrieval metadata and fail closed on unsafe or incomplete inputs.
- **PR #676 — coordinated Finance & News specialist child tasks:** merged as `9f78ee26f6d1f63ef36d895d5580261dde5d06e3`. Commander owns one parent task; Data Scout and Risk Auditor execute in two direct child tasks with separate task IDs, traces, execution runs, invocations, evidence and checkpoints. Commander keeps Quant, UX, report-level Risk and publication work on the parent. Entity Core closes the parent only after the publisher invocation succeeds and verifies both completed child tasks, the exact source Risk receipt, the final report Risk receipt and saved-report checkpoints.

### Exact PR-head verification for #676

Exact PR head `8220a5b73bf37dc9e8b0ba2078bcf2ca725f9ba9` passed:
- DarkFinMo CI: typecheck, repository tests, production build, built-server smoke and isolated Agent OS Function package validation.
- Authenticated browser/workspace/account smoke.
- Entity Core real SEC page-capture, five-specialist Finance & News control-flow and owner-triggered Evolution qualification.
- Signed-in owner-review click-through and reload recovery.
- CircleCI.

The real-source qualification used a real SEC source page and verifies workflow, evidence and receipt integrity. Evolution Worker responses are deterministic synthetic fixtures; the test does not establish real local-model reasoning quality, a human owner-operated session or financial predictive performance. Post-merge mainline checks and the Render release still require separate verification.

### Digital Workforce stage assessment

| Stage | Current status |
|---|---|
| 1. Entity Core command centre | The website-native Entity Core, six role identities and owner controls are established. Full end-to-end command-centre acceptance across every role and work unit remains open. |
| 2. Six employees operational | Role-specific tool paths and execution records exist. PR #676 strengthens real task separation for Data Scout and Risk Auditor. All six are not yet accepted as independently operational on real owner work. |
| 3. Collaborative finance mission | Automated real-source qualification now exercises Commander, Data Scout, Quant Strategist, Risk Auditor and UX Intelligence, with Evolution as a separate owner-triggered terminal review. A real owner-operated, attested-model mission remains unverified. |
| 4. Persistence and recovery | Browser-profile reload, process-kill and bounded checkpoint recovery have test coverage. Physical host/power-loss and second-device recovery are not proven. |
| 5. Bounded autonomy | L1 and selected L2 workflows only. Work remains owner-initiated and foreground. No always-on worker or recurring schedule is commissioned. |
| 6. Measurable improvement | Evolution remains advisory and owner-triggered. Proposal/control-flow persistence is tested; measured improvement against settled outcomes is not established. |
| 7. Autonomous departments | Not commissioned. |
| 8. Governed AI organization | Not accepted; remains a future target subject to governance and reliability gates. |

**Definition of success is not yet met.** A six-employee UI, test fixture or role manifest is not proof of six operational digital employees. The remaining critical proof is one human owner-initiated website mission using an actually loaded and attested local model, with all permitted employee work, handoffs, persisted evidence and independent reviews visible and inspectable.

### Remaining acceptance gates

1. Conduct a real signed-in owner session for Finance & News using an already-loaded and attested browser-local model; inspect the parent and both child tasks, exact tool receipts, Risk findings, Quant result, UX report review, publication and the separate Evolution review on the same completed task/trace.
2. Complete work-unit-specific negative-path acceptance: paused/revoked employee, unavailable tool, malformed or stale evidence, Risk veto, cancellation, interruption, idempotent retry and child recovery.
3. Prove physical host/power-loss and second-device encrypted recovery. Chromium profile tests are not physical-device proof.
4. Establish source authenticity, claim-level corroboration, publisher/authorship, editorial independence and content-reuse rights separately from retrieval and hash integrity.
5. Complete settled Quant benchmark cohorts for each exact runtime/profile before any quality recommendation is qualified.
6. Measure Evolution proposal impact against a baseline only after a separate owner-approved change path. Evolution cannot apply production changes or grant itself permission.
7. Keep L3/L4, recurring schedules and hosted workers disabled until all L2, monitoring, stop/pause, rollback, restart and free-tier budget evidence is accepted.

### Non-negotiable boundaries

- Existing DarkFinMo repository and one website only; Entity Core remains the central owner-facing command centre.
- Preserve Universal Agent Runtime, Model Centre, Business Capability Layer and separate Node Agent OS, Browser Agent OS and Entity Core stores/private-memory boundaries.
- Free-first. No paid always-on worker, paid API, hosting upgrade or recurring background schedule without explicit approval.
- No real-money trading and no paper-trading workflow.
- No Termux, Device Runner or external device setup requirement for the website-native path.
- High-impact financial actions, external communications, permission/security changes, production deployment and destructive operations remain owner-approval gated.
- Evolution remains advisory; it cannot grant itself permissions or change production.
- Do not promote synthetic test outcomes to claims of real inference or real-world capability.

**Last verified source checkpoint:** GitHub main `9f78ee26f6d1f63ef36d895d5580261dde5d06e3`; production remained on `a427ae350d2667be65541c98d4868e904af60989` pending post-merge checks and deployment verification.
## Previous verified mainline snapshot — 13 December 2026 (superseded by the latest update above)

**Current GitHub main:** `7c7578f9bd46822d82a03df0811c91f056c72887`.

**Current production:** Render `darkfinmo-production` is live on the exact main SHA above, deployment [dep-dceres59el5s739mmc40](https://dashboard.render.com/web/srv-dc4l60e1egvs738s0r2g/deploys/dep-dceres59el5s739mmc40). The existing Free Singapore web service completed its configured typecheck, repository tests, production build and built-server smoke before becoming live. Auto-deploy remains `checksPass`; no manual deployment, paid service or settings override was used.

### Merged implementation

- **PR #659 — Entity Core handoff lock and Evolution reliability:** merged as `1341bd8ae7514dd2b3f8e4d3929eacbfb2849896`. Optional coordination-bus and Browser Agent OS reads now complete outside Entity Core's profile lock; reconciliations reload the latest local snapshot before committing. Evolution receives a bounded evidence projection with retained-reference lineage, and final Finance & News UX, Risk, publication and saved-chat checkpoints have retention priority above generic work.
- **PR #660 — browser-local model safety:** merged as `7c7578f9bd46822d82a03df0811c91f056c72887`. Browser-local streaming and non-streaming inference have a 120-second ceiling; previous-model cleanup and unload have a 15-second ceiling. Device memory and shader-f16 support choose a conservative model recommendation; Mission Control prevents selecting a model above that recommendation.
- **PR #657** is closed as superseded by #660; its five-file implementation was carried forward and merged. PR #656 and #658 were similarly superseded by the integrated #659 branch.

### Exact-main verification

The final mainline workflows for `7c7578f` passed:
- DarkFinMo CI run [49025989195](https://github.com/mixmasti12-create/darkfinmo/actions/runs/49025989195): typecheck, full repository tests, production build, built-server smoke and full Chromium regression.
- Browser/workspace/account smoke run [49025989179](https://github.com/mixmasti12-create/darkfinmo/actions/runs/49025989179).
- Real-source Finance & News / five-specialist / separate owner-triggered Evolution qualification run [49025989262](https://github.com/mixmasti12-create/darkfinmo/actions/runs/49025989262).
- GitLab backup mirror run [49025989224](https://github.com/mixmasti12-create/darkfinmo/actions/runs/49025989224).
- CircleCI verification passed.

The real-source qualification retrieves and hash-binds an actual SEC filing page and verifies the tested Finance & News task, persisted evidence and separate Evolution/Risk review flow. Its model Worker responses are deterministic synthetic fixtures; it does **not** prove real local-model reasoning quality or a human owner-operated run.

### Remaining acceptance gates

- Human owner-run, signed-in Entity Core Finance & News using an actually loaded and attested browser-local model, followed by the separate Evolution review on the same task/trace.
- Physical second-device encrypted recovery and host/power-loss recovery. Separate Chromium profile tests are not physical-device acceptance.
- Claim truth, publisher authenticity/authorship, independent corroboration and content-reuse rights.
- Settled Quant benchmark cohorts for each exact runtime/profile.
- Physical Android pairing, model loading, throughput and foreground execution. The Android companion remains separately pinned to its isolated candidate website and candidate data API; background execution remains disabled.
- Free-tier stop/pause/resource monitoring and budget evidence.
- L3 departments and L4 governed organization management remain uncommissioned.

No worker or recurring schedule was activated, no paid always-on dependency was introduced, and real-money or paper trading remains outside scope.



**Previous checkpoint:** 12 December 2026 — after PR #619 merge, post-merge validation and production deployment (superseded by the verified update above)  

## Work-unit acceptance update — PRs #647, #625, #648, #652 and #653 (13 December 2026)

**Current GitHub main:** `b08b0e3797771e8500139220ae7bbdaa033e422a`. PR #653 is a duplicate merge of the same seven-file source-diversity change already merged by PR #652; comparison from `6e3d223e7a754b7a5b32ed4649b2c6c88dc07af5` to `b08b0e3797771e8500139220ae7bbdaa033e422a` reports zero changed files.  
**Latest confirmed production release:** Render `darkfinmo-production` is live on exact main `b08b0e3797771e8500139220ae7bbdaa033e422a`, deployment [dep-dceq6j4nqljs73a02nj0](https://dashboard.render.com/web/srv-dc4l60e1egvs738s0r2g/deploys/dep-dceq6j4nqljs73a02nj0). Render reports successful build, exact release-manifest SHA, built-server smoke pass and `deploy_ended` / `live` for the existing Free Singapore service.

- **PR #647 merged:** Browser Agent OS cross-profile snapshot acceptance. The restore transaction now preserves the first account-ownership/validation failure instead of allowing a later IndexedDB abort error to replace it. Chromium coverage uses three isolated profiles and verifies account-mismatch rejection without writes, restore of all six employees' private memory/workspace records, source evidence, Risk verification, Evolution advisory review history and five executable-role model invocation records. Interrupted tasks require manual review, run leases are cleared, schedules are disabled and model weights/caches are not copied. This is browser-context acceptance, not a physical-device restore or shared-ledger merge. Production deployment [dep-dcepqs15efls73958ko0](https://dashboard.render.com/web/srv-dc4l60e1egvs738s0r2g/deploys/dep-dcepqs15efls73958ko0) ran on exact merge SHA `fd5a1647471e6cbaad9c3813a6781835eef24492`; post-merge GitHub CI, browser/workspace/account smoke, GitLab mirror and CircleCI passed.

- **PR #625 merged:** Entity Core encrypted recovery acceptance across separate Chromium browser profiles. The test uses the production AES-256-GCM/PBKDF2 recovery implementation and a real file input, rejects a wrong passphrase and a different account before import, preserves destination-only work and restores owner-bound task/model-invocation evidence. It is automated browser-profile testing, not a physical second-device transfer or cloud sync. Exact-head CI, browser smoke and CircleCI passed; post-merge CI [49015219725](https://github.com/mixmasti12-create/darkfinmo/actions/runs/49015219725), browser smoke [49015219859](https://github.com/mixmasti12-create/darkfinmo/actions/runs/49015219859), GitLab mirror [49015219733](https://github.com/mixmasti12-create/darkfinmo/actions/runs/49015219733) and CircleCI passed. Render deployment [dep-dceptanb9u1s73cugt40](https://dashboard.render.com/web/srv-dc4l60e1egvs738s0r2g/deploys/dep-dceptanb9u1s73cugt40) is live on exact commit `c0d078662b4a6600e21070be1276d36a0bd8d74c`.

- **PR #648 merged:** Entity Core Finance & News browser acceptance now checks that Evolution remains a separate owner-triggered terminal review: no Evolution artifact is created automatically, the action remains disabled before the browser-local model is loaded, and the owner gate persists after page reload. This test is synthetic UI/acceptance evidence; it does not execute Evolution or establish model reasoning quality. Exact PR-head DarkFinMo CI [49015313506](https://github.com/mixmasti12-create/darkfinmo/actions/runs/49015313506), browser/workspace/account smoke [49015322723](https://github.com/mixmasti12-create/darkfinmo/actions/runs/49015322723) and CircleCI passed. Post-merge browser/workspace/account smoke [49015665183](https://github.com/mixmasti12-create/darkfinmo/actions/runs/49015665183), GitLab mirror [49015665144](https://github.com/mixmasti12-create/darkfinmo/actions/runs/49015665144) and CircleCI passed; post-merge main CI [49015665087](https://github.com/mixmasti12-create/darkfinmo/actions/runs/49015665087) passed its full Chromium regression.

- **PR #652 merged — Entity Core Risk source-diversity screen:** the existing Finance & News Risk Auditor now computes a six-source-bounded summary of unique accepted URLs, observed hostnames and curated publisher/official-entity labels from the existing finance-source identity registry. The summary is persisted in the Risk review and evidence-ledger checkpoints, sanitized on restore and loaded on demand rather than in the initial Entity Core bundle. Unit and orchestration tests cover URL deduplication, registry aliases, publisher/official categorization, unsafe URLs, the empty state, persistence and the lazy-load boundary. It does not authenticate a publisher, verify document authorship, establish source/editorial independence, prove claims or assess reuse rights; all five evidence dimensions remain explicitly `not_assessed`. It does not upgrade source eligibility or the Risk status. Exact PR-head validation: CI [49016825752](https://github.com/mixmasti12-create/darkfinmo/actions/runs/49016825752), browser/workspace/account smoke [49016825758](https://github.com/mixmasti12-create/darkfinmo/actions/runs/49016825758), signed-in owner-review browser acceptance [49016825769](https://github.com/mixmasti12-create/darkfinmo/actions/runs/49016825769), Android build [49016825736](https://github.com/mixmasti12-create/darkfinmo/actions/runs/49016825736) and CircleCI passed. Post-merge main CI [49017182506](https://github.com/mixmasti12-create/darkfinmo/actions/runs/49017182506), browser smoke [49017182512](https://github.com/mixmasti12-create/darkfinmo/actions/runs/49017182512), GitLab mirror [49017182492](https://github.com/mixmasti12-create/darkfinmo/actions/runs/49017182492), Android [49017182470](https://github.com/mixmasti12-create/darkfinmo/actions/runs/49017182470) and CircleCI passed. Render deployment [dep-dceq6a5g1s2s7394f490](https://dashboard.render.com/web/srv-dc4l60e1egvs738s0r2g/deploys/dep-dceq6a5g1s2s7394f490) confirmed exact merge SHA `6e3d223e7a754b7a5b32ed4649b2c6c88dc07af5` live; the subsequent duplicate merge commit has the same tree and is now also live on `b08b0e37` via deployment [dep-dceq6j4nqljs73a02nj0](https://dashboard.render.com/web/srv-dc4l60e1egvs738s0r2g/deploys/dep-dceq6j4nqljs73a02nj0).

- **PR #653 merged:** duplicate merge of the same source-diversity implementation as PR #652, with zero source-tree delta between the two merge commits. Exact PR-head CI [49017104051](https://github.com/mixmasti12-create/darkfinmo/actions/runs/49017104051), browser/workspace/account smoke [49017104027](https://github.com/mixmasti12-create/darkfinmo/actions/runs/49017104027), signed-in owner-review acceptance [49017104098](https://github.com/mixmasti12-create/darkfinmo/actions/runs/49017104098), Android build [49017103983](https://github.com/mixmasti12-create/darkfinmo/actions/runs/49017103983) and CircleCI passed. The resulting main commit's GitLab mirror [49017548207](https://github.com/mixmasti12-create/darkfinmo/actions/runs/49017548207) passed. This is not a second implementation or a separate product change.

**Still not accepted:** a human owner-run, signed-in Entity Core Finance & News mission using an actually loaded and attested browser-local model, followed by the separate owner-triggered Evolution review on the same completed task; physical second-device recovery; host/power-loss recovery; claim truth, publisher authenticity, authorship, independent corroboration and reuse-rights assessment; settled complex-Quant cohorts; physical Android use; and free-tier stop/budget/restart controls. L2 remains selective and runtime/work-unit-specific. L3/L4 remain uncommissioned. No hosted worker or recurring schedule was activated; no paid always-on dependency, paper trading or autonomous real-money trading was introduced.

**Next priority:** complete the real owner-initiated Entity Core Finance & News mission and separate Evolution review, then complete real second-device restore and claim-level corroboration. Keep Node Agent OS, Browser Agent OS and Entity Core execution/evidence stores independent.

**Verified implementation main commit:** `59653bbc00f01f87c973a689f2dc06ab0eb6260f`  
**Production:** Render deployment [dep-dcek3ji4lgvc73el14o0](https://dashboard.render.com/web/srv-dc4l60e1egvs738s0r2g/deploys/dep-dcek3ji4lgvc73el14o0) is live on that exact main commit; build and service start completed at 12 December 2026 12:47:22 UTC. DarkFinMo CI [48975441682](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48975441682), browser/workspace/account acceptance [48975441661](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48975441661), GitLab mirror [48975441703](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48975441703) and CircleCI passed. PR #619 adds a real two-tab browser test of store-level lock exclusion, atomic task/model-evidence recovery and peer-tab refresh. Public visual/signed-in owner acceptance and actual second-device restore are not claimed.  
**Purpose:** distinguish registered responsibility from operationally accepted work. This register is subordinate to the shared Business Capability Layer (BCL), the main acceptance matrix and the Digital Workforce Charter.

## Latest continuation update — PR #619 (12 December 2026)

**Merged and live:** PR #619 merged as `59653bbc00f01f87c973a689f2dc06ab0eb6260f`; Render [dep-dcek3ji4lgvc73el14o0](https://dashboard.render.com/web/srv-dc4l60e1egvs738s0r2g/deploys/dep-dcek3ji4lgvc73el14o0) is live on the exact main commit.

- A real Playwright Chromium context opens two same-origin tabs sharing Web Locks, IndexedDB and BroadcastChannel. The test persists an existing Entity Core state, prepares a recovery snapshot with an extra account-owned completed task and separate model-invocation evidence, then hydrates the peer tab before restore.
- With the peer tab holding the profile-wide lock, the actual store restore rejects `already_running`; IndexedDB remains unchanged and no notification is sent.
- After lock release, restore commits the additional task and model invocation. The peer receives the actual invalidation, waits for the same profile lock, reloads IndexedDB and verifies the restored terminal task and evidence record. The task is not re-executed.
- Exact PR head `06c81cd185f8a27140b056c3d892cea1406afe1a` passed full DarkFinMo CI [48975007900](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48975007900), browser/account smoke [48975007872](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48975007872) and CircleCI. The log explicitly records the actual two-tab IndexedDB recovery pass.
- Post-merge DarkFinMo CI [48975441682](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48975441682), browser/workspace/account acceptance [48975441661](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48975441661), GitLab mirror [48975441703](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48975441703) and CircleCI passed. Render built exact main SHA, passed 1,935 tests, release-manifest verification and built-server smoke, then started the existing service.
- This is synthetic same-browser-context acceptance, not actual backup/restore on a distinct device/profile. No owner-run Finance & News or Evolution terminal mission was performed by this CI test. Runtime/store boundaries remain unchanged and no worker or schedule was activated.

**Still open:** real signed-in owner-run Finance & News L2 followed by separate Evolution terminal review on the same task; actual second-device encrypted restore; public visual/signed-in production walkthrough; source truth and independent corroboration; five settled complex-Quant outcomes per exact runtime/profile; physical Android; free-tier stop/pause/monitoring budgets; L3/L4.

## Latest continuation update — PR #616 (12 December 2026)

**Merged and live:** PR #616 merged as `4e06579883df690324244d23439af0416e409d44`. Render [dep-dcejjn8jo6nc73c4975g](https://dashboard.render.com/web/srv-dc4l60e1egvs738s0r2g/deploys/dep-dcejjn8jo6nc73c4975g) is live on that exact commit.

- **Export:** Entity Core backup acquires the shared profile-wide task lock before loading the primary state and separate model-invocation/Quant-receipt stores. The encrypted snapshot is assembled under one stable profile point.
- **Restore:** the store API takes the same lock before validation or IndexedDB access, refuses while another foreground task/profile operation is active, and writes Entity Core task state plus the model and Quant sidecars in one IndexedDB transaction. The UI does not acquire a duplicate lock.
- **Other tabs:** following commit and owner revalidation, the store posts a metadata-only invalidation before releasing the lock. Other Entity Core tabs queue on the same profile lock, reload persisted IndexedDB state and refresh their UI. The message contains no owner/task/evidence payload.
- **Boundaries:** Entity Core only. Node Agent OS and Browser Agent OS stores, memories, permissions, identities and evidence remain separate. No cloud sync, schema/encryption changes, paid service, worker, schedule or trading action.
- **Exact PR head:** `f690218050227f8500a0c4bf1771ed21fbaafb79` passed full DarkFinMo CI [48971947985](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48971947985), browser/workspace/account acceptance [48971948012](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48971948012), signed-in owner-review [48971947975](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48971947975), Android [48971947959](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48971947959) and CircleCI.
- **Post-merge:** DarkFinMo CI [48972352201](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48972352201), browser/account smoke [48972352216](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48972352216), Android [48972352225](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48972352225), GitLab mirror [48972352280](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48972352280) and CircleCI passed. Render [dep-dcejjn8jo6nc73c4975g](https://dashboard.render.com/web/srv-dc4l60e1egvs738s0r2g/deploys/dep-dcejjn8jo6nc73c4975g) is live on exact main SHA. Its 1,935-test build, Vite output, release manifest and built-server smoke succeeded.

**Still open:** actual owner-run signed-in Finance & News mission with an attested local model and permitted source retrieval, a separate Evolution terminal review on that task lineage, actual second-device encrypted restore, public visual/signed-in production acceptance, source truth/independent corroboration, five settled complex-Quant outcomes per runtime/profile, physical Android use, free-tier safeguards, and L3/L4. CI/mock-auth is not owner-operated acceptance.

## Latest continuation update — PRs #613 and #614 (12 December 2026)

**Merged and live:** PR #613 (merge commit 4c93f3e5c6fd63d60727fc63888942aa00bd284d) extends the existing encrypted Entity Core v1 file with account-owned model invocation rows and Risk-qualified standard/complex Quant receipts. PR #614 (merge commit 782482724b0cf957fd745f0e13f01893bfe73d0f) corrects the export/validation adapter to the actual stored flat reviewer lineage: reviewerInvocationId and reviewerOutputHash.

- Only Entity Core's own account-bound records are exported; invocation records must link to a task in the same backup. Each qualified Quant receipt must retain five exact Quant invocations and its distinct same-run Risk Auditor invocation, all bound to the same owner, task, run and model.
- Restore rechecks the registered benchmark artifact and Risk qualification, then writes the main Entity Core state plus the two separate local sidecar stores within one IndexedDB transaction. Existing local identifiers are preserved; older v1 files without those arrays remain supported.
- Browser Agent OS and Node Agent OS histories remain in their own ledgers and are not imported. Ownerless global readiness benchmarks, model weights and provider credentials remain excluded. This remains an owner-managed encrypted file, not cloud sync.
- PR #614 exact-head GitHub CI [48969058849](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48969058849), browser/workspace acceptance [48969058799](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48969058799), owner-review acceptance [48969058806](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48969058806), and CircleCI passed. Post-merge DarkFinMo CI [48969356872](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48969356872), browser/account acceptance [48969356805](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48969356805), GitLab mirror [48969356845](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48969356845), CircleCI and Function packaging passed. Render [dep-dcej495g1s2s738rd6h0](https://dashboard.render.com/web/srv-dc4l60e1egvs738s0r2g/deploys/dep-dcej495g1s2s738rd6h0) is live on exact main SHA.
- No new permission, tool, model provider, worker, recurring schedule, cloud ledger, paid service or trading capability was introduced.

**Still open:** actual signed-in owner-run Finance & News plus separate Evolution review; real encrypted restore on a second device/profile; public visual/signed-in acceptance; source truth/independent corroboration; five settled complex-Quant tasks per exact runtime/profile; physical Android acceptance; free-tier stop/pause/monitoring budgets; L3/L4. Automated CI/mock-auth does not substitute for owner-operated evidence.

## Latest continuation update — PR #609 (12 December 2026)

**Merged and live:** [PR #609 — Harden Entity Core workspace and checkpoint account isolation](https://github.com/mixmasti12-create/darkfinmo/pull/609) merged as `ffbb7a90f43b00bcb831faa806ef7eaabee2e881`. Render deployment [dep-dceigvk9v7es73bi4uhg](https://dashboard.render.com/web/srv-dc4l60e1egvs738s0r2g/deploys/dep-dceigvk9v7es73bi4uhg) is `live` on that exact main commit.

**Implementation in the existing Entity Core command centre:**
- Entity Core private employee workspaces and execution checkpoints now carry an authenticated owner account ID. Adapter reads and writes resolve the active session and pass the canonical account scope through the private-memory, workspace and checkpoint boundaries.
- Workspace lookup, checkpoint recovery, task history, task traces and six-employee activity projections are scoped to the currently signed-in owner. Session-change and foreground refresh reload the owner-filtered state.
- Evolution review checks that its source task belongs to the current signed-in account before it reads or writes the Evolution workspace. An account mismatch fails closed.
- Legacy unscoped workspaces/checkpoints are not inherited by signed-in accounts and are not silently reassigned. Signed-out profile-local compatibility remains separate from authenticated account data.
- The cross-tab execution-lock conflict refresh uses the same owner-filtered selectors; it cannot repopulate the visible workspace list with another account's records.
- Node Agent OS and Browser Agent OS remain independent. No private ledger, identity or runtime was merged; no new permission, model provider, tool authority, worker, schedule or trading action was added.

**Exact PR-head validation:** corrected final head `52ae006479f7de093ed604dd5ad8af025610eb6b` passed DarkFinMo CI [48965220294](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48965220294), browser/workspace/account acceptance [48965220261](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48965220261), signed-in owner-review browser acceptance [48965220263](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48965220263), and [CircleCI](https://app.circleci.com/workflow/1ebe1005-bece-4ac3-bf61-589b76f064fe/job/c66bcd2d-5a8e-4c2d-a002-f82685f93791). Two earlier test attempts exposed stale source-contract assertions that still expected unfiltered projections; those assertions were corrected to require owner-filtered selectors before the final passing run.

**Post-merge validation:** main CI [48965568366](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48965568366), browser/SEC/forecast/workspace/account-lifecycle acceptance [48965568392](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48965568392), GitLab backup mirror [48965568351](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48965568351), and [CircleCI](https://app.circleci.com/workflow/b202509a-dce1-4dfd-92fe-f4f692320de4/job/445ab8ad-55ab-4728-ad7c-dad5292a0268) all passed. Main CI includes the isolated Agent OS Function bundle/standalone-entry artifact check; it was published as a build artifact only and no worker was activated.

**Production:** Render [dep-dceigvk9v7es73bi4uhg](https://dashboard.render.com/web/srv-dc4l60e1egvs738s0r2g/deploys/dep-dceigvk9v7es73bi4uhg) is `live` on exact SHA `ffbb7a90f43b00bcb831faa806ef7eaabee2e881`. Build `bld-dceigvk9v7es73bi4ui0` succeeded, the release manifest recorded the exact commit, `npm run test:built` passed, the built-server smoke passed and the service started on port 10000. Render remains Free / Singapore / one instance / checks-pass auto-deploy. Public visual and human signed-in production acceptance are not claimed.

**Still open:** a human owner has not yet run the full Finance & News mission in the actual browser profile with an attested, loaded local model and permitted source retrieval, followed by a separate owner-triggered Evolution terminal review on the same task lineage. The owner has not yet performed a real encrypted backup-and-restore transfer to another device/profile. PRs #613/#614 now include Entity Core's account-owned task-bound model invocation history and Risk-qualified Quant receipts in the encrypted file; this remains a user-managed file flow, not cloud sync. Node Agent OS and Browser Agent OS ledgers, global readiness benchmarks without owner/task scope, model weights and provider credentials remain separate or excluded. Stale PR #607 remains closed as superseded; its clean-destination restore contract was not merged. Five settled complex-Quant task outcomes per runtime/profile, free-tier operational safeguards, physical Android acceptance and L3/L4 remain open.


## PR #610 — Entity Core encrypted portable recovery [MERGED AND LIVE]

- Merged as `94b0ec186e94d7ead5c8ea9259cf5dd2a953d0ac`; Render [`dep-dcea4imq1p3s73c9c5l0`](https://dashboard.render.com/web/srv-dc4l60e1egvs738s0r2g/deploys/dep-dcea4imq1p3s73c9c5l0) is live on that exact commit.
- The owner can manually export and inspect/restore a passphrase-encrypted JSON file from the existing Entity Core command centre. PBKDF2-HMAC-SHA256 (310,000 iterations) derives the AES-256-GCM backup key. DarkFinMo does not retain the passphrase.
- Covered records: the signed-in account's canonical Entity Core tasks, linked evidence, account-bound private employee memories, task trace, checkpoints, workspaces, tool invocation receipts, Risk verifications and owner claim dispositions.
- Import is account/session-bound and validates encrypted contents, ownership and task/trace lineage before preview. Restore merges records atomically in the Entity Core IndexedDB store; existing identities and bounded local records take priority. Backup records that exceed store capacity are counted as skipped, not allowed to evict local records.
- Running tasks and associated started tool calls are changed to `interrupted`; recovery never silently re-executes them. Close other DarkFinMo tabs/windows before restore; a still-open tab could later save stale in-memory state.
- **Not full cross-device acceptance:** this is manual file transfer, not server sync. It includes Entity Core's account-owned task-bound model invocation history and Risk-qualified Quant receipts, but excludes other-account and legacy-unscoped data, shared observations, role pause/resume records, Node Agent OS and Browser Agent OS ledgers, ownerless readiness benchmarks, cached model weights and provider credentials. A real owner-created backup and actual restore on another device/profile remain to be demonstrated.
- Exact PR head `7063936e92df1879c428bfd942ca107ce6373a85` passed typecheck, default tests, production build, built-server/API smoke, full browser regression, browser/workspace/auth acceptance (including mocked account lifecycle/isolation), signed-in owner-review acceptance, Android build, CircleCI and isolated Function artifact validation. All post-merge workflows passed. The Function was bundled as an artifact only; no worker was activated.
- No new provider, permission, secret, hosting plan, background worker, schedule or trading feature was added.

## How to read this register

A BCL assignment means exactly one role is accountable for a runtime work unit. It does not grant a tool, model, permission or execution authority. The maturity labels below apply to the specific work unit and scope described, not to the employee identity as a whole.

- **Selected workflow accepted:** a bounded end-to-end path has a persisted result and a task-appropriate verification or receipt.
- **Partial / limited:** the executor or capability exists and has tests or a narrow demonstration, but the full operational path is not established for the whole work-unit family.
- **Advisory / owner-controlled:** the work is a recommendation, owner-initiated action or read-only assistance; it is not autonomous specialist execution.
- **Not commissioned:** identity/assignment exists, but the required L2 execution and independent outcome evidence have not been accepted.

Synthetic fixtures, integrity receipts and deterministic tests are not represented as real-world factual accuracy or model-quality evidence.

## PR #605 — Browser Agent OS all-path queued-inference authorization [MERGED AND LIVE]

PR #605 is merged to `main` as `12b3fd05cc1cb70fdeeb4234bfa3565d7f83e7f9` and deployed to Render production as [dep-dce8vnvb9u1s73cbvchg](https://dashboard.render.com/web/srv-dc4l60e1egvs738s0r2g/deploys/dep-dce8vnvb9u1s73cbvchg).

- Queue-time reauthorization now covers Commander mission planning, both Round Table review rounds, Quant revision and Commander closeout, plus learning review by Commander, Risk Auditor and Evolution.
- For non-task model calls, the Browser Agent OS refreshes the active role and checks the required existing permissions plus the exact loaded model. Ordinary roles must still have their matching active model assignment.
- For specialist and Quant task calls, the guard also rechecks exact task ID, mission ID, assigned role, running execution run ID, BCL work-unit assignment and model identity before and after generation.
- Evolution is deliberately separate: its queue check uses the existing `learning.review` permission and its `learning-review` BCL assignment, and does not read or require an ordinary model assignment. No task/tool execution permission or new permission is granted.
- The shared Browser model callback runs inside the serialized queue immediately before provider inference and again after inference before accepting output. Node Agent OS and Entity Core remain unchanged and retain separate runtimes, permissions, private memories and evidence ledgers.
- **Exact PR-head validation:** head `8ed23ce76569a8388bcea8452568a984d849168c` passed full DarkFinMo CI (typecheck, full tests, build, built-server/API smoke, full browser regression), Browser/Entity Core/Forecast/SEC/auth/account-isolation acceptance, CircleCI and isolated Function bundle/standalone-entry validation. The Function was an artifact only; no worker was activated.
- **Post-merge validation:** GitHub main CI [48902705465](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48902705465), Browser acceptance [48902705573](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48902705573), GitLab mirror [48902705410](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48902705410), CircleCI and Function artifact publication all passed.
- **Production:** Render deployment [dep-dce8vnvb9u1s73cbvchg](https://dashboard.render.com/web/srv-dc4l60e1egvs738s0r2g/deploys/dep-dce8vnvb9u1s73cbvchg) is `live` on exact main commit `12b3fd05cc1cb70fdeeb4234bfa3565d7f83e7f9`. Render completed the configured typecheck/test/Vite/build-server-smoke command and started the service on port 10000. Free / Singapore / one instance / checks-pass auto-deploy were retained.
- PR #602 was closed as superseded and was not merged.
- **Not implied:** no owner-run real Finance & News mission or separate Evolution terminal review has occurred; CI fixtures are not human mission acceptance or model-quality evidence. Five settled complex-Quant task outcomes per runtime/profile, cross-device/host-loss recovery, free-tier safeguards and public visual/signed-in verification remain open. No worker, recurring schedule or real/paper trading capability was enabled.

## PR #603 — Browser Agent OS queued-inference authorization [MERGED AND LIVE]

PR #603 is merged to `main` as `b80a49fc23bf423204cafe1713ce70090022518a` and deployed to Render production as `dep-dce87k7b9u1s73catssg`.

- The shared Browser model kernel accepts an optional authorization callback and awaits it inside its serialized queue immediately before the local provider call and again after generation completes, before returning model output.
- Browser Agent OS refreshes the exact task context at those boundaries. The check requires the same task ID, mission ID and assigned role, a still-running task, an unpaused role, current `tasks.execute` / `tools.execute` permissions and a still-matching loaded-model assignment.
- The guard is wired into Browser specialist inference and the standard and complex Quant benchmark inference paths. Entity Core continues to call the same kernel without the optional Browser Agent OS callback; Entity Core's task/permission checks and evidence ledger remain separate. Node Agent OS remains on its own local Model Centre implementation.
- Regression coverage checks the three task-bound Browser inference paths and confirms both streaming and non-streaming callback ordering inside the queue (before provider use and after generation). The direct browser-kernel TypeScript module is not imported into the Node test runner because its extensionless imports are resolved by the browser bundler; the production bundle and complete browser regression run are verified separately.
- Exact PR-head and post-merge verification passed: GitHub typecheck, 1,907-test Render production suite, Vite build, built-server smoke, full browser regression, authenticated browser/workspace acceptance, GitLab backup mirror, CircleCI and isolated Function bundle/standalone-entry validation. Render deployed the exact main SHA; Free / Singapore / one instance / checks-pass auto-deploy were retained.
- This closes the Browser Agent OS queued-inference pause/reassignment race for these three inference paths. It does **not** establish end-to-end six-employee real-work acceptance or model quality. The owner-run Entity Core Finance & News mission plus separate Evolution review, five settled complex-Quant task cohorts, broader recovery gates and free-tier autonomy safeguards remain open. No permissions, tools, workers, schedules, providers or trading authority were added.

## Latest integrated acceptance — 11 December 2026 (PRs #593, #595, #596, #598 and #600)

**Main commit:** `98f22705a7bd4e6fca84c5c795e75f50adc652f4`. PRs #593, #595, #596, #598 and #600 are merged. The latest increment scopes Browser Agent OS expired-lease recovery to the exact requested task and/or mission, matching Node Agent OS's exact-task claim behavior. The Node queued-inference pause guard, Entity Core cancellation guard and Browser BCL pause/revocation checks remain independently implemented and separately evidenced. Exact-head GitHub CI, post-merge main CI, Browser/workspace/auth regression, GitLab mirror and CircleCI passed. Render deployment `dep-dce4as7b9u1s7395qtq0` is live on this exact commit; the production build ran all 1,906 tests, passed Vite and built-server smoke, recorded release-manifest identity and started the web/API server. Service remains Free / Singapore / one instance / checks-pass auto-deploy.

- **PR #600 — Browser Agent OS exact task/mission lease recovery:** `claimNextTask` now limits the expired-running-task recovery loop by the explicit `requestedTaskId` when present and by the selected `missionId` when present. An exact owner task selection no longer changes an unrelated same-agent stale task or its run; a mission-scoped claim does not recover another mission's task. Ordinary unscoped claims continue to recover expired same-agent work as before. Browser recovery stays atomic inside Browser Agent OS IndexedDB; Node SQLite and Entity Core task/evidence stores are unchanged.
- **PR #600 verification:** exact-head GitHub CI [48849823908](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48849823908), Browser/workspace/auth [48849823628](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48849823628), branch CI [48849762610](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48849762610), and [CircleCI](https://app.circleci.com/workflow/5bed92f3-f817-4169-bb0b-fdba8e6b40d1/job/2f3fe49f-25fc-46f6-99d1-24eabbd7e7c2) passed. Post-merge main CI [48850621166](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48850621166), Browser/workspace/auth [48850621343](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48850621343), GitLab mirror [48850621175](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48850621175), and [CircleCI](https://app.circleci.com/workflow/9ae8240b-58ea-4986-89d5-ee8ee165ef29/job/69babd53-b8dc-437e-83a4-fedb7198ba49) passed.
- **PR #600 scope:** two Browser Agent OS files only (`src/browser-agent-os/core.ts`, `scripts/browser-agent-os.test.mjs`). No schema or migration, permission grant, provider, worker, schedule, model routing, account, hosting or trading capability change.

- **PR #598 — Node Agent OS queued-inference pause guard:** agent status and purpose-scoped model execution permission are rechecked after the per-model lock is acquired, in addition to the original pre-queue check and existing model-assignment revalidation. A queued request for a paused role is rejected before the local provider call. The regression pauses Data Scout while a second inference waits behind a held first request, verifies only one provider call occurs, and confirms no invocation receipt is persisted after pause. The already-started provider response is not persisted once the role is paused.
- **PR #598 verification:** exact PR-head GitHub CI [48844310563](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48844310563), branch CI [48844302906](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48844302906), and [CircleCI](https://app.circleci.com/workflow/0ab68e10-b772-4b68-a721-456caa0c9a28/job/a854245d-45a3-4806-b61e-fdff79e74781) passed. Post-merge GitHub main CI [48845025129](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48845025129), GitLab backup mirror [48845025286](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48845025286), and CircleCI passed.
- **PR #598 scope:** two Node Agent OS files only (agent-os/model-centre.mjs and agent-os/model-centre.test.mjs). No schema or migration, permission grant, provider, worker, schedule, model-routing, account, or hosting-plan change. Node Agent OS, Browser Agent OS and Entity Core retain separate execution contexts, storage and evidence ledgers.

- **PR #593 — Entity Core UX checkpoint persistence and real-source acceptance:** fixes the sanitizer that discarded the already-defined `financeReportUxReview` payload. The checkpoint now retains the bounded review type, exact report SHA-256, five approved checks, pass/fail disposition, summary and deduplicated evidence references; malformed or contradictory records are rejected. The dedicated SEC filing browser qualification asserts the Data Scout/source-Risk/Quant/Quant-Risk and Commander draft → UX Intelligence → final Risk → Commander publication chain on the same task/trace/execution run, with exact invocation hashes and same-profile reload recovery. Evolution remains outside normal specialist dispatch and is available only as a separate owner action.
- **Qualification boundary:** search discovery is fixed test input and the browser retrieves a real SEC filing page. This proves the tested capture and record-integrity path only. It does not prove issuer-claim truth, publisher authenticity, independent corroboration, reuse rights, forecast quality, real model reasoning or a human owner's loaded-local-model Evolution review. The live six-employee acceptance remains pending until a human owner runs that complete lifecycle using an attested browser-local model and initiates Evolution separately on the same terminal task.

**Latest verified increment — PR #595 (merged):**
- **Browser Agent OS BCL negative-path acceptance:** extended the execution-boundary regression to all five executable Browser work units — Data Scout `finance_research`, Quant Strategist `finance_calculation`, Risk Auditor `risk_review`, UX Intelligence `ux_audit`, and UX Intelligence `news_research`. Each lane is exercised with both exact tool-permission revocation and a paused role after initial context load. Tests assert no evidence, calculation, Risk verification, checkpoint, completion or model inference occurs; the failed invocation and terminal failure retain the exact task/run identity.
- **Exact-head verification:** PR #595 GitHub CI [48834603427](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48834603427) and required CircleCI verification passed. PR #595 merged as `d69a065f55f41d2ff2bcdce683b75dee7b5316ac`. Post-merge GitHub CI [48835235764](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48835235764), GitLab backup mirror [48835235793](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48835235793), and CircleCI passed.
- **Production:** Render deployment [dep-dce33mk9v7es73bvsbb0](https://dashboard.render.com/web/srv-dc4l60e1egvs738s0r2g/deploys/dep-dce33mk9v7es73bvsbb0) is `live` on the exact main commit. Render build and built-server smoke passed. The service remains Free / Singapore / one instance / checks-pass auto-deploy. External retrieval of the public page still fails in this session; public visual and signed-in production acceptance are not claimed.
- **Scope:** this PR adds regression evidence only. It does not change runtime behavior, BCL assignments, permission scopes, stores, migrations, model routing, worker activation or schedules. Node Agent OS, Browser Agent OS and Entity Core remain separate execution/evidence ledgers.

**Latest verified increment — PR #596 (merged):**
- **Entity Core cancellation at the inference boundary:** the Universal Orchestrator already passed the owner-controlled AbortSignal into specialist execution, but the scoped Model Centre adapter previously rechecked role status and Core permission without checking whether that signal had been aborted. The Entity Core runtime now rejects both standard and streaming model inference when cancellation has been requested, and rechecks the signal plus active role status after the asynchronous permission check settles.
- **Six-role negative-path acceptance:** regression coverage exercises Commander, Data Scout, Quant Strategist, Risk Auditor, UX Intelligence and Evolution Agent across `generate` and `generateStreaming`, with role pause or task cancellation occurring either before inference or during asynchronous authorization (48 combinations). Each case asserts zero provider calls, a failed rather than completed checkpoint, and no model-derived private-memory or workspace write. Evolution remains advisory and owner-controlled.
- **Exact-head verification:** PR #596 GitHub CI [48838106623](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48838106623), browser/account-isolation [48838106703](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48838106703), branch CI [48838056206](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48838056206), and CircleCI passed. PR #596 merged as `c20e16b86ec4a895a3d47acc496c3fdaa2cb621b`. Post-merge GitHub CI [48838840554](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48838840554), browser/account-isolation [48838840611](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48838840611), GitLab backup mirror [48838840672](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48838840672), and CircleCI passed.
- **Production:** Render deployment [dep-dce3cku7bikc73dfjs4g](https://dashboard.render.com/web/srv-dc4l60e1egvs738s0r2g/deploys/dep-dce3cku7bikc73dfjs4g) is `live` on exact main commit `c20e16b`. Render's Vite production build, app smoke checks, release-manifest identity check, built-server smoke and service restart passed. The service remains Free / Singapore / one instance / checks-pass auto-deploy. External public-page retrieval remains unavailable in this session; public visual and signed-in production acceptance are not claimed.
- **Scope:** Entity Core runtime and tests only. No new permission, tool, schema, provider, store, worker, schedule, hosting or trading capability was added. Node Agent OS, Browser Agent OS and Entity Core retain independent execution/evidence boundaries.

## Node Agent OS

| Accountable role | BCL work units | Current acceptance |
|---|---|---|
| Commander | `mission_planning`, `mission_closeout_review` | **Selected workflow accepted.** Bounded mission planning/delegation and invocation-bound closeout measurement exist (#451, #510, #512). Commander remains the coordinator; the specialist tasks execute under their own identities. This is not autonomous department management. |
| Data Scout | `finance_research` | **Selected workflow accepted.** Real permitted source collection is accepted in the Node Data Scout → Risk → Quant → Risk path (#485). Search discovery and some qualification inputs remain deterministic fixtures; source integrity does not prove claim truth. |
| Quant Strategist | `finance_calculation`, `scenario_analysis`, `quantitative_review` | **Selected synthetic benchmarks accepted; real quality gate open.** The deterministic `scenario_analysis` path is accepted in #485. PR #547/#551 add the Node-owned standard five-case runner, distinct Risk replay and exact v4 receipt projection. The Node Model Centre also has its own complex five-case runner and distinct Risk receipt; `agent-os/model-centre.test.mjs` proves that one synthetic receipt leaves v4 at `insufficient_task_samples` and zero settled tasks. This does not establish real market-data analysis, forecasting quality or investment skill; benchmark/model adapters in regression tests are deterministic fixtures. |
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
| UX Intelligence | `entity-core-ux-review`, `entity-core-finance-news-ux-review` | **Selected workflow accepted, narrow scope.** Reviews explicitly supplied first-party UX observations and receives independent Risk output-integrity verification (#253/#314); it does not inspect private customer telemetry, arbitrary live sites or claim WCAG conformance. PR #570 implements Finance & News report-quality UX; PR #572 verifies the exact task/run artifact and final Risk binding. PR #593 fixes checkpoint sanitization so the typed UX receipt, report hash, five approved checks and evidence refs survive persistence, and extends the real-source browser qualification through final Risk and Commander publication after reload. This accepts the bounded record-integrity/capture path, not a human owner's loaded-model mission, live usability/accessibility conformance or publisher/source truth. |
| Evolution Agent | `entity-core-evolution-review` | **Advisory / owner-initiated.** Entity Core registers the role-bound Model Centre invocation and owner-started review path (#537/#538). PR #573 keeps the governance regression in the default suite; PR #591 tests the separate terminal review contract; PR #593 asserts Evolution remains outside ordinary Finance & News specialist dispatch and disabled until the owner loads the local model. The PR #593 SEC browser qualification does not execute a real owner Evolution review. Evolution still cannot grant itself permissions, create follow-up tasks, change model weights, write production code or activate doctrine. The review remains subject to Risk review and Commander-human approval. |

## Website-native Entity Core surface — PR #560

The Entity Core website home no longer exposes the separate Native Companion Status / Device Runner / Termux setup panel. The website continues to provide Entity Core Chat, Digital Workforce Outcomes and the Autonomous Entity Console (memory, skills, Model Centre, document intake and task ledger). The underlying companion protocol, schema/migrations and Android implementation remain in the repository; removing setup controls from the website does not mean that the companion implementation was deleted. No external installation or device pairing is required for the website-native Entity Core path. This is a navigation/setup-boundary change, not evidence of additional autonomous execution capability.

## Entity Core command-centre controls and activity evidence — PRs #564, #566 and #567

- **PR #564 — employee pause/resume:** six distinct Entity Core role controls are persisted in a dedicated browser-profile IndexedDB record and enforced at the next step/model authorization boundary. An in-flight operation is not force-terminated.
- **PR #566 — cooperative task cancellation:** Entity Core owner cancellation is exposed only while the current chat owns the active task. The active step/wave settles; completed evidence is retained; later steps do not start; a distinct terminal `cancelled` status is persisted.
- **PR #567 — employee activity evidence:** the six employee cards read Entity Core task assignments, checkpoints, tool invocation receipts and Risk review metadata. Private memory and workspace contents are not projected. Node Agent OS and Browser Agent OS stores remain separate.
- These are real owner governance and observability controls, but they do not establish background execution, cross-device persistence or blanket L2 capability for all six roles.

## Entity Core Finance & News UX and terminal Evolution lifecycle — PRs #570, #572, #591 and #593

PR #570 implements the UX Intelligence report-quality step after Commander synthesis, and the final Risk Auditor verifier requires the review to bind to the exact Commander report hash/evidence references. PR #572 adds browser acceptance for the task-local UX artifact, successful UX invocation and exact-report Risk check. PR #591 adds synthetic integration coverage for the five-specialist Finance & News graph followed by Evolution's separate terminal review, with same-task/trace/checkpoint lineage and the Commander-human-approval boundary.

PR #593 fixes a persistence defect: the Entity Core task checkpoint sanitizer dropped the typed `financeReportUxReview` output. The bounded receipt is now persisted only when its review type, SHA-256 report hash, five allowed check IDs, status/check consistency, summary and evidence references validate. Its real-source SEC browser qualification asserts the five-specialist capture/Quant/report path, final Risk verification and Commander publication on the same task/trace/execution run, then reloads the browser profile and verifies those receipts and invocations remain present. Evolution is asserted as a separate owner action, not part of ordinary dispatch.

**Acceptance boundary:** the PR #593 qualification uses fixed search discovery and a real SEC page fetch. It does not prove independent source corroboration, source rights, publisher authenticity, underlying claim truth, forecast quality, a human owner's actual local-model reasoning or a real Evolution review. Full operational six-employee acceptance still requires an owner-authenticated session with an attested browser-local model, persisted permitted-source/Quant/UX outputs and exact Risk receipts; the owner must then trigger Evolution separately on the same terminal task and approve any doctrine change only after independent Risk review. No autonomous follow-up tasks or authority expansion is permitted.
 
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
4. **Model Centre:** exact-complexity v4 gating is implemented (#589). Node, Browser Agent OS and Entity Core each have a runtime-owned five-case complex Quant suite and same-runtime Risk receipt path. Node's complex path is implemented in `agent-os/model-centre.mjs` and exercised by the default `agent-os/model-centre.test.mjs`; #588 adds Entity Core's own task/run/account-bound path, and #590 connects Browser receipts to Browser v4. The exact-complexity policy requires the matching same-runtime Risk-qualified receipt and at least five distinct settled complex task samples for reliability/latency qualification. Those five settled task outcomes are not accepted in this checkpoint; the Node regression explicitly keeps the recommendation at `insufficient_task_samples` after a single synthetic receipt. Synthetic benchmark cases do not count. No model is automatically assigned.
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


## Current verified continuation update — 16 December 2026

- **GitHub main:** `16177fa2183d598c812237afcf70e68b9e6f8349` (PR #707). PR #706's post-merge DarkFinMo CI [49872185937](https://github.com/mixmasti12-create/darkfinmo/actions/runs/49872185937), browser smoke [49872186068](https://github.com/mixmasti12-create/darkfinmo/actions/runs/49872186068), GitLab mirror [49872186006](https://github.com/mixmasti12-create/darkfinmo/actions/runs/49872186006) and CircleCI all passed on parent commit `88d2d1d…`. PR #707 exact-head PR CI [49872441735](https://github.com/mixmasti12-create/darkfinmo/actions/runs/49872441735), push CI [49872426607](https://github.com/mixmasti12-create/darkfinmo/actions/runs/49872426607) and CircleCI passed; it merged as `16177fa…`. Post-merge CI and backup mirror on `16177fa…` were queued at the last observation.
- **ECAI-1 implementation:** PR [#706](https://github.com/mixmasti12-create/darkfinmo/pull/706) adds the privacy-minimal typed device capability profile and regression tests. Status is implemented and automated-tested; the exact parent commit `88d2d1d…` is live on Render as deployment `dep-dchdi9utlv9c739s60q0`. No real-device or owner verification is claimed.
- **Production:** Last verified Render live commit is `88d2d1d…`; deployment `dep-dchdi9utlv9c739s60q0` is live. No deployment for `16177fa…` was visible at the last check; do not trigger a manual deployment.
- **ECAI-0 follow-up:** PR [#707](https://github.com/mixmasti12-create/darkfinmo/pull/707), exact head `1d1247edcc56b9fc50f1f44b8f679a3c1a0f6012`, merged as `16177fa…`. Its synthetic runtime-bridge tests cover owner account switching during an active tool call and wall-time expiry during an active tool call. The test suite passed on the exact PR head. This is unit-level lifecycle evidence, not full browser lifecycle acceptance or owner verification.
- **Lifecycle acceptance remaining:** browser-level account-switch, expiry, Risk-veto and interruption/recovery cases; broader idempotent retirement/purge evidence. Existing cancellation browser acceptance remains a bounded success, not full ECAI-0 acceptance. Synthetic fixtures do not establish real owner acceptance.
- **Next dependency-ready Model Centre work:** ECAI-2 must extend the existing `Entity Core Model Centre`, `browser-local-runtime`, pinned model manifest and capability profile. Implement conservative resource preflight (exact weights/download bytes, KV-cache estimate, runtime overhead and headroom), keep unknown hardware/config values unknown, require owner consent before large model downloads, and preserve advisory-only selection/no paid fallback. Do not add a parallel scheduler or claim a real device is qualified.
- **Owner gate:** P9 remains last. No production sign-in or owner-operated acceptance has been performed as part of this checkpoint.

This update records verified engineering state at the stated observation time. Re-query GitHub and Render before the next merge or any deployment claim.
