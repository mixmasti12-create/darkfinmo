# DarkFinMo preview backend recovery — 2026-11-26

## Scope

This change repairs the **preview-only** account and workspace backend. It does not enable live market feeds, forecasts, autonomous model training, broker connectivity, or real trading. The DarkFinMo default Neon branch remains archived and unmodified.

## Isolated database branch

A child branch was created from the archived DarkFinMo validation database branch:

- Neon project: `darkfinmo-auth-validation` (`wild-pond-33123863`)
- Branch: `darkfinmo-active-preview-2026-11-26` (`br-sweet-cake-aok1vu6u`)
- Database: `neondb`

The branch inherited the existing database state. No existing user rows or account identities were inspected or altered.

The missing migrations were applied in order on this child branch only:

1. `0002_auth_context_and_research_constraints.sql` — authenticated user context, `current_user_id()`, user ID defaults and owner-scoped policies.
2. `0003_workspace_records.sql` — account-owned dataset and experiment records with RLS and bounded payload size.
3. `0004_trading_intelligence.sql` — paper accounts, simulated orders, strategy runs, alerts and research evidence with owner-scoped RLS.

The source migration had an invalid dollar-quote delimiter around `enforce_trading_paper_order_limits()`. PR [#50](https://github.com/mixmasti12-create/darkfinmo/pull/50) corrected it and added a regression test. The trigger now has a valid `AS $$ ... $$;` body.

## Database verification

A read-only verification query on the isolated branch confirmed:

- `public.current_user_id()` exists.
- `public.workspace_records` exists.
- `public.trading_paper_accounts` and `public.trading_paper_orders` exist.
- `trading_paper_order_limits` trigger exists.
- 26 public-schema RLS policies are present after migration.
- All five Trading Intelligence tables retain `demo_only = true`; orders remain simulated and no live order pathway was added.

The Neon default branch `br-morning-rice-ao0k2ryc` remains archived, and was not migrated or used for writes.

## Preview service connection

Only Render service `darkfinmo-preview` (`srv-db95quuk1f9s73fn31h0`) was updated:

- `VITE_NEON_AUTH_URL` now points at the isolated Neon Auth branch.
- `VITE_NEON_DATA_API_URL` now points at that branch's Data API.
- Neon Auth trusted origins includes `https://darkfinmo-preview.onrender.com`.
- Neon Data API CORS is restricted to `https://darkfinmo-preview.onrender.com`.

The prior React-validation origin remains in the Auth allowlist for its separate validation service. Data API CORS on the preview branch is restricted to the preview origin.

## Build and deployment evidence

- Render deployment: `dep-dc445csipgvc738j7590`, recorded `live` on 2026-11-26.
- Render build ran TypeScript validation, tests, production Vite build, and built-server/API smoke checks.
- Render build log reports **302 tests passed, 0 failed**.
- GitHub PR #50 merged as `bf52c3caa909cc913810c374cdcb2caecea7d7f8`.
- GitHub PR validation: [run 45839920835](https://github.com/mixmasti12-create/darkfinmo/actions/runs/45839920835), completed successfully.

The Render startup log still reports the application as demo mode. The platform's `live` deployment state means the web service started; it does not certify product readiness. Direct public HTTP body verification was not available from the checking environment.

## Real browser acceptance

The real Neon browser workflow `.github/workflows/real-neon-account-e2e.yml` now targets the new isolated preview branch and the current Render deployment. It verifies:

- preview health and Render release identity;
- that the built bundle points at the isolated Neon Auth and Data API hosts, not the archived default branch;
- two synthetic `example.test` sign-ups and sign-ins;
- dataset and experiment save/reload;
- separate owner watchlists and two-user RLS isolation;
- session-loss reconciliation after clearing disposable browser credentials.

**Passed on 2026-11-26:** GitHub Actions run [45842198696](https://github.com/mixmasti12-create/darkfinmo/actions/runs/45842198696) completed successfully against the public preview. The run verified preview health, Render release identity and the isolated Neon Auth/Data API branch, then passed two synthetic sign-ups/sign-ins, private profile creation, dataset and experiment save/reload, separate owner watchlists, two-user RLS isolation, and cold-reload session-loss recovery. After clearing browser Auth cookies and storage, a fresh page boot returned the account UI to **Sign in**, kept the cookie count at zero, and rejected private watchlist loading without authentication.

The two disposable `example.test` accounts created by the passing run were deleted from the isolated preview branch. A read-only cleanup query confirmed zero orphaned workspace records, profiles, watchlist items, paper accounts or paper orders. Earlier failed runs were also cleaned up; no real user accounts were used or altered.

## Explicitly not yet production-ready

- The public finance dashboard still has illustrative/demo instrument prices and local-only paper trading.
- Public Crypto and Alpha Vantage equity displays remain permission-gated; no provider approval or key was enabled here.
- `forecastEngine` remains unconfigured; the app must not present a generated forecast until a real model passes time-ordered benchmark evaluation.
- Autonomous learning/model promotion is not enabled.
- Trading remains paper-only, with no broker or exchange order API.
- The Render service remains a preview on a GitLab mirror branch with automatic deploys disabled; a dedicated production deployment and independent external HTTP verification remain outstanding.

## Next release priorities

1. Merge and deploy the preview-status UI update so Settings accurately reports the verified account backend and the still-disabled finance services.
2. Finish an approved, timestamped market-data route with documented display rights and robust provider fallback.
3. Build and benchmark a real forecasting/evaluation pipeline before activating any forecast UI or autonomous learning.
4. Add persistent outcome settlement and measured learning only after the forecast engine is independently validated.
5. Only then prepare a separately reviewed production service and release cutover.
