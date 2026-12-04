import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = (path) => readFile(new URL("../" + path, import.meta.url), "utf8");

test("production status report identifies the live release and remaining gates", async () => {
  const report = await read("docs/agent-os-and-trading-phase-status-2026-12-01.md");
  assert.ok(report.includes("Phase 0 GitHub main audit baseline: `331d8f87fb259834c07d353fa6515729de48741a`"));
  assert.ok(report.includes("PR #97 Agent OS / Entity Core foundation"));
  assert.ok(report.includes("PR #99 paper-trading removal"));
  assert.ok(report.includes("PR #106 account-session consistency"));
  assert.ok(report.includes("PR #107 shared Agent OS / Entity Core local-model catalogue"));
  assert.ok(report.includes("PR #108 CSP script-nonce hardening"));
  assert.ok(report.includes("PR #113 governed sixth Evolution Agent"));
  assert.ok(report.includes("PR #114 automatic post-research learning review"));
  assert.ok(report.includes("415cdfd8b723669b97f7804781e468037471dedb"));
  assert.ok(report.includes("41dde1a5e43088ae00feea840825ace5443342e8"));
  assert.ok(report.includes("dep-dc7glpbm8hqs73fua4k0"));
  assert.ok(report.includes("fcbf39ad311710574193729a128f0665bf8ac9c9"));
  assert.ok(report.includes("Physical Android WebGPU, model download and actual inference remain unverified"));
  assert.ok(report.includes("only while the DarkFinMo page is open and visible"));
  assert.ok(report.includes("one shared local WebLLM kernel"));
  assert.ok(report.includes("Llama 3.2 1B q4f16"));
  assert.ok(report.includes("SmolLM2 360M q4f32"));
  assert.ok(report.includes("fresh cryptographic nonce for each HTML response"));
  assert.ok(report.includes("17 files match byte-for-byte"));
  assert.ok(report.includes("failed before any CI jobs were created"));
  assert.ok(report.includes("remains without a server-side worker, cron job or hosted automatic execution schedule"));
  assert.ok(report.includes("cannot enqueue tasks, claim tasks or receive task execution context"));
  assert.ok(report.includes("only after an explicitly auto-dispatched Data Scout task"));
  assert.ok(report.includes("GitLab mirror and Render production still end at mirror commit"));
  assert.ok(report.includes("PR #111 adds a bounded browser-session loop for explicitly tagged research work."));
  assert.ok(report.includes("GitHub CI run `46718029935` passed"));
  assert.ok(report.includes("Browser smoke run `46718029939` passed"));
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

test("2 December Mission Control release note records the six identities, live release and remaining gates", async () => {
  const [release, mission, readme, roadmap] = await Promise.all([
    read("docs/agent-os-mission-control-evolution-agent-2026-12-02.md"),
    read("src/mission-control.tsx"),
    read("README.md"),
    read("DARKFINMO_ROADMAP.md"),
  ]);
  assert.ok(release.includes("PR #140"));
  assert.ok(release.includes("0eac6cfcbbd35c6083ba485c715200c876b05081"));
  assert.ok(release.includes("dep-dc7u5cnlk1mc73fslvp0"));
  assert.ok(release.includes("byte-for-byte"));
  assert.ok(release.includes("separate, explicit approval"));
  assert.ok(release.includes("manual_only"));
  assert.ok(mission.includes("Six Agent OS identities: five task-execution roles plus the governed Evolution Agent"));
  assert.ok(!mission.includes("Five independent agent identities"));
  assert.ok(readme.includes("docs/agent-os-mission-control-evolution-agent-2026-12-02.md"));
  assert.ok(roadmap.includes("docs/agent-os-mission-control-evolution-agent-2026-12-02.md"));
});

test("README and roadmap link to the current phase report", async () => {
  const [readme, roadmap] = await Promise.all([read("README.md"), read("DARKFINMO_ROADMAP.md")]);
  const reportLink = "docs/agent-os-and-trading-phase-status-2026-12-01.md";
  assert.ok(readme.includes(reportLink));
  assert.ok(readme.includes("does not fall back to `legacy-index.html`"));
  assert.ok(readme.includes("shared SMTP sender"));
  assert.ok(readme.includes("PR #108"));
  assert.ok(readme.includes("per-response CSP script nonces"));
  assert.ok(readme.includes("Llama 3.2 1B q4f16"));
  assert.ok(readme.includes("Profile reads/writes also stop when a browser tab changes account"));
  assert.ok(roadmap.includes(reportLink));
  assert.ok(roadmap.includes("does **not** mean the wider Trading Intelligence v2 roadmap is complete"));
});

test("Agent OS phase references consistently describe the shared browser kernel", async () => {
  const [phase5, phase8, missionControl, scientistLab, entityConsole, autoRuntime] = await Promise.all([
    read("docs/mission-control-phase5.md"),
    read("docs/local-model-commissioning-phase8.md"),
    read("src/mission-control.tsx"),
    read("src/scientist-lab.tsx"),
    read("src/autonomous-entity-console.tsx"),
    read("src/browser-agent-os/auto-runtime.ts"),
  ]);
  assert.ok(phase5.includes("single shared WebLLM browser kernel"));
  assert.ok(phase5.includes("staging eligibility gate"));
  assert.ok(phase8.includes("No Termux, Ollama or local companion process is required."));
  assert.ok(phase8.includes("physical Android device remains unverified"));
  assert.ok(autoRuntime.includes('document.addEventListener("visibilitychange", this.onVisibilityChange)'));
  assert.ok(autoRuntime.includes('document.visibilityState !== "visible"'));
  assert.ok(missionControl.includes("Pause autonomy"));
  assert.ok(missionControl.includes("One cycle approximately every five minutes while the page is visible."));
  assert.ok(scientistLab.includes("The Scientist Council is deterministic and evidence-linked"));
  assert.ok(scientistLab.includes("local model remains opt-in"));
  assert.ok(!scientistLab.includes("single shared WebLLM browser kernel"));
  assert.ok(entityConsole.includes("const CYCLE_INTERVAL = 300_000;"));
});
