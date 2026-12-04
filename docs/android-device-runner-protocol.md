# DarkFinMo Android device-runner protocol

Status: Phase 3 pairing UI and native Keystore bridge are deployed on the isolated Render candidate. No Android task executor or background runner is active. Migration 0016 was validated on disposable Neon branches; production remains unmigrated, and the exact Neon branch bound to the Render candidate is not independently confirmed.

## Security and execution boundary

The browser/PWA runtime remains foreground-only. Persistent execution belongs to a separately installed Android companion. The companion authenticates as the account owner, registers a device, stores its one-time token in Android Keystore, and uses the token-required worker RPCs. The database stores only a SHA-256 token hash.

The queue accepts only \`research\`, \`repository_inspection\`, \`code_review\`, \`document_processing\`, \`data_processing\`, and \`patch_proposal\`. Enqueue is the explicit user approval event and records \`approved_by_user_id\` and \`approved_at\`. A task can optionally link back to an Entity Core conversation and task ID.

No arbitrary shell, terminal, app control, unrestricted phone storage, repository write, commit, merge, deploy, secret access, broker order, real-money trading, or paper trading is available through this protocol. A patch proposal is a proposed diff only; applying it needs a separate permission and approval path.

## RPC contract

| RPC | Purpose |
| --- | --- |
| \`register_device_runner_device\` | Pair an Android device and return a one-time token |
| \`enqueue_device_runner_task\` | Approve/queue a bounded task with idempotency and optional chat linkage |
| \`claim_device_runner_task\` | Claim one task and receive a five-minute lease (paired device token required) |
| \`start_device_runner_task\` | Start a claimed task (paired device token and lease required) |
| \`checkpoint_device_runner_task\` | Save ordered progress and renew the lease (paired device token and lease required) |
| \`complete_device_runner_task\` | Store a bounded result and complete (paired device token and lease required) |
| \`release_device_runner_task\` | Pause/fail a task (paired device token and lease required) |
| \`cancel_device_runner_task\` | Cancel an owned task |
| \`resume_device_runner_task\` | Requeue an owned paused task on an active device |
| \`revoke_device_runner_device\` | Revoke a device and cancel its pending/running work |
| \`list_device_runner_devices\` | List owned devices without token hashes |
| \`list_device_runner_tasks\` | Read keyset-paginated task summaries, capped at 100 |
| \`get_device_runner_task\` | Read full owned task detail and result |

All account-facing reads are scoped by \`public.current_user_id()\`. Device and task tables deliberately have no direct authenticated SELECT grant: list/detail RPCs return explicit columns. No account-facing read returns \`device_token_hash\`, \`device_token\`, \`lease_token\`, or an active lease. Worker lifecycle methods require the per-device token and lease.

## Protocol lifecycle

1. Pair the current Android device from an authenticated session using a stable random device UUID.
2. Store the one-time device token in Android Keystore; never put it in browser local storage or return it in list/detail APIs.
3. Entity Core asks the user to approve an exact task. Queue it with an idempotency UUID and optional conversation/task IDs. Enqueue records the approval.
4. The native executor claims at most one active task per device, starts it, and posts monotonically increasing checkpoint sequence numbers. Checkpoints renew the five-minute lease.
5. Complete/release succeeds only while task ownership, device ownership, device token, lease token, status and expiry all match.
6. The user can cancel a task or revoke a device. Revocation cancels queued, claimed, running and paused tasks.

## Next phases

Phase 2: native Android app shell and origin-scoped credential bridge (debug APK build verified by workflow 47434461630; physical-device acceptance pending). Phase 3: account-owned pairing UI, registration, account-bound status and revocation (source, CI, browser checks and Android debug build verified; isolated-database and physical-device acceptance pending). Phase 4: bounded task executors for the allowlisted task types. Phase 5: WorkManager for deferrable work plus a user-started foreground session with persistent notification and stop control. Phase 6: Entity Core chat integration and activity/result rendering.

## Phase 1 database validation

The source migration was executed on two separate, automatically expiring Neon validation branches:

- An upgrade copy of the isolated candidate schema, where the device-runner objects already existed.
- A fresh-schema copy without any device-runner tables, to verify first-time creation.

All 77 top-level SQL statements completed on both copies. The migration was applied a second time to the fresh-schema copy successfully, validating re-application. Catalog checks confirmed four RLS-enabled tables, 14 indexes, four owner-select policies, 87 constraints and 16 runner functions. Direct authenticated SELECT remained unavailable on device and task tables; anonymous and PUBLIC execution were denied; token-required worker overloads remained the only executor functions. Runtime safety checks accepted safe inputs and rejected API-key fields, nested shell fields, shell objectives and paper-trade objectives. Unauthenticated list, detail and registration calls failed closed.

This validation did not modify the Render candidate database or production. The only database writes occurred on the separate validation copies, which have automatic expiry. The migration remains source-controlled. The exact Neon branch currently bound to the Render candidate is not independently confirmed, so candidate migration state is unverified; production remains unmigrated. The Phase 3 pairing UI is present on the deployed candidate source tree, but pairing is not accepted until account-owned RPCs are verified against the candidate's exact isolated database and a physical Android device. Missing RPCs must fail closed.

