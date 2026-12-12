import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const storeSource = readFileSync(new URL("../src/autonomous-entity-store.ts", import.meta.url), "utf8");
const controlsSource = readFileSync(new URL("../src/entity-core-recovery-controls.tsx", import.meta.url), "utf8");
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

test("a committed recovery notifies other Entity Core tabs to reload the canonical profile snapshot", () => {
  assert.match(controlsSource, /broadcastEntityCoreStateInvalidation\(\)/);
  assert.match(controlsSource, /broadcastEntityCoreStateInvalidation\(\);[\s\S]*?const counts = result\.counts/,
    "the invalidation is emitted only after the restore call resolves");
  assert.match(chatSource, /subscribeEntityCoreStateInvalidation\(\(\) => \{/);
  assert.match(chatSource, /void loadEntityState\(\)\.then\(\(state\) => \{[\s\S]*?applyEntityState\(state\)/);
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
