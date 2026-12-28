## Authoritative live-state pointer — 28 December 2026

The latest verified GitHub main SHA, merged work, exact-head CI results, Render production deployment, public-research quality findings, active pull requests, and production boundaries are recorded in [docs/CURRENT_LIVE_STATE_2026-12-28.md](docs/CURRENT_LIVE_STATE_2026-12-28.md). This snapshot supersedes earlier statements below that describe a then-current main SHA, PR status, workflow state, or Render deployment. Keep earlier dated records as historical evidence; re-query GitHub and Render before later merge, release, or commissioning decisions.

## Verified continuation update — 22 December 2026 (latest live state; supersedes older snapshots)


## Latest source-verified continuation — 22 December 2026

This update supersedes earlier “current” PR-head and CI references below. Older entries remain historical evidence.

- **Main and production:** GitHub `main` is `d7557d94d38cdb83fda96f6808a91577c651ee77`; comparing this SHA with `main` returns identical (zero ahead/behind). Render `darkfinmo-production` is live on the same SHA in deployment `dep-dckru6s9v7es739ju7n0`. Main DarkFinMo CI `50931125024`, GitLab backup mirror `50931125050`, and CircleCI `ci/circleci: verify` passed.
- **#787 — publisher isolation:** the last code-bearing head before this documentation refresh was `82362dc0340740ccd21deabf6727c587d098eeb9`, based directly on main `d7557d94d38cdb83fda96f6808a91577c651ee77`. Push CI `50992785017`, PR CI `50992792716`, and CircleCI passed on that code head. Its PR bundle-validation job was read-only and passed; the publisher job was skipped. Subsequent commits on this PR branch refresh documentation only; they do not change application or workflow code. Re-read the live PR head and its own push/PR/CircleCI results before treating the documentation-refresh tip as validated. Review submissions and inline review threads were zero at the latest review check. The old write-capable PR publisher remains on main until this fix is independently reviewed and merged.
- **#794 — owner-visible stop for browser-local model loading:** exact head `3d8a69d2fcb85934ac5610c983d6ccf83da9eea2`, based on #787 code head `82362dc0340740ccd21deabf6727c587d098eeb9`. Push CI `50995041507`, PR CI `50995048219` (including full browser regression), and CircleCI passed. No independent review or owner browser acceptance is recorded.
- **#797 — public-search relevance guard:** exact head `2b7394b0683c51889bef05f692b0a8dce1e65de2`, based on #787 code head `82362dc0340740ccd21deabf6727c587d098eeb9`. Push CI `50994206251`, PR CI `50994213736`, and CircleCI passed. The filter is lexical relevance screening and warning propagation, not semantic verification, source authenticity or proof of claim truth. No independent review is recorded.
- **Required sequence:** #794 and #797 are stacked on #787. After #787 is independently reviewed and merged, rebase both dependents onto current main and rerun their exact-head checks; do not treat the current stacked-branch checks as post-merge validation. Do not merge solely because CI is green.
- **Production boundary:** no feature PR has been deployed by this update. No production Neon migration, storage binding, worker, poller, recurring timer, recovery execution, credential/permission change or autonomy-level change was made.
### Current live delta — 22 December 2026

This source check supersedes older queue and Render-read statements below.

- **GitHub main and Render:** main remains `d7557d94d38cdb83fda96f6808a91577c651ee77`. Render service `darkfinmo-production` (`srv-dc4l60e1egvs738s0r2g`) was freshly read and remains live at `https://darkfinmo-production.onrender.com`; deployment `dep-dckru6s9v7es739ju7n0` is live on that exact main SHA. Service configuration remains Free / Singapore / one instance / main auto-deploy with checks-pass trigger. Main branch API reports `protected=false`. No feature PR is deployed.
- **#787 — CI publisher isolation:** current head `5e5ce57a18ca43259c1b6698c9ab26cb5e11f42b`. Push general CI `50991847020` passed; PR general CI job `157424044175` passed; the PR-only isolated bundle validation job `157425649671` was still running at this check. The write-capable publisher is skipped for PR events. The main branch retains the old publisher behavior until #787 is independently reviewed and merged.
- **#797 — search relevance:** base refreshed to the current #787 head above. Current head `a022fb9fb3a7f3723418269d35ccc8d50003e58a` adds a half-query coverage threshold regression; push CI `50992121300` was running at this check. Earlier head `e3980b70c7d1f516e48cac578e15d314744b3456` passed push and PR CI but is superseded. The filter is lexical relevance screening, not semantic/truth verification.
- **#784 — durable PostgreSQL scheduler S2:** exact head `95fd9b3cd300fedb60afca65c88c683ce3dda5c4`; push/PR general suites and PostgreSQL 18 disposable conformance passed. This does not establish production Neon compatibility or authorize a migration.
- **#795 — durable S4 recovery assessment:** exact head `3328ec2a622a2cd41d8cd43d68cced9dbadda834`; push/PR general CI and PostgreSQL 18 conformance passed. Recovery assessment uses owner-scoped bounded reads in database-enforced SERIALIZABLE READ ONLY transactions; it performs no recovery mutation.
- **#796 — persisted independent Risk Auditor provenance:** exact head `6ae021c5ebdbed91d9368a91b598337afb780753`; push/PR general CI, PostgreSQL 18 conformance and authenticated workspace/browser checks passed. The earlier head's missing top-level `controlEpoch` projection was corrected.
- **Other open work:** #786 (Neon Object Storage adapter), #789 (bounded public page retrieval), #790 (task-driven model inference cancellation), #794 (owner-visible model-load stop) and draft #780 (Linux scheduler sandbox) passed their recorded exact-head test/qualification suites. #780 is not Render-host qualified; #786 still lacks private-bucket policy attestation and transaction binding.
- **Queue cleanup:** #785, #788, #769, #791, #792 and #793 are closed without merge. The active implementation PRs are #787, #797, #796, #795, #794, #784, #790, #780, #789 and #786.
- **Governance:** no active PR has a submitted independent review. Green CI is not review approval. No branch protection is enforced on main per the branch API result. Do not merge or deploy without the independent governance and owner gates.
- **Production boundary:** no production Neon migration, private artifact bucket binding, worker, queue poller, recurring timer, recovery execution, real-money/paper trading, or L3/L4 autonomy was activated. Owner authority remains unchanged.

**Repository:** `mixmasti12-create/darkfinmo`  
**Verified GitHub main:** `d7557d94d38cdb83fda96f6808a91577c651ee77`.  
**Verified Render production:** `darkfinmo-production` (`srv-dc4l60e1egvs738s0r2g`) is live on that exact SHA; deployment `dep-dckru6s9v7es739ju7n0`. The service remains on the existing Free Singapore, single-instance, `main` auto-deploy configuration.  
**Main checks:** DarkFinMo CI [50931125024](https://github.com/mixmasti12-create/darkfinmo/actions/runs/50931125024), GitLab backup mirror [50931125050](https://github.com/mixmasti12-create/darkfinmo/actions/runs/50931125050), and CircleCI `ci/circleci: verify` passed for the observed mainline state. The repository rulesets query returned no rulesets; the connected GitHub integration was denied access to the branch-protection endpoint (HTTP 403), so classic branch protection and required-check/review enforcement remain unverified.

### Current open pull requests and exact-head state

### Live queue delta — 22 December 2026 (latest exact-head audit)

This is the current operational snapshot. Older exact-head IDs and states below are historical.

- **GitHub main:** `d7557d94d38cdb83fda96f6808a91577c651ee77`; main DarkFinMo CI `50931125024`, GitLab mirror `50931125050` and CircleCI passed. Main has not advanced during this audit.
- **Render production:** the last verified deployment was `dep-dckru6s9v7es739ju7n0`, live on the same main SHA. A fresh Render read was not possible in this session: no workspace is selected; the account exposes a workspace named `My Workspace`, and owner selection is required before service/deploy reads. No claim is made that a new deployment occurred.
- **#787 — publisher isolation and checkpoint reconciliation:** the prior exact head `f74fced3de527fc887281a94895e46a261e19b26` passed push CI `50989424391` and PR CI `50989431786`, including read-only PR bundle validation; the write-capable publisher was skipped on both non-main events. This checkpoint refresh advances the #787 branch again, so the new commit requires fresh exact-head push/PR validation before merge. The old main workflow remains active until #787 is independently reviewed and merged.
- **#794 — cancellable browser-local model loading:** head `cb8350c57304c4b431c2adc0b673f0a722dcc22c`; push/PR CI `50988541230` / `50988545195` passed full validation, including browser regression. Adds an owner-visible stop action to Entity Core chat and Mission Control. Cancellation stops the shared WebLLM loading worker while preserving verified cached artifacts. Owner acceptance and independent review are still outstanding; it remains unmerged and undeployed.
- **#784 — PostgreSQL durable scheduler parent (S2):** head `95fd9b3cd300fedb60afca65c88c683ce3dda5c4`; exact-head push runs `50988330211`, `50988330222`, `50988330186` and PR runs `50988333877`, `50988333885` passed. Disposable PostgreSQL 18 conformance passed. This does not establish current-production Neon acceptance or authorize a migration.
- **#795 — PostgreSQL-backed S4 recovery assessment:** head `3328ec2a622a2cd41d8cd43d68cced9dbadda834`; push CI `50988565321`, PR CI `50988638105` and PostgreSQL 18 PR conformance `50988638239` passed. The read path is owner-scoped, bounded and database-enforced `SERIALIZABLE READ ONLY`; it performs no recovery mutation or telemetry write. It is the retained successor for #769's simulator-only recovery primitives.
- **#796 — persisted independent Risk Auditor provenance:** rebased successor to #791, head `6ae021c5ebdbed91d9368a91b598337afb780753`, based on #784. The first PostgreSQL run on the previous head failed because rebase removed the normalized record's top-level `controlEpoch` projection; the projection is restored. Latest push general CI `50990244627`, push browser acceptance `50990244584`, PR general CI `50990253406` and PostgreSQL 18 PR conformance `50990253359` all passed. This remains proposed code, not production Neon acceptance or a commissioned worker.
- **#790 — stop local model inference on task cancellation:** head `9825b7d7ce7e16f4093a8b20df49597093e33288`; push/PR CI `50987488834` / `50987498034` passed.
- **#797 — public-search relevance guard (rebased successor to #792):** head `e3980b70c7d1f516e48cac578e15d314744b3456`; exact-head push/PR CI `50990530962` / `50990554185` passed. It retains lexical query-term coverage filtering and visible warnings, based on the CI-safe #787 branch; not semantic or factual verification.
- **#789 — bounded public-page retrieval:** head `012bb2b9f812f5dc7320481883eb6fc03c2954ab`; push CI `50983249246`, PR CI `50983255580`, browser smoke `50983255522`, real-source/Evolution `50983255527`, signed-in owner acceptance `50983255601` and Android Companion `50983255541` passed.
- **#780 — Linux scheduler sandbox:** head `386c86bed3dcacd4960db29e7ef48df371d28b6e`; exact Linux qualification, CI, browser and Android checks passed. It remains draft and GitHub-hosted Ubuntu qualification is not Render-host qualification.
- **#786 — verified Neon artifact-storage adapter:** head `6fee9ee90241c30d5492a2100317316dae479448`; push/PR CI, browser and Android checks passed. Production private-bucket attestation and canonical-ledger transaction binding remain open.
- **#788 — documentation-only execution-plan reconciliation:** closed without merge on 22 December 2026 after its scope was absorbed into #787's checkpoint refresh; no separate documentation merge is required.
- **Closed/superseded:** #769 was closed as its pure S4 recovery/observability source and tests were carried into #795; #791 was closed in favour of rebased successor #796; #793 was closed as an exact duplicate of #795; #792 was closed in favour of rebased search successor #797; #788 was closed as superseded documentation-only work. These were not merged.
- **Governance and dependencies:** the 10 active implementation PRs are #787, #797, #796, #795, #794, #784, #790, #780, #789 and #786. The focal PRs #787, #794, #795 and #796 have no submitted reviews. Passing CI is not independent approval. The connected GitHub integration returned HTTP 403 for classic branch-protection inspection; the rulesets list was empty, so protection and required-check enforcement remain unverified.
- **Production/activation boundary:** no production Neon migration, production artifact bucket binding, queue poller, scheduler worker, recurring timer, recovery execution, real-money or paper trading, or L3/L4 autonomy is active. The owner remains the final authority.

### Historical PR-detail snapshots (superseded by the live queue delta above; retained for audit history).

- **#789 — bounded public research-page fanout**, head `bbda295d811daa3a35f6b1c60d7032c5f3f08f92`: exact-head DarkFinMo CI, browser/workspace/account smoke, signed-in owner-review acceptance, and real-source/Evolution qualification passed. It bounds parallel public source-page reads and preserves result ordering/cancellation. It remains unreviewed and unmerged.
- **#784 — PostgreSQL durable scheduler adapter**, head `1d808d97efdb771a35d4177f814e41c7682020a4`: exact-head push and PR DarkFinMo CI, PostgreSQL 18 disposable conformance, browser/workspace/account smoke, Android Companion, and CircleCI passed. This continuation added a prohibition on Risk Auditor reviewing its own assigned task in the shared envelope validator, persisted completion check, migration constraint, and regression test. The caller-supplied Risk receipt is still not authenticated against a persisted canonical Risk verification record. The isolated PostgreSQL conformance and older Neon branch rehearsal do not establish current-production Neon compatibility. No production migration or scheduler activation is authorized.
- **#786 — Neon Object Storage artifact adapter**, exact head `6fee9ee90241c30d5492a2100317316dae479448`: in addition to read-back MIME/hash/byte checks and abort-driven stream cancellation, the current head checks Web Stream and async-iterator chunk sizes before making an additional Buffer copy; oversized chunks are cancelled and rejected, with regression tests for both stream APIs. Exact-head push DarkFinMo CI [50973519596](https://github.com/mixmasti12-create/darkfinmo/actions/runs/50973519596), PR DarkFinMo CI [50973527723](https://github.com/mixmasti12-create/darkfinmo/actions/runs/50973527723), browser/workspace/account smoke [50973527707](https://github.com/mixmasti12-create/darkfinmo/actions/runs/50973527707), Android Companion [50973527643](https://github.com/mixmasti12-create/darkfinmo/actions/runs/50973527643), and CircleCI `ci/circleci: verify` all passed on this exact head. The code remains a storage adapter proposal: PostgreSQL transaction binding, actual private-bucket policy attestation, credentials, and production commissioning remain separate gates.
- **#787 — main-only Agent OS artifact publisher + checkpoint reconciliation**, current head `d7d3042e5482e32cf4a2375ce2a5023c55a4855b`: push DarkFinMo CI [50974230339](https://github.com/mixmasti12-create/darkfinmo/actions/runs/50974230339) and PR DarkFinMo CI [50974236078](https://github.com/mixmasti12-create/darkfinmo/actions/runs/50974236078) are in progress; CircleCI is pending. Its prior head passed both CI paths and CircleCI, and the PR run completed read-only bundle validation with the publisher job skipped. On this branch, pull-request bundle validation is read-only; publication is isolated to a successful push to `main`. This is the preferred single publisher-fix candidate because it also reconciles checkpoints. Independent review and merge are still outstanding.
- **#785 — duplicate main-only publisher fix**, head `8aa6dff5508bd5c5989dc696f3f14cdbbd1cd186`: duplicates the workflow correction in #787. Merge only one copy; prefer #787 after independent review.
- **#788 — execution-plan documentation reconciliation**, head `d073d53cf15643edb2b32c0195ca64f23a4bb347`: documentation-only and overlaps the checkpoint updates in #787. Reconcile content rather than introducing competing “current” snapshots.
- **#769 — S4 recovery/observability primitives**, head `6b8a363f7a9b8fc09d75e1f2938462f81116069f`: exact-head DarkFinMo CI, browser smoke, Android Companion and CircleCI passed. The work remains read-only assessment/projection; it does not persist operational telemetry or execute recovery.
- **#780 — Linux scheduler OS sandbox**, head `386c86bed3dcacd4960db29e7ef48df371d28b6e`: exact-head Linux qualification, DarkFinMo CI, browser smoke, Android Companion and CircleCI passed. It remains draft and uncommissioned. GitHub-runner cgroup/Bubblewrap/seccomp tests do not qualify the Render production host; seccomp is a denylist hardening layer, not a complete syscall allowlist or VM boundary.

### Current acceptance and production boundaries

1. **Publisher dependency:** the main branch still has the older PR-triggered publisher workflow. Until the reviewed #787 correction lands, PR workflows based on the old main workflow can still write synthetic merge artifacts to the shared Agent OS artifact branch. The latest #786 PR run changed its manifest source to `d907a21ea25b2891ae484759dcd5be0b47e63f28`, a synthetic merge of #786 head `6fee9ee90241c30d5492a2100317316dae479448` into main `d7557d94d38cdb83fda96f6808a91577c651ee77`. This is an artifact-branch mutation, not a Render deploy, production-code merge, Neon migration or worker activation. Do not merge #785 and #787 together; revalidate dependent PRs after the selected fix reaches main.
2. **S2 durable scheduling:** #784 is a disposable-PostgreSQL-tested adapter proposal, not production Neon acceptance. Risk receipt provenance must be tied to a trusted, persisted independent verification before database binding or execution commissioning.
3. **S3 isolation and artifacts:** #780 is not production-host qualified. #786 needs transactional ledger binding and verified private-bucket configuration; the adapter alone does not provision or attest a bucket.
4. **S4 recovery:** current recovery/observability work is read-only. Durable telemetry and adapter-backed recovery execution are not enabled.
5. **Governance and autonomy:** no independent PR review is recorded; branch-protection and required-check enforcement could not be verified. No production migration, worker registration, queue poller, recurring timer/schedule, or autonomous background execution was activated. Owner authority and the final sign-in/commissioning gate remain unchanged. Evolution remains advisory and owner-triggered.
6. **Trading boundary:** no real-money execution, broker routing, or paper-trading capability is being commissioned.

**No Render production setting, production Neon schema, credential, worker, schedule, or owner-authority setting was changed in this continuation.**

---

## Earlier 22 December 2026 checkpoint (superseded by the verified continuation update above)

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


## Verified continuation update — 22 December 2026 (live main, production and scheduler PRs)

This section supersedes the older scheduler and deployment snapshots recorded earlier in this file. Re-query GitHub, GitHub Actions, CircleCI and Render before any future merge or release claim.

**Repository:** `mixmasti12-create/darkfinmo`  
**GitHub main:** `d7557d94d38cdb83fda96f6808a91577c651ee77`  
**Production:** Render service `darkfinmo-production` (`srv-dc4l60e1egvs738s0r2g`) is live at `https://darkfinmo-production.onrender.com` on the exact main SHA above, deployment `dep-dckru6s9v7es739ju7n0`. The existing free Singapore service tracks `main`; no production setting or manual deploy was changed in this continuation.

### Current scheduler and evidence PRs

All five feature PRs below are open and unmerged, and all use base SHA `d7557d94d38cdb83fda96f6808a91577c651ee77`. None has a submitted independent review in the latest review query. No PR is authorized for merge merely because its CI is green.

- **S2 database adapter — [PR #784](https://github.com/mixmasti12-create/darkfinmo/pull/784)**, head `d65e076eb4202cada26d38403c3ddf88aaa27e34`. Exact-head push and PR DarkFinMo CI, PostgreSQL scheduler conformance, browser smoke, Android Companion and CircleCI passed. It remains an adapter proposal; its migration has not been applied to production.
- **S4 recovery/observability — [PR #769](https://github.com/mixmasti12-create/darkfinmo/pull/769)**, head `6b8a363f7a9b8fc09d75e1f2938462f81116069f`. Exact-head push and PR DarkFinMo CI, browser smoke, Android Companion and CircleCI passed. It remains read-only assessment/projection code; no durable telemetry, queue mutation or recovery executor is enabled.
- **S3 Linux sandbox — [PR #780](https://github.com/mixmasti12-create/darkfinmo/pull/780)**, head `386c86bed3dcacd4960db29e7ef48df371d28b6e`. Exact-head push and PR sandbox qualification, DarkFinMo CI, browser smoke, Android Companion and CircleCI passed. It remains a draft and is not production-host qualified. The seccomp layer is a denylist, not a complete syscall allowlist or VM boundary.
- **CI artifact publisher isolation — [PR #785](https://github.com/mixmasti12-create/darkfinmo/pull/785)**, head `8aa6dff5508bd5c5989dc696f3f14cdbbd1cd186`. Exact-head push/PR DarkFinMo CI and CircleCI passed. PR artifact validation is read-only; publication is isolated to a successful push to `main`.
- **Neon Object Storage artifacts — [PR #786](https://github.com/mixmasti12-create/darkfinmo/pull/786)**, head `932caa45285c7cec95013781a36721e46910fc96`. CircleCI and Android Companion passed on this exact head. Push and PR DarkFinMo CI plus browser smoke were still running at the time of this update; do not count earlier commit results as current-head validation. The adapter uses content-addressed artifact/manifest keys, readback verification and bounded streaming; it does not automatically delete staged objects after ambiguous failures. Any future orphan cleanup must first prove absence of a canonical PostgreSQL reference and apply a conservative grace period. No independent review is recorded.


### CI artifact publisher containment — 22 December 2026

An audit of the prior `.github/workflows/ci.yml` found that the Agent OS worker bundle job ran on pull requests targeting `main` with `contents: write` and force-pushed `automation/agent-os-worker-build`. This was a CI artifact-branch side effect, not a production deployment.

Observed run evidence:
- PR #786's synthetic merge commit `ee850e9d5560c0ec4e286647aa6842decd1b7d36` caused a force update from artifact-branch head `0f2dc81c…` to `863b1afe`.
- The initial PR #787 run used synthetic merge commit `be609b619e34c4a97b91a38eeccb87604f8d1bd7` and force-updated the branch again, from `863b1afe` to `273e24fb`. Its manifest records `be609b619e34c4a97b91a38eeccb87604f8d1bd7` and the ZIP checksum is `ba147454a9f96a12f9e28fac76b24e0c776fb33813c2ca0bd6c0a9e3eacc90e4`. PR #787's changed application code is none; that bundle was built from the current-main worker sources, but its provenance is a synthetic PR merge commit rather than a main push.
- No worker was deployed or activated by these jobs, and no Render or Neon production state was changed.

The tested workflow correction (currently proposed by PR #785 and copied into PR #787 to protect its own checks) makes the PR bundle validation job read-only and separates publication into a job guarded by `push` to `refs/heads/main`. The main-push publisher consumes the same-run artifact built from that exact main SHA. The PR #787 branch now contains this correction; fresh exact-head checks must pass before it can be accepted.

**Review/merge dependency:** PRs #785 and #787 contain the same `.github/workflows/ci.yml` isolation change. Review and merge one copy only; do not merge both. Until the main-only isolation change is on `main`, any pull-request workflow using the old main version can rewrite the artifact branch. PR #786 must be rebased onto the corrected main and revalidated after the publisher fix lands.

### Production database and storage boundary

Production Neon project `summer-thunder-19070390` uses branch `br-withered-dust-big1cizz`. The production branch has no scheduler-specific migration from PR #784 applied. The prior read-only production catalog inspection did not find the durable scheduler control/event/checkpoint schema or server-side scheduler transaction boundary needed to claim S2 production acceptance.

Neon Object Storage is enabled for the production branch in `ap-southeast-1`, but the latest recorded inspection found zero buckets. No bucket was provisioned, no object was uploaded, and no storage credential was created, rotated or disclosed. Do not use the 10 December rehearsal branch as current production-schema proof; a fresh Neon clone was previously blocked by the free-tier branch cap. Do not delete, repurpose or mutate a production/rehearsal branch to work around that cap.

### Next dependency-ready sequence

1. Finish PR #786 exact-head CI/browser validation and obtain independent reviews of the open PRs; keep all unreviewed PRs unmerged.
2. Secure a genuinely isolated database validation environment before applying or testing the S2 migration and transaction adapter.
3. Complete real Neon artifact backend acceptance, canonical PostgreSQL evidence integration, ledger-aware orphan reconciliation and production-host S3 sandbox qualification.
4. Integrate S4 recovery/observability with the durable adapter and fault-inject cancellation, stale lease, duplicate delivery, pause/stop, crash and restore paths.
5. Keep production worker/scheduler activation, recurring work, L3/L4 autonomy and owner sign-in/verification commissioning disabled until all prior review and acceptance gates are met.

**Production boundary:** no production deploy, migration, database write, bucket provisioning, credential change, scheduler/worker/poller/timer activation or autonomy-level increase was performed in this continuation.


### Follow-up verification — 22 December 2026

This audit supersedes the artifact-manifest "latest" claim above; the earlier manifest SHAs remain chronological evidence, not the present artifact state.

- GitHub `main` remains `d7557d94d38cdb83fda96f6808a91577c651ee77`. The connected integration could not access the branch-protection endpoint (HTTP 403); the repository rulesets endpoint returned an empty list. This does not establish whether classic branch protection or required checks/reviews are configured; those settings remain unverified. The exact-main DarkFinMo CI run `50931125024` and CircleCI `ci/circleci: verify` are successful, but their success is not a merge gate.
- Render production `darkfinmo-production` remains live on that exact main SHA, deployment `dep-dckru6s9v7es739ju7n0`. No production deployment or configuration change occurred during this follow-up.
- The current `main` workflow still contains the legacy PR-triggered worker publisher with `contents: write`; the isolation correction is not yet on `main`.
- After the checkpoint above was drafted, PR #789's old-workflow publisher run `50967855767` wrote synthetic merge source `5c48b47e3a8d6a89efa8750f55806dac5e2ad527`. PR #784's publisher run `50968141445` then overwrote the shared artifact manifest; the presently fetched `worker-artifacts/manifest.json` records source `e4c18f17eb4d824937bdc1034fafba8cdf69b9db`, a synthetic merge commit of PR #784 head `689f89e7b08bc1a4cd602f4fa0ac2464a11c122a` into main. These were shared build-artifact branch writes only, not Render deployment, Neon mutation or worker activation.
- PR #787's current candidate head is `9d4fef9a9ec2c2bd4e765ddead6911c34d70e31a`. Exact-head PR run `50955033950` passed the full repository/browser suite and read-only Agent OS bundle validation; publisher job `157305175411` was skipped. Exact-head feature-branch push run `50955030676` passed and also skipped the publisher. The PR's submitted review list is empty. This confirms the candidate workflow is safe for PR validation, but it does not fix main until reviewed and merged.
- PRs #785 and #787 still contain the same publisher-isolation change. Prefer #787 as the single candidate because it also carries checkpoint reconciliation; do not merge both copies. The older manifest references above are historical and must not be described as current.
- No independent review is recorded for #787. Keep the candidate unmerged until an independent reviewer evaluates the workflow and checkpoint changes. Do not treat green CI as a substitute for review or for enabling repository branch protection.

**Boundary:** no changes were made to GitHub repository protection/rulesets, Render production, Neon production, credentials, workers, schedules or autonomy settings.


### Parallel exact-head review — 22 December 2026

The following check sweep used the current open PR head SHAs, not earlier superseded commits. Every PR listed below remains open and has no submitted independent GitHub review. Green CI is validation evidence, not merge approval.

| PR | Exact head | Exact-head validation |
|---|---|---|
| #787 publisher isolation + checkpoints | `74c64f2c3bd0f6a4932fe1e2eca5ef6b9f7fb8e2` | Push DarkFinMo CI [50969931837](https://github.com/mixmasti12-create/darkfinmo/actions/runs/50969931837) passed; PR DarkFinMo CI [50969934681](https://github.com/mixmasti12-create/darkfinmo/actions/runs/50969934681) passed; bundle validation passed; PR publisher job skipped; CircleCI passed. |
| #785 duplicate publisher isolation | `8aa6dff5508bd5c5989dc696f3f14cdbbd1cd186` | Push/PR DarkFinMo CI and CircleCI passed. Duplicate of the workflow patch in #787; do not merge both. |
| #786 Neon Object Storage artifact adapter | `932caa45285c7cec95013781a36721e46910fc96` | Push/PR DarkFinMo CI, browser/account-isolation, Android Companion and CircleCI passed. PR run used the old main workflow and its publisher job ran; this occurred before the main-only fix is merged. A review finding was posted: cancellation is checked between streamed chunks but is not guaranteed to interrupt a stalled in-flight body read. Add abort-driven reader cancellation plus deterministic async-iterator/Web-stream cancellation tests before integration. |
| #769 S4 recovery/observability | `6b8a363f7a9b8fc09d75e1f2938462f81116069f` | Push/PR DarkFinMo CI, browser smoke, PR Android Companion and CircleCI passed. Assessment and aggregates remain read-only; no persistence, telemetry pipeline or recovery mutation is enabled. |
| #780 Linux scheduler sandbox | `386c86bed3dcacd4960db29e7ef48df371d28b6e` | Push/PR DarkFinMo CI, dedicated Bubblewrap/cgroup qualification, browser smoke, Android Companion and CircleCI passed. Tests did execute the delegated cgroup/namespace qualification in GitHub Actions. This does not qualify the Render production host; the seccomp policy is a denylist and the module itself documents that this is not a VM boundary. Keep draft and uncommissioned. |
| #784 PostgreSQL scheduler adapter | `689f89e7b08bc1a4cd602f4fa0ac2464a11c122a` | Push/PR DarkFinMo CI, disposable PostgreSQL 18 conformance, browser smoke, Android Companion and CircleCI passed. No current-main isolated Neon clone or production migration acceptance. Risk receipt origin is still not independently authenticated/persisted by the adapter; reject caller-crafted receipts before any integration or commissioning. |
| #789 bounded public research-page fanout | `bbda295d811daa3a35f6b1c60d7032c5f3f08f92` | Push/PR DarkFinMo CI, browser/workspace/account-isolation, signed-in owner-review acceptance, real-source/Evolution qualification and CircleCI passed. Keep unmerged until publisher correction is on main and independent review is obtained. |
| #788 execution-plan documentation reconciliation | `d073d53cf15643edb2b32c0195ca64f23a4bb347` | Push/PR DarkFinMo CI and CircleCI passed. Documentation overlaps the newer checkpoint reconciliation in #787; reconcile rather than publishing conflicting "current" snapshots. |

### Publisher fix — current candidate verification

At #787 head `74c64f2c3bd0f6a4932fe1e2eca5ef6b9f7fb8e2`, both push and PR DarkFinMo CI are green and CircleCI is green. The PR run's full repository/browser job and read-only worker bundle validation passed. The main-only publisher job was skipped for the PR event. The current main workflow remains unchanged until #787 or another reviewed single candidate is merged.

The build-artifact branch still contains the manifest source `e4c18f17eb4d824937bdc1034fafba8cdf69b9db`; it has not been replaced by any of the #787 PR validation runs. Do not describe it as a current-main worker artifact.

### Merge and commissioning gates remain closed

- Main remains `d7557d94d38cdb83fda96f6808a91577c651ee77`. The repository rulesets endpoint returned an empty list, but branch-protection inspection was denied (HTTP 403); main protection and required-check enforcement remain unverified.
- No independent GitHub reviews are recorded for the active PRs.
- No safe PR merge is claimed or performed here. Review/merge #787 as the single publisher correction only after independent review; retire duplicate #785 after the selected correction is landed.
- Rebase/revalidate dependent code PRs after the publisher fix reaches main. Preserve the Risk-receipt provenance gate and isolated current-schema Neon rehearsal requirement.
- Keep Render production, Neon production, workers, recurring schedules, queue pollers, owner sign-in commissioning and L3/L4 autonomy unchanged.

**No production deployment, migration, bucket provisioning, credential change, task execution service activation or owner-authority change was performed during this parallel review.**
