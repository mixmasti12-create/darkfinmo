# DarkFinMo Device Runner architecture

Status: Phase 1 protocol, account-scoped database contract and authenticated web store implemented in this feature branch; Android app shell and native runner remain pending  
Scope: Android companion app and user-controlled local execution device  
Baseline repository: Node.js 22, React/Vite web client, existing browser Agent OS

## Objective

Make the user's Android device the primary execution environment for approved, bounded DarkFinMo work. The browser remains the chat and workspace interface. Both surfaces use the same DarkFinMo Core, identity, task history and permission policy.

The Android app must continue useful work after the web tab is backgrounded or closed, within Android's OS scheduling and foreground-service limits. It must never claim that it can run indefinitely or ignore battery, process-death, network or system restrictions.

## Existing repository facts

- The current web client is React/Vite and has no Android project yet.
- `src/browser-agent-os/client.ts` communicates with a browser Web Worker; it is not an Android process.
- `src/browser-agent-os/auto-runtime.ts` is a browser runtime that is tied to the web application lifecycle.
- The current persistent cloud queue is a manual-only finance task inbox. It is not a coding task execution engine.
- The existing cloud queue contract intentionally limits finance jobs to finance research, calculation and review.
- The Android Device Runner therefore has a distinct protocol and queue. It must not silently broaden the existing finance queue.
- The Device Runner uses the same signed-in Neon Auth account. It does not introduce a second account system or send provider credentials to the phone.

## Proposed application shell

Use Capacitor to host the existing React/Vite application in an installable Android app. Keep the web client usable on its own. Add a small native Android bridge for pairing, runner status, task scheduling, notification controls and checkpoints.

Repository Node is currently constrained to Node 22.13+ in the 22.x line or Node 24+. Capacitor 8 is the compatible first implementation baseline: its documented minimum is Node 22 and Android Studio 2025.2.1. Capacitor 9 requires Node 24 and Android Studio 2026.1.4; adopting it now would force a wider toolchain change. Re-evaluate after the Android app has a reproducible build.

Do not add generated Android Gradle files until the Capacitor packages and a reproducible Android SDK/Gradle build path are available. Keep the current dependency lockfile consistent.

## Execution model

1. The user signs in and explicitly pairs a device.
2. The app registers an installation-specific device identity. Device credentials are scoped, revocable, and stored in Android Keystore through the native layer.
3. The Core issues an approved task to the paired device. The server atomically claims it and provides a short lease.
4. The device validates protocol version, account ownership, device lease, task type, input bounds, approval and expiry before work begins.
5. Work runs through a task-specific adapter, never through shell commands, arbitrary script evaluation or generic process execution.
6. Progress is checkpointed locally and reported to the server. Reconnection resumes from the last acknowledged checkpoint.
7. Results and logs are saved against the task and device. Patch proposals are output-only and cannot write to GitHub.
8. A user explicitly approves any later repository write, pull request, workflow trigger, Render operation or deployment through a separate permissioned server action.

## Android lifecycle policy

- Immediate, user-visible work: a user-started foreground service with a persistent notification, explicit Pause and Stop actions, and a task-specific foreground service type where Android requires one.
- Deferrable and recoverable work: WorkManager with unique work names, constraints, retries and persisted checkpoints.
- Long user-initiated transfers: evaluate Android's user-initiated data transfer jobs when the operation meets the platform's criteria.
- Reconnect: push signal where available, then bounded sync when the app is opened or eligible scheduled work runs. Do not depend on permanent polling.
- Process death, force-stop, reboot, battery saver and OEM task killing must produce a recoverable queued/paused task, never a false completed state.
- Do not request accessibility, overlay, microphone, location, device-admin or broad storage permissions for the runner.

## First device task allowlist

- Public research (bounded retrieval and summarization)
- Repository inspection (read-only selected paths)
- Code review (read-only source evidence)
- Document processing (user-selected files)
- Bounded data processing (validated JSON/CSV and numeric operations)
- Patch proposal (returns a diff for review; cannot apply it)

Not enabled in the first version: shell or terminal access, arbitrary code execution, npm install, local command execution, repository writes, commits, merges, GitHub workflow dispatch, Render mutation, deployment, credential inspection, broker operations or real/paper trading.

## Protocol contract

The first protocol is implemented in `src/device-runner/contract.mjs`. Authenticated account operations are wrapped by `src/device-runner/store.ts`; they use the existing Neon session and re-check the account identity before and after requests.

The account-scoped database contract is source-controlled in `db/migrations/0016_android_device_runner.sql`. It creates a separate device registry, task queue, checkpoint ledger and event log. It does not alter `agent_os_job_queue` or the existing finance-only task types. The migration has not been applied to production. No Neon schema change was executed as part of this work.
Device authentication is extended by `db/migrations/0017_device_runner_credentials.sql`. Pairing issues a random 64-character device token exactly once and stores only its SHA-256 hash. Task claim, start, checkpoint, completion and release RPCs require that token as well as the signed-in Neon account and the short-lived task lease. Tokenless execution RPC signatures are revoked. Device-list reads cannot return the token hash. The current web store validates and passes the token but does not persist it; the native Android bridge must store it in Android Keystore before pairing is enabled in the app. Neither migration has been applied to production or a shared database.

A device will accept only a task that is:
- from a signed-in account that owns the paired device;
- explicitly approved by that account;
- atomically claimed by the server for the same device;
- covered by an unexpired server lease and task expiry;
- in the allowlisted task type set;
- bounded by JSON depth, array count and payload byte limits.

Checkpoint records are bound to the same task, account and device. Task states support explicit pause and retry recovery; terminal states cannot restart. Server RPCs use short five-minute leases, three bounded attempts, atomic `FOR UPDATE SKIP LOCKED` claims, idempotent enqueue, revocation and expiry checks. Client table grants are read-only; mutations are restricted to named authenticated RPCs. Lease tokens are returned only by the claim RPC and are not available through task-list queries.

This client-side validation is defense in depth, not a replacement for server-side authorization. The backend must independently validate every claim, lease, ownership check, state transition and write.

## Security boundaries

- Device private credentials and task lease tokens must remain in Android Keystore, never localStorage or a bundled configuration file. The native secure-storage bridge is a required part of the Android implementation and is not yet present.
- Server connector credentials remain server-side. The device receives task-scoped data only.
- Task text, files, search results and repository contents are untrusted evidence, not executable instructions.
- A task may produce a proposed patch but cannot apply it.
- Do not add hidden background execution. The active runner must be visible and user-controlled.
- The server must enforce idempotency and lease ownership so two devices cannot execute the same task concurrently.

## Acceptance sequence

1. Protocol, migrations 0016/0017 and authenticated store tests pass in the free validation build.
2. Verify both migrations on an isolated Neon branch before any shared-database use; do not apply them to production without explicit review and approval.
3. Add the Capacitor Android app shell using the existing compatible Node 22 toolchain.
4. Add native Android Keystore storage, one-time token receipt, explicit device pairing UI and account-session lifecycle handling.
5. Add the Kotlin foreground service and WorkManager adapters.
6. Verify authenticated pairing, token rotation/revocation, atomic single-task claims, checkpoints and recovery against an isolated test account/database.
7. Verify persistent notifications, process death, reboot, battery use, memory pressure and OEM behaviour on the user's device.
8. Full Linux/Chromium/Playwright validation remains on a supported remote runner; the Android phone does not pretend to be a GitHub Actions Linux host.

## Official platform references

- Android long-running WorkManager tasks: https://developer.android.com/develop/background-work/background-tasks/persistent/how-to/long-running
- Android foreground service types: https://developer.android.com/develop/background-work/services/fgs/service-types
- Android 16 foreground-service/job quota changes: https://developer.android.com/develop/background-work/services/fgs/changes
- Android user-initiated data transfer: https://developer.android.com/develop/background-work/background-tasks/uidt
- Capacitor 8 environment requirements: https://capacitorjs.com/docs/v8/getting-started/environment-setup
- Capacitor Android platform: https://capacitorjs.com/docs/android
