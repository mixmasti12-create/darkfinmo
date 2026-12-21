# GitHub → GitLab backup mirror

GitHub `main` is the canonical development and production branch. GitLab `main` is the backup copy.

The workflow at `.github/workflows/gitlab-backup-mirror.yml` runs after pushes to GitHub `main` and can also be started manually from GitHub Actions. It:

1. Fetches the latest GitHub `main` and GitLab `main`.
2. Merges the GitHub history into GitLab without force-pushing.
3. Refuses to push if the resulting tracked file tree differs from GitHub `main`.
4. Pushes only to GitLab `main`. It never writes to GitHub.

A GitLab merge commit is expected. The two repositories can therefore have different tip commit SHAs while retaining byte-for-byte identical tracked file contents. This is deliberate: it preserves GitLab's protected branch and avoids force-push permissions.

## Required GitHub Actions secrets

Add these under **GitHub repository → Settings → Secrets and variables → Actions → Repository secrets**:

- `GITLAB_MIRROR_USERNAME`: GitLab username for the account that can push to the protected `main` branch. For the currently connected GitLab account this is `shuyeb328`.
- `GITLAB_MIRROR_TOKEN`: GitLab personal access token with only the `write_repository` scope. Do not paste the token into chat, a commit, or a workflow file.

Create the token in GitLab under **Avatar → Preferences → Access Tokens**. Use a clear name such as `darkfinmo-github-mirror`, grant `write_repository` only, and set an expiry date with a reminder to rotate it. GitLab documents that this scope allows Git-over-HTTPS pull and push, and that a personal access token can authenticate Git over HTTPS. A personal token applies to the repositories the account can access, so keep its scope to `write_repository` and use an account with access limited to the required projects where possible.

GitLab.com project access tokens are limited to Premium and Ultimate. Do not create a broad `api` token for this workflow.

The GitLab identity behind the token must be allowed to push to the protected GitLab `main` branch. Keep force-push disabled. The workflow creates normal merge commits and never force-pushes.

The mirror push uses GitLab's `ci.skip` push option. GitHub's checks remain the CI gate for production; the GitLab backup push does not start a duplicate branch pipeline. This is intentional for a backup-only mirror.

Until both secrets exist, the workflow emits a warning and skips the GitLab push; it does not fail the GitHub CI run or block Render deployment. Once the secrets are saved, the next push to GitHub `main` (or a manual workflow dispatch) activates the mirror.

## Recovery behavior

If the GitLab branch and GitHub branch have no shared Git history, the workflow attempts a normal merge of both histories to create a one-time ancestry bridge. Any merge conflict stops the workflow before push. After a clean merge, it compares the complete tracked file tree against GitHub `main`; it pushes only if every tracked path and file content matches exactly. This allows newly added GitHub files (including the mirror workflow itself) to be introduced while preserving GitLab's prior history, without force-pushing or silently keeping GitLab-only code.

## References

- [GitLab access token scopes](https://docs.gitlab.com/security/tokens/access_token_scopes/)
- [GitLab personal access tokens](https://docs.gitlab.com/user/profile/personal_access_tokens/)
- [GitLab protected branch permissions](https://docs.gitlab.com/user/project/repository/branches/protection_rules/)
