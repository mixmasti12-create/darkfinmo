# DarkFinMo preview backend recovery — 2026-11-26

## Scope

This change repairs the **preview-only** account and workspace backend. It does not enable live market feeds, forecasts, autonomous model training, broker connectivity, or real trading. At the time of the original recovery (2026-11-26), the default Neon branch was treated as archived and was not migrated. A read-only Neon API check on 2026-11-27 now reports that branch as `ready`; do not describe it as currently archived. No writes were issued to the default branch in the 2026-11-27 audit.

## Isolated database branch

A child branch was created from the project default `main` branch (`br-morning-rice-ao0k2ryc`):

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

The Neon default branch `br-morning-rice-ao0k2ryc` was not migrated. Its live branch API state was `ready` on 2026-11-27, not `archived`; no writes were issued to it during that audit.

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

## Historical US market-summary adapter (enabled on preview only)

A no-key adapter is implemented in `market-history-preview.mjs` for the provider's `stocks/us` daily-bars dataset. It uses the documented `/api/v1/bars/stocks/us/{ticker}/1d?format=json` endpoint. The provider's US stock guide describes exchange-listed stocks and ETFs on the consolidated tape, excludes OTC, and says normal sessions are published at least 48 hours after the session. The Terms of Service effective 2026-11-23 also state that no service-level/latency guarantee is offered and data can be late, gapped, revised or wrong. DarkFinMo therefore shows the exact latest bar-open timestamp and age per response rather than hard-coding a minimum age or claiming live data.

The keyless API license allows internal research and the distribution of derived works that cannot be used to reconstruct raw bars in bulk; raw-data redistribution is prohibited. DarkFinMo keeps OHLCV rows server-side and returns only percentage-derived statistics, counts and timestamps. It explicitly marks source data as not independently cross-checked, and provider bars are raw/as-traded rather than split/dividend adjusted.

The adapter is protected by:
- `DARKFINMO_MARKET_HISTORY_PREVIEW_ENABLED=false` remains the default in `.env.example`; the existing `darkfinmo-preview` Render service has a pre-existing `true` override, while no other environment is enabled by this task;
- one outbound request per address every 30 seconds, plus 30 upstream requests/hour per process;
- a 30-second cold-start cooldown and single-instance restriction while the limiter is process-local;
- six-hour in-memory ticker cache, same-symbol request coalescing, 500 KB body cap and six-second timeout;
- future timestamp rejection and a seven-day stale threshold;
- raw bars, exact close prices, volume and forecast values excluded from the client response.

The provider-source probe workflow `.github/workflows/probe-delayed-market-history.yml` checks the keyless provider contract. Separately, the public Render release probe [run 45972372396](https://github.com/mixmasti12-create/darkfinmo/actions/runs/45972372396) passed on 2026-11-27 against the actual preview. It confirmed the flag is enabled, fetched an AAPL daily summary, checked derived metrics and timestamp provenance, confirmed the seven-day freshness boundary, and asserted raw bars/exact closes/volume and forecast fields are absent. The hosted probe did not change Render environment variables or write user/database records. This confirms the existing preview override; it does not authorize enabling the adapter on production or another environment.

See [the historical market summary adapter specification](market-history-derived-summary.md).

## Explicitly not yet production-ready

- The public finance dashboard still has illustrative/demo instrument prices and local-only paper trading.
- Public Crypto and Alpha Vantage equity displays remain permission-gated; no provider approval or key was enabled here.
- `forecastEngine` remains unconfigured; the app must not present a generated forecast until a real model passes time-ordered benchmark evaluation.
- Autonomous learning/model promotion is not enabled.
- Trading remains paper-only, with no broker or exchange order API.
- The Render service remains a preview on a GitLab mirror branch with automatic deploys disabled; a dedicated production deployment and independent external HTTP verification remain outstanding.

## Next release priorities

1. Keep the existing historical-summary flag true on `darkfinmo-preview` only; monitor actual provider age, failures, and per-egress-IP request spacing. Keep `.env.example` false for new environments.
2. Do not enable this adapter on a future production service until its provider terms, rate limiter, service instance count and public derived-output contract are independently reviewed.
3. Build and benchmark a real forecasting/evaluation pipeline on source-provenance data before activating any forecast UI or autonomous model promotion.
4. Add frozen forecast records, later outcome settlement and measured learning only after the model beats chronological baselines.
5. Only then prepare a separately reviewed production service and release cutover.


## Follow-up release audit — 2026-11-27

- The hosted GitHub read-only mapping audit [run 45971516656](https://github.com/mixmasti12-create/darkfinmo/actions/runs/45971516656) successfully fetched the preview homepage and JavaScript assets and identified the preview bundle as using the isolated Neon preview child branch.
- The separate Render service `darkfinmo-react-validation` was identified as using Neon default `main`. It is a validation build target only and must not be used for synthetic account writes. The preview is the only inspected service mapped to the isolated child branch.
- The active preview branch still has Neon Auth and Data API enabled. Its Auth policy allows localhost and does not require email verification; keep it preview-only and do not reuse its settings as a production policy.
- Source migration `0005_paper_ledger_exchange_identity.sql` exists in GitHub `main`, but a read-only inspection found that its new exchange-specific index is absent on the active preview branch. Migration 0005 is therefore not proven applied. Do not rely on the new exact-symbol/exchange paper-sell trigger protection until the migration is reviewed, applied to the preview child, and verified.
- The real Neon browser E2E workflow is now manual-only because it writes two synthetic accounts and user workspace records. Its release commit pin is updated to the current Render mirror snapshot, and its preflight now requires a non-missing exact Render commit.
- This follow-up did not modify the Neon default branch, the preview database schema, any Render environment variables, or secrets.


## Public preview derived-summary verification — 2026-11-27

The hosted public release probe [45972372396](https://github.com/mixmasti12-create/darkfinmo/actions/runs/45972372396) passed. It observed the preview's GetMarketHistory source flag as enabled and received a valid AAPL summary. The response included derived percentage metrics, source/retrieval timestamps, actual sample age and `terms_permitted_derived_outputs` provenance; it did not contain raw bars, exact closes or volume, and explicitly abstained from forecasting. The service is still a preview and no NSE/BSE data is supplied by this adapter. No Render environment variable was changed and no database rows or user records were written during this verification.
