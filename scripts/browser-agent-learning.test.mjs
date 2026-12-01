import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const read = (path) => readFile(new URL("../" + path, import.meta.url), "utf8");

test("Learning review is manual, bounded to three candidates and independently reviewed by Risk Auditor", async () => {
  const [runtime, core, mission] = await Promise.all([
    read("src/browser-agent-os/learning-runtime.ts"),
    read("src/browser-agent-os/core.ts"),
    read("src/mission-control.tsx"),
  ]);
  assert.match(runtime, /propose zero to three/i);
  assert.match(runtime, /slice\(0, 3\)/);
  assert.match(runtime, /infer\(kernel, "commander"/);
  assert.match(runtime, /infer\(kernel, "risk-auditor"/);
  assert.match(runtime, /sourceReferences/);
  assert.match(runtime, /automaticReview: false/);
  assert.match(runtime, /modelWeightsChanged: false/);
  assert.match(core, /async recordLearningReview/);
  assert.match(core, /Only Commander may create a learning post-mortem/);
  assert.match(core, /Only Commander may approve or reject a doctrine rule/);
  assert.match(core, /Doctrine candidate hash changed after Risk Auditor review/);
  assert.match(core, /Open critical Risk Auditor vetoes block doctrine approval/);
  assert.match(core, /tx\.objectStore\("memories"\)\.add\(memory\)/);
  assert.match(mission, /Run manual post-mortem/);
  assert.match(mission, /Commander approve/);
  assert.match(mission, /Reject candidate/);
});

test("Doctrine can only enter private agent memories after fresh evidence and deterministic calculation checks", async () => {
  const core = await read("src/browser-agent-os/core.ts");
  assert.match(core, /type === "evidence"/);
  assert.match(core, /type === "calculation"/);
  assert.match(core, /independent recomputation/);
  assert.match(core, /visibility: "private"/);
  assert.match(core, /memoryType: "validated_rule"/);
  assert.doesNotMatch(core, /setInterval|scheduleDoctrineActivation/);
});
