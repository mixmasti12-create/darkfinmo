# DarkFinmo source recovery

## Current safe-backup route

DarkFinmo includes a protected source archive route on both current Render services. Both are now configured from the dedicated repository:

- Established preview: https://darkfinmo-preview.onrender.com
- Validation service: https://darkfinmo-isolated-validation.onrender.com
- Settings page: open **Source-code recovery**, paste the recovery token supplied to the owner, then download the `.tar.gz` archive.
- Endpoint: `GET /api/v1/recovery/source.tar.gz` with `Authorization: Bearer <token>`.
- Render environment variable: `DARKFINMO_SOURCE_BACKUP_TOKEN` (configured on both services; the value is intentionally not stored in this repository).

The route archives only the running application's source tree. Both current services use the isolated repository, so the archive is the repository root. It excludes Git metadata, `node_modules`, and `.env*` files. It does not include Render environment values or any API keys. Save the downloaded file outside Render and GitLab—for example, into Google Drive and an offline copy. Keep the recovery token in a password manager, separately from the archive. Never put that token in a URL, issue, or source commit.

The browser recovery control now downloads both the `.tar.gz` archive and a sibling `.tar.gz.sha256` checksum file when Web Crypto is available. Keep both files together. On Linux or Android Termux, verify with `sha256sum -c darkfinmo-source-backup-YYYY-MM-DD.tar.gz.sha256`; on macOS, use `shasum -a 256 -c darkfinmo-source-backup-YYYY-MM-DD.tar.gz.sha256`. Replace the date with the actual filename. A match confirms the downloaded bytes match the generated checksum; it does not prove the archive restores successfully.

The archive contains the working source and tests but not the full commit history. Download a fresh archive after every significant release.

### Clean restore verification

After saving the archive and its sibling `.sha256` file outside GitLab and Render, run this from a Node.js 20+ environment with npm available:

```sh
node scripts/verify-source-backup.mjs ./darkfinmo-source-backup-YYYY-MM-DD.tar.gz
```

The sidecar is expected at the archive filename plus `.sha256`. The verifier checks the SHA-256 format and digest, validates the gzip/TAR headers and entry paths, refuses symlinks and unsupported TAR types, rejects `.git`, `node_modules`, and `.env*` paths, confirms the application source files exist, extracts to a temporary directory, runs `npm test` there, and removes the extracted temporary files afterwards. It supports both the current repository-root archive and the legacy `darkfinmo-web/` layout. Do not use this on an archive from an unknown source: a checksum sidecar verifies byte integrity but does not authenticate the publisher. A successful verifier run against a real saved archive is the restore proof; tests on synthetic fixtures alone are not.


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
