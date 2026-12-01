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

The migration was applied statement-by-statement to the isolated Neon `migration-acceptance-2026-11-27` branch and the resulting catalog was inspected. Verification returned RLS enabled, exactly three owner policies, authenticated grants limited to INSERT/SELECT/UPDATE, and the owner-derived `user_id` default. The Neon production `main` branch has not been changed by this phase.

## Boundaries and remaining work

This is cloud backup/restore, not live multi-device synchronization. The currently running coordinator and model inference still belong to the visible browser page. Closing the page stops those foreground loops. A true continuously available service still requires a separately designed server-side runtime, authenticated task queue, external/shared model gateway, observability and a later explicit worker-enablement decision. No always-on claim should be made from this snapshot phase.

The GitHub feature branch must pass full CI and browser acceptance. Only after those gates and migration review may the additive migration be applied to the dedicated production Neon project and the exact source snapshot be synchronized to the GitLab Render mirror for manual deployment. Render auto-deploy remains disabled.
