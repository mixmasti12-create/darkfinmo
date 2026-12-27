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


### ECAI continuation status
The Device Capability Profiler now isolates throwing browser API access and preserves valid independent observations. Its dedicated Chromium qualification has passed on the latest clean-base successor head, while the broader standard CI and browser suites remain in progress. Account-switch specialist browser acceptance is being added as a separate ECAI-0 evidence class; the final exact clean-base successor checks are pending. These are synthetic/CI browser results, not real-device or P9 owner verification.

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

### Execution-plan priority
Keep answer-first chat/search correctness first. The passing feature-branch receipts above are implementation evidence only; preserve the distinction between planned, implemented, unit-tested, synthetic/browser-accepted, owner-verified and deployed states. Do not mark P0 complete until the integrated change is merged under governance and end-to-end owner acceptance confirms a useful answer, source links, timestamps, limitations and evidence status in the originating chat turn.

---

> **Plan supersession notice — 22 December 2026:** Use [DarkFinMo Master Execution Plan — Backend-First Entity Core](./DARKFINMO_MASTER_EXECUTION_PLAN_2026-12-22.md) as the governing architecture and acceptance record. The entire pre-existing roadmap P0–P10 must be completed first: current chat/search and scheduler work, provider-independent research, Entity Core orchestration/BCL, dynamic specialist factory, six-employee real-work acceptance, existing local-first/browser model path and deterministic capabilities, Evolution, reliability/security/recovery, finance and non-finance proving, and final owner verification. The new backend-first Model Centre is a later P11 initiative; provider cutover is P12. Browser WebLLM remains the current path while its reliability work completes. No backend migration may displace unfinished prior roadmap work.

**Verified baseline at plan reconciliation:** GitHub `main` `d7557d94d38cdb83fda96f6808a91577c651ee77`; Render is live on that exact SHA via `dep-dckru6s9v7es739ju7n0`. This is a dated checkpoint; reverify live source before every continuation.

---

# Entity Core Intelligence Platform — Execution Plan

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


**Plan version:** 1.0  
**Created:** 14 December 2026  
**Project:** Existing DarkFinMo repository and website only  
**Status:** Authoritative proposed execution order; implementation status must be re-verified against GitHub main on every run.  
**Primary product:** Entity Core, the intelligence platform inside the existing DarkFinMo website.



## 0. Verified implementation snapshot — 21 December 2026 (post-PR #775)

**GitHub main:** `be33315f36ffe712001334cd3e158f1d7d53d351` (PR #776 documentation-only reconciliation).  
**Application-source change:** `0af11b61427229c1e47becfbbc3ca788ecd2f873`.  
**Verified live production:** Render deployment `dep-dckhp0c9v7es73bmupa0` is live on exact GitHub-main SHA `be33315f36ffe712001334cd3e158f1d7d53d351`, confirmed 21 December 2026.
**Post-merge checks:** DarkFinMo CI [50798430857](https://github.com/mixmasti12-create/darkfinmo/actions/runs/50798430857), browser smoke [50798430854](https://github.com/mixmasti12-create/darkfinmo/actions/runs/50798430854), real-source/Evolution qualification [50798430858](https://github.com/mixmasti12-create/darkfinmo/actions/runs/50798430858), GitLab mirror [50798430933](https://github.com/mixmasti12-create/darkfinmo/actions/runs/50798430933) and CircleCI passed.

### Implementation and scheduler status

- PR #775 merged research cancellation propagation through public, finance/news, instrument, macro and subsequent page research paths.
- **S0/S1:** isolated in-memory scheduler simulator and lifecycle tests in main; not durable or cross-process.
- **S2:** database-agnostic serializable transaction contract in main; no real scheduler database adapter, schema/migration, durable binding or database conformance proof.
- **S3:** manually invoked one-task runner exists; executor remains injected and in-process. No runtime registration or production worker.
- **S3 acceptance open:** disposable process/workspace, OS-level network/filesystem/secret/resource isolation, forceful cancellation, artifact redaction/integrity and isolated fault injection.
- **S4 under review:** PR [#769](https://github.com/mixmasti12-create/darkfinmo/pull/769), head `cf1811dbee9859d70a19c21c8e2d2b2b43adb6f8`, is based on GitHub main `be33315f36ffe712001334cd3e158f1d7d53d351`. It implements read-only recovery classification and allowlisted aggregate summaries; restored queued records at `maxAttempts` fail closed as `attempt_limit_reached`, with regression coverage. Exact-head core CI, browser/workspace, Android, CircleCI and isolated Agent OS Function package publication passed. Independent review is outstanding.
- **S5/S6:** independent security/governance review and separate commissioning remain open.
- **Branch governance:** main reports `protected=false` and required status enforcement off. Address before increasing autonomy.

### Current product stages

| Stage | Status |
|---|---|
| P0 — answer-first chat/search | Implementation and automated coverage exist; real owner-task usefulness still needs owner acceptance. |
| P1 — free-first research/evidence | Provenance and timestamp handling exist; publisher authenticity and claim truth remain evidence-review tasks. |
| P2 — governed intelligence/runtime | Entity Core, Universal Agent Runtime, Model Centre and Business Capability Layer remain one website-native architecture. |
| P3 — bounded dynamic specialists | Lifecycle and permission controls have automated coverage; creation remains bounded. |
| P4 — six permanent employees | Identities/assignment tests exist; real work quality for every role remains open. |
| P5 — local-first models | Browser-local loading/resource preflight exists; physical Android/GPU qualification remains open. |
| P6 — Evolution | Advisory, owner-triggered and independently reviewed; no measured improvement or self-authorized change claimed. |
| P7 — persistence/security/recovery | S0/S1, S2 contract and first S3 runner slice are in main; S3 isolation and real adapter are open; S4 is under review. |
| P8 — finance-first proving and real-world adaptation | Finance is the initial proving domain, not the permanent capability boundary. |
| P9 — final owner verification | Remains last, after source-side engineering and automated acceptance. |

**Operating boundary:** existing DarkFinMo website only; kindness/equal dignity; free/open-source/local-first; explicit permissions and independently reviewed evidence. No paid fallback, brokerage, trading, paper-trading paths, self-granted permissions, hidden recurring workers or autonomous production changes.

## 1. Product decision and north star

## 1. Product decision and north star

Entity Core is not a chatbot with six personas or a collection of dashboards. It is the owner-facing intelligence platform that accepts goals and questions, understands the situation, plans work, chooses or creates the specialist capacity needed, executes through permitted website capabilities, verifies evidence and results, and returns the useful answer or deliverable directly in the chat.

The target interaction is:

1. The owner writes a natural-language objective in the Entity Core chat.
2. Entity Core identifies intent, context, constraints, urgency and the expected deliverable.
3. Entity Core chooses an existing employee or creates a bounded temporary specialist when existing roles are insufficient.
4. Commander coordinates work through the Universal Agent Runtime and the Business Capability Layer.
5. Employees use approved local computation, website tools and public information sources.
6. Risk Auditor independently verifies material evidence, calculations, permissions and deliverables.
7. Entity Core presents the answer, results, files, citations, relevant uncertainty and next actions in the same chat conversation.
8. Entity Core retains task/evidence lineage and uses completed outcomes to improve future plans through the governed Evolution process.

The product should adapt to the work domain. Finance is the first proving domain, not the permanent limit of Entity Core. The architecture must support adding research, data analysis, document work, coding/review, operations and other capabilities without turning each new domain into a separate app or chatbot.

**Primary success criterion:** A user request produces a useful, inspectable result in the Entity Core chat—not merely a loading state, a task card, a tool log, a dashboard panel or a list of internal implementation details.

## 2. User requirements captured as durable decisions

- Keep one existing DarkFinMo website. Entity Core remains its central command surface.
- Treat Entity Core as an intelligence platform with planning, execution, research, tools, dynamic specialist creation, verification, memory and adaptation.
- Fix the current chat experience first: website searches and research must return their actual result in the chat transcript. Do not replace answers with noisy status objects or unrelated UI blocks.
- Keep six permanent core employees with distinct identities and accountability:
  - **Commander:** interprets objectives, plans, delegates, coordinates and publishes the verified result.
  - **Data Scout:** discovers information, reads sources, records source identity and timestamps, and prepares evidence.
  - **Quant Strategist:** performs reproducible calculations, modelling and scenario analysis; labels assumptions and uncertainty.
  - **Risk Auditor:** independently examines source integrity, calculations, permissions, deliverables and policy compliance; can veto.
  - **UX Intelligence:** ensures the requested deliverable is understandable, useful and well-structured; it is not a substitute for factual verification.
  - **Evolution Agent:** the meta-learning and controlled-improvement employee. It diagnoses failures and outcomes, proposes better plans, capabilities, employee templates and tests, and measures outcomes. It must not self-authorize changes or grant itself permissions.
- Permit Entity Core to create task-scoped specialist employees when a request requires expertise that the six permanent roles do not cover. The six core employees remain stable; temporary specialists do not replace or silently mutate them.
- Make Entity Core the owner of employee creation, assignment, coordination and lifecycle. No specialist can create authority for itself, evade Risk review or widen its permissions.
- Make the website-native path the default. Avoid requiring a separate Entity Core app, Termux, Device Runner, a paid model account or the user to operate multiple independent chatbots.
- Prefer local inference, deterministic local computation, open-source software, public web pages, RSS/Atom feeds and free public data sources. Avoid paid external APIs and mandatory user-supplied API keys.
- Do not promise that every external action can be performed with no interface at all. Public information retrieval can often use public pages and feeds; private accounts, authenticated data, purchases, messages, deployments, legal/financial commitments and physical-world actions require supported integrations and, where appropriate, owner approval. Internal website interfaces between modules are acceptable and are not the same as a paid third-party API dependency.
- Use transparent provider fallback, per-source timestamps, rate-limit handling and clear degraded-mode output. Never evade a source's terms, quotas, access controls or authentication requirements to claim a source is free.
- Do not introduce paid services, hidden recurring workers, real-money trading, broker execution or paper-trading.

## 3. Architecture to preserve

This plan extends—not replaces—the current architecture:

- **One DarkFinMo website:** one application and one owner experience.
- **Entity Core:** the central command/intelligence layer, owner chat, employee registry, capability discovery, planning, memory and governance.
- **Universal Agent Runtime:** canonical task lifecycle, plan/dependency execution, permission checks, invocation identity, progress, cancellation, evidence, checkpoints, verification and recovery.
- **Business Capability Layer:** typed, permissioned capabilities with explicit input/output contracts, executor assignments and failure modes.
- **Six permanent employee identities:** stable role IDs, private memory/workspaces, scoped tools and permission profiles.
- **Dynamic Specialist Factory:** controlled creation of temporary, task-scoped specialist identities from reviewed templates.
- **Model Centre:** model discovery, local model loading/attestation, provider-neutral inference routing, limits and quality evidence.
- **Independent execution/evidence stores:** Node Agent OS, Browser Agent OS and Entity Core keep their own task, evidence, invocation and private-memory boundaries. Entity Core coordinates but does not merge or impersonate their stores or receipts.
- **Shared governance primitives:** permission checks, audit events, evidence references, idempotency, leases/fencing, quotas and stop/pause controls.

Canonical lifecycle remains:

`Message → Intent → Task → Plan → Permission Check → Execution → Evidence → Independent Verification → Chat Deliverable → Outcome Review`

No UI status is a substitute for execution evidence. No synthetic fixture is a substitute for a real owner task. No hash/invocation receipt proves a claim is factually true.

## 4. Execution priority

Work should be advanced in this order. An independent stream may proceed in parallel after its shared contract is agreed; do not wait for the entire previous phase if dependencies permit.

### P0 — Make chat deliverables correct and useful (highest priority)

**Problem to solve:** searching from the website currently does not reliably produce the actual search/research answer in the chat screen. The screen instead shows unhelpful information. This is the first user-visible defect to resolve.

Implementation work units:

- Trace the entire request path from chat submission, intent classification and capability selection through tool invocation, result normalization, task completion and transcript rendering.
- Identify where the search result is produced, lost, stored outside the transcript, replaced by a generic status object, or not mapped back to the originating conversation.
- Define one canonical `EntityCoreChatResult` contract with:
  - a direct answer / summary suitable for the chat transcript;
  - the requested result payload or deliverable reference;
  - relevant source titles and URLs with retrieval/publication timestamps when supplied;
  - concise evidence and verification status;
  - uncertainty, missing-source and degraded-mode explanations;
  - task/trace references for inspection without exposing private implementation records.
- Return the result to the same originating chat turn. Keep progress updates short and temporary; do not leave internal tool traces, raw JSON, repeated cards or generic task metadata in place of the answer.
- Render long reports in readable sections with links and downloadable artifacts only when they exist. Summarize first; preserve full source/evidence inspection as a secondary detail.
- Make the transcript robust to streaming, retries, page reload and completion events arriving out of order. A stale result must not overwrite a newer conversation turn.
- Add tests for successful search, multiple sources, partial search, zero results, source timeout, malformed source, cancelled task, model unavailable, retry, reload and chat-turn ownership.
- Add a browser test which enters an actual research query through Entity Core and asserts that the useful answer appears in the conversation transcript, not only in a side panel or activity log.

**Acceptance:** a normal user can enter a search/research question, see a coherent result directly in the chat, inspect its sources and understand what was not verified. No empty transcript, internal status dump or false success.

### P1 — Provider-independent, free-first research and information access

- Audit existing research/search/page-reader integrations before adding anything. Reuse working same-origin page retrieval and source adapters where sound.
- Build a provider-neutral source registry for public discovery and page reading. Support interchangeable public/free search discovery, RSS/Atom, official issuer/regulator/government pages, public repositories and directly addressable public HTML pages where permitted.
- Prefer primary sources over aggregators for claims, filings, statistics and official notices. Use more than one independent source when the claim requires corroboration.
- Avoid API keys by default. Prefer public HTTP pages/feeds, standards-based public endpoints and existing no-key source adapters. Where a third-party API is the only viable route, make it optional and never a mandatory paid dependency.
- Do not hard-code one search provider. Maintain provider health, last success, request budget, source coverage and fallback order.
- Distinguish discovery result time, page retrieval time, publication time, event time and validation/check time. Do not infer unavailable publication or event dates.
- Preserve source rights and terms: accessibility does not imply redistribution permission. Store bounded excerpts and metadata where appropriate; link to the source for full content.
- Add safe request limits, domain/protocol restrictions, response-size limits, timeouts, caching with original retrieval timestamps, retry/backoff and source-specific failure reasons.
- Make the research result useful even when only partial evidence exists; label what is missing rather than silently filling gaps.

**Acceptance:** a search request can be answered through a working free/public-source path without a paid key; if a source fails, the system reports the failure and tries a permitted alternative. Source attribution and timestamps survive into the chat answer.

Public practitioner research, competitive benchmarking, source-rights review and free-tier verification for this stream must follow [the Public Practitioner Research and Safe Benchmarking Protocol](ENTITY_CORE_PUBLIC_PRACTITIONER_RESEARCH_PROTOCOL_2026-12-14.md). It is an evidence-gathering method—not permission to probe protected services, automate consumer subscriptions, reuse unlicensed code or introduce providers without validation.

### P2 — Entity Core as an intelligence and execution engine

- Use the Universal Agent Runtime as the single task execution lifecycle. Do not create a parallel hidden orchestration loop inside the chat component.
- Improve intent classification and task planning so Entity Core distinguishes simple answer, web research, multi-source investigation, calculations, document analysis, coding/review and workflows requiring approval.
- Plan against explicit expected deliverables, required evidence, allowed capabilities, employee assignments, dependencies, budgets and stop conditions.
- Resolve capabilities from a registry using task intent and typed contracts; avoid brittle keyword-only dispatch.
- Execute independent steps concurrently when their permissions and dependencies allow; impose bounded concurrency and time budgets.
- Stream meaningful progress to the same chat turn, while withholding incomplete results from final publication.
- Require read-back/verification of consequential outputs. Keep Risk Auditor independent from the employee whose work is reviewed.
- Treat unsupported work as a capability gap: explain the limit and produce a safe partial result; do not fabricate tool access or report completion without evidence.
- Add cancellation, pause, retry and interruption recovery to every relevant work unit. Preserve idempotency and task/run identity through retries.

**Acceptance:** Entity Core can plan and complete a multi-step Finance & News task and at least one non-finance task through the same governed runtime and chat result contract, without bypassing permissions or mixing runtime-owned stores.

### P3 — Dynamic specialist employee creation

Build a controlled employee factory managed by Entity Core.

- Keep six canonical core employees permanent.
- Create an on-demand specialist only when the planner identifies a genuine capability/skill gap that cannot be handled efficiently by an existing role.
- Instantiate from reviewed role templates rather than arbitrary unrestricted prompts. A specialist definition includes a scoped role mandate, task objective, allowed skills/tools, model policy, workspace/memory boundary, budget, timeout, supervisor, required reviewer and expiry condition.
- Give each specialist a unique execution identity and auditable task/run association. Dynamic employees must not impersonate core employees or use their private memory.
- Default to task-scoped ephemeral memory. Promote a reusable skill/template only after Evolution proposes it, tests demonstrate value and the appropriate owner-controlled review is completed.
- Enforce least privilege, maximum concurrent specialists, maximum depth of delegation, resource budgets and expiry. No recursive unlimited employee spawning.
- Commander remains accountable for the parent deliverable. Risk Auditor can veto the plan or a specialist result.
- Allow Entity Core to reuse safe reviewed templates for recurring categories of work; do not silently create permanent agents or persistent permissions.

**Acceptance:** a test request outside Finance creates one bounded specialist from an approved template, executes only its permitted tools, produces evidence, receives independent review and is closed/archived; attempts to self-expand scope or spawn unbounded children fail closed.

### P4 — Make the six core employees operational as a coordinated team

First prove the Finance domain, then generalize:

- **Commander:** task decomposition, specialist selection, dependency orchestration, progress, synthesis, final result and owner-facing accountability.
- **Data Scout:** source discovery, page extraction, source comparison, provenance, evidence ledger and clear distinction between retrieved and verified claims.
- **Quant Strategist:** deterministic finance calculations, sensitivity analysis, scenario ranges, assumptions, uncertainty and runtime-specific benchmark evidence; no broker or trade execution.
- **Risk Auditor:** independent source, calculation, permission and deliverable review with a visible pass/fail/veto reason. Integrity is not truth.
- **UX Intelligence:** report clarity, completeness, relevance, structure and accessibility-oriented review; exact output hash/evidence binding where used.
- **Evolution Agent:** post-task diagnosis, failure analysis, capability gap detection, experiment design, improvement proposals and outcome measurement. Evolution remains a separate owner-triggered terminal review until its own permission/lifecycle gates are accepted.

Do not mark a role “operational” because a profile, button or synthetic test exists. Record the exact role × task type × runtime × model profile × source class for each accepted work unit.

**Acceptance:** persisted work, invocation receipts, checkpoints, independent reviews and a useful delivered result exist for each in-scope role. Synthetic and real owner-run evidence are tracked as separate classes.

### P5 — Local-first intelligence and a genuinely low-cost operating model

- Prefer local browser inference when a supported model can be loaded and attested on the user's device. Keep model loading explicit, foreground and within device capability limits until further autonomy gates are accepted.
- Prefer deterministic local code for arithmetic, data transformations, schema validation, file parsing and other tasks that do not need an LLM.
- Maintain a provider-neutral adapter contract so open-source/local models and optional free providers can be changed without rewriting employee logic.
- Build a capability/model/source cost planner that ranks options by zero/low marginal cost, local availability, privacy, latency, quality and source suitability.
- Track actual request counts, bytes, runtime, model identity, memory footprint and free-tier quotas where measurable. Never claim a zero-cost result when hosting, bandwidth or device resources are being consumed but not metered.
- Use graceful fallback: local model → permitted free provider/source → deterministic partial result → clear limitation. Do not fall through to paid services.
- Respect free-tier terms, rate limits and fair-use policies. Do not scrape behind access controls, harvest credentials, create multiple accounts to evade limits, bypass paywalls or disguise traffic.
- Make paid APIs, paid models and paid hosting unavailable by default. No automatic upgrade, paid fallback or owner-billing action.
- Document hardware limitations honestly. A browser running on low-memory/mobile hardware cannot be guaranteed to perform every model workload locally.

**Acceptance:** routine in-scope work runs with no mandatory paid provider key, local deterministic capabilities operate without an LLM where suitable, and cost/limit status is inspectable. Unavailable capacity leads to a transparent fallback, not hidden spending.

### P6 — Evolution as a governed self-improvement process

- Capture completed outcomes, failed steps, user corrections and verified task quality in bounded evidence records.
- Separate observations from hypotheses, proposals, accepted changes and measured outcomes.
- Identify reusable skills, missing employee templates, weak prompts, brittle source adapters, UI failures and verification gaps.
- Generate controlled proposals containing evidence, expected effect, risks, test plan, rollback plan and resource/cost impact.
- Run offline or isolated regression/benchmark experiments. Compare against a documented baseline.
- Permit automatic application only for explicitly allowlisted, low-risk, reversible changes already covered by policy and tests. Everything else remains a proposal awaiting review.
- Evolution cannot grant itself permission, change production, change credentials, buy resources, deploy, alter model weights or rewrite Risk policy.
- Measure improvement only against independent settled outcomes; a passing synthetic test alone is not learning success.

**Acceptance:** Evolution identifies a supported improvement, explains its evidence, a separate reviewer validates it, and before/after results can be compared. No self-approval or permission escalation.

### P7 — Robustness, security, persistence and observability

- Add end-to-end trace correlation from chat turn to parent task, child tasks, employee invocation, tool result, evidence, Risk receipt and final answer.
- Make the chat resilient to empty results, long-running work, provider failure and browser reload.
- Test paused/revoked roles, missing tools, malformed/stale evidence, wrong account, wrong task/run, Risk veto, cancellation, timeout, duplicate execution and stale checkpoint writes.
- Preserve strict separation among Entity Core, Browser Agent OS and Node Agent OS private data and evidence.
- Verify browser-profile recovery, process-kill recovery, encrypted export/restore and cross-device boundaries. Distinguish automated multi-profile tests from real physical-device recovery.
- Add metadata-only diagnostic summaries; do not expose private prompts, credentials, raw private memory or sensitive source payloads.
- Maintain security review for domain allowlists, HTML parsing, downloads, user attachments, file handling, local model artifacts and tool authorization.
- Keep hosted workers, recurring jobs and Android background execution disabled until least-privilege identity, authenticated trigger, consent lifecycle, quota/stop controls, resource budget, monitoring and recovery are independently verified and explicitly commissioned.

**Acceptance:** errors are visible and recoverable, no unauthorized tool executes, results are replayable/inspectable through evidence references, and the exact tested runtime retains its own ledger.

### P8 — Finance-first proving ground and generalization

Finance is the first real operating domain, not a permission to trade.

- Finish the chat-visible Finance & News search/research flow.
- Verify instrument/source identification, filing/source timestamps, basic financial statements and explicit market-data availability.
- Quant outputs must be calculations/scenarios, not unvalidated price predictions or investment instructions.
- Risk review must identify unsupported facts and stale or conflicting sources.
- UX must produce a report that answers the owner's original question rather than a generic status summary.
- Commander publishes only after the required Risk gates.
- Evolution reviews completed work separately.
- After the Finance workflow is reliable, prove the same Entity Core planner/result path on a second domain such as public research or document analysis. Add capabilities through the registry and dynamic specialist templates.

**Acceptance:** one real, bounded finance research workflow and one real non-finance workflow produce visible chat deliverables, with exact evidence and limitation records.

### P9 — Final human owner sign-in and verification (last phase)

This is deliberately the last acceptance phase, after the preceding source-side implementation and automated checks are complete.

Do not repeatedly ask the owner to sign in during the implementation phases. Do not block independent coding, source inspection, public-source qualification, unit tests, mocked-auth browser tests or offline verification on this step.

At the end, request one owner-operated session in the production website:

1. The owner signs in and confirms the correct account/session.
2. The owner loads an approved browser-local model, if the tested path requires one; Entity Core verifies the actual model/runtime attestation rather than assuming that a selected model is loaded.
3. The owner submits a Finance & News research query through the website chat.
4. The owner confirms the complete useful result appears in the same chat conversation and that sources, timestamps, uncertainty and verification status are understandable.
5. Inspect the Commander parent task, Data Scout and Risk Auditor child tasks, Quant artifact/review, UX exact-report review, final Risk receipt and Commander publication.
6. Trigger Evolution separately after terminal completion and inspect its evidence-linked proposal and independent review.
7. Reload the website and confirm the answer and permitted evidence/task records remain available.
8. Run one non-finance task that uses a dynamically created, least-privilege specialist; verify the specialist expires/archives correctly.
9. Record actual owner feedback and defects. Do not claim owner acceptance until the owner explicitly confirms it.

**Owner gate:** no real external-world side effect, paid spend, production infrastructure change, autonomous recurring department or L3/L4 commissioning is implied by this test. Any such action remains separately approval-gated.

## 5. Parallel workstreams and dependency management

After the chat-result contract and task/evidence interfaces are reviewed, independent workstreams should proceed in parallel through isolated feature branches:

| Stream | Scope | Primary dependency | Expected output |
|---|---|---|---|
| A — Chat delivery | Transcript result pipeline, streaming, error states, rendering and browser acceptance | Chat result contract | Search and task results appear as useful chat answers |
| B — Research access | Provider-neutral public-source discovery/page retrieval, timestamps, fallback and provenance | Evidence/source contract | Free-first source results with inspectable evidence |
| C — Runtime intelligence | Intent planning, capability routing, dependency scheduling and task recovery | Universal Agent Runtime contracts | One governed execution path |
| D — Employee factory | Role templates, scoped specialist creation, private workspace, expiry and budgets | Runtime identity/permission contract | Safe on-demand specialist lifecycle |
| E — Core employee execution | Six distinct job contracts and Finance-first task acceptance | A–D shared contracts | Operational specialist deliverables |
| F — Local/free engine | Local model, deterministic tools, provider/cost routing, quotas | Model Centre and capability contracts | No mandatory paid key or paid fallback |
| G — Evolution | Evidence review, improvement proposals and outcome measurement | Task/evidence contracts | Controlled, measurable adaptation |
| H — Quality/security | Cross-stream integration, negative-path, recovery and regression gates | Shared contracts and completed slices | Verified release candidate |
| I — Practitioner research | Official documentation, public developer experiences, licence/terms review and controlled benchmark design | P1/P5 requirements and existing architecture contracts | Evidence-linked candidate experiments; no direct code copying or unauthorised access |

Parallelism is dependency-aware, not merely multiple PRs. Avoid concurrent edits to the same files or shared contract without an agreed owner. Integrate small changes through review, exact-head checks and regression testing. Do not merge or deploy as part of this plan.

## 6. Execution cadence

The existing user-requested daily DarkFinMo continuation schedule is the work cadence. Each scheduled run must:

1. Re-read this plan and inspect the latest GitHub main commit, open PRs, current exact-head workflow results and production deployment evidence.
2. Reconcile the live roadmap, Digital Workforce Charter, acceptance matrix, work-unit status, Entity Core checkpoint, continuation checkpoint and recovery instructions.
3. Review the current chat/search implementation and the most recent user-visible acceptance failure.
4. Select the earliest unfinished work unit that has no unresolved dependency; advance at least one substantive workstream when safe. Use the public research protocol only when findings can inform that work unit; do not create a competing product or let research displace P0.
5. Split independent implementation into separate branches/PRs where useful; do not create no-op PRs.
6. Run targeted tests and rely on exact-head GitHub Actions for repository-wide verification. Record running, passed, failed and unavailable separately.
7. Apply the standing merge rule above only when every applicable gate is green and the exact PR head/base remain unchanged; otherwise leave the PR open. After a merge, verify post-merge checks and Render's automatic deployment separately.
8. Update the plan/checkpoint only when the implementation, commit and required verification evidence justify the status change.
9. Leave sign-in/owner-operated acceptance until P9. If blocked there, continue all other safe independent work.
10. Report exact main SHA, changed branch/PR, checks, production SHA if verified, acceptance changes, owner action deferred to P9, and the next work unit.

The automation cadence is daily and approximate in Asia/Kolkata local time. It is a ChatGPT development task, not a DarkFinMo-hosted worker or recurring app job. It does not promise unattended continuous coding between scheduled runs.

### Sprint order

- **Sprint 0 — Triage and reproduce:** inspect and reproduce the chat search-result defect, map the request/result path and define the chat result contract.
- **Sprint 1 — Chat answer first:** implement the smallest end-to-end chat result fix; add a user-level browser acceptance test.
- **Sprint 2 — Free research foundation:** provider-independent public-source retrieval, safe page reading, timestamps and visible source evidence.
- **Sprint 3 — Runtime intelligence:** intent/plan/capability orchestration through the Universal Agent Runtime; improve bounded concurrency, progress and recovery.
- **Sprint 4 — Dynamic employee factory:** approved templates, isolated identity, least privilege, scope/budget/time limits and expiry.
- **Sprint 5 — Finance six-employee execution:** real-source bounded Finance & News workflow and independent verification; keep Evolution as a separate review.
- **Sprint 6 — Local-first and cost controls:** local models, deterministic tools, provider fallback, quota/limit enforcement and no-paid-fallback tests.
- **Sprint 7 — Evolution:** evidence-based improvement proposals, controlled experiments and independent before/after measurement.
- **Sprint 8 — System reliability:** negative paths, security, recovery, accessibility, mobile layout and second-domain end-to-end qualification.
- **Sprint 9 — Owner verification:** final signed-in owner run and explicit acceptance, last.

A sprint is complete only when its acceptance criteria and evidence exist. Sprint names are execution order, not delivery-date promises.

## 7. Definition of done for every work unit

Every implementation work unit must have:

- A user-visible objective and bounded scope.
- The exact existing module/contract it extends.
- Least-privilege tool and data access.
- Explicit failure, timeout, cancellation and stop behavior.
- Persisted task/run/checkpoint/evidence links where applicable.
- An independent verification requirement appropriate to risk.
- Automated regression tests, including failure cases.
- Exact-head GitHub Actions results and reviewable PR.
- Accurate documentation distinguishing implemented, tested, deployed, owner-verified and unverified.
- No paid dependency, secret, production change, worker or external side effect introduced without separate approval.

## 8. Hard boundaries

- Existing DarkFinMo repository and one website only.
- No separate Entity Core application or independent set of employee chatbots.
- Preserve Universal Agent Runtime, Model Centre, Business Capability Layer and the independent Node Agent OS, Browser Agent OS and Entity Core stores.
- Prefer free/open-source/local capabilities. No paid API, hosted model, hosting upgrade or paid fallback by default.
- No secret extraction, credential harvesting, quota evasion, paywall bypass or terms-of-service circumvention.
- No self-granted permissions, self-approval, unbounded agent creation or unrestricted shell/browser access.
- No production Render/Neon setting, secret, role, schema or data changes; no production migrations.
- **Standing user-authorized merge rule:** PRs may be merged directly to `main` without another prompt only after re-checking the exact PR head and current base, reviewing the complete diff, confirming no duplicate/conflicting changes, requiring all applicable exact-head GitHub Actions and external statuses to pass, satisfying applicable reviews/rulesets, confirming clean mergeability, and resolving all security, secrets, licensing, permission, architecture and acceptance blockers. If any gate is incomplete or uncertain, do not merge. After merge, separately verify the resulting `main` SHA, post-merge checks and the existing checks-pass Render auto-deployment. This does not authorize manual Render deployment or production settings, secrets, credentials, roles, schemas, data, migrations, paid services, workers or external side effects.
- No hosted workers, scheduled app jobs, Android background execution or external side effects until their independent security and commissioning gates pass.
- No real-money trading, broker execution or paper trading.
- No claim that synthetic qualification proves real inference, factual truth, investment skill or owner acceptance.

## 9. Current baseline and first executable task

**Verified baseline — 16 December 2026:** GitHub `main` is `16177fa2183d598c812237afcf70e68b9e6f8349`, created by squash-merging PR [#707](https://github.com/mixmasti12-create/darkfinmo/pull/707). PR #706's Device Capability Profile is part of its parent mainline `88d2d1d0727a2af7ba72a593477cf69073ee41f3`; its post-merge CI, browser smoke, GitLab mirror and CircleCI passed, and Render deployment `dep-dchdi9utlv9c739s60q0` is live on exact `88d2d1d…`. PR #707 exact head `1d1247edcc56b9fc50f1f44b8f679a3c1a0f6012` passed PR/push DarkFinMo CI and CircleCI before merge. It adds synthetic runtime-bridge tests for owner account switching and in-flight wall-time expiry. Post-merge DarkFinMo CI and GitLab mirror for `16177fa…` were queued at the last verification; Render still served `88d2d1d…` and had not yet produced a deployment for `16177fa…`. Do not claim post-merge validation or production deployment on `16177fa…` until exact evidence confirms both. Recheck all source evidence at the beginning of each continuation; this paragraph is a timestamped checkpoint, not a substitute for live verification.

**First implementation task after this plan is recorded:** trace a plain Entity Core chat search request end-to-end, identify why its researched result is not rendered as the answer in the chat screen, then implement and test the smallest correct fix. Do not begin by adding more dashboard widgets or generic status panels. Continue with free-source reliability in the next dependency-ready workstream.

This plan supersedes older product-direction statements where they conflict with the requirements above, while preserving architecture and safety boundaries that remain compatible. It must be read at every continuation and updated through a reviewed PR when durable scope or acceptance evidence changes.
