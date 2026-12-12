import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const [controls, chat, lock, channel] = await Promise.all([
  readFile(new URL("../src/entity-core-recovery-controls.tsx", import.meta.url), "utf8"),
  readFile(new URL("../src/entity-core-chat.tsx", import.meta.url), "utf8"),
  readFile(new URL("../src/entity-core-execution-lock.mjs", import.meta.url), "utf8"),
  readFile(new URL("../src/entity-core-state-invalidation.mjs", import.meta.url), "utf8"),
]);

test("portable Entity Core restore delegates to the store's single shared-lock boundary", () => {
  assert.match(controls, /restoreEntityCoreAccountRecoverySnapshot\\(preparedSnapshot/);
  assert.doesNotMatch(controls, /taskId:\\s*["']entity-core-recovery-restore["']/,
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
