import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = (path) => readFile(new URL("../" + path, import.meta.url), "utf8");

test("Agent OS phase report keeps implementation separate from release and device gates", async () => {
  const report = await read("docs/agent-os-and-trading-phase-status-2026-12-01.md");
  assert.ok(report.includes("Browser-first Agent OS and research phases"));
  for (const phase of [1,2,3,4,5,6,7,8,9,10,11]) {
    assert.ok(report.includes("| " + phase + " |"), "Missing phase " + phase);
  }
  assert.ok(report.includes("Physical Android WebGPU model execution remains unverified"));
  assert.ok(report.includes("Trading Intelligence v2 roadmap"));
  assert.ok(report.includes("Phase 7 — Paper execution 2.0"));
  assert.ok(report.includes("Phase 8 — Approved data feeds and monitoring"));
  assert.ok(report.includes("Phase 12 — Broker/compliance assessment"));
  assert.ok(report.includes("Live broker execution and live trading: disabled"));
  assert.ok(report.includes("No production service, production database, secret, broker connection, background worker, paper-order flow or GitHub merge was changed"));
});

test("README and roadmap link to the current phase report", async () => {
  const [readme, roadmap] = await Promise.all([read("README.md"), read("DARKFINMO_ROADMAP.md")]);
  const reportLink = "docs/agent-os-and-trading-phase-status-2026-12-01.md";
  assert.ok(readme.includes(reportLink));
  assert.ok(roadmap.includes(reportLink));
  assert.ok(roadmap.includes("does **not** mean the wider Trading Intelligence v2 roadmap is complete"));
});

test("Active Entity Core and Agent OS documentation does not require a local companion", async () => {
  const [phase5, phase8] = await Promise.all([
    read("docs/mission-control-phase5.md"),
    read("docs/local-model-commissioning-phase8.md"),
  ]);
  assert.ok(phase5.includes("single shared WebLLM browser kernel"));
  assert.ok(phase5.includes("staging eligibility gate"));
  assert.ok(phase8.includes("does not require Termux, Ollama, a local companion process or a computer"));
  assert.ok(phase8.includes("physical Android device remains unverified"));
});
