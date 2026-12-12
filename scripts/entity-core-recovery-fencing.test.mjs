import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const storeSource = readFileSync(new URL("../src/autonomous-entity-store.ts", import.meta.url), "utf8");
const chatSource = readFileSync(new URL("../src/entity-core-chat.tsx", import.meta.url), "utf8");
const lockSource = readFileSync(new URL("../src/entity-core-execution-lock.mjs", import.meta.url), "utf8");

function functionSource(source, start, end) {
  const startIndex = source.indexOf(start);
  assert.notEqual(startIndex, -1, "expected source function start is present");
  const endIndex = source.indexOf(end, startIndex);
  assert.notEqual(endIndex, -1, "expected source function end is present");
  return source.slice(startIndex, endIndex);
}

test("portable recovery acquires the shared profile lock before validation or IndexedDB writes", () => {
  assert.match(storeSource, /import \{ acquireEntityTaskExecutionLock \} from "\.\/entity-core-execution-lock\.mjs"/);
  const restore = functionSource(
    storeSource,
    "export async function restoreEntityCoreAccountRecoverySnapshot(",
    "const ENTITY_MODEL_INVOCATION_AGENTS",
  );
  const lock = restore.indexOf("await acquireEntityTaskExecutionLock");
  const validation = restore.indexOf("validateEntityCoreRecoverySnapshot");
  const transaction = restore.indexOf('db.transaction(\n      [STORE_NAME, MODEL_INVOCATION_STORE, TASK_BENCHMARK_RECEIPT_STORE]');
  assert.ok(lock >= 0 && validation > lock && transaction > lock,
    "recovery must acquire the profile lock before validating or opening the write transaction");
  assert.match(restore, /finally\s*\{[\s\S]*?await recoveryLock\.release\(\)/);
  assert.match(lockSource, /return "darkfinmo:entity-core:browser-profile-execution"/);
});

test("a committed recovery notifies other Entity Core tabs before releasing the profile lock", () => {
  const restore = functionSource(
    storeSource,
    "export async function restoreEntityCoreAccountRecoverySnapshot(",
    "const ENTITY_MODEL_INVOCATION_AGENTS",
  );
  const committedOwnerCheck = restore.lastIndexOf("await requireCurrentOwner();");
  const broadcast = restore.indexOf("broadcastEntityCoreStateInvalidation();", committedOwnerCheck);
  const release = restore.indexOf("await recoveryLock.release();", broadcast);
  assert.ok(committedOwnerCheck >= 0 && broadcast > committedOwnerCheck && release > broadcast,
    "other tabs must be invalidated after commit and before a new task can acquire the lock");
  assert.ok(chatSource.includes("subscribeEntityCoreStateInvalidation"));
  const refreshLock = chatSource.indexOf('taskId: "entity-core-recovery-cross-tab-refresh"');
  const reload = chatSource.indexOf("const state = await loadEntityState();", refreshLock);
  assert.ok(refreshLock >= 0 && reload > refreshLock);
  assert.ok(chatSource.includes("waitForAvailable: true"),
    "a tab already executing a task must refresh only after its profile lock is released");
});

test("the existing execution lock remains profile-wide, so restore conflicts with every foreground task lane", () => {
  const identity = functionSource(
    lockSource,
    "export function entityTaskExecutionLockName(identity)",
    "/**\n * Acquire the browser-profile execution lane",
  );
  assert.match(identity, /return "darkfinmo:entity-core:browser-profile-execution"/);
  assert.doesNotMatch(identity, /identity\.taskId.*lockName|identity\.traceId.*lockName/);
});
