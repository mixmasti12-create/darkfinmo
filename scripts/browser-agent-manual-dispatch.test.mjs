import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const read = (path) => readFile(new URL("../" + path, import.meta.url), "utf8");

test("Manual dispatch runs bounded specialist tasks in the foreground and records a rotating cursor", async () => {
  const [runtime, core, mission] = await Promise.all([
    read("src/browser-agent-os/manual-dispatch-runtime.ts"),
    read("src/browser-agent-os/core.ts"),
    read("src/mission-control.tsx"),
  ]);
  for (const agent of ["data-scout", "quant-strategist", "risk-auditor", "ux-intelligence"]) {
    assert.ok(runtime.includes('"' + agent + '"'));
  }
  assert.match(runtime, /runBrowserAgentTask\(api, kernel, agentId/);
  assert.match(runtime, /maxTasksInput > 4/);
  assert.match(runtime, /\/worker\/manual-cycle-record/);
  assert.match(core, /async recordManualCycle/);
  assert.match(core, /executionMode: "browser-foreground-manual"/);
  assert.match(core, /automaticExecution: false/);
  assert.match(core, /Automatic Agent OS execution is not available/);
  assert.match(mission, /Run one manual dispatch cycle/);
  assert.match(mission, /while this page remains open/);
  assert.doesNotMatch(runtime + core + mission, /setInterval|setTimeout|cron\.schedule|worker\.start/);
});

test("Background scheduling cannot be enabled by the manual dispatch phase", async () => {
  const core = await read("src/browser-agent-os/core.ts");
  assert.match(core, /if \(body\.enabled === true\) throw new Error/);
  assert.ok(core.includes('route === "/worker/tick"') && core.includes('status: "paused"'));
  assert.match(core, /executionMode: "browser-foreground-manual"/);
});
