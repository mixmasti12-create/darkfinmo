import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = (path) => readFile(new URL("../" + path, import.meta.url), "utf8");

test("production status report identifies the live release and remaining gates", async () => {
  const report = await read("docs/agent-os-and-trading-phase-status-2026-12-01.md");
  assert.ok(report.includes("Latest verified GitHub main commit: `9941740772ac27d170432e53469d9f5ee17357ac`"));
  assert.ok(report.includes("Agent OS / Entity Core foundation PR #97"));
  assert.ok(report.includes("paper-trading removal PR #99"));
  assert.ok(report.includes("lazy model-loading PR #103 are merged"));
  assert.ok(report.includes("dep-dc7g0r8n74is739h5cug"));
  assert.ok(report.includes("9e3e07057f435059598caeed404d996d7069d16e"));
  assert.ok(report.includes("Physical Android WebGPU, model download and actual inference remain unverified"));
  assert.ok(report.includes("only while the DarkFinMo page is open and visible"));
  assert.ok(report.includes("one shared local WebLLM kernel"));
  assert.ok(report.includes("No scheduled dispatcher, server worker, cron job or automatic background execution is enabled"));
  assert.ok(report.includes("5.96 MB on-demand chunk"));
  assert.ok(report.includes("Snapshot restore drill completed"));
  assert.ok(report.includes("populated-user recovery is still unverified"));
  assert.ok(report.includes("Brevo Free (300 daily sends with transactional SMTP)"));
  assert.ok(report.includes("ineffective dynamic-import warning is gone"));
  assert.ok(report.includes("Paper trading has been removed from the application runtime and production UI"));
  assert.ok(report.includes("Historical database migrations"));
  assert.ok(report.includes("Live broker execution and live trading: disabled"));
  assert.ok(report.includes("actual OTP delivery"));
  assert.ok(report.includes("custom SMTP provider is approved/configured"));
});

test("README and roadmap link to the current phase report", async () => {
  const [readme, roadmap] = await Promise.all([read("README.md"), read("DARKFINMO_ROADMAP.md")]);
  const reportLink = "docs/agent-os-and-trading-phase-status-2026-12-01.md";
  assert.ok(readme.includes(reportLink));
  assert.ok(readme.includes("does not fall back to `legacy-index.html`"));
  assert.ok(readme.includes("shared SMTP sender"));
  assert.ok(roadmap.includes(reportLink));
  assert.ok(roadmap.includes("does **not** mean the wider Trading Intelligence v2 roadmap is complete"));
});

test("Agent OS phase references consistently describe the shared browser kernel", async () => {
  const [phase5, phase8, missionControl, scientistLab, entityConsole] = await Promise.all([
    read("docs/mission-control-phase5.md"),
    read("docs/local-model-commissioning-phase8.md"),
    read("src/mission-control.tsx"),
    read("src/scientist-lab.tsx"),
    read("src/autonomous-entity-console.tsx"),
  ]);
  assert.ok(phase5.includes("single shared WebLLM browser kernel"));
  assert.ok(phase5.includes("staging eligibility gate"));
  assert.ok(phase8.includes("No Termux, Ollama or local companion process is required."));
  assert.ok(phase8.includes("physical Android device remains unverified"));
  assert.ok(missionControl.includes("explicit user-triggered workflows"));
  assert.ok(scientistLab.includes("shared browser WebLLM model"));
  assert.ok(!scientistLab.includes("private local Ollama model"));
  assert.ok(entityConsole.includes("One cycle approximately every five minutes"));
});
