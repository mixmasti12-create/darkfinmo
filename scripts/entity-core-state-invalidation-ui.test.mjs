import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const [controls, chat, lock, channel] = await Promise.all([
  readFile(new URL("../src/entity-core-recovery-controls.tsx", import.meta.url), "utf8"),
  readFile(new URL("../src/entity-core-chat.tsx", import.meta.url), "utf8"),
  readFile(new URL("../src/entity-core-execution-lock.mjs", import.meta.url), "utf8"),
  readFile(new URL("../src/entity-core-state-invalidation.mjs", import.meta.url), "utf8"),
]);

test("portable Entity Core restore acquires the same exclusive browser-profile lock as task execution", () => {
  assert.match(controls, /import\s*\{\s*acquireEntityTaskExecutionLock\s*\}\s*from\s*["']\.\/entity-core-execution-lock\.mjs["']/);
  const lockAcquire = controls.indexOf("await acquireEntityTaskExecutionLock({");
  const restore = controls.indexOf("await restoreEntityCoreAccountRecoverySnapshot(preparedSnapshot");
  assert.ok(lockAcquire >= 0, "restore path must acquire the shared execution lock");
  assert.ok(restore > lockAcquire, "restore must not enter IndexedDB before the lock is acquired");
  assert.match(controls.slice(lockAcquire, restore), /taskId:\s*["']entity-core-recovery-restore["']/);
  assert.match(lock, /darkfinmo:entity-core:browser-profile-execution/);
  assert.match(controls.slice(lockAcquire, restore), /acquireEntityTaskExecutionLock/);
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
  assert.match(controls, /broadcastEntityCoreStateInvalidation/);
  const restore = controls.indexOf("await restoreEntityCoreAccountRecoverySnapshot(preparedSnapshot");
  const broadcast = controls.indexOf("broadcastEntityCoreStateInvalidation();", restore);
  const counts = controls.indexOf("const counts = result.counts;", restore);
  assert.ok(broadcast > restore, "invalidation must occur after restore returns");
  assert.ok(counts > broadcast, "the successful restore path must broadcast before presenting completion");
  assert.match(channel, /postMessage\(\{ type: INVALIDATION_TYPE, version: 1 \}\)/);
  assert.doesNotMatch(channel, /postMessage\(\{[^}]*accountId|postMessage\(\{[^}]*taskId|postMessage\(\{[^}]*workspace/i);
});

test("open Entity Core tabs reload IndexedDB on invalidation and unsubscribe on unmount", () => {
  assert.match(chat, /subscribeEntityCoreStateInvalidation\(\(\)\s*=>\s*\{/);
  const subscribe = chat.indexOf("subscribeEntityCoreStateInvalidation(() => {");
  const reload = chat.indexOf("void loadEntityState().then((state) => {", subscribe);
  assert.ok(reload > subscribe, "invalidation handler must reload the authoritative local state");
  assert.match(chat, /unsubscribeRecoveryInvalidation\(\)/);
  assert.match(chat, /if \(!mounted\) return;\s*applyEntityState\(state\)/);
});
