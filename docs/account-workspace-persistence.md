# Account workspace persistence

## Scope

The account workspace adds explicit cloud saves for Data Studio datasets and ML Workbench experiment summaries, Trading Intelligence decision research reports, saved Research Desk source metadata, and an account-owned watchlist.

- Dataset saves include the parsed table values and analysis output. They happen only after the user presses **Save current dataset to account**.
- A workspace record is limited to 800 KB in the browser and 1 MiB at the database constraint.
- Experiment saves contain metrics, baseline comparisons, split/configuration metadata and aggregate diagnostics. They do not include raw CSV rows, per-row predictions or forecast interval prediction traces.
- Trading Intelligence can save the compact multi-horizon decision report as an experiment record. The Private Research Library lists and reopens only records with the DarkFinMo decision-research engine marker; the saved report contains timestamps, horizon summaries, analogue counts and validation diagnostics, not the original OHLCV CSV.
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

Migration 0003 is applied only on the isolated DarkFinMo validation branch. Its schema, current-user default, foreign key and three owner-only RLS policies were inspected there. The expanded real Neon browser acceptance (GitHub Actions run [44524194415](https://github.com/mixmasti12-create/darkfinmo/actions/runs/44524194415)) saved and reopened a 60-row Data Studio dataset and an ML Workbench experiment summary, verified Account B received no records from Account A, and then verified Account A could read its own records again. The synthetic accounts were deleted and aggregate counts returned to baseline.

The default Neon `main` branch has not received migration 0003, was not used for test writes and remains a separate, approval-gated production change. The Research Library reuses this same owner-scoped table and does not apply or bypass any production migration.

## Runtime configuration

The Vite client requires the existing public environment variable names:

- `VITE_NEON_AUTH_URL`
- `VITE_NEON_DATA_API_URL`

No secret value is stored in the repository or sent by these UI changes. The current preview uses the isolated Neon migration-validation branch. The Data API schema cache may need refresh after applying migration 0003.

## Verification status

- **Isolated database migration and policy inspection: passed.** Migration 0003 is applied on the non-default validation branch; the `workspace_records` table, `current_user_id()` default and owner-only SELECT/INSERT/DELETE policies were verified.
- **Real Neon dataset and experiment persistence: passed.** The browser acceptance saved a synthetic 60-row dataset, reopened it, ran a local regression, saved the aggregate experiment summary, reloaded the page, and read both records again.
- **Two-account isolation: passed for tested records.** Account B's dataset and experiment reads both returned empty arrays while Account A's rows existed. Account A could read its own records after switching back.
- **Cleanup: passed.** The two generated validation accounts were deleted from the isolated branch; aggregate counts returned to 10 Auth users, 6 profiles, 1 watchlist item and 0 workspace records.
- **Not covered by this run:** Research Desk evidence persistence, the 800 KB/1 MiB size boundaries, expired-session behavior, recovery/email flows, and backup/restore.

## Remaining gates before production use

1. Keep the Neon default `main` branch unmigrated until an explicit production cutover approval is given. Do not treat the isolated branch as production.
2. Add real browser acceptance for Research Desk evidence records and payload-size boundary rejection, including over-limit client and database checks.
3. Test session expiry/revocation and recovery only with a controlled mailbox. Neon Auth is configured with a shared mail provider; do not trigger user-facing recovery emails during routine validation.
4. Verify persistence through an intentional preview restart/redeploy, then exercise backup and restore using a separate test copy.
5. Do not describe account persistence as production-ready until these gates and the approved default-branch migration are complete.
