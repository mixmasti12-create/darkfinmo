## Verified continuation update — 22 December 2026 (current GitHub main and production)

**Current GitHub main:** `a22e8911627057935dd21edda6ed9556fef1dbbc` (PR #779 documentation reconciliation). This supersedes the older `8df4bc8...` checkpoint below.

**Current-main verification:** DarkFinMo CI [50808867465](https://github.com/mixmasti12-create/darkfinmo/actions/runs/50808867465) — passed; GitLab backup mirror [50808867556](https://github.com/mixmasti12-create/darkfinmo/actions/runs/50808867556) — passed; CircleCI `ci/circleci: verify` — passed.

**Production:** Render service `darkfinmo-production` (`srv-dc4l60e1egvs738s0r2g`) is configured for GitHub `main`. Deployment `dep-dckiepgu01pc73fd1n30` is `live` on the exact current-main SHA `a22e8911627057935dd21edda6ed9556fef1dbbc`. Production URL: https://darkfinmo-production.onrender.com.

### Current open scheduler work

- **PR #769 — S4 recovery and observability:** current head `babdbe9e985827ef8709f3c6f55f3f0a476b9358`, based on current main `a22e891...`, zero commits behind; diff is limited to four files (package test registration, recovery/observation module, declarations and tests). Exact-head push and PR DarkFinMo CI, browser smoke, Android Companion and CircleCI all passed (push runs [50809185698](https://github.com/mixmasti12-create/darkfinmo/actions/runs/50809185698), [50809185764](https://github.com/mixmasti12-create/darkfinmo/actions/runs/50809185764); PR runs [50809195583](https://github.com/mixmasti12-create/darkfinmo/actions/runs/50809195583), [50809195708](https://github.com/mixmasti12-create/darkfinmo/actions/runs/50809195708), [50809195533](https://github.com/mixmasti12-create/darkfinmo/actions/runs/50809195533)). No review submissions, inline review comments or requested reviewers are recorded. **Do not self-approve or merge; independent review remains a merge gate.** The module is read-only and does not persist telemetry or execute recovery.
- **PR #780 — S3 Linux OS sandbox:** current head `26cfd8e66e055a45b874bf4cc0a6cf4671c6dbda`, based on current main, remains a draft. Its exact-head sandbox qualification, DarkFinMo CI, browser smoke, Android Companion and CircleCI checks passed (push runs [50818860573](https://github.com/mixmasti12-create/darkfinmo/actions/runs/50818860573), [50818860607](https://github.com/mixmasti12-create/darkfinmo/actions/runs/50818860607); PR runs [50818872479](https://github.com/mixmasti12-create/darkfinmo/actions/runs/50818872479), [50818872615](https://github.com/mixmasti12-create/darkfinmo/actions/runs/50818872615), [50818872692](https://github.com/mixmasti12-create/darkfinmo/actions/runs/50818872692), [50818872488](https://github.com/mixmasti12-create/darkfinmo/actions/runs/50818872488)). It remains a sandbox primitive, not a production worker or scheduler integration. Acceptance still open: hard cgroup memory/PID enforcement and fault injection, seccomp syscall filtering, artifact-export integrity, deadline-to-wall-time coupling, production-host qualification and runtime/evidence-store integration. Do not commission or enable it in production.

### Execution gates that remain open

- S2 still lacks a production durable scheduler database adapter, migration and database-conformance proof.
- S3 remains incomplete until the OS isolation, resource, artifact-integrity and runtime-integration requirements above are independently verified.
- S4 remains unmerged pending independent review, even though current exact-head automation is green.
- S5 independent security/governance review and S6 separate owner commissioning remain mandatory. No scheduler worker, queue poller, timer, durable recovery executor or recurring schedule is enabled by these PRs.
- The GitHub branch-protection endpoint returned HTTP 403 to the available GitHub connection during this verification. Current protection settings therefore remain unverified; do not repeat older branch-protection claims as current evidence.

This update records source-verified state as of 22 December 2026. Older dated checkpoints below are retained as history and must not override this block.

---

# DarkFinmo source recovery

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
