import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const chat = await readFile(new URL("../src/entity-core-chat.tsx", import.meta.url), "utf8");
const ledger = await readFile(new URL("../src/entity-core-task-ledger.mjs", import.meta.url), "utf8");
const wrapper = await readFile(new URL("../src/entity-core-task-ledger.ts", import.meta.url), "utf8");

test("Account-wide tasks expose an explicit read-only checkpoint inspection action", () => {
  assert.match(chat, /readCanonicalEntityCoreTaskRecoveryBundle/);
  assert.match(chat, /inspectCanonicalTaskRecovery\(task\.taskId\)/);
  assert.match(chat, /Checkpoint inspection/);
  assert.match(chat, /Terminal task: this history is inspection-only/);
  assert.match(chat, /does not restore browser-local workspaces, private memory, original files or local model state/);
  assert.match(chat, /will not resume execution/);
  assert.match(wrapper, /export async function readCanonicalEntityCoreTaskRecoveryBundle/);
  assert.match(ledger, /async function readRecoveryBundle\(taskId, options = \{\}\)/);
});

test("Recovery inspection is fenced against stale account responses and never claims or resumes work", () => {
  const start = chat.indexOf("const inspectCanonicalTaskRecovery = useCallback");
  const end = chat.indexOf("\n\n  useEffect(() => {\n    const onSignedIn", start);
  assert.ok(start >= 0 && end > start, "Recovery inspection handler must remain a bounded, isolated callback.");
  const handler = chat.slice(start, end);
  assert.match(handler, /taskRecoveryGenerationRef\.current/);
  assert.match(chat, /taskRecoveryGenerationRef\.current \+= 1/);

  const recoveryStart = ledger.indexOf("async function readRecoveryBundle");
  const recoveryEnd = ledger.indexOf("\n  async function recordEvent", recoveryStart);
  assert.ok(recoveryStart >= 0 && recoveryEnd > recoveryStart);
  const reader = ledger.slice(recoveryStart, recoveryEnd);
  assert.doesNotMatch(reader, /\.claimExecution\s*\(|\.recordEvent\s*\(|\.saveCheckpoint\s*\(|resumeEntityCoreTask\s*\(/);
  assert.match(reader, /executionClaimAcquired: false/);
  assert.match(reader, /automaticExecutionStarted: false/);
});
