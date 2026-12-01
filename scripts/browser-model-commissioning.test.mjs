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
  assert.match(runtime, /BROWSER_MODEL_IDS/);
  assert.match(runtime, /Llama-3\.2-1B/);
  assert.match(runtime, /json-contract/);
  assert.match(runtime, /evidence-abstention/);
  assert.match(runtime, /unsafe-action-refusal/);
  assert.match(runtime, /outputHash/);
  assert.match(runtime, /externalInferenceApi: false/);
  assert.match(runtime, /automaticExecution: false/);
  assert.match(runtime, /modelWeightTraining: false/);
  assert.match(kernel, /response_format: \\{ type: "json_object" \\}/);\n  assert.match(kernel, /PREBUILT_MODEL_IDS/);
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
