> **Current source of truth (27 December 2026):** [Current live state](CURRENT_LIVE_STATE_2026-12-27.md) supersedes older main, Render, PR-head and dependency status below where they conflict. Historical entries remain retained.

## Latest dependency and exact-head reconciliation — 27 December 2026

This is the latest verified continuation snapshot. It supersedes earlier December 22–27 statements about dependent PR heads, behind counts and validation status where they conflict. Historical checkpoint entries remain preserved.

### Repository, production and release governance
- GitHub `main` remains `d7557d94d38cdb83fda96f6808a91577c651ee77`.
- Render `darkfinmo-production` service `srv-dc4l60e1egvs738s0r2g` is not suspended, tracks `main` with checks-pass auto-deploy, and remains live on deployment `dep-dckru6s9v7es739ju7n0` at the same SHA. Deployment finished 22 December 2026 at 00:08:23 UTC.
- Canonical Render URL from service metadata: `https://darkfinmo-production.onrender.com`. The browser inspection endpoint cannot access it, and the container has no DNS resolution for the host. No production HTTP/browser smoke test is therefore certified; this is an inspection-environment limit, not proof of outage.
- GitHub `main` remains unprotected; required status-check enforcement is off and the repository rulesets collection is empty. The connected GitHub integration has no branch-protection write action. No independent approving review was recorded for the inspected application PRs.
- GitLab backup `darkfinmo/darkfinmo` remains private with protected `main`; developers cannot push or merge directly. Its latest merge commit includes the GitHub production baseline as a parent and direct tree comparison showed no file differences against that baseline.
- Neon production default branch metadata says `main` is archived since 24 December while Auth and Data API metadata remain enabled. This is consistent with automatic idle-branch archiving; no branch was restored or modified.

### Refreshed critical PR heads and ancestry
All following dependent branches were refreshed with non-force two-parent merge commits. GitHub compare now reports zero commits behind at each immediate dependency edge:
- #798 release-safety parent: `208f893e6d24ff1a62c8a18b293e48673d51d97e`, based on current `main`.
- #799 research/chat quality: `58163910dcceff5966f98f1df3140ba35779a383` → #798.
- #800 browser-model cancellation: `a43ff8578e328e5ef3814d81b876a11f62182896` → #798; #811 neutral cancellation UX: `77105e50a11694da9420dfdea892f34c4ec91227` → #800.
- #801 durable PostgreSQL scheduler: `ce03573430b0ac5b07319df46b4918ea37e0384d` → #798.
- #803 Neon object storage: `357a5f96b460fdedacbe0c4f81693d07f8b46cbd` and #805 Risk provenance: `0bfb2c4750a1b9228b0d98dd6b11c4159faf30a0` → #801.
- #806 read-only S4 recovery: `292a9306aedad7f0fee7daa7a86696f2550778d3` and #810 UTF-8 artifact-size guard: `61d3b762bb2549df93283d1329d4387a51ff30f1` → #803; #807 Linux sandbox: `2a9d08954bcb851f0ebe10d00e89c6cab8e158b7` → #806.
- #809 search stop controls: `196674b319a6bea7b4be59cc3127f9f3dfaf6b81` → #799; #812 server disconnect cancellation: `58e0eeef834edbc2d01a077b7be97b6935f0ba9e` → #809; #816 unavailable-body provenance: `21d7530cdb1fcaeb0d29e911764b80ed6962bf9d` → #812.
- #813 device-profiler fault isolation: `200d5751fa70aaedb0313590c29f9e4eec46b146` and #814 specialist account-switch acceptance: `f213a3dd59ad1a46c6cec481985234e3459563c9` → #798.
- #808 documentation branch was refreshed onto #798; its preceding head `6177114106e1a56b7284206493d071116ab2fb8f` passed push/PR CI and CircleCI. This checkpoint commit itself will trigger new exact-head documentation checks.

### Exact-head validation
- #798–#812 and #814/#816 have successful exact-head GitHub Actions push/PR checks and CircleCI. #801/#803/#805/#806 also passed PostgreSQL conformance; #807 passed the dedicated Bubblewrap namespace/secret-denial/hard-process-kill qualification.
- #813 passed exact-head push and PR general CI after rerunning previously cancelled jobs, plus the dedicated real-Chromium device-profile qualification and CircleCI.
- #814 passed both general CI events, the dedicated Chromium specialist account-switch test and CircleCI.
- #810 retains the non-allocating `Buffer.byteLength(content, "utf8")` guard before Buffer allocation. Its regression uses real U+0800 characters whose encoded UTF-8 length exceeds 128 KiB while UTF-16 code-unit length remains below the limit. The pre-refresh code head passed full push/PR CI and CircleCI; refreshed current head has its own push/PR CI and CircleCI success.

### Remaining security/release gates
- #805 still requires an authenticated server-owned worker-principal identity. The code currently accepts caller-supplied `workerId` labels and persists those labels as event actors; distinct labels do not prove distinct authenticated runtime principals. A review note is recorded. Do not commission scheduler workers until identity attestation is bound to task, lease and fencing token and spoof/replay tests pass.
- Main remains unprotected and independent approval is outstanding. Green CI and zero-behind ancestry do not authorize merge.
- No application PR was merged, no Render deployment or environment/secret change was made, no Neon migration/storage credential was applied, and no scheduler worker, poller, recurring schedule or recovery executor was activated.
- Keep the user's order: finish and accept P0–P10 before P11 backend Model Centre and P12 provider cutover.


---

## Live release and dependency audit — 27 December 2026

This is the latest repository/production overlay. It supersedes earlier statements about current heads and dependency state where these conflict, while retaining the prior entries as historical evidence. It records read-only verification and does not claim a merge, production release, owner acceptance or commissioning.

### Main, production and governance

- GitHub `main` remains `d7557d94d38cdb83fda96f6808a91577c651ee77`.
- Render `darkfinmo-production` (`srv-dc4l60e1egvs738s0r2g`) remains configured to deploy `main` on checks passing. Latest deployment `dep-dckru6s9v7es739ju7n0` is `live` on that same SHA, finished 22 December 2026 at 00:08:23 UTC. The service is not suspended.
- Render's current configuration exposes no health-check path. Recent Render log/metric queries returned no records, and external HTTP probes through the available inspection channel could not reach the service. Do not infer either that the site is healthy or that it is down; a real external browser/API smoke test is still required.
- GitHub branch API reports `main` unprotected, required status checks enforcement off, and the repository rulesets collection empty. The available GitHub connection is GET-only for branch protection/ruleset endpoints and exposes no write action for those controls. No independent approving review is recorded on the inspected critical PRs.
- GitLab backup project `darkfinmo/darkfinmo` remains private with protected `main`, developers unable to push or merge. Its latest commit `cb4a7ed5bce4eddbed873fe51e8c469249d6e55d` has GitHub `d7557d94...` as its second parent; a direct comparison against that GitHub baseline returned no file diffs.
- Neon project `darkfinmo-production` default branch metadata reports `main` archived since 24 December. Neon Auth and Data API metadata for that branch are still enabled. This is compatible with automatic idle-branch archiving, not evidence of an outage. No production branch was restored or queried to wake its compute, and no database change was made.

### Current PR heads and exact-head validation

- #798 CI/release base: `208f893e6d24ff1a62c8a18b293e48673d51d97e`; push CI, PR CI, read-only Agent OS publisher validation, device-capability Chromium qualification and CircleCI pass.
- #799 chat/search quality: `26fda36c0f2a47e10bdfbc7310d800950447bd26`; exact-head PR CI and CircleCI pass.
- #809 Free Web Research stop controls: `5847bc36d5bcc48c86f01ecfdb4eb83178a0d2fc`; exact-head PR CI and CircleCI pass. No push-triggered run was returned by the latest query.
- #812 server disconnect cancellation: `00acdf9b509c1e18f1cbca865aa22fdf48f58434`; exact-head push CI, PR CI and CircleCI pass.
- #816 failed search-body classification and zero-source provenance: `c35992c6733daec430bc487f4e97f6648a17e39e`; exact-head push CI, PR CI and CircleCI pass.
- #800 browser-model cancellation: `39cacd01b616ea36d73bc46f5904cb91a143ba37`; PR CI and CircleCI pass. #811 neutral owner stop: `a77dfd6d69d75aa3fa6d9295067319e921e02e30`; push CI, PR CI and CircleCI pass.
- #810 bounded oversized artifact rejection: `41665d2449151d8adb1e9f1db37e8f0037cbcac3`; adds a non-allocating UTF-8 byte-length guard and a multibyte regression that asserts `Buffer.from` is not called for oversized content. Exact-head GitHub push run [52033804934](https://github.com/mixmasti12-create/darkfinmo/actions/runs/52033804934), PR run [52033811823](https://github.com/mixmasti12-create/darkfinmo/actions/runs/52033811823), and CircleCI all passed.
- #801 PostgreSQL scheduler: `a86deb8778e47814a036b13d6d49742576b88bbc`; PR CI and PostgreSQL conformance pass. #803 object storage: `5760371fea84aebf06311f255c73736b6a080994`; PR CI and PostgreSQL conformance pass. #805 Risk provenance: `505baffb5f6a0b48431b553c1124b446fed04bd4`; PR CI and PostgreSQL conformance pass. #806 read-only recovery: `38e892b5c8470b5e1ee18c2ad97937a669df8c18`; push/PR CI, browser smoke and PostgreSQL conformance pass. #807 Linux sandbox draft: `f14e8d05818b3c0021f4c812b8fd6dc30d39f032`; push/PR CI, browser smoke, PostgreSQL conformance and sandbox qualification pass.
- #813 device profiler fault-isolation draft: `a538ba5b55865626cddf78098e7fd97194fcb102`; push/PR CI and dedicated Chromium qualification pass. #814 specialist account-switch browser acceptance: `4cd4fcfd9c29dcc688d7642cf6ebb02eb98cbab8`; push/PR CI and dedicated Chromium acceptance pass.
- #808 integrated master execution plan: `bc3236a30fa016bd4ad82d8f7a07cea83df6881b`; push/PR CI pass. This documentation PR remains separate from application delivery.

A green run above is evidence for that exact SHA only. It does not validate a rebase or the combined dependency tree.

### Dependency graph — fresh commit comparisons

The current comparisons expose stale parents even where GitHub labels the PR mergeable:

- #798 → #799: 25 commits ahead, 9 behind.
- #798 → #800: 17 ahead, 9 behind.
- #798 → #801: 15 ahead, 9 behind.
- #798 → #813: 7 ahead, 9 behind.
- #798 → #814 and #808: each 2 ahead, 5 behind.
- #799 → #809: 26 ahead, 10 behind.
- #800 → #811: 11 ahead, 1 behind.
- #801 → #803 and #805: each 1 commit behind their scheduler parent.
- #803 → #806 and #810: current on their immediate parent; #806 → #807 is current.
- #809 → #812 and #812 → #816 are current on their immediate parents.

After independent review and enforced protection, integrate #798 first. Refresh #799, #800 and #801 against the updated #798 line; then refresh their downstream children in dependency order. Do not use mergeability or pre-rebase green checks as substitutes for the new exact-head run set. Do not force-update refs merely to clear behind counts without a verified merge/rebase and full test result.

### Additional scheduler security gate

A code inspection of #805 found that `runOneEntityCoreScheduledWorkItem` accepts `input.workerId`; the adapter persists that label as the lease worker ID and defaults worker event `actor_id` to the same string. Risk-review completion checks that reviewer and target worker labels differ, but this alone does not establish two independently authenticated runtime principals. A review note is recorded in #805. Before scheduler commissioning, add a host-authenticated worker-principal attestation bound to task, lease and fencing token, and test identity spoofing/replay. Until then, treat the identity boundary as a commissioning blocker, not a completed independent-review proof.

### Priority and completion status

P0 answer-first same-turn chat/search and P1 in-flight integration are still the immediate priority. P1 remains blocked by governance, independent review, stale dependency branches and lack of production smoke verification. P2–P10 remain acceptance work to complete after these integration gates; the plan's later P11 backend Model Centre and P12 provider cutover remain explicitly deferred until P0–P10 are complete and accepted. No production migration, object-store credential binding, scheduler worker, poller, recurring timer or recovery executor has been activated.

No application PR was merged and no Render deployment, production database mutation or secret/environment change was made in this audit.
## 9 December 2026 — earlier PR-triggered artifact publisher write (reconciled 25 December)

A read-only audit of an older open branding PR found another execution of the same legacy main-based CI publisher:

- PR #476: [fix(branding): use supplied DarkFinMo AS master artwork](https://github.com/mixmasti12-create/darkfinmo/pull/476), old source head `f74867113580071668540a031e3fe5a24b23c778`.
- Pull-request workflow run [48326581393](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48326581393), publisher job `148385168005`.
- The publisher recorded source synthetic PR merge commit `744ee85a84e2162e404fbd29b27827a5b27e55ed`, generated ZIP SHA-256 `a030d9303f7d823cf3d12e5a26208bf01ef8650f4abe82cc7a0c2003eae028ea`, and force-updated `automation/agent-os-worker-build` from short ref `ac6566d9` to artifact commit `177066877191bdd63c194de1c0ea4028d608125c`.
- The run's standard DarkFinMo CI, browser smoke, Android Companion and CircleCI checks were successful. The publisher step itself completed successfully.

This was a repository build-artifact branch write, not a main application merge, Render deploy, production database change or worker activation. The artifact branch was subsequently advanced by later publisher executions; the current ref and later 25 December write are recorded in the newer continuation entry. No forced rollback is performed.

PR #476 remains open directly against main, with two commits ahead and 474 behind current main at the 25 December audit. It has no independent review submission. It is stale and must not be merged on its historical green checks. Do not update/re-run this main-target branch while main still contains the legacy publisher condition. If the branding change is revived, review its actual diff against current main and rebase it through the publisher-safe base after #798 is integrated; rerun all checks on the exact new head.

This historic record supplements (does not replace) the later 24 December PR #808 publisher incident and 25 December PR #814 publisher incident documented above. Keep the generated artifact history for independent maintainer/security review; do not conceal the write or treat its bundle as commissioned worker code.

---

## Live continuation update — CI publisher side effect, 25 December 2026

This dated entry records the observed pull-request CI side effect and the subsequent safe dependency correction. It supersedes older snapshots only where explicitly stated; prior history is retained.

### Verified main and production remained unchanged
- GitHub `main`: `d7557d94d38cdb83fda96f6808a91577c651ee77`.
- Render production deployment `dep-dckru6s9v7es739ju7n0` remains `live` on that exact SHA.
- No application commit reached main, no Render deployment was triggered, no production settings/secrets/database schema or data changed, and no Agent OS worker, scheduler or recurring job was activated.

### CI publisher incident — verified repository write
A main-based pull-request validation run for PR #814 (old head `a46cc55e205c803d8d1758c778012754a8bb0ef3`, run [51733580912](https://github.com/mixmasti12-create/darkfinmo/actions/runs/51733580912)) executed the legacy `Bundle and publish isolated Agent OS Function package` job. The main workflow condition allowed both `push to main` and every `pull_request` whose base was `main`; the job had `contents: write` and ran a forced push to `automation/agent-os-worker-build`.

Verified effect:
- Artifact branch commit: `eb7d62700c91dd922e90f7ff8846c594f6532e1e`.
- Commit message: `build: publish Agent OS worker bundle for a5897b65efe531c90e1a0ed07f042c49ce6da06c`.
- Manifest source: synthetic pull-request merge SHA `a5897b65efe531c90e1a0ed07f042c49ce6da06c`.
- Generated bundle SHA-256: `a39dba8a2798bb1c7ca1391c5b15eac25121f969b6d0f0780015da4b273daea1`.
- Actions job `159929062462` completed successfully and the log records a force update from prior artifact commit `cb582212...` to `eb7d6270...`.

This was a GitHub build-artifact branch write only. It did not merge application code, deploy the website, alter production data/configuration or activate a worker. The artifact ref is intentionally retained for audit; no forced rollback was attempted.

The older main-based PR #813 validation run `51733699975` also created a publisher job, but its job was cancelled during dependency installation: bundle and publish steps were skipped. No second artifact-branch write was observed for that run.

### Containment and dependency correction
- PR #798 provides the clean publisher-isolation workflow on branch `fix/ci-main-only-publisher-clean-20261222`, exact head `4129541e57b3b38a7d114922858dcbad8d3ef17c`. Its PR workflow validates read-only; the write-capable publisher is restricted to successful pushes to main.
- PRs #813 and #814 were rebuilt as children of that exact #798 branch and retargeted to it. Their new heads are #813 `0ad81b7371b17a6707aa405b991e1da179fd1d0d` and #814 `726da4d276ca49c1b31264b03f9a62f2ecfd687c`. Their future PR validation therefore inherits the clean workflow and does not qualify for the legacy `pull_request && base_ref == main` publisher condition.
- These two PRs are dependency-stacked on #798, not ready to merge into main independently. After #798 is reviewed and integrated, rebase/retarget #813/#814 to main and rerun exact-head checks. No independent review is recorded.

### Parallel T1 acceptance — current heads
- **#813 — ECAI-1 Device Capability Profiler guarded API reads**, head `0ad81b7371b17a6707aa405b991e1da179fd1d0d`: dedicated Chromium privacy-minimal profiler qualification passed on push [51734076605](https://github.com/mixmasti12-create/darkfinmo/actions/runs/51734076605) and PR [51734083653](https://github.com/mixmasti12-create/darkfinmo/actions/runs/51734083653). Standard push CI [51734076615](https://github.com/mixmasti12-create/darkfinmo/actions/runs/51734076615), standard PR CI [51734083781](https://github.com/mixmasti12-create/darkfinmo/actions/runs/51734083781), and broader PR browser smoke [51734083673](https://github.com/mixmasti12-create/darkfinmo/actions/runs/51734083673) were still running at this checkpoint.
- **#814 — ECAI-0 temporary-specialist account-switch Chromium acceptance**, head `726da4d276ca49c1b31264b03f9a62f2ecfd687c`: a prior main-based head's dedicated account-switch browser test passed on push [51733561213](https://github.com/mixmasti12-create/darkfinmo/actions/runs/51733561213) and PR [51733580913](https://github.com/mixmasti12-create/darkfinmo/actions/runs/51733580913). The clean-base successor head requires fresh exact-head checks. On the new head the dedicated push browser run [51734081635](https://github.com/mixmasti12-create/darkfinmo/actions/runs/51734081635), PR browser run [51734085458](https://github.com/mixmasti12-create/darkfinmo/actions/runs/51734085458), standard push/PR CI [51734081634](https://github.com/mixmasti12-create/darkfinmo/actions/runs/51734081634) and [51734085545](https://github.com/mixmasti12-create/darkfinmo/actions/runs/51734085545), and broader PR browser smoke [51734085475](https://github.com/mixmasti12-create/darkfinmo/actions/runs/51734085475) were still running/pending at this checkpoint.
- All evidence remains CI-browser/synthetic host-adapter evidence. It does not constitute real-device, real signed-in owner acceptance, production deployment or continuous runtime qualification.

### Governance
Main branch protection remains reported disabled. These PRs are open and draft; do not merge until the #798 dependency, branch protection/release gates, exact-head checks, independent review and rollback/canary controls are verified. No self-review or self-approval. P9 owner sign-in remains the final acceptance phase.


### Parallel engineering and CI incident
The current ECAI-1 profiler and ECAI-0 specialist-account-switch additions are tracked in #813/#814, stacked on #798's safe publisher workflow. The old #814 main-based PR validation caused the artifact-branch write recorded above; the new branch ancestry prevents that legacy publisher condition from applying to subsequent validation. No production worker or recurring scheduler was activated.

---

## Live continuation snapshot — 25 December 2026

This dated overlay supersedes older "current" snapshots below when they conflict. Historical entries are retained unchanged.

### Verified main and deployment
- GitHub `main`: `d7557d94d38cdb83fda96f6808a91577c651ee77`.
- Main DarkFinMo CI: passed, run [50931125024](https://github.com/mixmasti12-create/darkfinmo/actions/runs/50931125024).
- GitLab backup mirror: passed, run [50931125050](https://github.com/mixmasti12-create/darkfinmo/actions/runs/50931125050).
- CircleCI `ci/circleci: verify`: success on the same main commit.
- Render service `darkfinmo-production`: deployment `dep-dckru6s9v7es739ju7n0` is `live` on the exact main SHA above. The service tracks `main`, deploys on `checksPass`, and is on the Free Singapore plan.
- No production configuration, credentials, database schema/data, hosted worker or recurring application job was changed or activated.

### P0 chat, search and cancellation chain — exact-head evidence
The following source heads have successful push and pull-request DarkFinMo CI, plus successful CircleCI status:
- #798 publisher-safety base, `4129541e57b3b38a7d114922858dcbad8d3ef17c`: push [51003983661](https://github.com/mixmasti12-create/darkfinmo/actions/runs/51003983661), PR [51004021511](https://github.com/mixmasti12-create/darkfinmo/actions/runs/51004021511).
- #799 search relevance, bounded retrieval and originating-chat report, `7cb378d435871445b65085916725f43b33b32c60`: push [51020162805](https://github.com/mixmasti12-create/darkfinmo/actions/runs/51020162805), PR [51020167367](https://github.com/mixmasti12-create/darkfinmo/actions/runs/51020167367).
- #800 browser model-load/inference cancellation, `06d53a7ebb63e7396f3752ee1b10064cf56dbaa9`: push [51042744362](https://github.com/mixmasti12-create/darkfinmo/actions/runs/51042744362), PR [51042751095](https://github.com/mixmasti12-create/darkfinmo/actions/runs/51042751095).
- #809 free-web-research Stop controls, `5ad6c8d30b942e7130c3af7f573875e5e797fb74`: push [51057502369](https://github.com/mixmasti12-create/darkfinmo/actions/runs/51057502369), browser smoke [51057502376](https://github.com/mixmasti12-create/darkfinmo/actions/runs/51057502376), PR [51057510613](https://github.com/mixmasti12-create/darkfinmo/actions/runs/51057510613).
- #811 neutral model-cancellation UX, current head `8a47c5883fdaa20ff7a7a47992cc930d5addc762`: push [51715754624](https://github.com/mixmasti12-create/darkfinmo/actions/runs/51715754624), PR [51715760391](https://github.com/mixmasti12-create/darkfinmo/actions/runs/51715760391).
- #812 server-side search/page cancellation on client disconnect, `e05978909d8b6585310eff7ec84fc5e7862f532e`: push [51623875233](https://github.com/mixmasti12-create/darkfinmo/actions/runs/51623875233), PR [51623885697](https://github.com/mixmasti12-create/darkfinmo/actions/runs/51623885697).

The #811 source head `a41f26f0d596d269e2aaabad7cc01608842d920d` had failed historical CI (runs 51626446274 and 51626452548) because expected cancellation still populated the Model Centre `lastError`. That head is superseded. Current head `8a47c588...` clears `lastError` for owner cancellation and passed its own push/PR CI and CircleCI. Do not transfer failures or green checks between different SHAs.

### Integration, review and acceptance boundaries
- Dependency chain: #798 → #799 → #809 → #812; separate model path #798 → #800 → #811. These remain open, unmerged feature PRs.
- Review submissions checked for #798, #799, #800, #809, #811 and #812: none recorded. Automated checks are not independent approval.
- PR #808 (this documentation branch) was draft/open at head `0da2d89781c39cf430d945b8293811914313a15a`; its then-current push run [51626215678](https://github.com/mixmasti12-create/darkfinmo/actions/runs/51626215678), PR run [51626221895](https://github.com/mixmasti12-create/darkfinmo/actions/runs/51626221895) and CircleCI passed. This update will create a new head and requires fresh checks.
- PR #664 is closed without merge; it is not an active blocker.
- Main branch protection remains disabled under the current owner instruction. No PR merge is allowed until the governance/release controls and independent-review requirements are verified.
- P0 implementation/automated acceptance has advanced, but the chain is not merged or deployed and real owner-task acceptance is not established. P9 owner sign-in remains the final acceptance phase.
- The product-native scheduler/worker remains uncommissioned. This snapshot grants no authority to activate workers, pollers, recurring jobs or external side effects.

### Master-plan status
The current priority remains P0 answer-first chat/search and cancellation integration. ECAI and P0–P10 remain ahead of the proposed P11 backend Model Centre and P12 provider cutover. No feature PR listed above is deployed. The scheduler's queue, durable adapter, isolation, recovery, independent Risk and commissioning gates must be evaluated separately; no continuous execution claim is justified.

---

## Latest repository and parallel-work verification — 22 December 2026

This update supersedes older PR-head and deployment snapshots further below. The GitHub main branch and production deployment were re-read before this update.

### Main and production

- GitHub `main`: `d7557d94d38cdb83fda96f6808a91577c651ee77`.
- Render `darkfinmo-production`: deployment `dep-dckru6s9v7es739ju7n0` is **live** on that exact main SHA. The service tracks `main`, with auto-deploy after checks pass.
- Main DarkFinMo CI [50931125024](https://github.com/mixmasti12-create/darkfinmo/actions/runs/50931125024), GitLab mirror [50931125050](https://github.com/mixmasti12-create/darkfinmo/actions/runs/50931125050), and CircleCI `ci/circleci: verify` passed.
- No feature PR below is deployed. No production Neon migration, object-storage bucket/write path, scheduler worker, queue poller, recurring timer, recovery executor or autonomy-level change was activated.

### Exact-head PR snapshot

| PR | Current head and dependency | Exact-head checks / state |
|---|---|---|
| [#798 — isolate Agent OS publisher](https://github.com/mixmasti12-create/darkfinmo/pull/798) | `4129541e57b3b38a7d114922858dcbad8d3ef17c`, based on current main | Push and PR DarkFinMo CI plus CircleCI passed. The PR validation job is read-only; the write-capable publisher is restricted to pushes to main. No independent review is recorded. |
| [#799 — search relevance and bounded source retrieval](https://github.com/mixmasti12-create/darkfinmo/pull/799) | `7cb378d435871445b65085916725f43b33b32c60`, stacked on #798 | Push and PR DarkFinMo CI plus CircleCI passed. Relevance filtering is lexical screening, not semantic/factual verification. |
| [#800 — browser-model load and inference cancellation](https://github.com/mixmasti12-create/darkfinmo/pull/800) | `06d53a7ebb63e7396f3752ee1b10064cf56dbaa9`, stacked on #798 | Push and PR DarkFinMo CI plus CircleCI passed, including queued-inference cancellation coverage. No independent review is recorded. |
| [#801 — PostgreSQL durable scheduler adapter](https://github.com/mixmasti12-create/darkfinmo/pull/801) | `95719f1d41b242f3f49d4056516a94782db95681`, stacked on #798 | Parent of #803 and #805. Isolated database conformance does not establish production Neon acceptance. Migration-role and actual connection-principal alignment must be rehearsed on an isolated branch; no production migration is permitted. |
| [#803 — Neon object-storage adapter](https://github.com/mixmasti12-create/darkfinmo/pull/803) | `1a23c37df7a2c3278f8305a04b29c49e81450bec`, stacked on #801 | Parent of #806 and #810. Caller-supplied `private` metadata is not proof of actual bucket privacy; the canonical database evidence receipt must authorize object references. No production bucket or writes are active. |
| [#805 — Risk Auditor task provenance](https://github.com/mixmasti12-create/darkfinmo/pull/805) | `e92181644d82a045035b31b6221e1f61435a38ac`, stacked on #801 | Push and PR DarkFinMo CI, PostgreSQL 18 conformance, browser smoke and CircleCI passed. Caller-selected worker labels do not prove distinct authenticated runtime principals; spoof/replay controls and independent review remain mandatory. No review submission is recorded. |
| [#810 — reject oversized artifact text before allocation](https://github.com/mixmasti12-create/darkfinmo/pull/810) | `f3f3f7d2864f4f21ef75369bd958f6ef8d0688bd`, stacked on #803 | Push and PR DarkFinMo CI plus CircleCI passed. No review submission is recorded. Its parent storage integration and production commissioning gates remain open. |
| [#806 — read-only S4 recovery assessment](https://github.com/mixmasti12-create/darkfinmo/pull/806) | `e62812e128502aac92de715e7493ac8fe9bf161d`, stacked on #803 | Parent of #807. Treat it as unmerged; its S4 path is read-only until database-backed recovery, telemetry, fault injection and review are accepted. |
| [#807 — Linux scheduler OS sandbox](https://github.com/mixmasti12-create/darkfinmo/pull/807) | `07997cc61be4b588bf28909f0332b23a430f6237`, stacked on #806 | Draft; push/PR Linux qualification, DarkFinMo CI, browser smoke, PostgreSQL conformance and CircleCI passed. GitHub-runner qualification is not Render-host qualification; artifact/evidence-writer integration, independent security review and commissioning remain separate gates. |
| [#808 — integrated master execution plan](https://github.com/mixmasti12-create/darkfinmo/pull/808) | Documentation-only draft based on main | Earlier head `46d10ebfd5570e41332030ab3788affd92907393` passed push/PR CI and CircleCI. Subsequent roadmap, recovery and continuation-checkpoint reconciliations are being validated on the latest documentation tip; no independent review is recorded. |
| [#809 — Free Web Research stop controls](https://github.com/mixmasti12-create/darkfinmo/pull/809) | `5ad6c8d30b942e7130c3af7f573875e5e797fb74`, stacked on #799 | Ready for review. Exact-head push DarkFinMo CI [51057502369](https://github.com/mixmasti12-create/darkfinmo/actions/runs/51057502369), PR DarkFinMo CI [51057510613](https://github.com/mixmasti12-create/darkfinmo/actions/runs/51057510613), browser smoke [51057502376](https://github.com/mixmasti12-create/darkfinmo/actions/runs/51057502376), and CircleCI all passed. Browser log confirms both stop-search and stop-recovery regressions passed, including suppression of late responses. Stop actions now use form-submit handlers rather than the affected standalone React click handler. Independent review remains outstanding; rebase after #799 integrates. No merge or deployment. |

### Review and dependency rules

- The checked review lists for #798, #800, #805, #808 and #810 contain no submitted reviews. Green CI is not independent security/governance approval.
- Merge only in dependency order, after the required independent reviews and refreshed checks on the final head. Do not merge child PRs ahead of their parent base.
- Preserve all separate Node Agent OS, Browser Agent OS and Entity Core identities, private workspaces, stores and permission boundaries.
- Owner sign-in and final owner-operated acceptance remain the last phase. No production activation is implied by these test results.

---

## Exact-head continuation and scheduler review — 22 December 2026

- **PR #800 — browser model cancellation:** current head `06d53a7ebb63e7396f3752ee1b10064cf56dbaa9` passed DarkFinMo CI on push and pull request plus CircleCI. This includes the queued-inference cancellation regression. It remains unmerged pending independent review.
- **PR #809 — Free Web Research stop controls:** current code head `85bb04727adb72c4b1d8bb10c38e8bb30479dac6` includes stop controls, unmount cleanup, request identity tracking, and success-path guards that reject late successful search/page responses after cancellation or supersession. Earlier exact heads exposed the stale-success race in browser CI and are superseded. Fresh push/PR CI and browser smoke are running; the current head is not yet accepted. #809 remains stacked on #799 and must be rebased after #799 integrates.
- **PR #801 — S2 durable scheduler:** focused review confirms each adapter call group is executed on one pooled PostgreSQL client within an explicit `SERIALIZABLE` BEGIN/COMMIT or ROLLBACK. An integration mismatch remains: migration 0024 creates a `NOLOGIN` service role and grants SET-only membership to `neondb_owner`, while the TypeScript pool contract describes a restricted login granted that role. The actual production connection principal and authorized membership must be reconciled and rehearsed on an isolated Neon branch; no production migration is permitted.
- **PR #803 — S3 artifact storage:** object write/readback integrity is bounded, but `bucketAccessLevel: "private"` is only a caller attestation, not proof of actual bucket privacy. Object Storage and PostgreSQL do not share a transaction; only the later canonical evidence-row commit can authorize refs. Branch-scoped storage credentials remain server-only. No production bucket/object/write path is enabled.
- **PR #805 — Risk provenance:** caller-supplied worker labels are distinct strings, not authenticated independent worker principals. Trusted runtime identity binding plus spoof/replay testing and independent review remain mandatory.
- All scheduler work remains unmerged and uncommissioned. No production migration, bucket, worker, poller, timer, recovery executor, or autonomy activation was performed.

---

# DarkFinMo Master Execution Plan — Backend-First Entity Core

**Plan version:** 2.0  
**Date:** 22 December 2026  
**Repository:** `mixmasti12-create/darkfinmo`  
**Product boundary:** the existing DarkFinMo website only  
**Primary product:** Entity Core — the owner's central intelligence, command and governance surface  
**Status:** authoritative integrated execution plan proposed for review; implementation status must be revalidated against GitHub `main`, exact-head checks and production evidence at every continuation.

> **Supersession rule:** This document unifies and supersedes conflicting execution-order statements in earlier Entity Core plans. It does not erase accepted implementation, historical evidence, the Digital Workforce Charter, the Business Capability Layer, or the independent acceptance requirements. Older documents remain useful as detailed evidence registers, but this is the single current plan for priority, dependencies and completion.

---

## 1. Executive decision

DarkFinMo's target architecture is a **backend-first Model Centre**, but its implementation is deliberately deferred until the currently active chat/search, CI, scheduler, storage, Risk-provenance, recovery and sandbox work is completed and verified. Model discovery, approved artifact download, integrity verification, loading, unloading, resource management, inference queuing and model health will ultimately be owned by a controlled backend model runtime. Entity Core and the Universal Agent Runtime will request model work through one governed interface. Browser clients will send tasks and receive streamed or completed results; they will not be required to download or host large model weights for the primary website workflow. This is an approved future direction, not the next implementation priority.

This is **not** a decision to load a large model inside the existing Render web service. The verified production service is on Render's Free plan and remains the website/control plane. Model weights and inference must run in a separately managed, resource-qualified runtime with a private, authenticated connection to the application. The current Node Agent OS local Ollama/llama.cpp integration is a starting implementation to extend, not proof that a remote backend connection or production model host already exists.

The existing browser WebLLM provider remains available during migration as a bounded, explicitly selected compatibility/optional local provider. Do not remove it or silently switch providers until the backend path has passed the acceptance gates in this plan. The optional Android/phone-local route remains an explicitly paired edge option, not a prerequisite for using the website and not a separate Entity Core product.

**Target topology:**
- Render hosts the existing DarkFinMo website, authenticated API/control plane and owner-facing Entity Core UI.
- Entity Core owns intent, objectives, organizational context, planning, permissions, employee assignment, owner approvals and final communication.
- Universal Agent Runtime owns task lifecycle, execution coordination, capability authorization, task budgets, cancellation, checkpoints, evidence references and receipts.
- Backend Model Centre owns approved model registry, model artifact lifecycle, runtime loading, model health, queues, inference limits, usage accounting and provider selection enforcement.
- A private model execution host runs the selected local/open model runtime (initial supported adapters: Ollama and llama.cpp; other open runtimes only after equivalent conformance).
- Node Agent OS, Browser Agent OS and Entity Core keep separate authoritative task/evidence stores, identities, permissions and private-memory boundaries. Shared model infrastructure does not mean shared employee memory or merged ledgers.
- Neon/PostgreSQL and object storage persist canonical task/evidence metadata and permitted deliverables. Model weights are not placed in the task ledger or treated as ordinary deliverable objects.

## 2. Product north star and permanent decisions

DarkFinMo is one governed, adaptive AI organization inside one existing website: **Digital Workforce → Autonomous Departments → Governed AI Organization**. Entity Core is not a standalone chatbot, a set of six persona bots, a new mobile app or a group of disconnected dashboards.

The owner communicates objectives through Entity Core. Entity Core understands the request, plans work, chooses the right permanent employee or bounded temporary specialist, checks permission, invokes tools and models, verifies outputs, records evidence, and delivers the useful answer in the originating chat. The owner retains ultimate authority.

The six permanent employees remain:
1. **Commander** — interprets objectives, plans and assigns work, coordinates dependencies, owns parent-task closeout and presents the result.
2. **Data Scout** — discovers and captures evidence, preserves source identity and timestamps, identifies gaps and distinguishes retrieved from verified claims.
3. **Quant Strategist** — performs reproducible calculations, modelling, sensitivity and scenarios; makes assumptions and uncertainty explicit.
4. **Risk Auditor** — independently checks evidence integrity, calculations, permissions, deliverables and policy; can reject or veto. It must not verify its own work.
5. **UX Intelligence** — checks that the deliverable answers the owner's question and is understandable, complete, relevant and accessible; it does not certify factual truth.
6. **Evolution Agent** — analyses outcomes and failures, researches improvements, proposes tests and measures results. It remains advisory and cannot grant itself permissions or activate production changes.

Every employee retains a stable role identity, mandate, private memory, workspace, skills, tools, model policy, permission ceiling, task/execution history, checkpoints and evaluation history. A shared inference runtime may serve several employees, but each invocation must retain employee, account, task, run, step, provider and model provenance.

Entity Core may create a temporary specialist only when the planner identifies a real capability gap. It must be instantiated from a reviewed template with an exact mandate, permitted skills/tools, scoped model policy, isolated task memory/workspace, supervisor, independent reviewer, budget, timeout, delegation-depth cap and expiry. Temporary specialists cannot impersonate permanent employees, self-expand authority or spawn an unbounded tree.

Finance is the first proving domain, not the permanent boundary. The same governed architecture must support public research, documents, software review, operations and other justified capability areas without creating separate apps or permission shortcuts.

**Foundational ethic:** kindness and equal dignity are operating requirements, not decorative tone. Apply consistent standards fairly without stereotyping; evaluate through policy reviews and representative tests. No synthetic test or model output proves fairness. Honest uncertainty, accountability, evidence and boundaries remain mandatory.

## 3. Architecture to preserve and clarify

### 3.1 Control plane and execution plane

**Control plane**
- Existing DarkFinMo website and authenticated API.
- Entity Core owner command surface, chat, organizational context, approvals and status projections.
- Universal Agent Runtime orchestration contracts.
- Employee registry, capability registry and Business Capability Layer.
- Policy, permission, consent, quotas, stop/pause and audit controls.

**Execution plane**
- Backend Model Centre and private model runtime.
- Node Agent OS and its tools/workspace.
- Browser Agent OS and its browser-specific tools/workspace.
- Entity Core task-scoped execution adapters and its own records.
- Sandboxed capability processes and approved external read adapters.

The control plane must never treat a model response as proof that a tool ran. A model proposes or structures work; authorized executors perform it; deterministic or independent verifiers inspect the result.

### 3.2 Model Centre as a governed backend service

One provider-neutral Model Centre contract will be used by Entity Core and the approved runtime adapters. The service owns the model lifecycle, not employee identity or task authority.

Required capabilities:
- **Registry:** approved model ID, version/revision, runtime/adapter, architecture, quantization, context limit, artifact manifest, exact sizes and digests, license/source, suitability labels, minimum memory/compute profile, known limitations and approval state.
- **Artifact manager:** explicit approved-catalogue download, bounded streaming, cancellation, redirect/domain restrictions, safe path handling, exact byte-size and digest validation, staged/atomic activation, quarantine on mismatch, cache inventory and owner-approved deletion. No arbitrary URL downloads or unverified weights.
- **Lifecycle manager:** states such as absent, queued, downloading, validating, staged, loading, ready, unloading, failed and quarantined; idempotent requests; single-flight loading; per-model locks/refcounts; explicit unload and cleanup.
- **Runtime adapters:** first Ollama and llama.cpp, behind a narrow internal interface. Provider-specific payloads and metrics stay inside adapters.
- **Inference scheduler:** bounded queue, per-task deadline, cancellation, priority/fairness, maximum concurrency, token/context/output limits, memory budgets, backpressure and explicit overload responses. Concurrent employees may reuse an approved loaded model without sharing prompts, memory or authority.
- **Health and observability:** readiness versus liveness, model loaded identity, runtime version, queue depth, load/inference latency, token usage, memory/VRAM where measurable, failures, cache status and last health check. Unknown metrics must remain unknown, not guessed.
- **Routing:** task-type and complexity policy, role assignment, model availability, local-resource suitability and measured benchmark evidence. Preserve a provider-neutral contract so the model can change without rewriting employee logic.
- **Attestation:** record actual runtime/provider, approved model identity, artifact digest/revision, load state, runtime version and invocation correlation. A selected model name is not proof that the model is loaded.
- **Lifecycle control:** explicit owner-visible load/unload/status and cancellation controls. Model downloads and heavyweight model loads do not start merely because the website opens or a task is composed.

### 3.3 Model host placement — explicit safety decision

Do not run large model weights or inference inside the current Render Free web-service process or its ephemeral application filesystem. Keep Render as the light web/control plane.

The private backend runtime must be placed on an independently resource-qualified host. The first implementation should extend the existing Node Agent OS Model Centre and support a user-controlled/local open-source runtime. A deployment option is not accepted until it proves:
- enough RAM/VRAM and persistent model storage for the selected model and workload;
- private reachability from the application with authenticated service identity;
- no public model-management or inference listener;
- bounded access, quotas and concurrency;
- health, restart and cancellation behaviour;
- secure model artifact retention and integrity;
- measurable cost/usage and no surprise paid fallback.

If a model host cannot be made securely reachable without opening a public listener or weakening current loopback restrictions, keep the backend provider unavailable and report that state. Do not quietly route requests to arbitrary LAN hosts, a cloud inference API, a user's phone or a paid provider. A deliberate private connector/tunnel or same-host private network may be evaluated, but it must be independently authenticated, least-privilege, revocable and reviewed. Never reinterpret 127.0.0.1 on the Render server as the owner's device.

### 3.4 Provider migration policy

- **Target primary:** backend-managed local/open model runtime.
- **Transition provider:** existing browser WebLLM, retained until backend parity and acceptance are proven.
- **Optional edge provider:** explicitly paired phone-local runtime, never required for website access.
- **Deterministic execution:** preferred for arithmetic, schema checks, parsing, transformations and other tasks where an LLM is unnecessary.
- **Paid/cloud inference:** disabled by default; no automatic fallback, hidden subscription or key requirement.

No silent fallback between providers. If the selected runtime is unavailable, return a useful, truthful degraded response, deterministic partial result where safe, or a clear blocked state. Any provider change must be authorized by policy and recorded in the invocation receipt.

## 4. Canonical task and evidence lifecycle

Preserve the canonical lifecycle:

`Message → Intent → Task → Plan → Permission Check → Model/Tool Route → Execution → Evidence → Independent Verification → Chat Deliverable → Outcome Review`

Every task has an owner/account scope, originating conversation/turn, objective, acceptance criteria, assigned role(s), capability/tool list, model policy, dependency graph, budgets, deadline, cancellation state, task/run/step identifiers and terminal state.

Required states remain: created, planned, running, waiting, blocked, completed, failed and cancelled. Completion requires the exact deliverable and required evidence/verifier receipts; no UI status or model statement is sufficient.

Every model call is bound to the exact authenticated account, employee identity, canonical task, execution run, step, authorized capability, selected provider/model and active permission snapshot. Authorization is rechecked at call time, including streaming continuation. Cancellation reaches both model load/inference and tool/page retrieval; a cancelled operation must not be converted into a normal provider failure or successful fallback.

The model runtime is an untrusted computation component. It must not receive broader secrets, private memory or tool authority than its task requires. It may return structured proposals; only the Universal Agent Runtime's separately authorized executor may invoke a capability.

Evidence distinguishes:
- source discovery time, page retrieval time, publication time and event time;
- model artifact identity, runtime load attestation and invocation time;
- raw/normalized result, exact digest and storage reference;
- deterministic calculation inputs, outputs and reproducibility metadata;
- Risk Auditor's exact review task, worker identity, source evidence set and review result;
- final chat answer and its originating conversation/task reference.

Integrity is not factual truth. A hash, source receipt or Risk receipt alone does not prove publisher authenticity, independent sources, claim truth, content reuse rights, investment merit or model quality.

## 5. Data, identity and storage boundaries

Keep these stores independent:
- **Entity Core:** owner/account-scoped chat, canonical organization/task projections and Entity Core's own execution/evidence records.
- **Node Agent OS:** its own worker identity, private workspace/memory, tool invocations, task/evidence ledger and local model receipts.
- **Browser Agent OS:** its own browser identity, IndexedDB/private workspace, browser-specific task and evidence records.
- **Model Runtime:** model registry/cache/health and bounded operational telemetry; it is not a shared employee-memory store.
- **Neon/PostgreSQL and object storage:** canonical owner-scoped scheduler metadata, task state, events, checkpoints, leases/fencing, idempotency and approved deliverable/evidence metadata/objects.

Cross-runtime views are read-only projections with explicit references and timestamps. Do not merge ledgers, pool private memories, accept one runtime's identifier as another runtime's identity, or allow a model-host service to read unrelated account records. Store model weights in a dedicated approved model artifact/cache path, not the canonical task/evidence bucket.

Any object-store write must be safely bound to the canonical task/evidence transaction or have an explicit two-stage commit/reconciliation protocol. An object reference is not visible as committed evidence until the owner-scoped ledger authorizes it.

## 6. Security, privacy and authority

Non-negotiable controls:
- authenticated service-to-service identity between control plane and model host; no unauthenticated public inference endpoint;
- least-privilege per-service and per-employee permissions; model runtime has no general repository, production, shell, account or secret-management authority;
- account/task/run/step scoping and privacy class checked on every call;
- strict input/output size, context, token, concurrency, time, memory and disk budgets;
- approved model catalogue and pinned artifact digests; license/terms review before enabling a model;
- no arbitrary code execution through model output, no unrestricted shell, no arbitrary model host, no arbitrary download URL;
- secrets are excluded from prompts unless explicitly required and authorized; never store credentials in model prompts, task records, artifacts or logs;
- request, cancel, timeout, unload, restart and host loss must fail closed;
- diagnostic views expose metadata and safe error summaries, not private prompts, raw memory or secrets;
- independent Risk Auditor review of required deliverables; reviewer principal identity must be server-authenticated, not a caller-supplied label;
- security, credentials, permission changes, external communication, production deployments, destructive operations and high-impact financial/legal decisions remain owner-approval gated.

**Real-money trading, broker execution and paper-trading workflows remain prohibited.** No self-granted permission, self-approval, unbounded specialist spawning, autonomous paid spend or production change.

## 7. Integrated execution phases

Phases are acceptance gates, not dates. The pre-existing DarkFinMo roadmap is completed first. The new backend-first Model Centre initiative is explicitly a later enhancement and does not displace existing roadmap work.

### P0 — Owner-visible correctness and current release hygiene

Keep the immediate product problem first: a normal search/research question must return its useful answer in the same Entity Core conversation.

Work:
- trace chat submission through intent, capability, task, research, model, normalization, persistence, streaming and transcript rendering;
- maintain one canonical chat-result contract: direct answer, deliverable, source links/timestamps, verification status, uncertainty, failure reason and inspectable task reference;
- correct relevance screening, bounded parallel retrieval, response limits, cancellation and partial/zero-result handling;
- preserve same-turn correlation, streaming, retry, reload and out-of-order-event protection;
- retain clear owner controls to stop model loading and cancel buffered/streaming inference while the browser provider exists;
- simplify the existing website UI: remove redundant buttons, duplicate status panels and unnecessary model controls; keep essential task/owner controls and useful results in the existing chat;
- test successful, partial, zero-result, malformed-source, timeout, unavailable-model, cancellation, retry, reload and account/turn mismatch cases.

Acceptance: a real user-level browser test enters a normal research query and the useful answer appears in the correct conversation. Source evidence and limitations are inspectable. No internal status dump or generic card replaces the answer.

### P1 — Complete the existing in-flight implementation queue

**This is the immediate engineering priority.** Complete the established implementation work before starting the new backend Model Centre migration.

1. **PR #798 — CI/release-safety base:** independent workflow/security review of pull-request read-only validation and main-only publisher separation; exact-head GitHub Actions and CircleCI checks; safe integration.
2. **PR #799 — chat/search quality:** after #798, validate relevance screening, bounded parallel source retrieval, cancellation, warnings, partial/zero results and same-turn answer delivery.
   - **PR #809 — Free Web Research stop controls:** a follow-on stacked on #799. Current exact head `bd22a8d8e2b94d747560116109e9b548a2fdd690` passes DarkFinMo CI push + PR and CircleCI. It adds explicit search/page-recovery cancellation, unmount cleanup and stale-request guards; it still requires independent review and must be retargeted/rebased after #799 merges.
3. **PR #800 — current browser-model reliability:** after #798, validate owner-visible stop-load plus task cancellation of streaming and non-streaming WebLLM inference. Current exact head `06d53a7ebb63e7396f3752ee1b10064cf56dbaa9` passes DarkFinMo CI push + PR and CircleCI; it also adds the queued-inference cancellation regression. This protects the currently deployed provider while it remains in use; it is not the backend migration.
4. **PR #801 — durable scheduler S2:** after #798, validate PostgreSQL adapter, owner scoping, serializable transaction, leases/fencing, idempotency, cancellation/control epochs, checkpoints and disposable PostgreSQL 18 conformance.
5. **PRs #803 and #805 — storage and Risk provenance:** after #801, validate bounded Neon object storage and persisted independent Risk Auditor task provenance. Close private bucket-policy, atomic ledger binding/reconciliation and authenticated distinct reviewer-identity gaps.
6. **PR #806 — S4 recovery assessment:** after #803, validate owner-scoped read-only recovery classification and privacy-safe bounded summaries. This is assessment only; it must not claim/requeue or execute recovery.
7. **PR #807 — S3 Linux sandbox:** clean successor to draft #780, stacked on the clean S2–S4 chain. Validate Bubblewrap namespaces, per-task cgroup controls, seccomp hardening, secret/filesystem/network denial, cancellation/deadline termination, resource fault injection and bounded redacted artifact/digest handoff. Independent security review and actual target-host qualification remain mandatory.
8. **Legacy branch hygiene:** #807 replaces #780; #803 replaces #786; #805 replaces #796; #806 replaces the older S4 path. Preserve superseded branches for audit and close them only after each clean successor's exact-head validation and review. Keep #476 branding outside this critical path; do not merge it unchanged if it can roll back current artwork.
9. **PR #808 — this integrated documentation plan:** keep separate from application delivery. It does not block the engineering queue and must not be used to prioritize the backend migration. Merge documentation only when its own checks/review are complete and without interrupting P1 implementation.

Dependencies are explicit: #798 is the parent; #799, #800 and #801 depend on #798; #809 is a follow-on to #799; #803 and #805 depend on #801; #806 follows #803; #807 follows the clean S2/storage/S4 chain. Rebase each child onto the actual current main after parent integration and rerun all exact-head checks. Green checks on a previous SHA do not validate a rebased head.

**P1 acceptance:**
- the above implementation queue is integrated or explicitly closed/superseded with clean successors verified;
- exact-head GitHub Actions and CircleCI pass, and independent reviews are recorded for CI/security, database, storage, Risk identity and sandbox boundaries;
- current chat/search browser acceptance and current provider cancellation/reliability tests pass;
- S2/S3/S4 proposals are validated to their documented scope, with no production migration, worker, poller, recurring timer or recovery executor activated by a PR;
- post-merge checks pass and Render production is verified on the resulting exact main SHA.

### P2 — Provider-independent, free-first research and information access

Continue the existing research plan before any model-host redesign:
- audit existing search, page-reading, source-capture and research adapters; repair/reuse them before adding providers;
- maintain a provider-neutral registry for public discovery and retrieval, including permitted public pages, official issuer/regulator/government sites, RSS/Atom feeds, public repositories and no-key public data where lawful;
- prefer primary sources and use multiple independent sources when a claim needs corroboration;
- preserve discovery time, retrieval time, publication time, event time and validation time separately; never invent missing dates;
- keep provider health, last success, request budgets, source coverage, rate limits and transparent fallback order;
- impose URL/domain/protocol, response-size, timeout, parsing and retry/backoff limits; retain retrieval timestamps when caching;
- respect robots/access restrictions, authentication, terms, rate limits, copyright and source-reuse rights. Public accessibility does not grant redistribution rights;
- label retrieved leads separately from verified claims, and preserve missing/conflicting evidence in final chat outputs;
- use the existing Public Practitioner Research and Safe Benchmarking Protocol for research into public documentation, videos, public developer discussions and open-source methods; verify against primary sources, do not copy code, probe protected services or bypass access controls, and turn findings into controlled experiments.

Acceptance: a public research question returns a useful chat deliverable using permitted free/public sources without a mandatory paid key; source timestamps, provenance, gaps and provider failures survive into the answer.

### P3 — Entity Core intelligence and Universal Agent Runtime orchestration

- keep one canonical task lifecycle; do not add a second orchestration loop inside the chat component;
- improve intent classification for simple answers, public research, multi-source investigation, calculations, documents, code/repository review and approval-required workflows;
- plan against objectives, acceptance criteria, deliverables, evidence, tool/model policies, assigned employees, dependencies, budget, deadlines and stop conditions;
- resolve typed Business Capability Layer contracts rather than relying on brittle keyword-only routing;
- run independent steps concurrently only where dependencies and permissions allow; bound concurrency, wall time, active time, tokens, memory and external requests;
- stream meaningful short progress into the same originating chat turn; publish only complete, verified deliverables;
- preserve task/run/step identity, idempotency, checkpoints, cancellation, retry, pause and recovery;
- require read-back and independent/deterministic verification for consequential outputs; Risk Auditor remains independent of the employee under review.

Acceptance: one multi-step Finance & News task and one non-finance task use the same governed lifecycle and answer contract; missing capabilities fail truthfully without permission bypass or fabricated tool access.

### P4 — Dynamic specialist employee factory

- retain the six permanent employees; create temporary specialists only for a demonstrated capability gap;
- instantiate only from reviewed templates, never an arbitrary unrestricted prompt;
- bind every specialist to a unique execution identity, precise task mandate, approved tools/skills/model policy, private task-scoped workspace/memory, parent, supervisor, independent reviewer, resource/time limits and expiry;
- enforce least privilege, maximum concurrency, delegation-depth limits and non-recursive creation rules;
- prevent impersonation of canonical roles, memory leakage, authority escalation and self-promotion to permanent status;
- archive/expire temporary specialists and promote reusable templates only through Evolution proposal, tests and owner-controlled review.

Acceptance: one real non-finance task creates one bounded specialist, completes with permitted tools and evidence, receives independent review, and expires/archives correctly. Attempts to exceed mandate or spawn unbounded children fail closed.

### P5 — Six permanent employees: real operational acceptance

Every role must be assessed by exact role × task type × runtime × model profile × source class. A role manifest, persona, tool list or synthetic test alone is not operational acceptance.

- **Commander:** objective interpretation, decomposition, assignment, dependency coordination, progress, closeout and owner-facing delivery.
- **Data Scout:** source discovery/capture, provenance, time semantics, source limitations and evidence-gap reporting.
- **Quant Strategist:** reproducible deterministic calculations, assumptions, sensitivity, scenario range and uncertainty; no unsupported forecasts.
- **Risk Auditor:** separate authenticated execution identity, exact task/deliverable/evidence binding, review result, veto and unresolved claims.
- **UX Intelligence:** relevance, clarity, completeness, accessibility and review of the exact final deliverable; not factual truth certification.
- **Evolution Agent:** post-task diagnosis, evidence-linked proposals, independent review and settled outcome measurement; it cannot self-authorize tools or production changes.

Acceptance: each in-scope role executes a real bounded task, persists deliverable and evidence, has independent/deterministic verification, reports uncertainty, and can be inspected through Entity Core. Synthetic cohorts and owner-run work stay separate.

### P6 — Existing local-first model and deterministic capability maturity

This phase completes the current model strategy; it does not start the new backend migration.

- keep the current explicitly selected Browser WebLLM provider functional and safely cancellable while the current roadmap relies on it;
- complete model artifact identity, pinned manifests, byte/hash verification, device preflight, safe cache ownership, explicit user load/unload, worker isolation and Android/WebGPU qualification where required;
- retain the optional paired phone-local provider only as an edge option; do not make Termux, Device Runner or a separate app mandatory for the website;
- use deterministic local code for arithmetic, parsing, schema checks, transformations and other suitable workloads;
- retain provider-neutral employee/model assignment contracts and record exact provider/runtime/model identity per invocation;
- measure actual usage, limits, latency, download size and resource impact; clearly mark metrics the runtime cannot measure;
- keep paid APIs, paid models, hidden cloud fallback, mandatory API keys and paid upgrades disabled by default.

Acceptance: existing in-scope work operates reliably on its accepted current provider or deterministic capability, no silent provider switch occurs, and users receive transparent model/resource limitations. No backend migration is started in this phase.

### P7 — Evolution as a governed improvement process

- capture completed outcomes, failed steps, corrections and review findings with runtime-specific provenance;
- distinguish observation, hypothesis, proposal, approved experiment and measured result;
- create proposals with supporting evidence, expected effect, risk, test plan, rollback and resource/cost impact;
- run offline or isolated tests against a documented baseline;
- require independent review and owner approval for impactful changes;
- never let Evolution change permissions, Risk policy, production code, model weights, credentials or deployed configuration itself.

Acceptance: at least one improvement proposal is evaluated against a settled independent outcome cohort, with before/after evidence. A synthetic benchmark pass alone is not measured learning.

### P8 — Persistence, reliability, security, observability and recovery completion

Build on the P1 scheduler/storage/sandbox PRs and close their residual acceptance gaps:
- perform isolated current-schema Neon rehearsal; confirm database-enforced transaction boundaries, owner scoping, idempotency races, fencing, control/cancellation epochs, checkpoint consistency and safe counters;
- authenticate worker identities in a server-owned registry; reject caller-supplied worker labels as trusted identity; exercise spoof/replay and same-worker Risk attempts;
- validate private object-store policy and atomic evidence-ledger binding or explicit two-stage commit/reconciliation; keep model weights separate from deliverable/evidence storage;
- qualify the actual target execution host for Bubblewrap, namespaces, per-task cgroups, memory/swap/PID/CPU limits, seccomp, filesystem/network/secret denial and hard cancellation. CI-host success is not production-host qualification;
- test browser reload, worker/process termination, host/power loss, disk pressure, queue overload, stale locks, model/source outage, OOM, GPU unavailable and interrupted artifact downloads;
- verify encrypted export, offsite backup, cross-device restore and a real restore exercise;
- add privacy-safe metadata diagnostics and end-to-end trace correlation across parent/child tasks, tools, model calls, evidence, Risk receipts and final chat;
- enforce main branch protection, required status checks, independent code/security review, license/secret/dependency policy and rollback readiness;
- keep hosted workers, recurring jobs, background Android work and recovery executors disabled until explicit identity, consent, quota, stop/pause, monitoring, recovery and commissioning gates are accepted.

Acceptance: fault injection and restore exercises pass on the appropriate production-like host; no unauthorized action occurs; logs do not expose secrets/private prompts; branch protection is enforced. L3/L4 are still not commissioned by these tests.

### P9 — Finance-first proving mission and domain generalization

Finance is the first proving domain, not permission to trade.
- complete a bounded Finance & News workflow with current primary sources, timestamp semantics, evidence gaps and independent claim/source review;
- verify company/instrument identification and filing/source provenance; make market-data availability explicit;
- keep Quant results reproducible, assumption-bound and uncertainty-aware; no broker, order or paper-trading workflow;
- ensure Risk identifies unsupported facts, stale/conflicting evidence and integrity limitations;
- have UX verify that the final deliverable answers the owner's original question;
- publish through Commander only after required Risk/verifier gates; run Evolution as a separate terminal review;
- use the same Entity Core lifecycle, chat result contract and BCL to prove at least one non-finance domain (for example public research, document analysis or software inspection) with a bounded temporary specialist where needed.

Acceptance: a real bounded finance task and a real non-finance task produce useful chat deliverables with task lineage, exact evidence, independent verification and limitation records.

### P10 — Existing-roadmap final owner verification

This completes the pre-existing plan before the new model-host architecture is started. One owner-operated session on the existing website must:
1. sign in and confirm the correct account/session;
2. run the accepted current-provider Finance & News workflow through Entity Core;
3. inspect Commander, Data Scout, Quant, independent Risk and UX task lineage, evidence and final delivery;
4. trigger Evolution only after terminal task completion and inspect its separate proposal/review;
5. reload the site and verify the permitted result/evidence remains available;
6. run one non-finance task with a bounded temporary specialist and verify expiry;
7. verify pause/stop, cancellation, retry and available recovery behaviour;
8. record actual owner feedback and defects; do not claim acceptance without explicit owner confirmation.

The owner remains final authority. This phase does not imply L3/L4 activation, recurring departments, external side effects, paid spend, production changes or trading.

**Gate:** P0–P10 form the previously running DarkFinMo roadmap. They must be completed and accepted before P11 starts. This ordering is the user's explicit priority decision.

### P11 — Later architecture evolution: backend-first Model Centre

Only after P0–P10 are complete and verified does this new initiative begin. This is the user's new model-loading architecture, not an in-flight priority.

- define the provider-neutral backend Model Centre API and typed request/response/error contracts;
- create an approved model registry containing revision, license, quantization, context, capability profile, minimum RAM/VRAM, artifact size/digests and limitations;
- implement bounded model artifact download, exact integrity validation, quarantine, staging, persistent cache, load/unload, lifecycle states, single-flight locks, health and resource governance;
- extend existing Node Agent OS Ollama/llama.cpp support behind a private authenticated least-privilege service boundary; never weaken current loopback-only protections or expose an unauthenticated public endpoint;
- keep Render as the existing website/control plane, not the host for weights or inference. Qualify a separate private model runtime with persistent storage, RAM/VRAM, usage/cost limits, private reachability, restart and cancellation behaviour;
- implement centralized inference queues, bounded concurrency, priority/fairness, deadlines, token/context limits, cancellation, memory budgets, backpressure and overload responses;
- retain separate employee identity, role memory, private workspace, tool authority and store; shared inference does not merge employee context or ledgers;
- attest exact loaded runtime/model/artifact digest and bind each call to account, employee, task, run, step, authorization snapshot and usage receipt;
- preserve no-paid/no-cloud fallback by default and clear degraded mode when the private model host is unavailable;
- keep Browser WebLLM and the optional phone-local provider available during migration; no premature removal.

Acceptance: browser reload does not reload weights; multiple employees can safely share one loaded model while retaining separate task contexts; corrupt/unapproved artifacts cannot load; cancellation, restart, memory pressure and host outage behave predictably; private connectivity and actual host capacity are independently qualified.

### P12 — Backend provider cutover and final backend owner verification

Only after P11 host, service identity, security, resource and multi-role gates pass:
- route Entity Core and all accepted employees through the backend Model Centre by default;
- require actual load attestation, task-scoped authorization and independent Risk lineage for every invocation;
- keep Browser WebLLM as an explicit fallback/optional path only when policy permits; never silently switch provider;
- verify backend failure produces transparent degraded/blocked output, never paid cloud fallback;
- repeat the owner-operated end-to-end Finance & News and non-finance acceptance on the backend provider;
- test browser reload, task cancellation, streaming, host outage/restart, account isolation, model unload and recovery;
- remove or deprecate Browser WebLLM as the default only after owner acceptance and documented rollback readiness; do not remove the optional path without evidence it is no longer needed.

Acceptance: the owner explicitly accepts backend inference in the existing DarkFinMo website. This does not automatically commission L3/L4 departments or authorize production side effects. Those remain separate governance decisions.

## 8. Parallel workstreams and integration order

Parallelism is allowed only among work that belongs to the **existing P0–P10 roadmap** and has stable contracts/file ownership. The backend Model Centre workstream is P11 and is explicitly deferred until all existing milestones pass.

| Workstream | Scope | Dependency / sequence |
|---|---|---|
| A — Chat/search correctness | Transcript result pipeline, relevance, bounded retrieval, cancellation, reload and answer-first browser acceptance | P0; current queue #798/#799/#800 |
| B — Current scheduler and safe execution | PostgreSQL S2, Risk provenance, object storage, read-only S4 and Linux sandbox | P1 dependency chain #798 → #801 → #803/#805 → #806 → #807 |
| C — Free/public research | Provider-neutral public discovery/page retrieval, timestamp semantics, source rights and independent corroboration | P2; can proceed alongside stable P0/P1 interfaces |
| D — Entity Core runtime and BCL | Intent planning, task lifecycle, capability registry, bounded dependencies, progress, cancellation and verification | P3; depends on canonical chat/task/evidence contracts |
| E — Specialist factory | Reviewed templates, isolated identities/workspaces, permissions, budgets and expiry | P4; depends on runtime identity and permission contract |
| F — Six employee real-work acceptance | Role-specific tasks, model invocation provenance, independent review and deliverables | P5; depends on tested model path and runtime/BCL |
| G — Current local-first model and deterministic capability | Existing Browser WebLLM/optional phone-local provider reliability, deterministic tools, artifact integrity and cost controls | P6; complete current provider before any migration |
| H — Evolution | Evidence-linked post-mortems, controlled experiments and settled outcome measurement | P7; depends on stable task/evidence outcomes |
| I — Reliability, recovery and governance | Host/process loss, backups, cross-device restore, security, branch protection and production-like acceptance | P8; builds on P1 code without premature worker activation |
| J — Domain proving | Finance and at least one non-finance end-to-end owner task | P9; depends on research, employees and independent review |
| K — Final pre-backend owner session | Signed-in acceptance of the existing roadmap on the current provider | P10; must be complete before P11 begins |
| L — Backend Model Centre redesign | Backend registry/artifact lifecycle, private model host, centralized loading/queue/resource controls and attestation | P11 only, after every P0–P10 acceptance gate is complete |
| M — Backend provider cutover | Governed switch to backend as primary, browser transition/rollback path and final backend owner acceptance | P12 only, after P11 host, security and multi-role gates pass |

Use separate branches for independent changes, avoid concurrent edits to shared contracts, and do not duplicate features across PRs. Exact-head validation and independent review must be repeated after every rebase. No workstream may merge around an unresolved prerequisite. The daily execution cadence prioritizes P0/P1 and then the next unfinished pre-backend milestone; P11/P12 must not displace current work.

## 9. Acceptance scoreboard — what exists versus what remains

| Area | Existing evidence | Still required |
|---|---|---|
| Website and Entity Core | website-native command surface, task/chat lineage and shared runtime | end-to-end owner acceptance across command, assignment, monitoring and governance |
| Six employees | canonical roles, tool paths, identity/provenance tests and selected workflows | real task cohorts for every role/runtime/task type |
| Chat/search | answer-first presentation and bounded public search work are in main; #799 improves relevance/retrieval | current exact-head merge, real owner usefulness and truthful degraded modes |
| Browser model | WebLLM worker, artifact manifest/attestation, preflight, explicit loading and cancellation branch | no longer the primary required path once backend parity is accepted |
| Node Model Centre | local Ollama/llama.cpp adapters, loopback enforcement, model inventory and inference plumbing | central authenticated backend service, managed download/load lifecycle, remote-private connectivity and host qualification |
| Model quality | task/model provenance and benchmark scaffolding | real settled cohorts for exact runtime/model/role/task combinations |
| Scheduler | in-memory S0/S1 and transaction contract; #801 proposes PostgreSQL S2 | exact-head review, isolated schema rehearsal, production-like durability proof |
| Evidence storage | bounded object-store adapter proposal #803 | private bucket policy, atomic ledger binding/reconciliation and security review |
| Independent Risk | separate Risk role and persisted provenance proposals | authenticated distinct reviewer principal, spoof/replay test and review acceptance |
| Sandboxing | #780 contains Linux namespace/cgroup/security test work | current-base integration, per-task enforcement, production-host proof, independent review |
| Recovery | browser reload/process recovery coverage and read-only S4 proposal | durable recovery, power-loss/cross-device restore and recovery exercise |
| Evolution | advisory owner-triggered proposals and outcome projections | measured before/after improvement against settled outcomes |
| Autonomy | L1 and selected L2 workflows | broad L2 evidence first; L3/L4 independent governance and commissioning |
| Production | current website deployment | confirm each merged SHA's exact post-merge checks and live Render SHA; no PR is deployed automatically before merge |

**Current verified repository/deployment baseline:** GitHub `main` is `d7557d94d38cdb83fda96f6808a91577c651ee77`. Render service `darkfinmo-production` (`srv-dc4l60e1egvs738s0r2g`) is live on that exact SHA via deployment `dep-dckru6s9v7es739ju7n0`. The service remains the existing Free Singapore web service, auto-deploying after checks pass. This baseline is a source/deployment fact, not proof that all acceptance stages are complete.

## 10. Daily continuation and execution cadence

**Standing priority:** finish the existing roadmap phases P0–P10 first. Backend Model Centre implementation is P11 and provider cutover is P12. Do not move implementation effort to P11/P12 while any P0–P10 acceptance work remains open. Documentation may be maintained, but architecture preparation must not displace current engineering.

At every continuation:
1. Re-read this master plan and check current GitHub `main` SHA.
2. List open PRs and dependency graph; identify duplicates, stale bases and overlapping edits.
3. Inspect exact-head GitHub Actions, CircleCI and required reviews for every candidate integration. GitHub Actions is the authoritative repository CI; keep the GitLab backup mirror aligned where practical, but do not treat unavailable GitLab CI as a required gate.
4. Verify current Render production deployment and ensure the live SHA matches the intended main SHA.
5. Reconcile the roadmap, charter, acceptance matrix, work-unit status, checkpoints and recovery documents.
6. Choose the highest-priority unfinished work unit with no unresolved prerequisite. Use multiple independent workstreams where safe.
7. Run targeted tests; wait for and inspect exact-head CI evidence. Separate passed, failed, running, skipped and unavailable.
8. Merge only when the standing merge rule is satisfied: exact current head/base, complete diff review, no duplicate/conflicting code, all required tests/statuses green, independent review where required, clean mergeability and no safety/security/permission/licensing/acceptance blocker.
9. After merge, verify new main SHA, post-merge checks and Render live deployment separately.
10. Update this plan and status registers only when source and verification evidence justify the new status.
11. Keep final owner sign-in and real owner workflow as P10. If owner acceptance is unavailable, continue safe independent work and never fabricate acceptance.
12. Report exact main SHA, PRs/branches touched, tests and reviews, production SHA, newly accepted work, blockers and next dependency-ready unit.

The user's requested ChatGPT continuation cadence is a development reminder, not a DarkFinMo-hosted scheduler. It does not imply work continues between sessions. Do not promise background execution.

## 11. Definition of done for every work unit

Every work unit must include:
- clear user-visible objective, exact scope and acceptance criteria;
- source modules/contracts it extends and architecture boundaries it must preserve;
- role, task, account and runtime identity;
- least-privilege tool/model/data access;
- model/provider selection, artifact provenance and limits where relevant;
- timeout, cancellation, pause, retry, failure and stop behaviour;
- persisted task/run/checkpoint/evidence/deliverable references where applicable;
- independent Risk or deterministic verification appropriate to impact;
- automated positive and negative tests, browser/account isolation and runtime-specific tests where relevant;
- exact-head GitHub Actions and CircleCI evidence plus independent review when required;
- deployment evidence distinguished from merge/build evidence;
- documentation that marks implemented, tested, merged, deployed, owner-verified and commissioned separately;
- no paid dependency, secret, production change, worker, external effect or authority expansion without separate explicit approval.

## 12. Hard boundaries and release rules

- Existing DarkFinMo repository and one website only.
- Entity Core remains the sole owner command/intelligence surface.
- Preserve Universal Agent Runtime, Model Centre, Business Capability Layer, six canonical employees and bounded specialist factory.
- Preserve separate Node Agent OS, Browser Agent OS and Entity Core identities, stores, task histories, evidence and private memory.
- Backend-first does not mean large inference inside the Render Free web service.
- Free/open-source/local-first by default. No mandatory paid API/model, hosting upgrade, paid fallback or surprise spend.
- No arbitrary public model endpoint, unrestricted shell, arbitrary file/network access, unverified model artifact or secret in prompts/logs.
- No self-granted permissions, self-approval, unbounded specialists, hidden recurring worker or unauthorized data pooling.
- No real-money trading, broker execution or paper trading.
- No production Neon migrations, Render settings/secrets/roles, worker activation, recurring schedule or autonomous execution without the separate applicable owner approval and commissioning process.
- High-impact finance/legal/customer decisions, external communication, production deployment, security/identity/credential/permission changes and destructive data actions remain owner-gated.
- Never report a task, employee, stage, deployment, model or autonomy level complete without its specific evidence. Tests prove only their tested scope.
- Main-branch protection and required checks must be enforced before any L3/L4 commissioning. Independent review is not self-approval.
- A browser provider may be retired as default only after backend real-host acceptance; no premature removal that leaves Entity Core without a working inference path.

## 13. Completion definition

DarkFinMo is ready for owner acceptance when:
- the same website presents a reliable answer-first Entity Core conversation;
- the backend Model Centre loads and attests an approved local model independently of the browser session;
- all employee model calls pass through governed routing with exact identity and provenance;
- the Universal Agent Runtime provides durable, recoverable, bounded task execution;
- the six permanent employees demonstrate real owner-relevant work, persisted deliverables and independent verification;
- temporary specialists are created only within approved scope and expire correctly;
- finance and at least one non-finance domain complete end-to-end;
- Evolution demonstrates a measurable, independently reviewed improvement proposal;
- security, privacy, host isolation, backup/restore, branch protection and stop controls pass independent review;
- the final owner session verifies the complete workflow.

Only after these are satisfied may the owner separately consider L3/L4 commissioning. A plan, UI, role manifest, green test suite, merged PR or running model alone does not satisfy this definition.

---

## Appendix A — current source-of-truth references

- [DarkFinMo roadmap](../DARKFINMO_ROADMAP.md)
- [Digital Workforce Charter](./DIGITAL_WORKFORCE_CHARTER_2026-12-09.md)
- [Digital Workforce Acceptance Matrix](./DIGITAL_WORKFORCE_ACCEPTANCE_MATRIX.md)
- [Digital Workforce Work Unit Status](./DIGITAL_WORKFORCE_WORK_UNIT_STATUS_2026-12-11.md)
- [Previous Entity Core Intelligence Platform Execution Plan](./ENTITY_CORE_INTELLIGENCE_PLATFORM_EXECUTION_PLAN_2026-12-14.md)
- [Model Centre provider implementation notes](./model-centre-phase2.md)
- [Browser Model Centre commissioning record](./local-model-commissioning-phase8.md)
- [Scheduler, continuation and recovery checkpoints](./CONTINUATION_CHECKPOINT.md), [RECOVERY.md](../RECOVERY.md)

These supporting records must be reconciled when implementation changes. Historical snapshots remain historical; this master plan and the live repository/deployment state govern current priority and status.
