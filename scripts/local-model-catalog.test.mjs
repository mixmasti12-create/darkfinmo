import assert from "node:assert/strict";
import test from "node:test";
import { formatModelBytes, getLocalModelCandidate, LOCAL_MODEL_CANDIDATES } from "../src/local-model-catalog.ts";
test("catalog exposes a pinned Apache-licensed local inference candidate", () => {
 const candidate=getLocalModelCandidate("smollm2-360m-instruct-q4");
 assert.ok(candidate); assert.equal(candidate.repository,"HuggingFaceTB/SmolLM2-360M-Instruct");
 assert.equal(candidate.revision,"6849e9f43f1a64e4604f0ef9d23adc8af4b4508f"); assert.equal(candidate.license,"Apache-2.0");
 assert.equal(candidate.backend,"wasm"); assert.equal(candidate.downloadEnabled,false);
 assert.match(candidate.modelCardUrl,/^https:\/\/huggingface\.co\//);
});
test("catalog is immutable and unknown IDs do not resolve", () => {
 assert.equal(Object.isFrozen(LOCAL_MODEL_CANDIDATES),true);
 assert.equal(getLocalModelCandidate("not-a-real-model"),null);
});
test("formats artifact bytes without implying total package size", () => {
 assert.equal(formatModelBytes(388_000_000),"370.0 MiB");
 assert.equal(formatModelBytes(0),"0 B");
 assert.equal(formatModelBytes(-1),"Size not verified");
 assert.equal(formatModelBytes(Number.NaN),"Size not verified");
});
