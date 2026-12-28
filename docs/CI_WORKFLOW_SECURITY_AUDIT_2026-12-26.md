> **Historical record — 26 December 2026:** this document preserves the point-in-time security/release evidence from its stated date. It is not current deployment or PR status. Use [the 28 December live-state record](https://github.com/mixmasti12-create/darkfinmo/pull/825) and the [P0–P12 master plan](./DARKFINMO_MASTER_EXECUTION_PLAN_2026-12-28.md) for current status and execution order. The PR #798 publisher-isolation fix is now merged on main.

# GitHub Actions Workflow Security Audit — 26 December 2026

## Scope and method

Read the live `main` workflow directory and all 23 workflow files through the GitHub repository API. Inspected each workflow's event triggers, declared GitHub token permissions, write-capable jobs and shell commands that push repository or mirror refs. Also compared the live main `.github/workflows/ci.yml` against the publisher-safe version on PR #798.

This is a static configuration review. It does not claim a third-party penetration test or independent maintainer approval.

## Finding 1 — legacy main CI still exposes a PR-triggered repository write

Live main is `d7557d94d38cdb83fda96f6808a91577c651ee77`. Its CI workflow blob is `9bcdecec7d9388e6d9e31e2153f0038e319a8c33`.

The workflow has a default `contents: read` permission, but the job-level override `build-agent-os-worker-bundle` grants `contents: write` and runs for either:

- a push to `main`; or
- a `pull_request` event whose base is `main`.

That job checks out the event SHA, creates an Agent OS worker bundle and then force-pushes the generated ZIP, digest and manifest to `automation/agent-os-worker-build`. The same-repository PR path therefore has write authority to a shared repository branch. This is the cause of the previously recorded PR-triggered artifact writes; those write events remain documented for audit. They were not application merges or Render deployments.

The workflow also has a separate `persist-migration-lockfile` job with `contents: write`, but its condition is limited to a `push` on `feat/phase1-react-vite-nav-shell`. It is not triggered by pull-request events and is not the finding above.

## Containment fix — PR #798

PR [#798](https://github.com/mixmasti12-create/darkfinmo/pull/798), head `4129541e57b3b38a7d114922858dcbad8d3ef17c`, contains the publisher-safety correction:

- The bundle build/validation job is `contents: read`.
- The PR path can build and validate the isolated bundle, but cannot upload the main-push artifact or publish the shared artifact ref.
- Upload of the exact-SHA bundle is restricted to a successful push to `main`.
- A separate publisher job with `contents: write` runs only for a successful push event on `main`, downloads the artifact from that same workflow run, checks the bundle exists, then writes the artifact branch.
- The independent validation on PR #798's exact head passed: push run [51003983661](https://github.com/mixmasti12-create/darkfinmo/actions/runs/51003983661), PR run [51004021511](https://github.com/mixmasti12-create/darkfinmo/actions/runs/51004021511), CircleCI successful.

The identical workflow correction is also present in draft PR #808. Reconcile the duplicate before integrating both: merge the reviewed publisher-safety base once, then update #808 against the new main and remove its duplicate workflow delta while retaining the documentation changes. Do not merge the duplicate workflow hunk twice.

## Remaining workflow inventory

The other 22 workflow files read in this audit explicitly declare `contents: read`; no other workflow-level `contents: write` or `pull_request_target` publisher pattern was identified in this scan.

The GitLab backup workflow is a deliberate exception in terms of external side effects: it runs on GitHub `push: main` or manual `workflow_dispatch`, reads its configured `GITLAB_MIRROR_USERNAME` and `GITLAB_MIRROR_TOKEN` secrets, then pushes the GitHub main tree to the separate GitLab `main` remote. It uses a normal, non-force push, checks that the resulting GitLab tree matches the GitHub source SHA, and does not trigger on pull requests. This is an external GitLab mirror operation, not a GitHub PR write permission.

## Repository governance gap

The branch API reports `main.protected=false`; required status-check enforcement is off. This leaves the merge path without repository-enforced independent approval and checks, even though the PR queue's intended release policy requires both. A status-green PR is not enough to satisfy the governance gate.

The GitHub connection used for this audit is authenticated as `mixmasti12-create`, the same identity as the repository owner and PR author. It cannot create an independent review on these PRs. The review records checked for the active release chain were empty. Do not submit a self-review, self-approval or substitute this static audit for an independent reviewer.

## Required close-out actions

1. Have a separate repository collaborator/security reviewer inspect PR #798, including the workflow's branch/event conditions and exact artifact provenance.
2. After approval and exact-head check revalidation, merge #798 first. Confirm main contains the publisher-safe workflow before running any new main-target PR validation.
3. Rebase or retarget dependent PRs to current main, remove duplicate CI workflow changes from #808, and rerun each PR's own CI and CircleCI on the final head.
4. Enable main branch rules that require independent approving review and the selected required status checks, dismiss stale approvals after new commits, and disallow force-pushes/deletion. The current connected GitHub tool surface is read-only for branch-protection/ruleset configuration, so no such setting change was made here.
5. Keep Render production on the current verified main SHA until the release has passed the normal reviewed merge, exact post-merge CI and production deployment checks.

## Documentation-branch validation

The release-gate snapshot was added to PR #808 at head `a9c5f72c091a3dc5fae45e39a6ce516f35d4e5f5`. Its push CI [51958644126](https://github.com/mixmasti12-create/darkfinmo/actions/runs/51958644126), PR CI [51958649748](https://github.com/mixmasti12-create/darkfinmo/actions/runs/51958649748), and CircleCI all passed on that exact head. The present audit document is a subsequent documentation-only commit and requires its own fresh exact-head validation.

No application source, production service, environment variable, production database, model host, worker, scheduler, recurring job or GitLab credential was changed by this audit.
