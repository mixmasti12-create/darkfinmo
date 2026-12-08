import test from "node:test";
import assert from "node:assert/strict";
import {
  createQuantStrategistSynthesisRequest,
  normalizeQuantStrategistSynthesis,
} from "../src/entity-core-quant-strategist-synthesis.mjs";

const material = {
  materialVersion: 1,
  generatedAt: "2026-12-07T10:00:00.000Z",
  resolution: { status: "matched_reference_catalog" },
  marketData: { status: "available", summary: { status: "available", sample: { freshnessStatus: "fresh" } } },
};
const sources = [{
  title: "Issuer filing",
  url: "https://issuer.example/filing",
  snippet: "The issuer published a filing.",
  pageExcerpt: "The filing contains company disclosures.",
  publishedAt: "2026-12-05T00:00:00.000Z",
  retrievedAt: "2026-12-07T10:05:00.000Z",
  pageStatus: "retrieved-unverified",
}];

test("Quant Strategist request is bounded and prohibits numeric restatement or investment direction", () => {
  const request = createQuantStrategistSynthesisRequest({
    query: "Explain the evidence coverage and limitations.",
    quantitativeReviewMaterial: material,
    sources,
  });
  assert.deepEqual(request.sourceRefs, ["Q1", "S1"]);
  assert.match(request.messages[0].content, /do not calculate or restate numeric values/);
  assert.match(request.messages[0].content, /Do not give a direction/);
  const user = JSON.parse(request.messages[1].content);
  assert.equal(user.sources[0].publishedAt, "2026-12-05T00:00:00.000Z");
  assert.equal(user.sources[0].retrievedAt, "2026-12-07T10:05:00.000Z");
  assert.equal(request.responseSchema.additionalProperties, false);
  assert.deepEqual(request.responseSchema.properties.summaryRefs.items.enum, ["Q1", "S1"]);
});

test("Quant Strategist accepts only cited non-directional qualitative evidence commentary", () => {
  const result = normalizeQuantStrategistSynthesis({
    summary: "The structured review material records data coverage and a separate freshness assessment.",
    summaryRefs: ["Q1"],
    observations: [{
      text: "The issuer filing is supplied as unverified source context.",
      refs: ["S1"],
    }],
    gaps: ["The supplied material does not establish the truth of publisher claims."],
  }, ["Q1", "S1"]);
  assert.equal(result.observations.length, 1);
  assert.deepEqual(result.summaryRefs, ["Q1"]);
  assert.match(result.reportText, /non-directional and not investment advice/);
  assert.match(result.reportText, /\[Q1\]/);
});

test("Quant Strategist rejects uncited, unsupported, numeric or directional model output", () => {
  const base = {
    summary: "The structured review material records the available data status.",
    summaryRefs: ["Q1"],
    observations: [],
    gaps: [],
  };
  assert.throws(() => normalizeQuantStrategistSynthesis({ ...base, summaryRefs: ["Q9"] }, ["Q1"]), /outside the supplied context/);
  assert.throws(() => normalizeQuantStrategistSynthesis({ ...base, summaryRefs: ["S1"] }, ["Q1", "S1"]), /must cite deterministic quantitative review reference Q1/);
  assert.throws(() => normalizeQuantStrategistSynthesis({ ...base, summary: "The price moved by 12%." }, ["Q1"]), /contains a number/);
  assert.throws(() => normalizeQuantStrategistSynthesis({ ...base, summary: "This is a bullish signal." }, ["Q1"]), /investment instruction/);
  assert.throws(() => normalizeQuantStrategistSynthesis({ ...base, extra: "unsupported" }, ["Q1"]), /unsupported fields/);
});

test("Quant Strategist prompt rejects malformed source context and unbounded material", () => {
  assert.throws(() => createQuantStrategistSynthesisRequest({
    query: "Explain the data.",
    quantitativeReviewMaterial: material,
    sources: [{ ...sources[0], url: "http://issuer.example/filing" }],
  }), /HTTPS public source URLs only/);
  assert.throws(() => createQuantStrategistSynthesisRequest({
    query: "Explain the data.",
    quantitativeReviewMaterial: null,
    sources: [],
  }), /versioned deterministic quantitative review material/);
  assert.throws(() => createQuantStrategistSynthesisRequest({
    query: "Explain the data.",
    quantitativeReviewMaterial: { materialVersion: 1, large: "x".repeat(21_000) },
    sources: [],
  }), /exceeds its bounded context limit/);
});
