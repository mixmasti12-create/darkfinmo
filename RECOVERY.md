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

## 25 December 2026 — follow-up to the CI publisher incident

The main-branch CI definition still contains the legacy pull-request publisher condition until PR #798 is integrated. A second invocation was observed on PR #814's earlier main-based validation run [51733580912](https://github.com/mixmasti12-create/darkfinmo/actions/runs/51733580912), job `159929062462`.

- Artifact commit: `eb7d62700c91dd922e90f7ff8846c594f6532e1e`.
- Previous artifact ref was force-updated from `cb582212...`.
- Manifest source: synthetic PR merge SHA `a5897b65efe531c90e1a0ed07f042c49ce6da06c`.
- Artifact SHA-256: `a39dba8a2798bb1c7ca1391c5b15eac25121f969b6d0f0780015da4b273daea1`.
- The workflow's bundle/import test succeeded, including rejecting the unauthenticated trigger with HTTP 401; this is package validation only, not worker commissioning.

The artifact ref is retained for audit; no rollback was attempted. This was not a main merge, production deploy, database mutation or worker activation. PR #813's analogous old run was cancelled during dependency installation and its bundle/publish steps were skipped.

**Containment:** PR #813 and #814 now depend on PR #798's clean publisher-safe base `fix/ci-main-only-publisher-clean-20261222` at `4129541e57b3b38a7d114922858dcbad8d3ef17c`. Their successor heads are #813 `0ad81b7371b17a6707aa405b991e1da179fd1d0d` and #814 `726da4d276ca49c1b31264b03f9a62f2ecfd687c`. New validation runs for these successor heads show no bundle/publisher job. Both remain draft, dependent on #798 and subject to exact-head checks and independent review.

Do not enable or invoke the Agent OS worker. Do not alter or roll back the artifact branch as part of routine continuation; preserve the observed state for maintainer/security review. Before any PR is retargeted to main, verify that #798's publisher isolation is present in main and the exact-head checks are green.

---

## PR #808 publisher containment verification — 24 December 2026

The corrected `.github/workflows/ci.yml` on PR #808 was validated at head `63bf5ba05924e24dd2444308f4af70a5e037415c`:

- Push DarkFinMo CI [51625339037](https://github.com/mixmasti12-create/darkfinmo/actions/runs/51625339037) — full general pipeline passed. The Agent OS bundle validation/publisher jobs were skipped for a feature-branch push.
- Pull-request DarkFinMo CI [51625347942](https://github.com/mixmasti12-create/darkfinmo/actions/runs/51625347942) — full general pipeline passed; read-only `Bundle and validate isolated Agent OS Function package` completed successfully; its upload step was skipped; separate write-capable `Publish verified main Agent OS Function package` job was skipped.
- CircleCI `ci/circleci: verify` — passed on the same head.

This confirms the containment behavior: pull-request validation can build and test the Function package with read-only repository permission, but does not publish a bundle or force-update `automation/agent-os-worker-build`. The earlier PR-triggered artifact mutation remains recorded for audit and was not rolled back. There was no main application merge or Render deployment. PR #808 remains draft/unmerged pending independent review and reconciliation with #798's identical publisher-isolation change.

---

## Artifact-publisher side effect and containment — 24 December 2026

A read-only review of PR #808's earlier draft branch uncovered that it was based directly on `main`, whose then-current CI workflow still ran the write-capable Agent OS artifact publisher for pull requests targeting `main`. This was not a Render deploy or a main-branch application merge, but the PR event did execute the publisher.

Verified from GitHub Actions run [51624165578](https://github.com/mixmasti12-create/darkfinmo/actions/runs/51624165578), job `159568847106`:
- Publisher source commit: synthetic PR merge `73199ec6dda6c99d3484b7d26c92781817fd41b0`.
- Generated bundle SHA-256: `b5cd2fece82cc3787fafbf4863d409f67c59cc23818c3c1b767e2808620f0fa7`.
- Publisher force-updated `automation/agent-os-worker-build` from `7cab1651` to `cb582212` with a ZIP, digest and manifest whose `sourceCommit` is that synthetic merge SHA.
- The resulting manifest and digest were read back from the artifact branch and match the workflow log.

No main application commit, Render deployment, production database change, production worker activation or model-host change resulted. The branch is a shared generated build artifact, not the production service. It was **not rolled back** in this continuation: forcibly restoring a prior shared-artifact ref would be a second destructive state change and needs owner/release review. Preserve the recorded commit/digest for audit.

**Containment:** PR #808's current head now carries the exact CI workflow correction from #798. Pull-request bundle validation is read-only and the publisher job is restricted to successful pushes to `main`. This deliberately mirrors #798's workflow change so #808 can safely validate; the duplicate workflow delta must be reconciled with #798 before merging either copy. New docs-head push/PR CI and CircleCI are required before further release handling.

---

## Latest source-verified recovery checkpoint — 24 December 2026

This snapshot supersedes older recovery and deployment summaries below.

**Deployed baseline:** GitHub `main` is `d7557d94d38cdb83fda96f6808a91577c651ee77`; Render `darkfinmo-production` remains live on that exact SHA through `dep-dckru6s9v7es739ju7n0`. The cancellation/search fixes below remain unmerged and undeployed.

### Cancellation path and recovery behavior

- #799 confirms that public research output is delivered in the originating Entity Core conversation with source title, excerpt, timestamps and an explicit unverified evidence boundary. Playwright also checks the saved trace and conversation after reload.
- #809 supplies owner Stop controls for public search and page recovery; exact-head push/PR CI, browser smoke and CircleCI passed, including late-response suppression.
- #812 extends cancellation across the server boundary. Browser disconnect aborts the HTTP route's request-scoped signal; search adapters and the news-only RSS fallback receive that signal; page recovery receives it as well. The HTTPS reader destroys its active request on abort and avoids caching cancelled work.
- Page hostname lookup uses a per-request Node DNS Resolver. Stop and bounded timeout invoke `Resolver.cancel()`; the resolved IPv4 addresses are checked against the existing private/reserved ranges, and the chosen public address remains pinned to HTTPS. Service regressions cover cancellation, timeout, successful address validation and no HTTPS after DNS stop.
- An integrated HTTP regression now exercises the actual chain from browser disconnect through the server route into the actual `createResearchPageService` resolver, asserting one resolver cancellation and zero HTTPS requests. It was added in head `e05978909d8b6585310eff7ec84fc5e7862f532e`; exact-head GitHub push CI [51623875233](https://github.com/mixmasti12-create/darkfinmo/actions/runs/51623875233), PR CI [51623885697](https://github.com/mixmasti12-create/darkfinmo/actions/runs/51623885697), including Playwright, and CircleCI all passed. The previous head `ca336236c6abcc63592ad6a0a7119d7a741a7855` had also passed both complete GitHub pipelines and CircleCI.

### Recovery, deployment and governance boundaries

- #812 is stacked on #809; #809 is stacked on #799. Do not rebase or merge dependents before their parent is independently reviewed and merged; rerun exact-head CI after each rebase.
- #798–#812 had no submitted independent GitHub review at the latest check. Green CI is necessary but not sufficient.
- No production deployment, migration, private object bucket binding, scheduler worker, poller, recurring timer, recovery execution, model-host change, paper/real-money trading or autonomy-level change occurred.
- For an actual production incident, rely on the last verified main/Render deployment evidence and re-read live service/deploy state. A successful feature-branch test does not establish that the feature is live.

---

## Latest source-verified recovery checkpoint — 22 December 2026

**GitHub main:** `d7557d94d38cdb83fda96f6808a91577c651ee77`. **Render production:** deployment `dep-dckru6s9v7es739ju7n0` is live on that exact SHA for service `darkfinmo-production`. Main DarkFinMo CI [50931125024](https://github.com/mixmasti12-create/darkfinmo/actions/runs/50931125024), GitLab mirror [50931125050](https://github.com/mixmasti12-create/darkfinmo/actions/runs/50931125050) and CircleCI passed.

### Scheduler recovery and storage boundaries

- #801's PostgreSQL scheduler parent passed exact-head push/PR application CI, browser smoke, PostgreSQL conformance and CircleCI. It remains a proposal; the migration's SET-only role grant to `neondb_owner` does not yet match the adapter's restricted-login contract. Resolve the connection principal on an isolated Neon branch; do not migrate production.
- #803 storage passed PR CI, PostgreSQL conformance and CircleCI. Caller-provided private-bucket metadata is not a bucket-policy attestation. No production object bucket or evidence write is bound.
- #805 persisted Risk provenance passed exact-head push/PR, PostgreSQL 18, browser and CircleCI checks. Worker labels supplied by callers do not prove separate authenticated worker identities; spoof/replay and trusted runtime identity checks remain mandatory.
- #806 read-only S4 assessment passed exact-head push/PR CI, PostgreSQL conformance, browser and CircleCI. It only reads and assesses recoverability; it does not recover, mutate task state or write telemetry.
- #807 draft Linux sandbox passed exact-head push/PR Linux qualification, DarkFinMo CI, browser smoke, PostgreSQL conformance and CircleCI. This is GitHub-runner evidence only, not Render-host evidence. It is the successor to #780.

### User-visible cancellation and source retrieval

- #799 search quality and #800 browser model cancellation passed exact-head push/PR CI and CircleCI.
- #809 Free Web Research stop control now passes browser acceptance on exact head `5ad6c8d30b942e7130c3af7f573875e5e797fb74`: push DarkFinMo CI [51057502369](https://github.com/mixmasti12-create/darkfinmo/actions/runs/51057502369), PR CI [51057510613](https://github.com/mixmasti12-create/darkfinmo/actions/runs/51057510613), browser smoke [51057502376](https://github.com/mixmasti12-create/darkfinmo/actions/runs/51057502376) and CircleCI passed. Browser logs confirmed stop-search and stop-recovery, late-response suppression, and clean cancellation UI. It is ready for independent review but remains unmerged, stacked on #799, and has no submitted review.
- #810 oversized artifact text guard passed exact-head push/PR DarkFinMo CI and CircleCI; it depends on #803 and remains unmerged.

### Recovery and commissioning gates

All these PRs remain unmerged. No production Neon migration, scheduler worker, queue poller, recurring timer, recovery executor, private storage binding or autonomous department is active. Host-loss recovery, durable evidence-writer integration, private-bucket attestation, authenticated Risk Auditor identity, production-host sandbox qualification, independent security/governance review and separate owner commissioning remain open. Preserve distinct Entity Core, Node Agent OS and Browser Agent OS stores, identities and permissions. Do not treat a green test as proof of production recovery.

Previous entries below are historical recovery evidence, not current deployment or commissioning claims.
---

## Current verified continuation and recovery baseline — 22 December 2026

**GitHub `main`:** `d7557d94d38cdb83fda96f6808a91577c651ee77`.  
**Render production:** service `darkfinmo-production` (`srv-dc4l60e1egvs738s0r2g`) is `live` on the exact main SHA through deployment `dep-dckru6s9v7es739ju7n0`.  
**Governing execution plan:** [DarkFinMo Master Execution Plan](docs/DARKFINMO_MASTER_EXECUTION_PLAN_2026-12-22.md).

The future architecture target is backend-first Model Centre, but implementation is deferred until the **entire existing roadmap P0–P10** is accepted. First finish #798, #799, #800, #809, #801, #803, #805, #806 and #807 with exact-head tests, independent reviews, safe merges and exact Render deployment verification; then complete the established public research, Entity Core orchestration/BCL, dynamic specialist, six-employee, current local-first model/deterministic, Evolution, reliability/security/recovery, finance/non-finance and existing final owner-verification milestones. Only after those previous work units are complete does backend Model Centre implementation start. Render remains the website control plane and is not the model host. The later model runtime requires a separately resource-qualified private host, approved artifact manifests, integrity checks, authenticated least-privilege connectivity and exact invocation attestations. Existing Node Agent OS Ollama/llama.cpp loopback support is a starting point; Browser WebLLM remains in place until backend acceptance. Do not expose secrets, tokens, private employee memory or unrestricted model endpoints, and do not silently fall back to paid/cloud inference.

Current scheduler proposals are not production-commissioned: #801 PostgreSQL durable scheduler, #803 object storage, #805 persisted independent Risk provenance, #806 read-only S4 assessment and #807 clean S2-S4 Linux sandbox remain open and require dependency-aware exact-head checks, isolated rehearsal and independent review. #800 and #809 have passed their current exact-head DarkFinMo CI push/PR runs and CircleCI, but remain unmerged pending independent review. #807 is the clean successor to draft #780; retain #780 for audit and close it only after #807 is verified and reviewed. Production-host qualification and durable evidence-writer integration remain open. No production migration, scheduler worker, poller, timer, recovery executor or autonomous department is enabled.

Historical deployment hashes and earlier recovery claims below are dated evidence only. Re-check live GitHub main and Render deployment before restoring or reporting the current production state. The source archive endpoint still requires a securely owner-held token and an actual authenticated download plus restore test; route code or synthetic tests alone do not prove an available production backup.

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


## Current production source-recovery path — verified 21 December 2026

The authoritative production service is **darkfinmo-production**:

- Production URL: https://darkfinmo-production.onrender.com
- Render service: `srv-dc4l60e1egvs738s0r2g`
- Source repository and branch: `https://github.com/mixmasti12-create/darkfinmo`, `main`
- GitHub `main`: `be33315f36ffe712001334cd3e158f1d7d53d351` (documentation-only PR #776; live production baseline).
- Application-source change: `0af11b61427229c1e47becfbbc3ca788ecd2f873` (PR #775 research-cancellation merge).
- Render production deployment `dep-dckhp0c9v7es73bmupa0` is confirmed `live` on exact GitHub-main SHA `be33315f36ffe712001334cd3e158f1d7d53d351`.

The current production source implements `GET /api/v1/recovery/source.tar.gz` at:

`https://darkfinmo-production.onrender.com/api/v1/recovery/source.tar.gz`

The endpoint expects the recovery token in the `Authorization: Bearer <token>` header. The value is read from Render environment variable `DARKFINMO_SOURCE_BACKUP_TOKEN`; the secret value is not stored in this repository.

**Verification limit:** the endpoint implementation and automated local token/streaming tests are present, but the Render secret value was not retrieved and no authenticated production archive request was made. A working production recovery download is therefore **not verified**. Do not treat the route as operational until an owner-held token is tested securely. Never put the token in chat, a URL, issue or source commit.

The route is designed to archive the running application's source tree and exclude Git metadata, `node_modules`, `.env` and `.env.*` files. It does not include Render environment values, API keys or full Git history. Save an authenticated archive outside Render, ideally in independent cloud storage and an offline copy. Keep the token separately in a password manager.

The legacy Render preview and validation services are not the authoritative production source. Use the GitHub-main production service above, and verify its exact deployment SHA before describing a recovery point as current.


### Clean restore verification

After saving the archive and any sibling checksum file outside Render and GitLab, run this from a Node.js 20+ environment with npm available:

```sh
node scripts/verify-source-backup.mjs ./darkfinmo-source-backup.tar.gz
```

The verifier checks the SHA-256 format and digest when a sidecar is present, validates gzip/TAR headers and entry paths, refuses symlinks and unsupported TAR types, rejects `.git`, `node_modules` and `.env*` paths, confirms application source files exist, extracts to a temporary directory, runs `npm test` there, and removes the temporary extraction afterwards. It supports the current repository-root archive and the legacy `darkfinmo-web/` layout. Do not use this on an archive from an unknown source: a checksum verifies bytes, not publisher identity. A successful run against a real saved archive is the restore proof; synthetic-fixture tests alone are not.

## Best protection while GitLab is still available

1. Open the isolated recovery website above, scroll to **Source-code recovery**, paste the token delivered to the owner, download the `.tar.gz`, and store it outside GitLab and Render (for example, Google Drive plus a local copy). Do not upload the token with the archive.
2. On a computer with Git installed (or Termux on Android), make a history-preserving local clone while you still have repository access:

   ```sh
   git clone --mirror https://gitlab.com/darkfinmo/darkfinmo.git darkfinmo-mirror.git
   git -C darkfinmo-mirror.git branch -a
   git -C darkfinmo-mirror.git bundle create ../darkfinmo-history.bundle --all
   ```

   The repository is private, so Git may prompt you to authenticate. Do not put passwords or tokens into this file or into chat.

3. For a separate hosting provider, create a private repository on another host (Codeberg is one option), then push the mirror while GitLab access still works:

   ```sh
   git -C darkfinmo-mirror.git remote set-url origin https://codeberg.org/YOUR_USERNAME/darkfinmo.git
   git -C darkfinmo-mirror.git push --mirror origin
   ```

   Replace `YOUR_USERNAME` and create the empty destination repository first. Do not initialize the new destination with an unrelated README.

Official guide: https://docs.codeberg.org/advanced/migrating-repos/

## If GitLab access is lost later

- If the other Git host already has the mirror, clone it and continue from there.
- If only the source archive remains, extract it and restore the app:

  ```sh
  mkdir -p recovered
  tar -xzf darkfinmo-source-backup.tar.gz -C recovered
  if [ -f recovered/package.json ]; then cd recovered; else cd recovered/darkfinmo-web; fi
  npm test
  npm start
  ```

- The archive restores code but not secrets, account credentials, external data licenses, or Git history. Configure any necessary secrets directly in the new hosting provider's environment settings. Do not commit `.env` files.
- The isolated repository is https://gitlab.com/darkfinmo/darkfinmo on branch `main`; its initial source-import commit is `9cada2b81e50147efc84dc8e4f3cc9bb968cb043`. This copied only the DarkFinmo app and tests; it did **not** preserve filtered Git history. Render settings now confirm the established preview is connected to the dedicated repository, and the cutover deployment passed 66 tests and the smoke checks. The previous mixed repository remains at https://gitlab.com/shuyeb328/finpilot-ai with branch `darkfinmo-website-foundation` and recovery pointer `darkfinmo-recovery-2026-10-17`. Keep both repositories private until independent backup and source-history review are complete. An in-project branch and a Render deploy are not independent backups; save an archive and Git history bundle offsite.

## Repository/service separation

DarkFinmo's live preview is https://darkfinmo-preview.onrender.com. Do not overwrite or merge it into FinPilot AI production or DarkLight services during recovery.

## Online data timestamp rule

DarkFinmo's Research Desk distinguishes the search-result receipt time from a page's publication date. Crypto market responses separately record exchange `quotedAt`, source `retrievedAt`, and validation `checkedAt`; failed sources report `retrievedAt: null` instead of inventing a successful retrieval time. Equity history records `retrievedAt`, `checkedAt`, and the actual latest daily-bar date. Every result includes `retrievedAt` in ISO 8601 UTC. A publication date is treated as available only when the search source supplies a valid date-only ISO value or an unambiguous ISO datetime with timezone; unprovided/invalid dates are labelled, not guessed. Cached entries keep the original retrieval time and expose cache age separately. Crypto quotes now display provider `quotedAt`, source `retrievedAt`, and `checkedAt` separately. Equity-history responses display source `retrievedAt`, validation `checkedAt`, and the actual latest daily-bar date. The source retrieval time is null if a provider could not be retrieved; it is never inferred from the check time.

## Research time-window support

The Research Desk accepts `time_range=day|month|year`. SearXNG documents the `time_range` parameter for day, month and year filters, but public instances may have different engines and settings; DarkFinmo labels the filter as requested rather than claiming every engine applied it. Time range is part of the cache key. Direct Google, Bing and DuckDuckGo links apply corresponding time filters where supported. Source publication dates remain separate from the result retrieval timestamp.


## Current verified continuation update — 25 December 2026

This dated update supersedes older repository and production snapshots in this file. Re-query GitHub and Render before any later merge, release or deployment decision.

### Repository and production baseline

- GitHub `main`: `d7557d94d38cdb83fda96f6808a91577c651ee77`.
- Render service: `darkfinmo-production` (`srv-dc4l60e1egvs738s0r2g`), free plan, branch `main`, deploy trigger `checksPass`.
- Live Render deployment: `dep-dckru6s9v7es739ju7n0`, confirmed live on the exact `main` SHA above.
- No PR in the current workstream has been merged or deployed. No production settings, secrets, schema, data, workers, schedules or pollers were changed.

### P0 originating-chat research and cancellation work

The priority remains the user-visible lifecycle: message → intent/task → plan/permission → execution → evidence → normalized result → originating transcript. Research output must preserve useful answer content, source links, source and retrieval timestamps, limitations and evidence status without exposing raw execution logs.

- **Publisher safety — PR #798:** open clean workflow base at `4129541e57b3b38a7d114922858dcbad8d3ef17c`. Its PR validation path is read-only; artifact upload and the write-capable publisher are restricted to main pushes. This is the required base for new application work. Main still contains the older unsafe publisher workflow until the base is independently reviewed and integrated; do not target additional work directly to main.
- **Search relevance — PR #799:** open at `7cb378d435871445b65085916725f43b33b32c60`, based on #798. Exact-head push/PR CI and CircleCI passed at the last verification. It improves bounded retrieval and useful answers in the originating chat.
- **Search provenance correction — PR #815:** draft/open at current head `8ae8c7983ddc501cccfb8640fac7ed808f0eb207`, based on the exact #799 head above. A successful search that returns zero accepted sources previously lost the search-level retrieval timestamp because timestamps were carried only on individual source records. The change carries the top-level timestamp through the research response, typed report contract, durable checkpoint sanitizer, checkpoint restore and deterministic no-model retrieval digest. Invalid/unsupported timestamps remain omitted; no source or publication date is invented. Unit tests cover the empty-result digest and checkpoint round trip, and the existing Chromium chat acceptance covers the originating answer, warning, empty evidence status and completed checkpoint.
  - Latest exact-head GitHub Actions on `66b000f13eff34f39db446424b9f0b0fb74fa2e6`: push run [51740671143](https://github.com/mixmasti12-create/darkfinmo/actions/runs/51740671143) and PR run [51740676840](https://github.com/mixmasti12-create/darkfinmo/actions/runs/51740676840) both passed, including the full Chromium browser regression; CircleCI passed on the same SHA. The final checkpoint-sanitizer follow-up rejects timezone-less timestamps, invalid offsets and the unknown `-00:00` offset; valid timezone-qualified values are normalized to UTC.
  - An earlier head passed typecheck, unit/smoke tests, build and built-server checks but its browser run exposed an overly strict test assertion that did not account for the existing combined retrieval/provider warning. The expectation was corrected on the latest head; do not treat that earlier failed browser run as a pass.
- **Cancellation chain:** PR #800 covers browser model-load/inference cancellation; #811 provides neutral cancellation UX and is based on #800. PR #809 adds Free Web Research Stop controls; #812 adds server-side cancellation when the client disconnects and is based on #809. These remain stacked, unmerged PRs; preserve dependency order and rerun exact-head checks after any parent changes.
- **Search-adapter failure provenance — PR #816:** draft/open at exact head `406d316ee64bfb73d852f09e771c6486bef9a708`, based on PR #812's exact head `e05978909d8b6585310eff7ec84fc5e7862f532e`. A SearXNG or Google News RSS response-body read failure (including an oversized/truncated body) was being swallowed and could be misreported as a successful empty search. The adapter now classifies those failures as `search_node_unavailable` while preserving genuine cancellation reasons. Tests verify provider health reports `unavailable`, another provider can still return valid leads, and total provider failure returns `search_unavailable` rather than an empty-result success. Exact-head GitHub push CI [51825638625](https://github.com/mixmasti12-create/darkfinmo/actions/runs/51825638625), PR CI [51825676406](https://github.com/mixmasti12-create/darkfinmo/actions/runs/51825676406), and CircleCI all passed. This is T1 report/provenance correctness; no provider list, credentials, paid API, cache policy, database, worker or production setting changed.
- **Additional T1 coverage:** PR #813 (device capability profiler API-failure isolation) and PR #814 (synthetic Chromium account-switch acceptance) are open on #798. Their recorded exact-head CI/browser/CircleCI checks passed; they do not establish real owner-device or P9 sign-in acceptance.

### Remaining review and integration gates

- No independent review submissions were recorded for #798, #799, #808, #813, #814, #815 or #816 at the last check. Automated green checks are not independent review or merge authorization.
- GitHub branch-protection inspection remains unavailable to the connected integration (403); earlier repository checks indicated protection is not enabled. Do not merge while branch protection and independent-review/release gates remain unresolved.
- Preserve dependency order: #798 → #799 → #815; #798 → #800 → #811; #798 → #799 → #809 → #812 → #816. PR #812 also includes the server-side client-disconnect cancellation layer. Recheck branch ancestry and exact-head Actions after every parent merge or rebase.
- PR #808 is the existing documentation reconciliation branch, current head `6fc0b9730ce13f7a0624d63a79ed68447218eee1`, based on main `d7557d94d38cdb83fda96f6808a91577c651ee77`. Its push CI [51740498968](https://github.com/mixmasti12-create/darkfinmo/actions/runs/51740498968), PR CI [51740501315](https://github.com/mixmasti12-create/darkfinmo/actions/runs/51740501315) and CircleCI all passed. On the PR event, read-only Agent OS bundle validation job `159951227989` passed; the artifact upload step and write-capable publisher job `159951448038` were skipped. No publisher write occurred in these latest checks.
- Scheduler T2 PRs #801, #803, #805, #806, #807 and #810 had passing automated qualification in prior exact-head checks, but remain unreviewed infrastructure/database/storage/sandbox changes. Do not merge, bind production data, or activate any worker or poller without independent Risk/security review and maintainer/owner authorization.

### Immediate next work

1. Obtain independent review for #815 and its parent #799/#798; preserve exact dependency order and do not merge while branch protection and release gates remain unresolved.
2. Obtain independent review of #798 and the application PRs; resolve branch protection and release/rollback controls before any merge.
3. Integrate P0 chat/search/cancellation in dependency order, then repeat production commissioning evidence only after approved merges.
4. Keep durable scheduler/database work behind its isolated validation and independent security gates.
5. Keep the backend-first model-loading redesign in the recorded later plan; do not displace the current P0 chat/search/cancellation work.

No production deployment, owner acceptance, real-device qualification or worker commissioning is implied by this update.
