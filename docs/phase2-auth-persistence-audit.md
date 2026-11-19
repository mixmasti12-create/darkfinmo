# Phase 2 — Auth and durable storage audit

Audit date: 2026-11-09 (UTC)

Status: **isolated Neon migration and real browser acceptance passed on 2026-11-19; the default Neon `main` branch remains unmigrated and production account persistence is not approved.**

## Existing infrastructure found

- Existing Neon project: `darkfinmo-auth-validation`; existing primary branch is `main`.
- Neon Auth and the Data API are already active; this audit did not create a new project.
- The primary branch contains 10 Auth users, 6 sessions, and 6 user profiles at audit time. These are aggregate counts only; no account identities or credentials were read.
- The seven application tables are `user_profiles`, `user_watchlist_items`, `forecast_snapshots`, `forecast_outcomes`, `paper_accounts`, `paper_orders`, and `research_evidence`.
- Row-level security is enabled on all seven tables. The `anonymous` role has no SELECT privilege on those tables; `authenticated` has the expected table privileges.
- Data API settings were corrected so `db_anon_role` matches the actual Postgres role `anonymous`. The API remains limited to the `public` schema, 100 rows, OpenAPI disabled, and the CORS allow-list restricted to the isolated React validation origin.

## Defects found and tested correction

1. The Neon-managed `auth` schema is owned by `cloud_admin`. The project owner cannot grant `USAGE` on that schema to `authenticated`; the attempted GRANT is a silent no-op. This matches the documented upstream `pg_session_jwt` permission limitation. The tested workaround is a tightly scoped owner-privilege view that exposes only the current JWT subject, plus an invoker SQL helper used by defaults and RLS policies.
2. `research_evidence` had two conflicting CHECK constraints. Its default `user_supplied_unverified` value was rejected by a second constraint that allowed only `unverified`, `verified`, or `rejected`. Migration 0002 removes the conflicting constraint while retaining the stricter unverified-only constraint and policy.
3. The Data API role name mismatch was corrected in Neon settings; anonymous access remains denied.

## Isolated migration test results

Migration `0002` was prepared on a temporary branch and tested without changing the primary branch:

- Existing owner profile was visible to its matching simulated authenticated identity (1 row); a different identity saw 0 rows.
- Default user IDs worked for watchlist, forecast snapshots/outcomes, paper accounts/orders, and research evidence.
- A synthetic watchlist record could be inserted, read, and updated under its owner identity.
- Forecast snapshots and outcomes could be inserted under the owner identity.
- A paper account was constrained to INR 1,000 and `demo_only=true`; paper orders remained `simulated` and `demo_only=true`.
- Research evidence could be inserted, updated, and deleted with status `user_supplied_unverified`.
- A user profile could be inserted, updated, and deleted for a test Auth user in the temporary branch.
- A different identity saw 0 rows across the private tables tested.
- Anonymous SELECT and access to the identity view/function remain denied.
- The temporary branch contains only synthetic test changes and will be deleted when the prepared migration is either applied or discarded.

These are database-policy tests using simulated JWT claims, **not** proof that the browser's Neon Auth sign-in flow works end to end.

## Remaining Phase 2 gates

- Apply the prepared migration to the primary branch only after explicit user approval.
- The preview app's authenticated account/session state has passed a real browser test on the isolated Neon validation branch: sign-up, sign-in, profile save/load, page reload, sign-out, watchlist CRUD, and two-user row isolation.
- Recovery and session-expiry flows are still unverified. Re-test all account flows against any future approved production branch after its migration and trusted origins are configured.
- The synthetic validation users created by the acceptance workflow were deleted; aggregate counts returned to their pre-test baseline. No default-branch user accounts or rows were changed.
- Configure production trusted origins, OAuth credentials, and email verification only after the preview flow is tested. Current provider settings are validation-only and are not production-ready.
- Verify durable records survive a service restart/redeploy and complete backup/restore testing.
- Do not enable production account persistence or claim Phase 2 complete until these gates pass.


## Real Neon browser acceptance — 2026-11-19

See [real Neon acceptance report](./real-neon-auth-acceptance-2026-11-19.md). The isolated preview deployment passed the actual Neon Auth and Data API test, including a two-account row-level isolation check. This does not approve or apply migrations to the default Neon `main` branch.
