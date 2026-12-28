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

## Latest source-verified Entity Core acceptance state — 24 December 2026

**Production:** GitHub `main` remains `d7557d94d38cdb83fda96f6808a91577c651ee77`; Render deployment `dep-dckru6s9v7es739ju7n0` remains live on that exact SHA. All PRs described below are branch-level work, not deployed capability.

### Chat/research and shared model reliability

- Public research is already covered by an actual Playwright browser test in #799: the owner sends a request in Entity Core chat; the assistant transcript receives the retrieval-only deliverable with source title, extracted unverified excerpt, search and page timestamps, evidence boundary and compact source link; Data Scout, Risk Auditor and Commander stages are checked; the task trace and conversation survive reload.
- #809 adds owner stop controls for the Free Web Research screen and prevents late search/page responses from appearing after cancellation. Its exact-head push/PR CI, browser smoke and CircleCI passed.
- #812 carries Stop from the browser into HTTP route cancellation, search-provider fetches, Google News RSS fallback and public page recovery. The page reader now cancels its per-request DNS Resolver on owner stop/timeout, destroys the pinned HTTPS request on abort, and refuses to cache cancelled work. Head `ca336236c6abcc63592ad6a0a7119d7a741a7855` passed complete push/PR CI including Playwright and CircleCI. Head `e05978909d8b6585310eff7ec84fc5e7862f532e` adds the integrated real HTTP-disconnect→page-service→DNS-resolver regression; exact-head push CI [51623875233](https://github.com/mixmasti12-create/darkfinmo/actions/runs/51623875233), PR CI [51623885697](https://github.com/mixmasti12-create/darkfinmo/actions/runs/51623885697), including the full Playwright browser regression, and CircleCI all passed.
- #800 provides shared browser model-load and inference cancellation. #811 ensures owner-cancelled model loads render as a neutral stop instead of a generic error while retaining error visibility for integrity/runtime failures. #811 exact-head push/PR CI and CircleCI passed on `49e9cbdc1e0606212f6d5d080d702cf2ce08b496`.

### Operational employee and governance boundaries

The six canonical permanent employee identities remain Commander, Data Scout, Quant Strategist, Risk Auditor, UX Intelligence and Evolution Agent. This cancellation work does not alter employee permissions, private memory, autonomy level, model routing or owner authority. Independent review remains absent for the currently open PR queue; no merge or production commissioning is claimed.

Backend Model Centre P11 and provider cutover P12 remain deferred until the complete existing P0–P10 roadmap is implemented, independently reviewed, production-verified and owner-accepted. Render remains the existing website/control plane. No model host, production DB, storage, worker, poller or recurring schedule was activated.

---

## Live acceptance and commissioning state — 22 December 2026

**GitHub main:** `d7557d94d38cdb83fda96f6808a91577c651ee77`. **Render production:** `darkfinmo-production` remains live on that exact SHA via deployment `dep-dckru6s9v7es739ju7n0`. This remains the only deployed application baseline.

**Free Web Research stop controls:** PR [#809] ready for review(https://github.com/mixmasti12-create/darkfinmo/pull/809), exact head `5ad6c8d30b942e7130c3af7f573875e5e797fb74`, is stacked on #799. Exact-head push CI [51057502369](https://github.com/mixmasti12-create/darkfinmo/actions/runs/51057502369), PR CI [51057510613](https://github.com/mixmasti12-create/darkfinmo/actions/runs/51057510613), browser smoke [51057502376](https://github.com/mixmasti12-create/darkfinmo/actions/runs/51057502376) and CircleCI passed. The browser regression confirms both Stop-search and Stop-recovery, plus suppression of late responses after cancellation. This is **branch-level acceptance only**: the PR is not merged, not deployed and has no independent review. Rebase it after #799 is integrated, then rerun checks on the final head.

**Unresolved production gates:** #801 still requires reconciliation/rehearsal of the actual PostgreSQL login principal against migration 0024's SET-only service-role membership; #803 still requires actual private-bucket policy attestation and canonical evidence-row binding; #805 still requires authenticated independent worker identity rather than caller-supplied worker labels; #807 still requires production-host qualification, artifact-writer integration, independent security review and owner commissioning. The scheduler, storage and Risk-provenance proposals remain unmerged. No production DB migration, bucket binding, scheduler worker, poller, recurring timer, recovery executor or L3/L4 autonomy is active.

The complete pre-existing roadmap P0–P10 remains the priority. Backend Model Centre implementation and provider cutover remain deferred until P0–P10 is independently accepted and the final owner workflow has passed.

---

## Master-plan alignment update — 22 December 2026

The governing architecture, execution phases and acceptance criteria are now consolidated in [DarkFinMo Master Execution Plan — Backend-First Entity Core](./DARKFINMO_MASTER_EXECUTION_PLAN_2026-12-22.md). Preserve the existing single-website Entity Core, Universal Agent Runtime, Business Capability Layer, six permanent employees, bounded dynamic specialists, and separate Node Agent OS, Browser Agent OS and Entity Core task/evidence/private-memory stores.

**Model Centre redesign:** backend-managed local/open inference is a later P11/P12 architecture evolution, deferred until the entire existing roadmap P0–P10 is complete and accepted. First finish the in-flight chain #798 → #799/#800/#801 → #803/#805 → #806/#807, then all prior research, orchestration/BCL, specialist, six-employee, current local-first, Evolution, reliability/security, domain-proving and owner-verification work. Keep the existing Render Free web service as the control plane; do not place large model weights or substantial inference in it. Only after P0–P10, extend Node Agent OS's Ollama/llama.cpp support behind an authenticated private backend boundary and qualify the host, artifact lifecycle, model loading, resource limits, queues, cancellation, attestation and owner-facing status. Browser WebLLM remains in place during prior-roadmap implementation. No silent paid/cloud fallback, no public unauthenticated model endpoint and no premature removal of the current browser path.

**Verified baseline:** GitHub main `d7557d94d38cdb83fda96f6808a91577c651ee77`; Render is live on the exact SHA via `dep-dckru6s9v7es739ju7n0`. Reconcile the rest of this historical checkpoint against the current plan and live source before using older branch hashes or completion claims.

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


**Repository:** `mixmasti12-create/darkfinmo`  
**GitHub main:** `be33315f36ffe712001334cd3e158f1d7d53d351` (PR #776 documentation-only reconciliation).  
**Application-source change:** `0af11b61427229c1e47becfbbc3ca788ecd2f873`.  
**Verified live production:** Render deployment `dep-dckhp0c9v7es73bmupa0` is live on exact GitHub-main SHA `be33315f36ffe712001334cd3e158f1d7d53d351`, confirmed 21 December 2026.
**Product:** Entity Core remains inside the existing DarkFinMo website; no separate app or chatbot product.

## Latest merged application change

PR #775 merged as application-source change `0af11b61427229c1e47becfbbc3ca788ecd2f873`. It propagates cancellation through Entity Core public research, Finance & News, instrument search, World Bank research and subsequent page retrieval. Post-merge DarkFinMo CI, browser smoke, real-source/Evolution qualification, GitLab mirror and CircleCI passed. Documentation-only PR #776 then advanced GitHub main to `be33315f36ffe712001334cd3e158f1d7d53d351`; Render deployment `dep-dckhp0c9v7es73bmupa0` is live on that exact main SHA.

## Current scheduler engineering state

- **S0/S1:** deterministic in-memory simulator and lifecycle tests; not durable or cross-process.
- **S2:** database-agnostic serializable transaction contract and type surface; no real scheduler database adapter, migration or DB conformance proof.
- **S3:** manual single-shot orchestration module in main; executor is injected and in-process, with no production runtime registration.
- **S3 acceptance remains open:** disposable process/workspace, independently verified secret denial, filesystem/network isolation, executor hard resource limits and forceful cancellation, artifact redaction/integrity and isolated fault-injection tests.
- **S4:** PR #769 is open at exact head `cf1811dbee9859d70a19c21c8e2d2b2b43adb6f8`, based on GitHub main `be33315f36ffe712001334cd3e158f1d7d53d351`. It adds read-only owner-scoped recovery classification and privacy-allowlisted aggregate summaries; exhausted queued attempts fail closed as `attempt_limit_reached`. Exact-head DarkFinMo CI, browser/workspace smoke, Android Companion, CircleCI and Agent OS Function bundle/publication all passed. No independent review is recorded.
- **S5/S6:** independent security/governance review and separate commissioning remain mandatory.
- **Governance:** GitHub main metadata reports `protected=false` and required status-check enforcement off; this remains a hardening gap.

S4 is not recovery execution, durable telemetry, runtime registration or scheduler activation. No worker, queue poller, timer, retry loop, production migration or recurring schedule is enabled.

## Architecture and operating constraints

Keep Entity Core, Universal Agent Runtime, Model Centre, Business Capability Layer and the distinct Node Agent OS, Browser Agent OS and Entity Core stores/workspaces. Owner authority and permissions remain explicit; no agent grants itself permission or bypasses Risk veto. Evolution remains advisory and owner-triggered. No paid fallback, brokerage, real-money trading, paper trading, unbounded specialists or uncommissioned background execution. Final owner verification remains P9.

---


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


## Previous Entity Core build snapshot — recovery, Evolution and Risk source-diversity release (13 December 2026; superseded by the verified update above)

**Current GitHub main:** `b08b0e3797771e8500139220ae7bbdaa033e422a`. PR #653 is a duplicate merge of the same seven-file source-diversity change already merged by PR #652; comparison from `6e3d223e7a754b7a5b32ed4649b2c6c88dc07af5` to `b08b0e3797771e8500139220ae7bbdaa033e422a` reports zero changed files.  
**Latest confirmed production release:** Render `darkfinmo-production` is live on exact main `b08b0e3797771e8500139220ae7bbdaa033e422a`, deployment [dep-dceq6j4nqljs73a02nj0](https://dashboard.render.com/web/srv-dc4l60e1egvs738s0r2g/deploys/dep-dceq6j4nqljs73a02nj0). Render reports successful build, exact release-manifest SHA, built-server smoke pass and `deploy_ended` / `live` for the existing Free Singapore service.

- **PR #647 merged:** Browser Agent OS cross-profile snapshot acceptance. The restore transaction now preserves the first account-ownership/validation failure instead of allowing a later IndexedDB abort error to replace it. Chromium coverage uses three isolated profiles and verifies account-mismatch rejection without writes, restore of all six employees' private memory/workspace records, source evidence, Risk verification, Evolution advisory review history and five executable-role model invocation records. Interrupted tasks require manual review, run leases are cleared, schedules are disabled and model weights/caches are not copied. This is browser-context acceptance, not a physical-device restore or shared-ledger merge. Production deployment [dep-dcepqs15efls73958ko0](https://dashboard.render.com/web/srv-dc4l60e1egvs738s0r2g/deploys/dep-dcepqs15efls73958ko0) ran on exact merge SHA `fd5a1647471e6cbaad9c3813a6781835eef24492`; post-merge GitHub CI, browser/workspace/account smoke, GitLab mirror and CircleCI passed.

- **PR #625 merged:** Entity Core encrypted recovery acceptance across separate Chromium browser profiles. The test uses the production AES-256-GCM/PBKDF2 recovery implementation and a real file input, rejects a wrong passphrase and a different account before import, preserves destination-only work and restores owner-bound task/model-invocation evidence. It is automated browser-profile testing, not a physical second-device transfer or cloud sync. Exact-head CI, browser smoke and CircleCI passed; post-merge CI [49015219725](https://github.com/mixmasti12-create/darkfinmo/actions/runs/49015219725), browser smoke [49015219859](https://github.com/mixmasti12-create/darkfinmo/actions/runs/49015219859), GitLab mirror [49015219733](https://github.com/mixmasti12-create/darkfinmo/actions/runs/49015219733) and CircleCI passed. Render deployment [dep-dceptanb9u1s73cugt40](https://dashboard.render.com/web/srv-dc4l60e1egvs738s0r2g/deploys/dep-dceptanb9u1s73cugt40) is live on exact commit `c0d078662b4a6600e21070be1276d36a0bd8d74c`.

- **PR #648 merged:** Entity Core Finance & News browser acceptance now checks that Evolution remains a separate owner-triggered terminal review: no Evolution artifact is created automatically, the action remains disabled before the browser-local model is loaded, and the owner gate persists after page reload. This test is synthetic UI/acceptance evidence; it does not execute Evolution or establish model reasoning quality. Exact PR-head DarkFinMo CI [49015313506](https://github.com/mixmasti12-create/darkfinmo/actions/runs/49015313506), browser/workspace/account smoke [49015322723](https://github.com/mixmasti12-create/darkfinmo/actions/runs/49015322723) and CircleCI passed. Post-merge browser/workspace/account smoke [49015665183](https://github.com/mixmasti12-create/darkfinmo/actions/runs/49015665183), GitLab mirror [49015665144](https://github.com/mixmasti12-create/darkfinmo/actions/runs/49015665144) and CircleCI passed; post-merge main CI [49015665087](https://github.com/mixmasti12-create/darkfinmo/actions/runs/49015665087) passed its full Chromium regression.

- **PR #652 merged — Entity Core Risk source-diversity screen:** the existing Finance & News Risk Auditor now computes a six-source-bounded summary of unique accepted URLs, observed hostnames and curated publisher/official-entity labels from the existing finance-source identity registry. The summary is persisted in the Risk review and evidence-ledger checkpoints, sanitized on restore and loaded on demand rather than in the initial Entity Core bundle. Unit and orchestration tests cover URL deduplication, registry aliases, publisher/official categorization, unsafe URLs, the empty state, persistence and the lazy-load boundary. It does not authenticate a publisher, verify document authorship, establish source/editorial independence, prove claims or assess reuse rights; all five evidence dimensions remain explicitly `not_assessed`. It does not upgrade source eligibility or the Risk status. Exact PR-head validation: CI [49016825752](https://github.com/mixmasti12-create/darkfinmo/actions/runs/49016825752), browser/workspace/account smoke [49016825758](https://github.com/mixmasti12-create/darkfinmo/actions/runs/49016825758), signed-in owner-review browser acceptance [49016825769](https://github.com/mixmasti12-create/darkfinmo/actions/runs/49016825769), Android build [49016825736](https://github.com/mixmasti12-create/darkfinmo/actions/runs/49016825736) and CircleCI passed. Post-merge main CI [49017182506](https://github.com/mixmasti12-create/darkfinmo/actions/runs/49017182506), browser smoke [49017182512](https://github.com/mixmasti12-create/darkfinmo/actions/runs/49017182512), GitLab mirror [49017182492](https://github.com/mixmasti12-create/darkfinmo/actions/runs/49017182492), Android [49017182470](https://github.com/mixmasti12-create/darkfinmo/actions/runs/49017182470) and CircleCI passed. Render deployment [dep-dceq6a5g1s2s7394f490](https://dashboard.render.com/web/srv-dc4l60e1egvs738s0r2g/deploys/dep-dceq6a5g1s2s7394f490) confirmed exact merge SHA `6e3d223e7a754b7a5b32ed4649b2c6c88dc07af5` live; the subsequent duplicate merge commit has the same tree and is now also live on `b08b0e37` via deployment [dep-dceq6j4nqljs73a02nj0](https://dashboard.render.com/web/srv-dc4l60e1egvs738s0r2g/deploys/dep-dceq6j4nqljs73a02nj0).

- **PR #653 merged:** duplicate merge of the same source-diversity implementation as PR #652, with zero source-tree delta between the two merge commits. Exact PR-head CI [49017104051](https://github.com/mixmasti12-create/darkfinmo/actions/runs/49017104051), browser/workspace/account smoke [49017104027](https://github.com/mixmasti12-create/darkfinmo/actions/runs/49017104027), signed-in owner-review acceptance [49017104098](https://github.com/mixmasti12-create/darkfinmo/actions/runs/49017104098), Android build [49017103983](https://github.com/mixmasti12-create/darkfinmo/actions/runs/49017103983) and CircleCI passed. The resulting main commit's GitLab mirror [49017548207](https://github.com/mixmasti12-create/darkfinmo/actions/runs/49017548207) passed. This is not a second implementation or a separate product change.

**Still not accepted:** a human owner-run, signed-in Entity Core Finance & News mission using an actually loaded and attested browser-local model, followed by the separate owner-triggered Evolution review on the same completed task; physical second-device recovery; host/power-loss recovery; claim truth, publisher authenticity, authorship, independent corroboration and reuse-rights assessment; settled complex-Quant cohorts; physical Android use; and free-tier stop/budget/restart controls. L2 remains selective and runtime/work-unit-specific. L3/L4 remain uncommissioned. No hosted worker or recurring schedule was activated; no paid always-on dependency, paper trading or autonomous real-money trading was introduced.

**Next priority:** complete the real owner-initiated Entity Core Finance & News mission and separate Evolution review, then complete real second-device restore and claim-level corroboration. Keep Node Agent OS, Browser Agent OS and Entity Core execution/evidence stores independent.


> This is the canonical resume record for the approved Universal Entity Core implementation. Read it before continuing after an interruption. Update it after each durable implementation or verification unit. This file is temporary: delete it only when every phase is complete, the live website and APK are on the same verified release, and the final acceptance checklist passes.

## Current resume checkpoint — 12 December 2026, after PR #619

**Verified repository baseline:** GitHub main is `59653bbc00f01f87c973a689f2dc06ab0eb6260f`. PRs #609 and #613/#614 account-scope Entity Core private records and include task-bound model invocation history and Risk-qualified Quant receipts in the encrypted backup. PR #616 fences backup export, restore and peer-tab refresh with the existing profile-wide execution lock; PR #619 adds actual two-tab Chromium acceptance of lock refusal, atomic IndexedDB restore and peer refresh. Render deployment [dep-dcek3ji4lgvc73el14o0](https://dashboard.render.com/web/srv-dc4l60e1egvs738s0r2g/deploys/dep-dcek3ji4lgvc73el14o0) is live on exact main commit `59653bbc00f01f87c973a689f2dc06ab0eb6260f`.

**Post-merge PR #619 validation:** DarkFinMo CI [48975441682](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48975441682), browser/workspace/account acceptance [48975441661](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48975441661), GitLab mirror [48975441703](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48975441703) and CircleCI passed. PR #619 exact-head CI [48975007900](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48975007900), browser/workspace/account acceptance [48975007872](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48975007872) and CircleCI passed. The full browser log explicitly records the real two-tab recovery pass. The isolated Function package is a build artifact only; no worker was activated.

**Production:** Render [dep-dcek3ji4lgvc73el14o0](https://dashboard.render.com/web/srv-dc4l60e1egvs738s0r2g/deploys/dep-dcek3ji4lgvc73el14o0) is live on exact main commit `59653bbc00f01f87c973a689f2dc06ab0eb6260f`, completed 12 December 2026 12:47:22 UTC. Render's configured build passed 1,935 tests with zero failures, Vite production build, release-manifest SHA verification and built-server smoke; the existing service started on port 10000. Render remains Free / Singapore / one instance / checks-pass auto-deploy. Public visual and human signed-in owner acceptance remain unverified.

**Architecture and operating constraints:** Entity Core, Browser Agent OS and Node Agent OS continue to own separate runtimes, identities, stores, private memories, permissions and evidence ledgers. PRs #613/#614 add Entity Core sidecar export/restore and PR #616 fences those operations with the existing Entity Core profile lock plus a metadata-only peer-tab invalidation channel. They do not add cloud sync, shared runtime ledgers, permissions, provider, worker, recurring schedule or trading authority. No paper trading or real-money trading capability has been introduced.

**Next resume priority:** (1) human owner-run Entity Core Finance & News L2 mission in the actual browser profile with an attested loaded local model, permitted source capture, Data Scout evidence, Quant artifact, UX exact-report review, independent Risk receipts and a separate Evolution terminal review on the same task lineage; (2) perform and verify the encrypted PR #610/#613 backup/restore on a separate physical device/profile—the same-browser two-tab E2E does not satisfy this gate; (3) demonstrate source truth, publisher authenticity, independent corroboration and source reuse rights separately; (4) complete five distinct settled complex-Quant outcomes per exact runtime/profile; (5) verify free-tier safety/stop/pause budgets and physical Android use. Entity Core task-bound model invocations and qualified Quant receipts are included in the encrypted file; export/restore is serialized by the shared browser-profile lock and peer tabs reload after a committed restore. Node/Browser Agent OS stores, global readiness benchmarks without owner/task scope, model weights and provider credentials remain separate/excluded. L3/L4 remain uncommissioned. Do not activate workers/schedules or paid services.

**Latest verified two-tab browser acceptance — PR #619:**
- Added `.qa/entity-core-cross-tab-recovery-browser.mjs` to the full Chromium regression suite. It opens two same-origin pages in one browser context and exercises actual Web Locks, IndexedDB and BroadcastChannel.
- The test persists an existing Entity Core task, constructs a valid owner-bound recovery snapshot with an additional terminal task and a separate model-invocation sidecar, and hydrates the peer tab with the old state before restore.
- While the peer tab owns the profile-wide task lock, restore fails with `already_running`; the existing task snapshot remains unchanged and no invalidation is broadcast. After release, the real storage adapter atomically restores the additional task and model evidence, broadcasts invalidation while holding the lock, and the peer waits for the lock before reloading IndexedDB.
- The peer verifies the additional task remains terminal (no re-execution) and the separate model-invocation record is present. The CI log explicitly records the test pass.
- PR #619 exact-head DarkFinMo CI [48975007900](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48975007900), browser/account smoke [48975007872](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48975007872) and CircleCI passed. Post-merge main CI [48975441682](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48975441682), browser/account smoke [48975441661](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48975441661), GitLab mirror [48975441703](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48975441703) and CircleCI passed. Render [dep-dcek3ji4lgvc73el14o0](https://dashboard.render.com/web/srv-dc4l60e1egvs738s0r2g/deploys/dep-dcek3ji4lgvc73el14o0) is live on exact SHA `59653bbc00f01f87c973a689f2dc06ab0eb6260f`.
- This is synthetic same-browser-context acceptance, not cloud sync, a physical second-device transfer or a human owner-run Finance & News mission.

**Latest verified recovery-consistency increment — PR #616:**
- Portable Entity Core export reads primary task state and its model-invocation/Quant-receipt sidecar stores while holding the existing browser-profile execution lock. The snapshot is consistent with respect to foreground task mutations.
- Restore holds the same lock from preflight validation through its atomic IndexedDB transaction. A task currently executing in another tab prevents restore; the lock is acquired inside the storage adapter to avoid nested UI/store locking.
- On successful commit and owner revalidation, the store broadcasts a data-free invalidation event before releasing the lock. Other Entity Core tabs queue on the same lock, reload persisted IndexedDB state and reapply their UI projections. No stale payload is copied across tabs.
- PR #616 exact-head and post-merge CI/browser/account/Android/CircleCI checks passed. Render [dep-dcejjn8jo6nc73c4975g](https://dashboard.render.com/web/srv-dc4l60e1egvs738s0r2g/deploys/dep-dcejjn8jo6nc73c4975g) is live on exact main SHA. Production build passed 1,935 tests, release-manifest verification and built-server smoke.
- This is same-browser-profile consistency, not cloud sync or a real second-device restore. Node Agent OS and Browser Agent OS persistence remains separate; no worker or schedule was activated.

**Latest verified recovery increment — PRs #613 and #614:**
- PR #613 added two optional arrays to the existing encrypted Entity Core v1 backup: owner/task-bound model invocation rows and account-owned, same-runtime Risk-qualified standard/complex Quant receipts. The six model calls linked from each receipt are restored with the evidence.
- PR #614 corrected the schema mismatch: stored Risk reviewer lineage is represented by reviewerInvocationId and reviewerOutputHash, not a nested modelInvocation object. Export now selects the Risk invocation using that stored ID; validation checks the exact same task, run, account, model, digest, review scope, verification, check counts and timestamp.
- Restore revalidates artifact hash/registered Risk qualification and writes Entity Core state plus the two sidecar stores in a single IndexedDB transaction, preserving existing IDs. Legacy v1 files remain importable. Node Agent OS and Browser Agent OS ledgers remain separate; no cloud sync or worker was added.
- Exact-head and post-merge checks passed for PR #613 and PR #614. PR #614 post-merge main CI [48969356872](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48969356872), browser/workspace/account smoke [48969356805](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48969356805), GitLab mirror [48969356845](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48969356845), CircleCI and isolated Function packaging passed. Render [dep-dcej495g1s2s738rd6h0](https://dashboard.render.com/web/srv-dc4l60e1egvs738s0r2g/deploys/dep-dcej495g1s2s738rd6h0) is live on exact main SHA.

**PR #593 — Entity Core UX checkpoint persistence:** the Finance & News UX review was already produced by UX Intelligence and checked by final Risk, but the Entity Core checkpoint sanitizer discarded the typed `financeReportUxReview` result. The fix adds a bounded, typed sanitizer requiring the expected review type, exact SHA-256 report identity, five allowlisted check IDs, check/status consistency, bounded summary and evidence refs; refs are deduplicated and malformed or contradictory receipts fail closed. A unit regression verifies preservation and rejection behavior.

**PR #593 — real-source browser qualification:** the dedicated SEC filing browser test now asserts Data Scout, source Risk, Quant, Quant Risk, Commander report draft, UX Intelligence exact-report review, final Risk report verification and Commander publication on one task/trace/execution run. It binds exact invocation output hashes, verifies final Risk's `ux_review_bound_to_exact_report` receipt, and verifies checkpoints, UX artifact, verification and invocations survive same-profile reload. It asserts Evolution stays out of ordinary specialist dispatch and remains a disabled owner action until a local model is loaded. Search discovery is fixed test input; the application fetches a real SEC filing page. This does not establish claim truth, publisher authenticity, independent corroboration, reuse rights, financial forecast quality, or that a human owner loaded a model and performed Evolution review.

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

**Current maturity:** L1 assisted workflows are substantially present; selected L2 role/runtime/task lanes are accepted, including this bounded Entity Core capture/report evidence path. The all-six-role operational L2 criterion is still open. The PR #593 browser qualification is not a human owner-run six-employee mission; a real owner session must load and attest the approved browser-local model, run the permitted Finance & News mission, verify persisted source/Quant/UX outputs and exact independent Risk receipts, and trigger Evolution separately on the same terminal task. Evolution remains advisory and owner-controlled. L3 autonomous departments and L4 governed organization management are not released. Node Agent OS, Browser Agent OS and Entity Core task/evidence ledgers and private memories remain separate. No hosted always-on worker or recurring schedule is commissioned, and real-money trading and paper trading remain prohibited.

**Next acceptance gates:**
1. Complete a human owner-initiated Entity Core Finance & News mission using an attested browser-local model and permitted source capture. Verify Commander planning/publication, Data Scout evidence, Quant output, UX exact-report review, independent Risk receipts, persisted handoffs and a distinct Evolution review on the same terminal task/trace. Owner approval remains required.
2. Prove source rights and independent corroboration separately from metadata/lineage integrity; do not infer issuer/publisher claim truth from the SEC capture test or Risk hash verification.
3. Complete exact runtime/role/profile Model Centre v4 qualification using at least five distinct settled task outcomes per cohort; synthetic benchmark cases and receipts do not count.
4. Continue runtime-specific BCL cancellation, retry, interruption/restart and recovery acceptance. PR #595 verifies Browser Agent OS pause and exact tool-permission revocation for all five executable Browser work units. PR #596 makes Entity Core Model Centre generation/streaming fail closed when its task AbortSignal is set or the role becomes inactive before/during asynchronous authorization, with six-role regression coverage. This is not cancellation/recovery parity across Node, Browser and Entity Core; keep their stores and task ledgers separate.
5. Prove host/device-loss and cross-device workspace/checkpoint reconstruction and free-tier stop/monitoring budgets before any recurring worker proposal. No L3/L4 commissioning until all applicable gates pass and the owner approves.

## Product outcome

DarkFinMo is one universal, chat-first AI operating system. Entity Core is the single user-facing entry point. The user types a request once; Core understands it, chooses the required models, tools and agents, executes approved work, records evidence/progress, verifies the result and returns the answer in the same conversation. Users should not have to open separate search panels, manually activate skills, route ordinary requests to Commander, or manage individual agents.

The platform includes a strong Finance & News department but is not finance-only. Universal Entity Core and the specialist Agent OS are separate responsibilities connected through a shared Core, task contract and event bus.

## Central design principle — governed Digital Workforce

DarkFinMo is to evolve from an AI-powered finance application into a **governed digital organization**. The agents are operational AI employees, not chat personas. This is an operational capability target, not a claim that AI has human-equivalent judgment, accountability, or unrestricted authority. Finance and market intelligence remain DarkFinMo's primary product identity; the shared workforce infrastructure may also operate approved technology, data, operations, compliance, quality, product, and customer workflows.

### Employee contract

Every agent is an independently governed role connected through the shared Core. Its operational contract must define:

- **Identity and ownership:** stable role, job description, objectives, scope, owner, and measurable deliverables.
- **Working context:** private memory, approved knowledge, dedicated workspace, task queue, execution history, and durable checkpoints.
- **Capabilities:** registered skills, tools, model assignments, data boundaries, execution location, and explicit permission scope.
- **Execution:** a bounded plan → permission check → tool execution → inspection → verification → reporting loop, with pause, cancellation, retry, and recovery behavior.
- **Collaboration:** task delegation and handoff through the shared task/event contract; private memory is not implicitly shared.
- **Accountability:** timestamped task records, tool/model traces, source provenance, outputs, errors, approvals, checkpoints, and audit history.
- **Performance and improvement:** task completion and quality measures, reliability, evidence coverage, cost/resource use, user feedback, and evaluated improvement proposals.

The eight workforce capabilities are intelligence, memory, execution, communication, ownership, collaboration, accountability, and improvement. Each must be backed by a real implementation and observable evidence; a role card, prompt, personality, status label, or explanation of what an agent *could* do is not proof of capability.

### Operational definition

An agent counts as operational for a particular job only when it can accept an authorized task, select and invoke a real registered executor, produce the requested work, persist evidence and checkpoints in the canonical task record, verify the result against explicit acceptance criteria, record measurable outcome/error status, and report what it accomplished. Unavailable tools, denied permissions, missing data, and unverified conclusions must be surfaced as blockers rather than represented as success.

### Autonomy and authority

Autonomy is assigned per workflow and capability, not inferred from the presence of an agent:

1. **Assisted employee:** researches, plans, prepares outputs, and recommends actions for owner review.
2. **Operational employee:** executes bounded tasks through permitted tools, verifies results, and maintains its workspace and records.
3. **Autonomous department:** coordinates multiple agents, manages approved recurring work, monitors outcomes, and resolves routine exceptions inside policy.
4. **Autonomous organization:** coordinates departments against owner-approved objectives, proposes resource allocation and strategic changes, and reports organizational performance.

The human owner remains the authority. High-impact financial decisions, external communications, security or permission changes, repository writes, production deployments, and other consequential side effects require explicit approval at the appropriate boundary. DarkFinMo must not perform autonomous real-money trading or reintroduce paper trading. The Evolution Agent may learn from evaluated failures and propose versioned changes; it may not silently expand its permissions, alter secrets, or deploy itself.

### Free-first operating constraint

The workforce must tolerate service restarts and intermittent execution. Use durable task state, idempotent operations, bounded leases, checkpoints, explicit resumption, and request-driven or scheduled execution where the free hosting plan permits it. Website-open autonomy is distinct from always-on background execution. No phase may assume a continuously running paid worker or a paid model/API dependency by default.

## Non-negotiable architecture

1. **Entity Core:** one chat interface, conversation history, uploads, projects/workspaces, research, coding, tasks, activity, memory, models and connections.
2. **DarkFinMo Core:** identity/account ownership, stable task ledger, permissions, scheduler, event bus, shared evidence, checkpoints, audit trail, evaluation and bounded evolution.
3. **Universal Orchestrator:** receives every chat request; decomposes objectives; selects tools, models and agents; manages dependencies/retries/cancellation; returns a final result to the original conversation.
4. **Agent OS:** independent roles with identity, objectives, reasoning loop, private memory, skills/tools, workspace, permissions, execution history and checkpoints. Initial six roles:
   - Commander — plans, delegates, coordinates and synthesizes.
   - Data Scout — research, source discovery and evidence extraction.
   - Quant Strategist — calculations, quantitative analysis and scenario modelling.
   - Risk Auditor — challenges assumptions, checks sources and can veto unsafe/unsupported results.
   - UX Intelligence — interface, usability, accessibility and workflow quality.
   - Evolution Agent / Meta-Improver — studies failures and proposes evaluated improvements.
5. **Shared Core / Event Bus:** routes tasks and approved evidence between agents without merging their identities or private memories.
6. **Model Centre:** one provider-neutral registry and gateway for browser-local WebLLM, compatible Android-local runtimes where supported, Ollama, llama.cpp and optional compatible remote providers. Every model has capabilities, hardware requirements, cost/privacy classification, permissions, availability, assignment, usage and fallback. No frontend API-key exposure. Free-first default; no paid dependency without explicit approval.
7. **Tool and Skill Registry:** all current and future adapters registered with schema, executor, permissions, data boundary, execution location, health, rate/cost limits and evidence requirements. A capability is not marked available merely because it appears in a registry.
8. **Shared persistence:** one canonical account-owned task/evidence/event record. IndexedDB is a browser cache/offline workspace, not a competing master ledger. Neon/Postgres may be the shared persistence layer after exact candidate-branch binding and migration validation.
9. **Website + Android:** same Core APIs, task lifecycle, permissions, task IDs, event stream, evidence and conversation linkage. Android becomes an execution companion after secure pairing, session-renewal design, approved task executor and real-device testing.
10. **Safety boundary:** no autonomous real-money trading or paper trading. No arbitrary shell, unrestricted device access, credential disclosure, unapproved repository writes, merges, deployments, service changes or production database mutation. External write actions require least-privilege permissions and per-action approval. Evolution cannot change its own permissions or silently deploy changes.

## Standard task lifecycle

`message → task → plan → permission check → execution → evidence → verification → final answer`

Required durable fields: task ID, conversation ID, account/user owner, objective, plan/version, selected agents/tools/models, permission decisions, status, timestamps, checkpoints, evidence references, outputs, errors and final response reference.

Statuses: `created`, `planned`, `running`, `waiting_for_input`, `waiting_for_approval`, `blocked`, `completed`, `failed`, `cancelled`.

Support idempotency, bounded retries, leases, cancellation, pause/resume, reconnect recovery and traceable agent/tool/model events.

## Digital Workforce maturity snapshot — 2026-12-06

This is an evidence-based implementation snapshot, not a percentage-complete claim.

| Area | Current evidence | Maturity |
| --- | --- | --- |
| Entity Core and orchestration | One chat-first entry point, task contract/ledger, orchestrator, capability dispatch, and merged chat-to-specialist-runtime wiring exist. Several routes still use dedicated executors rather than a general-purpose planner. | Partial |
| Six specialist roles | The six roles and runtime handlers exist, with role-specific task execution and shared coordination. Fully independent employee-grade memory, workspace, permission, performance, and recovery behavior is not yet demonstrated end to end for every role. | Partial |
| Execution and persistence | Browser task state/outbox and execution locking exist; Android device-runner and persistent Node Agent OS queue code exist. PR #189 adds cross-client canonical claims and stale-generation fencing, but remains unmerged. | Partial; cross-client release gate open |
| Model Centre | Shared browser WebLLM routing and local Ollama/llama.cpp adapters exist. Provider availability, capability discovery, agent-specific routing, and fallback are not yet proven as one complete live system across website, Node worker, and Android. | Partial |
| Tool and business capabilities | Public research, document intake, finance/data analysis, and selected GitHub/Render read-only integrations exist. A complete universally health-checked, permissioned Tool/Skill Registry and broad operations/customer workflows remain unfinished. | Partial |
| Accountability and quality | Canonical task events, evidence/provenance structures, checkpoints for supported surfaces, and Risk Auditor/evidence-review tests exist. Common outcome metrics and independent substantive verification are not yet consistently wired to every agent and workflow. | Partial |
| Evolution and learning | Learning/evolution modules and evaluation-oriented tests exist. Continuous production self-modification is not enabled; changes must remain proposals with isolated evaluation and approval. | Bounded foundation |
| Autonomy and scheduling | Browser Agent OS is documented as manually triggered; the persistent worker source exists, but live worker/scheduler activation and exact database binding are not verified. Level 3 and Level 4 autonomy are future stages. | Limited Level 1/2; higher levels not active |
| Website and Android acceptance | The Render candidate is on the Free plan with auto-deploy off. Current PR-189 migrations are tested on a disposable Neon child, not candidate or production. Physical Android pairing/execution/recovery/revocation and matching signed-session candidate acceptance remain open. | Not release-accepted |

The isolated candidate E2E Neon branch checked on 2026-12-06 does not contain `entity_core_task_execution_claims`; the disposable PR-189 test branch does. Do not assume either branch is the live Render candidate's database until the service's exact database binding is confirmed. No PR-189 migration is authorized for candidate or production by this checkpoint.

## Approved implementation phases

### Phase 1 — Universal Core execution contract and chat orchestration [ACTIVE]

- Define the canonical task/event/evidence contract and typed request/result schemas.
- Build one universal request orchestration entry point.
- Make every normal Entity Core chat message enter that entry point (not a separate hard-coded route tree).
- Plan task steps, inspect available capabilities, resolve dependencies and assign one or more agents/models/tools.
- Keep simple questions lightweight; complex tasks become coordinated missions.
- Route progress, checkpoints, blockers and final outputs back to the originating conversation.
- Persist and resume safely; no silent task completion.
- Add deterministic fallback and explicit unavailable/blocked states.
- Add tests for direct chat-to-orchestrator routing, task lifecycle, permissions, duplicate messages, errors and resume.

**Phase 1 acceptance:** A message submitted in the main chat creates one canonical task, the orchestrator plans it, dispatches available work through real registered executors, streams progress to that conversation and returns a truthful final result. No manually opened tools panel or separate Commander handoff is needed for ordinary tasks.

### Phase 2 — Universal Tool and Skill Registry

- Inventory existing adapters and distinguish implemented, connected, permissioned, tested and live.
- Register public research, page retrieval, scholarly data, finance/instrument/filing/market adapters, local analysis, documents, coding/static review, data science, GitHub, Render, memory, storage and Android capabilities.
- Normalize input/output schemas and evidence/provenance.
- Health-check each executor and report precise capability state.
- Add safe tool selection, policy checks, timeout/rate limits, retries and audit events.

### Phase 3 — Unified six-agent runtime

- Connect Commander, Data Scout, Quant Strategist, Risk Auditor, UX Intelligence and Evolution Agent to the same mission/task contract.
- Preserve independent agent identity, objective, reasoning loop, private memory, skills/tools, workspace, permissions and checkpoints.
- Add delegation, dependency graph, parallel execution where safe, agent-to-agent messages and Commander synthesis.
- Add Risk Auditor review/veto and evidence-linked output validation.
- No department should exist only as a UI demo, static status card or inbox message.

### Phase 4 — Unified Model Centre

- Replace fragmented model selection paths with one registry/gateway.
- Integrate WebLLM; compatible Android local inference; Ollama; llama.cpp; and optional OpenAI-compatible/other providers when configured.
- Discover model capabilities and actual availability; benchmark latency/quality/resource use where possible.
- Support per-agent primary/fallback assignments, structured outputs, tool calling, routing policy and usage traces.
- Keep credentials server-side and remote provider costs disabled by default.
- If no generative model is available, continue safe deterministic tasks and say which steps require a model.

### Phase 5 — Shared memory, persistence, event bus and autonomy

- Unify Entity Core task history, browser Agent OS and persistent Agent OS around one canonical account-owned ledger.
- Keep local browser storage as cache/offline only with explicit sync and conflict handling.
- Validate the exact isolated Neon branch bound to the candidate before any migration or pairing E2E.
- Build durable event stream, scheduler, leases, worker health, restart recovery and idempotent task execution.
- Add opt-in, visible autonomy while the website is open; persistent background work is separately permissioned and observable.
- Maintain evidence provenance, private agent memories and account isolation.

### Phase 6 — Android execution companion

- Reuse the same Core APIs and task/event/evidence contracts as the website.
- Finish secure pairing/revocation E2E against the verified isolated database.
- Add device capability detection, secure session renewal/rotation and account-bound task authorisation.
- Implement allowlisted task executors, checkpoints, pause/resume/cancel and result return.
- Add WorkManager for deferrable tasks and user-started foreground execution with persistent notification and stop control.
- Verify APK install, sign-in, pairing, task execution, interruption/recovery and revocation on a physical Android device.
- Do not enable unrestricted shell/device/file access.

### Phase 7 — Evolution Agent and continuous evaluation

- Collect task outcomes, tool/model failures, agent disagreements, verification errors and user feedback.
- Perform targeted re-research on failures and create evidence-backed learning records.
- Propose versioned prompt/skill/model/routing changes.
- Evaluate changes in isolated tests/benchmarks and require review for permission or release changes.
- Never silently self-modify production code, permissions, secrets or deployment settings.

### Phase 8 — End-to-end acceptance and release

Required scenarios: general question; current research; multi-agent investigation; document intake; coding/static review; data analysis; selected GitHub/Render diagnosis; finance/news with clear provider/licence limits; model unavailable fallback; offline/reconnect; duplicate submission; cancellation/resume; account isolation; permission denial; Android pairing and physical task execution.

- Run typecheck, complete unit/integration tests, built-server smoke, browser regression, API/worker tests and security tests.
- Test the candidate website and APK against the same backend release and task IDs.
- Verify health, database branch binding, worker status, model/tool availability and release provenance.
- Only after all acceptance checks pass, prepare one matching website/APK release. Production deployment and any database migration remain separate, explicitly reviewed release actions.

## Current inspection baseline (2026-12-05)

- GitHub repository: `mixmasti12-create/darkfinmo`; default branch `main`; latest merged code/QA SHA `6e6ad43f5b9503aa8fac34da24a3c2b257b9e497` (2026-12-05, PR #188; stabilizes a browser regression wait, with no application runtime changes or deployment).
- Candidate Render website: `https://darkfinmo-entity-core-release-candidate.onrender.com`; latest deploy `dep-dca44od9el5s7385b6v0` is `live` on GitLab commit `8ec10edeea5888655b28b941d12dba1bcbd09c1f` (PR #185 mirror). The deployed build passed typecheck, 1,182 automated tests, Vite production build and built-server smoke. A read-only GitHub Actions probe run `47548614238` (run #8) subsequently reached the public candidate: homepage and both built assets returned HTTP 200, health/release branch and commit identity matched, and the compiled JavaScript contained the exact isolated Neon Auth and Data API hosts for `br-snowy-mountain-ao4nw3an`. The probe also confirmed the guarded financial-data/forecast APIs still abstain and wrote no user data. Candidate auto-deploy remains off; no new Render deploy was initiated. The deployed candidate still runs `8ec10ede`; the GitLab source branch has since been synced through `d54774ce254ab117379ba4762f4589a0f6ecaea0` with the PR #186 source, read-only probe, workflow and checkpoint changes.
- Production Render website: `https://darkfinmo-production.onrender.com`; still on older commit `5fd6d5dc66d85cb2ce3cc2384b34607e96bfeb23`; auto deploy is off. Do not change in Phase 1.
- Android APK: a debug artifact exists and is candidate-domain bound. Source contains Keystore-backed pairing, the bounded foreground device runner and task linkage to the canonical Entity Core task identity. PR #178 was closed without merge; the exact live candidate Neon binding and physical Android installation/pairing/task acceptance remain unverified. No Android background worker/service is enabled.
- Browser Agent OS: IndexedDB-backed worker; runtime reports manual user-triggered execution, automatic execution false, one task per click and bounded tool steps.
- Main chat: `src/entity-core-chat.tsx` routes the normal user request through a universal task envelope, registered capability handlers and the Universal Agent Runtime. Public research, local-document intake and Finance & News have dependency-linked specialist execution graphs. Other routes still use their dedicated single-handler executors; this is not yet a fully general tool/skill planner or six independently running agents.
- Model Centre: browser WebLLM is routed through the shared provider-neutral Entity Core Model Centre for chat and other supported flows. The local Agent OS provider adapter exists, but loopback inference remains opt-in and its live website/Android registration and real-device execution are not verified.
- Node Agent OS: `agent-os/core.mjs`, `runtime.mjs`, `model-centre.mjs`, `tool-adapters.mjs`, `round-table.mjs`, `learning-engine.mjs`, `server.mjs`; Model Centre currently supports Ollama and llama.cpp via loopback. It is not the candidate website's universal chat backend.
- Neon persistent worker source exists at `functions/agent-os-worker/index.mjs`, but worker activation, schedule and exact live DB binding are not verified. Existing finance worker safety restrictions remain.
- Capability registry currently marks external actions as not enabled, Finance & News Commander as handoff-only, and GitHub/Render as selected-resource read-only.
- Historical older PRs remain open (#154, #150, #146); they are not part of the current active Phase 1 implementation and must not be merged blindly.
- Candidate Render deployment and local CI acceptance are evidenced separately; no independent public website interaction or physical Android session has been captured. No live user-task trace has been collected from the deployed candidate.

## Latest follow-up — 2026-12-05

- **PR #183 merged:** [fix(core): deduplicate concurrent Entity Core task execution](https://github.com/mixmasti12-create/darkfinmo/pull/183), squash merge commit `6e89aee033005349aa7a6e497a2d1858187c46c2`.
- **Files changed:** `src/entity-core-orchestrator.mjs` and `scripts/entity-core-orchestrator.test.mjs`.
- **Behavior:** the Universal Orchestrator keeps an in-flight promise per task ID + trace ID. Repeated calls sharing the same planned task and same orchestrator instance join one execution; callers receive independent cloned result objects. Separate task identities remain independently concurrent.
- **Tests:** new regression tests cover same-task concurrent calls invoking one executor only once, and different tasks starting concurrently. PR-head typecheck, complete automated suite, production build, built-server/API smoke, full browser regression, isolated Agent OS Function bundle/import/publication and CircleCI passed. The post-merge GitHub CI, browser workflow and CircleCI also passed.
- **Important limit:** PR #183's in-memory claim remains local to one orchestrator instance. PR #185 adds Web Locks across tabs within the same browser profile and same origin; it does not coordinate different browser profiles, physical devices, or Android WebViews with different lock/storage partitions. Cross-device task idempotency/history still depends on the canonical account-owned task ledger and verified database migration.
- **Canonical task ledger:** schema migration 0017, authenticated RPCs and a browser-local outbox are present in source. The migration has not been applied to production and the exact current candidate DB binding/acceptance is not verified. Until that is proven, do not describe cross-device task history as operational.
- **Candidate vs main:** Render service `darkfinmo-entity-core-release-candidate` is live on deployment `dep-dca44od9el5s7385b6v0`, sourced from GitLab candidate commit `8ec10edeea5888655b28b941d12dba1bcbd09c1f`. All eight PR #185 file blobs were verified identical to GitHub `main`; Render passed 1,182 tests, production build and smoke checks. Auto-deploy is disabled; later branch changes require another explicit candidate deployment.
- **Production:** `darkfinmo-production` remains on its separate older branch/snapshot, with auto-deploy disabled. No production deploy or database change was made.
- **Next exact task:** verify the account-owned task-ledger migration and authenticated cross-device task/event/checkpoint recovery on the candidate database; verify user-loaded WebLLM behavior; complete independent public HTTP/UI acceptance; and test APK pairing/task execution on a physical Android device. Keep production isolated. Only after these remaining Phase 1 gates are evidenced should Phase 2's universal Tool/Skill Registry become active.

### Candidate refresh — 2026-12-05 16:22 UTC

- Render candidate deploy `dep-dca3jgm8bjmc738qqm90` on commit `ba96a2b303b12ce875fdd3012c171bbd6b9626c5` ended `live`; event `deploy_ended` reports succeeded.
- Build ID `bld-dca3jgm8bjmc738qqma0` ended succeeded. Render logs report **1,174 tests, 1,174 pass, 0 fail**, Vite production build output, and the configured built-server smoke command; the app reports “DarkFinmo smoke checks passed: UI, search, market-source disclosures, canonical OHLCV provenance and deployment boundaries.”
- Runtime logs confirm `npm start`, `node server.mjs`, and “DarkFinMo research web/API listening on port 10000.” No runtime error logs appeared in the inspected startup window.
- GitLab pipeline `3158106464` remains failed with **zero jobs**; it did not run tests. Render's own build/test pipeline succeeded independently.
- External browser inspection could not retrieve either `/` or `/api/health` from this session. Treat the candidate as Render-live and build-verified, not independently browser-accepted.
- Production service `darkfinmo-production` and production database were not touched. No migration or APK deployment was performed.

### Profile-wide execution protection — PR #185 — 2026-12-05

- PR [#185](https://github.com/mixmasti12-create/darkfinmo/pull/185) was squash-merged as `1760ac95977f727428281b0254b45babfd00dcea`.
- **Changed files:** `.qa/entity-core-chat-browser.mjs`, `package.json`, `scripts/entity-core-chat-orchestration.test.mjs`, `scripts/entity-core-execution-lock.test.mjs`, `src/autonomous-entity-console.tsx`, `src/entity-core-chat.tsx`, `src/entity-core-execution-lock.d.mts`, `src/entity-core-execution-lock.mjs`.
- **Concurrency policy:** one foreground Entity Core operation per browser profile/origin. The shared browser snapshot is single-record IndexedDB state, so per-task locks would not prevent different tabs/conversations from overwriting each other. Specialist agent steps inside the active task remain concurrent by their dependency graph.
- **Lock ordering:** chat acquires the Web Lock before loading/appending the newest conversation transcript or mutating task state. Waiting-task and interrupted-task continuation revalidate against the latest locked snapshot. Startup interruption recovery, 30-second stale-task recovery, Finance handoff reconciliation, Evolution workspace reviews and legacy Autonomous Entity Console writes acquire the same profile lock before mutation.
- **Durability:** Entity Core task-state persistence, agent workspace/checkpoint writes and canonical outbox acknowledgements now fail closed if IndexedDB does not confirm a durable commit. A competing tab cannot mark the active task failed or write a stale transcript. The Web Lock is released automatically by the browser when its owning document closes/crashes.
- **Autonomy-cycle retry:** when the console's Start action briefly owns the profile lock, the first cycle now reports temporary contention and retries after one second instead of waiting the normal five-minute cycle interval. This fixed the dedicated browser workflow's earlier timeout waiting for “Completed: Refresh platform audit after environment change”.
- **Limits:** this lock coordinates tabs/surfaces within one same-origin browser profile. It does not coordinate separate browser profiles or physical Android WebViews. Cross-device task idempotency/history still requires the canonical account-owned ledger migration and authenticated database verification.
- **PR-head validation:** GitHub CI [47544575156](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47544575156) passed typecheck, **1,182 tests (0 failed)**, production build, built-server/API smoke, full browser regression and isolated Agent OS Function bundle/test/publication. Dedicated browser [47544575186](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47544575186) passed Mission Control/Entity Core and authenticated account isolation after the retry fix. Android Companion [47544575185](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47544575185) passed the debug APK build. Required CircleCI status `ci/circleci: verify` passed.
- **Candidate deployment:** Render deploy `dep-dca44od9el5s7385b6v0`, build `bld-dca44od9el5s7385b700`, GitLab source commit `8ec10edeea5888655b28b941d12dba1bcbd09c1f`; deployment ended `live` and build/deploy events succeeded. Render reports **1,182 tests passed, 0 failed**, Vite bundle built, built-in smoke checks passed, `npm start`/ `node server.mjs` started and API listener served on port 10000. Independent public HTTP/UI retrieval still remains unavailable from this session.
- **Production/DB boundary:** production website and database were not changed; no DB migration was applied; worker activation, paid providers, permission changes and broker/trading APIs were not introduced.

## Resume protocol

1. Read this file before doing any new work.
2. Check the current branch/PR and its latest commit; do not assume a previous tool call or partially completed action succeeded.
3. Inspect the relevant source and tests on the current branch.
4. Continue only the active phase and its acceptance criteria; do not skip ahead or add unrelated features.
5. Update this file after each durable code/test milestone: commit SHA, changed files, test commands/results, known blockers and the next exact task.
6. If work is interrupted, leave the active phase, current task and resume instructions accurate.
7. Do not touch production, databases, secrets, permissions, paid providers or background activation without explicit phase-specific review and authorization.
8. Delete this checkpoint only after Phase 8 is accepted and a final release record captures the completed implementation and verification results. Do not delete it merely because an individual phase or PR is complete.

## Current work pointer

- **Active phase:** Phase 1 — Universal Core execution contract and chat orchestration (still active; not accepted).
- **Active task:** Close the remaining Phase 1 gates. PR #187 now verifies real signed-token website task creation, event/checkpoint writes and reads, cross-account denial, and same-account history recovery in a fresh browser context on the isolated live candidate. Cross-device recovery, user-loaded WebLLM inference and physical Android pairing/task execution remain unverified. The candidate Render public homepage/assets/health identity and exact browser-bundle Neon Auth/Data API hosts are now verified by a read-only GitHub Actions probe. The isolated candidate task-ledger RPC/RLS ownership test is complete under PostgreSQL authenticated-role plus simulated PostgREST claims; this is not a real browser JWT session. Same-browser-profile write serialization and fail-closed persistence are implemented in PR #185. Keep combined GitHub+Render requests in deterministic clarification mode until a permission-scoped multi-provider evidence contract exists. Do not call Phase 1 accepted until every required scenario is evidenced.
- **Current branch:** `main`.
- **Latest main source commit:** `36c14b20e5711ba6988f0044974486af378373cc` (2026-12-05; includes PR #186 merge `41898b583ce2f119c2f1dcee88c18a627e3d6ead`, the read-only candidate Neon endpoint probe, and a stricter mixed-provider regression that asserts a GitHub+Render request returns clarification without issuing any provider HTTP request. PR #185's origin-scoped browser-profile Web Lock, fail-closed persistence and contention retry remain included.)
- **Prior all-provider-verified code commit:** `983416f8650cc9e54eb54a089d293a30903b1eeb` (2026-12-05; Finance & News specialist DAG).
- **Previous checkpoint documentation commit:** `9e26fef21ea394d1b9179bdde089509db1bb1b85`.
- **Prior verified code commit:** `f26876f5f9ddd0d3aac2eff83b6cced81954e25a` (2026-12-05; public-research multi-agent DAG and durable audit checkpoint implementation). PR history #159–#165 remains the earlier handler-extraction baseline; both multi-agent flows were committed directly to `main`.
- **Latest public-research integration commits:** `e9ba28c` (DAG plan), `22d02e0` (chat step handlers), `eb2dbf8`/`fb0a9b1`/`412fa05` (dispatcher/chat/browser coverage), `60c96d2`/`f26876f` (bounded durable audit metadata and tests).
- **Merged PR #165:** [refactor(core): extract coding assistance handler](https://github.com/mixmasti12-create/darkfinmo/pull/165), squash-merged 2026-12-05 as `1410247eea2e0546381da677730fa88e1036fa1c`.
- **Merged PR #164:** [refactor(core): extract general conversation assistance handler](https://github.com/mixmasti12-create/darkfinmo/pull/164), squash-merged 2026-12-05 as `6cf1e5f0cdcc529bf4ee9919ea25d36ae6fba4d3`.
- **Merged PR #163:** [refactor(core): extract Finance and News direct research handler](https://github.com/mixmasti12-create/darkfinmo/pull/163), squash-merged 2026-12-05 as `babca2ab22adda054605ea62ed687b6ca7480db1`.
- **Merged PR #162:** [refactor(core): extract GitHub and Render read-only Data Scout handlers](https://github.com/mixmasti12-create/darkfinmo/pull/162), squash-merged 2026-12-05 as `a9f5989714070682af947c4cb045d9667eb2453b`.
- **Merged PR #161:** [test(connectors): verify chat-level GitHub and Render read-only boundaries](https://github.com/mixmasti12-create/darkfinmo/pull/161), squash-merged 2026-12-05 as `e06b56bd3ee0ad51f3bcc8129a98cfb58f1535dc`.
- **Merged PR #160:** [refactor(core): extract local-document capability handler](https://github.com/mixmasti12-create/darkfinmo/pull/160), squash-merged 2026-12-05 as `aa7cb648a03f3a3b131ae1c8cacff693b856af5c`.
- **Merged PR #159:** [fix(core): preserve Data Scout checkpoints through completion](https://github.com/mixmasti12-create/darkfinmo/pull/159), squash-merged 2026-12-05 as `0ff2d7e8c0c7325d25a51c7484adb006ec52c968`.
- **Earlier merged PR #157:** [refactor(core): extract Data Scout public research handler](https://github.com/mixmasti12-create/darkfinmo/pull/157), squash-merged 2026-12-05 as `13db6c9002e3f6b55fca68e8ac29143879d42f64`.

### Dedicated capability handlers now present

Nine capability areas have distinct behavioral implementations registered with the shared dispatcher. Each remains an internal executor behind the same user-facing chat:

1. **General conversation assistance — `entity-core-general-assistance` / Commander.** Uses bounded recent conversation and relevant local memories with the explicitly user-loaded browser-local model. No public research, connector reads, coding or file intake. When the model is unavailable, the task waits and states that no answer was invented.
2. **Coding assistance — `entity-core-coding-assistance` / Commander.** Handles code generation and debugging proposals. Plain coding prompts stay local; public Data Scout research is used only when current documentation/references are explicitly requested. No code execution, shell, subprocess, repository writes or local file changes. The model-unavailable response is a persisted wait state. The wait-stage trace is committed before the assistant response is surfaced, avoiding a trace-read race.
3. **Finance & News — Data Scout → optional Quant Strategist → Risk Auditor → Commander.** The shared dispatcher creates a dependency-linked graph for Finance & News. Data Scout retrieves public finance/news leads and relevant World Bank macro series, retaining `public-search` and `macro-data` checkpoints. Quant Strategist is added only for instrument-specific requests and reuses the existing issuer/instrument research adapter, retaining `instrument-research`; broad macro/news prompts do not create a synthetic Quant step. Risk Auditor validates HTTPS URLs, retrieval timestamps and duplicate records, then writes only accepted source leads to the originating task's evidence ledger. Its checkpoint explicitly sets `sourceClaimsIndependentlyVerified: false`: metadata checks do not prove publisher claims or market-data accuracy. Commander synthesizes the reviewed report into the same conversation. Ordinary deterministic reports do not require a local model. The separate Agent OS Commander handoff is created only when explicitly requested and remains waiting for human acceptance; it does not auto-dispatch a mission.
4. **Public web research — Data Scout → Risk Auditor → Commander.** The shared capability plan now creates three separate dependency-controlled executor steps: `entity-core-public-research` collects public source leads; `entity-core-public-research-risk-audit` checks HTTPS URLs, retrieval timestamps and duplicates before the evidence ledger is written; `entity-core-public-research-synthesis` lets Commander synthesize only after the audit step. Each step has its own agent/executor identity and persisted trace. Audit checks validate source metadata only; they do not claim publisher assertions are independently true. Evidence checkpoints preserve bounded audit counts, evidence-memory references and the explicit `sourceClaimsIndependentlyVerified: false` flag. Without a local model, Commander leaves the task waiting for input while retaining the completed collection/audit checkpoints.
5. **Local documents and source review — Data Scout → Commander.** The shared capability plan now creates two dependency-controlled executor steps: `entity-core-local-documents` validates and extracts bounded text from supported browser-local attachments; `entity-core-local-documents-synthesis` allows Commander to synthesize only after Data Scout's completed intake checkpoint. Each step has a separate executor/agent identity and trace. File contents remain in the browser and are never stored in durable checkpoints; metadata only is retained, and files must be reattached after reload. Source/config text remains untrusted review-only data and is never executed, imported, compiled or transmitted. If the local model is not loaded, the Commander step leaves the task waiting for input without losing Data Scout's intake checkpoint.
6. **GitHub read-only — `entity-core-github-readonly` / Data Scout.** Requires explicit repository selection and authorization; performs bounded GET-only reads, protects secrets and preserves source URLs/retrieval timestamps. Missing, unselected or absent resources wait rather than substituting another resource.
7. **Render read-only — `entity-core-render-readonly` / Data Scout.** Requires explicit service selection and authorization; performs bounded GET-only reads of permitted service/deploy/log evidence. No deploy, restart, rollback, configuration or secret access.
8. **UX review — `entity-core-ux-review` / UX Intelligence.** Uses supplied first-party observations only and discloses the boundary; it does not claim to inspect an unprovided live site or telemetry.
9. **Local task history — `entity-core-task-history` / Commander.** Reads the bounded local task ledger and trace history, disclosing that hosted/other-device activity is excluded.

- **Checkpoint repair in PR #159:** Prevented the shared completion pipeline from rehydrating a stale task snapshot and downgrading completed Data Scout checkpoints.
- **Connector guardrails in PR #161/#162:** Added chat-level acceptance and provider-specific executors. Explicit resource identity is preserved; a different selected resource is never silently substituted. Resume re-authorizes and refetches rather than replaying possibly stale connector data.
- **Finance checkpoint semantics in PR #163:** Kept instrument and macro stages distinct; persisted source evidence into the originating task and kept Commander handoff separate from direct reports.
- **General/coding wait-state ordering in PR #164/#165:** Model-unavailable dispositions are recorded before the assistant wait response is made visible, so the persisted task trace cannot lag behind the displayed response.
- **Public research multi-agent DAG (2026-12-05):** Replaced the one-step public-research dispatcher with Data Scout collection, dependent Risk Auditor provenance review/evidence-ledger write, and dependent Commander synthesis. Capability executors read their own step outcome and Core authorizes each planned executor/agent pair. The checkpoint sanitizer retains only bounded audit counts, evidence references and the literal false claim-verification flag.
- **Local-document multi-agent DAG (2026-12-05):** Split the former Data Scout handler at its synthesis boundary. Data Scout now validates/extracts files and checkpoints safe metadata, then the dependent Commander executor performs model-backed analysis. The no-model path remains a persisted wait state. Browser acceptance verifies both `step_started` identities, Data Scout checkpoint ownership, local-file privacy boundaries and reattachment recovery.
- **Finance & News specialist DAG (2026-12-05):** Replaced the monolithic Finance & News handler with separate Data Scout, optional instrument-only Quant Strategist, Risk Auditor and Commander executors. The dispatcher links each stage by dependency, so broad macro/news work skips Quant Strategist while stock/instrument research includes it. Risk Auditor filters unsafe, missing-timestamp and duplicate source records before evidence is saved, and records that publisher claims have not been independently verified. Commander report output remains attached to the originating task/conversation, and explicitly requested Agent OS handoffs remain human-approval gated. Unit, chat-orchestration and browser tests cover the graph, stage ownership, report checkpoint identity and handoff boundary. These three workflows are concrete multi-agent collaboration, not yet six fully autonomous agent runtimes.

### Verification

- **PR #165 head `31652fad0d5dd4eb83aa9e446a224f8abfc07ed4`:**
  - GitHub CI [47468245665](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47468245665): success, including TypeScript, full automated tests, production build, built-server/API smoke, full browser regression, isolated Agent OS Function bundle/import and publication.
  - Workspace/browser [47468245578](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47468245578): success, including responsive/mobile/accessibility, Forecast Intelligence, Stock Intelligence, Mission Control/Entity Core, ordinary chat/coding no-model states, plain coding without web search, explicit current-documentation research with task-linked timestamps, and account isolation.
  - Required CircleCI status `ci/circleci: verify`: success on the code-bearing head.
- **Render candidate deployment (2026-12-05):**
  - GitLab main sync commit: `6346891be2bf8429a703eaf60f8b7279b0366f2a` (before the final release-record-only checkpoint update).
  - Candidate branch commit: `57c817ad8cad834044e236fee5ac5767e4213ca3`.
  - Render service `darkfinmo-entity-core-release-candidate`, deploy [`dep-dc9oshh7lnhs739aeisg`](https://dashboard.render.com/web/srv-dc9c3grm8hqs738uid6g), terminal status `live`; exact deployed source commit `57c817ad8cad834044e236fee5ac5767e4213ca3`.
  - Render build passed TypeScript, **1,099 tests (0 failed)**, production build and built-server smoke. Runtime logs confirm the new Node instance started; the deploy-ended event reported success; no post-cutover runtime error logs were returned.
  - Candidate URL: https://darkfinmo-entity-core-release-candidate.onrender.com
  - External browser checks could not retrieve the public candidate hostname in this session. Render's deploy state and runtime log confirm the service is live, but independent public HTTP/UI inspection remains outstanding.
  - GitLab candidate pipeline `3156564060` is marked failed with zero jobs; it provides no job/test result and remains an unresolved GitLab CI configuration/runner issue, not a failure of the successful Render build checks.
  - Production service `darkfinmo-production` was not modified or deployed.
- **Post-merge main commit `1410247eea2e0546381da677730fa88e1036fa1c`:**
  - GitHub CI [47468554190](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47468554190): success, including full tests, typecheck, build, built-server, full browser regression and isolated Agent OS Function bundle/import/publication.
  - Workspace/browser [47468554176](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47468554176): success, including authenticated account flows and account isolation.
  - GitHub workflow [47476081376](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47476081376) on the following documentation-only main commit `a528114dbe72d5293d7aed8a8703eda68755aa89`: success, including the full browser regression.
  - CircleCI reported failure for that documentation-only commit (job URL: https://app.circleci.com/workflow/6d2d821c-5837-4a81-8dea-d41312e27675/job/6b9d8e68-ec60-497f-931a-edd0101bdcc9); the connected environment does not expose CircleCI job logs, so the failure cause remains unverified. The same CircleCI check passed on the code-bearing commit `f26876f`.
- PR #165's account-browser failure during an intermediate revision was fixed by persisting the model-synthesis wait event before the chat message. A static ordering test was added; the final PR-head and post-merge workflows passed.
- **Verified main head `f26876f5f9ddd0d3aac2eff83b6cced81954e25a` (2026-12-05):**
  - GitHub CI [47475550963](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47475550963): success; typecheck, full tests, production build, built-server/API checks, full browser regression and isolated Agent OS Function packaging/publication all passed.
  - Workspace/browser [47475540270](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47475540270): success; mobile/accessibility, Forecast Intelligence, Stock Intelligence, Mission Control/Entity Core, public-research three-step chat flow, no-model wait/recovery and disposable mock-auth account isolation passed.
  - Required CircleCI status `ci/circleci: verify`: success.
- **Verified main head `05b84cce857c3877adac71f9b7ad6791935bb6cd` (2026-12-05):**
  - GitHub CI [47476731136](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47476731136): success; TypeScript, full tests/smoke, production build, built-server/API checks and complete browser regression all passed.
  - Workspace/browser [47476731175](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47476731175): success; responsive/mobile/accessibility, Forecast Intelligence, Stock Intelligence, both Entity Core multi-agent chat flows and disposable mock-auth account isolation passed.
  - Required CircleCI status `ci/circleci: verify`: success.

- **Verified code head `983416f8650cc9e54eb54a089d293a30903b1eeb` (2026-12-05):**
  - GitHub CI [47478611800](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47478611800): success; TypeScript, **1,100 tests (0 failed)**, production build, built-server/API smoke, full browser regression and isolated Agent OS Function bundle/test/publication all passed.
  - Workspace/browser [47478611833](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47478611833): success; mobile/accessibility, Forecast Intelligence, Stock Intelligence, Mission Control/Entity Core Finance & News acceptance, and disposable mock-auth sign-up/sign-in/persistence/sign-out/account-isolation tests passed.
  - Required CircleCI status `ci/circleci: verify`: success.
  - Finance & News is a dependency-linked Data Scout → optional Quant Strategist → Risk Auditor → Commander graph. This commit is deployed on the separate candidate service at `c6e56d04f3e86cfc97439b998a462fe00079d174`; production remains untouched.

- **All-provider-verified code head `3e89f304d143c4f9ea903474ddbe8823da157a1b` (2026-12-05):**
  - GitHub CI [47480073837](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47480073837): success; TypeScript, **1,101 tests (0 failed)**, production build, built-server/API smoke, full browser regression and Agent OS Function bundle/test/publication all passed.
  - Workspace/browser [47480073860](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47480073860): success; local analysis, mobile navigation/accessibility, Forecast Intelligence, Stock Intelligence, Mission Control/Entity Core acceptance, canonical task/trace/conversation identity checks on the chat routes, and disposable mock-auth sign-up/sign-in/persistence/sign-out/account-isolation tests passed.
  - Required CircleCI status `ci/circleci: verify`: success.
  - Added a synchronous `submitInFlightRef` guard so two same-turn form submissions cannot both pass the busy-state gate. Initial user-message persistence is inside the submission try/finally, so a failed initial save releases the lock and busy state. The browser race test issues two synchronous `requestSubmit()` calls and verifies exactly one user message and one canonical waiting task.
  - Extended authenticated route assertions: each tested handler now must retain a non-empty task ID, trace ID and originating conversation ID, with exactly one matching task in that conversation. Resume separately retains the original IDs and checkpoint/evidence references.
  - Candidate Render deploy `dep-dc9pe8nlk1mc7382h9jg` is live on GitLab branch commit `8c0a682e56a8c4fc894a8425f0f142c9b7c68d7c`. The GitLab branch's blob IDs exactly match GitHub code head `3e89f304d143c4f9ea903474ddbe8823da157a1b` for `src/entity-core-chat.tsx`, `src/entity-core-capability-dispatch.mjs`, `scripts/entity-core-capability-dispatch.test.mjs`, `scripts/entity-core-chat-orchestration.test.mjs` and `.qa/entity-core-chat-browser.mjs`.
  - Render build `bld-dc9pe8nlk1mc7382h9kg` checked out that exact candidate commit and ran the configured `npm ci`, `npm run typecheck`, `npm test`, `npm run build` and `npm run test:built` command chain; the build-ended event reported success and the deployment ended live. Runtime logs confirm `npm start`, `node server.mjs`, and the research web/API listener started. Render returned no application error logs after the cutover window.
  - GitLab main is synced through `a2dcdac41d07f6cfc5098e8dedd9727b012af30b`; the candidate branch is synced through `8c0a682e56a8c4fc894a8425f0f142c9b7c68d7c`. The candidate pipeline `3156633884` remains `failed` with zero jobs; it supplies no CI test result and is treated as a GitLab pipeline configuration/runner issue, not as a failed application test.
  - Independent HTTP checks of `/` and `/api/health` returned Internal Error in this session. The Render dashboard confirms the service is live, but independent public HTTP/UI inspection remains outstanding.

### Canonical task-ledger database acceptance and RPC repair — 2026-12-05

- Inspected isolated Neon project `wild-pond-33123863`, branch `br-snowy-mountain-ao4nw3an` (`darkfinmo-entity-core-candidate-e2e-2026-12-04`). Migration 0017 is installed there: the task, event and checkpoint tables exist; row-level security is enabled with owner-scoped SELECT policies; authenticated users have table SELECT only, while direct client table writes are revoked; the six task-ledger RPCs are security-definer functions granted to `authenticated`.
- First two-account database test used Neon Auth-created synthetic users, the actual PostgreSQL `authenticated` role, and manually set PostgREST `request.jwt.claims` for each identity. This is a database-level role/claim-context test, **not** a browser login using a signed Neon Auth JWT. Account A created a task, recorded a progress event and saved a Data Scout checkpoint. Account A read its records; Account B saw zero task/event/checkpoint rows and its cross-account event write was rejected with SQLSTATE 42501.
- That first run exposed a defect in `list_entity_core_task_events` and `list_entity_core_task_checkpoints`: their owner-existence queries used an unqualified `task_id`, ambiguous with each function's `RETURNS TABLE` output column.
- **PR #186 merged to GitHub main** as `41898b583ce2f119c2f1dcee88c18a627e3d6ead`. It qualifies both owner-existence lookups through the task-table alias and adds a migration regression test. PR run [47547015764](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47547015764) passed typecheck, **1,183 tests**, production build, built-server/API smoke, full browser regression and isolated Agent OS Function bundle/test/publication. CircleCI `ci/circleci: verify` passed.
- Runtime verification of the fixed functions was performed on disposable Neon child branch `br-square-mud-aodoqx7y`, cloned from the isolated E2E branch. Only the two `CREATE OR REPLACE FUNCTION` definitions were installed on that temporary child. Account A successfully created a task, appended an event, saved a checkpoint and read task/event/checkpoint history through all three RPCs. Account B's task list was empty; its event-history and checkpoint-history RPCs and event mutation were rejected as “task not found for this account” (SQLSTATE 42501). Both synthetic Auth users and all test rows were deleted; the disposable child branch was deleted.
- **Candidate database function update and acceptance — 2026-12-05:** Following explicit approval, only the two corrected `CREATE OR REPLACE FUNCTION` definitions were applied to isolated candidate branch `br-snowy-mountain-ao4nw3an`; no full migration was replayed. Post-update SQL inspection confirms both functions use the qualified task alias, remain `SECURITY DEFINER`, and remain executable by `authenticated`.
- Repeated the two-account test directly on that parent candidate branch. Account A created task `72c95849-42d9-4215-8a98-fc362aabd298`, appended a version-checked progress event, saved a Data Scout checkpoint, and read its task/event/checkpoint history through the corrected RPCs. Account B's task list and direct RLS reads were empty; the event-history RPC, checkpoint-history RPC, event-write RPC and checkpoint-write RPC all rejected access with SQLSTATE 42501. Returning to Account A showed the original task, all three events and its checkpoint still intact.
- Both synthetic Auth users were deleted. A final query confirmed zero remaining test users, tasks, events or checkpoints. The two corrected history-reader functions remain installed on the isolated candidate branch. The production Neon branch `br-withered-dust-big1cizz` was not modified. The Render candidate service's actual Neon branch binding is still not independently verified.
- **Authentication/device boundary:** these tests validate PostgreSQL authenticated-role privileges, request-claim identity handling, RPC ownership checks and RLS behavior. They do not establish a real signed-token browser session, cross-device recovery through the deployed website, or physical Android task execution.

### Combined-provider boundary regression — 2026-12-05

- The Entity Core connector dispatcher recognizes a request that names both GitHub and Render and returns a clarification before either provider adapter is invoked.
- The regression for this behavior now injects a recording `fetch` implementation and asserts exactly zero outbound connector requests for the combined-provider request. This does not implement a combined-evidence contract; it prevents accidental partial reads until that contract exists.
- The change is in `scripts/entity-chat-connectors.test.mjs`, passed the full GitHub CI run `47549002076` (1,183 tests, 0 failures), and is synced to candidate GitLab branch head `774037a6f3648f59a9bad511cd559c6c5c20fa7d`.

### Candidate Neon configuration and deployment boundary — 2026-12-05

- The isolated candidate branch's Neon Auth base URL is `https://ep-wandering-star-aohabc9j.neonauth.c-2.ap-southeast-1.aws.neon.tech/neondb/auth`; its Data API URL is `https://ep-wandering-star-aohabc9j.apirest.c-2.ap-southeast-1.aws.neon.tech/neondb/rest/v1`. Both integrations are active on `br-snowy-mountain-ao4nw3an`.
- Neon Auth trusted origins and Data API CORS both include `https://darkfinmo-entity-core-release-candidate.onrender.com`.
- **Live binding verified:** GitHub Actions release probe `47548614238` passed. It fetched the live candidate homepage and compiled assets, confirmed the candidate release identity, and asserted that the deployed browser JavaScript embeds both exact hostnames above. This confirms the Render browser client is configured for the isolated candidate branch; it does not yet prove signed-in user reads/writes or cross-device task-history recovery.
- Render's environment API exposes only the names of `VITE_NEON_AUTH_URL` and `VITE_NEON_DATA_API_URL`, not their values; the public compiled-bundle check is the independent evidence of the effective browser configuration.
- Candidate Render service `srv-dc9c3grm8hqs738uid6g` remains configured with auto-deploy off. Its live deploy `dep-dca44od9el5s7385b6v0` runs source commit `8ec10edeea5888655b28b941d12dba1bcbd09c1f`. The candidate GitLab source branch is synced through `d54774ce254ab117379ba4762f4589a0f6ecaea0`, but no redeploy was initiated. Production Render and production Neon remain untouched.

### Signed-session website task-ledger acceptance — 2026-12-05

- **PR #187 merged:** `a55c5e4489d113d8c4466d4f1490756a93e7bc97`. It adds `.qa/entity-core-candidate-signed-session.mjs`, a candidate-only GitHub Actions workflow and a CircleCI job filtered to `qa/candidate-signed-session-e2e`. No application runtime code was changed by this PR.
- The test targeted only `https://darkfinmo-entity-core-release-candidate.onrender.com`, expected Render branch `release/entity-core-main-2026-12-04` and deployed commit `8ec10edeea5888655b28b941d12dba1bcbd09c1f`. Before signup it checked the live health/release identity and compiled browser bundle, asserting the candidate Neon Auth/Data API hosts were present and production hosts absent.
- GitHub Actions run [47551146407](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47551146407) passed. Logs confirm: Account A created a chat task with a signed browser JWT; task, event and checkpoint writes and reads succeeded; Account A signed in from a fresh browser context and recovered the same task/events/checkpoints; Account B saw an empty task list and event/checkpoint history reads plus both mutation attempts were rejected with SQLSTATE `42501`. The run reported no browser page errors.
- CircleCI statuses on the final PR head `9a88a45a58aaf4e96ae966f635b552a61a391a15` both passed: `ci/circleci: candidate_signed_session` and `ci/circleci: verify`. The candidate job is branch-filtered and will not run on ordinary `main` or production branches.
- The candidate Render service was not redeployed; auto-deploy remains disabled. The live test confirms the deployed candidate's current browser session and Neon candidate binding. It does not establish cross-device recovery or physical Android execution.
- All six synthetic test users created by the candidate-test attempts were deleted from isolated Neon branch `br-snowy-mountain-ao4nw3an`. Final SQL counts were zero for matching Auth users, `entity_core_tasks`, `entity_core_task_events` and `entity_core_task_checkpoints`. Production Neon and Render were not modified.
- The first attempt exposed a free-plan Render cold-start timeout in the health preflight. The candidate health check now allows up to 120 seconds for the service to wake; the database assertions themselves are not retried. The final signed-session run passed with the same deployed candidate commit.

### Interrupted-task browser recovery test synchronization — 2026-12-05

- The merged-source GitHub CI run `47551634423` (#6673) passed typecheck, unit/integration tests, production build and built-server/API smoke, but its browser regression timed out waiting for `[aria-label="Interrupted task recovery"]` immediately after the chat shell became visible. The identical recovery assertion had also passed on a retry in the prior CI run, indicating a startup-order race rather than a deterministic task-recovery failure.
- Inspection found the chat shell renders before two independent startup hydration paths finish: local conversation history and the shared Entity Core task state. The recovery panel depends on both. The composer is disabled until both loading flags clear, so the test did not previously wait for the state it was asserting.
- **PR #188 merged:** `6e6ad43f5b9503aa8fac34da24a3c2b257b9e497`. File changed: `.qa/entity-core-chat-browser.mjs`. Before asserting on the interrupted-task recovery panel after reload, the test now waits for the Entity Core composer to become enabled (bounded 30 seconds), then waits for the panel (bounded 10 seconds). Application runtime behavior was not changed.
- PR-head checks passed: GitHub Actions full CI browser regression run `47552012108`; authenticated-workspace/browser workflow `47552012001`; CircleCI `ci/circleci: verify`. The full browser regression and broader workspace workflow both completed successfully. Post-merge main-branch GitHub CI run `47552306997` (#6677) also completed successfully, including the full browser regression; CircleCI verification passed on the checkpoint commit. The hydration-race regression gate is now closed.
- No Render deployment, database change, account creation, permission modification, or background worker activation was performed for PR #188.

### Phase 1 acceptance matrix — active

- [x] All nine authenticated main-chat handler scenarios assert a non-empty task ID, trace ID and originating conversation ID, and exactly one matching canonical task in that conversation; recovery also preserves the same identifiers.
- [x] The universal orchestrator plans the request and dispatches it through the registered behavioral executor; authenticated browser acceptance exercises the main-chat routes without requiring a separate tools-panel or Commander handoff for ordinary requests.
- [x] General public research executes independent Data Scout collection → Risk Auditor provenance review/evidence ledger → Commander synthesis steps with dependency barriers and persisted per-step traces.
- [x] Local-document intake executes independent Data Scout validation/extraction → Commander synthesis steps; files remain browser-local and the no-model path waits with the intake checkpoint preserved.
- [x] Finance & News executes Data Scout collection → optional instrument-specific Quant Strategist → Risk Auditor provenance/evidence review → Commander synthesis, with broad macro/news requests correctly skipping Quant and ordinary reports returning to the original chat.
- [x] All nine handler routes above are exercised end-to-end through the authenticated main chat suite, including no-model wait states, research completion, read-only connector success/denial/unselected/missing-resource behavior, UX review, and task history.
- [x] Progress events and capability checkpoints are persisted before dependent chat output; browser trace checks and the orchestration ordering test cover event flushing, while source publication dates and retrieval timestamps remain separate fields.
- [x] Successful and failed responses are saved to the originating conversation; explicit no-model states and connector boundaries avoid claims of searches, code execution or external actions that were not performed.
- [ ] User-loaded local-model behavior is verified; unavailable-model requests wait without inventing factual, coding or financial output.
- [x] Local files remain bounded, browser-local and untrusted; tests verify that document contents are not stored in durable checkpoints and require reattachment after reload. Credentials/secrets and repository/service writes remain excluded.
- [x] GitHub/Render reads enforce explicit resource selection, current authorization and GET-only scopes; missing, denied and unselected resources wait without fallback substitution.
- [x] Explicitly requested current-documentation research works for coding; ordinary code-generation does not initiate web research.
- [x] Task resume is limited to the originating chat, requires reattachment of lost local files, enforces a three-resume cap and invalidates reusable checkpoints when the input fingerprint changes while retaining historical evidence links.
- [x] Re-entrant same-turn duplicate form submissions are synchronously suppressed; browser regression submits the same form twice before React rerenders and verifies one user message plus one canonical task.
- [x] Same-browser-profile foreground task/event/checkpoint mutations are serialized across tabs and shared Entity Core surfaces through one origin-scoped Web Lock; acquisition precedes transcript writes, stale-task recovery, mission reconciliation and Evolution/console mutations. Failed IndexedDB writes stop execution instead of claiming durable progress. Unit and browser tests cover two-page lock contention, lock release, durable-write failure and contention recovery. Separate browser profiles, physical Android WebViews and cross-device duplicate suppression remain outside this Web Lock and depend on the canonical account-owned ledger.
- [x] Disposable account/browser tests prove account isolation and use fixtures rather than contacting real providers.
- [x] Live candidate release probe verifies the public homepage/assets, health/release identity and exact isolated Neon Auth/Data API hostnames embedded in the deployed browser bundle; it confirms financial-data/forecast capability gates remain disabled and performs no user-data writes.
- [x] The live candidate signed-session browser acceptance creates an account-owned task from the main chat, verifies signed-JWT task/event/checkpoint RPC writes and reads, recovers the same task history after re-authentication in a fresh browser context, and proves a second account cannot list, read or mutate that history (SQLSTATE 42501). All synthetic accounts and ledger rows are removed after the run.
- [ ] Combined GitHub+Render requests remain a deterministic clarification until an explicit multi-provider evidence contract is implemented; no partial combined read is misrepresented as completed comparison.

- **Phase 1 is not yet accepted:** The signed-session website task-ledger gate now passes on the live isolated candidate, but user-loaded WebLLM inference, cross-device/physical Android acceptance and a permission-scoped GitHub+Render evidence contract remain incomplete. The entire acceptance matrix still needs a reviewed close-out.
- **Not yet done:** The universal Tool/Skill Registry and fully runnable/traceable Model Centre remain incomplete. Multi-agent collaboration now exists for general public research, local-document analysis and Finance & News, while all six roles do not yet have fully independent runtime loops and verified delegation across every route. The account-owned task ledger schema/RPCs and corrected history-reader definitions are installed and two-account tested on isolated Neon branch `br-snowy-mountain-ao4nw3an`; the candidate Render browser bundle is verified to target that branch, and real signed-token website task/event/checkpoint writes, reads, account isolation and same-account recovery after a fresh browser context are now verified by PR #187; cross-device history recovery remains unverified. User-loaded local-model inference, physical Android pairing/task execution and production release remain outstanding. Application source commit `36c14b20e5711ba6988f0044974486af378373cc` passed GitHub CI run `47549002076`: 1,183 tests (0 failed), typecheck, production build, built-server/API smoke, full browser regression and Agent OS Function bundle/test/publication; CircleCI `ci/circleci: verify` passed. Read-only live-candidate endpoint probe `47548614238` passed. The strengthened mixed-provider no-partial-read test passed in the full CI suite. Latest main source/QA commit is `6e6ad43f5b9503aa8fac34da24a3c2b257b9e497` (PR #188, test-only). Its PR-head GitHub CI browser regression `47552012108`, authenticated-workspace browser workflow `47552012001` and CircleCI verification all passed; run `47551634423` exposed the recovery-test hydration race that PR #188 corrected. No runtime source or candidate deployment changed in PR #188.
- **Next after Phase 1:** Phase 2 — Universal Tool/Skill Registry and capability contracts, then Phase 3 — independently runnable specialist agent runtimes. Keep Entity Core and Agent OS separate but connected through the shared task/event/evidence contract and Model Centre.
- **Release boundary (verified 2026-12-05):** PR #185's browser-profile serialization guard is deployed only on the separate Render release-candidate service. PR #186's qualified task-history RPC definitions and migration regression test are merged to GitHub `main` as `41898b583ce2f119c2f1dcee88c18a627e3d6ead` and are synced to the GitLab candidate source branch. Following explicit approval, only the two corrected history-reader function definitions were applied to isolated Neon candidate branch `br-snowy-mountain-ao4nw3an`; the two-account RPC/RLS test passed and all synthetic users/test rows were cleaned up. No full migration was replayed. Production Render service and production Neon branch remain untouched. No worker activation, background autonomy, paid-provider adoption, connector permission expansion, broker/order API, real-money trade or new paper-trading capability was introduced. The Android source was not changed by PR #185; only the existing debug build workflow was re-run.

### Agent OS collaboration and release integration checkpoint — 2026-12-06

- **Verified GitHub source of truth:** `main` is `247c18ca0fe1f0d4b39d6d72bd1788e35996ea07`. The following PRs are merged:
  - PR #190, `feat(agent-os): make Evolution a first-class organizational role`, merge `41c1d310a6ea58b225470d7610c0dd3df8628cb5`.
  - PR #191, `feat(agent-os): enforce tool registry permissions and input contracts`, merge `2af0f42119b9877e92259381781474b8d1d27f47`.
  - PR #192, approved skill catalog/runtime integration with live permission and binding revalidation, merge `b0979cb45e602138aa13a19756d05ff3353b84cc`.
  - PR #193, bounded specialist child-task delegation, structured recipient inbox messages and verified-artifact-only parent inspection, merge `ff3d931054dc9fc1a9e407060b13befaad37595c`.
  - PR #194, durable parent `waiting_children` yield and checkpoint-based resume after all children pass Risk verification, merge `f7ee721130b372b5ce0cf2b1a2fc30be5a2afd3f`.
  - PR #195, nested delegation success/failure regression coverage and preservation of the originating failed-descendant identity during recursive Commander escalation, merge `247c18ca0fe1f0d4b39d6d72bd1788e35996ea07`.
- CircleCI `ci/circleci: verify` is successful on all six merge commits. Full GitHub Actions checks passed on PRs #192–#195; PR #195's complete workflow, including browser regression, passed in run [47628532347](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47628532347). The GitHub main branch points to the PR #195 merge commit.
- **What the Node Agent OS now does:** `agent-os/*` has a first-class advisory Evolution role; tightly scoped model inference and executable skill contracts; parent-linked specialist requests; per-task inbox handoffs; a three-child/two-level delegation cap; parent suspension while child work is incomplete or unverified; checkpoint resume only after Risk Auditor approval; and recursive parent blocking plus Commander escalation when a descendant fails. Child output is not exposed to its parent before independent verification.
- **Important architecture boundary:** the Node `agent-os/*` service is the local companion runtime. The canonical checkpoint above already records that it is not the website's universal chat backend. Entity Core's main chat uses the browser-side capability dispatch and universal runtime; its linked Finance mission path uses the Browser Agent OS client. Do not infer that the Node Agent OS commits are already present in the deployed website.
- **Browser-side implementation gap:** `src/browser-agent-os/core.ts` defines all six identities, with Evolution advisory-only, but its IndexedDB task ledger still uses flat tasks and does not yet implement parent-task lineage or `waiting_children`/verified child resume. Its execution lane intentionally excludes Commander and Evolution from ordinary specialist tool execution. `src/entity-core-chat.tsx` currently mirrors linked mission progress read-only into the originating Entity Core task. The next website-facing implementation must add bounded child delegation and verified wait/resume to the browser Agent OS and expose the resulting progress through the existing Entity Core/mission bridge without merging the Entity Core and Agent OS roles.
- **GitLab/Render candidate is not on current GitHub main.** The Render service `darkfinmo-entity-core-release-candidate` (`srv-dc9c3grm8hqs738uid6g`) is configured to use private GitLab project `darkfinmo/darkfinmo`, branch `release/entity-core-main-2026-12-04`, with auto-deploy disabled. Its latest live deploy remains `dep-dca44od9el5s7385b6v0`, source commit `8ec10edeea5888655b28b941d12dba1bcbd09c1f` (GitHub PR #185 mirror). The current GitLab release branch head is `fabbcdf426d388b2a1f8ae7b560722382de4302e`; this branch has not been deployed after that live commit.
- The GitLab release branch's `agent-os/core.mjs` and GitLab `main` still contain the older five-role Node Agent OS schema; marker checks confirm they do not contain Evolution's newer scoped model permission, `parent_task_id`, `waiting_children`, or the new wait/resume methods. There is no repository workflow in GitHub `main` that automatically mirrors its changes to this GitLab project. Do not overwrite the GitLab release branch wholesale; preserve the candidate-specific source, database binding and release probes when preparing a targeted sync.
- **GitLab CI is non-evaluable, not an application test failure:** pipeline [3158302469](https://gitlab.com/darkfinmo/darkfinmo/-/pipelines/3158302469) on `fabbcdf4` is marked failed but has `started_at=null`, zero duration and zero jobs. The dedicated runner-diagnostic branch also produced immediate zero-job failures. The GitLab `.gitlab-ci.yml` defines a quality/browser job, but the pipeline did not execute it. Render's configured build command is separate and runs install, typecheck, the full test command, production build and built-server smoke; no new Render build/deploy for the latest GitHub main has been recorded.
- **Production boundary:** `darkfinmo-production` (`srv-dc4l60e1egvs738s0r2g`) remains auto-deploy-off on GitLab snapshot branch `deploy/github-main-snapshot-2026-11-11`, live commit `5fd6d5dc66d85cb2ce3cc2384b34607e96bfeb23`. No Render service configuration, production deploy, production database, credentials or worker activation was changed during this follow-up.
- **Next exact task:** implement the same bounded specialist child-task contract in the browser-side Agent OS actually used by the Entity Core website: persistent parent identity; role-checked request/inspect tools; inbox handoff; at-most-three children and two delegation levels; parent `waiting_children` state; Risk-verified child artifact exposure; parent checkpoint resume; nested failure propagation to Commander; and Mission Control/Entity Core progress visibility. Add IndexedDB migration, concurrency and browser regression tests. After that feature is merged and verified on GitHub, plan a file-scoped GitLab candidate sync, rerun Render's full candidate build and signed-session browser acceptance, then deploy only the candidate service after the release gates pass. Keep production isolated.

### Browser Agent OS delegation integration and verification — 2026-12-06

- **GitHub source of truth:** PR #197, `feat(browser-agent-os): bounded specialist delegation in Entity Core`, is merged to `main`. Merge commit: `34e56b2791ec7cef0726f91aaeb75dd1f0e8ecdf`. The merged PR head was `c25214005e1f524b91291d658767be1332374dea`.
- The browser-local Agent OS IndexedDB schema is now version 6 with a persistent `parentTaskId` index. Specialist delegation is bounded to three child tasks and two levels, restricted to Data Scout, Quant Strategist and UX Intelligence, with target task type/input validation, same-mission and parent-ownership validation, role permission checks, and atomic task plus inbox handoffs. Identical child requests are reused rather than duplicated during recovery.
- Each completed delegated child receives its own top-level Risk Auditor `risk_review` task and a Commander-authored Risk Auditor inbox handoff in the same transaction. Risk Auditor remains an independent reviewer and cannot be a specialist delegation target. Evolution Agent remains advisory-only.
- Parent tasks yield into `waiting_children` while child work remains incomplete or unverified. A parent is requeued from its saved tool checkpoint only after every child passes Risk verification and no open critical veto or other blocked mission task prevents resumption. Failed child execution, Commander review requests or failed Risk checks block ancestor tasks and send recursive Commander escalation with the originating failed-descendant identity preserved.
- **Delegated result isolation:** the parent runtime context exposes only Risk-verified delegated artifacts, evidence and calculations. The visibility filter checks every delegated ancestor in the lineage, so a verified grandchild remains hidden from a top-level parent until every intermediate delegated task on that path is also verified. Risk Auditor has one narrow exception: it can inspect the exact task identified by its own active `risk_review` assignment.
- Mission Control now displays `waiting_children`, the parent/child relationship, per-child status, Risk verification progress and a waiting-parent metric. The browser runtime remains user-triggered; no background worker or automatic execution was enabled.
- Regression coverage was added to `scripts/browser-agent-os.test.mjs` for bounded delegation schemas, role-specific task inputs, lineage/depth/child-count restrictions, atomic inbox handoff, idempotent reuse, full-lineage result privacy, Risk-only target access, parent wait/resume and recursive escalation. The existing active-run transaction test was updated for its abort-aware four-argument callback. IndexedDB migration source assertions were advanced to schema version 6.
- **Pre-merge verification:** on PR head `c25214005e1f524b91291d658767be1332374dea`, the required GitHub typecheck/test/build/built-server suite passed (Actions run [47633590383](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47633590383)); the dedicated browser acceptance workflow passed (run [47633590425](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47633590425)); CircleCI `ci/circleci: verify` also passed. The isolated Agent OS Function package job completed successfully as part of the GitHub CI workflow.
- **Post-merge verification is separate:** GitHub Actions runs [47633905329](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47633905329) and [47633905346](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47633905346) were in progress on merge commit `34e56b2` at checkpoint time; the merge-commit CircleCI status was pending. Do not treat the merge-commit reruns as complete until they report final conclusions.
- **Render / production release boundary:** the Render candidate service `darkfinmo-entity-core-release-candidate` (`srv-dc9c3grm8hqs738uid6g`) remains configured for private GitLab project `darkfinmo/darkfinmo`, branch `release/entity-core-main-2026-12-04`, with auto-deploy disabled. Its latest live candidate deploy remains `dep-dca44od9el5s7385b6v0`, source commit `8ec10edeea5888655b28b941d12dba1bcbd09c1f`; this follow-up made no Render deployment, service configuration or database change. The separate production service remains isolated and untouched.
- **Next exact task:** verify post-merge GitHub Actions and CircleCI on `34e56b2`. Then prepare a file-scoped GitHub-main-to-GitLab-candidate sync, preserving GitLab candidate-specific source, database binding and release probes; do not wholesale-overwrite the GitLab branch. Re-run the candidate's full build, signed-session acceptance and deployed-commit verification. Keep the production service isolated and do not enable background workers or trading capability.

### GitLab release-candidate sync and Render validation — 2026-12-06

- **GitHub source of truth:** `main` is `7cdb0dca59afc2bc49a3fc6b32f26f60a30ed7cd` after PR #197 (browser delegation integration) and PR #198 (checkpoint update) merged. GitHub CI, browser acceptance, Agent OS Function packaging and CircleCI passed for the merged PR #197 code.
- **Candidate source sync:** GitLab project `darkfinmo/darkfinmo`, target branch `release/entity-core-main-2026-12-04`, received a file-scoped 30-path sync from GitHub `main` via MR !11. Source branch: `sync/github-main-agent-os-browser-delegation-2026-12-06`. MR !11 was merged at `2026-12-06T09:49:56Z`; target commit: `70586097f286bbab4d778465666eeb2c9a05c265`; squash commit: `8274384ded317c0882829379810159b93b72d68b`.
- **Diff control:** GitLab compare showed exactly 30 intended changed paths. All 30 files were verified byte-for-byte equal to the corresponding GitHub `main` contents on the sync branch, including browser Agent OS, Mission Control, Node Agent OS, tool contracts, tests and docs. Two new files were added: `agent-os/tool-contracts.mjs` and `docs/digital-workforce-execution-plan-2026-12-06.md`.
- Candidate-specific root application `server.mjs`, `connector-postgres-store.mjs`, `render-api-adapter.mjs`, `.gitlab-ci.yml`, Render/Neon configuration, environment variables, connector database bindings and release probes were not in the MR diff and remain untouched.
- **GitLab CI limitation:** MR pipeline [3160188293](https://gitlab.com/darkfinmo/darkfinmo/-/pipelines/3160188293) was marked failed immediately with `started_at=null`, no duration and zero jobs. The source-branch pipeline also returned zero jobs. This pipeline did not execute the job or run tests; it is non-evaluable due to the GitLab CI/runner scheduling problem, not an application test failure. Do not report GitLab CI as passed.
- **Render candidate deployment:** service `darkfinmo-entity-core-release-candidate` (`srv-dc9c3grm8hqs738uid6g`) remains on branch `release/entity-core-main-2026-12-04`, free plan, auto-deploy off. A manual candidate-only deploy of commit `70586097f286bbab4d778465666eeb2c9a05c265` completed successfully: deploy [dep-dcaivu3rjlhs73a647k0](https://dashboard.render.com/web/srv-dc9c3grm8hqs738uid6g/deploys/dep-dcaivu3rjlhs73a647k0) status `live`. The configured build command ran dependency installation, TypeScript typecheck, full `npm test`, production build and `npm run test:built`; Render logs explicitly report `Built-server smoke checks passed.`, successful build upload and successful deploy completion.
- **Outstanding acceptance:** the deployed candidate URL is `https://darkfinmo-entity-core-release-candidate.onrender.com`. An external signed-session/browser acceptance run was not completed in this environment: the available browser/network route could not access the candidate hostname, and the GitLab CI pipeline created no job to run `.qa/agent-os-browser.mjs` or the other browser probes. Do not claim signed-session, cross-device or full browser acceptance passed until those checks execute against the deployed candidate.
- **Production boundary:** `darkfinmo-production` (`srv-dc4l60e1egvs738s0r2g`) remains on `deploy/github-main-snapshot-2026-11-11`, free plan, auto-deploy off. No production deployment, service configuration, environment variable, database or credential was modified.
- **Next exact task:** obtain a functioning GitLab runner or an approved browser/network execution path for the candidate's signed-session acceptance suite. Re-run `.qa/mobile-navigation-browser.mjs`, `.qa/agent-os-browser.mjs`, stock/trading browser checks and signed-session/canonical task-ledger acceptance against the live candidate. Only after those results pass should a separate production release be considered; keep production isolated.

## Resume protocol

1. Read this file before doing any new work.
2. Check the current main/PR state and latest commit; do not assume a previous tool call succeeded.
3. Inspect the relevant source and tests before changing them.
4. Continue only the active phase and its acceptance criteria; do not skip ahead or add unrelated features.
5. Update this file after each durable code/test milestone: commit SHA, changed files, test results, known blockers and next exact task.
6. If work is interrupted, leave the active phase, current task and resume instructions accurate.
7. Do not touch production, databases, secrets, permissions, paid providers or worker activation without explicit phase-specific review and authorization.
8. Delete this checkpoint only after Phase 8 is accepted and a final release record captures full website + Android acceptance. Do not delete it merely because an individual phase is complete.

## Digital workforce roadmap continuation — 2026-12-06

- **Governing plan:** `docs/digital-workforce-execution-plan-2026-12-06.md`.
- **Phase 1:** PR #190 merged as `41c1d310a6ea58b225470d7610c0dd3df8628cb5`. Six employee identities are persisted; Evolution remains advisory-only with separate private memory.
- **Phase 2A — Node Agent OS:** PR #200 merged as `bc974457989d073081bf8b22787f2e62896c7230`. The Node registry persists manifest-bound skill-test attestations, rejects caller-supplied test passes, filters runtime skills/tools by trusted executor availability and exposes authenticated `GET /tool-contracts`.
- **Phase 2B — Browser Agent OS:** PR #201 merged as `c9eef7bca3e7d302a87282d2c5d0aeca89abfcae`. Browser task routing and skill/tool ownership use a versioned manifest; its tests and the full GitHub/CircleCI/browser-acceptance gates passed.
- **Phase 2C — shared cross-runtime tool contract envelope [MERGED]:** PR #202 merged as `5b25a72d23e863cea611a51f5a214bf3b88a4239`. `shared/agent-tool-contract.mjs` and `.d.mts` define the metadata-only envelope: runtime, tool ID/version, owner and executable-owner IDs, runtime-specific permission-key sets, input/output contract references, executor ID, execution mode, data boundary, approval gate, evidence policy and registration/availability state.
- **Node integration:** `agent-os/runtime.mjs` derives contracts from the persistent registry, current owner bindings/permissions and actual trusted executor map. Only contracts executable by the current specialist are included in that specialist's task context. Authenticated API `GET /tool-contracts` exposes the registry catalogue.
- **Browser integration:** `src/browser-agent-os/tool-manifest.mjs` exports shared contract envelopes from the canonical browser manifest and validates them while retaining browser-specific schemas, routes and adapters.
- **Entity Core integration:** `getEntityCoreToolContracts` in `src/entity-core-capability-dispatch.mjs` derives envelopes only from executor IDs actually present in the live handler map. Entity Core chat attaches only owner-matched required contracts to each loaded skill. Quant, Risk Auditor and Commander auxiliary executor permissions are explicit. User-opt-in and session-only status are represented distinctly.
- **Non-negotiable boundary:** this is metadata/contract alignment, not a shared executor or shared-memory system. Each runtime keeps its own JSON Schema, final authorization, executor implementation, approval flow and private memory. Contracts never grant permissions.
- **Tests added:** shared envelope immutability, schema/runtime/version/ownership validation, cross-runtime IDs, Node API and owner-scoped prompt contracts, browser manifest compatibility, Entity Core actual-handler registration, role-specific permissions and session-only availability. Additions are included in `npm test`.
- **Pre-merge verification:** PR #202 head `e667137bf7b22a3c0bce5e908ed55a154e072bff` passed full GitHub CI, full Playwright browser regression, extended browser acceptance, Android shell tests/debug APK and CircleCI. The PR-triggered GitHub workflow also passed isolated Agent OS Function bundling, import/unauthenticated-trigger smoke test and artifact publication. Exact workflow IDs: 47643960959 (main CI + worker package), 47643956148 (duplicate push CI), 47643960928 (extended browser), and 47643960951 (Android). CircleCI `ci/circleci: verify` passed. These are pre-merge results; post-merge workflows remain a separate gate.
- **Release boundary:** no production or candidate database, Render service, secrets, permission expansion, Android release, paid provider, background worker, external communication or trading capability was changed. PR #189 cross-device execution claims and signed-session/physical-Android gates remain separate.
- **Next exact task:** verify the post-merge GitHub Actions and CircleCI runs on main commit `5b25a72d23e863cea611a51f5a214bf3b88a4239`. Then begin Phase 2D: task/evidence handoff envelopes and Model Centre invocation metadata, keeping each runtime's canonical task ledger, evidence store, authorization and private memory separate.

## Latest digital-workforce continuation — 2026-12-06 17:00 IST

- **Current GitHub main:** `5b25a72d23e863cea611a51f5a214bf3b88a4239`.
- **PR #202:** merged on 2026-12-06 at 11:31:40Z. Shared contract envelope implemented across Node Agent OS, Browser Agent OS and Entity Core. Per-runtime schemas, adapters, final authorization, task/memory stores and private workspaces remain distinct.
- **Exact pre-merge validation:** GitHub main CI/Playwright and the isolated Agent OS Function bundle passed (Actions run [47643960959](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47643960959)); duplicate push CI and Playwright passed (run [47643956148](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47643956148)); extended browser acceptance passed (run [47643960928](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47643960928)); Android shell security and debug APK passed (run [47643960951](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47643960951)); CircleCI `ci/circleci: verify` passed on the same PR head.
- **Build artifact boundary:** the CI packaging job updated only the dedicated `automation/agent-os-worker-build` artifact branch (bundle, SHA-256 and manifest; branch head observed as `d6ed226e3d612da04f9eb67260ee2364fc9a5173`). The Function was bundled and its unauthenticated trigger returned 401 in the smoke test. No worker was deployed or activated.
- **Post-merge validation [PASSED]:** on main merge commit `5b25a72d23e863cea611a51f5a214bf3b88a4239`, full GitHub CI plus isolated Agent OS Function packaging passed (run [47644285835](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47644285835)), extended browser acceptance passed (run [47644285832](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47644285832)), Android shell security/debug APK passed (run [47644285809](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47644285809)), and CircleCI `ci/circleci: verify` passed. Physical Android pairing, signed-session acceptance against the live Render candidate and persistent background-worker acceptance remain separate gates.
- **Next phase:** Phase 2D, define shared task-handoff, evidence/artifact-handoff and Model Centre invocation metadata contracts. Keep event delivery, common persistence and cross-runtime execution as separate later gates.
- **Unchanged release boundary:** no Render service, candidate or production database, production deploy, secret, permission expansion, background worker activation, device pairing or trading capability was changed.

## Phase 2D — shared task, evidence and model invocation handoff contracts — 2026-12-06

- **Base:** `main` at `96a11d424173f6032ed56622c15ae32ad4eafd32`, including docs PR #203.
- **Active branch:** `feat/shared-task-evidence-model-handoff-contracts`.
- **Implementation:** added `shared/agent-handoff-contract.mjs` and `.d.mts` with immutable validators for task-handoff, evidence-handoff and model-invocation envelopes. Task metadata distinguishes task deadline, lease expiry and envelope expiry; evidence metadata includes evidence type and an optional local artifact reference; model invocation metadata distinguishes provider version from model version.
- **Task handoff metadata:** preserves source runtime and source-local task/mission/parent/message/checkpoint/payload references; requester and assigned roles; task type/capability; input contract/hash; hashed idempotency reference; status/handoff disposition; approval gate/state; execution policy; local version/event sequence; and separate creation/update, task-deadline, lease-expiry and envelope-expiry timestamps. Evolution Agent is rejected as an ordinary task assignee because it remains advisory-only. UUID and runtime-prefixed task IDs are opaque references; no universal identifier rewrite.
- **Evidence handoff metadata:** preserves local evidence/task/mission/artifact/source references, evidence type, owner/publisher/domain, separate optional publication/event timestamps and required UTC retrieval timestamp, TTL/expiry, content hash/freshness, verification/reviewer and review/veto references. A vetoed state requires a Risk Auditor reviewer and a veto reference. Publication/event dates remain absent when not supplied.
- **Model invocation metadata:** distinguishes the caller runtime from the provider/runtime that owns the invocation reference; correlates local task/step IDs, agent, provider ID/kind/version, model ID/version, execution location, prompt-template ID/hash, input/output contract refs, status/output hash, bounded token usage/duration, sanitized error code, safety disposition and timestamp.
- **Privacy boundary:** allowed-field validators reject raw task input, evidence body/claim, prompt, model response, credentials, private memory and unknown payload fields. Only references, hashes and bounded operational metadata cross the handoff contract.
- **Tests added:** `scripts/agent-handoff-contract.test.mjs` covers UUID and prefixed local IDs, caller/provider runtime distinction, owner-local reference matching, approval state, distinct evidence dates, missing publication/event dates, verification/reviewer/veto consistency, hash normalization, sanitized model errors and rejection of raw payload/prompt/content fields. The suite is included in `npm test`.
- **Scope boundary:** no runtime adapter or persistent schema migration is included. No shared data store, task/event delivery, cross-runtime execution, permission grant, background worker, Render deployment, database change or trading capability is enabled. Runtime-local task ledgers, evidence stores, authorization, model assignments, approval gates and private memories remain authoritative.
- **Verification:** no CI has run on this branch yet. Do not claim test, typecheck, build, browser or CircleCI success until exact-head results complete.
- **Next exact task:** perform static/test review, open the Phase 2D PR, run exact-head GitHub typecheck/tests/build/built-server/Playwright and CircleCI, fix any issues, and merge only after required checks pass. Then implement read-only adapters from the existing local records into these envelopes; any event delivery or shared persistence is a separate later phase.


### Canonical cross-profile execution lease — 2026-12-05

- **PR #189 opened:** https://github.com/mixmasti12-create/darkfinmo/pull/189, branch `feat/canonical-task-execution-claims`, current head `6413d2b05351597b7f90c127fe085fa9f0c4dfca`.
- Adds source-only migration `0018_entity_core_task_execution_claims.sql`: an account-owned task claim row, parent-task row locking for first claims, 30–180 second leases, renewal, release tombstones and generation increments on expired-lease takeover. Only authenticated users can invoke the three RPCs; no direct table access, worker, scheduler or background grant is added.
- Adds the claim/renew/release functions to the canonical task-ledger adapter, TypeScript declarations/wrappers, static migration tests and adapter tests. Main Entity Core chat claims a canonical account-linked task before specialist dispatch, renews the lease during execution, and stops at the next capability/checkpoint boundary when a renewal is lost or unconfirmed. Local/unlinked tasks continue to use the existing browser-profile Web Lock.
- **PR-head validation evidence on `6413d2b...`:** GitHub CI run [47554321021](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47554321021) completed its typecheck, existing test/smoke, production build, built-server/API smoke and full browser regression steps successfully; the job reports success, although the overall Actions run was still in post-job cleanup at checkpoint time. Browser/workspace run [47554321051](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47554321051) passed, including Entity Core/Mission Control, mock-auth sign-up/sign-in/persistence/sign-out/account-isolation. Android Companion run [47554321068](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47554321068) passed shell-security regression and debug APK build. Required CircleCI `ci/circleci: verify` is success on this exact head.
- **Known incomplete fencing:** the existing canonical event and checkpoint RPCs still authorize by account and expected task version, but do not yet require the current claimant ID and generation on every write. The lease reduces simultaneous task starts across browser profiles, but this PR must not be described as a complete stale-writer fencing guarantee. Renewal loss is acted on at the next capability/checkpoint boundary, not by forcibly cancelling an already-running provider request.
- **Not yet integrated:** Android native runner and Node Agent OS worker do not call the new lease APIs. Physical Android acceptance, cross-device contention/recovery, and separate-device stale-owner tests remain outstanding.
- **Database/release boundary:** migration 0018 exists in GitHub source only. It has not been applied to a disposable Neon branch, the candidate Neon branch or production. No Render deploy was triggered; candidate auto-deploy remains disabled. Production Render and production Neon were not changed. No APK was installed on a device, no worker was activated and no permission/secret/provider/trading setting was changed.
- **Next exact task:** harden the ledger write boundary so event/checkpoint writes from a stale claimant/generation are rejected after lease takeover, with idempotent retry behavior preserved. Then run two-claimant contention, renewal, expiry/takeover, stale-writer rejection and account-isolation tests against a disposable Neon child branch. Only after that integrate the same protocol into Android and any cloud runner; perform physical-device acceptance before claiming website+APK cross-device execution.


### Canonical task write fencing and disposable database acceptance — 2026-12-06

- **PR #189 latest verified source head:** `6f8e17ccc401947b6920391f27acf331bb8357d7`. It remains open and separate from `main`; no merge or deployment was made.
- **Application changes:** migration `0019_entity_core_task_write_fencing.sql` drops the old unfenced event/checkpoint RPC signatures and installs new signatures that require both `p_claimant_id` and `p_claim_generation`. A SECURITY DEFINER assertion helper locks the account-owned lease row and rejects a missing, expired, or superseded claim (SQLSTATE 42501). Event/checkpoint writes lock the parent task before the claim row, use the same lock order as takeover, and check the current claim before the idempotent replay path. Lease acquire/renew/release uses `clock_timestamp()` rather than transaction-start `now()` for expiry comparisons. The client adapter, TypeScript wrapper/declarations and Entity Core chat outbox now pass the claimant/generation; outbox flushing is skipped unless the current browser session still has the matching claim.
- **Regression coverage:** added `scripts/entity-core-task-write-fencing-migration.test.mjs` to the test command; updated adapter tests to assert the claimant/generation RPC arguments and fail closed before RPC when they are missing or invalid.
- **GitHub validation on this exact head:** Actions CI [47555772378](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47555772378), browser/workspace [47555772383](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47555772383), and Android Companion [47555772354](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47555772354) all completed successfully. This includes TypeScript, the full configured test suite, production build, built-server/API smoke, browser regression, authenticated mock-auth account-isolation checks and Android shell-security/debug APK build. Required CircleCI `ci/circleci: verify` is success on `6f8e17ccc401947b6920391f27acf331bb8357d7`.
- **Disposable Neon runtime acceptance:** created child branch `br-little-wave-ao0lva5u` (`darkfinmo-write-fence-pr189-20261206`) from isolated E2E branch `br-snowy-mountain-ao4nw3an`; configured automatic expiry at `2026-12-07T00:00:00Z`. Migrations 0018 and 0019 each applied successfully (13 SQL statements each) on this child only. The first SQL splitter attempt failed before applying anything; a post-failure query confirmed the child was unchanged, and the corrected splitter applied both migrations successfully.
- **Database behavior results:** under the PostgreSQL `authenticated` role with per-user request JWT claims, test account A created canonical task `276ca869-4c15-406b-b727-a8269e672206`. Claimant A acquired generation 1; its event and Data Scout checkpoint writes succeeded. After the lease expired, claimant B on the same account acquired generation 2. The old generation-1 event and checkpoint writes were both rejected by the database with SQLSTATE 42501. Generation 2 then successfully wrote a new event and checkpoint; retries using the same idempotency keys returned `duplicate=true` without adding rows. Claimant C on the same account was denied with `already_claimed` while generation 2 was active. The old generation-1 renewal and release both returned `false` and did not affect generation 2. Account B's task list was empty and its attempt to claim A's task was rejected with SQLSTATE 42501. Final child-branch inspection shows one canonical task at version 7, event sequence 7 and checkpoint sequence 2, with claimant B/generation 2 as the current active claim; no duplicate event/checkpoint rows were created by idempotent retries.
- **Test authentication boundary:** this Neon acceptance used synthetic users, the real PostgreSQL `authenticated` role and manually set request JWT claims. It is database/RLS/RPC behavior acceptance, not a new signed-in browser-session test, not physical Android testing, and not proof of cross-device execution.
- **Database cleanup/release boundary:** the two synthetic Auth users and fixture task remain only on the isolated child branch, which is configured to expire automatically on 2026-12-07. The parent E2E branch, isolated candidate parent branch, Neon default/production branch, candidate Render service and production Render service were not modified. No connection string or secret was exposed. No database migration was applied to candidate or production.
- **Remaining execution integration:** Android native device-runner and Node Agent OS worker still do not call the canonical claim/renew/release protocol. Physical-device acceptance, website-to-APK task transfer, cross-device recovery, and stale Android/worker checkpoint rejection remain outstanding. Migration 0019 is source plus disposable-child tested only; it must be reviewed and applied to the candidate branch separately before any candidate website using this protocol can execute account-linked tasks.
- **Next exact task:** integrate claim credentials into the Android device-runner and Node Agent OS worker protocols and their queue/checkpoint mirroring, with account/task/claimant/generation validated server-side. Then run real signed-session browser and physical Android acceptance against a disposable/candidate-only database. Keep PR #189 open until this is complete; do not enable candidate execution against migration 0019 until the candidate database has the migration and its signed-session/Android checks pass.

---

# Master Product Roadmap — adopted 2026-12-06

This is the active product roadmap derived from the owner's DarkFinMo plan and mobile screenshots. It expands the original eight phases; it does not replace the single-product DarkFinMo architecture above. All implementation remains inside this repository and preserves the Entity Core / Agent OS separation.

## Target product

DarkFinMo is one connected, finance-focused AI operating system with one chat-first Entity Core entry point. The goal is real agent execution, not dashboard simulation. Every displayed agent, tool, model, chart, readiness score, workflow stage and recommendation must be backed by a real executor, measured evidence or a clearly labelled unavailable/unverified state.

The visual reference calls for a polished, compact, mobile-first workspace with a central chat/research/analysis surface; specialist agent factory; agent intelligence matrix; 12-agent governed matrix; orchestration pipeline; evidence and research ledger; market/forecast analysis; round-table review; risk controls; model centre; memory; and connection controls. Visual hierarchy and navigation may be inspired by the supplied screenshots, but no FinPilot branding, FinPilot codebase, FinPilot data, or second application is part of this project.

## Agent hierarchy

### Six permanent Core agents

1. **Commander:** universal planning, orchestration, delegation, synthesis and final response.
2. **Data Scout:** search, primary-source discovery, retrieval, document intake and evidence extraction.
3. **Quant Strategist:** reproducible calculations, quantitative analysis, financial models and scenario construction.
4. **Risk Auditor:** independent source/logic review, adversarial checks, policy validation and authority to veto an unsupported or unsafe result.
5. **UX Intelligence:** interface usability, accessibility, interaction quality and workflow evaluation.
6. **Evolution Agent / Meta-Improver:** failure analysis, targeted re-research, benchmark evaluation and versioned improvement proposals.

Each Core agent must have its own persistent identity, objectives, reasoning loop, private memory, tools/skills, workspace, permissions, execution history and checkpoints. The six agents communicate through shared task/evidence/event contracts; their private memory and permissions are not merged.

### Twelve domain-specialist agents

- **CFO:** liquidity, cash flow, capital allocation and balance-sheet capacity.
- **Debt:** debt structure, interest burden, repayment priority and refinancing risk.
- **Goals:** financial goals, funding paths and time horizons.
- **Risk:** concentration, downside, resilience, stress and failure modes.
- **Investment:** valuation, diversification, portfolio analysis and expected return.
- **Markets:** macro conditions, rates, sectors, liquidity and market regimes.
- **Tax:** tax drag, tax treatment, compliance and governance.
- **Security:** fraud, account/privacy protection and operational security.
- **Business:** business quality, operations, strategy, execution and deals.
- **Assets:** tangible assets, real estate and asset-side balance-sheet durability.
- **Research:** primary-source evidence, source diversity, contradiction testing and provenance.
- **RedTeam:** adversarial challenge, hidden assumptions, model risk and failure hunting.

These 12 are domain specialists under the Agent OS, not 12 new top-level operating systems. They should be independently addressable and executable through the shared runtime. Activate only relevant specialists for a task; do not run all 12 by default. Their identity, tools, model, private memory, permissions, output and review status must be traceable.

## Governed orchestration

Complex investigations use this 12-stage governed pipeline:

1. Financial Brain — interpret the objective, identify domain and task scope.
2. Evidence — collect source-linked information with publication and retrieval timestamps kept distinct.
3. Specialist thesis — relevant specialists independently assess their areas.
4. Simulation — perform reproducible calculations and scenario analysis.
5. Probability — estimate uncertainty only when the method supports it; label uncalibrated estimates.
6. Risk — assess exposure, downside, stress and constraints.
7. RedTeam — challenge the strongest assumptions and search for contradictory evidence.
8. Round Table — specialists exchange objections and revise using shared evidence.
9. CEO/CFO/Judge — Commander synthesizes; relevant decision roles challenge and reconcile.
10. Approval — pause for human authorization whenever an external side effect or restricted action is requested.
11. Monitoring — track approved task execution, source freshness and unresolved conditions.
12. Learning — Evolution Agent reviews outcomes and proposes evaluated improvements.

This is a conditional pipeline, not a mandatory 12-stage ceremony for every message. Simple conversation and deterministic calculations remain lightweight. A workflow stage is marked complete only after its executor and output are verified.

## Main product workspaces

- **Entity Core Chat:** the only default entry point; messages become canonical tasks, progress is streamed into the originating conversation, and results are saved there.
- **Analyze / Market Intelligence:** exact instrument resolution; timestamped price and historical chart; technical calculations; fundamentals and official filings where available; news; evidence; scenarios; risk/reward; downside stress; specialist views; final audit and source links.
- **Research Lab:** queries, source provenance, page retrieval status, publication/retrieval times, contradictions and evidence-ledger records.
- **Agent Factory:** six Core agents plus 12 domain specialists, real runtime state, private workspace, model and tool assignments, pause/resume and task history.
- **Agent Intelligence Matrix:** measured domain coverage, source freshness, risk checks, calibration status, verified runtime evidence and explicit failure modes. No arbitrary scores or synthetic readiness percentages.
- **12-Agent Governed Matrix / Council:** specialist evidence, challenges, objections, recommendation, confidence methodology, audit result and approval state.
- **Orchestrator Pipeline:** the 12 conditional stages above, with real task dependencies, timestamps, outputs and error states.
- **Model Centre:** model inventory, provider health, capability support, hardware requirements, per-agent assignment, benchmarks, inference history and cost/privacy classification.
- **Tool and Skill Registry:** schemas, executor, permission scopes, data boundaries, health, cost/rate limits, evidence rules, audit events and regression tests.
- **Tasks and Activity:** canonical task lifecycle, agent/tool/model traces, checkpoints, cancellation, recovery, failures and approvals.
- **Memory:** separate agent-private memory plus explicitly shared, evidence-linked memory.
- **Connections:** explicitly selected, least-privilege external integrations with their actual granted scopes and live status.
- **Android Companion:** the same account-owned task system, task IDs, evidence, checkpoints and audit trail as the website.

## Forecast and financial-analysis integrity

- A quote is called live only when the provider and timestamp support it; delayed, historical, unavailable and unverified data must be labelled precisely.
- Technical indicators and quantitative outputs must be reproducible from recorded input series and methodology.
- Scenario estimates, model opinions and statistically calibrated probabilities are different output types and must never be conflated.
- Calibration scores remain unavailable until sufficient independent, settled, matching-provider outcomes meet the registered evaluation threshold.
- Risk/reward calculations must disclose assumptions, scenario boundaries, costs where known, maximum planned loss and data limitations.
- No paper-trading module, simulated orders, autonomous broker integration or autonomous real-money trades are part of DarkFinMo.

## Delivery sequence and acceptance gates

### Milestone A — Finish canonical execution and cross-client safety (Phase 1)
Complete the canonical account-owned task contract across browser, Android and Node Agent OS. Enforce claimant/generation fencing at every event/checkpoint write, cancellation and terminal transition; ensure queue mirrors cannot overwrite a newer claim. Confirm task ownership, retries, idempotency, account isolation, lock ordering, worker renewal and stale-owner rejection with SQL runtime tests. Then validate real signed-session website behavior and physical Android pairing/execution against a disposable/candidate-only backend. Do not merge/deploy or apply candidate migrations until the reviewed acceptance path passes.

### Milestone B — Universal Tool and Skill Registry (Phase 2)
Inventory all existing adapters and their actual state. Normalize contracts and error handling; add capability health checks, permission and data-scope enforcement, timeout/rate limits, retries and structured evidence. Advertise only verified executors.

### Milestone C — Executable Core and domain-specialist fleet (Phase 3)
Complete independent runtimes for all six Core agents and instantiate the 12 specialist agents with domain objectives, private memory, permissions, schemas and tests. Add dependency-aware parallel work, delegation, agent messaging, round-table objections, RedTeam challenge and Risk Auditor veto. Demonstrate one real investigation from the main chat to final verified synthesis before scaling to all routes.

### Milestone D — Unified Model Centre (Phase 4)
Route all supported agent inference through one provider-neutral gateway. Verify browser-local WebLLM and compatible Android-local inference in their actual target environments; integrate Ollama and llama.cpp where they are reachable. Record model capability, assignment, result schema, latency/resource use and failure. Keep remote/paid model use disabled unless explicitly approved. Deterministic fallback may perform permitted calculations and controls but must not fabricate generative reasoning.

### Milestone E — Shared evidence, memory, persistence and controlled autonomy (Phase 5)
Use one canonical task/evidence/event ledger. Keep browser IndexedDB as a cache/offline workspace with explicit sync. Add durable event delivery, task recovery, worker health, idempotent scheduling and visible opt-in autonomy. Every background task needs a registered purpose, consent/expiry, lease, budget, stop control and audit trail.

### Milestone F — Android execution parity (Phase 6)
Complete secure pairing, credential/session rotation, task claims, heartbeats, allowlisted specialist execution, checkpoint return, pause/resume/cancel, reconnection and revocation. Test on a physical Android device; debug APK compilation alone is not acceptance.

### Milestone G — Evolution and measured learning (Phase 7)
Collect failures, outcomes, source errors, disagreements and user feedback. Re-research targeted failures. Propose versioned prompt/skill/routing/model changes, benchmark in isolation and require human approval for protected changes. Do not self-modify permissions, secrets, production code or deployment settings.

### Milestone H — Full release acceptance (Phase 8)
Exercise the complete product on the candidate website and matching physical APK: ordinary questions, current research, multi-agent investigation, document work, coding/static review, financial analysis, provider/model unavailability, browser reload, session recovery, cross-client recovery, Android interruption, cancellation, account isolation and permission denial. Require complete unit/integration tests, build, server/API smoke, browser automation, worker tests, Android security/build, physical-device acceptance and release-identity verification. Production release and production database changes remain separate approvals.

## Global done definition

A feature is not complete merely because its UI renders, a task row exists, or a model/agent appears in a registry. It is complete only when its executor is available, the real operation succeeds, evidence/output is persisted, permissions are enforced, failure behavior is truthful, and regression tests cover success and denial paths. No placeholder progress, hardcoded results, fake live prices, unearned confidence badges or fictional agent health states.

## Current execution pointer — 2026-12-06

- Main is f58ac2674a5270a0d73be413a587f53680b9f017.
- PR #189 remains open (not merged) from feat/canonical-task-execution-claims, head 366eea6cc62cebd45f0e68134d6f47291766b173, targeting main f58ac2674a5270a0d73be413a587f53680b9f017.
- PR #189 now contains migrations 0018–0021: canonical execution claims, strict task event/checkpoint write fencing, Android queue/mirror lease integration, and Node Agent OS worker claim/renewal/mirror integration. It also contains Android runtime heartbeat changes, static migration tests, adapter tests, and this checkpoint.
- Exact-head GitHub Actions: CI run 47558359878 success, Browser/Workspace run 47558359922 success, Android Companion run 47558359851 success. Required CircleCI ci/circleci: verify on the same head was reported success. Separate Actions run 47558638788 for commit 21c435e4e1db25a78df6e85e8f5ec30f3912d47f also passed CI, but that commit is not the PR head returned by the current pull request API; do not use it as PR-head validation.
- Disposable Neon child br-little-wave-ao0lva5u, configured to expire at 2026-12-07T00:00:00Z, was branched from isolated E2E parent br-snowy-mountain-ao4nw3an. Migrations 0018–0021 applied on this child only. Verified browser-style claim generation 1 → generation 2 takeover and stale event/checkpoint rejection; verified account isolation and idempotent retries. Verified Android queue claim, device start and heartbeat; competing web claim was denied while device owned the task; after forced lease expiry, web took over and stale Android completion was rejected with SQLSTATE 42501. Verified Node Agent OS worker claim and canonical lease renewal; competing web claim was denied; after forced expiry, web took over and stale worker renewal returned false and stale completion was rejected with SQLSTATE 42501. All tests used synthetic identities and isolated child data; they are database runtime acceptance, not signed-in Android or live candidate website acceptance.
- The Android heartbeat initially exposed a JSON-versus-boolean renewal return mismatch; migration 0020 now parses the renewed field. Worker SQL migration required the dedicated agent_os_execution_owner role pattern from migration 0010 and a column-scoped UPDATE grant for the two new claim fields. The execution role retains no table-wide UPDATE on agent_os_job_queue; no scheduler or worker activation was added.
- Still outstanding for Milestone A: review the four migrations and lock order as one integrated change; add/verify Android and Agent OS stale checkpoint rejection (not only event/completion), prove queue mirror behavior across all expiry/cancel/retry paths, and run a real signed-session candidate browser test plus physical Android install/pair/task/recovery against the same candidate-only Neon backend. Migrations 0019–0021 are not applied to candidate or production. No Render deploy, merge, worker activation, paid provider, permission expansion, secret change or production database mutation has been performed.
- Next exact task: perform a security/consistency review of migrations 0018–0021, especially task-row / queue-row / claim-row lock ordering, terminal status consistency, expiry cleanup, cancellation and retries. Add disposable-Neon tests for Android checkpoint and Agent OS checkpoint mirroring after takeover, and for queue retry/reclaim generation changes. Only after those tests pass, design a controlled candidate-only signed-session and physical-device acceptance run. PR #189 remains open until the full Milestone A gate is complete.


### Milestone A security review follow-up — 2026-12-06

- **Current PR #189 head:** `ffafff953af3b3dcc208125a6d2b219123aeaef6`; PR remains open and mergeable against main `f58ac2674a5270a0d73be413a587f53680b9f017`. It is not merged.
- **Exact-head CI:** GitHub CI PR run `47562310431` passed; push CI run `47562305217` passed. Browser/Workspace run `47562310392` passed. Android Companion run `47562310471` passed. Required CircleCI `ci/circleci: verify` is success on this head. The earlier failure on `2550d709...` was a static test's outdated substring boundary; it was corrected in `ffafff953...`, after which the full test/smoke suite and browser regression passed.
- **Agent OS queued cancellation fix:** disposable-child testing reproduced that a never-claimed Agent OS queue job could not cancel its canonical task. Migration 0021 now has a dedicated `status='cancelled'` mirror branch. On child fixture job `c2d6f3f3-cbf5-4751-b52b-fdae24bb88e7`, the authenticated `cancel_agent_os_job` RPC returned true; queue and canonical task both became `cancelled`, with canonical version/event sequence advancing to 2.
- **Stale Agent OS cancellation after takeover:** on child fixture job `d3a1ceba-0348-4bbd-933f-5f455fc1964f`, worker attempt 1 used canonical generation 1, browser took over generation 2, and worker retry subsequently acquired generation 3. The old queue record was then marked with stale generation 2 and the authenticated cancellation RPC returned true. Final state: queue record is `cancelled`, while canonical parent remains `running` under the current active generation 3. Its event history has no stale `task_cancelled` event. A stale queue owner therefore cannot cancel the newer canonical owner.
- **Worker expiry cleanup after a newer owner takes over:** on the same job, queue and global worker-slot leases were expired while browser generation 2 remained active. Running `claim_agent_os_job` cleaned the old queue lease into `failed_retryable` and did not alter the canonical task, which remained running at version 3 / event sequence 3 with browser generation 2 active. The stale expiry event was ignored by the mirror.
- **Retry/reclaim generation:** after browser generation 2 expired, the worker claimed the retry as attempt 2 of 2, and both queue and canonical claim recorded generation 3. Canonical task version advanced to 4; current owner and queue owner generation matched. This validates retry generation increment rather than reuse of the old claim.
- **Android stale checkpoint runtime acceptance:** on child device task `80325a6a-5c6f-4aca-88ff-fdf493f75a9e` linked to canonical task `83adca18-c23e-4cfc-a4af-a8078f61f451`, device generation 1 was superseded by browser generation 2. The Android device queue lease was kept valid on the disposable child only; an attempted checkpoint through `checkpoint_device_runner_task` triggered `mirror_device_runner_checkpoint_to_entity_core` and was rejected by `assert_entity_core_task_execution_claim` with SQLSTATE 42501. The checkpoint transaction rolled back. This complements the earlier stale Android completion rejection.
- **Agent OS checkpoint capability gap:** the persistent Node Agent OS worker currently stores a task-level result and queue status/events; it does not expose a per-step checkpoint table/API/mirror in its current queue contract. Thus stale Agent OS checkpoint mirroring is not a testable path yet. Do not label Node worker checkpoint parity complete. Add a real bounded checkpoint contract in a later reviewed unit if persistent worker tasks require intermediate step recovery; until then the worker must report task-level execution/result state only.
- **Lock-order/security review findings so far:** browser claim and canonical writes use task row then claim row. Agent OS claim/renew helpers use canonical task row then claim row; worker queue/slot locks are held before canonical ownership and are not acquired by browser task claims. Android queue claim locks its device and queue rows before calling canonical task/claim RPC; its mirror triggers acquire canonical task then claim. This is not yet a substitute for a full concurrency stress test, but disposable runtime checks show expired/stale queue events do not overwrite a newer generation. No direct table privilege was granted to authenticated or worker roles to make cancellation work.
- **Permission/release boundary:** tests used synthetic account/device/worker identities on Neon child `br-little-wave-ao0lva5u` only. The child is configured to expire at `2026-12-07T00:00:00Z`. Candidate and production Neon, Render services, secrets, worker schedules and permissions remain unchanged; no production/candidate migration or deploy was performed.
- **Remaining Milestone A gate:** finish a concurrency-focused SQL review and test cancellation/expiry races across browser, Android and Agent OS; confirm physical Android install/pair/task interruption/recovery/revocation; confirm signed-session candidate acceptance after candidate-only migrations with a verified backend binding. Keep PR #189 open until those gates pass. Next broader milestone after Milestone A is Phase 2 Tool/Skill Registry, followed by the independent Core/specialist runtime work in Phase 3.


### Android expiry cleanup and latest PR verification — 2026-12-06

- **Android stale expiry-event runtime test:** on the disposable child, device queue task `80325a6a-5c6f-4aca-88ff-fdf493f75a9e` carried canonical claimant generation 1 while the canonical claim row had already advanced to generation 2. Its device queue and task expiry timestamps were advanced to the past and the authenticated `claim_device_runner_task` cleanup path was invoked. The device queue became `failed` with `task_expired`, but the canonical parent remained `running` at version 4 / event sequence 4 and the stored canonical claim generation remained 2. The event ledger contains only the original claim/start and generation-2 browser claim; no stale device `task_expired`/interrupted event was appended.
- **Concurrent first-claim contention:** created isolated canonical task `765b5a2f-7430-451a-a2f8-fb920b54483f` and submitted two claim RPC transactions concurrently from different claimant UUIDs under the same authenticated account. Exactly one claimant acquired generation 1 and advanced the task to version 2; the competing claimant received `acquired=false, reason=already_claimed`, and no second claim event/version increment was created. This directly exercises parent-task row-lock serialization when the initial claim row is absent.
- **Latest exact PR revision:** `4354f8a3b7d561139f53a6a41555efcd52a9dace`. GitHub PR CI run `47562810311` passed, including typecheck, full automated test suite, production build, built-server/API smoke, full browser regression and the existing Agent OS function bundle validation. Browser/Workspace run `47562810269` passed; Android Companion run `47562810216` passed; required CircleCI `ci/circleci: verify` is success on the same revision. PR #189 remains open and unmerged.
- **Updated remaining work:** database-level lease contention, stale event/checkpoint fencing, Android stale checkpoint/completion/expiry, worker stale completion/renewal/expiry, never-claimed and stale-generation queue cancellation, and worker retry/reclaim generation increments have now been exercised on the disposable child. These tests are not a physical-device acceptance, signed-session candidate website test or full distributed concurrency stress test. The persistent Node Agent OS worker still lacks a per-step checkpoint API/mirror. Physical Android install/pair/execution/interruption/recovery/revocation and candidate-only signed-session acceptance remain mandatory before merge/release.


### Agent OS queue fairness and least-privilege follow-up — 2026-12-06

- **Queue head-of-line issue reproduced:** an oldest `failed_retryable` Agent OS queue row whose canonical task had an active browser claim was selected ahead of a later ready queue row. The original claim function called the canonical claim helper only after selecting one row; a denied canonical claim returned no row and prevented progress on the next eligible job.
- **Migration 0021 correction:** adds two narrow `SECURITY DEFINER` helpers with fixed `search_path`: `retire_superseded_agent_os_jobs()` terminalizes old queue rows whose canonical parent is terminal or whose current unexpired canonical claimant/generation differs from the queue's stored claimant/generation; `agent_os_entity_core_task_is_claimable(task_id,user_id)` returns only the runnable/no-active-claim decision for queue selection. Worker queue claim uses these helpers instead of direct reads of Entity Core task/claim tables. Direct worker table grants remain absent; new queue write permission is limited to the two claimant/generation columns.
- **Disposable Neon queue fairness runtime test:** created two ordered, separately consented deterministic test jobs. The older job's canonical task was actively claimed from the browser before worker scheduling. Calling the worker claim RPC terminalized the old queued record as `failed_terminal/lease_expired` without altering the browser-owned canonical task (still `running`, version/event sequence 2, generation 1), then correctly claimed the second ready job as `leased`, attempt 1, canonical generation 1. This demonstrates the obsolete row no longer blocks subsequent ready work.
- **Current branch work:** migration 0021 queue helper/fairness changes are in commits `2cc08abccbf23532bb5ead4e84310ee74cc6c28f` and test updates `d5f76f937c7c5db517eb4a26e9e5646b2be14d07` plus `f48ea3905a1430edd07ed0e0fd98a71e03a4a46d`. The PR head is now `f48ea3905a1430edd07ed0e0fd98a71e03a4a46d`; fresh CI is pending/in progress. Earlier exact head `4354f8a3...` passed all checks, but it does not include these latest queue fairness changes.
- **Important validation note:** the worker queue role intentionally lacks direct SELECT on Entity Core tasks and claims. The first queue fairness helper version queried those tables directly from the worker-owned RPC and Neon correctly denied it; this was replaced by the two narrow definer helpers, and the queue-fairness runtime test above passed after applying that version to the disposable child. The new helper privilege assertions are included in the latest test revision; wait for exact-head CI before calling them accepted.
- **Remaining Phase 1 gates unchanged:** signed-session candidate website acceptance, physical Android pairing/execution/interruption/recovery/revocation, full distributed concurrency stress and final integrated lock-order/security review. Node worker per-step checkpoints remain unimplemented and should not be claimed as available.


### Latest queue-fairness helper revision — 2026-12-06

- Current PR #189 / feature branch head: `e9940b7d5d3d01e83624f746e62c6d2404518fc5`; main remains `f58ac2674a5270a0d73be413a587f53680b9f017`. PR is open, unmerged, mergeable. Exact-head GitHub CI, browser/workspace and Android workflows are running; CircleCI status is pending at the time of this checkpoint.
- The Agent OS claimability helper uses `clock_timestamp()`; it is now deliberately left VOLATILE (PostgreSQL default) rather than incorrectly declared STABLE. The helper catalog inspection on disposable Neon confirms `provolatile='v'`, `prosecdef=true`, owner `neondb_owner`.
- Latest migration 0021 was reapplied successfully to disposable Neon child `br-little-wave-ao0lva5u` (23 statements). The queue fairness runtime test was run against the preceding version with identical queue selection logic; the volatility-only refinement was then applied and verified in the catalog. The static test suite now asserts the helper is not declared STABLE and that task/claim reads remain behind fixed-search-path definer helpers.
- Queue fairness result: the superseded oldest queue record was safely terminalized while its canonical task stayed running under the browser; the subsequent ready queue job was leased and its canonical generation stored. Worker table access remains column-scoped for the two new queue claim fields only, with no direct SELECT grant on canonical task/claim tables.
- Exact-head workflows still need to finish before validation is accepted; do not cite earlier green runs as validation for `e9940b7d...`.


### Lease expiry clock consistency and current Phase 1 checkpoint — 2026-12-06

- **Current verified feature code head before this checkpoint-doc update:** `0a7e3bf351a2edf53305bd6b7fc1ab2f06fec8bb`. Main remains `f58ac2674a5270a0d73be413a587f53680b9f017`. PR #189 remains open, unmerged and mergeable.
- **Lease timing refinement:** migration 0018 previously used transaction-start `now()` to decide whether a claim was active and to set/renew/release expiry timestamps. It now uses `clock_timestamp()` for every lease-time comparison and expiry calculation in browser acquire/renew/release. Audit `created_at` / `updated_at` timestamps may still use `now()`; they do not determine lease validity. Migration 0018 was reapplied to the disposable Neon child and `pg_get_functiondef` verified the actual stored definitions for all three RPCs use wall-clock time.
- **Static regression test correction:** the first test revision overmatched the legitimate `updated_at = now()` audit timestamp; the next revision had an over-escaped whitespace expression. Both were corrected. The passing test now asserts exact wall-clock lease expiry creation/renewal, stale renewal/release rejection, and absence of `lease_expires_at = now()` or `lease_expires_at > now()` patterns.
- **Latest exact-head validation:** GitHub CI run `47619691538` passed, including typecheck, full repository test/smoke suite, production build, built-server/API smoke, full browser regression, Agent OS Function bundle test and artifact publication. Browser/Workspace run `47619691570` passed, including Mission Control/Entity Core, local analysis, forecasts, SEC filing/mobile checks, sign-up/sign-in, persistence, sign-out and account isolation. Android Companion run `47619691636` passed, including shell security and debug APK. Required CircleCI `ci/circleci: verify` passed on `0a7e3bf351a2edf53305bd6b7fc1ab2f06fec8bb`. The earlier failed test revision `51c70633...` is superseded; do not use it as the latest status.
- **Function package boundary:** the Agent OS Neon Function bundle was tested for successful standalone import and unauthenticated trigger rejection, then published to dedicated artifact branch `automation/agent-os-worker-build`. This is a build artifact only; no Render deploy, Neon migration or worker activation occurred.
- **Existing-runner inventory:** read-only aggregate queries against isolated E2E parent branch `br-snowy-mountain-ao4nw3an` found 0 device-runner tasks, 0 active device leases, 0 Agent OS queue jobs and 0 active worker leases at the time checked. This is not a query of the production or live candidate database; the live candidate remains untouched.
- **Candidate acceptance boundary:** the checked-in signed-session acceptance workflow is hard-pinned to candidate Render branch `release/entity-core-main-2026-12-04` / commit `8ec10edeea5888655b28b941d12dba1bcbd09c1f` and the isolated validation Auth/Data API hosts. That candidate build predates migrations 0018–0021 and the new chat claimant/generation arguments. Running it now would test the old release, not this PR. Do not dispatch it until a candidate-only deployment serves the new code and the matching candidate Neon database has the reviewed migrations applied. The workflow creates synthetic candidate Auth accounts; treat that as candidate test-data mutation, not a read-only smoke check.
- **Next Phase 1 gates:** (1) confirm the candidate Render service and database binding via the authorized workspace; (2) stage the PR code and migrations on candidate only, with auto-deploy still controlled and no production changes; (3) run signed-session two-account acceptance on that exact candidate build; (4) install/pair the debug APK on a physical Android device and test task start, heartbeat, checkpoint, interruption, recovery, cancellation and revocation against the same candidate backend; (5) perform final distributed concurrency stress and review before merge. The Node Agent OS queue still lacks per-step checkpoint persistence; do not claim this feature.

### Digital Workforce checkpoint and PR-189 follow-up audit — 2026-12-06

- Added the governed Digital Workforce principle, the employee contract, the operational definition of "done", the four autonomy levels, owner approval boundaries, the free-first/restart-safe constraint, and a capability-by-capability maturity snapshot. This supplements the existing Entity Core, Universal Agent Runtime, six roles, Model Centre and phase roadmap; it does not replace them.
- PR #189 branch `feat/canonical-task-execution-claims` now includes `main` at `f58ac2674a5270a0d73be413a587f53680b9f017` as a merge parent. Compare reports 65 commits ahead and 0 behind. GitHub's PR API still reports `mergeable=false` / `mergeable_state=dirty`; treat mergeability as unresolved and do not merge until GitHub reports a clean state and the outstanding release gates pass.
- Exact merge-commit validation: GitHub CI run `47647980466` succeeded, including typecheck, full test/smoke suite, production build, built-server/API smoke and full browser regression. Required CircleCI `ci/circleci: verify` also succeeded. Separate Browser/Workspace and Android Companion workflows were not re-run for this documentation-only merge commit; their successful prior exact-source runs on `7569b30af9e65344a4caccf7d41bbdff8d47bbe4` remain the latest evidence for those workflows. No application runtime file changed in the documentation update.
- Additional read-only security inspection on disposable Neon child `br-little-wave-ao0lva5u`: canonical task/claim tables are not directly readable by `agent_os_worker` or `agent_os_execution_owner`; the owner role has no table-wide UPDATE on `agent_os_job_queue`; its queue access is column-scoped; worker execution RPCs are SECURITY DEFINER with fixed `search_path=pg_catalog, public`; anonymous/authenticated roles cannot execute those worker RPCs or read canonical claims. Internal helper RPCs are not directly executable by the worker role.
- Role-membership clarification: `neondb_owner` appears as a member of `agent_os_execution_owner` in both the disposable child and its parent candidate-E2E branch. The membership row is granted by `cloud_admin` and has `admin_option=true`, `inherit_option=false`, `set_option=false`; this is pre-existing parent-branch state, not a new privilege introduced by migration 0021. The migration's grant/revoke does not remove the independent `cloud_admin` grant. Do not treat this read-only observation as authorization to change database role membership.
- Candidate/release boundary remains unchanged: Render candidate service `darkfinmo-entity-core-release-candidate` is on the Free plan, auto-deploy is off, and the latest observed live deployment is `70586097f286bbab4d778465666eeb2c9a05c265`. Production remains untouched. The isolated candidate-E2E Neon branch inspected does not contain `entity_core_task_execution_claims`; the disposable PR test branch does. The Render service's exact active database binding still needs independent confirmation before candidate migration/acceptance.
- Remaining Phase 1 gates: resolve the PR's reported dirty mergeability state; complete integrated concurrency stress/review; verify exact candidate Render-to-Neon binding; run signed-session website acceptance on the matching candidate build/schema; complete physical Android pairing, execution, checkpoint, interruption/recovery, cancellation and revocation tests; and run an authorized restricted-worker session against migration 0022 on the isolated branch to prove first-attempt writes, retry reads/resume and stale-generation rejection. No worker/scheduler or production deployment is activated by this checkpoint.

### Persistent Agent OS per-step checkpoint implementation — 2026-12-06

- Added migration `0022_agent_os_step_checkpoints.sql` in PR #189. It reuses the canonical `entity_core_task_checkpoints` table instead of introducing a competing Agent OS checkpoint ledger.
- Added worker-only `save_agent_os_job_checkpoint` and `list_agent_os_job_checkpoints` RPCs. Both require the restricted `agent_os_worker` membership and a current queue lease, active background consent and matching canonical claimant/generation. Writes lock slot → queue → canonical task → canonical claim, append a canonical `checkpoint_saved` event, and advance task checkpoint/event/version counters atomically.
- The worker checkpoint contract is bounded to 100 checkpoints per attempt, two existing maximum attempts, a maximum 8 KB JSON state, validated step IDs/phases/progress, secret/sensitive-key filtering, deterministic per-attempt idempotency and canonical sequence allocation. The worker role receives RPC execution only, not direct canonical checkpoint table access.
- Updated the Node Agent OS worker to load prior checkpoint history, persist execution and result-validation checkpoints, and pass a checkpoint callback/history to the task adapter. Deterministic calculations can reuse a completed artifact checkpoint. Data Scout source collection can reuse a completed source checkpoint only when the complete extracted source state fits the safe checkpoint size; larger/unsafe source state is recorded as non-resumable metadata and is fetched again on retry.
- Added migration contract tests and worker tests for save/read calls, step checkpoints, resumed calculation state, and rejection of stale checkpoint writes. This is source/test implementation only until applied and exercised on a disposable Neon child. Candidate and production databases remain unchanged; no worker/trigger/scheduler is enabled by this change.
- Remaining validation for this unit: exact-head GitHub CI/CircleCI; apply migration 0022 to the disposable PR test child only; verify worker-only RPC ACLs and run synthetic first-attempt/retry/stale-generation checkpoint acceptance; recheck integrated PR mergeability and candidate release gates.

### Checkpoint implementation follow-up — 2026-12-06

- Checkpoint writes are serialized inside the worker to support concurrent multi-source Data Scout collection without duplicate source sequence allocation.
- Worker regression tests use the actual restricted-Function harness and cover checkpoint ordering, previous-attempt handoff, and fail-closed completion.
- The SQL checkpoint RPC computes the canonical consent fingerprint inline to avoid an additional helper EXECUTE grant.
- Unsafe/oversized source payloads can fall back to a non-resumable metadata checkpoint after state-validation rejection; lease loss is never converted into a successful fallback checkpoint.
- Direct Data Scout and Quant Strategist adapter tests cover reuse of completed saved step state without repeating source retrieval or deterministic calculation.

### Current PR #189 checkpoint — durable Node Agent OS step persistence — 2026-12-06

- Current source revision validated: `d57086f79cc1e399714575cd2f151d54422aea4f`. The Node Agent OS worker now has durable per-step checkpoint read/write support. Migration `0022_agent_os_step_checkpoints.sql` attaches those records to the existing canonical `entity_core_task_checkpoints` ledger; it does not create a second checkpoint store.
- The new worker-only RPCs persist checkpoints under the active queue lease, background-consent fingerprint and canonical Entity Core claimant/generation. The write path uses slot → queue → canonical task → canonical claim locking, validates the step/phase/progress and state payload, appends a `checkpoint_saved` event and advances the parent task's checkpoint/event/version counters in one transaction.
- Limits and recovery: 100 checkpoints per attempt, the existing maximum of two attempts, 8 KB JSON state, deterministic per-attempt idempotency keys and serialized client writes. The worker loads prior history before running. Quant Strategist can reuse a completed deterministic calculation artifact; Data Scout can reuse a completed official-source snapshot only when its full safe state fits the bounded checkpoint. Oversized/unsafe source state is marked non-resumable and fetched again.
- Migration 0022 was applied only to disposable Neon child `br-little-wave-ao0lva5u` (`darkfinmo-write-fence-pr189-20261206`, parent `br-snowy-mountain-ao4nw3an`). Catalog checks confirm both RPCs are `SECURITY DEFINER` with fixed `search_path=pg_catalog, public`; only `agent_os_worker` can execute them. `authenticated`, `anonymous` and `agent_os_execution_owner` cannot execute the RPCs; the worker and execution-owner roles have no direct SELECT on the canonical checkpoint table. Authenticated owner reads continue through the existing RLS policy.
- Exact source-head validation passed on `d57086f...`: GitHub Actions run `47649927696` succeeded; the repository test command reported 1,219 passed and 0 failed; typecheck, production build, built-server/API smoke and full browser regression passed. Required CircleCI `ci/circleci: verify` also passed. The browser regression here is the CI browser suite; it is not the signed-in candidate acceptance workflow.
- Runtime limit: no restricted worker LOGIN/session was provisioned or used for this follow-up. The worker RPC execution path has not yet been exercised end-to-end under an actual `agent_os_worker` session. Do not claim that signed worker-session acceptance is complete.
- Release boundary: migration 0022 and its ACL checks are isolated to the disposable child. No candidate or production migration, Render deployment, secret change, role-membership change, worker activation or schedule was made. PR #189 remains open/unmerged; GitHub reports `mergeable=false` / `mergeable_state=dirty` (branch compare: 71 commits ahead, 0 behind `main`).
- Next exact acceptance: provision/use an already-authorized restricted worker session on a disposable branch (without changing candidate/production roles), execute a synthetic checkpoint write/read/retry and stale-generation rejection test, then resume the separate candidate Render-to-Neon binding, signed-session website and physical Android acceptance gates. Resolve PR dirty mergeability and complete integrated concurrency review before any merge/release.

This current section supersedes earlier checkpoint notes that described Node Agent OS per-step persistence as unimplemented; the remaining gap is signed worker-session/runtime acceptance, not the source contract.


### PR #189 reconciliation and Digital Workforce acceptance pointer — 2026-12-06

- Reconciled the canonical execution-claims and persistent worker-checkpoint feature with current `main` using merge commit `9690d5d518434126ab9c5b83c34e51ba0c116a9e`. This merge commit has current `main` (`3dcea49c86f105ea275936d903d9bc9be165f635`) as its first parent and the pre-reconciliation feature head (`5b07913b046ed479c2ee3a928ad453b334a95d45`) as its second parent. It preserves the newer main-branch Digital Workforce execution plan, handoff/tool contracts, and both sides' edits to the shared checkpoint document, package test list, and Entity Core chat.
- GitHub compare against current `main` reports 74 commits ahead and zero behind, and the PR API reports `mergeable=true`. This supersedes earlier same-day notes that described the pre-reconciliation branch as 15 commits behind and dirty.
- On merge commit `9690d5d518434126ab9c5b83c34e51ba0c116a9e`, GitHub CI passed, including typecheck, all tests, production build, built-server/API smoke checks, browser regression and the isolated Neon Function bundle/standalone entry-point test. The Data Studio/ML/Scientist/Forecast browser workflow, Android Companion shell/build workflow, and required CircleCI check also passed.
- The source/ACL acceptance for migration 0022 remains limited to disposable Neon child `br-little-wave-ao0lva5u`. A real restricted worker LOGIN/session was not provisioned or exercised; the observed synthetic stale queue lease was left untouched. This remains a worker-session acceptance task, not a claim that a deployed worker has run.
- Release boundary is unchanged: no migration was applied to the Render candidate or production; no Render deployment, worker activation, scheduler, secret change, or role-membership change was made. No real-money trading and no paper-trading feature is introduced.


### Restricted worker acceptance recheck — 2026-12-06

- Rechecked the PR #189 disposable Neon child `br-little-wave-ao0lva5u` in project `wild-pond-33123863`. It is an isolated child of the candidate-E2E branch, not the Render candidate or production database.
- `agent_os_worker` and `agent_os_execution_owner` are `NOLOGIN`, `NOINHERIT`, non-superuser roles. The child currently has no dedicated worker login. Attempting to connect as `agent_os_worker` is rejected because no login credential exists; attempting `SET ROLE agent_os_worker` from `neondb_owner` is also rejected because that membership has neither `SET` nor `INHERIT` option. No role, grant, password or secret was changed.
- The role ACLs are bounded: `agent_os_worker` has execute on the worker RPCs and no direct SELECT/INSERT/UPDATE/DELETE rights on queue, canonical task, event, checkpoint, claim, consent or worker-slot tables. `neondb_owner` is a role member for catalogue purposes but is not allowed to SET/INHERIT into the worker role; it is not a substitute for the worker identity.
- Source inspection confirms that the Function handler requires a separate `AGENT_OS_WORKER_DATABASE_URL` (not the injected owner `DATABASE_URL`), a pinned Neon host, TLS, `SET ROLE agent_os_worker`, and a startup identity probe that rejects owner membership, elevated login/effective-role flags and direct data-table access. The current Neon branch's Function list is empty; a GitHub bundle artifact is not a deployed or activated worker.
- The current disposable branch lacks the optional `public.agent_os_cloud_snapshots` table from migration 0008. The previous identity probe called `has_table_privilege` with that literal relation name and failed before returning the identity record. The worker identity SQL is adjusted to use `to_regclass` with `COALESCE(..., false)`, so an absent optional table is correctly treated as no direct table privilege. A regression test covers this fail-closed case.
- The old temporary-login acceptance described in the historical Neon worker prototype used a different disposable branch, `br-noisy-rain-bixa945l`, which is no longer present in this project's branch list. It is historical evidence only and cannot be reused for the current child.
- An expired synthetic leased queue row remains untouched. No job was claimed, completed, retried or cancelled in this follow-up. No schema migration, role/permission change, credential creation, Function deployment, trigger, schedule, candidate or production modification occurred.
- **Remaining acceptance gate:** an owner-approved, short-lived dedicated LOGIN on a fresh disposable child, with membership only in `agent_os_worker` and the ability to SET that role. Configure the credential only in the isolated Function environment, pin its child branch and database host, run synthetic claim/start/renew/checkpoint read-write/retry/stale-generation checks, then disable the login, revoke its worker membership and remove the temporary secret. This action is not authorized by prior code/migration approval and must not be attempted without explicit permission.

### Restricted Node Agent OS worker-session acceptance — 2026-12-06

- Created a fresh isolated Neon child `br-hidden-band-aob7z21m` (`darkfinmo-worker-runtime-acceptance-20261206`) from candidate-E2E parent `br-snowy-mountain-ao4nw3an`. Applied repository migrations 0018–0022 to this child only. The existing expiring PR test child was not modified or extended.
- Created a temporary non-privileged login `darkfinmo_worker_rt_20261206` with `LOGIN`, `NOINHERIT`, `NOSUPERUSER`, `NOCREATEDB`, `NOCREATEROLE`, `NOBYPASSRLS`, and connection limit 2. Its only role membership was `agent_os_worker` with `SET TRUE`, `INHERIT FALSE`, and `ADMIN FALSE`. The effective worker role remained `NOLOGIN` and non-privileged.
- Connected through that real PostgreSQL login, executed `SET ROLE agent_os_worker`, and ran the exact worker identity preflight from `agent-os/persistent-worker.mjs`. It returned `effective_role=agent_os_worker`, the distinct temporary login as `session_user`, `worker_member=true`, owner/database-owner membership false, all elevated login/effective-role flags false, and all checked direct public-table privileges false.
- On a synthetic finance-calculation task, the restricted session successfully claimed, started and renewed the queue lease; saved two step checkpoints to the canonical Entity Core ledger; read the checkpoints back; recorded a controlled `provider_unavailable` retryable failure; reclaimed attempt 2; loaded attempt-1 checkpoint history; wrote the resumed checkpoint at canonical source sequence 101; and completed the result with a matching SHA-256 digest. Final read-only verification showed queue `succeeded`, canonical Entity Core task `completed`, two attempts, three canonical step checkpoints, and a stored result digest.
- On a separate synthetic task, the worker acquired generation 1 and wrote a checkpoint. The test expired that synthetic canonical lease and acquired generation 2 through the Agent OS canonical-claim RPC. The old generation's checkpoint write was rejected with `{saved:false, reason:"canonical_claim_lost"}` and the old generation's checkpoint read was rejected with SQLSTATE `42501`. This confirms stale-session checkpoint fencing after canonical takeover.
- An additional pre-existing synthetic acceptance job was present in the new child before the test-owned job was inserted. The queue claimant encountered it first after its earlier lease expired; the controlled second attempt was marked `failed_terminal` with the synthetic `provider_unavailable` failure at its retry limit. This row remained confined to the disposable child.
- After acceptance, the temporary login was revoked from `agent_os_worker` and dropped; a subsequent `pg_roles` check returned no such role. No Function deployment, Function secret, trigger, schedule, worker activation, or live task was created. The test branch was configured to expire automatically at `2026-12-07T00:00:00Z`.
- **Acceptance boundary:** this completes a restricted PostgreSQL worker-session / RPC acceptance test, not a deployed Neon Function invocation. The Neon Functions inventory and trigger inventory on the test child remained empty. CI unit tests and the database-session test do not establish that a background worker is deployed, scheduled, or operating in production.
- No Render candidate or production database/service, production secret, paid provider, broker, real-money trading, or paper-trading path was changed. Candidate and production release gates remain separate.


### Digital Workforce Phase 2D and Phase 2E — cross-runtime source handoffs and durable model invocation history — 2026-12-06

#### Phase 2D — task and evidence projections [MERGED]

- **Shared contract:** PR #204 introduced `shared/agent-handoff-contract.mjs` and `.d.mts` with strict, immutable metadata-only task, evidence and model-invocation envelopes. They preserve runtime-local IDs and carry references, hashes and bounded execution metadata only. They do not transfer payloads, permissions or runtime authority.
- **Node Agent OS:** PR #209 merged as `30824a0f83c04a846bf6b979037ad60be78ca693`. It added a bounded read-only projection and authenticated loopback-only `GET /handoffs`.
- **Browser Agent OS:** PR #212 merged as part of the source-projection tranche. It projects its own IndexedDB task, evidence and (after PR #214) model-invocation records.
- **Entity Core:** PR #213 merged as `3f600d6149020e4413584dad8b87cc93d2978adb`. It projects user-originated local tasks and only unambiguous shared research evidence with a completed Data Scout collection checkpoint and explicit retrieval timestamp.
- Source records remain authoritative in each runtime. Unsupported or ambiguous rows are skipped with safe reason codes. Private memory/workspaces, task text, source excerpts and model prompts/responses are excluded. No common executor or shared mutable task ledger was created.

#### Phase 2E — source-native durable model invocation history [MERGED]

- **Merged PR:** #214, [feat(agent-os): persist governed model invocation history across browser runtimes](https://github.com/mixmasti12-create/darkfinmo/pull/214).
- **Merge commit:** `e83f63b0a0a208d273d3033d5e20969a59191693`; exact PR head: `c7ff15e5c40f646bc466df9c8cb5811fffa9daab`.
- **Node Agent OS:** extends the existing SQLite `model_inference_runs` ledger with source runtime/task/step, provider/model, execution location, prompt template/hash, contract IDs, duration, safety disposition and generic failure code. New failures do not store raw provider diagnostics; reads redact legacy error text. The Node projection carries the runtime-local invocation reference and only explicitly recorded correlation.
- **Browser Agent OS:** uses its existing IndexedDB `invocations` store for browser-local WebLLM runs. Inference IDs are distinct from task-run IDs; tool invocations remain in `toolInvocations`. Task-bound writes are fenced by the active task/run transaction. Model assignment, provider location, hashes and idempotency content are checked before persistence.
- **Entity Core:** upgrades its browser-local IndexedDB schema to v2 and adds a dedicated `model-invocations` store. Model Centre records only observed browser-local WebLLM identities, metadata, hashes, bounded usage/duration, status and UTC timestamp. Local Entity Core clear also clears this store.
- **Paired local model calls:** when Entity Core explicitly uses the paired local Agent OS provider, the Node runtime remains the owner of that model invocation record. Entity Core does not duplicate the run.
- **Cross-runtime handoff:** Node Agent OS, Browser Agent OS and Entity Core now project model invocation metadata from their respective source ledgers. Task/step references are included only when explicitly available and valid. Aggregate usage counters and tool invocations are not represented as model runs.
- **Privacy and safety:** prompt/response text, user queries, source excerpts, private memories/workspaces, credentials and raw provider errors are excluded from new invocation records and shared projections. Successful runs require an output hash and observed model identity; failed runs retain a generic machine-readable failure code. The projections are read-only.
- **QA schema alignment:** browser helpers that inspect Entity Core IndexedDB now open database version 2. This is a test-harness compatibility change; the application schema is not downgraded.

#### PR #214 exact-head validation [PASSED]

The final PR head `c7ff15e5c40f646bc466df9c8cb5811fffa9daab` passed:
- TypeScript validation.
- Full repository suite: **1,306 tests passed, 0 failed**.
- Production client build and built-server/API smoke.
- Full Playwright browser regression, including Entity Core task recovery, Mission Control, Stock Intelligence, Forecast Intelligence, mobile navigation and accessibility.
- Extended browser acceptance, including mock-auth sign-up/sign-in, persistence, sign-out and account isolation.
- Isolated Agent OS Function bundle, standalone-entry test and artifact publication to the dedicated build-artifact branch.
- CircleCI `ci/circleci: verify`.

The isolated Function job built and published an artifact only; it did not deploy or activate a Neon Function.

#### Post-merge acceptance — main commit `e83f63b0a0a208d273d3033d5e20969a59191693` [PASSED; package-job distinction recorded]

- GitHub Actions full CI run [47673658226](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47673658226) passed TypeScript, **1,306/1,306 repository tests**, production client build, built-server/API smoke and full browser regression (mobile/axe, Entity Core recovery, Mission Control, Stock Intelligence and Forecast Intelligence acceptance).
- Extended browser/auth run [47673658188](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47673658188) passed local analysis, mobile/accessibility, synthetic Forecast Intelligence, Stock Intelligence, Mission Control/Entity Core and mock-auth sign-up/sign-in/persistence/sign-out/account-isolation.
- CircleCI `ci/circleci: verify` passed on the merge commit.
- The isolated Agent OS Function bundle/standalone-entry packaging job in the post-merge workflow was **cancelled**, not failed. The same bundle, standalone-entry test and publication to the dedicated build-artifact branch had passed on the exact validated PR head before merge. Neither run deployed or activated a Neon Function.
- This is merged source/build/browser acceptance only; it does not establish physical Android pairing, candidate/production deployment, scheduled execution or continuously operating agents.

#### Phase 3A foundation — governed execution receipt contract [MERGED]

- **Merged PR:** #215, [Governed agent execution receipt contract](https://github.com/mixmasti12-create/darkfinmo/pull/215).
- **Merge commit:** `ce24f9e034bca8704ce01b8236e6921c9436bb05`; exact validated PR head: `77806746e5b1412c9e38854cd63a40343a993b4b`.
- Adds the shared metadata-only `AgentExecutionReceiptEnvelope` with source-runtime receipt/task/run/step references, agent identity, outcome, ordered UTC timestamps, deliverable reference/hash and bounded model/tool/checkpoint/evidence references.
- Completed receipts require a deliverable reference/hash. Failed, blocked and interrupted receipts require a safe code. Verification requires a reviewer distinct from the worker, a review reference and timestamp. Raw task/result text, prompts, responses, credentials, private memory and permission grants are excluded.

#### Phase 3A.1 — source-runtime receipt writers [MERGED]

- **Merged PR:** #216, [Source-owned execution receipt adapters](https://github.com/mixmasti12-create/darkfinmo/pull/216).
- **Merge commit:** `a592cb15a078e990f9f54ce4d19c08c2c9eec703`; exact validated PR head: `51fd1868bc7740895e66f1b4b9a285fe7c0ce564`.
- Adds read-only receipt projections in Node Agent OS, Browser Agent OS and Entity Core. Runtime-local ledgers remain authoritative; the shared envelope is not a new mutable ledger.
- Node Agent OS originally lacked a distinct tool-call ledger. Browser Agent OS has separate browser-local tool invocation rows. Entity Core still lacks distinct tool invocation IDs, unique checkpoint IDs and dedicated independent-verification records; those fields remain omitted rather than inferred.
- Entity Core emits receipts only for unambiguous single-agent runs with explicit persisted run IDs and task start/end transitions. It does not invent per-agent receipts from multi-agent sessions.
- Exact PR and post-merge checks passed: 1,319/1,319 tests, TypeScript, production build, built-server/API smoke, browser regression, extended browser/account-isolation acceptance, CircleCI and isolated Agent OS Function bundle/standalone-entry/artifact publication. No Function or worker was deployed or activated.

#### Phase 3A.2 — cross-runtime employee identity and authority matrix [MERGED]

- **Merged PR:** #217, [Cross-runtime employee acceptance matrix](https://github.com/mixmasti12-create/darkfinmo/pull/217).
- **Merge commit:** `8c4a0786062ac6d691210235626fbbbb613219a9`; exact validated PR head: `b3de0ff1545745f5ee4e4e27d27f26b6dc8b1185`.
- Adds `docs/DIGITAL_WORKFORCE_ACCEPTANCE_MATRIX.md` and an executable `npm test` preflight for the six stable IDs/display names across Node, Browser and Entity Core, real tool ownership/permission boundaries, Commander coordination-only authority, Risk Auditor separation and Evolution advisory-only restrictions.
- Aligns Node Agent OS's legacy `ux-intelligence` display name/role to canonical UX Intelligence while preserving the stable ID, historical SQLite ownership, existing permissions and enabled tool set. Legacy telemetry tools remain disabled.
- Post-merge checks passed: 1,326/1,326 tests, TypeScript, production build, built-server/API smoke, browser regression, Android Companion and CircleCI.

#### Phase 3A.3 — Node Agent OS durable tool invocation ledger [MERGED]

- **PR #218 [MERGED]:** [Persist role-bound tool invocation receipts](https://github.com/mixmasti12-create/darkfinmo/pull/218).
- **Merge commit:** `f29a654534c3e73770d7ce5bbeb8811711dd1fff`.
- **Branch:** `feat/node-agent-os-tool-invocation-ledger`.
- **Exact validated PR head:** `3f01d99db4d5cff10ae5f5e1dff02133183bb318`.
- Adds schema v3 table `agent_tool_invocations` with unique per-run step identity and foreign-key links to the exact task, mission, run, agent and registered tool, plus optional approved skill.
- Persists tool/adapter key, version, permission key, executor key, UTC start/end, duration, terminal state, safe error code and SHA-256 input/output hashes. Raw inputs, outputs and executor diagnostics are excluded.
- Starts records only after current tool ownership, permission/binding, schema, task/run ownership, active lease and optional approved-skill checks; the lifecycle API independently rechecks authority and ownership transactionally.
- The trusted Node Agent Runtime wraps the real executor and result/evidence validation. It closes invocations as succeeded or failed; unfinished records are interrupted during lease recovery, task completion/failure, review handoff and parent yield/failure.
- Node receipt projection reads invocation rows by exact run and links only terminal records matching task/run/agent and timestamps inside that run. It never infers tool execution from a model invocation or generic trace.
- Tests cover role/owner isolation, permission rechecks, payload exclusion, input/output hashes, safe error codes, one-time terminal transitions, trusted runtime success/failure, lease-expiry interruption and receipt correlation.

**Exact PR-head validation [PASSED]:**

- GitHub push [47683066603](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47683066603) and pull-request [47683071177](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47683071177) passed on `3f01d99db4d5cff10ae5f5e1dff02133183bb318`.
- 1,329/1,329 tests passed; TypeScript, production build, built-server/API smoke and full browser regression passed.
- CircleCI `ci/circleci: verify` passed on the exact head.
- The separate Agent OS Function packaging job passed bundle and standalone-entry validation and published to `automation/agent-os-worker-build`. Its log identifies the source as the separately designated verified-main commit `e375a360f1f235b4b797d65d966264051910dab8`, not the PR head.
- No Neon Function, Render service, worker or recurring schedule was deployed or activated. No production DB mutation/migration, secret/permission change, external write or trading action occurred.

**Remaining Node Agent OS limitation:** Its invocation ledger covers calls made through the trusted Node Agent Runtime; direct legacy calls outside that runtime are not automatically audited. Browser Agent OS retains its own source-native tool-invocation store. Entity Core's separate ledger and per-step receipt capabilities are implemented in PR #223 below.

#### Phase 3A.4 — Entity Core source-owned tool, checkpoint and verification evidence [MERGED]

- **Merged PR:** #223, [Run-bound Entity Core execution evidence](https://github.com/mixmasti12-create/darkfinmo/pull/223).
- **Merge commit:** `9d6091034ab49d4e66c64a5ccac39b7951630fb4`.
- **Exact validated PR head:** `522ab24a219186aa9da571c710807f45ccc09ca3`.
- Adds a metadata-only Entity Core execution-tool ledger at the real plan-bound capability executor boundary after Universal Agent Runtime authorization and immutable specialist binding. Each record carries task, trace, execution run, step, role, tool/capability/contract, permission-key snapshot, timestamps, terminal status, safe error code and SHA-256 hashes. Raw inputs, outputs and executor diagnostics are excluded.
- Adds stable checkpoint IDs and binds Entity Core agent checkpoints to the execution run. PR #230 hardens lookup: when a concrete executionRunId is supplied, only a checkpoint from that exact run is returned; an unknown, empty or whitespace-only ID returns null rather than falling back across runs. The legacy latest-checkpoint lookup remains available only when the run ID is omitted or null. Receipt projection includes only checkpoint references belonging to the exact run.
- Adds a separate Risk Auditor source-provenance verification record for supported Data Scout public-research and finance-news collection steps. The source record identifies the reviewer, different worker, reviewed step, evidence references and hashes. It explicitly records `claimsIndependentlyVerified: false`; URL/timestamp/duplicate checks do not prove publisher claims.
- Extends read-only Entity Core receipt projection to emit per-step receipts for correlated multi-agent runs. It includes matching tool, model, checkpoint, evidence and verification references. A completed step requires a terminal trusted-tool output hash; ambiguous or unsupported records are not synthesized. Legacy single-agent receipts remain supported when older runs lack step-level orchestration events.
- Entity Core's local IndexedDB remains its source of truth; these changes do not create a shared mutable ledger or cross-device durability guarantee. They do not add permissions, providers, workers, schedulers or a deployment path.

**Exact PR-head validation [PASSED on `522ab24a219186aa9da571c710807f45ccc09ca3`]:**
- GitHub PR run [47686650344](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47686650344) and push run [47686645362](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47686645362) passed. The push run passed on attempt 2 after the first full-browser attempt timed out waiting for the interrupted-task recovery panel; the same-head retry passed the full Playwright regression including task recovery.
- Extended browser/auth run [47686650312](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47686650312) passed. CircleCI `ci/circleci: verify` passed on the exact head.
- Full repository suite: **1,331/1,331 tests passed**. TypeScript, production build, built-server/API smoke and full browser regression passed.
- The PR workflow's isolated Agent OS Function package build/standalone-entry/artifact publication passed. No Neon Function was deployed or activated.

**Post-merge acceptance [PASSED on `9d6091034ab49d4e66c64a5ccac39b7951630fb4`]:**
- GitHub Actions full CI [47687114396](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47687114396) passed TypeScript, 1,331/1,331 tests, production build, built-server/API smoke and the full Playwright browser regression, including interrupted-task recovery.
- The isolated Agent OS Function bundle/standalone-entry/artifact publication job passed. Browser/auth acceptance [47687114297](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47687114297) and CircleCI `ci/circleci: verify` passed on the merge commit.
- The Agent OS Function was packaged and published to the build-artifact branch only; no Neon Function, Render service, recurring worker or scheduler was deployed or activated.

#### Phase 3A.5 — Entity Core Quant output integrity review [MERGED]

- **Merged PR:** #228, [Independently review Quant output integrity](https://github.com/mixmasti12-create/darkfinmo/pull/228).
- **Merge commit:** `9f677132aeff215b58d6b88b374aadb5722c5237`.
- **Exact validated PR head:** `36144687f135417b0a941b65b984349a06b13bd7`.
- Adds a deterministic Risk Auditor review module for instrument-specific Quant Strategist results. It receives a versioned allowlist projection of Stock Intelligence metadata, not the raw report.
- The review projection excludes raw prices/candles, source URLs, publisher titles/excerpts/claims, user query text and raw fundamentals values. It retains only bounded identity/status/timestamp/metric/distribution metadata needed for structural checks.
- Review checks cover instrument resolution/catalog semantics, research metadata/result-count consistency, retrieval timestamps, no-live-quote/no-raw-candle boundaries, historical-summary status/timestamps and finite metrics, explicit abstention/model-research gates, and (when present) bounded forecast probability and percentile integrity.
- Adds a separate `quantitative-output-integrity` verification scope with bounded deterministic check records. Source-provenance and Quant-integrity verification records remain separate and idempotent. Malformed checks and a passed result containing any failed check are rejected.
- Quant metadata is carried only through the existing plan-bound Quant capability/checkpoint path; legacy checkpoints lacking review material are re-fetched. Risk Auditor reviews the exact Quant step/run and persists a different reviewer identity. If material is absent or any guardrail fails, the Risk step returns blocked and Commander synthesis does not execute. A successful review is surfaced to Commander and attached to the Quant step receipt.
- The review is a structural/safety guardrail, not a fact-checker. It does not establish the truth of publisher statements, market prices, issuer facts or forecast accuracy. No new permissions, model/provider, data API, trading capability, worker or deployment path was introduced.

**Exact PR-head validation [PASSED on `36144687f135417b0a941b65b984349a06b13bd7`]:**
- GitHub push run [47689880241](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47689880241) and PR run [47689886539](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47689886539) passed **1,343/1,343 tests**, TypeScript, build, API smoke and full Playwright regression.
- Extended browser/auth [47689886605](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47689886605), Android Companion [47689886531](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47689886531), and CircleCI passed.
- The PR workflow's isolated Agent OS Function bundle/standalone-entry/artifact publication job passed. It did not deploy or activate a Function.

**Post-merge acceptance [PASSED on `9f677132aeff215b58d6b88b374aadb5722c5237`]:**
- GitHub Actions full CI [47690218304](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47690218304) passed **1,343/1,343 tests**, TypeScript, production build, built-server/API smoke and full Playwright regression.
- Extended browser/auth [47690218379](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47690218379), Android Companion [47690218368](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47690218368), and CircleCI passed.
- The post-merge isolated Agent OS Function bundle/standalone-entry test and artifact publication passed. The Function was packaged as an artifact only; it was not deployed or activated.

#### Phase 3A.5 follow-up — strict Entity Core checkpoint run isolation [MERGED]

- **Merged PR:** #230, [Isolate checkpoint lookup by execution run](https://github.com/mixmasti12-create/darkfinmo/pull/230).
- **Merge commit:** `86ba8fd34aa0a0a7cdadfd71b7182f1faaa91c9f`.
- **Exact validated PR head:** `a3ffeb4a8f02decee9745150b7c6b20c06b59589`.
- Fixes a recovery-isolation flaw: an explicit executionRunId previously preferred a matching checkpoint but, when none existed, silently returned the latest checkpoint for the same agent/task/step from another run.
- A non-null executionRunId is now a strict boundary. The lookup returns only the matching run's checkpoint; unknown, empty or whitespace-only run IDs return null. Legacy latest-checkpoint behavior is preserved only when callers omit the run ID or pass null.
- Adds regression coverage for exact run matching, unknown-run rejection, empty/whitespace-only rejection and legacy compatibility.
- The change is limited to the Entity Core checkpoint lookup and unit tests. No schema, permission, tool, provider, worker, scheduler or deployment behavior changed.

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

- **Merged PR:** #233, [Revalidate model assignment at inference boundary](https://github.com/mixmasti12-create/darkfinmo/pull/233).
- **Merge commit:** `a4915bc86f0ebe676660227e9dd1117a47be6f14`.
- **Exact validated PR head:** `dfc6aadd09bfb61aace1bb30150045f75bebc0f9`.
- Node Agent OS now re-reads the target agent's installed model assignment after acquiring the per-model inference lock. If Commander changes an agent's assignment while that request is queued, the Model Gateway rejects the stale request before it sends inference to the local runtime.
- Browser Agent OS re-reads a specialist's assignment after its local tool/checkpoint phase and immediately before WebLLM generation. Commander planning similarly refreshes both the loaded browser model and Commander's assignment immediately before planning inference.
- Entity Core's explicitly paired local companion routes through the Node Model Gateway and inherits the Node assignment recheck. Browser-local WebLLM remains a separate execution location.
- Adds executable race regressions: Node holds one inference, queues another, changes the assignment, then verifies the stale queued model is not called; Browser Data Scout completes a real user-supplied local source-capture operation before the assignment changes and verifies model generation is not started; Commander planning rejects a changed assignment before inference.
- No provider, permission, schema, data store, tool contract, worker, scheduler or deployment capability was added. This prevents stale assignment at inference start; it does not establish one unified model-routing/fallback policy across all runtimes and providers.

**Exact PR-head validation [PASSED on `dfc6aadd09bfb61aace1bb30150045f75bebc0f9`]:**
- GitHub push [47693890504](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47693890504) and PR [47693985536](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47693985536) passed **1,347/1,347 tests**, TypeScript, production build, built-server/API smoke and full Playwright regression.
- Extended browser/auth [47693985611](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47693985611) and CircleCI `ci/circleci: verify` passed on the exact head.
- The PR workflow's isolated Agent OS Function bundle/standalone-entry/artifact publication job passed. It did not deploy or activate a Function.

**Post-merge acceptance [PASSED on `a4915bc86f0ebe676660227e9dd1117a47be6f14`]:**
- GitHub Actions full CI [47694351997](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47694351997) passed TypeScript, **1,347/1,347 tests**, production build, built-server/API smoke and full Playwright browser regression.
- Extended browser/auth [47694351975](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47694351975) and CircleCI `ci/circleci: verify` passed on the merge commit.
- The isolated Agent OS Function bundle/standalone-entry/artifact publication job passed. The Function was packaged as an artifact only; no Neon Function, Render service, worker or scheduler was deployed or activated.

#### Phase 3A.7 — representative Browser Agent OS task-to-verification acceptance [MERGED]

- **Merged PR:** #235, [Exercise specialist task-to-verification flow](https://github.com/mixmasti12-create/darkfinmo/pull/235).
- **Merge commit:** `6d4e73f881929dd16eac7f000e9d05123395476f`.
- **Exact validated PR head:** `7092f61d142785dd76d8d615adb18612f5c079b9`.
- Adds a controlled acceptance workflow that invokes the production Browser `runBrowserAgentTask` function for Data Scout, Quant Strategist, UX Intelligence and Risk Auditor in one finance-only mission.
- Data Scout records a synthetic user-supplied source excerpt and timestamps; Quant runs deterministic arithmetic on hypothetical inputs; UX reviews a bounded 320px observation without DOM or telemetry access; Risk Auditor claims a separate task and verifies the completed Data Scout artifact through the independent verifier route.
- The test checks four distinct model invocations and the exact agent/task/run references across tool records, checkpoints, model-invocation metadata, evidence, calculations, artifacts and the separate verification record.
- **Boundary:** the model kernel and API adapter are injected/in-memory. The test does not verify the production IndexedDB store, Worker message channel, browser reload/restart, cross-tab contention, remote search, physical device or factual verification of publisher claims. Commander planning and Evolution learning are outside this integrated run.
- No runtime, schema, permission, provider, deployment, worker or scheduler capability changed.

**Exact PR-head validation [PASSED on `7092f61d142785dd76d8d615adb18612f5c079b9`]:**
- GitHub push [47696312667](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47696312667) and PR [47696318874](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47696318874) passed **1,348/1,348 tests**, TypeScript, production build, built-server/API smoke and full Playwright browser regression.
- CircleCI `ci/circleci: verify` passed on the exact head.
- The isolated Agent OS Function bundle/standalone-entry/artifact publication job passed on the PR workflow. No Function was deployed or activated.

**Post-merge acceptance [PASSED on `6d4e73f881929dd16eac7f000e9d05123395476f`]:**
- GitHub Actions full CI [47700007570](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47700007570) passed **1,348/1,348 tests**, TypeScript, production build, built-server/API smoke and full Playwright browser regression.
- CircleCI `ci/circleci: verify` passed on the merge commit.
- The isolated Agent OS Function bundle/standalone-entry/artifact publication job passed. It was packaged as a build artifact only; no Neon Function, Render service, worker or scheduler was deployed or activated.

#### Phase 3A.8 — real Browser Agent OS Worker and IndexedDB acceptance [MERGED]

- **Merged PR:** #237, [Chromium Worker and IndexedDB task-recovery acceptance](https://github.com/mixmasti12-create/darkfinmo/pull/237).
- **Merge commit:** `c20fcddc64af9ee3d687a717958b33f80d2921ce`.
- **Exact validated PR head:** `5c272d4de165b41d85d54c274dc3a087acd99261`.
- Adds `.qa/agent-os-indexeddb-browser.mjs` to the CI browser path. It exercises the production Browser Agent OS runtime through an actual Chromium Worker and `BrowserAgentOSCore` IndexedDB implementation, rather than an in-memory API adapter.
- Executes six source-owned task/run records across Data Scout, Quant Strategist, UX Intelligence and three distinct Risk Auditor review tasks. The assertions cover six checkpoints, tool-invocation records, model-invocation metadata rows and artifacts; evidence, deterministic calculation output, three independent verifier records, assigned models and private memory.
- Reloads the page and checks persistence and exact mission/task/run/agent correlation, including the separation between worker completion and independent Risk Auditor verification.
- **Boundary:** the injected model kernel is deterministic test infrastructure, not downloaded WebLLM weights or a live external model. The source excerpt is synthetic and explicitly unverified. The test does not exercise remote public search/source fetching, factual publisher verification, Commander planning, Evolution learning, cross-tab concurrency, physical Android or cross-device cloud durability.
- The PR also fixed three Entity Core mobile text-contrast failures found by the separate browser-smoke workflow. Exact-head full CI and the dedicated browser smoke passed. The isolated Agent OS Function artifact was packaged/published only; no Function, worker, scheduler, Render service or production database was deployed or activated.

**Exact PR-head validation [PASSED]:**
- GitHub Actions PR run [47703581591](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47703581591) passed TypeScript, **1,348/1,348 tests**, production build, built-server/API smoke and full Playwright regression, followed by successful isolated Agent OS Function packaging/artifact publication.
- Dedicated browser-smoke run [47703581575](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47703581575) passed mobile accessibility and all included analysis, forecast, Stock Intelligence, Mission Control, Entity Core and authenticated workspace browser checks.
- Push CI run [47703576849](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47703576849) passed on the same head.

#### Phase 3A.9 — shared cross-runtime task handoff-envelope interoperability [MERGED]

- **Merged PR:** #239, [Verify shared handoff interoperability](https://github.com/mixmasti12-create/darkfinmo/pull/239).
- **Merge commit:** `2684a7bb2603c83a1b4b230dc1d41d0bab70f4c7`.
- **Exact validated PR head:** `6679d59f614c669941647820ce7bc35f56ead933`.
- Extends `scripts/digital-workforce-acceptance-matrix.test.mjs`, included in the full `npm test` suite.
- The test creates a finance-only mission/task through the real SQLite-backed Node Agent OS core, then exercises Browser Agent OS and Entity Core read-only handoff projections with bounded source fixtures.
- All three task envelopes validate against the shared handoff contract. The test verifies source-runtime/task-ID namespace preservation, distinct source-owned task references, read-only projections and exclusion of private inputs, objectives and outputs.
- **Boundary:** Browser and Entity Core source records are bounded fixtures, not live IndexedDB/Entity Core task execution. The test proves envelope compatibility only; it does not dispatch a task to another runtime, grant or transfer permissions, copy private memory/workspaces, or establish an end-to-end cross-runtime receipt.

**Exact PR-head validation [PASSED]:**
- GitHub Actions PR run [47704705634](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47704705634) passed **1,349/1,349 tests**, TypeScript, production build, built-server/API smoke, full browser regression and isolated Agent OS Function bundle/standalone-entry/artifact publication.
- Push CI run [47704579861](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47704579861) passed the same suite.
- The Function package was published as a CI artifact only; it was not deployed or activated.

#### Phase 3A.10a — durable idempotent Entity Core → Commander handoff [MERGED]

- **Merged PR:** #241, [Make Entity Core handoffs idempotent](https://github.com/mixmasti12-create/darkfinmo/pull/241).
- **Merge commit:** `e0cfdf5dac60244ca79b229033cc1df7e92f5588`.
- **Exact validated PR head:** `475a801ea762b0a5c5a5d0350df2debb0a67acba`.
- Advances the browser-local Coordination Bus IndexedDB database from schema v1 to v2 and creates a unique `idempotencyKey` index on messages.
- Entity Core → Agent OS handoffs with a source task reference derive a deterministic key scoped to the source task and addressed recipient. Identical resubmission returns the original message; changed immutable payload under the same key is rejected, and IndexedDB arbitrates simultaneous sends from multiple clients.
- Completed and rejected messages are immutable terminal decisions. Existing addressed-recipient controls and Commander-only mission linking remain enforced.
- Real Chromium acceptance seeds a schema-v1 database, confirms the v2 upgrade preserves the legacy message, concurrently submits the same handoff from two bus clients, asserts one message ID/row, rejects a changed payload and a non-Commander acknowledgement, accepts/links as Commander, rejects terminal reversal, reloads, and confirms the same terminal decision and message ID remain.
- **Boundary:** this is a durable, idempotent source-side coordination message and an immutable decision. It is not an atomic transaction across Coordination Bus and Agent OS mission storage, generic cross-runtime task dispatch, target-side model/permission/capability revalidation or two-ledger accepted/rejected/expired receipts.

**Exact PR-head validation [PASSED]:**
- Full CI [47706477798](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47706477798) passed **1,351/1,351 tests**, TypeScript, production build, built-server/API smoke and full Chromium/Playwright browser regression; the new coordination browser test emitted its explicit PASS result.
- PR workflow [47706482551](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47706482551) passed the full test/build/browser regression and isolated Agent OS Function bundle/standalone-entry/artifact publication.
- Extended browser/auth [47706482591](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47706482591) passed mobile/accessibility, analysis, forecast, Stock Intelligence, Mission Control, Entity Core and authenticated workspace/account-isolation checks.
- The isolated Function package was published as a CI artifact only; no Function, worker, scheduler, Render service or production database was deployed or activated.

#### Remaining Phase 3A acceptance

- Prove each role's complete authorised task-to-deliverable path, including assigned model, tool execution, evidence provenance, checkpoint, independent review and source-owned receipt across the three actual source runtimes.
- Browser Agent OS's real `BrowserAgentOSCore`/Worker/IndexedDB path is now covered by merged PR #237 in Chromium. The test proves six task/run records and their checkpoints, tool/model invocation metadata, artifacts, evidence, calculations, three independent Risk Auditor reviews, model assignments and agent-private memories survive page reload with exact task/run/agent ownership. The deterministic model and source content remain test doubles; production WebLLM weights, live public search/source retrieval, cross-tab contention, physical Android and cross-device durability remain unaccepted.
- Separately, Browser Agent OS already has an explicitly opt-in, page-local Auto Runtime: it can consume a validated Entity Core public-search report, allowlist up to three approved official-finance/news leads, queue Data Scout/UX tasks, process at most one queued specialist task per interval, enqueue Risk reviews and run Evolution's governed post-mortem after reviews. It requires the site to remain open and the assigned browser model to be loaded; it is not an always-on hosted worker. The Browser Data Scout executor itself still stores supplied source captures rather than performing network search/fetch.
- Node Agent OS has a separate local-HTTP end-to-end workflow, and Entity Core has supported plan-bound specialist paths. PR #239 proves the three read-only task projections share a valid handoff-envelope contract. PR #241 makes the Entity Core → Commander source message idempotent and terminal decisions immutable, but no target-runtime task execution or authority transfer is implied. End-to-end cross-runtime task creation, target-side permission/model/capability revalidation, two-ledger receipt correlation and recovery still need to be demonstrated without merging canonical stores or authorities.
- Entity Core now persists both Data Scout source-provenance reviews and Quant Strategist quantitative-output-integrity reviews for supported paths. Fact-level verification of underlying publisher claims, market prices, issuer facts and forecast accuracy remains separate.
- Complete evidence freshness/provenance, private-memory isolation, unified model eligibility/provider fallback/health/cost/reliability policy, cancellation, bounded retries, stale-run fencing, restart/resume and cross-device recovery acceptance.
- Prove direct/legacy execution paths either route through the plan-bound runtime or remain explicitly outside operational receipt coverage.

#### Release boundary

- These phases add source-owned ledgers and bounded projections, not a shared mutable ledger or common executor.
- No always-on worker, recurring scheduler, autonomous department manager, L3 autonomous department or L4 autonomous organization is activated/released.
- Entity Core private-memory writes remain denied pending a separately reviewed owner-approved policy. Browser-local persistence does not imply cross-device durability.
- Android physical pairing, Render/Neon candidate and production acceptance, and restricted worker deployment/activation remain separate release gates.
- The human owner remains the final authority. Autonomous real-money trading remains prohibited.


---

## Current continuation update — 2026-12-07

This update supersedes older current-head and next-task statements above where they conflict. Historical phase records remain for auditability.

### Current main and merged milestones

- **GitHub main after PR #249:** `3421416971595e19a056ba824d5b78ee3a2a4be1`.
- **Merged PR #244:** recipient-side Browser Agent OS task authorization. It binds each target agent to its enabled task/tool contract and required permissions before assignment, delegation, claim, verification and active-run writes. Permission changes during a queued task are revalidated.
- **Merged PR #245:** Entity Core maintenance snapshot serialization. The canonical account-task outbox writer now shares the browser-profile Web Lock with foreground work. Startup may hydrate read-only state first, but acquires the lock and reloads the current snapshot before recovery/mission-reconciliation writes.
- **Merged PR #246:** Browser Agent OS execution receipt correlation. The source task, accepted Coordination Bus message, target finance mission, target tasks and terminal execution receipts are joined by exact source-owned identities and shared handoff contracts. Only bounded receipt metadata is copied to the source task; private payloads and runtime-owned stores remain separate.
- **Merged PR #247:** exact Entity Core source lineage now follows all Browser Agent OS Commander-queued and delegated specialist tasks. Shared handoff projection and receipt correlation require the same source task ID and accepted Coordination Bus message ID; legacy/mismatched rows cannot be miscredited. Merge commit: `f2f904f59ff7f6e70b685dd972e0cf9fb5b97e57`.
- **PR #247 exact-head validation:** GitHub CI [47714642088](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47714642088), full Playwright, 1,366 tests, TypeScript, production build and server smoke passed; extended browser/account-isolation [47714900586](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47714900586) and CircleCI passed.
- **PR #247 post-merge validation:** GitHub CI [47715248374](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47715248374) passed on retry attempt 2; extended browser/account-isolation [47715248356](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47715248356) and CircleCI passed. The isolated Agent OS Function package/standalone entry point passed and was stored as a build artifact only.
- The first post-merge Playwright attempt timed out waiting 15 seconds for the existing `Interrupted task recovery` panel; the exact same merge commit passed the failed-job retry without source changes. Record as a non-reproducible browser-test timing failure, not a confirmed product defect.
- **Merged PR #249:** target Browser Agent OS specialist execution now reloads the selected finance mission and checks the exact accepted Entity Core Coordination Bus handoff before any target task claim. Source task ID, message ID, recipient, message type, terminal acceptance status, finance-only mission scope and active target-task lineage are validated. Unaccepted, mismatched or unavailable handoffs fail closed before `/runtime/claim-next`. Merge commit: `3421416971595e19a056ba824d5b78ee3a2a4be1`.
- **PR #249 exact-head validation:** GitHub CI [47717223642](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47717223642), 1,369 tests, TypeScript, production build, server smoke and full Playwright passed; extended browser/account-isolation [47717148097](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47717148097) and CircleCI passed.
- **PR #249 PR-event validation:** GitHub CI [47717454975](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47717454975), extended browser/account-isolation [47717454915](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47717454915) and CircleCI passed. The optional isolated Agent OS Function bundle and standalone-entry check passed as a build artifact only.
- **PR #249 post-merge validation:** main CI [47717781236](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47717781236), including 1,369 tests and full Playwright, extended browser/account-isolation [47717781168](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47717781168), and CircleCI passed. The isolated Function bundle and standalone entry point also passed; output was a build artifact only, not deployed or activated.
- **PR #246 exact-head validation:** GitHub CI [47713262255](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47713262255), extended browser/account-isolation acceptance [47713262119](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47713262119), Android shell-security/debug APK [47713262117](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47713262117), and CircleCI passed.
- **PR #246 post-merge validation:** main CI [47713597460](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47713597460), extended browser/account-isolation [47713513806](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47713513806), Android companion [47713513761](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47713513761) and CircleCI passed. The isolated Agent OS Function was packaged as a build artifact only, not deployed or activated.
- The Android debug APK was built as a CI artifact only. No Render service, database, migration, worker, scheduler, credential, permission or production/trading configuration was changed.

### Phase 1 reliability and cross-runtime status

- The Entity Core browser state remains one IndexedDB snapshot; the browser-profile Web Lock serializes the audited foreground, startup, stale-task, mission-reconciliation, Evolution and canonical-outbox writers within one browser profile.
- Foreground task requests fail fast if another tab owns the profile lane. Bounded maintenance work queues behind the active tab and reloads the latest persisted snapshot after it obtains the lock. This is not a distributed lock across devices or browsers.
- The authenticated canonical account-task ledger's lease generation remains the server-side task claim authority when configured. Exact candidate database migration binding and cross-device recovery remain open.
- PR #247 added exact source lineage to target specialist tasks; PR #249 added the target-side accepted-handoff and task-origin pre-claim gate. These checks do not automatically create/dispatch tasks or activate an autonomous worker. Idempotent accepted/rejected/expired dispatch receipts, durable dispatch checkpoints and restart-safe cross-runtime recovery remain open.
- Risk Auditor status shown on a target receipt is the runtime's recorded integrity review, not verification of the truth of market or source claims.
- **Phase 1 remains ACTIVE and is not accepted.** Physical Android acceptance, loaded-model/device verification, full six-role operational receipts across Node/Browser/Entity Core, candidate public UI and shared release parity remain separate acceptance gates.

### Exact resume pointer

- **Active phase:** Phase 1 — Universal Core execution contract, persistence and recovery.
- **Current branch:** no follow-on implementation branch is open; PR #249 is merged and its post-merge checks passed.
- **Completed implementation slice:** exact Entity Core origin metadata now flows from the accepted handoff mission onto primary and delegated target specialist tasks and through the read-only projection. Correlation is exact; legacy rows remain partial.
- **Completed implementation slice (Phase 3A.10b.5):** the common Browser Agent OS specialist execution path reloads the selected target mission before claim; an Entity Core-origin mission must have an exact completed Coordination Bus handoff linked to the same source task and mission, and queued/running/waiting-child target tasks must carry that source pair. This pre-claim control is shared by manual foreground dispatch and the optional site-open coordinator. Ordinary Commander-created finance missions remain unaffected.
- **Next implementation task (Phase 3A.10b.6):** add idempotent accepted/rejected/expired dispatch outcome receipts and durable dispatch checkpoints with restart-safe recovery. Then complete the single auditable journey from accepted Entity Core handoff through Commander planning/queue, foreground specialist execution and independent Risk Auditor verification. Keep the process human-approved and foreground; do not activate an unattended worker, merge canonical stores or transfer private memory.
- **Remaining acceptance:** account/candidate database migration binding, cross-device recovery, actual user-loaded model/device verification, six-role execution receipts across Node/Browser/Entity Core, physical Android acceptance, candidate public UI and shared release parity.
- **Release boundary:** do not deploy the release candidate or production, apply database migrations, activate workers/schedulers, alter secrets/permissions, add paid providers, or enable real-money/paper trading as part of this phase. The human owner remains the authority.

### Follow-on implementation update — 2026-12-07 — PR #251

- **Implementation branch:** `feat/durable-dispatch-outcomes-recovery`.
- **Pull request:** [#251 — durable cross-runtime dispatch outcomes and recovery](https://github.com/mixmasti12-create/darkfinmo/pull/251). It is open and must not be treated as merged or accepted until its exact-head checks pass.
- **Implemented on the branch:** Coordination Bus schema v3 adds source-owned, idempotent accepted/rejected/expired handoff receipts; Browser Agent OS schema v7 adds unique dispatch checkpoints, atomic target-mission-plus-initial-checkpoint creation, and Commander-authorized receipt reconciliation. Mission Control adds explicit acceptance recovery, rejection, expiry and checkpoint-sync actions.
- **Recovery contract:** if the target mission commits but source acknowledgement does not, Commander retries the same source message and reuses the mission. If the source receipt commits but the target mirror does not, Commander syncs the same receipt to the target checkpoint. Exact task/message/mission references remain intact and terminal outcomes cannot be rewritten.
- **Validation in progress:** the browser acceptance suites now cover terminal source receipts, target checkpoint idempotency, source/target mismatch rejection and persistence after a page reload. The full CI, TypeScript, production build, Playwright regression and CircleCI result must be checked against the final PR head.
- **Still out of scope:** one fully integrated real-world Entity Core → Commander → six specialist roles → independent Risk Auditor → source-owned execution receipt journey; cross-device/cloud canonical recovery; actual production model-provider health/fallback/cost; physical Android acceptance; unattended recurring departments; and L3/L4 organizational autonomy.
- **Release boundary:** remain foreground/manual and finance-only. No workers, schedulers, production deployments, database migrations, secret/permission changes, private-memory transfer or real/paper trading are authorised by this PR.

### Next acceptance after PR #251

Complete a single auditable handoff-to-deliverable journey with the exact same source task/message lineage from owner approval through Commander planning, target task creation, authorised foreground execution, evidence/checkpoint records, independent Risk Auditor verification and a terminal source-owned execution receipt. Add interruption tests at each boundary (before mission commit, after mission commit, after source receipt, and before target checkpoint reconciliation), then verify retry/reload recovery and competing-tab behavior. Keep canonical stores separate and preserve human approval.

### Additional acceptance coverage added — 2026-12-07

- The Chromium acceptance now loads both the production Coordination Bus core and the Browser Agent OS Worker in one browser context, while keeping their IndexedDB ledgers separate.
- It exercises both recovery interruption windows: target mission plus initial checkpoint committed before source acknowledgement; then source accepted receipt committed before target checkpoint reconciliation. The browser page is reloaded between each boundary and recovery must reuse the original mission, receipt and checkpoint identifiers.
- A second source-origin finance mission uses an accepted Coordination Bus handoff and target checkpoint before specialist dispatch. The same source task/message pair must remain on Data Scout, Quant Strategist, UX Intelligence and three separate Risk Auditor tasks. Dispatch approval is supplied through the explicit test reader seam; target tasks still execute through the production Browser Agent OS Worker/IndexedDB path.
- **Still synthetic:** the source task and research content are acceptance fixtures; model generation is deterministic test infrastructure. This is not live market research, factual publisher verification, physical-device WebGPU/model acceptance or proof of the Mission Control click path.
- The full CI, build, Chromium regression and CircleCI must pass on the final PR head before PR #251 can be merged or the phase accepted.

---

## Current continuation update — 2026-12-07 — PR #251 merged

This is the latest authoritative status and supersedes earlier PR #251 “in review”, current-main and Phase 3A.10b.6 next-task statements above. Historical phase entries remain for auditability.

### Current repository state

- **GitHub main:** `23c640d5081a7961221d58f558897c561e7a3685`.
- **Merged PR:** [#251 — durable cross-runtime dispatch outcomes and recovery](https://github.com/mixmasti12-create/darkfinmo/pull/251).
- **Validated PR head:** `ec9eb27f60e344c405aafc8c478b56acbbd21c8c`.
- **Current branch:** no follow-on implementation branch is open.

### Phase 3A.10b.6 — completed and accepted

- Coordination Bus schema v3 stores immutable, idempotent accepted/rejected/expired source receipts.
- Browser Agent OS schema v7 persists target dispatch checkpoints and commits a new target mission plus its initial checkpoint in one target-ledger transaction.
- The target runtime reads the authoritative receipt from the separate source Coordination Bus ledger and verifies source/target identity, exact task/message/mission lineage, recipient and outcome before reconciliation. Fabricated receipt references fail closed.
- Commander has foreground recovery, rejection, expiry and checkpoint-sync actions. Entity Core closes rejected and expired approval tasks with explicit reasons.
- Real Chromium acceptance covers two-reload recovery between the two ledgers, receipt idempotency and terminal immutability, fabricated-receipt rejection, and six source-linked specialist/reviewer task records (Data Scout, Quant Strategist, UX Intelligence and three distinct Risk Auditor reviews).
- **PR-head validation:** GitHub full CI runs [47725407212](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47725407212) and [47725412570](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47725412570) passed 1,371/1,371 tests, TypeScript, build, server smoke and full Playwright; extended browser/auth [47725412629](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47725412629) and CircleCI passed.
- **Post-merge validation:** main CI [47725760487](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47725760487), extended browser/auth [47725760481](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47725760481) and CircleCI passed. The optional isolated Agent OS Function package/standalone-entry artifact check passed and was published as a build artifact only.
- No Render service, Neon Function, production database, worker, scheduler, credential, permission or trading configuration was changed. The human owner remains the authority; autonomous real-money trading remains prohibited.

### Remaining operational limitations

- The two-ledger recovery test proves the source receipt and target checkpoint mechanics, but the Mission Control click path is not yet exercised as one complete end-to-end user journey.
- The specialist acceptance uses a deterministic model stub and synthetic source content. Live public-source retrieval, publisher-claim truth, production WebLLM weights/quality and forecast accuracy remain unaccepted.
- Browser IndexedDB durability is browser-profile-local. Cross-device/cloud canonical recovery and physical Android/WebGPU/model acceptance remain open.
- The six-role source-linked Browser Agent OS acceptance covers Data Scout, Quant Strategist, UX Intelligence and three Risk Auditor review tasks; it does not constitute full operational acceptance of Commander and Evolution Agent across Node, Browser Agent OS and Entity Core.
- No unattended department, always-on worker, recurring scheduler or L3/L4 autonomous organization has been enabled.

### Exact next resume pointer — Phase 3A.10b.7

Complete one user-facing, auditable owner-approved journey using the actual Mission Control and Entity Core interfaces:

1. An owner-approved Entity Core finance task enters the Commander handoff queue with its exact source task/message identities.
2. Commander accepts through the UI, creates one finance-only mission and records the source-owned accepted receipt plus target recovery checkpoint.
3. Commander plans and dispatches permitted specialist work through the normal foreground runtime; task/tool/model permissions are revalidated at execution.
4. Data Scout produces source-linked evidence, Quant Strategist produces reproducible calculations/scenarios, UX Intelligence performs its bounded review, and Risk Auditor independently verifies the relevant deliverables.
5. Only after required specialist tasks and independent reviews finish does Entity Core receive a **terminal execution receipt** with exact source and target references, result/evidence hashes and verification metadata. The dispatch-acceptance receipt from Phase 3A.10b.6 is not itself a terminal execution receipt.
6. Entity Core reconciles that terminal receipt and closes the original delegated task with a truthful completed/failed/interrupted state; duplicate delivery must be idempotent.

Add interruption tests before mission commit, after mission commit, after source dispatch receipt commit, before target checkpoint reconciliation, during specialist execution, and after Risk Auditor review but before terminal execution receipt persistence. Verify recovery after reload and competing-tab behaviour. Keep canonical source/target stores and private memories separate; exchange only approved inputs and bounded references/hashes. Keep execution foreground/manual and finance-only.



---

## Continuation update — 2026-12-07 — Quant Strategist execution integration (validation pending)

**Working branch:** `feat/entity-core-quant-strategist-model-evidence-20261207`  
**Latest recorded branch head at this update:** `19756059703b9ec2f41d02a13abf42e90371d53b`  
**Release status:** implementation is on a feature branch only; do not treat it as merged or deployed until exact-head checks pass.

### Completed in this work unit

- Connected Quant Strategist's bounded local-model commentary to the actual Finance & News `analyze-finance-instrument` execution step. It uses the existing immutable, role-scoped Model Centre and only runs when an explicitly selected browser-local WebGPU model is already loaded. It does not auto-load a model, switch providers, use a hosted fallback, or assign a provider.
- Kept deterministic instrument resolution and quantitative calculations authoritative. Model-generated commentary is supplementary, source-referenced and non-directional; the contract excludes numeric claims, price targets, trade instructions and buy/sell/hold recommendations. Model output is not treated as independent factual verification.
- Required a real task execution-run identity and a persisted Model Centre invocation ID plus SHA-256 output hash before accepting completed synthesis. The exact invocation reference is surfaced in the Quant step output for Risk Auditor.
- Connected the Quant model invocation to Risk Auditor's existing quantitative-output-integrity record. The reviewer stores the exact model invocation ID/output hash and now hashes the normalized Quant synthesis content as part of its reviewed-output digest. Raw model prompts and reports are not copied into the verification ledger.
- Fixed a checkpoint persistence gap: whitelisted deterministic quantitative review material is now sanitized and retained in the task checkpoint (20 KB maximum), allowing the existing instrument-research checkpoint to be reused after same-profile interruption/reload without persisting raw excerpts, raw prices or unrecognized fields.
- Added the Quant synthesis unit test to the repository-wide `npm test` script and added tests for role/task/model-invocation correlation, Risk reviewed-output hashing and checkpoint data minimization.

### Exact acceptance still required

- The implementation is **not yet accepted**. Full GitHub CI, TypeScript, production build, built-server/API smoke, full browser regression and CircleCI must pass against the final feature-branch head. A browser smoke on an earlier branch commit does not substitute for exact-head validation.
- No live browser-local model invocation has been performed in a real user session as part of this code change. The local-model path is guarded and traceable, but model quality and factual correctness are not proven by unit tests.
- This does not add new autonomous departments, background scheduling or always-on workers. It does not expand permissions or external side effects and makes no changes to live provider configuration.

### Remaining organizational release gates

The six role identities and multiple execution surfaces exist, but the workforce is not yet an L3/L4 autonomous organization. Remaining work includes role-complete operational workflows with real tools and independent review; repeatable measured task cohorts; cross-device canonical persistence and restart/recovery evidence; scheduled/recurring work with free-tier-safe execution; physical Android/device acceptance; and owner-approved department-level orchestration. Level 4 strategy/resource coordination remains a roadmap target, not a current capability.

### Post-merge continuation update — 2026-12-07 — PR #297 merged

This update supersedes the preceding “validation pending” feature-branch note. The Quant Strategist implementation is now merged, while post-merge main validation remains separate.

- **Current GitHub main:** `5b5c2be362f6ef6e05c82c9663ce65dfa8248eac`.
- **Merged PR:** [#297 — connect Quant Strategist synthesis to governed execution](https://github.com/mixmasti12-create/darkfinmo/pull/297).
- **Pre-merge acceptance:** exact PR head `798f657e6cac29a13f33c1d11486f361a35f21fd` passed TypeScript, 1,489 tests, production build, built-server/API smoke, full browser regression, Android Companion, dedicated browser/auth/account-isolation, CircleCI and isolated Function packaging/standalone-entry artifact validation. The first PR CI attempt timed out at the existing interrupted-task recovery-panel browser test; the clean PR retry and independent push run on the same SHA passed.
- **Post-merge acceptance still pending:** main-head GitHub CI `47885637159`, browser smoke `47885637275` and Android Companion `47885637140` were running at the time of this update. Verify their exact SHA remains `5b5c2be362f6ef6e05c82c9663ce65dfa8248eac` before treating post-merge validation as complete.
- **New Quant execution path:** the real Finance & News Quant step can invoke only the already-loaded, explicitly selected browser-local model through the immutable role-scoped Model Centre. The model's bounded output is non-directional, source-referenced commentary; deterministic calculations remain authoritative. The saved task checkpoint includes a whitelisted quantitative-review material object, and Risk Auditor hashes the normalized commentary while storing the exact model invocation ID/output hash rather than the raw report.
- **Autonomy status unchanged:** L2 remains partial. L3 autonomous departments and L4 governed organizational management are not released. This change does not activate recurring schedules, always-on workers, self-editing Evolution Agent authority, external write actions or trading.

### Continuation update — 2026-12-07 — PR #302 merged; site-open autonomy audit

- **Current GitHub main:** `6d433e98a420d309c062808f0051571dc588ee35` (PR #302).
- **PR #302:** [show durable Entity Core recovery before handoff sync and stabilize mobile Axe](https://github.com/mixmasti12-create/darkfinmo/pull/302). Exact head `f49b0c15b4f4801f9c873c4acdf164731cf232f0` passed push CI, PR CI (TypeScript, full tests, production build, built-server/API smoke and full browser regression), dedicated authenticated browser/account-isolation, CircleCI and isolated Agent OS Function bundle/standalone-entry artifact checks. The full regression includes the previously intermittent interrupted-task recovery panel and settled-state mobile Axe. Post-merge main CI/browser workflows are running separately and must be verified on exact main commit before claiming post-merge acceptance.
- **Recovery implementation:** startup now applies the durable local interrupted-task snapshot before awaiting optional Commander/Agent OS handoff synchronization. This prevents an optional cross-runtime coordination read from delaying the local recovery UI. Mobile Axe now waits for the page fade animation to complete and confirms opacity 1 before evaluating WCAG contrast.
- **Site-open automation audit:** an already-implemented Browser Agent OS auto runtime is initialized from the app on page startup. It defaults to Assist mode; Mission Control exposes an explicit opt-in/pause control backed by browser local storage. When enabled it checks every 60 seconds while the page is visible, uses an exclusive cross-tab Web Lock, requires an already-loaded and assigned browser-local model, processes at most one explicitly `autoDispatch: true` specialist task per tick, supports allowlisted finance search leads, queues Risk Auditor verification and can invoke a bounded Evolution learning review after all mission tasks are terminal. Evolution proposals remain inactive until Commander approval. The targeted suite `scripts/browser-agent-auto-runtime.test.mjs` contains ten tests, and `.qa/agent-os-browser.mjs` checks default Assist mode, explicit opt-in, model-wait state and pause. This is a site-open client coordinator, not an unattended hosted worker or L3 autonomous department.
- **Documentation correction:** Phase 6 has both a manual four-specialist foreground cycle and this distinct opt-in site-open coordinator. The separate Neon durable worker remains uncommissioned with no production trigger/dedicated login; there is no always-on paid worker. Site-open work pauses when the browser is hidden/closed or prerequisites are missing.
- **Next acceptance gap:** targeted auto-runtime tests and Mission Control toggle coverage do not yet prove a complete site-open real task lifecycle end-to-end (claim → tool execution → persisted artifact/checkpoint → independent Risk review → bounded Evolution review), repeated tick metrics, or reload/restart recovery in a deterministic browser cohort. Build that acceptance before calling the browser coordinator a fully accepted department.
- **Autonomy status:** L2 remains partial; L3/L4 are not released. No employee has human-equivalent accountability; no real-money trading, paper trading, external financial transaction, permission change or production deployment was enabled.

### Production release boundary

The inspected Render Free production service is manually pinned to a GitLab snapshot branch from 2026-11-11, has automatic deployment disabled, and is not linked to this active GitHub repository. No production source switch, deployment, worker activation, database mutation, paid service, credential/permission change or trading action was made. A release requires a separately validated and explicitly approved source/release alignment plan.


---

## Historical Render candidate release-readiness audit — 6 December 2026 (superseded evidence)

This section preserves the read-only Render candidate audit originally proposed in superseded PR #208. It is included for historical context only. It is **not** current Render service/deployment evidence and must not be used to infer which commit is deployed today.

- On 6 December 2026, a read-only audit of Render workspace `My Workspace` recorded candidate service `darkfinmo-entity-core-release-candidate` (`srv-dc9c3grm8hqs738uid6g`) on the Free plan in Singapore, with auto-deploy disabled. The latest live deployment observed at that time was `dep-dcaivu3rjlhs73a647k0`, built from GitLab release branch commit `70586097f286bbab4d778465666eeb2c9a05c265`.
- That deployed GitLab branch contained migrations only through `0017_entity_core_canonical_task_ledger.sql`; later migrations 0018–0022 and several Entity Core, worker, Android and package changes differed from GitHub main at the time of that audit.
- The recorded GitLab pipeline `3160194113` was marked failed, but its start time and job list were unavailable in that audit; no cause was established.
- Render exposed only environment-variable names during that inspection, not values. No managed Postgres instance was listed in that workspace then, so the external Neon project/branch bound to the candidate was not established.
- The audit's release gate was to identify the exact candidate Neon branch, reconcile the GitLab release branch with reviewed GitHub main, and validate code/schema together before candidate deployment. No production or candidate changes were made by that read-only audit.

**Current boundary:** this 6 December snapshot does not establish that the candidate service still exists, that the service ID is unchanged, that auto-deploy remains disabled, or that the recorded deployment is still live. Re-inspect the explicitly confirmed Render workspace and exact service/deploy commit before any current deployment statement. Do not apply migrations, trigger deploys, or change settings as part of a read-only verification.
