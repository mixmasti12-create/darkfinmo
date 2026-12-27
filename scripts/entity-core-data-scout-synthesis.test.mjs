import test from "node:test";
import assert from "node:assert/strict";
import {
  createDataScoutSynthesisRequest,
  normalizeDataScoutResearchQuery,
  normalizeDataScoutSynthesis,
} from "../src/entity-core-data-scout-synthesis.mjs";
import {
  buildEntityCorePublicResearchRetrievalSummary,
  buildEntityCorePublicResearchReportText,
} from "../src/entity-core-public-research-report-audit.mjs";

const sources = [
  {
    title: "Exchange filing",
    url: "https://exchange.example/filing",
    snippet: "Issuer reported revenue for the quarter.",
    pageExcerpt: "The filing states revenue of 100 units.",
    publishedAt: "2026-12-05T00:00:00.000Z",
    retrievedAt: "2026-12-07T10:00:00.000Z",
    pageStatus: "retrieved-unverified",
  },
  {
    title: "Company announcement",
    url: "https://issuer.example/news",
    snippet: "Board meeting announcement.",
    publishedAt: null,
    retrievedAt: "2026-12-07T10:01:00.000Z",
    pageStatus: "search-snippet-only",
  },
];

test("Data Scout model prompt is bounded, source-indexed and forbids external facts or investment advice", () => {
  const request = createDataScoutSynthesisRequest({
    query: "Review issuer disclosures.",
    sources,
  });
  assert.deepEqual(request.sourceRefs, ["S1", "S2"]);
  assert.match(request.messages[0].content, /Do not browse, fetch URLs, use outside knowledge/);
  assert.match(request.messages[0].content, /Do not issue buy, sell or hold advice/);
  const user = JSON.parse(request.messages[1].content);
  assert.equal(user.sources[0].sourceRef, "S1");
  assert.equal(user.sources[0].publishedAt, "2026-12-05T00:00:00.000Z");
  assert.equal(user.sources[0].retrievedAt, "2026-12-07T10:00:00.000Z");
  assert.equal(user.sources[1].publishedAt, null);
  assert.equal(request.responseSchema.additionalProperties, false);
  assert.deepEqual(
    request.responseSchema.properties.findings.items.properties.sourceRefs.items.enum,
    ["S1", "S2"],
  );
});

test("Data Scout bounds long synthesis requests and preserves an explicit truncation disposition", () => {
  const compact = normalizeDataScoutResearchQuery("  Review issuer " + String.fromCharCode(10) + " disclosures.  ");
  assert.deepEqual(compact, { query: "Review issuer disclosures.", truncated: false });

  const longQuery = ("Review the regulator's original notice, effective date, affected entities, operational obligations, exceptions, reporting timeline and published implementation guidance. ").repeat(6);
  const bounded = normalizeDataScoutResearchQuery(longQuery);
  assert.equal(bounded.truncated, true);
  assert.ok(bounded.query.length <= 500);
  assert.ok(bounded.query.length >= 250);
  assert.ok(longQuery.length > bounded.query.length);

  const request = createDataScoutSynthesisRequest({ query: longQuery, sources });
  const payload = JSON.parse(request.messages[1].content);
  assert.equal(request.queryTruncated, true);
  assert.ok(payload.request.length <= 500);
  assert.equal(createDataScoutSynthesisRequest({ query: "Review issuer disclosures.", sources }).queryTruncated, false);
});

test("Data Scout synthesis accepts only findings grounded in the supplied source reference set", () => {
  const result = normalizeDataScoutSynthesis({
    summary: "The supplied records include an issuer disclosure and a board announcement.",
    summarySourceRefs: ["S1", "S2"],
    findings: [
      { claim: "An issuer quarterly revenue figure appears in the supplied filing excerpt.", sourceRefs: ["S1"] },
      { claim: "A board meeting was announced.", sourceRefs: ["S2"] },
    ],
    gaps: ["The records do not establish whether the disclosed figures were independently audited."],
  }, ["S1", "S2"]);
  assert.equal(result.findings.length, 2);
  assert.deepEqual(result.summarySourceRefs, ["S1", "S2"]);
  assert.match(result.reportText, /source claims remain unverified/);
  assert.match(result.reportText, /\[S1, S2\]/);
  assert.match(result.reportText, /\[S1\]/);
  assert.match(result.reportText, /Evidence gaps/);
});

test("Data Scout synthesis rejects unsupported and malformed source citations", () => {
  assert.throws(() => normalizeDataScoutSynthesis({
    summary: "A finding with an invented reference.",
    summarySourceRefs: ["S1"],
    findings: [{ claim: "Claim.", sourceRefs: ["S3"] }],
    gaps: [],
  }, ["S1", "S2"]), /outside the retrieved evidence set/);
  assert.throws(() => normalizeDataScoutSynthesis({
    summary: "A finding without a summary citation.",
    summarySourceRefs: ["S9"],
    findings: [],
    gaps: [],
  }, ["S1"]), /summary cites a source outside the retrieved evidence set/);
  assert.throws(() => normalizeDataScoutSynthesis({
    summary: "A finding without a reference.",
    summarySourceRefs: ["S1"],
    findings: [{ claim: "Claim.", sourceRefs: [] }],
    gaps: [],
  }, ["S1"]), /must cite one to three source references/);
  assert.throws(() => normalizeDataScoutSynthesis({
    summary: "A finding.",
    summarySourceRefs: ["S1"],
    findings: [{ claim: "Claim.", sourceRefs: ["S1"] }],
    gaps: [],
    rawPrompt: "must not pass",
  }, ["S1"]), /unsupported fields/);
});

test("Data Scout prompt rejects invalid URLs, timestamps and unbounded source collections", () => {
  assert.throws(() => createDataScoutSynthesisRequest({
    query: "Research this.",
    sources: [{ ...sources[0], url: "http://issuer.example/filing" }],
  }), /HTTPS public source URLs only/);
  assert.throws(() => createDataScoutSynthesisRequest({
    query: "Research this.",
    sources: [{ ...sources[0], retrievedAt: "not-a-date" }],
  }), /explicit valid timestamp/);
  assert.throws(() => createDataScoutSynthesisRequest({
    query: "Research this.",
    sources: [],
  }), /one to six already-retrieved/);
});


test("public retrieval summary is useful without a loaded model and never upgrades previews into verified findings", () => {
  const summary = buildEntityCorePublicResearchRetrievalSummary({
    query: "Search for battery recycling developments",
    sources: [{
      title: "Government battery recycling programme",
      snippet: "Public programme information and eligibility details.",
      pageExcerpt: "The agency describes its battery recycling programme.",
    }],
    warning: "One secondary source could not be retrieved.",
  });
  assert.match(summary, /Retrieval-only summary/);
  assert.match(summary, /no generative model was loaded/);
  assert.match(summary, /Government battery recycling programme/);
  assert.match(summary, /Unverified page excerpt/);
  assert.match(summary, /not a model-generated factual synthesis/);
  assert.match(summary, /claim truth/);
  assert.match(summary, /Research warning:/);
  const report = buildEntityCorePublicResearchReportText(summary, [{
    title: "Government battery recycling programme",
    url: "https://agency.example/batteries",
    publishedAt: "2026-12-01",
    retrievedAt: "2026-12-05T12:00:00.000Z",
    pageRetrievedAt: "2026-12-05T12:01:00.000Z",
  }]);
  assert.match(report, /Search results retrieved: 2026-12-05T12:00:00.000Z/);
  assert.match(report, /Original page retrieved: 2026-12-05T12:01:00.000Z/);
});

test("public retrieval summary clearly reports empty retrieval and enforces its bounds", () => {
  const summary = buildEntityCorePublicResearchRetrievalSummary({
    query: "Search for a public source",
    sources: [],
    warning: "The public search adapter is unavailable.",
  });
  assert.match(summary, /did not retrieve any usable public source leads/);
  assert.match(summary, /Research warning:/);
  assert.throws(() => buildEntityCorePublicResearchRetrievalSummary({ query: " " }), /original user query/);
  assert.throws(() => buildEntityCorePublicResearchRetrievalSummary({
    query: "Research",
    sources: Array.from({ length: 9 }, () => ({ title: "Source" })),
  }), /at most 8/);
});
