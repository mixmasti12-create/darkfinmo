# DarkFinMo Android companion — Phase 2

Status: source for the native Android shell, account/device pairing, foreground-only task execution and the optional Termux local Model Centre bridge is under review in PR #173. GitHub Android shell tests and the debug APK build have passed on the current reviewed revision; the full application/browser and CircleCI gates are still being verified. No physical-device test is claimed. Background execution remains **disabled**.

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

The APK points at the isolated release-candidate URL. It does not point at production. The candidate website is currently deployed from the previous approved source snapshot; PR #173 has not been mirrored or deployed. A physical-device run is required to verify that the new UI, exact-origin bridge, Android network policy and Termux service work together.

## Phase 3 pairing UI — source implementation added

The Android companion now exposes an account-owned pairing panel inside Entity Core:

- The panel is rendered only when the exact-origin native bridge is present.
- Pairing is an explicit user action. It reads the current signed-in Neon Auth identity, stores the short-lived access-token snapshot in Android Keystore, calls the owner-scoped register RPC, and transfers the one-time 64-character device token directly into Keystore without browser storage.
- The native status call compares the active web account ID with the account ID bound to the encrypted device credentials. It returns the non-secret device UUID only to the trusted origin; it never returns the device token.
- Revocation calls the owner-scoped database RPC first, then clears the local Keystore credentials. Account mismatch blocks both pairing and revocation until the original account signs in.
- Failed or incomplete pairing attempts best-effort revoke the server record and clear local credentials.

Source and Android verification for the prior pairing release passed. PR #173 extends the native pairing with the local Termux model bridge; its new APK and website integration are not a production release, and candidate deployment remains a separate gate. The device-runner tables and account-owned RPCs are present on isolated Neon validation branches, but the exact Neon branch currently bound to the Render candidate has not yet been independently confirmed. Pairing must fail closed if its RPCs are missing. No migration has been applied to production.

## Phase 4 — bounded foreground task executor (source implementation)

The new feature branch adds:
- A native Data API client pinned to the isolated candidate Neon endpoint and an allowlist of claim, start, complete and release RPCs.
- Native account/device/lease validation. The five-minute lease token and per-device token remain in Android process memory/Keystore and are never transferred to the web page.
- A manually started foreground queue poller. It claims one of the six database-allowlisted task types, enforces a four-minute task limit and releases unfinished work when the Activity pauses.
- Explicit Entity Core task approval, supplied-context validation, and local model execution through the explicitly selected browser WebLLM or account-paired Termux provider. Termux model assignment is per registered Agent OS identity; no automatic model load or cloud fallback.
- Structured, bounded result normalization and explicit paused-task discovery/resume.

The source does not yet send periodic checkpoint RPCs. The first tranche relies on the four-minute task ceiling under the five-minute lease. Only user-supplied context is analyzed; the executor does not independently fetch web pages, repository contents or local files. The current PR #173 Android debug APK includes the foreground bridge and Termux Model Centre source after the Android build passes; it remains a debug artifact and has not been installed or tested on a physical phone.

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
