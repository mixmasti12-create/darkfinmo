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
- No app-store signing or Play publication. The workflow is configured to build a debug APK artifact, but no APK has been produced or verified yet because GitHub Actions has failed before assigning a runner.

The access token is stored only when a future explicit pairing/enable action invokes storeCurrentSessionOnDevice(). It is never called automatically. Both the JavaScript handoff and native vault require a compact three-part JWT and reject an opaque session-cookie identifier. The handoff reads Neon’s Supabase-compatible `session.access_token` and `session.expires_at`; the native vault also parses the JWT `exp` claim and refuses expired or nearly expired tokens. This is an expiring access-token snapshot only; no refresh token is exposed by the current Neon Auth session contract. It is not a durable background authentication mechanism. WorkManager and foreground task execution must remain disabled until native session renewal has a separately reviewed design and test. Device pairing data is accepted only when its account ID matches the stored session owner. A confirmed sign-out event clears the stored session and pairing credentials. The native bridge never sends credential values back to JavaScript.

## Build

The Android module uses Android Gradle Plugin 9.1.1, Gradle 9.3.1, JDK 17, compileSdk 36 with targetSdk 36 (minimum Android 8.0 / API 26) and AndroidX WebKit 1.18.0. A GitHub Actions workflow is configured to build app-debug.apk and upload it as a short-retention artifact. No APK has been produced: the recent private-repository jobs failed before runner assignment (runner_id 0, zero steps), and the latest branch commit has no associated build run.

The APK points at the existing isolated release-candidate URL. It does not point at production. The current candidate website has not been redeployed with the feature branch, so the app shell can display the candidate website but its Phase 1 runner protocol is not yet exposed through the hosted UI.

## Phase 3 pairing UI — source implementation added

The Android companion now exposes an account-owned pairing panel inside Entity Core:

- The panel is rendered only when the exact-origin native bridge is present.
- Pairing is an explicit user action. It reads the current signed-in Neon Auth identity, stores the short-lived access-token snapshot in Android Keystore, calls the owner-scoped register RPC, and transfers the one-time 64-character device token directly into Keystore without browser storage.
- The native status call compares the active web account ID with the account ID bound to the encrypted device credentials. It returns the non-secret device UUID only to the trusted origin; it never returns the device token.
- Revocation calls the owner-scoped database RPC first, then clears the local Keystore credentials. Account mismatch blocks both pairing and revocation until the original account signs in.
- Failed or incomplete pairing attempts best-effort revoke the server record and clear local credentials.

The source still requires GitHub CI, Android APK build and browser acceptance. Migration 0016 remains unapplied to the candidate database, so the candidate UI must report pairing as unavailable until its exact isolated database has been migrated and acceptance-tested. Do not apply migration 0016 to production.

## Next phase

Only after Phase 3 is verified against a migrated isolated database and a physical Android device should Phase 4 add allowlisted task executors. WorkManager/foreground-session controls remain separate Phase 5 work. Background execution is still disabled; no task worker, service, scheduler, boot receiver or polling loop is added by Phase 3.
