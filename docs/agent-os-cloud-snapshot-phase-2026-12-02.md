# Agent OS account snapshot phase — 2 December 2026

## Purpose

Introduce an explicit, account-isolated way to move browser-local Agent OS records between browser profiles without claiming that the operating system is already continuously running on the server.

## Implementation scope

- The browser Agent OS exports a consistent IndexedDB read snapshot of user-created missions, tasks, messages, memories, evidence, calculations, artifacts, runs, checkpoints, traces, private workspace entries, doctrine, Round Table debates, learning reviews, model assignments, benchmark records, verification records, risk vetoes and operational history.
- Canonical agent profiles, role permissions, registered skills, static workspace definitions and browser-specific metadata are not imported from a cloud snapshot. The deployed source remains authoritative for those definitions.
- One latest snapshot is stored per authenticated account in `public.agent_os_cloud_snapshots`, using the existing Neon Auth identity and account-scoped row-level security. The insert/update carries the owner ID read from the verified active session, and the database RLS WITH CHECK requires it to equal public.current_user_id(); a cross-tab account switch therefore cannot redirect the snapshot to another account. The migration is additive and does not alter the existing account tables.
- Snapshot payloads are capped at 800 KB in the application and 900 KB in the database. A larger local Agent OS history is rejected rather than partially uploaded.
- The first backup/restore action binds this browser profile to the currently signed-in account after explicit confirmation. The owner ID is stored in the local Agent OS metadata store, omitted from cloud snapshots, and cannot be rebound to another account by the app. Each account must use a separate browser profile on a shared device.
- Backup, check and restore are explicit user actions. There is no automatic upload, background sync, hosted worker, cron job or secret/provider configuration change.
- Restore is additive-only: it is permitted only when the target browser's user-data stores are empty. The restore writes all restored stores in one IndexedDB transaction and will not clear or overwrite existing work.
- Restored running tasks return to the manual queue, auto-dispatch flags are disabled, enabled schedules are disarmed, and browser model records are marked not downloaded on the target device. No model weights are uploaded or downloaded by the snapshot feature.

## Database validation

Migration `0008_agent_os_cloud_snapshots.sql` adds only one new table, one owner foreign key, an 800 KB application payload bound/900 KB database payload bound, RLS and SELECT/INSERT/UPDATE policies. There is no DELETE grant or policy.

The migration was first applied and catalog-verified on the isolated Neon `migration-acceptance-2026-11-27` branch, then applied statement-by-statement to the dedicated production Neon `main` branch `br-withered-dust-big1cizz`. Production catalog verification returned RLS enabled, exactly three owner policies, authenticated grants limited to INSERT/SELECT/UPDATE, the owner-derived `user_id` default, 14 public base tables, and zero snapshot rows at release time. No existing account table or row was altered.

## Production release verification

- GitHub PR #116 (snapshot export/restore) and PR #117 (single-account browser binding and 14-table account export coverage) are merged. Current GitHub `main` is `2c7b5d52e32d6e8e5c9e63688914a5a0ba8283cb`.
- The final PR #117 head `6232994c72e358b2a0d28d06200b831b7466d96b` passed full GitHub CI run `46735208677` and browser acceptance run `46735207945`. The mock-auth browser suite checks the export from all 14 public tables, excludes `user_id`, and verifies two-account isolation.
- The exact nine release files were synchronized from GitHub `main` to GitLab mirror commit `db01515664a52a957fcd22f82c70618285a99764`; each file was re-read and compared byte-for-byte.
- GitLab pipeline `3139771593` failed with zero jobs. It is not counted as a code-test pass; GitLab CI remains blocked by the repository's runner/identity-verification constraint.
- Render service `darkfinmo-production` deployed mirror commit `db01515664a52a957fcd22f82c70618285a99764` as deploy `dep-dc7imlff3r2c73a1pafg`. Render marked the build and deploy successful, ran the configured typecheck/test/build/built-server checks, started `npm start`, and logged the research web/API listening on port 10000. The service reports `LIVE` at the public URL. Render auto-deploy remains disabled.
- The public homepage and `/api/health` HTTP responses were not independently verified by this release audit; Render's deploy state, build logs and server startup logs are the evidence available here.

## Boundaries and remaining work

This is cloud backup/restore, not live multi-device synchronization. The currently running coordinator and model inference still belong to the visible browser page. Closing the page stops those foreground loops. A true continuously available service still requires a separately designed server-side runtime, authenticated task queue, external/shared model gateway, observability and a later explicit worker-enablement decision. No always-on claim should be made from this snapshot phase.

This phase is released to the live Render service. The snapshot remains empty until an authenticated user explicitly checks or saves a backup from Mission Control. Render auto-deploy remains disabled; future code changes still require verified GitHub gates, exact mirror synchronization and a manual deploy.
