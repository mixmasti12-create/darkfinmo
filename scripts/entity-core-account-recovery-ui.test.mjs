import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const component = await readFile(new URL("../src/entity-core-chat.tsx", import.meta.url), "utf8");
const ledger = await readFile(new URL("../src/entity-core-task-ledger.ts", import.meta.url), "utf8");
const adapter = await readFile(new URL("../src/entity-core-task-ledger.mjs", import.meta.url), "utf8");

test("account task rows explicitly invoke the authenticated recovery inspection reader", () => {
  assert.match(component, /Inspect checkpoints/);
  assert.match(component, /inspectCanonicalTaskRecovery\(task\.taskId\)/);
  assert.match(component, /readCanonicalEntityCoreTaskRecoveryBundle\(taskId, \{ eventLimit: 100, checkpointLimit: 100 \}\)/);
  assert.match(ledger, /return current\.readRecoveryBundle\(taskId, options\)/);
  assert.match(adapter, /createTask, getTask, listTasks,[\s\S]*readRecoveryBundle/);
});

test("the rendered recovery panel displays only bounded checkpoint and event summaries", () => {
  assert.match(component, /taskRecoveryBundle\.checkpointsMayBeTruncated/);
  assert.match(component, /taskRecoveryBundle\.eventsMayBeTruncated/);
  assert.match(component, /\.slice\(0, 6\)\.map\(\(checkpoint\)/);
  assert.match(component, /\.slice\(0, 6\)\.map\(\(event\)/);
  assert.match(component, /taskRecoveryBundle\.privateWorkspaceIncluded/);
  assert.match(component, /does not restore browser-local workspaces, private memory, original files or local model state/);
});

test("recovery inspection does not acquire a claim, resume work or run an agent", () => {
  const start = component.indexOf("const inspectCanonicalTaskRecovery = useCallback");
  const end = component.indexOf("\n  useEffect(() => {\n    const onSignedIn", start);
  assert.ok(start >= 0 && end > start);
  const handler = component.slice(start, end);
  assert.match(handler, /readCanonicalEntityCoreTaskRecoveryBundle/);
  assert.doesNotMatch(handler, /claimCanonicalEntityCoreTaskExecution|resumeInterruptedEntityTask|runEntityCoreEvolutionReview/);
  assert.match(component, /setTaskRecoveryBundle\(null\);[\s\S]{0,160}setTaskRecoveryNotice\(\"\"\);[\s\S]{0,300}entityOutcomeRefreshSequenceRef/);
  assert.match(component, /setTaskRecoveryBundle\(null\);\n      setTaskRecoveryLoadingId\(null\);/);
});
