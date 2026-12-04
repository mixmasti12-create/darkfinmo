# DarkFinMo Android companion — Phase 2

Status: native shell and secure bridge scaffold. Background task execution is **not enabled**.

## What this phase adds

- A native Android application module that hosts the existing Entity Core website in a WebView.
- Exact-origin WebMessageListener bridge for https://darkfinmo-entity-core-release-candidate.onrender.com. The bridge is injected only for that origin and rejects messages from subframes or other origins.
- HTTPS-only main-frame navigation. External HTTPS links open in the device browser; other schemes are blocked.
- No cleartext traffic, mixed content, local file access, content URI access or broad device-storage permissions.
- Android Keystore AES-256-GCM encryption for the account access token and one-time device pairing token. Stored ciphertext is app-private and bound to its credential name with AES-GCM additional authenticated data. Backup is disabled.
- The JavaScript module exposes explicit calls to save the active Neon session or device-pairing token. Nothing is copied automatically on sign-in or page load.

## What is deliberately not enabled yet

- No WorkManager job, foreground service, boot receiver, polling loop or background executor.
- No arbitrary shell, application control, file-system access, repository write, commit, merge, deployment, secret access, broker order or trading.
- No task is claimed or run by this APK. The status response explicitly reports backgroundExecutionEnabled: false.
- No app-store signing or Play publication. A debug APK has been built and uploaded as a short-retention GitHub Actions artifact; it is not a signed Play release.

The access token is stored only when a future explicit pairing/enable action invokes storeCurrentSessionOnDevice(). It is never called automatically. Both the JavaScript handoff and native vault require a compact three-part JWT and reject an opaque session-cookie identifier. The handoff reads Neon Auth SDK `session.token` and Date-valued `session.expiresAt`; the native vault also parses the JWT `exp` claim and refuses expired or nearly expired tokens. This is an expiring access-token snapshot only; no refresh token is exposed by the current Neon Auth session contract. It is not a durable background authentication mechanism. WorkManager and foreground task execution must remain disabled until native session renewal has a separately reviewed design and test. Device pairing data is accepted only when its account ID matches the stored session owner. A confirmed sign-out event clears the stored session and pairing credentials. The native bridge never sends credential values back to JavaScript.

## Build

The Android module uses Android Gradle Plugin 9.1.1, Gradle 9.3.1, JDK 17, compileSdk 36 with targetSdk 36 (minimum Android 8.0 / API 26), AndroidX Core 1.17.0 and AndroidX WebKit 1.18.0. GitHub Actions run [47434461630](https://github.com/mixmasti12-create/darkfinmo/actions/runs/47434461630) passed the seven Android shell security tests, installed the stable API 36 SDK, built `:app:assembleDebug` and uploaded artifact **darkfinmo-android-debug** (2,409,445 bytes; expires 9 December 2026). This verifies the debug build, not a Play-signed release or a physical-device install.

On the same PR head, full GitHub CI (typecheck, all tests, production build, built-server smoke and full browser regression), the expanded Mission Control/Entity Core and authenticated mock-account browser workflow, CircleCI, and the isolated Agent OS Function bundle/standalone-entry test all passed. The Agent OS bundle was published to its dedicated build-artifact branch; this did not activate a worker.

The APK points at the isolated release-candidate URL, not production. The Render candidate is live on `release/entity-core-main-2026-12-04` at commit `422269c523395522d547980768c8d03441788ae8`. Its health endpoint confirms `runtimeMatchesBuild: true`, and the candidate release tree matches merged GitHub main across all 475 file blobs. The hosted candidate therefore includes the Phase 3 pairing UI. Physical-device pairing and the exact Neon branch binding still require acceptance.

## Phase 3 pairing UI — source implementation added

The Android companion now exposes an account-owned pairing panel inside Entity Core:

- The panel is rendered only when the exact-origin native bridge is present.
- Pairing is an explicit user action. It reads the current signed-in Neon Auth identity, stores the short-lived access-token snapshot in Android Keystore, calls the owner-scoped register RPC, and transfers the one-time 64-character device token directly into Keystore without browser storage.
- The native status call compares the active web account ID with the account ID bound to the encrypted device credentials. It returns the non-secret device UUID only to the trusted origin; it never returns the device token.
- Revocation calls the owner-scoped database RPC first, then clears the local Keystore credentials. Account mismatch blocks both pairing and revocation until the original account signs in.
- Failed or incomplete pairing attempts best-effort revoke the server record and clear local credentials.

Source CI, Android APK build and automated browser acceptance have passed. The latest debug APK artifact was uploaded by workflow run `47434461630` (2,409,445 bytes; expires 9 December 2026). The candidate website is already live with the Phase 3 source tree, and Render reports matching build/runtime commits. Device-runner tables and account-owned RPCs are present on isolated Neon validation branches, but the exact Neon branch bound to the Render candidate is not independently confirmed. Pairing must fail closed if its RPCs are missing. No migration has been applied to production.

## Next phase

Only after Phase 3 is verified against a migrated isolated database and a physical Android device should Phase 4 add allowlisted task executors. WorkManager/foreground-session controls remain separate Phase 5 work. Background execution is still disabled; no task worker, service, scheduler, boot receiver or polling loop is added by Phase 3.
