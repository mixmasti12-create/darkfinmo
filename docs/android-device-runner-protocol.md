# DarkFinMo Android device-runner protocol

Status: database migration `0016_device_runner_protocol.sql` is applied and verified on an isolated candidate Neon branch. The native Android shell, account-owned pairing, foreground-only allowlisted task executor and optional Termux Model Centre bridge are merged into `main` (foreground executor PR #171; Termux bridge PR #173). PR #189 adds canonical task-claim heartbeats and fencing. GitHub Actions builds a debug APK, but physical-device acceptance remains outstanding. Candidate deployment/configuration must be verified separately. Android background execution remains disabled.

## Security and execution boundary

The website/PWA remains foreground-only. The Android companion may poll the task queue only while its Activity is foregrounded and after the user explicitly starts a session. The loop stops from `Activity.onPause()` and releases its active lease as paused when credentials remain valid. There is no Android Service, WorkManager job, boot receiver, background polling or auto-start.

The user must explicitly pair a device and explicitly approve every task at the Entity Core panel. Enqueue records `approved_by_user_id` and `approved_at` in the account-owned database. The native app stores the one-time device token and the current expiring account JWT in Android Keystore. The five-minute lease token is held only in native process memory. None of those credentials or the lease token is sent back to page JavaScript.

The native HTTP client is pinned to the isolated candidate Neon Data API host. Its RPC allowlist is limited to claim, start, heartbeat, complete and release. Native task claims are checked against the current account ID, paired device ID, lease owner, approved marker, protocol version and six task types before any task context is passed to the page. The account JWT is refreshed into Keystore by the visible signed-in web session while the foreground queue is active. The runner requires at least 330 seconds of JWT validity before claiming work.

The browser page executes the task using the already-loaded shared Entity Core browser WebLLM model. It does not download or load a model automatically, switch providers, or use a cloud fallback. The user must load a model in Model Centre first. The first task tranche only analyzes source text and context explicitly supplied with the task; it does not independently fetch public web pages, repository contents or local files. Findings and supplied sources are labelled as such, and source authenticity is not inferred.

Allowed task types: `research`, `repository_inspection`, `code_review`, `document_processing`, `data_processing`, and `patch_proposal`. A patch proposal is text for review only. It is not applied to a repository or filesystem.

No arbitrary shell, terminal, code execution, application control, unrestricted phone storage, repository write, commit, merge, deployment, secret access, broker order, real-money trading, or paper trading is available through this protocol.

## RPC contract

| RPC | Purpose |
| --- | --- |
| `register_device_runner_device` | Pair an Android device and return a one-time token |
| `enqueue_device_runner_task` | Approve/queue a bounded task with idempotency and optional chat linkage |
| `claim_device_runner_task` | Claim one task and receive a five-minute lease (paired device token required) |
| `start_device_runner_task` | Start a claimed task (paired device token and lease required) |
| `heartbeat_device_runner_task` | Renew the canonical lease while the current native claim generation remains valid (30-second foreground heartbeat) |
| `checkpoint_device_runner_task` | Save ordered task progress and renew the lease (RPC exists; the current native executor does not emit progress checkpoints) |
| `complete_device_runner_task` | Store a bounded result and complete (paired device token and lease required) |
| `release_device_runner_task` | Pause/fail a task (paired device token and lease required) |
| `cancel_device_runner_task` | Cancel an owned task |
| `resume_device_runner_task` | Requeue an owned paused task on an active device |
| `revoke_device_runner_device` | Revoke a device and cancel its pending/running work |
| `list_device_runner_devices` | List owned devices without token hashes |
| `list_device_runner_tasks` | Read keyset-paginated task summaries, capped at 100 |
| `get_device_runner_task` | Read full owned task detail and result |

All account-facing reads are scoped by `public.current_user_id()`. Device and task tables deliberately have no direct authenticated SELECT grant: list/detail RPCs return explicit columns. No account-facing read returns `device_token_hash`, `device_token`, `lease_token`, or an active lease. Worker lifecycle methods require the per-device token and lease.

## Current native execution limits

- One task per device at a time.
- Queue polling interval: seven seconds.
- Native task execution hard limit: four minutes, beneath the five-minute database lease.
- The native loop sends `heartbeat_device_runner_task` every 30 seconds while an active foreground task is running. This renews/fences the canonical lease; it is not a resumable task-progress checkpoint. The separate `checkpoint_device_runner_task` RPC is present but the current native executor does not emit ordered progress records. The four-minute task ceiling, pause/release behavior and explicit resume remain in force.
- Input and result payloads are bounded by the database and client contract. Only whitelisted result fields are persisted.
- Paused task summaries are discovered from the owner-scoped list RPC when the companion refreshes status. A user can explicitly resume a paused task.
- If the account JWT expires or is revoked, worker API calls fail closed. The database lease expires if it cannot be released.
- Background execution is not enabled. Leaving the Activity foreground stops the queue.

## Protocol lifecycle

1. Pair the current Android device from an authenticated session using a stable random device UUID.
2. Store the one-time device token in Android Keystore; never put it in browser local storage or return it in list/detail APIs.
3. Load an approved browser-local model in Entity Core Model Centre.
4. Enter the task type, objective and supplied context. Press **Approve and queue task**. This explicit user action calls the owner-scoped enqueue RPC.
5. Start the foreground queue manually, or let the queue start as part of the explicit queue action. The native executor claims at most one task, validates its account/device/lease binding, and passes only token-free task content to Entity Core.
6. Entity Core processes the supplied context using the already-loaded local model, normalizes the structured result and returns it to the native bridge. Native code completes/releases the task using its private credentials.
7. Stop or background the app to pause active work. Resume paused work explicitly from the companion panel. Revoke a device to cancel its queued/running/paused tasks and erase local credentials.

## Database migration 0016

Source: `db/migrations/0016_device_runner_protocol.sql`.

The migration completed as a single transaction with 77 executable statements on the isolated Neon project `darkfinmo-auth-validation`, branch `darkfinmo-entity-core-candidate-e2e-2026-12-04`. It was run against this branch only after checking the candidate Render origin was included in that branch's Neon Auth trusted origins.

Verified on the isolated candidate branch:
- Four device-runner tables exist and have RLS enabled.
- Four owner-scoped SELECT policies exist.
- Sixteen protocol RPC/helper functions exist.
- Direct authenticated SELECT on device and task tables is denied.
- Anonymous execution of protected functions is denied.
- The five legacy tokenless worker RPC overloads are removed.
- Safe inputs pass; API-key fields, nested shell fields and unsafe objectives are rejected.
- All four tables were empty before and after applying the migration.

Production isolation was checked separately: the production Neon `main` branch still has none of the device-runner tables or claim RPCs. No production database change was made.

## Release and acceptance status

The Android source is merged into `main`, while the app and native Data API client remain pinned to the isolated candidate origin/host, never production. A successful source merge or debug APK build does not prove the candidate Render website and Neon branch are on matching versions. Verify candidate origin, trusted origin, Data API host and migration/RPC availability before pairing; production is outside this release scope.

Remaining release gates:
1. Pass GitHub typecheck, full test suite, production build, built-server/browser regression and Android debug APK build.
2. Review the complete PR and confirm the candidate database/API host and origin remain isolated.
3. Mirror/deploy the approved feature to the Render candidate only.
4. Install the resulting debug APK on a physical Android device. Verify pairing, task enqueue, claim, local model execution, completion, pause/resume, expiry, revocation and account isolation.
5. Only after physical-device acceptance consider a separate foreground-service design. This is not authorization to enable background execution.

No Play-signed APK, production deployment, Android background worker or physical-device acceptance is claimed by this source implementation.
