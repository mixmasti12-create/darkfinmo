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

## Historical US market-summary adapter (enabled on the preview)

A no-key adapter is implemented in `market-history-preview.mjs` for the provider's `stocks/us` daily-bars dataset. It uses the documented `/api/v1/bars/stocks/us/{ticker}/1d?format=json` endpoint. The provider's US stock guide describes exchange-listed stocks and ETFs on the consolidated tape, excludes OTC, and says normal sessions are published at least 48 hours after the session. The Terms of Service effective 2026-11-23 also state that no service-level/latency guarantee is offered and data can be late, gapped, revised or wrong. DarkFinMo therefore shows the exact latest bar-open timestamp and age per response rather than hard-coding a minimum age or claiming live data.

The keyless API license allows internal research and the distribution of derived works that cannot be used to reconstruct raw bars in bulk; raw-data redistribution is prohibited. DarkFinMo keeps OHLCV rows server-side and returns only percentage-derived statistics, counts and timestamps. It explicitly marks source data as not independently cross-checked, and provider bars are raw/as-traded rather than split/dividend adjusted.

The adapter is protected by:
- `DARKFINMO_MARKET_HISTORY_PREVIEW_ENABLED=false` by default;
- one outbound request per address every 30 seconds, plus 30 upstream requests/hour per process;
- a 30-second cold-start cooldown and single-instance restriction while the limiter is process-local;
- six-hour in-memory ticker cache, same-symbol request coalescing, 500 KB body cap and six-second timeout;
- future timestamp rejection and a seven-day stale threshold;
- raw bars, exact close prices, volume and forecast values excluded from the client response.

The provider probe workflow `.github/workflows/probe-delayed-market-history.yml` runs on qualifying pushes to GitHub `main` and can be run manually. Its live sample check passed on 2026-11-26: [run 45850200406](https://github.com/mixmasti12-create/darkfinmo/actions/runs/45850200406) validated the keyless daily endpoint, 100 observations and a 58.6-hour sample age without printing raw prices.

The historical-summary flag is enabled only on the existing Render preview after the provider terms review and live source probe. Render deployment `dep-dc456ejl550s7387m96g` is `live` at mirror commit `8f963e42b0a96ddd5cec2da660c610adf57f6f5e`. The public API acceptance passed: [run 45852867972](https://github.com/mixmasti12-create/darkfinmo/actions/runs/45852867972) checked the deployed revision and source registry, then retrieved 100 AAPL daily observations with an actual latest-bar age of 58.8 hours. It confirmed derived metrics/provenance and the absence of raw prices, volume and forecasts. GitHub main CI after the release passed: [run 45852868022](https://github.com/mixmasti12-create/darkfinmo/actions/runs/45852868022).

The preview is a single-instance Free Render service, which matches the adapter's process-local per-egress limiter. Do not horizontally scale it without moving the rate limiter to shared state. The environment example remains `false` so fresh installations remain opt-in.

See [the historical market summary adapter specification](market-history-derived-summary.md).

## Explicitly not yet production-ready

- The public finance dashboard still has illustrative/demo instrument prices and local-only paper trading.
- Public Crypto and Alpha Vantage equity displays remain permission-gated; no provider approval or key was enabled here.
- `forecastEngine` remains unconfigured; the app must not present a generated forecast until a real model passes time-ordered benchmark evaluation.
- Autonomous learning/model promotion is not enabled.
- Trading remains paper-only, with no broker or exchange order API.
- The Render service remains a preview on a GitLab mirror branch with automatic deploys disabled; a dedicated production deployment and independent external HTTP verification remain outstanding.

## Next release priorities

1. Build a reproducible forecasting research pipeline using historical daily/CSV inputs with explicit provenance, but keep it separate from the live quote UI and do not train on provider data beyond the terms-permitted derived outputs.
2. Define frozen forecast records and settle them only against later timestamped observations; never use the same bar/window to create and score a forecast.
3. Benchmark models chronologically against uniform, rolling-prior and simple trend baselines; require sufficient non-overlapping settled outcomes per class before any promotion.
4. Keep autonomous model promotion, exchange-specific live feeds and broker execution disabled until the measured evaluation and data-rights gates pass.
5. Prepare a separately reviewed production service only after the preview has sustained monitored operation and the forecast pipeline demonstrates out-of-sample improvement.
