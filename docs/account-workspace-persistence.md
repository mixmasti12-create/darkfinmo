# Account workspace persistence

## Scope

The account workspace adds explicit cloud saves for Data Studio datasets and ML Workbench experiment summaries, saved Research Desk source metadata, and an account-owned watchlist.

- Dataset saves include the parsed table values and analysis output. They happen only after the user presses **Save current dataset to account**.
- A workspace record is limited to 800 KB in the browser and 1 MiB at the database constraint.
- Experiment saves contain metrics, baseline comparisons, split/configuration metadata and aggregate diagnostics. They do not include raw CSV rows, per-row predictions or forecast interval prediction traces.
- Research Desk saves HTTPS source URL, title and compact Crossref metadata into the existing `research_evidence` table. Its database default and constraint keep the evidence status `user_supplied_unverified`.
- Portfolio Studio can load, add and remove symbols in the existing `user_watchlist_items` table. The browser-local list remains separate, and no prices or orders are stored by this watchlist UI.
- Signing out clears account-only records from the visible React panels without discarding the current browser-local dataset.
- None of these operations is automatic. Data Studio and ML Workbench continue to analyze in the browser when a user is not signed in.

## Database

Migration order is:

1. `0001_private_user_data.sql`
2. `0002_auth_context_and_research_constraints.sql`
3. `0003_workspace_records.sql`

Migration 0003 creates `public.workspace_records` for dataset and experiment JSON records. Its `user_id` default comes from `public.current_user_id()`, which is derived from the Neon Auth session. Row-level security limits select, insert and delete to that identity. The table has a foreign key to `neon_auth.user`, a 1 MiB payload constraint and an index for account/type/recent ordering.

Do not apply migration 0003 to the Neon main branch as part of this feature validation. First apply it to the isolated DarkFinMo migration-validation branch, inspect the resulting schema/RLS, then run authenticated create/read tests with two separate test accounts to verify tenant isolation. Production/main cutover is a separate change.

## Runtime configuration

The Vite client requires the existing public environment variable names:

- `VITE_NEON_AUTH_URL`
- `VITE_NEON_DATA_API_URL`

No secret value is stored in the repository or sent by these UI changes. The current preview uses the isolated Neon migration-validation branch. The Data API schema cache may need refresh after applying migration 0003.

## Verification gate

Before enabling account saves in a release:

1. Apply migration 0003 only to the isolated validation branch.
2. Confirm `workspace_records` RLS is enabled, three owner policies exist, and the user ID default resolves through `public.current_user_id()`.
3. Sign up/sign in with test account A, save a small dataset, experiment summary and research source, reload, and read each back.
4. Sign in as test account B and prove the dataset and experiment records from A and the saved research/watchlist entries are not returned or mutable.
5. Verify dataset save over 800 KB is refused client-side and by the database, and experiment saves contain no per-row prediction arrays.
6. Verify sign-out removes access to account data while local CSV analysis remains usable without a login.

The SQL migration is additive and source controlled, but it has not been applied to the database by this pull request.
