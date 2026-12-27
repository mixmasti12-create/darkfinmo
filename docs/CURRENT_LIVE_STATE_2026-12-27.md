# Current live state — 27 December 2026

This is the current source-of-truth overlay for the existing DarkFinMo repository. It supersedes older "current" main, deployment, PR-head, dependency and release-status statements in the historical checkpoint sections of this document set. Historical entries are retained as audit history, not current state.

## Repository and deployment

- Repository: `mixmasti12-create/darkfinmo`. There is one DarkFinMo website; Entity Core remains its central intelligence and execution surface.
- Verified GitHub `main`: `e3da8a4df2461f1979c34a9898d57d84b0e79244`, merge of PR #812.
- Render production service: `darkfinmo-production` (`srv-dc4l60e1egvs738s0r2g`). The latest deployment record available at this checkpoint is still `dep-dckru6s9v7es739ju7n0` on the older `d7557d94d38cdb83fda96f6808a91577c651ee77` commit. The service is configured for `main` auto-deploy after checks pass; no deployment of `e3da8a4` is verified here. Do not describe the recent merges as live in production until Render reports the exact current SHA as live and an external smoke check succeeds.
- On `e3da8a4`, GitHub Actions DarkFinMo CI run `52037516614` and Entity Core real-source/Evolution qualification `52037516654` were in progress at the last check. GitLab backup mirror `52037516631` had passed; CircleCI `ci/circleci: verify` had passed. A cancelled predecessor run is not a pass.
- No production Neon migration, storage credential binding, scheduler worker, poller, recurring timer, recovery executor, paid model fallback or real-money execution was activated.

## Merged and validated changes

| PR | Merge commit | Integrated change |
| --- | --- | --- |
| #798 | `c444ac1e7c6979903967a669c0dd420f7df850e0` | Isolated the Agent OS artifact publisher: PR validation is read-only; publishing is limited to successful pushes to `main`. |
| #799 | `78121227f29ac1941f7a24c4af6182ebfda2e71a` | Added lexical query-relevance screening, bounded parallel page retrieval, explicit warnings for withheld or snippet-only leads, and cancellation-safe research response parsing. |
| #809 | `416f00699dfcce3d7fc7bf41e4ad6f8584f049d5` | Added owner-visible Stop controls to the standalone Free Web Research and page-import flows, with request-identity guards against late responses. |
| #812 | `e3da8a4df2461f1979c34a9898d57d84b0e79244` | Propagated browser disconnect cancellation through public search adapters, news RSS fallback, page recovery, DNS resolution and pinned HTTPS reads. |

These PRs passed their exact-head PR CI and CircleCI before merge. #798 also passed its push validation and dedicated device-capability qualification; #812 was validated on its exact current PR head after being retargeted to `main`. Their merges do not by themselves prove production deployment.

## Current open work and release gates

- **#816 — failed search-body provenance:** follows #812. Rebase/retarget onto current `main`, verify the exact current head and full browser CI, then merge when clean. The intended result is a useful same-turn chat explanation for structured search failures, including code, sanitized server message, fallback guidance and explicit evidence status.
- **#813 — device-profiler API fault isolation:** current head `af610f6e193f45505ef5d3db4accde549a094d46`; its PR DarkFinMo CI, dedicated Chromium device-capability qualification and CircleCI passed. It was still a draft at the last metadata check and its branch base predates the latest search merges; refresh/revalidate before merge.
- **#814 — specialist account-switch acceptance:** current head `aef243426ced08f5b392faf00fc95271f7d9b88b`; its PR DarkFinMo CI, dedicated Chromium account-switch qualification and CircleCI passed. It tests that a stale account-A result cannot gain an attachable receipt or enter Commander/Risk/private workspace after a switch to account B. Refresh/revalidate its base before merge.
- **#800 — browser model-load and inference cancellation:** current head `c261d40938c4a4f019c4fcd570477d3bcde99bd0`; previous exact-head CI and CircleCI passed, but the PR is not mergeable against the current mainline after overlapping changes to `package.json` and `src/entity-core-chat.tsx`. Reconcile the conflicts, rerun all checks, and preserve the explicit fact that WebLLM is shared with Browser Agent OS.
- **#801 — durable PostgreSQL scheduler adapter:** current head `1de3968485dddd4c904c881e93918cf5fff8f57d`; previous exact-head DarkFinMo CI, PostgreSQL 18 conformance and CircleCI passed, but the PR is not mergeable against the current mainline and needs a clean rebase/refresh. Disposable PostgreSQL conformance is not production Neon acceptance. The isolated Neon role/login rehearsal, trusted server-authenticated worker principal and security checks remain gates. Never apply migration 0024 to production or activate workers/pollers/timers as part of this PR.
- **#808 — master execution plan and checkpoint reconciliation:** documentation-only; its head `5a6afb869ece0bbe9f4993288d7645fdb8eeda9f` passed its earlier PR CI and CircleCI, but its historical overlays contain stale baseline and PR states. This current-live overlay must itself pass exact-head checks before the documentation branch is merged.

The owner has authorized merging DarkFinMo PRs without a separate human approval when the exact current head has all required checks passing and the PR is cleanly mergeable. This does not relax source review, security boundaries, exact-head validation, scope verification or production commissioning gates. Do not merge failed, cancelled, stale or unverified heads.

## Product sequence and invariants

- Finish existing P0–P10 work and acceptance before P11 backend Model Centre implementation or P12 model-provider cutover.
- Preserve the six permanent employees: Commander, Data Scout, Quant Strategist, Risk Auditor, UX Intelligence and Evolution Agent. Evolution remains governed/advisory until explicit permission and measured evaluation gates are met.
- Keep one DarkFinMo website and one Entity Core command/intelligence surface. Preserve the lifecycle: message → task → plan → permission check → execution → evidence → verification → final answer.
- Research answers must appear in the originating chat turn and include sources, retrieval timestamps, limitations and evidence status. Search snippets and page excerpts are leads, not proof of claim truth.
- Keep local/free-first behavior, no silent paid/cloud fallback, no real-money trading, least-privilege tools and owner-governed memory. Do not make the backend-first Model Centre work the first priority.

## Next verification sequence

1. Finish #816's rebase and exact-head checks, then merge if all required checks pass.
2. Refresh/revalidate #813 and #814 on current `main`; merge only after their full and dedicated Chromium checks pass.
3. Resolve #800's shared-file conflicts and rerun its load/inference cancellation suite.
4. Refresh #801's scheduler branch without changing production Neon or activating a worker; keep isolated role/authentication and trusted-principal gates explicit.
5. Reconcile the documentation set around this current state, rerun the exact-head pipeline, and verify Render's deployed SHA and a real external smoke test.
