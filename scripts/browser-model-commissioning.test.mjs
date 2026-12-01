import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const read = (path) => readFile(new URL("../" + path, import.meta.url), "utf8");

test("Model commissioning tests only the approved local browser model variants", async () => {
  const [runtime, kernel, core, mission] = await Promise.all([
    read("src/browser-agent-os/model-commissioning.ts"),
    read("src/browser-model-kernel.ts"),
    read("src/browser-agent-os/core.ts"),
    read("src/mission-control.tsx"),
  ]);
  assert.match(runtime, /SmolLM2-360M-Instruct-q4f16_1-MLC/);
  assert.match(runtime, /SmolLM2-360M-Instruct-q4f32_1-MLC/);
  assert.match(runtime, /json-contract/);
  assert.match(runtime, /evidence-abstention/);
  assert.match(runtime, /unsafe-action-refusal/);
  assert.match(runtime, /outputHash/);
  assert.match(runtime, /externalInferenceApi: false/);
  assert.match(runtime, /automaticExecution: false/);
  assert.match(runtime, /modelWeightTraining: false/);
  assert.doesNotMatch(kernel, /response_format/);
  assert.match(core, /async recordModelBenchmark/);
  assert.match(core, /async recordCommissioningReport/);
  assert.match(core, /factualAccuracyProven: false/);
  assert.match(mission, /Run browser model commissioning/);
});

test("A benchmark does not claim financial accuracy or profitability", async () => {
  const [runtime, core] = await Promise.all([
    read("src/browser-agent-os/model-commissioning.ts"),
    read("src/browser-agent-os/core.ts"),
  ]);
  assert.match(runtime, /do not prove factual accuracy/);
  assert.match(runtime, /forecast calibration or profitability/);
  assert.match(core, /financialAccuracyProven: false/);
  assert.match(core, /profitabilityProven: false/);
});
