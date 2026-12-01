import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const read = (path) => readFile(new URL("../" + path, import.meta.url), "utf8");

test("Evolution Agent proposes bounded evidence-linked improvements, Risk Auditor reviews, and Commander remains the approver", async () => {
  const [runtime, core, mission] = await Promise.all([
    read("src/browser-agent-os/learning-runtime.ts"),
    read("src/browser-agent-os/core.ts"),
    read("src/mission-control.tsx"),
  ]);
  assert.match(runtime, /propose zero to three/i);
  assert.match(runtime, /slice\(0, 3\)/);
  assert.match(runtime, /infer\(kernel, "commander"/);
  assert.match(runtime, /infer\(kernel, "evolution-agent"/);
  assert.match(runtime, /infer\(kernel, "risk-auditor"/);
  assert.match(runtime, /Evolution Agent · propose at most three evidence-linked process improvements/);
  assert.match(runtime, /agentId: "evolution-agent", memoryType: "lesson"/);
  assert.match(runtime, /\/memory\?agentId=evolution-agent&limit=60/);
  assert.match(runtime, /priorEvolutionMemory/);
  assert.match(runtime, /at least one different prior mission contain corroborating records/);
  assert.match(runtime, /evolutionMemorySaved/);
  assert.match(runtime, /sourceReferences/);
  assert.match(runtime, /automaticReview: options\.automatic === true/);
  assert.match(runtime, /modelWeightsChanged: false/);
  assert.match(core, /agentId: "evolution-agent", displayName: "Evolution Agent"/);
  const evolutionStart = core.indexOf('agentId: "evolution-agent"');
  const evolutionProfile = core.slice(evolutionStart, core.indexOf("  },", evolutionStart));
  assert.doesNotMatch(evolutionProfile, /tasks\.execute|tools\.execute|schedules\.manage/);
  assert.match(core, /executionEnabled: agent\.agentId !== "evolution-agent"/);
  assert.match(core, /executionMode: agent\.agentId === "evolution-agent" \? "governed-review-only"/);
  assert.match(core, /agentId === "evolution-agent".*advisory-only/);
  assert.match(core, /agentId === "evolution-agent".*cannot claim execution tasks/);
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
