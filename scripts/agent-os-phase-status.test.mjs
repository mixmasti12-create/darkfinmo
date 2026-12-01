import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = (path) => readFile(new URL("../" + path, import.meta.url), "utf8");

test("Agent OS phase report keeps implementation separate from release and device gates", async () => {
  const report = await read("docs/agent-os-and-trading-phase-status-2026-12-01.md");
  assert.match(report, /Browser-first Agent OS and research phases/);
  for (const phase of [1,2,3,4,5,6,7,8,9,10,11]) {
    assert.match(report, new RegExp("\\| " + phase + " \\|"));
  }
  assert.match(report, /Physical Android WebGPU model execution remains unverified/);
  assert.match(report, /Trading Intelligence v2 roadmap/);
  assert.match(report, /Phase 7 — Paper execution 2\\.0[\\s\\S]*deliberately gated|Phase 7 — Paper execution 2\\.0/);
  assert.match(report, /Phase 8 — Approved data feeds and monitoring[\\s\\S]*Blocked/);
  assert.ok(report.includes("Phase 12 — Broker/compliance assessment") && report.includes("Not started"));
  assert.match(report, /live Broker execution and live trading: disabled|Live broker execution and live trading: disabled/i);
  assert.match(report, /No production service, production database, secret, broker connection, background worker, paper-order flow or GitHub merge was changed/);
});

test("README and roadmap link to the current phase report", async () => {
  const [readme, roadmap] = await Promise.all([read("README.md"), read("DARKFINMO_ROADMAP.md")]);
  assert.match(readme, /docs\\/agent-os-and-trading-phase-status-2026-12-01\\.md/);
  assert.match(roadmap, /docs\\/agent-os-and-trading-phase-status-2026-12-01\\.md/);
  assert.match(roadmap, /Trading Intelligence v2 roadmap is complete|does \\*\\*not\\*\\* mean the wider Trading Intelligence v2 roadmap is complete/);
});

test("Active Entity Core and Agent OS documentation does not require a local companion", async () => {
  const [phase5, phase8] = await Promise.all([
    read("docs/mission-control-phase5.md"),
    read("docs/local-model-commissioning-phase8.md"),
  ]);
  assert.match(phase5, /single shared WebLLM browser kernel/);
  assert.match(phase5, /staging eligibility gate/);
  assert.match(phase8, /does not require Termux, Ollama, a local companion process or a computer/);
  assert.match(phase8, /actual WebGPU model loading\\/inference on a physical Android device remains unverified/);
});
