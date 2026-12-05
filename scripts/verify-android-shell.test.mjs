import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = (path) => readFile(new URL("../" + path, import.meta.url), "utf8");

const [activity, vault, manifest, build, nativeApi, home, main, workflow, runnerApi, runnerLoop, chat, taskContract] = await Promise.all([
  read("android/app/src/main/java/com/darkfinmo/mobile/MainActivity.java"),
  read("android/app/src/main/java/com/darkfinmo/mobile/DeviceCredentialStore.java"),
  read("android/app/src/main/AndroidManifest.xml"),
  read("android/app/build.gradle"),
  read("src/device-runner-native.ts"),
  read("src/entity-core-home.tsx"),
  read("android/app/src/main/java/com/darkfinmo/mobile/MainActivity.java"),
  read(".github/workflows/android-companion.yml"),
  read("android/app/src/main/java/com/darkfinmo/mobile/DeviceRunnerApi.java"),
  read("android/app/src/main/java/com/darkfinmo/mobile/DeviceRunnerLoop.java"),
  read("src/entity-core-chat.tsx"),
  read("src/device-runner-task-contract.mjs"),
]);

test("Android WebView is pinned to the isolated DarkFinMo candidate origin", () => {
  assert.match(activity, /darkfinmo-entity-core-release-candidate\.onrender\.com/);
  assert.match(activity, /Collections\.singleton\(APP_ORIGIN\)/);
  assert.match(activity, /isMainFrame/);
  assert.match(activity, /isAppOrigin\(sourceOrigin\)/);
  assert.match(activity, /APP_HOST\.equalsIgnoreCase\(uri\.getHost\(\)\)/);
  assert.doesNotMatch(activity, /addJavascriptInterface/);
  assert.doesNotMatch(activity, /https:\/\/[^\s\"']+\.onrender\.com\/\*/);
});

test("WebView blocks cleartext, mixed content, file access and invalid TLS", () => {
  assert.match(activity, /setAllowFileAccess\(false\)/);
  assert.match(activity, /setAllowContentAccess\(false\)/);
  assert.match(activity, /MIXED_CONTENT_NEVER_ALLOW/);
  assert.match(activity, /handler\.cancel\(\)/);
  assert.match(manifest, /android:usesCleartextTraffic="false"/);
  assert.match(manifest, /android:allowBackup="false"/);
  assert.match(manifest, /android\.permission\.INTERNET/);
  assert.doesNotMatch(manifest, /MANAGE_EXTERNAL_STORAGE|READ_EXTERNAL_STORAGE|WRITE_EXTERNAL_STORAGE/);
  assert.doesNotMatch(activity, /file:\/\//);
});

test("native credentials are encrypted with an Android Keystore AES-GCM key", () => {
  for (const part of [
    "AndroidKeyStore",
    "KeyGenParameterSpec",
    "KeyProperties.BLOCK_MODE_GCM",
    "KeyProperties.ENCRYPTION_PADDING_NONE",
    'Cipher.getInstance("AES/GCM/NoPadding")',
    "GCMParameterSpec(128",
    "cipher.updateAAD(associatedData(name))",
    "Base64.encodeToString",
  ]) assert.ok(vault.includes(part), "credential vault must include " + part);
  assert.doesNotMatch(vault, /EncryptedSharedPreferences|Log\.[diew]/);
  assert.match(vault, /clearDevicePairing\(\)/);
  assert.match(vault, /sessionUser\.equals\(userId\)/);
});

test("native bridge does not return credentials or enable background execution", () => {
  assert.match(activity, /case "status\.get"/);
  assert.match(activity, /case "session\.store"/);
  assert.match(activity, /case "device\.store"/);
  assert.match(activity, /backgroundExecutionEnabled", false/);
  assert.match(activity, /credentialStore\.getStatus\(activeAccountId\)/);
  assert.match(activity, /"deviceId", status\.deviceId/);
  assert.match(activity, /message\.getType\(\) != WebMessageCompat\.TYPE_STRING/);
  assert.match(activity, /raw\.length\(\) > 16_384/);
  assert.match(nativeApi, /storeCurrentSessionOnDevice/);
  assert.match(nativeApi, /session\.token/);
  assert.doesNotMatch(nativeApi, /session\.access_token/);
  assert.match(nativeApi, /session\.expiresAt/);
  assert.doesNotMatch(nativeApi, /session\.expires_at/);
  assert.match(nativeApi, /valid, unexpired JWT/);
  assert.match(vault, /isJwtCurrent\(accessToken\)/);
  assert.match(vault, /claims\.opt\("exp"\)/);
  assert.match(nativeApi, /storeDevicePairingOnDevice/);
  assert.match(nativeApi, /pairNativeDeviceRunner/);
  assert.match(nativeApi, /register_device_runner_device/);
  assert.match(nativeApi, /revoke_device_runner_device/);
  assert.match(home, /Pair this Android device/);
  assert.match(home, /Revoke device/);
  assert.match(home, /Background execution is not enabled/);
  assert.match(vault, /activeAccountId\.equals\(sessionUser\)/);
  assert.match(vault, /deviceId/);
  assert.match(nativeApi, /registrationAttempted/);
  assert.match(nativeApi, /Best-effort cleanup after a failed pairing attempt/);
  assert.match(nativeApi, /No device was paired/);
  assert.doesNotMatch(nativeApi, /localStorage/);
  assert.match(home, /Account confirmation required/);
  assert.doesNotMatch(nativeApi, /storeCurrentSessionOnDevice\(\);/);
  assert.match(home, /getNativeDeviceRunnerStatus/);
  assert.match(home, /Background execution is not enabled/);
  assert.match(main, /ViewCompat\.setOnApplyWindowInsetsListener/);
});

test("Phase 2 has no worker, service, scheduler or broad file permission", () => {
  assert.doesNotMatch(build, /androidx\.work|foregroundService|FOREGROUND_SERVICE/);
  assert.match(build, /compileSdk 36/);
  assert.match(build, /minSdk 26/);
  assert.match(build, /targetSdk 36/);
  assert.doesNotMatch(manifest, /FOREGROUND_SERVICE|READ_MEDIA|MANAGE_EXTERNAL_STORAGE/);
  assert.match(activity, /backgroundExecutionEnabled", false/);
});

test("foreground runner API is pinned to the isolated Neon candidate and allowlisted RPCs", () => {
  assert.match(build, /ep-wandering-star-aohabc9j\.apirest\.c-2\.ap-southeast-1\.aws\.neon\.tech/);
  assert.match(runnerApi, /ep-wandering-star-aohabc9j\.apirest\.c-2\.ap-southeast-1\.aws\.neon\.tech/);
  assert.match(runnerApi, /claim_device_runner_task/);
  assert.match(runnerApi, /start_device_runner_task/);
  assert.match(runnerApi, /complete_device_runner_task/);
  assert.match(runnerApi, /release_device_runner_task/);
  assert.match(runnerApi, /ALLOWED_RPCS/);
  assert.match(runnerApi, /setInstanceFollowRedirects\(false\)/);
  assert.match(runnerApi, /MAX_RESPONSE_BYTES = 16_384/);
  assert.match(runnerApi, /credentials\.sessionToken/);
  assert.doesNotMatch(runnerApi, /darkfinmo-production|http:\/\//);
  assert.match(build, /darkfinmo-entity-core-release-candidate\.onrender\.com/);
});

test("native runner binds claimed work to the current account and device and keeps lease secrets native", () => {
  assert.match(runnerLoop, /expectedAccountId\.equals\(accountId\)/);
  assert.match(runnerLoop, /expectedAccountId\.equals\(approvedByAccountId\)/);
  assert.match(runnerLoop, /expectedDeviceId\.equals\(deviceId\)/);
  assert.match(runnerLoop, /leaseOwner\.equals\(expectedDeviceId\)/);
  assert.match(runnerLoop, /ALLOWED_TASK_TYPES/);
  assert.match(runnerLoop, /MAX_TASK_RUNTIME_MS = 4 \* 60_000/);
  const payloadBuilder = runnerLoop.slice(runnerLoop.indexOf("JSONObject toPagePayload"), runnerLoop.indexOf("\n        }", runnerLoop.indexOf("JSONObject toPagePayload")));
  assert.match(payloadBuilder, /taskId/);
  assert.match(payloadBuilder, /input/);
  assert.doesNotMatch(payloadBuilder, /leaseToken|deviceToken|leaseExpiresAt/);
  assert.match(activity, /case "runner\.start"/);
  assert.match(activity, /case "runner\.stop"/);
  assert.match(activity, /case "runner\.complete"/);
  assert.match(activity, /case "runner\.fail"/);
  assert.match(activity, /onPause\(\)[\s\S]*deviceRunnerLoop\.stop\(\)/);
  assert.match(activity, /backgroundExecutionEnabled", false/);
  assert.match(vault, /isJwtCurrent\(sessionToken, 330L\)/);
  assert.match(vault, /boolean hasLeaseWindow\(\)/);
  assert.match(runnerLoop, /credentials\.hasLeaseWindow\(\)/);
  assert.match(runnerLoop, /previous\.isAlive\(\)/);
  assert.match(runnerLoop, /actionExecutor\.shutdownNow\(\)/);
  assert.match(activity, /case "credentials\.clear":[\s\S]*deviceRunnerLoop\.stop\(\)/);
  assert.match(activity, /onDestroy\(\)[\s\S]*deviceRunnerLoop\.close\(\)/);
});

test("Entity Core requires an explicitly loaded local model and user approval for foreground tasks", () => {
  assert.match(home, /Approve and queue task/);
  assert.match(home, /Resume paused task/);
  assert.match(home, /Load an approved local model/);
  assert.match(home, /listNativeDeviceRunnerTasks/);
  assert.match(nativeApi, /enqueue_device_runner_task/);
  assert.match(nativeApi, /list_device_runner_tasks/);
  assert.match(nativeApi, /resume_device_runner_task/);
  assert.match(chat, /executeEntityCoreDeviceTask/);
  assert.match(chat, /sharedEntityCoreModelCentre\.generate/);
  assert.match(chat, /status\.providerKind === "browser-local"/);
  assert.match(chat, /status\.executionLocation === "browser"/);
  assert.match(chat, /providerId: status\.providerId/);
  assert.match(chat, /response\.providerKind !== "browser-local"/);
  assert.match(chat, /normalizeDeviceRunnerResult/);
  assert.match(taskContract, /cloudFallbackUsed: false/);
  assert.match(home, /Sources must be supplied in the task context/);
  assert.match(home, /Background execution is not enabled/);
  assert.doesNotMatch(home, /FOREGROUND_SERVICE|WorkManager/);
});

test("Android CI uses pinned actions and builds a debug APK artifact", () => {
  for (const sha of [
    "3d3c42e5aac5ba805825da76410c181273ba90b1",
    "b6effb05e454b25005698d916606bdc6ffcbf961",
    "be39fa834029ff78f1a44aa3bb0819b8fc2bd8fd",
    "8da46b539cd8fe6ab27ca75128919a18d757604c",
    "b7c566a772e6b6bfb58ed0dc250532a479d7789f",
  ]) assert.ok(workflow.includes("@" + sha), "workflow must pin action " + sha);
  assert.match(workflow, /platforms;android-36 build-tools;36\.0\.0/);
  assert.match(build, /androidx\.core:core:1\.17\.0/);
  assert.doesNotMatch(build, /androidx\.core:core:1\.19\.1/);
  assert.doesNotMatch(workflow, /android-37|channel=3/);
  assert.match(workflow, /gradle-version: 9\.3\.1/);
  assert.match(workflow, /working-directory: android/);
  assert.match(workflow, /:app:assembleDebug/);
  assert.match(workflow, /android\/app\/build\/outputs\/apk\/debug\/app-debug\.apk/);
});

test("native shell only uses the existing candidate build target", () => {
  assert.match(build, /darkfinmo-entity-core-release-candidate\.onrender\.com/);
  assert.doesNotMatch(build, /darkfinmo-production\.onrender\.com/);
});
