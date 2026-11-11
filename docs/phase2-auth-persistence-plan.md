# Phase 2 — zero-cost authentication and durable user data

Status: architecture plan; no provider has been provisioned or connected yet.

## Verified current state

The Node service is still a public demo. Its current source has no password or sign-in handlers, no session/cookie implementation, no user identity or user-scoped authorization, and no database driver or database URL. The health endpoint and README correctly mark authentication and persistence as not configured. Forecast storage fails closed, paper orders and watchlists stay in the browser, and live trading is disabled.

The currently deployed React validation service remains isolated. Do not merge the draft Phase 1 pull request, point existing services away from main, or switch on live market data as part of this phase.

## Preferred zero-cost candidate

Evaluate **Neon Postgres + managed Neon Auth (Better Auth) + Neon Data API with row-level security (RLS)** as the first candidate. Neon publishes a Free plan with 1 GB database storage per project, 100 CU-hours per month, and managed Better Auth for up to 60,000 monthly active users; plan limits can change. See https://neon.com/blog/neon-free-plan-1-gb-per-project and https://neon.com/blog/neon-backend-is-ga.

Why this candidate: one provider can host identity and Postgres, auth data lives alongside the database and branches with it, and the Data API can verify Neon Auth JWTs and apply RLS. The official Neon Auth architecture describes HttpOnly auth-managed session cookies and JWT integration for Data API access: https://neon.com/blog/neon-auth-branchable-identity-in-your-database.

**Do not treat “free” as an uptime or backup guarantee.** Render's current Free web-service docs say services spin down after 15 idle minutes and local filesystem writes are lost on spin-down, restart, or redeploy. Keep all durable records in an external database, not a local JSON/SQLite file: https://render.com/docs/free. Neon storage, compute, auth availability by region, outbound email/verification settings, allowed-origin configuration, and restore/export procedure must be checked in the actual project before use. If any requirement is unavailable without payment, stop and retain the disconnected state rather than adding a paid dependency.

### Comparison with Supabase Free

Supabase is a valid fallback and has integrated Auth + Postgres + RLS. Its current official limits include 500 MB database size and 50,000 monthly active users; free projects can pause after seven days of low activity, and free projects should export their data for backups. See https://supabase.com/docs/guides/platform/billing-on-supabase, https://supabase.com/docs/guides/platform/free-project-pausing, and https://supabase.com/docs/guides/platform/backups.

Neon is the first candidate because of the currently published 1 GB database quota and its database-integrated Managed Better Auth. Revisit the choice if Neon Auth can't meet DarkFinmo's region, verification-email, cookie/origin, or usage needs without paid features. No service has been selected irrevocably.

## Proposed security boundary

1. **Identity:** use managed Neon Auth APIs/SDK. Do not implement password hashing, password reset tokens, or session cryptography from scratch. Configure trusted origins narrowly; no wildcard production origins.
2. **Data access:** use Neon Data API with RLS for user-owned browser workflows. Enable RLS on every user-data table and write positive and negative ownership tests. Every select, insert, update, and delete must require the authenticated user to own the row. Never trust a user_id submitted in a request body.
3. **Secrets:** database owner credentials may be used only server-side and must never be placed in a VITE-prefixed variable, delivered to the browser, committed to Git, or printed in logs. Prefer client-side Data API requests with authenticated JWT + RLS for user-specific operations; any server-only database URL belongs in the isolated service's secret environment.
4. **Fail closed:** before auth/data config is verified, keep protected routes unavailable and forecast persistence returning a controlled unavailable response. No mock successful login, no anonymous inserts, and no fallback to shared/global user records.
5. **Sessions and abuse controls:** test expiry, sign-out and refresh; configure email verification and password recovery only after verifying their mail-delivery requirements. Add suitable per-IP/per-account rate limits and CSRF/origin checks to any cookie-authenticated custom API endpoints.
6. **Demo safety:** paper trading remains strictly local simulation with fictional INR marks and no broker execution API. Real market feeds and agent/model calls stay disabled until independently validated.

## Additive initial data model

All application tables use UUID primary keys, UTC timestamps, foreign keys, safe constraints, and RLS. Auth-managed users remain owned by Neon Auth; do not duplicate passwords or mutable role claims.

- user_profiles: user_id referencing the auth user ID, optional display name, created/updated UTC timestamps.
- user_watchlist_items: owner user ID, canonical symbol, added time, and unique (user ID, symbol).
- forecast_snapshots: owner user ID, instrument, predicted direction, probability, horizon, hypothesis/invalidation, frozen creation timestamp, optional manual outcome and outcome timestamp, and an explicit unverified-outcome status.
- paper_accounts / paper_orders: owner user ID, INR-only demo ledger, virtual cash, fictional price reference, fees/slippage model version, simulated state and timestamps. Enforce positive quantity and demo-only status; never share balances between users.
- research_evidence: owner user ID, HTTPS source URL, title, optional user-entered publication date, own notes, capture timestamp, and verification status defaulting to unverified.

LocalStorage data must not be copied into a shared account. After authentication is ready, provide an explicit per-user import flow; leave the current local demo available for unauthenticated evaluation until user-specific import/export is tested.

## Implementation and release gates

1. Provision only a new, isolated free-tier validation project; record its region, exact quotas, Auth URL, Data API URL and restore/export process. Do not change either existing Render service or the draft PR's merge state.
2. Enable Managed Auth and Data API on the validation branch, register only the validation web origin, and verify sign-up, sign-in, sign-out, refresh, expiry, email verification, and recovery behavior.
3. Add a reversible schema migration and RLS policies. Test access with two different test users: owner reads/writes their rows; another user cannot read, edit, delete, or enumerate them; anonymous access is denied.
4. Wire auth UI/config behind explicit environment-based feature gating. Build config must distinguish public Auth/Data API endpoints from server-only database credentials. Confirm the production JS bundle contains no secret keys/passwords.
5. Add API authorization, rate-limit, validation, cookie/CSRF/origin, and auth-lifecycle tests; run all existing app tests, desktop/mobile journeys and accessibility suite.
6. Verify Render's deployed branch and commit, test data retention across restart/redeploy, and make a recoverable export before considering production. Keep the PR a draft until all gates pass; merge/deploy only through the reviewed release path.

## Current blockers / not yet implemented

- There is no DarkFinmo Neon project in the currently connected Neon account.
- No database, Neon Auth/Data API endpoint, trusted-origin config, auth mail configuration, or Render environment variable has been provisioned for DarkFinmo.
- This file is a researched plan, not proof that user accounts or persistence now work.