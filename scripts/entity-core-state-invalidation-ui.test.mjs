import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const [controls, chat, lock, channel, store] = await Promise.all([
  readFile(new URL("../src/entity-core-recovery-controls.tsx", import.meta.url), "utf8"),
  readFile(new URL("../src/entity-core-chat.tsx", import.meta.url), "utf8"),
  readFile(new URL("../src/entity-core-execution-lock.mjs", import.meta.url), "utf8"),
  readFile(new URL("../src/entity-core-state-invalidation.mjs", import.meta.url), "utf8"),
  readFile(new URL("../src/autonomous-entity-store.ts", import.meta.url), "utf8"),
]);

test("portable Entity Core restore delegates to the store's single shared-lock boundary", () => {
  assert.ok(controls.includes("restoreEntityCoreAccountRecoverySnapshot(preparedSnapshot"));
  assert.equal(controls.includes('taskId: "entity-core-recovery-restore"'), false,
    "the UI must not acquire a second exclusive lock around the store-level restore lock");
  assert.match(lock, /darkfinmo:entity-core:browser-profile-execution/);
});

test("portable Entity Core backup holds the profile lock while reading state and sidecar ledgers", () => {
  const backupLock = controls.indexOf('taskId: "entity-core-recovery-backup"');
  const snapshotRead = controls.indexOf("const [state, sidecars] = await Promise.all([");
  const backupDownload = controls.indexOf("downloadBackup(encrypted);");
  assert.ok(backupLock >= 0, "backup must acquire the profile lock");
  assert.ok(snapshotRead > backupLock, "task state and sidecars must be read while the lock is held");
  assert.ok(backupDownload > snapshotRead, "backup file must be created after the locked snapshot read");
  assert.match(controls, /backupLock\.release\(\)/);
});

test("successful recovery broadcasts a data-free invalidation after the IndexedDB restore commits", () => {
  const restoreStart = store.indexOf("export async function restoreEntityCoreAccountRecoverySnapshot(");
  const committedOwnerCheck = store.lastIndexOf("await requireCurrentOwner();");
  const broadcast = store.indexOf("broadcastEntityCoreStateInvalidation();", committedOwnerCheck);
  const release = store.indexOf("await recoveryLock.release();", broadcast);
  assert.ok(restoreStart >= 0 && broadcast > committedOwnerCheck && release > broadcast,
    "invalidation must be sent after the transaction commits and before the lock is released");
  const postStart = channel.indexOf("channel.postMessage(");
  const postEnd = channel.indexOf(");", postStart);
  assert.ok(postStart >= 0 && postEnd > postStart);
  assert.equal(channel.slice(postStart + "channel.postMessage(".length, postEnd),
    "{ type: INVALIDATION_TYPE, version: 1 }");
});

test("open Entity Core tabs wait for the shared lock before reloading and unsubscribe on unmount", () => {
  assert.ok(chat.includes("subscribeEntityCoreStateInvalidation(() => {"));
  const subscribe = chat.indexOf("subscribeEntityCoreStateInvalidation(() => {");
  const refreshLock = chat.indexOf('taskId: "entity-core-recovery-cross-tab-refresh"', subscribe);
  const reload = chat.indexOf("const state = await loadEntityState();", refreshLock);
  assert.ok(refreshLock > subscribe && reload > refreshLock,
    "the receiver must acquire the profile lock before reading the refreshed snapshot");
  assert.ok(chat.includes("waitForAvailable: true"));
  assert.ok(chat.includes("unsubscribeRecoveryInvalidation()"));
});
