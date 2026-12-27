> **Current source of truth (27 December 2026):** [Current live state](docs/CURRENT_LIVE_STATE_2026-12-27.md) supersedes older main, Render, PR-head and dependency status below where they conflict. Historical entries remain retained.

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

## Live source-of-truth update — 27 December 2026

This overlay supersedes earlier statements about current repository heads, production revision, dependency state and release gates where they conflict. Historical entries remain preserved. The integrated master execution plan is `docs/DARKFINMO_MASTER_EXECUTION_PLAN_2026-12-22.md`, latest reconciled in PR #808 at commit `6416baa3369c8e7cd749c82358679488174386c9`.

### Verified release baseline
- GitHub `main`: `d7557d94d38cdb83fda96f6808a91577c651ee77`.
- Render `darkfinmo-production`: `srv-dc4l60e1egvs738s0r2g`; latest deployment `dep-dckru6s9v7es739ju7n0` is live on the same SHA, finished 22 December 2026 at 00:08:23 UTC. It tracks `main` with checks-pass auto-deploy. No newer production deployment was found.
- Render log/metric queries for the recent window returned no records, and external probes could not reach the public URL from the available inspection channel. Website health is therefore not certified either way; a real external browser/API smoke test remains outstanding.
- GitHub `main` is unprotected, required status-check enforcement is off, and the repository rulesets collection is empty. The current connection offers no branch-protection write action. No independent approving review is recorded for the inspected implementation PRs.
- GitLab backup `darkfinmo/darkfinmo` remains private with protected `main`, developers cannot push or merge directly, and the backup history includes GitHub production baseline `d7557d94...`.
- Neon `darkfinmo-production` default branch metadata reports `main` archived since 24 December; its Auth and Data API metadata remain enabled. Automatic idle-branch archiving is consistent with this status. No production database was restored, awakened or modified.

### Current critical PR heads and validation
- #798 CI/release base: `208f893e6d24ff1a62c8a18b293e48673d51d97e`; exact-head GitHub push/PR CI, publisher read-only validation, device-capability Chromium qualification and CircleCI pass.
- #799 chat/search quality: `26fda36c0f2a47e10bdfbc7310d800950447bd26`; exact-head PR CI and CircleCI pass.
- #809 Free Web Research stop controls: `5847bc36d5bcc48c86f01ecfdb4eb83178a0d2fc`; exact-head PR CI and CircleCI pass; latest query returned no matching push-triggered run.
- #812 server disconnect cancellation: `00acdf9b509c1e18f1cbca865aa22fdf48f58434`; exact-head push/PR CI and CircleCI pass.
- #816 failed search-body classification and zero-source provenance: `c35992c6733daec430bc487f4e97f6648a17e39e`; exact-head push/PR CI and CircleCI pass.
- #800 browser-model load/inference cancellation: `39cacd01b616ea36d73bc46f5904cb91a143ba37`; PR CI and CircleCI pass. #811 neutral owner-cancel stop: `a77dfd6d69d75aa3fa6d9295067319e921e02e30`; exact-head push/PR CI and CircleCI pass.
- #810 object-storage size guard: `41665d2449151d8adb1e9f1db37e8f0037cbcac3`; new UTF-8 pre-allocation check and multibyte regression are committed. Exact-head GitHub CI is queued/in progress and CircleCI is pending; do not call this green yet.
- #801 PostgreSQL scheduler: `a86deb8778e47814a036b13d6d49742576b88bbc`; PR CI and PostgreSQL conformance pass. #803 object storage: `5760371fea84aebf06311f255c73736b6a080994`; PR CI and PostgreSQL conformance pass. #805 Risk provenance: `505baffb5f6a0b48431b553c1124b446fed04bd4`; PR CI and PostgreSQL conformance pass. #806 read-only recovery: `38e892b5c8470b5e1ee18c2ad97937a669df8c18`; push/PR CI, browser smoke and PostgreSQL conformance pass. #807 Linux sandbox draft: `f14e8d05818b3c0021f4c812b8fd6dc30d39f032`; push/PR CI, browser smoke, PostgreSQL conformance and sandbox qualification pass.
- #813 device-profiler fault-isolation draft: `a538ba5b55865626cddf78098e7fd97194fcb102`; push/PR CI and dedicated Chromium qualification pass. #814 account-switch specialist browser acceptance: `4cd4fcfd9c29dcc688d7642cf6ebb02eb98cbab8`; push/PR CI and dedicated Chromium acceptance pass.
- #808 integrated master plan: `6416baa3369c8e7cd749c82358679488174386c9`; CircleCI passes, while the two GitHub Actions exact-head runs were still in progress on last read.

### Dependency revalidation required
- #798 → #799: 25 commits ahead, 9 behind.
- #798 → #800: 17 ahead, 9 behind.
- #798 → #801: 15 ahead, 9 behind.
- #798 → #813: 7 ahead, 9 behind.
- #798 → #814 and #808: each 2 ahead, 5 behind.
- #799 → #809: 26 ahead, 10 behind.
- #800 → #811: 11 ahead, 1 behind.
- #801 → #803 and #805: each 1 commit behind their scheduler parent.
- #803 → #806 and #810 are current on their immediate parent; #806 → #807 is current.
- #809 → #812 and #812 → #816 are current on their immediate parents.

Green checks on earlier heads do not validate the integrated tree. Refresh/rebase dependent branches in order only after parent integration and run exact-head GitHub Actions, browser qualification and CircleCI again.

### Security and phase priority
- PR #805 now has an explicit review note: `runOneEntityCoreScheduledWorkItem` accepts a caller-supplied `workerId`, and the adapter persists that same label as the worker event actor. Different labels do not prove separate authenticated worker principals. S2/S3 commissioning remains blocked until a trusted runtime principal attestation is bound to task, lease and fencing token and spoof/replay tests pass.
- P0 answer-first same-turn chat/search and P1 existing in-flight integration/release safety remain the immediate work. P1 is not integrated or production-verified.
- Complete P0–P10 before starting P11 backend Model Centre or P12 provider cutover. Do not reprioritize backend model loading ahead of the user's existing roadmap.
- No application PR was merged, no Render deploy or environment/secret change was made, no Neon migration/storage credential binding was performed, and no scheduler worker, poller, recurring schedule or recovery executor was activated.


---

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


### CI containment and parallel T1 work
Record the artifact-branch write and containment status above as current. PR #813 and #814 are dependent on #798; they are not yet part of main or the live deployment. Continue P0 integration ahead of later roadmap streams; new ECAI test coverage does not displace P0 acceptance.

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

### Roadmap status
Current live baseline is main `d7557d94...` with Render deployment `dep-dckru6s9v7es739ju7n0`. P0 has passing feature-branch CI but no merged P0 chain or real owner acceptance. Keep the P0 dependency graph and do not elevate later ECAI or backend-model work above unfinished P0/P1 dependencies.

---

## Latest source-verified continuation — 24 December 2026 (P0/P1 release-safety refresh)

This snapshot supersedes older “current” PR-head and CI claims below. GitHub main remains `d7557d94d38cdb83fda96f6808a91577c651ee77`; Render production deployment `dep-dckru6s9v7es739ju7n0` is live on that exact SHA. No feature change from this queue is deployed.

### Existing roadmap priority: chat/search correctness and cancellation

1. **Same-turn Entity Core research delivery:** #799 exact head `7cb378d435871445b65085916725f43b33b32c60` passes push/PR CI and CircleCI. The existing Playwright chat regression verifies a real user request produces the report in the originating transcript with source title, page excerpt, search/page retrieval timestamps, evidence limits and source disclosure. It checks role execution and persistence after reload.
2. **Owner-visible Stop:** #809 exact head `5ad6c8d30b942e7130c3af7f573875e5e797fb74` passes push/PR CI, browser smoke and CircleCI. Search and page recovery stop in the UI and late results are suppressed.
3. **Server-side cancellation:** #812 latest source head `e05978909d8b6585310eff7ec84fc5e7862f532e` forwards browser disconnect through HTTP routes into upstream source fetches and page recovery. Page DNS uses a dedicated cancellable Resolver; owner stop/timeout calls `cancel()`, and HTTPS page requests are destroyed on abort. Unit and HTTP-to-service integration coverage now asserts real resolver cancellation and prevents HTTPS from starting after a DNS-phase stop. Prior head `ca336236c6abcc63592ad6a0a7119d7a741a7855` passed full push/PR CI (including browser suite) and CircleCI. Latest head `e05978909d8b6585310eff7ec84fc5e7862f532e` passed push CI [51623875233](https://github.com/mixmasti12-create/darkfinmo/actions/runs/51623875233), PR CI [51623885697](https://github.com/mixmasti12-create/darkfinmo/actions/runs/51623885697), including the full browser regression, and CircleCI.
4. **Model cancellation:** #800 passes exact-head CI; #811 neutralizes expected owner cancellation while preserving visible real errors. #811 push/PR CI and CircleCI passed on head `49e9cbdc1e0606212f6d5d080d702cf2ce08b496`.

### Dependency and release gates

#798 remains the publisher-isolation base; #799/#800/#801 depend on it; #809 follows #799; #812 follows #809; #811 follows #800. All these branches remain unmerged. No independent GitHub review submission was recorded for any of the 13 open PRs #798–#812 at the latest check. After each parent merges under independent review, rebase dependents and rerun exact-head checks before merging or deploying.

Scheduler/storage/Risk work remains blocked on real trust boundaries and commissioning: database role rehearsal, private-bucket attestation and ledger binding, authenticated independent reviewer identity, production-host sandbox qualification and owner commissioning. No production migration or runtime activation has occurred.

**Priority unchanged:** complete and accept the existing roadmap P0–P10 before starting P11 backend Model Centre or P12 provider cutover. Render remains the website/control plane, not the model host. Preserve the one existing DarkFinMo website, six permanent employees, governed specialist factory, free-first model path and no-trading boundary.

---

## Latest source-verified continuation — 22 December 2026

**GitHub main:** `d7557d94d38cdb83fda96f6808a91577c651ee77`. **Render production:** `darkfinmo-production` is live on that exact SHA in deployment `dep-dckru6s9v7es739ju7n0`. Main DarkFinMo CI [50931125024](https://github.com/mixmasti12-create/darkfinmo/actions/runs/50931125024), GitLab mirror [50931125050](https://github.com/mixmasti12-create/darkfinmo/actions/runs/50931125050) and CircleCI passed.

The governing plan is [Backend-First Entity Core Master Execution Plan](docs/DARKFINMO_MASTER_EXECUTION_PLAN_2026-12-22.md); this is a later architecture evolution, not permission to interrupt the existing roadmap. Finance remains the first proving domain, not the product boundary. Final owner verification remains the last implementation phase.

### Exact-head application and scheduler work

- #798 publisher isolation `4129541e57b3b38a7d114922858dcbad8d3ef17c`: push/PR DarkFinMo CI and CircleCI passed; PR validation is read-only and publishing is main-push-only.
- #799 search relevance/source retrieval `7cb378d435871445b65085916725f43b33b32c60` and #800 model cancellation `06d53a7ebb63e7396f3752ee1b10064cf56dbaa9`: exact-head push/PR CI and CircleCI passed.
- #809 Free Web Research stop `5ad6c8d30b942e7130c3af7f573875e5e797fb74`: exact-head push/PR DarkFinMo CI, browser smoke and CircleCI passed. Browser log confirms both stop-search and stop-recovery regressions passed, including late-response suppression. The stop controls now route through form-submit handlers. It remains unmerged and stacked on #799; rebase after parent integration and independent review remain required.
- #801 PostgreSQL scheduler `95719f1d41b242f3f49d4056516a94782db95681`: exact push/PR CI, browser, PostgreSQL conformance and CircleCI passed. Resolve the actual database login / SET ROLE mismatch and rehearse on an isolated Neon branch before any production migration.
- #803 storage `1a23c37df7a2c3278f8305a04b29c49e81450bec`: PR CI, PostgreSQL conformance and CircleCI passed; private-bucket policy attestation and canonical evidence-row transaction binding remain open.
- #805 Risk provenance `e92181644d82a045035b31b6221e1f61435a38ac`: exact push/PR, PostgreSQL 18, browser and CircleCI checks passed; caller-supplied worker labels are not authenticated reviewer principals.
- #806 read-only recovery assessment `e62812e128502aac92de715e7493ac8fe9bf161d`: push/PR CI, PostgreSQL conformance, browser and CircleCI passed; it does not enable recovery execution.
- #807 draft Linux sandbox `07997cc61be4b588bf28909f0332b23a430f6237`: exact push/PR Linux qualification, application CI, browser, PostgreSQL and CircleCI passed. Production-host qualification, independent security review and commissioning remain outstanding. It supersedes #780 after review.
- #810 artifact size guard `f3f3f7d2864f4f21ef75369bd958f6ef8d0688bd`: push/PR CI and CircleCI passed; parent storage and production gates remain open.

All feature PRs remain unmerged, stacked as noted above, and undeployed. Independent review and owner acceptance are not replaced by green CI. No production DB migration, bucket, worker, poller, timer, recovery executor, model host, trading or L3/L4 autonomy is activated. Older roadmap status blocks are historical and must not override this snapshot or live source evidence.
---

## Authoritative integrated plan update — 22 December 2026

**Current plan:** [DarkFinMo Master Execution Plan — Backend-First Entity Core](docs/DARKFINMO_MASTER_EXECUTION_PLAN_2026-12-22.md). This is now the governing execution order and supersedes conflicting priority statements in older dated roadmap entries while preserving their historical evidence and acceptance requirements.

**Verified baseline:** GitHub `main` is `d7557d94d38cdb83fda96f6808a91577c651ee77`. Render service `darkfinmo-production` (`srv-dc4l60e1egvs738s0r2g`) is live on that exact SHA through deployment `dep-dckru6s9v7es739ju7n0`. The website remains the existing Free Singapore control-plane service.

### Strategic architecture change — backend-first Model Centre

The primary website model path is being redesigned so the backend Model Centre owns approved model registry, artifact verification/download, load/unload lifecycle, runtime health, resource budgets, queues, cancellation and inference. Entity Core and Universal Agent Runtime use one governed model interface; employee-specific identity, memory, permissions and task evidence remain separate.

This does **not** place model weights or large inference inside the existing Render Free web process. Render remains the website/control plane; the model runtime must run on a separately resource-qualified private host with authenticated, least-privilege connectivity. Existing Node Agent OS Ollama/llama.cpp loopback support is the starting point, not proof of remote-private connectivity or production commissioning. Browser WebLLM remains an optional transition provider until backend parity and real-host acceptance pass; do not remove it prematurely. No silent cloud/paid fallback.

### Revised immediate execution order — finish the existing roadmap first

1. Finish the current in-flight release and user-visible work: independent review/integration of clean CI base #798, then chat/search relevance and retrieval #799, current browser model load/inference cancellation #800, PostgreSQL scheduler #801, storage #803 and Risk provenance #805, recovery assessment #806, and clean sandbox successor #807. Rebase children after parent merges and rerun every exact-head check.
2. Continue the **entire pre-existing DarkFinMo roadmap** before the new model-host redesign: complete provider-independent public research; Entity Core planning/orchestration and Business Capability Layer; bounded dynamic specialists; real operational acceptance for all six employees; current local-first/browser model and deterministic capability reliability; governed Evolution and measured outcomes; durable persistence, security, backups and recovery; finance and non-finance proving missions; and the existing final owner-operated acceptance.
3. Complete independent reviews, exact-head GitHub Actions/CircleCI, post-merge tests and exact Render live-SHA verification for each release. Resolve legacy PRs without duplicate changes: #807 supersedes #780, #803 supersedes #786, #805 supersedes #796 and #806 supersedes the older S4 proposal. Keep #476 branding separate and do not merge it if it regresses current artwork.
4. **Only after all existing roadmap acceptance phases P0–P10 are complete** begin the new backend-first Model Centre implementation: backend model registry/artifact lifecycle, private qualified host, inference queue/resource controls, attestation and provider integration.
5. Only after backend host/security/multi-role acceptance passes, perform the separately gated provider cutover and repeat the owner-operated end-to-end acceptance on backend inference.

The backend-first Model Centre is an approved later architecture evolution, not an immediate priority and not a reason to interrupt the running roadmap.

### Current dependency-aware PR queue

- #798 clean publisher-safety base — independent review and exact-head gates outstanding.
- #799 search relevance/bounded source retrieval and #800 browser model-load/inference cancellation — depend on #798. #809 adds stop controls to the separate Free Web Research UI on top of #799; current exact head `bd22a8d8e2b94d747560116109e9b548a2fdd690` passes DarkFinMo CI push/PR and CircleCI, but independent review and rebase after #799 remain outstanding. #800 current head `06d53a7ebb63e7396f3752ee1b10064cf56dbaa9` also passes push/PR CI and CircleCI, including the queued-inference cancellation regression.
- #801 PostgreSQL durable scheduler adapter — depends on #798.
- #803 Neon object storage and #805 persisted independent Risk provenance — depend on #801.
- #806 read-only S4 recovery assessment — follows #803.
- #807 clean S2-S4 Linux scheduler sandbox successor — follows the clean scheduler/storage/S4 chain; exact-head checks and independent review remain required.
- #795/#796 and #786 are legacy branches with clean successors; reconcile/rebase or close as superseded only after successor validation.
- #780 is the older draft sandbox predecessor to #807; do not duplicate implementation. Close as superseded only after #807 is verified and reviewed.
- #476 is stale branding work; do not merge unchanged if it can roll back current artwork.

All feature PRs remain separate from the live production deployment until properly reviewed, merged and redeployed. No production database migration, model-host activation, worker, poller, recurring schedule or autonomy commissioning is authorized by this documentation update.

---

## Verified continuation update — 22 December 2026 (current GitHub main, production and scheduler gates)

**GitHub main:** `9e9e8789af363b8f84d09b51266d8743fc7821e3`. **Render production:** deployment `dep-dcknvjnb9u1s73fa8i7g` is live on that exact SHA; service `darkfinmo-production` tracks `main`. The feature PRs below are not deployed.

### Current scheduler PRs

- **S3 Linux sandbox — PR [#780](https://github.com/mixmasti12-create/darkfinmo/pull/780):** exact head `1bb04f304cd4e00f6be8331df5c8898e9d6ddfb3`, based on current main, zero commits behind. It remains **draft, unmerged and uncommissioned**. Exact-head Linux qualification passed on push and PR: [50896387485](https://github.com/mixmasti12-create/darkfinmo/actions/runs/50896387485) and [50896395038](https://github.com/mixmasti12-create/darkfinmo/actions/runs/50896395038), 17/17 tests with zero skips in each. Full DarkFinMo CI, browser/account-isolation smoke, Android Companion and CircleCI also passed: [50896387680](https://github.com/mixmasti12-create/darkfinmo/actions/runs/50896387680), [50896395143](https://github.com/mixmasti12-create/darkfinmo/actions/runs/50896395143), [50896395085](https://github.com/mixmasti12-create/darkfinmo/actions/runs/50896395085), [50896394899](https://github.com/mixmasti12-create/darkfinmo/actions/runs/50896394899). It now tests per-task cgroup v2 memory/swap/PID/CPU controls, memory OOM, PID exhaustion, CPU throttling, a seccomp denylist, hard cancellation/deadline cleanup and bounded text-artifact export with digest-bound persistence receipts. The seccomp policy is a denylist hardening layer, not a complete syscall allowlist or VM boundary.
- **S4 recovery/observability — PR [#769](https://github.com/mixmasti12-create/darkfinmo/pull/769):** exact head `39bcc0403462fed1f06630b9cfdce47e5dd2cd10`, zero commits behind. Exact-head CI, browser, Android and CircleCI passed. It remains open with no independent review or reviewer request; the module is read-only and does not execute recovery or persist telemetry.

### S2 durable scheduler database — verified production gap

Read-only Neon catalog queries against production project `summer-thunder-19070390`, branch `br-withered-dust-big1cizz` found the existing Agent OS queue/consent/quota tables and the separate Entity Core task/event/checkpoint/claim ledger, but **zero public SQL functions named for the scheduler and no scheduler-specific durable control/recurrence tables**. Existing task claims expose claimant, generation and lease expiry, but not the complete scheduler control epoch, cancellation epoch, deadline and resource-budget fence. The JS durable-adapter file remains a contract/interface only. Do not assume separate browser RPC calls share one PostgreSQL serializable transaction; the adapter needs a verified server-side transaction boundary or single atomic stored procedures. No production SQL migration was applied.

### Remaining gates

1. S2: implement and conformance-test the durable adapter on an isolated Neon validation branch; retain distinct Agent OS, Browser Agent OS and Entity Core stores.
2. S3: production-host cgroup/Bubblewrap/seccomp qualification and a real atomic artifact/evidence storage writer remain open. GitHub Ubuntu 24.04 runner qualification is not production-host qualification.
3. S4: durable-adapter-backed recovery, observability and fault-injection integration remain open; PR #769 still needs independent review.
4. S5: independent security/governance review remains mandatory. PR #780 has no review submission or reviewer request; do not self-approve or merge.
5. S6: separate owner commissioning remains mandatory. No scheduler worker, queue poller, recurring timer or autonomous background execution is enabled.

**Production boundary:** Render remains on current GitHub main. PR #780 and PR #769 remain unmerged; no production database migration, worker activation, schedule or production configuration change was made in this continuation.

See [`docs/ENTITY_CORE_S3_SANDBOX_QUALIFICATION_2026-12-22.md`](docs/ENTITY_CORE_S3_SANDBOX_QUALIFICATION_2026-12-22.md) for detailed test evidence, scope and remaining acceptance items.

---

## Verified continuation update — 21 December 2026 (post-PR #778)

**Current GitHub main:** `8df4bc8bb86d183b9f6aca62be652356122d5c7c` (PR #778 merge).
**Current-main verification:** DarkFinMo CI [50804281679](https://github.com/mixmasti12-create/darkfinmo/actions/runs/50804281679), browser smoke [50804281670](https://github.com/mixmasti12-create/darkfinmo/actions/runs/50804281670), GitLab mirror [50804281725](https://github.com/mixmasti12-create/darkfinmo/actions/runs/50804281725), and CircleCI all passed.
**Production deployment:** Render deployment `dep-dcki2g8473hc73e5c620` is confirmed `live` on exact current main `8df4bc8bb86d183b9f6aca62be652356122d5c7c`.

### Latest merged application/runtime change

- **PR #775:** cancellation now propagates through public, Finance & News, instrument, World Bank, source-page and technical research paths. Merged as `0af11b61427229c1e47becfbbc3ca788ecd2f873`.
- **PR #778:** simulator heartbeat renewal now caps expiry at the earlier of the task deadline and `issuedAtMs + maxLeaseDurationMs` (five minutes). Repeated heartbeats cannot extend a lease beyond its original five-minute tenure; the regression tests cover near-cap renewal and rejection at expiry. Merged as `8df4bc8bb86d183b9f6aca62be652356122d5c7c`.
- PR #778 exact-head push/PR core checks passed (typecheck, 2,204 tests, production build, built-server/API smoke); PR browser/account-isolation, isolated Agent OS Function package publication, Android Companion and CircleCI passed.

### Scheduler gates

- **S0/S1:** in-memory simulator and heartbeat lease tenure now use the same five-minute absolute lease ceiling enforced by S4 recovery validation.
- **S2:** transaction contract only; no production durable scheduler adapter or migration.
- **S3:** manual single-shot in-process runner only; disposable OS isolation, secret denial, hard resource controls and artifact redaction remain open.
- **S4:** PR [#769](https://github.com/mixmasti12-create/darkfinmo/pull/769) remains open and unmerged. Its last verified head was `cf1811dbee9859d70a19c21c8e2d2b2b43adb6f8` on base `be33315…`; that head had passed core, browser, Android and CircleCI checks, but `main` has since advanced to `8df4bc8…`. Rebase and rerun exact-head checks before merge. Independent review remains outstanding (zero review submissions and no inline review threads at the last check); do not self-approve or merge.
- **S5/S6:** independent security/governance review and a separate commissioning decision remain mandatory. No DB binding, scheduler worker, queue poller, timer, recovery executor or recurring schedule is enabled.

Older checkpoint text below this update is retained as dated history and must not override the verified current state above.


## Verified checkpoint — 21 December 2026

**Repository:** `mixmasti12-create/darkfinmo`  
**GitHub main:** `be33315f36ffe712001334cd3e158f1d7d53d351` (PR #776 documentation reconciliation).  
**Application-source change:** `0af11b61427229c1e47becfbbc3ca788ecd2f873` (PR #775 merge).  
**Production service:** `darkfinmo-production`, Render service `srv-dc4l60e1egvs738s0r2g`, `main`, auto-deploy after checks pass.  
**Verified live production:** Render deployment `dep-dckhp0c9v7es73bmupa0` is live on exact GitHub-main SHA `be33315f36ffe712001334cd3e158f1d7d53d351`, confirmed 21 December 2026.

### Verified merged change

- **PR #775 — research cancellation propagation:** merged as `0af11b61427229c1e47becfbbc3ca788ecd2f873`. Entity Core now forwards the parent AbortSignal through public research, Finance & News, instrument search, World Bank research and subsequent page retrieval. Abort errors are rethrown instead of being treated as normal provider failures.
- **Post-merge checks on `0af11b6`:** DarkFinMo CI [50798430857](https://github.com/mixmasti12-create/darkfinmo/actions/runs/50798430857), browser smoke [50798430854](https://github.com/mixmasti12-create/darkfinmo/actions/runs/50798430854), real-source/Evolution qualification [50798430858](https://github.com/mixmasti12-create/darkfinmo/actions/runs/50798430858), GitLab mirror [50798430933](https://github.com/mixmasti12-create/darkfinmo/actions/runs/50798430933) and CircleCI all passed.
- PR #775 exact head also passed its PR CI, browser smoke, signed-in owner-review acceptance, real-source/Evolution qualification and CircleCI. Android was not triggered because the PR changed no Android-workflow paths.

### Scheduler S0–S6 acceptance

| Stage | Verified state |
|---|---|
| S0/S1 | Deterministic in-memory simulator and lifecycle tests are in main; not durable or cross-process. |
| S2 | Database-agnostic serializable transaction contract is in main; no real scheduler DB adapter, schema/migration or database conformance proof. |
| S3 | Manual single-shot runner is in main and invokes an injected in-process executor. It is not runtime-registered or production-enabled. Disposable process/workspace isolation, independent secret denial, OS-level filesystem/network/resource controls, forceful cancellation, artifact redaction/integrity and isolated fault injection remain open. |
| S4 | PR [#769](https://github.com/mixmasti12-create/darkfinmo/pull/769), exact head `cf1811dbee9859d70a19c21c8e2d2b2b43adb6f8`, is based on current GitHub main `be33315f36ffe712001334cd3e158f1d7d53d351` and is zero commits behind. It provides read-only recovery assessment and privacy-allowlisted aggregate observations only; it does not mutate scheduler state, persist telemetry, execute recovery or register a worker. A restored `queued` record at `attempts >= maxAttempts` now fails closed as `attempt_limit_reached`, with regression coverage. Exact-head DarkFinMo CI [50801778965](https://github.com/mixmasti12-create/darkfinmo/actions/runs/50801778965), browser/workspace smoke [50801779029](https://github.com/mixmasti12-create/darkfinmo/actions/runs/50801779029), Android Companion [50801779137](https://github.com/mixmasti12-create/darkfinmo/actions/runs/50801779137), CircleCI and isolated Agent OS Function bundle/publication all passed. No independent review or inline review thread is recorded; do not merge before independent review. |
| S5 | Independent security/governance review not accepted. |
| S6 | Not started; separate commissioning decision remains mandatory. |

### Other open PR and governance findings

- PR [#476](https://github.com/mixmasti12-create/darkfinmo/pull/476) is a stale branding proposal from 9 December. Its web/Android image blobs differ from the newer byte-identical artwork already in main; merging it unchanged would roll back those assets. Do not merge as-is. Restage any desired CSS-only treatment from current main and preserve the current artwork.
- GitHub branch metadata reports `main` as `protected=false` with required status-check enforcement off. The successful checks above are verified evidence, but branch protection is not enforcing them. Treat this as a governance hardening item before increasing autonomy.

### Execution order

1. Obtain an independent review of PR #769; rerun its required checks on the final head. Do not self-approve or merge without the review gate.
2. Complete S3 disposable execution isolation, secret denial, hard resource controls, forceful cancellation, artifact integrity/redaction and fault injection.
3. Implement a real S2-compatible durable adapter with owner isolation, serializability, idempotency, fencing, migration and database-conformance evidence.
4. Continue evidence-backed real-work acceptance for Commander, Data Scout, Quant Strategist, Risk Auditor, UX Intelligence and Evolution Agent.
5. Establish enforced branch protection and required status checks.
6. Keep final owner sign-in/verification as P9, after source-side engineering and automated acceptance.

**Non-negotiable boundaries:** one existing DarkFinMo website; Entity Core remains the owner command surface; free/open-source/local-first; explicit permissions and independent Risk review; kindness and equal dignity; no paid fallback, brokerage, real-money or paper trading, self-granted permissions, unbounded specialist creation or uncommissioned background execution.

## Workforce priorities

Entity Core remains one adaptive organization inside the existing website. The six permanent roles remain Commander, Data Scout, Quant Strategist, Risk Auditor, UX Intelligence and Evolution Agent. Role identity and automated assignment coverage do not prove real-work quality. Continue task-level acceptance with permitted work, evidence provenance, capability receipts, independent Risk findings, useful owner-facing deliverables and failure/recovery cases. Evolution remains advisory and owner-triggered.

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

## Authoritative Entity Core intelligence-platform plan — 14 December 2026

The current product objective, chat-first result requirements, free-first execution strategy, six permanent employees plus governed on-demand specialists, Evolution process, phased acceptance gates and daily execution cadence are defined in [the Entity Core Intelligence Platform Execution Plan](docs/ENTITY_CORE_INTELLIGENCE_PLATFORM_EXECUTION_PLAN_2026-12-14.md). This plan supersedes older product-direction statements where they conflict, while retaining compatible architecture and safety constraints. Read it at the start of every continuation. Public practitioner benchmarking and provider/rights checks follow [the supporting research protocol](docs/ENTITY_CORE_PUBLIC_PRACTITIONER_RESEARCH_PROTOCOL_2026-12-14.md). Its final phase is the signed-in owner verification; do not request owner sign-in before source-side work and automated validation are complete.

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


## Current product direction — 9 December 2026

DarkFinMo's strategic direction is **Digital Workforce → Autonomous Departments → Governed AI Organization**. DarkFinMo remains finance-first. This extends the existing Entity Core, Universal Agent Runtime, six canonical specialist identities and Model Centre; it does not create another product or collapse the existing architecture.

The permanent operating contract, eight employee capabilities, role boundaries, Business Capability Layer, autonomy levels, approvals and evidence limitations are defined in the [Digital Workforce Charter](docs/DIGITAL_WORKFORCE_CHARTER_2026-12-09.md). The [acceptance matrix](docs/DIGITAL_WORKFORCE_ACCEPTANCE_MATRIX.md) records exact implementation evidence and remaining gates.

**Architecture that remains authoritative:**
- **Entity Core** is the central owner-facing command surface for identity, memory, task coordination, communications, permissions, approvals and organizational status.
- **Universal Agent Runtime** provides task lifecycle, tool authorization, skills, model invocation attribution, event/handoff coordination, evidence, receipts, checkpoints and recovery.
- **Commander, Data Scout, Quant Strategist, Risk Auditor, UX Intelligence and Evolution Agent** retain distinct objectives, permissions, private memory/workspaces and accountability.
- **Model Centre** remains replaceable and routes by task complexity, cost and reliability, with specialist/local models and deterministic fallback.
- **Node Agent OS, Browser Agent OS and Entity Core** retain separate authoritative task/evidence ledgers and private memory. Cross-runtime projections do not merge storage or copy private content.

**Operational principle:** an agent is operational only when it executes an assigned job through permitted tools, verifies the outcome and demonstrates what it accomplished. A persona, tool manifest, simulation or green fixture is not sufficient. L1 assisted capability and selected L2 workflows exist; broad all-six-role real-work L2, L3 departments and L4 organization management are not accepted. The human owner remains the authority. High-impact actions remain approval-gated. Autonomous real-money trading is prohibited.

**Verified runtime application checkpoints — 9 December 2026:**
- PR #466 Entity Core owner-review UI merged to main as `883a9ffaa32507de65f8ace6007eaec6893dc5e7`.
- PR #464 Business Capability Layer merged to main as `a323b37095a29ee4187ed70a28486e6ea40aaa66`.
- PR #463 Entity Core account-bound owner-disposition service merged as `03b1a99d36c68be756c49e93d9fe195f29e13b0d`.
- PR #462 Browser owner-disposition ledger merged as `da5874f233a21b0e383667270f55782ee8cb2fdb`; PR #454 Node owner-disposition ledger is independently merged.
- PR #460 Browser Agent OS six-role synthetic Risk-gated mission merged as `dc6bba5cb59808dc6bf47f0d2403b016396be9f7`; PR #451 is the corresponding Node synthetic mission acceptance.

**PR #466 — Entity Core owner claim review:** The completed Finance & News task now saves the exact Data Scout source manifest and synthesis as a task checkpoint. Risk handoff includes the exact saved evidence-memory IDs. Candidate projection fails closed unless each source resolves to exactly one saved Entity Core research memory referenced by both the task and passing Risk receipt. The owner panel shows source links, memory ID/hash/time and review history, and records one of three human dispositions with a rationale. It is bound to the signed-in account and stored in Entity Core's local browser-profile state. This is not cross-device sync. The Risk receipt verifies provenance/invocation integrity only; an owner disposition is not factual verification, source independence, rights clearance, Quant approval or a trading instruction.

**PR #466 validation:** exact PR head `f6a72718a803c940f94f09a8afb3f36220589b88` passed GitHub CI [48309503593](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48309503593), including TypeScript, production build, built-server smoke and 1,708 tests (all passed); Browser regression [48309504571](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48309504571); CircleCI [workflow/job](https://app.circleci.com/workflow/38351975-88e1-49ca-84bd-c2d475084b62/job/bfd0548a-6d3a-4310-828c-57bcdb7f1550); and isolated Agent OS Function bundling/standalone-handler artifact validation. The artifact workflow did not deploy or activate a production worker. The general browser workflow is not a dedicated end-to-end interaction test of the new owner-review panel.

**PR #464 — Business Capability Layer:** adds nine versioned business capability entries with explicit owner-role/runtime/work-unit assignment. It makes responsibility and expected contracts visible. It is not an execution permission, does not grant an agent new tools and does not prove real-world capability completion. Exact mainline GitHub CI [48307888567](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48307888567), browser smoke [48307888642](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48307888642) and Android Companion [48307888447](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48307888447) passed.

**Owner-review parity:** Node Agent OS (PR #454), Browser Agent OS (PR #462), and Entity Core (PRs #463/#466) now have separate owner-review stores and workflows. Their ledger authority and private memory remain isolated. All three store human decisions only; claim truth, publisher authenticity, source independence and content reuse rights remain separate unresolved checks.

**Free-tier and recovery posture:** the latest read-only Neon audit recorded the organization on the Free plan, with no production Agent OS queue activity, no deployed production worker Function or trigger, and no active recurring schedule. An isolated worker Function build artifact exists but remains inactive. Node process restart, Browser IndexedDB reload/fresh Worker and Entity Core profile recovery have bounded test coverage; host power-loss and cross-device recovery remain open. Do not introduce a paid always-on worker.

**Next implementation gates:**
1. Qualify the three independent owner-review paths on permitted real financial sources. Preserve issuer/publisher identity, source URL, publication date, event date and retrieval time separately; assess authenticity, independence, rights and corroboration independently.
2. Complete all-six-role L2 acceptance on real permitted work for every runtime, with persisted outputs and independent measurable verification. Synthetic acceptance remains a separate evidence class.
3. Qualify Model Centre v4 on real settled-task cohorts, with published cohort sizes, reliability, latency and outcome limitations.
4. Prove host power-loss and cross-device durability for Entity Core, Node and Browser; complete paired Android execution/recovery acceptance.
5. Keep recurring workflows, monitoring and any hosted worker inactive until explicitly commissioned with least-privilege, restart/resume, rollback and free-tier budget evidence.
6. Only after these gates, commission bounded L3 departments. L4 remains a governed, owner-directed future target.


---

## Historical release-candidate checkpoint — 4 December 2026

DarkFinMo is now being developed as a **chat-first Autonomous Intelligence Platform**. Universal Entity Core is the main workspace; Finance & News Intelligence is the first specialist department. Agent OS specialists remain connected internal departments, not separate front-end products.

- Candidate URL: https://darkfinmo-entity-core-release-candidate.onrender.com
- Candidate branch: `release/entity-core-main-2026-12-04`
- Current source checkpoint: latest head of `release/entity-core-main-2026-12-04` (candidate-only validation)
- Latest completed remote validation before this documentation-only update: 980 tests passed, TypeScript passed, Vite build passed and built-server smoke passed.
- The candidate’s paper-trading UI, simulated order-entry runtime and account-export access are retired. Historical ledger tables and records are preserved on the isolated branch but app-role access, policies, trigger and enforcement function are revoked. Do not re-enable them. Quantitative historical backtests and scenario analysis are distinct research tools and remain available.
- Production remains on its older GitLab snapshot branch. No production merge, deployment, migration, secret update or production-data change has occurred.

The next work stays on this isolated release branch until the candidate build and remote checks pass. Physical-device testing is not a prerequisite for finishing source-side and hosted validation; it can be performed when the completed live candidate is reviewed.

---

## 2 December 2026 — Historical Mission Control release checkpoint

The current production website is live at https://darkfinmo-production.onrender.com. GitHub PR #140 is merged into `main` as `0eac6cfcbbd35c6083ba485c715200c876b05081`. The six-identity Mission Control alignment is deployed from GitLab mirror commit `72bd0e7ede6c97b9743ad1887ab4bd964d09c07c` in Render deploy `dep-dc7u5cnlk1mc73fslvp0` (`live`). GitHub full CI and browser acceptance passed on the merge commit.

Mission Control now shows five task-execution identities plus the advisory-only Evolution Agent. Evolution Agent has its own private workspace and governed learning memory, but cannot receive a task, claim a task, run executable tools or receive an independent model assignment. One shared browser-local WebLLM kernel is used; no separate neural network is created for each identity. Model loading remains user-initiated and foreground execution remains browser-session-bound.

The isolated Neon Function remains disabled and uncommissioned without a dedicated restricted worker login, database URL or trigger. Production has no worker Function or trigger; queue rows remain consent-bound and `manual_only`. No secrets, credentials, schedules, trading permissions or production database settings were changed.

See [the 2 December Mission Control release note](docs/agent-os-mission-control-evolution-agent-2026-12-02.md) for CI IDs, deployment evidence and remaining hosted lifecycle, device, provider and account-recovery gates.

---

# DarkFinmo product roadmap

## 1 December 2026 — Browser Agent OS phase completion and isolated preview

The browser-first Agent OS/research track (Phases 1–11) is implemented on `ui/product-redesign-2026-11` and deployed to the isolated DarkFinMo preview. Its current phase-by-phase status, test evidence and explicit boundaries are recorded in [the 1 December phase status report](docs/agent-os-and-trading-phase-status-2026-12-01.md).

The 1 December snapshot does **not** mean the wider Trading Intelligence v2 roadmap is complete; that execution-oriented roadmap is historical and superseded by the current chat-first Autonomous Intelligence Platform. Its former paper-ledger feature is retired, not a pending release phase.

The historical implementation uses separate Entity Core and Agent OS storage/memory with one shared page-level WebLLM kernel. Specialist execution, Round Table, manual dispatch, learning doctrine and model commissioning are user-triggered/manual. Automatic workers and broker connectivity remain disabled. Paper order-entry is retired in the current release candidate.

This does **not** mean the wider Finance & News Intelligence roadmap is complete. Data-source verification, multi-instrument analysis, forecast calibration, account recovery, approved feeds, comprehensive source/data-rights controls, backup/restore and compliance gates remain. The former paper-ledger feature is retired rather than an outstanding product phase.

- Feature branch: `ui/product-redesign-2026-11`; PR #97 remains draft/open/unmerged.
- Isolated preview: https://darkfinmo-preview.onrender.com — deployed commit `866364317a46900bbc3063581b0705142ad8e9eb`.
- Production remains unchanged on its prior deployment; no production database, secrets, broker or worker configuration was changed.

## Free-tier live beta release — 2026-11-27

**Status: a separate DarkFinMo website is live and has passed an independent hosted production probe. This is a free-tier beta, not an always-on paid production service and not completion of the full Phase 1 roadmap.**

### Deployment and source identity
- Public beta: https://darkfinmo-production.onrender.com
- Render service: `darkfinmo-production` (`srv-dc4l60e1egvs738s0r2g`). Initial deploy `dep-dc4l60u1egvs738s0slg` reached `live` at 2026-11-27 09:54:11 UTC. A same-commit recovery redeploy `dep-dc4lngh7lnhs738vo9rg` reached `live` at 10:31:59 UTC. The latest UI-copy deployment `dep-dc4m3qrl550s739s6t90` reached `live` at 10:57:44 UTC on mirror commit `a866eb068ae307a130bfe8159d815671bb4a4669`, corresponding to GitHub runtime-copy change `4fd9ac19d910fc135b0d1d42ecc24b91c656fa81`. A fresh instance started and logged `DarkFinMo research web/API listening on port 10000`; build gate ran 352 tests with 0 failures, Vite production build and built-server smoke passed.
- Render dashboard: https://dashboard.render.com/web/srv-dc4l60e1egvs738s0r2g
- Render uses the existing private GitLab mirror, branch `deploy/github-main-snapshot-2026-11-11`. Current deployed mirror commit is `a866eb068ae307a130bfe8159d815671bb4a4669`; it changes only `index.html` production account-status copy over the prior app snapshot `3903baddb4a1af1337ea294b0395f13f6ad1f57b`. GitHub development source remains `main`; later runtime changes require a reviewed mirror sync and explicit Render deploy.
- Free Singapore plan; automatic deployment remains off. Code/test/documentation-only commits on GitHub `main` do not update this service. A reviewed mirror sync and explicit deploy are required for later application changes.
- Build command runs locked dependency installation, TypeScript check, full tests, Vite build and built-server smoke. The initial Render build completed with 352 tests passed, zero failures, production client build and built-server smoke all successful.
- Render startup was observed; no app error/warning logs were returned in the checked window.

### Separate production database and security baseline
- New Neon project: `darkfinmo-production` (`summer-thunder-19070390`), Singapore, PostgreSQL 18, with its own default `main` branch (`br-withered-dust-big1cizz`). The existing preview/test Neon project and its default branch were not modified.
- Neon Auth and the Data API are configured for the new project. Auth trusts only `https://darkfinmo-production.onrender.com`; localhost is disabled; email sign-up requires verification; session revocation on password reset is enabled.
- The Data API exposes only the `public` schema, has OpenAPI disabled and CORS restricted to the beta origin.
- Source-controlled migrations 0001–0005 were first applied to a temporary child branch and then applied in order to the new empty production branch.
- Read-only verification: 13 public tables, all 13 with row-level security enabled, 26 owner policies, exchange-aware paper-order index and exchange-aware database trigger present. Production Auth user count was zero at inspection; no user records were copied or synthetic accounts created.
- Only the public Neon Auth and Data API client URLs are in the Render service configuration. No database password, secret, paid API key or market-data credential was added.
- Auth/database setup is **configured and partially end-to-end accepted**. The production schema/Auth/Data API was tested through a dedicated child branch with a real two-account browser run: sign-up/sign-in, private profile creation, save/load of a 60-row dataset and aggregate experiment, separate watchlists, two-user RLS isolation, lost-session reconciliation, and saved-record persistence across both browser reload and a full local Node application-process restart all passed. Run: https://github.com/mixmasti12-create/darkfinmo/actions/runs/45981649161. The test proves the production schema and Auth/Data API path on a clone, **not** production email OTP delivery or a Render-service restart. The two synthetic accounts and all dependent rows were deleted afterward; the child branch returned to zero users/profiles/workspace/watchlist rows and its email-verification, localhost and CORS settings were restored. The production main branch was never written to and remains at zero users/workspace records. Production verification-email delivery remains unverified. The same-commit Render redeploy verified service restart/recovery while the production Auth and workspace tables were empty; it does not prove persistence of populated user records through redeploy. A populated-account Render redeploy test and a backup restore remain unverified.

### Hosted acceptance evidence
- Render deploy `dep-dc4l60u1egvs738s0slg`: `live`.
- Latest production public probe: https://github.com/mixmasti12-create/darkfinmo/actions/runs/45986650740 — passed on `main` commit `91f5cd77c1ec7001e2ecc8278786c604c2f55d1c` after deployment. It fetched the live homepage and compiled assets, verified the exact GitLab mirror branch and deployed commit, checked production Neon client URLs, required the active Data Studio first page and corrected production Auth copy, and confirmed unsupported quote/history/forecast routes abstain.
- Latest full GitHub CI: https://github.com/mixmasti12-create/darkfinmo/actions/runs/45988303724 — passed typecheck, locked install, unit/persistence tests, Vite build and built-server/API smoke on `main` commit `fb111ba13d04a5fb8dd423b6cc2436ac70c099b8`.
- The two CI/probe commits after the application snapshot add only the read-only production probe and workflow; they do not change deployed application source. Render auto-deploy remains off.

### Honest capability classification and remaining gates
- **Available in the historical beta codebase:** local-first Data Studio, ML Workbench, Scientist Lab, Research Desk, Market Research and Forecast Intelligence; local CSV/data analysis; instrument/exchange reference metadata; free search path. The current release candidate leads with Universal Entity Core.
- **Still unavailable or intentionally gated:** live crypto quotes, live NSE/BSE/US quotes, licensed equity data feed, validated financial forecasting, autonomous model promotion and broker/exchange execution. The historical US derived-summary route is disabled on this service. Finance Overview/demo instruments remain visibly illustrative.
- **Remaining Phase 1 release work:** production-branch email OTP delivery test; implement and test import/restore for the portable account-data export or an equivalent no-cost recovery route; verify populated user records across an actual Render restart/redeploy; full database backup/restore (Neon Free currently has no scheduled snapshots and no snapshot was purchased); physical Android Chrome and iOS Safari checks; remaining manual keyboard/accessibility acceptance; remaining exchange/calendar/source-rights and market-data provenance requirements; production operating/backup monitoring.
- Keep the existing preview separate. Do not point this service at the preview database, apply future migrations to old Neon branches, enable providers, or add live orders to make the beta appear more complete.

### Recovery posture and first-screen verification — 2026-11-27
- The same-commit Render redeploy completed as `dep-dc4lngh7lnhs738vo9rg`. A fresh instance started; the public `/api/health` response returned `status: ok` with the expected branch and deployed commit. The production root database remained unchanged at 13 application tables, all 13 RLS-enabled, 26 owner policies, zero Auth users and zero workspace records. Because there was no populated user data at the time, this verifies service recovery but **not** saved-user-data continuity across a Render redeploy.
- The public entry point source has `<section class="page active" id="page-data-studio">`; React navigation also initializes to `data-studio`. The illustrative Finance Overview remains an inactive page. The production release probe asserts that Data Studio is the initial visible page and the Finance Overview is inactive; production release probe passed: https://github.com/mixmasti12-create/darkfinmo/actions/runs/45983139948.
- Settings/account copy was updated in the deployed `index.html` to identify `Neon Auth · production branch` and state that the backend is configured while production OTP delivery and populated-user recovery remain unverified. The live-origin production probe now asserts these exact disclosure boundaries and passed on `main` `91f5cd77`.
- Emulated mobile browser acceptance passed on `main` commit `a8dc55f`: https://github.com/mixmasti12-create/darkfinmo/actions/runs/45984854029. It checked 390px and 320px viewport widths, no horizontal overflow, drawer opening/closing, backdrop tap, Escape, keyboard focus wrapping/restoration, workspace selection, mobile axe scans and Trading Intelligence responsive layout. This is Chromium mobile emulation, **not** physical Android Chrome or iOS Safari testing.
- Free Neon backup boundary: this project has a 6-hour history window capped at 1 GB of changes, no manual snapshots and no scheduled snapshot backup. Free allows one manual snapshot, but snapshot storage is billed at $0.09/GB-month; no manual snapshot was created under the no-additional-spend constraint. Automated snapshot schedules are paid-plan-only. See [Neon backup & restore](https://neon.com/docs/guides/backup-restore), [history window](https://neon.com/docs/postgres/backup-restore/history-window), and [plan limits](https://neon.com/docs/introduction/plans).
- Signed-in account data export was added and passed the isolated two-account browser test: https://github.com/mixmasti12-create/darkfinmo/actions/runs/45988303754. It reads all 13 current account-owned public tables using the authenticated Neon session and RLS, uses exact-count checks, caps each table at 500 rows and the complete JSON at 20 MiB, removes `user_id`, and fails without a partial file when a limit/count check fails. Neon Auth credentials/sessions and browser-local data are excluded. It is an account-data export only; it is **not importable yet** and does not replace PITR or a Neon snapshot backup.
- No Neon snapshot was taken, no production Auth email was sent, no secrets were changed, and no production user data was seeded.

### Free-tier limitation
This service is intentionally on Render's free plan to preserve the no-additional-spend constraint. Free web services can spin down after inactivity and take time to wake; free-tier operation is suitable for a live beta/preview but is not a reliable always-on production guarantee. The Render free instance-hour allowance is shared with other services in the workspace. No paid upgrade has been made. See https://render.com/docs/free and https://neon.com/docs/introduction/plans.

---


## Trading Intelligence v1 + Phase 1 data-foundation release — 2026-11-26

Trading Intelligence v1 and Phase 1 work through PR #46 are merged to GitHub `main` and deployed to the existing preview at https://darkfinmo-preview.onrender.com.

- Trading Intelligence v1: PR #36 (`2d3cdd7258a99b78b6c2ed75172226a34c9b2d35`). Lazy loading: PR #38 (`7b3218f2e2ef87da7e87652394faf3cd763321d0`). Instrument/exchange master: PR #39 (`3d708ba7a2ec5520c476d403274a3b9ac78ad9fd`). Canonical SHA-256 dataset manifests: PR #40 (`1658241ccec2dd3177ed275cc8437d4d1021781f`). Corporate-action adjustment declaration: PR #41 (`d55bc0dff49be2a8cdf32fc57ecff105bfc41498`). User-supplied split/dividend transformations and manifest v3 event provenance: PR #45 merged (`e00bd08871fc6bfb3f3b75f4a89e20364b692dbb`) and deployed in `dep-dc42bdmq1p3s73cn72gg` (live 2026-11-26 12:28:35 UTC). Exchange holiday/early-close calendars: PR #42 (`523654d4f066118216c0cc904b7eb48f835b7b1c`). BSE/revised NSE 2026 calendars: PR #43 (`aeb8a5c80ff7aeb5349c44e6d8b004703bdbb051`). Published Muhurat cash-equity hours: PR #44 (`24fe23978f844f92d3416aee1bf9a01b30d47307`).
- NSE Commodity Derivatives 2026 session-calendar slice: [PR #46](https://github.com/mixmasti12-create/darkfinmo/pull/46) merged 2026-11-26 12:42:54 UTC as `09527bfea59216fab0bf8db6868733311573ab32`; main CI run 45822239743 passed. Adds separate morning/evening holiday statuses and category-dependent evening close handling. Deployed in `dep-dc42j5bl550s7380jnd0`, live 2026-11-26 12:45:14 UTC.
- Render service: `darkfinmo-preview`; latest deployed application `dep-dc42j5bl550s7380jnd0` completed with status `live` on 2026-11-26 12:45:14 UTC. The deployed GitLab snapshot commit is `34c7265c068006e083f94f22e1f09c28ebb3184f` and includes the PR #46 runtime changes.
- Deploy source: GitLab mirror branch `deploy/github-main-snapshot-2026-11-11`, deployed commit `34c7265c068006e083f94f22e1f09c28ebb3184f`; the later branch head is `07a3601a7ae262c1a7eb0970950264419a11bec5` (documentation sync only). GitHub remains the development source of truth because Render's provider connection cannot access the private GitHub repository.
- GitHub CI on PR #45: 284 tests passed, zero failed; typecheck, production build and built-server/API smoke passed in branch and PR validation runs. The browser workflow passed the corporate-action UI apply/reset journey, Trading Intelligence, mobile/accessibility and mock-auth persistence/isolation tests. Render ran the same 284-test build gate; Vite build and built-server smoke passed, the instance started and Render recorded the deployment as live. No error-level application logs were returned.
- Calendar coverage includes NSE Capital Market 2026, BSE equity/equity-derivatives 2026, Nasdaq 2026, and NYSE/NYSE Arca 2026–2028. BSE other segments, BSE 2027, NSE 2027 and Nasdaq 2027 remain uncovered; no venue's dates are borrowed to fill gaps.
- NSE CMTR/76941 and BSE Notice 20261019-9 provide the 2026-11-08 Muhurat cash-equity continuous-trading window: 14:20–15:30 IST for non-CAS securities. CAS securities follow a separate closing-auction sequence; NSE CAS continuous trading ends at 15:15. The NSE F&O 15:40 timing is not used for cash equities.
- The January 15, 2026 Maharashtra municipal-election closure is recorded independently for NSE and BSE with per-notice sources.
- The session API distinguishes a published Sunday special session from normal weekday hours. `withinRegularSessionWindow` remains false for special sessions; `withinSpecialSessionWindow` and `withinScheduledSessionWindow` represent the published segment-specific window. `tradingDayConfirmed` remains false.
- NYSE Arca remains core-session-only in the regular-session evaluator. A separately sourced 23/5 schedule reference effective 2026-12-06 is exposed in exchange metadata, but overnight/early/late availability, overnight trade-date assignment, session-designated order checks and extended-hours order eligibility are not executable decisions. Ad-hoc closures, halts, suspensions, auctions and intraday interruptions are not fully represented.
- Canonical SHA-256 manifests hash every normalized OHLCV row, interval and declared corporate-action adjustment treatment. Saved runs retain the full hash and summary manifest, not raw CSV rows.
- The adjustment treatment control defaults to `unknown_unverified`; explicit values remain `user_declared_unverified`. It does not apply transformations, verify provider methodology or supply corporate-action event data.
- The inherited instrument list stays reference-only/unverified; unknown tick/lot sizes remain null.
- Auto-deploy remains disabled. The GitHub-to-Render provider connection is still an infrastructure follow-up.
- Neon migration 0004 remains unapplied; private cloud paper persistence is not accepted. Live provider data and broker execution remain disabled.

Phase 1 is **in progress**, not complete. PR #45's user-supplied split and cash-dividend transformations and schema-v3 manifest hashing are merged and deployed, but their event facts remain explicitly user-supplied/unverified. PR #46's NSE Commodity Derivatives 2026 calendar is also merged and deployed. Remaining work includes provider/exchange-verified instrument ingestion, additional official calendar years/segments when published, independently verified corporate-action events, cash dividend accounting, comprehensive ad-hoc closure/halts coverage and canonical OHLCV quality gates. See [the instrument/exchange slice](docs/phase1-instrument-exchange-foundation.md), [exchange holiday calendar coverage](docs/phase1-exchange-holiday-calendars.md), [NSE commodity session calendar](docs/phase1-nse-commodity-session-calendar.md), [canonical dataset manifests](docs/phase1-canonical-dataset-manifests.md) and [the 13-phase v2 master plan](docs/trading-intelligence-v2-plan.md).
Last updated: 2026-11-26
Product: DarkFinmo — independent from FinPilot AI and DarkLight.
Current preview: https://darkfinmo-preview.onrender.com
Current Render service: `darkfinmo-preview`
Isolated repository: https://gitlab.com/darkfinmo/darkfinmo (private)
Active branch: `main`
Established preview source (verified in Render settings): `https://gitlab.com/darkfinmo/darkfinmo`, branch `main`. Source Health & Freshness panel code and later documentation updates are deployed on both Render services. Latest Render settings for both `darkfinmo-preview` and `darkfinmo-isolated-validation` show `healthCheckPath: /api/health` (validation setting update returned to live status at 2026-10-17T13:49:58Z). Public health JSON remains unobserved from this checking environment.
Historical market-data code/test baseline: `2bbd3dfeb4706842fe8d34b4521f720102859c51`; the current Phase 0 recovery/checksum hardening is tracked by the Phase 0 audit section below.

This roadmap is the project execution source of truth. A phase is not complete because the UI exists; its acceptance checks must pass against the running deployment and the actual supported data sources. Preserve accurate status labels; never claim forecasts, AI learning, live quotes, or security are proven without evidence.

## Active priority — Phase 1 functional website foundation

The user's current priority is to make DarkFinmo genuinely usable as a website before resuming Phase 0 backup/history work or advancing later backend/AI phases. Phase 0 remains open and paused. The detailed Phase 1 scope, research, acceptance criteria and implementation sequence are tracked in [PHASE1_WEBSITE_PLAN.md](PHASE1_WEBSITE_PLAN.md). This supersedes the prior ordering of work but does not erase the existing market-data workstream, now labelled Phase 1B.

Current Phase 1 usability slices are live on both Render services: accessible mobile navigation (`900c9c60`), fail-closed unknown-symbol handling (`85183dde`), watchlist removal (`c7e70663`), Research Desk shortcut for unmapped watchlist symbols (`13ce5d8b`), and narrow-screen watchlist action reflow (latest mobile CSS commit recorded in history). Both Render builds pass 98 tests with 0 failures and smoke success. The latest watchlist follow-up also normalizes legacy mixed-case symbols on removal and restores keyboard focus after the row disappears. New additions now reject duplicates regardless of stored symbol casing. Manual browser/device verification, GitLab CI identity verification, and the React build-pipeline gate remain open.


## Phase 1 React navigation migration — 2026-10-18

A review-only migration slice is prepared on GitHub branch `feat/phase1-react-vite-nav-shell` and draft PR [#2](https://github.com/mixmasti12-create/darkfinmo/pull/2). It is not merged or deployed. The live Render services continue to use this repository's `main` branch and the current `npm test` / `npm start` commands.

- React owns only the navigation shell in the existing `#sidebar` mount point. The prior page is preserved in `legacy-index.html`; the other page workflows and Node API routes remain unchanged.
- The existing router and React navigation coordinate with `darkfinmo:navigate` and `darkfinmo:page-changed` events.
- The Node server prefers `dist/index.html` when available, safely serves flat compiled assets from `dist/assets`, and falls back to the legacy page if no compiled output exists. The mobile drawer enhancer is injected only once in development or production.
- The feature branch includes pinned React/TypeScript/Vite dependencies, a lockfile, TypeScript validation, production compilation, existing tests, and a smoke test against a server serving built assets.
- GitHub Actions run `39113143036` passed dependency installation, typecheck, existing tests/smoke checks, production build, and built-server smoke checks for the navigation implementation. That run includes the documentation corrections that made the branch status current.
- Render build-command mutation is not available in the connected service tools. Do not activate the compiled client until an existing-service build command can be changed and verified on `darkfinmo-isolated-validation` first; never sync a new Blueprint blindly.
- GitHub/GitLab source sync is complete for the feature slice: the 18 touched files were compared byte-for-byte; the synchronized code remains on GitLab feature branch `feat/phase1-react-vite-nav-shell` under draft MR !1 and on GitHub under draft PR #2; subsequent documentation-only commits do not change the app code. The lockfile is present on both branches. Open gates: rerun checks after documentation sync, manual browser/device behavior, independently inspect public JSON, and later validate the Render build before deployment. No automatic push mirror is configured.

This is a migration foundation only. It does not prove browser-device acceptance, licensed market-data availability, forecast validity, authentication, durable persistence, or live trading. Preserve all demo disclosures and fail-closed data behavior.

## Required phase execution protocol

For every phase, in order: (1) audit repository code, tests, roadmap, live service configuration, latest commit, and deploy logs; label every acceptance gate passed, partial, blocked, or unverified; (2) research current official documentation, terms/licensing, quotas/costs, and safe alternatives before implementation; (3) write the phase's detailed plan and acceptance criteria into this roadmap; (4) implement the phase in one coherent batch where feasible while preserving the known-good live revision; (5) run automated, edge-case, and smoke tests, then confirm both Render services' actual build logs and final live commit; (6) update this roadmap with evidence and blockers. Do not advance to the next phase until the current phase's acceptance criteria pass. When an external permission, endpoint, credential, or service setting cannot be verified/changed with available tools, keep the gate open and document the safest alternative rather than claiming completion.


**Current app/config change:** `render.yaml` is committed at `e1abb82b`. The earlier health-check summary was committed at `d9f0f907`; the later recovery research and documentation corrections are recorded in the follow-up commits listed in the audit section below. Current Render settings now report `/api/health` on both services, including validation (service update returned live at 2026-10-17T13:49:58Z). The most recent full code-build logs for both show 97 tests, 0 failures, and smoke checks passed; the settings update itself did not emit a new test-log run. Phase 0 is now 6/10 major gates passed (60%). Off-host restore, filtered Git history, independent public JSON inspection, and manual provider/browser verification remain open.

## Phase 0 audit and execution plan — 2026-10-17

**Progress estimate: 6/10 major gates passed (60%).** This is a count of distinct acceptance outcomes, not repeated checklist entries. Passed: dedicated private application repository; preview cutover to that repository; both Render services deployed from current `main`; the latest full Render code-build logs report 97 tests passed, zero failures, and smoke checks successful; protected recovery archive/checksum implementation has automated regression coverage; `/api/health` is now configured in Render settings on both services. The verifier strengthens repeatable restoration but does not itself count as an off-host restore.

**Research:** Render documents HTTP health checks via service settings or Blueprint `healthCheckPath`; current settings now show `/api/health` on both existing services. A committed Blueprint does not by itself prove it was synced; in this case the live setting is independently confirmed from the Render service records. GitLab documents mirroring as the way to preserve commits, branches and tags; the dedicated repository's initial import is a fresh history, so filtered-history preservation remains outstanding. Public health/API URLs could not be fetched through the available web inspection tool, so no HTTP response body is claimed as observed.

**Implementation plan:** (1) retain the known-good Render baseline; (2) add a no-dependency recovery verifier that checks the SHA-256 sidecar, parses and validates the gzip/TAR structure, rejects path traversal, links, secret/dependency paths and missing application files, extracts into a temporary directory, and runs the recovered app's test command; (3) add automated fixtures for valid archives, the legacy nested layout, bad checksums, malformed TAR headers, excluded files, unsafe paths and lifecycle hooks; (4) document the exact recovery command and keep unproven operational gates open.

**Remaining external acceptance gates:** save a fresh protected archive outside GitLab/Render and execute the verifier against it; preserve a filtered DarkFinmo-only history mirror without FinPilot AI or DarkLight content; independently observe the public JSON endpoints and click through the provider panel in a browser. The Render connection confirms the health-check setting, but public endpoint payloads remain inaccessible to this checking environment and the recovery token value is not readable. These constraints are not represented as successful checks.

Official references: https://render.com/docs/health-checks ; https://render.com/docs/blueprint-spec ; https://docs.gitlab.com/user/project/repository/mirror/ ; https://render.com/docs/deploys.


## Current verified baseline

- [x] Established Render preview is connected to the dedicated private repository `darkfinmo/darkfinmo`, branch `main`, repository root; build `npm test`, start `npm start`. Current Render deployment records confirm the latest `main` revision is live on both services. The `/api/health` response now includes the actual Render Git branch and commit when supplied by the runtime, so the public endpoint can identify its deployed revision when directly reachable.
- [x] Set `/api/health` on the separate `darkfinmo-isolated-validation` service. Latest Render settings now confirm the path, and its settings-update deployment returned `live` on 2026-10-17.
- [x] Created a separate private repository and imported only DarkFinmo application/source files and tests to its `main` branch (initial import commit `9cada2b81e50147efc84dc8e4f3cc9bb968cb043`).
- [x] Isolated repository validated on Render service `darkfinmo-isolated-validation` at https://darkfinmo-isolated-validation.onrender.com. Commit `c5ef2af3ab2b3a7e9639fb7f2afbcc0bed34ede9` passed all 66 automated tests and the DarkFinmo smoke checks, and Render reports the service live. The recovery archive now supports both the old nested layout and the isolated root layout.
- [x] Switch the established `darkfinmo-preview` service to the isolated repository; Render settings verify the source/branch and its latest deployment is live. Render now has `/api/health` configured for that service, and the settings-only deployment completed successfully. [ ] Independently fetch and inspect the public JSON response; direct access from this checking environment is unavailable, so the payload is not independently observed here. [x] Configure `/api/health` on the separate validation service; the current Render settings readback confirms it and its settings update reached live on 2026-10-17.
- [ ] Preserve filtered DarkFinmo-only Git history; the initial import is a fresh commit and does not preserve the old mixed repository history.
- [x] Latest code validation: both Render build logs for commit `e05d2bc6` report 97 tests passed, zero failures, and successful DarkFinmo smoke checks.
- [x] Market Explorer now contains the Source Health & Freshness panel. It makes a live health request and BTC-USD quote request, shows provider status/reason plus exchange-trade, retrieval, validation and age timestamps, and marks equity/search metadata as configuration rather than proof of live availability. It also displays the branch/commit returned by `/api/health` when Render supplies them, for comparison with deployment records.
- [ ] Manually run the new panel in a browser and confirm actual public provider outcomes; Render deploy success alone does not prove all third-party feeds are reachable.
- [x] Research Desk displays UTC retrieval time separately from source publication date and exposes day/month/year time-window requests.
- [x] Crypto quote adapters check public Coinbase Exchange and Kraken last-trade snapshots for BTC-USD and ETH-USD; the UI distinguishes exchange trade time (`quotedAt`), source retrieval time (`retrievedAt`), and validation time (`checkedAt`). These are exchange-specific snapshots, not a consolidated quote.
- [x] Equity adapter validates daily OHLCV bars and labels historical data separately from a live quote; it requires a configured Alpha Vantage key.
- [x] Forecast API intentionally abstains/unavailable until a validated forecast engine is actually configured.
- [x] Protected source-archive endpoint exists; `DARKFINMO_SOURCE_BACKUP_TOKEN` is configured as a Render secret on both the legacy preview and isolated service. The token itself is not committed. A same-project recovery branch exists at commit `2bbd3df`.
- [x] Automated archive regression test decompresses the protected recovery response, checks that application/test/documentation files are included, and verifies `.git`, `node_modules` and `.env*` paths are excluded. This tests archive generation only; it is not an off-host backup or clean restore.
- [x] Browser recovery download computes a SHA-256 checksum when Web Crypto is available and saves a sibling `.sha256` file; the screen explicitly warns that a checksum is not a restore test.

- [ ] Download a fresh archive from https://darkfinmo-isolated-validation.onrender.com and store it outside GitLab/Render; restore-test it in a clean directory.
- [x] Create a dedicated private DarkFinmo repository independent from the mixed-name project and copy only DarkFinmo app/source files and tests.
- [ ] Transfer filtered DarkFinmo-only Git history separately without exposing or importing FinPilot AI or DarkLight history.
- [x] Cut over the established `darkfinmo-preview` service to the isolated repository. Current Render settings confirm both services use `darkfinmo/darkfinmo`, branch `main`, root directory blank, build `npm test`, start `npm start`, and health-check path `/api/health`.
- [x] Verified no-cost automated test/build gate: both Render services watch `main`, run `npm test` before deploy, and have recorded 66/66 tests plus smoke-check success on the latest previous code release. Render preserves the prior successful deployment if a build fails. [ ] A GitLab-native CI job is configured in `.gitlab-ci.yml`, but execution is blocked by GitLab's explicit identity-verification requirement (pipeline-creation API returned HTTP 400); no GitLab job ran. The Render-native build/test gate remains the release fallback, and merge-request/branch-protection enforcement is unverified.
- [ ] Independently exercise the running API and provider calls. Automated mocks alone do not verify provider availability or production market coverage.

## Phase 0 — Validation health-check configuration (verified in Render settings, 2026-10-17)

**Audit:** Latest Render readback now shows `healthCheckPath: /api/health` on both existing service records. Validation's latest service settings were updated at 2026-10-17T13:49:58Z and the corresponding deployment record is `live`. The latest app/config revision remains on both services.

**Research:** Render's official Health Checks docs say HTTP checks GET the configured path and consider 2xx/3xx within five seconds healthy. Render supports Dashboard Settings or Blueprint `healthCheckPath`. Its Blueprint spec allows an existing resource to be adopted by exact service name, but changes apply on Blueprint sync; a file commit alone does not update service settings. Do not manage a service from multiple Blueprints. References: https://render.com/docs/health-checks ; https://render.com/docs/blueprint-spec ; https://render.com/docs/infrastructure-as-code.

**Implementation:** Commit `6d183206ae528fc24b3bcb7cd971e01695909ae5` recorded the researched plan; commit `e1abb82b0748aad0f05b4c8b7ef7c58be85b3ee4` added `render.yaml` with the two matching service names, private repo, `main` branch, Node runtime, Singapore region, Free plan, `npm test` / `npm start`, one instance and `healthCheckPath: /api/health` for both. Secrets, environment variables, IP allow-lists, domains and unrelated resources are not declared. Repository readback exactly matched the committed YAML.

**Deployment and acceptance status:** Render's available connector did not expose a service-settings mutation or Blueprint-sync action, so the YAML itself was not assumed to apply settings. The live Render service records now show `/api/health` on validation and a `live` service-update deployment; this closes the health-check configuration gate. The latest independent public URL open was inaccessible, so the HTTP response body and provider panel remain unverified. Dashboard: https://dashboard.render.com/web/srv-db97348473hc73b0n890.

## Phase 0 — GitLab-native CI recovery (configured, execution blocked; 2026-10-17)

**Audit:** The dedicated repository's main tree did not have `.gitlab-ci.yml`. Project metadata shows shared runners are enabled. The repo's `package.json` has no dependencies and `npm test` runs the complete Node test suite plus `smoke-test.mjs`.

**Research and cost decision:** GitLab's official documentation states Free namespaces receive 400 instance-runner compute minutes per month, and jobs stop when the quota is exhausted. To minimize cost, exactly one Linux job is configured, with no dependency install, cache, artifacts, secrets, API calls, or second provider. We will not purchase additional minutes. References: https://docs.gitlab.com/ci/pipelines/compute_minutes/ ; https://docs.gitlab.com/ci/quick_start/tutorial/.

**Implementation:** Commit `4b5a213d529c7fd6237281ccef58941c990a98ee` added root `.gitlab-ci.yml`, which runs `node --version`, `npm --version`, and `npm test` on merge-request pipelines and pushes to the default branch only. This makes the intended test job configuration available for later execution without adding runtime dependencies.

**Verified blocker:** GitLab push pipeline `2958504765` for commit `4b5a213d` was marked failed immediately and contains zero jobs. An explicit pipeline creation request returned HTTP 400 with: `Identity verification is required in order to run CI jobs`. This is an account-level prerequisite, not a test failure. No job ran, so GitLab CI acceptance is **blocked/unverified**, not passed. Do not attempt to bypass GitLab's identity verification.

**Alternative release gate:** Both Render services have a Render-native build command `npm test`; the last fully verified app release `e05d2bc6` recorded 97/97 tests and smoke checks passing on both. Continue using Render's test-before-deploy gate as the available no-new-provider fallback; independently verify the newest deployment after commits. A green GitLab merge-request status and branch-protection enforcement remain unavailable until GitLab permits jobs to run.

**Acceptance criteria:** After the account-level requirement is completed in GitLab, a new pipeline must create a real test job, execute the full `npm test`, and pass before this gate can be marked complete. A failed empty pipeline, a config file alone, or Render tests alone do not satisfy GitLab-CI acceptance.

## Phase 0 — Source isolation, recovery and CI (in progress)

1. Preserve the current successful Render preview and its source revision.
2. Save a current source archive outside the hosting provider and Git host; test extraction and `npm test`.
3. A separate private repository now contains only the DarkFinmo application and tests. Its initial source-import commit does not yet preserve filtered history from the legacy mixed repo. Do not move FinPilot AI production or DarkLight code into it. Keep secrets out of archives and commits.
4. A separate free Render validation service and the established `darkfinmo-preview` are both configured from the isolated repository. Latest full code-build logs report 97 tests, 0 failures, and successful smoke checks on both. Both Render settings now have `/api/health`; direct public URL inspection from this checking environment remains unavailable, which does not prove an outage.
5. Use the current Render-native build/test gate for every commit to `main`: both services run `npm test` before deploying. This path requires no external CI account authorization and has recorded 66 passing tests plus smoke checks. Do not describe it as a pull-request check; independent branch/PR status checks remain a future optional enhancement.
6. Update repository/service names and documentation so the two products cannot be mistaken for one another.

Exit criteria: an independently restorable source copy and history exist; the separate repository can run tests; the Render main-branch build/test gate has a real completed result; the isolated preview is verified from the intended source. A standalone PR status check is not part of the current no-cost gate.

## Phase 1B — Timestamped, licensed market data (implementation validated; external acceptance open)

### Research and source decision — 2026-10-17

Do not replace licensed stock feeds with unofficial exchange scraping. NSE's official policy governs data use and redistribution. Alpha Vantage grants personal, non-commercial use unless agreed otherwise in writing. Coinbase's Market Data Terms (last updated August 7, 2026) limit use to personal/research and prohibit public display/redistribution to third parties without prior express written consent; they also restrict using its data to train or improve AI/ML systems. Kraken says prior permission is required for some uses, including non-personal commercial use of public-endpoint data. DarkFinmo therefore fails closed by default for these three providers. Public API access and test fixtures do not prove public-display rights.

References: https://www.nseindia.com/static/market-data/nse-data-policy ; https://www.alphavantage.co/terms_of_service/ ; https://support.twelvedata.com/en/articles/5332349-commercial-and-personal-usage ; https://www.coinbase.com/legal/market_data ; https://docs-legacy.kraken.com/api/docs/guides/global-intro/ .

### Detailed phase plan and implementation record

1. [x] Define a versioned, shared provenance contract for instrument, asset class, exchange, currency, interval, provider, source time, retrieval/receipt time, validation time, freshness, cache age, quality flags, verification status, and data-use rights status.
2. [x] Attach schema version 1 provenance to both supported public crypto source records. Preserve trade, retrieval, validation, freshness and cache metadata; never call these consolidated quotes. [x] Public API calls are blocked unless both provider approval flags are explicitly set after rights review.
3. [x] Attach provenance to historical equity bars while keeping the latest bar date date-only. Unknown exchange and listing currency remain null. [x] Public retrieval is blocked until Alpha Vantage application-use rights are confirmed and the explicit approval setting is enabled.
4. [x] Add provenance to API-submitted historical series and browser-local CSV data. User-supplied series show their actual receipt/validation time, no invented provider retrieval time, and unverified source status.
5. [x] Add automated schema and integration regressions, including malformed timestamps, impossible dates, placeholder currency, cache age, failed/unverified sources, and rights status.
6. [x] Render build verification: the provenance integration release (`e37636dc`) passed 93 tests; the newer fail-closed provider-permission release (`cb65d906`) passed 97/97 tests, zero failures, and smoke checks on both preview and validation services. No real market provider was enabled by these test flags.
7. [ ] Independently observe live responses from the public deployed endpoints and manually click through the Source Health & Freshness, equity-history and CSV-import screens. The current checking environment cannot resolve/fetch the public Render URLs, so no public provider result is claimed as observed.
8. [x] Implement fail-closed default gates for Coinbase, Kraken, and Alpha Vantage. [ ] A human must still confirm applicable permissions/terms before setting any approval variable; the production flags are deliberately not enabled.
9. [ ] Independently inspect deployed health/market-source JSON responses and manually verify the browser panels; the public Render URLs remain inaccessible from this check environment.
9. [ ] Add more providers only after documented permitted use, quotas, timestamps, currencies, cache behavior, and fallback behavior are verified. Do not scrape NSE or other exchange web pages without permission.

10. [x] Add permission-gated default behavior: unapproved Coinbase/Kraken quote requests and Alpha Vantage history requests stop before an upstream call; the APIs expose a clear permission-pending state. Only test fixtures set explicit approvals; production permission variables remain unset.
**Acceptance boundary:** the data contract and code regressions are implemented and build-tested; Phase 1 is not fully accepted until public provider reachability and applicable data-use rights have independent evidence. Forecast generation remains disabled; provenance is not a trading signal.

## Phase 1B follow-up — Google-first, zero-cost research (implemented and build-verified)

### Research findings — 2026-10-17

- Google Search documents that automated queries/scraping without express permission violate its search spam policy and Terms of Service. DarkFinmo will use user-initiated Google pages in a normal browser tab; it will not proxy-scrape Google or bypass access controls.
- Google's Finance disclaimer says market information may be delayed/unverified and restricts copying, modifying, downloading, storing, reprocessing, transmitting or redistributing that data, including commercial use, without prior written consent. Google Finance may be opened for the user to inspect, but its quotes will not be automatically ingested, cached, or republished by DarkFinmo.
- Existing public SearXNG instances are free/keyless but are third-party services subject to uptime and rate limits. They must become an explicitly optional fallback, not the default or a critical dependency. The default research route should work even if the DarkFinmo search endpoint and every metasearch node are unavailable.

Official references: https://developers.google.com/search/docs/essentials/spam-policies ; https://policies.google.com/terms ; https://www.google.com/intl/en_uk/googlefinance/disclaimer/ ; https://support.google.com/websearch/answer/2466433?hl=en.

### Detailed implementation plan and acceptance criteria

1. [x] Make the Research Desk default action open a Google Search results tab directly from the user's click. Reuse the query and provide a Google time-window filter where supported. Do not fetch Google Search pages from DarkFinmo.
2. [x] Put direct Google Search, Google News and Google Finance links first. Keep Bing, DuckDuckGo, Brave and Wikipedia as visible alternatives; no single search service is required to launch a research session.
3. [x] Move the current SearXNG proxy flow behind a separate opt-in control named as an optional community metasearch. Its failure does not block Google Search, source-note capture, or export.
4. [x] Add local-only evidence capture for a user-supplied original source URL, title, optional publication date, and the user's own notes. Record capture time separately from publication date. Reject malformed/non-HTTPS URLs and overlong inputs. User-entered sources, dates, and notes remain unverified.
5. [x] Users can remove source notes and export the local source-note collection as JSON. Notes are not sent to a server or external provider by default.
6. [x] The UI warns against copying/storing Google Finance quote data without permission. Google Finance is a user-directed research destination, not a quote backend. User-supplied CSV remains the no-key path for numeric historical-series analysis.
7. [x] Smoke/regression checks cover Google-first navigation, no required search API call on the default action, the optional metasearch control, local evidence storage/export, and non-verification disclosures.
8. [x] Final release `e05d2bc6` is live on both Render services. Both build logs report 97 tests passed, zero failures, and successful DarkFinmo smoke checks.

**Verified result:** the default Research Desk action opens Google directly and does not call `/api/v1/research/search`. The optional SearXNG feature remains available only after a separate user click. Locally stored notes can be removed and exported. The default workflow still needs a browser/network connection to Google itself, and the result contents are not automatically imported.

**Zero-cost acceptance rule:** no API key, paid plan, server-side Google scraping, or public metasearch uptime is required to open Google research, record source notes locally, or use CSV historical analysis. This does not make Google Finance's displayed market prices legally available for automated ingestion; provider/data licensing remains a separate gate.



1. Establish a shared data record contract with instrument, exchange, currency, interval, provider, source quote/bar time, source retrieval time, validation time, freshness, cache age and quality flags.
2. [x] Implement a visible Source Health & Freshness panel in Market Explorer. It runs an actual `/api/health` check and a BTC-USD source request, displays provider statuses/errors/timestamps and source coverage, and labels equity/search configuration separately from live-tested feeds. [ ] Browser click-through and real-provider availability still need verification.
3. Keep crypto and equities separate; do not label exchange last trades as consolidated quotes. Never fabricate a retrieval timestamp when a request failed.
4. Expand source coverage only after official docs, current quotas, intended-use/display/redistribution terms and timestamp semantics are reviewed.
5. Keep equity data unavailable when the data key or rights are absent. Do not scrape NSE or other exchanges without permission.
6. Test timeouts, stale data, source disagreement, rate limits, malformed records, provider outage and cache behaviour.
7. Validate current API outputs in the deployed service, not just mock tests.

Exit criteria: every displayed live datum has traceable provenance, correct UTC timestamps, currency and interval; stale/failed sources cannot trigger analysis as if valid; all limitations remain visible.

## Phase 2 — Durable storage and authentication

- User authentication, secure sessions, logout and account recovery.
- Database-backed, user-scoped watchlists, portfolios, forecasts and paper-trading records.
- Migrations, validation, least-privilege access, backup/export and restore tests.
- Do not use ephemeral service disk for durable user records.

Exit criteria: data survives restart/redeploy; cross-user access tests pass; backup restoration is demonstrated.

## Phase 3 — Real research, charts and One-Click Analysis

- Replace illustrative price paths with traceable supported market data or clearly labelled user-supplied history.
- Show source, as-of timestamps, data frequency, currency, missing periods and stale state.
- Calculate descriptive indicators (returns, moving averages, volatility, drawdown) without presenting them as forecasts.
- Improve mobile navigation, prominent search, result citations and source-quality checks.

Exit criteria: each graph and calculation can be reproduced from visible input records; no fictional price is shown as live.

## Phase 4 — Reproducible paper trading

- Correct order lifecycle, validation, fills, cancellations, positions, cash and append-only trade ledger.
- Model fees, applicable taxes and slippage using documented dated assumptions.
- Enforce chronological fills; do not use unavailable future prices. Daily bars support daily simulation, not purported tick/intraday execution.
- Test a ₹1,000 account, invalid orders, insufficient funds, restarts and reproducible P&L.

Exit criteria: independent replay reproduces order events and account balances; there is no real-broker execution in this phase.

## Phase 5 — Forecast engine and strategy evaluation

- Start with simple baselines; define the prediction target and horizon.
- Use chronological train/validation/test splits and walk-forward evaluation, avoiding leakage and repeated tuning on the final test set.
- Freeze forecast-time inputs, model version and issue time; settle against later timestamped observations.
- Report sample size, test window, uncertainty/calibration, error metrics, drawdown, turnover and performance after costs.
- Abstain when evidence or data coverage is insufficient.

Exit criteria: a third party can reproduce out-of-sample results; no accuracy/profitability claim without evidence.

## Phase 6 — Agent Council

- Quant researcher: evidence-based signals and features.
- CFO: costs, expected outcomes, assumptions and budget constraints.
- Risk officer: stale data, exposure, downside and loss limits.
- Judge: contradictions, evidence references and abstention rules.
- CEO: final traceable decision brief with uncertainty.

Exit criteria: each agent actually executes its defined module/model/tools and records provenance. Static demo text must not be called live AI.

## Phase 7 — Measurable learning

- Record immutable forecasts, source cutoffs, outcomes, strategy version and net simulated results.
- Compare candidates against the same baselines, periods and costs.
- Keep untouched evaluation data separate from tuning; require controlled, reversible promotion.
- Never treat self-reported scores or a short winning streak as proof of learning.

Exit criteria: every claimed improvement has out-of-sample evidence, sample size, risk context and reproducible comparison.

## Phase 8 — Security, compliance and limited beta

- Run authentication/session, authorization, input, rate-limit, secret and audit checks.
- Verify database and source recovery, deployment rollback, monitoring and mobile journeys.
- Review data licensing and India-specific financial regulatory obligations before offering personalised recommendations or performance claims.
- Start as a paper-only beta; real broker execution requires a separate review and approval.

Exit criteria: security and restore tests pass, data terms are documented, supported functionality is honestly described, and no unvalidated forecasting or trading feature is marketed as live.

## Non-negotiable constraints

- Aim for ₹0 additional spend where practical; verify current free limits and restrictions before depending on a service.
- Never scrape exchange websites in violation of published terms.
- Never mix DarkFinmo with FinPilot AI or DarkLight.
- Never claim 80–90% forecast accuracy, profitability, live market coverage, autonomous learning or production security without measured evidence.
- Every online record gets a real retrieval timestamp; source publication/trade/bar timestamps stay distinct.


## Phase 0 follow-up — off-host backup research and access limits (2026-10-17)

**Audit starting point:** before this recovery follow-up, `main` was at `ccb5a04ddb817cc633fbcb0c71647a88e691625c`. The research note was committed as `7817d6321c0cd5ad3c50b64cfd0208790a431fda`, then its pipeline reference was corrected in `63d8781f231f7e37571e6965a084ba381178be41`. Both `darkfinmo-preview` and `darkfinmo-isolated-validation` are live on this revision, and current Render service records show `/api/health` on both. Each service's latest build log contains the existing recovery-verifier regression tests; the deployment remains healthy at the service/deploy metadata level. GitLab pipeline [#17](https://gitlab.com/darkfinmo/darkfinmo/-/pipelines/2958644765) for the research-note commit `7817d632` failed before any job ran (the job list is empty) because account identity verification is required; Render's build-and-test-before-deploy remains the working validation path.

**Research findings:**
- GitLab's repository archive API can export the source tree at a ref, but a source archive is not Git history. Access to this private project requires authenticated access. GitLab's project export API supports a broader project export, and GitLab push mirroring can preserve commits, branches, and tags, but setting up a mirror requires destination credentials and repository/mirroring settings that are not available through the connected GitLab actions in this environment.
- The protected runtime archive route is `GET /api/v1/recovery/source.tar.gz` with a bearer token. The token is intentionally stored as a Render secret and is not readable through the current connector. The browser inspection tool cannot fetch the two Render JSON endpoints; this is an inspection-tool limitation, not evidence that the services are down. Do not remove authorization, expose the token in a URL, or claim a backup was downloaded.
- Codeberg's current FAQ says it does not offer general private hosting as its primary purpose and discourages private/proprietary use. Do not move DarkFinmo's private source there as a supposedly dependable free backup. Keep the project private and use a destination with explicitly suitable private-repository terms.
- Zero-cost safe path remains: use authenticated owner access to download the protected archive and its SHA-256 sidecar (or use GitLab's authenticated source archive for code-only recovery), save both locally/off-host, then run `node scripts/verify-source-backup.mjs <archive.tar.gz>` in a clean Node.js/npm environment. A genuine verifier run against a newly downloaded archive is still required.

**Gate decision:** No off-host archive or external history mirror was produced in this run, and no clean restore was executed. Keep those gates open; do not raise the Phase 0 count above 6/10. The available connection cannot safely provide the owner's recovery token or upload an authenticated backup to a destination without user-controlled credentials/access. The next executable owner-controlled operation is to download the protected archive and checksum in the authenticated recovery panel, then run the documented verifier; after that, continue with filtered Git-history preservation and direct public endpoint/browser checks.

Official sources:
- GitLab repository archive API: https://docs.gitlab.com/api/repositories/
- GitLab project import/export API: https://docs.gitlab.com/api/project_import_export/
- GitLab repository mirroring: https://docs.gitlab.com/user/project/repository/mirror/
- Codeberg FAQ/private repositories: https://docs.codeberg.org/getting-started/faq/

## Phase 1 — GitHub Actions fallback (executed; GitLab CI still blocked; 2026-10-18)

**Why this route:** GitLab's main pipeline failed before starting a job and direct pipeline creation returned HTTP 400: `Identity verification is required in order to run CI jobs`. No GitLab job ran. Render's main-branch build/test gate remains the release check for the live services.

**Workflow:** `.github/workflows/ci.yml` pins `actions/checkout` v7.0.1 and `actions/setup-node` v7.1.0 release commits, uses Node.js 22, and runs on branch pushes, pull requests, or manual dispatch. The migration branch runs exact dependency installation, strict TypeScript validation, the existing app test/smoke suite, a Vite production build, and a Node-server smoke test against the built assets. It also contains a narrowly scoped step to persist the generated lockfile on the migration branch only.

**Verified repository and access status:** private GitHub repository `mixmasti12-create/darkfinmo` is accessible through the connected integration. GitHub Actions run [39113627419](https://github.com/mixmasti12-create/darkfinmo/actions/runs/39113627419) completed successfully for the migration branch. The same migration slice has been copied into GitLab feature branch `feat/phase1-react-vite-nav-shell` and verified byte-for-byte across all 18 changed files; the GitLab feature branch carries the same reviewed source and documentation as the GitHub feature branch. Draft reviews are open at [GitHub PR #2](https://github.com/mixmasti12-create/darkfinmo/pull/2) and [GitLab MR !1](https://gitlab.com/darkfinmo/darkfinmo/-/merge_requests/1). Neither is merged. Automatic GitHub push mirroring is not configured.

**Cost:** GitHub Actions usage remains on the private repository; no paid service or new data provider was added. Keep source private and secrets out of source/chat. Official references: https://docs.github.com/en/billing/concepts/product-billing/github-actions and https://docs.gitlab.com/user/project/repository/mirror/push/.

**Acceptance status:** the GitHub migration-branch test/build gate has passed; GitLab-native CI remains blocked before jobs, and automatic push mirroring is not configured. These are separate statuses. Render preview and validation still deploy from GitLab `main` with the existing `npm test` / `npm start` commands. Do not merge or activate the compiled client until the current draft checks remain green, browser checks have been performed, and the validation service's build command can be safely changed and verified before preview.


## Phase 1 — React preview browser acceptance checkpoint (verified 2026-10-18)

**Status: automated browser and isolated-build gates passed; Phase 1 remains in progress.**

- The dedicated Render service `darkfinmo-react-validation` (free plan, autodeploy off) now builds and serves the React/Vite bundle from GitLab feature branch `feat/phase1-react-vite-nav-shell`. The verified deployed revision is `2440c3eb67c05482149c2fb21bb2eba5ad5be28a`; Render deploy `dep-dba97d7btjjs73e9jof0` is live.
- Render build logs for that revision report 98 tests passed, zero failures, DarkFinmo smoke checks passed, Vite production build succeeded, and built-server smoke checks passed.
- GitHub CI for the React feature revision passed typecheck, tests/smoke checks, production build and built-server smoke checks. GitHub run: https://github.com/mixmasti12-create/darkfinmo/actions/runs/39116084687.
- Deployed Playwright suite at https://github.com/mixmasti12-create/darkfinmo/actions/runs/39116478289 ran 30 checks across desktop Chromium and a mobile-sized, touch-enabled Chromium context: 29 passed, zero failed, 1 intentionally skipped (the mobile-only drawer-interaction test in the desktop project). It covers global search -> known demo analysis; unknown-symbol abstention; Market Explorer filtering; a valid local paper order without any live order API call; watchlist add/remove; risk sizing; direct Google-first Research Desk search; CEO/Judge disclosures and local forecast logging; CSV preview/analysis/chart; rejection of fewer than 20 CSV rows; theme toggle; and no horizontal page overflow at 360, 390, 768, 1280 and 1440 CSS-pixel widths.
- Browser testing found and fixed the `renderPortfolio is not defined` exception. Portfolio Studio now refreshes by calling the existing `renderWatchlist()` function, with a regression assertion in `smoke-test.mjs`. The paper-order test now uses the fictional `DARKFINMO-DEMO` instrument priced within the browser-local ₹1,000 demo cash; it does not bypass the app's insufficient-funds check.
- The browser also verified that the React navigation mount signal prevents legacy health checks from updating missing sidebar nodes before React mounts.

**Do not overstate this milestone.** The existing `darkfinmo-preview` and pre-existing `darkfinmo-isolated-validation` Render services are unchanged and continue to use `main` with `npm test`; the compiled React client has not been activated on them. The new `darkfinmo-react-validation` service is a separate validation route, not a production cutover. GitLab-native CI remains blocked by account identity verification (the pipeline is created with zero jobs); GitHub Actions plus the isolated Render build are the working gates. Real Android Chrome and iOS Safari hardware checks, direct provider/source-health click-through against public services, independently observing the public API JSON, durable auth/storage, live licensed data, and validated forecasts remain open.

**Next Phase 1 slice:** use the passing validation service to migrate one small, high-value interaction at a time (starting with the global search header) into React while preserving the legacy analysis/data handlers through a tested event contract. Keep PR #2 draft and retain the legacy fallback until the migrated interactions have matching browser coverage. Do not merge or modify existing Render service settings as part of this checkpoint.


## Phase 1 update — React global search and breadcrumb (verified 2026-10-18)

The next two small UI slices are complete on the feature branch and in the isolated compiled preview:

- **Global search fields:** React renders the input and Analyze button inside the original `#globalSearch` form node. The native form element and its submit handler remain in place; the existing analysis flow is preserved.
- **Breadcrumb title:** React renders the active page label and listens for the established `darkfinmo:page-changed` event. The legacy router no longer writes into the React-managed breadcrumb.
- **Source CI:** https://github.com/mixmasti12-create/darkfinmo/actions/runs/39117342378 passed typecheck, 98 tests/smoke checks, Vite build, and built-server smoke checks.
- **Render validation:** deployment `dep-dba9gjmq1p3s73ar9510` is live at source revision `c6445c2a48bc88e3cce7e436ab8691e7fa5364f6`. Render reported 98 tests passed, 0 failed, successful production build, and passing built-server smoke checks.
- **Deployed browser acceptance:** https://github.com/mixmasti12-create/darkfinmo/actions/runs/39117441752 passed with 29 passed, 0 failed, 1 intentional skip. This re-ran navigation, breadcrumb title, global search, CSV, paper-trading demo, watchlist, risk, research, settings, and five responsive widths on desktop and mobile-sized Chromium.
- The React feature is still incremental: core page renderers, market/analysis logic and form workflows remain in the legacy inline script by design. This checkpoint is not full React migration or production readiness.
- The established `darkfinmo-preview` and pre-existing `darkfinmo-isolated-validation` Render services remain on `main`; only the separately named validation service runs the compiled React client. Draft PR #2 remains unmerged.

**Next Phase 1 slice:** migrate the topbar theme toggle through an explicit custom-event contract. Preserve the settings-page toggle and `localStorage` persistence, test both entry points on desktop/mobile, then select the next workflow from the roadmap. Continue using the feature branch and isolated preview until parity tests pass.


## Phase 1 update — React theme toggle (verified 2026-10-18)

- React now owns the theme icon label within the existing `#themeBtn` host using `src/theme-toggle-label.tsx`. The existing click/settings handler still controls the body theme and writes `darkfinmo-theme` to localStorage, then emits `darkfinmo:theme-changed`; React updates the label from that event. There are no remaining legacy `#themeBtn` text writes.
- GitHub source CI: https://github.com/mixmasti12-create/darkfinmo/actions/runs/39117949236 passed typecheck, all 98 tests and smoke checks, Vite production build, and built-server smoke checks.
- Render deploy `dep-dba9kkbbc2fs73aj7lhg` is live at revision `198678e5c54889ffa45ef937d0e32698d80df41a`; the build passed 98 tests, 0 failed, and the compiled-server smoke test.
- Deployed Playwright run: https://github.com/mixmasti12-create/darkfinmo/actions/runs/39118005606 passed 29 tests, 0 failed, 1 intentional skip across desktop and mobile-sized Chromium. The theme test checks the topbar control, Settings control, label synchronization and persistence across reload.
- The isolated validation service remains a test-only preview; the original `darkfinmo-preview` and pre-existing `darkfinmo-isolated-validation` continue to use `main`. Draft PR #2 remains unmerged.

**Next Phase 1 slice:** migrate the mobile navigation trigger/controller through an explicit React-to-router contract and retain the existing focus, Escape-to-close, backdrop and page-change checks. Use the existing Playwright mobile interactions as acceptance tests; do not replace the legacy controller until parity is proven.


## Phase 1 React migration — final isolated browser acceptance (verified 2026-11-08)

- The incremental React/Vite client now builds and runs on the dedicated free Render validation service. Latest deployment `dep-dboc5qmc6qcc73d87l0g` is live at `1bfa4cf2bf64be2f1289743fb4bd8f3cf6bffdcb`; Render logs report 111 tests passed, zero failures, application smoke checks, Vite production build and built-server smoke all successful.
- GitHub source CI [42511579199](https://github.com/mixmasti12-create/darkfinmo/actions/runs/42511579199) passed.
- Cross-browser browser acceptance [42511579277](https://github.com/mixmasti12-create/darkfinmo/actions/runs/42511579277) passed 62 tests, zero failures, two intentional skips, across desktop/mobile Chromium and WebKit.
- Axe scanned 10 primary screens in both dark and light themes across all four profiles: 80 scans, zero violations. Accessibility traversal requests reduced motion and waits for the page transition's final opacity. The app supports `prefers-reduced-motion`.
- The browser run did not create Neon Auth test accounts. Authentication, database/RLS and durable user data remain unverified/unconfigured. Physical Android/iOS hardware testing remains unverified.
- Existing public `darkfinmo-preview` and main validation services have not been changed; they remain on GitLab `main`. A reviewed Blueprint exists for a one-service preview cutover, but it is not yet approved or applied.

**Current status:** isolated React build and automated cross-browser/accessibility gates passed. Phase 1 is still in progress until the preview cutover is safely reviewed and verified, and remaining physical-device/account gates are explicitly handled. The AI Scientist roadmap remains a separate documented expansion; Data Studio v1 is next after this website foundation release.


## Phase 1 React preview cutover — plan refreshed, not applied (2026-11-08)

After the isolated React deployment and cross-browser/axe acceptance passed, the Render Blueprint was replanned against current GitLab feature branch head `af87339fbd06c1a20772ec49e3e243d4db77691c`. Planned sync `exe-dboca4rrjlhs73b18nmg` targets only the existing `darkfinmo-preview` service. It proposes switching branch from `main` to `feat/phase1-react-vite-nav-shell`, using the validated locked build/typecheck/test/Vite/built-server command, disabling auto-deploy, and unsetting the legacy Node-service `staticPublishPath: public` field. It preserves free Singapore plan, URL, `npm start`, `/api/health`, and existing environment values; no new resources or manual environment variables are proposed.

**This sync is planned but not approved/applied.** The public preview remains on `main` until the exact plan is reviewed and explicitly authorized. The separate main-branch validation service remains available for rollback.


## Trading Intelligence upgrade — 10-phase execution plan (2026-11-23)

**User-selected priority:** Upgrade DarkFinMo using the architecture study of the MIT-licensed Day Trader Skill project. This is a DarkFinMo-native implementation, not a blind installation or a copy of the original repository. Do not start unrelated work until this upgrade sequence has been completed and accurately reported.

**Active branch:** `feat/trading-intelligence-v1`, based on verified `main` commit `1ff616899e7380cf89680afbd8e230660bab4f99`. Keep changes isolated from `main`; do not change Render or the Neon default branch as part of implementation.

### Ten phases

1. **Trading Core and Market Intelligence:** instrument OHLCV model, timezone-aware timestamps, user-supplied data import, provenance and technical scan strategies.
2. **News and Company Research:** original-source links, timestamped user evidence, company disclosure research and source verification; later provider integrations require coverage and use-rights review.
3. **Entry and Exit Planner:** completed-bar trigger semantics, explicit entry/stop/target, expiry and invalidation.
4. **Time Machine:** chronological backtests, next-bar entries, fees/slippage, adverse same-bar stop/target handling, fixed-rule walk-forward folds, reproducible block-bootstrap and entry-time regime studies.
5. **Risk Intelligence:** maximum per-trade and daily loss, position exposure, trade count, price/data staleness and entry/exit distinctions.
6. **Position Sizing:** loss, exposure, cash, costs and instrument lot/quantity-step constraints.
7. **Forecast Evaluation:** prospective UP/DOWN/HOLD outcome journal, maturity reconciliation and scoring. No simulated account, cash balance, order ticket or paper execution.
8. **Alerts and Monitoring:** price/time conditions, de-duplication and explicit statement of whether background delivery is configured.
9. **Financial Intelligence and Disclosures:** permitted primary-source company financial statements, earnings and insider/institutional disclosures with market-specific coverage.
10. **Trading Scientist Council:** evidence-linked specialist reviews, independent risk officer and skeptical reviewer; agent opinions cannot bypass deterministic risk.

### Phase status rules

A phase is complete only after source implementation, typecheck, unit tests, build, built-server smoke tests, browser acceptance where UI changes, and isolated persistence/provider checks where applicable. A code file or green unit-test suite alone is not full deployment acceptance.

**Current initial implementation batch (branch only):** Trading Engine v1, CSV validation, rule scanner, chronological backtester, moving-block return simulation, position sizing, risk validation, simulated fill/accounting primitives, deterministic council, React Trading Intelligence workspace, dedicated paper/research database migration and regression tests have been added to the feature branch. All are pending CI and browser acceptance. The new migration is not applied to any Neon database by this code change. The SQL includes an account-scoped transaction lock plus database-side cash and long-inventory validation; isolated Neon acceptance is still required. The local and cloud paper ledger calculations expose current-day buy-entry counts and realized losses, and the risk gate takes the greater of ledger-derived and user-entered activity.

### Non-negotiable safeguards

- Keep FinPilot AI and DarkLight independent.
- Retain DarkFinMo provider data-use-rights gates. Public endpoint accessibility is not permission to display or redistribute.
- User-supplied market files stay marked unverified until source and rights are established.
- Never label historical data as live or a backtest/simulation as a forecast.
- No paper-trading or real-order routes, credentials, simulated account balances or broker execution. Historical backtests and scenario analysis are research outputs, not account activity.
- Cloud persistence uses owner-only RLS. Apply and test migration 0004 only on the isolated validation branch before seeking any default-branch approval.
- Keep existing Render preview, production services and Neon default branch unchanged until the upgrade passes its independent release gates.

