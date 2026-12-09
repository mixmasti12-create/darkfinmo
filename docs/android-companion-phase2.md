# DarkFinMo Android companion — Phase 2

Status: the native Android shell, account/device pairing, foreground-only device runner and optional Termux local Model Centre bridge are merged into `main` (foreground executor PR #171; Termux bridge PR #173; canonical lease-heartbeat/fencing PR #189). The Android Companion workflow runs native security regression checks and builds a debug APK. The Android build passed on the main source baseline in GitHub Actions run [48323934985](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48323934985). This is a debug build, not a Play-signed release or a physical-device test. The app remains candidate-pinned; matching candidate website/database configuration and physical-device acceptance are release gates. Background execution remains **disabled**.

## What this phase adds

- A native Android application module that hosts the existing Entity Core website in a WebView.
- Exact-origin WebMessageListener bridge for https://darkfinmo-entity-core-release-candidate.onrender.com. The bridge is injected only for that origin and rejects messages from subframes or other origins.
- HTTPS-only main-frame navigation. External HTTPS links open in the device browser; other schemes are blocked.
- Mixed content, local file access, content URI access and broad device-storage permissions remain disabled. A narrowly scoped Android network-security exception permits native Java traffic to `127.0.0.1` only for the explicit Termux companion; other cleartext traffic remains blocked.
- Android Keystore AES-256-GCM encryption for the account access token and one-time device pairing token. Stored ciphertext is app-private and bound to its credential name with AES-GCM additional authenticated data. Backup is disabled.
- The JavaScript module exposes explicit calls to save the active Neon session or device-pairing token. Nothing is copied automatically on sign-in or page load.

## What is deliberately not enabled yet

- No WorkManager job, foreground service, boot receiver or background executor. The new foreground poller is started only by an explicit user action and stops from Activity.onPause().
- No arbitrary shell, application control, file-system access, repository write, commit, merge, deployment, secret access, broker order or trading.
- The foreground queue client and allowlisted task executor run only after explicit user approval and while the Activity is foregrounded. The Termux Model Centre bridge is separate from the queue poller. The status response continues to report `backgroundExecutionEnabled: false`.
- No app-store signing or Play publication. A debug APK has been built and uploaded as a short-retention GitHub Actions artifact; it is not a signed Play release.

The access token is stored only after an explicit pairing/session-store action. Both the JavaScript handoff and native vault require a compact three-part JWT and reject an opaque session-cookie identifier. The handoff reads Neon Auth SDK `session.token` and Date-valued `session.expiresAt`; the native vault parses the JWT `exp` claim and rejects expired tokens. No refresh token is exposed by the current Neon Auth session contract. While the foreground queue is active, the visible web session refreshes the Keystore JWT snapshot once per minute; the native executor requires at least 330 seconds remaining before claiming work. This is a foreground refresh mechanism, not durable background authentication. Device pairing data is accepted only when its account ID matches the stored session owner. A confirmed sign-out event clears the stored session and pairing credentials. The native bridge never sends credential values back to JavaScript.

## Build

The Android module uses Android Gradle Plugin 9.1.1, Gradle 9.3.1, JDK 17, compileSdk 36 with targetSdk 36 (minimum Android 8.0 / API 26), AndroidX Core 1.17.0 and AndroidX WebKit 1.18.0. GitHub Actions run [47433779369](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47433779369) passed the seven Android shell security tests, installed the stable API 36 SDK, built `:app:assembleDebug` and uploaded artifact **darkfinmo-android-debug** (2,409,452 bytes; expires 9 December 2026). This verifies the debug build, not a Play-signed release or a physical-device install.

On the same PR head, full GitHub CI (typecheck, all tests, production build, built-server smoke and full browser regression), the expanded Mission Control/Entity Core and authenticated mock-account browser workflow, CircleCI, and the isolated Agent OS Function bundle/standalone-entry test all passed. The Agent OS bundle was published to its dedicated build-artifact branch; this did not activate a worker.

The Android app is pinned to the isolated release-candidate origin and candidate Neon Data API; it does not point at production. A code merge or successful debug APK build does not prove that the candidate website and the exact Neon branch bound to that candidate are running matching versions. Confirm the candidate origin, trusted origin, Data API host and device-runner migration/RPC availability before pairing. A physical-device run is still required to verify the UI, exact-origin bridge, Android network policy, foreground runner and Termux service together.

## Phase 3 pairing UI — source implementation added

The Android companion now exposes an account-owned pairing panel inside Entity Core:

- The panel is rendered only when the exact-origin native bridge is present.
- Pairing is an explicit user action. It reads the current signed-in Neon Auth identity, stores the short-lived access-token snapshot in Android Keystore, calls the owner-scoped register RPC, and transfers the one-time 64-character device token directly into Keystore without browser storage.
- The native status call compares the active web account ID with the account ID bound to the encrypted device credentials. It returns the non-secret device UUID only to the trusted origin; it never returns the device token.
- Revocation calls the owner-scoped database RPC first, then clears the local Keystore credentials. Account mismatch blocks both pairing and revocation until the original account signs in.
- Failed or incomplete pairing attempts best-effort revoke the server record and clear local credentials.

Source for the prior pairing release and PR #173's optional Termux local Model Centre bridge is merged. The account/device pairing and foreground queue remain explicitly user-initiated. Migration `0016_device_runner_protocol.sql` has been applied and verified on an isolated Neon validation branch only; no production migration is authorized or implied. Independently confirm the exact Neon branch and RPC availability for the candidate Render origin before device pairing. Pairing must fail closed when required RPCs or trusted-origin configuration are absent.

## Phase 4 — bounded foreground task executor (source implementation)

The new feature branch adds:
- A native Data API client pinned to the isolated candidate Neon endpoint and an allowlist of claim, start, complete and release RPCs.
- Native account/device/lease validation. The five-minute lease token and per-device token remain in Android process memory/Keystore and are never transferred to the web page.
- A manually started foreground queue poller. It claims one of the six database-allowlisted task types, enforces a four-minute task limit and releases unfinished work when the Activity pauses.
- Explicit Entity Core task approval, supplied-context validation, and local model execution through the explicitly selected browser WebLLM or account-paired Termux provider. Termux model assignment is per registered Agent OS identity; no automatic model load or cloud fallback.
- Structured, bounded result normalization and explicit paused-task discovery/resume.

The native runner renews its canonical task lease every 30 seconds through `heartbeat_device_runner_task` (PR #189) and enforces a four-minute task ceiling beneath the five-minute lease. This heartbeat is lease ownership/fencing, not a resumable progress checkpoint: the current native executor does not emit the separate ordered `checkpoint_device_runner_task` progress RPC. Work that is interrupted is released/paused and must be explicitly resumed; the heartbeat does not make an in-flight model operation recoverable from arbitrary process loss. Only user-supplied context is analyzed; the executor does not independently fetch web pages, repository contents or local files. The Android debug APK is built by CI but has not been accepted on a physical device.

## Remaining release gates

1. Pass GitHub typecheck, full tests, production build, browser regression and Android debug APK build.
2. Mirror/deploy the approved feature branch to the isolated Render candidate only.
3. Install the new APK on a physical device and verify pairing, explicit enqueue, task claim, local inference, completion, pause/resume, token expiry, revocation and account isolation.
4. Consider a separately reviewed foreground-service design only after physical-device acceptance. Background execution remains disabled; no WorkManager worker, foreground service or boot receiver is included.


## PR #173 — optional Termux local Model Centre bridge

The reviewed implementation adds an opt-in path from the Android companion to a Termux Agent OS running on the same phone:

1. Install the Termux prerequisites with `scripts/termux-install.sh`.
2. Download the small GGUF model using `scripts/termux-download-small-model.sh`.
3. Start the local runtime with `scripts/termux-phone-start.sh` and keep the Termux session open.
4. Copy the 64-character local bearer displayed in that Termux session into the Android companion's password field. It is stored in Android Keystore against the currently signed-in account; it is never placed in browser storage or returned to JavaScript.
5. Select an installed model and explicitly assign it to a registered local Agent OS identity. Commander must have an installed assignment before Termux can become the Entity Core chat provider. Other specialist tasks require their own available assignment.
6. Switch between the browser WebLLM provider and Termux explicitly. Browser WebLLM remains the default, and a local-provider failure does not silently reroute inference to another model or a hosted API.

The native bridge is hard-coded to `http://127.0.0.1:4317` and allowlists only status, inspection, model assignments, explicit model assignment and structured inference requests. Android cleartext traffic remains blocked except for the loopback IP. The Termux CORS allowlist is limited to the isolated candidate origin. Unpairing is account-owner checked. The worker remains disabled, and Termux is a foreground local inference companion, not an unattended background agent.

The Agent OS exposed by Termux currently has five persisted finance-only identities (Commander, Data Scout, Quant Strategist, Risk Auditor and the legacy UX/News Intelligence identity). This does not create or replace the separate Evolution Agent or the broader Entity Core agent roster.
