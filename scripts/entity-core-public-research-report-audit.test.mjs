import test from "node:test";
import assert from "node:assert/strict";
import {
  buildEntityCorePublicResearchRetrievalSummary,
  buildEntityCorePublicResearchReportText,
  verifyEntityCorePublicResearchReport,
} from "../src/entity-core-public-research-report-audit.mjs";
import {
  boundEntityCoreReportText,
  MAX_ENTITY_CORE_REPORT_CHARS,
} from "../src/entity-core-report-bounds.mjs";

const baseSource = {
  title: "Official policy notice",
  url: "https://example.gov/policy",
  publishedAt: "2026-12-17",
  pagePublishedAt: "2026-12-17T15:00:00+05:30",
  retrievedAt: "2026-12-17T10:00:00+05:30",
  pageRetrievedAt: "2026-12-17T15:10:00+05:30",
};

test("public research report preserves distinct publication and retrieval timestamps", () => {
  const report = buildEntityCorePublicResearchReportText("A bounded research summary.", [baseSource]);

  assert.match(report, /Search-provider publication date \(unverified\): 2026-12-17/);
  assert.match(report, /Publisher-page publication metadata \(unverified\): 2026-12-17T09:30:00\.000Z/);
  assert.match(report, /Search results retrieved: 2026-12-17T04:30:00\.000Z/);
  assert.match(report, /Original page retrieved: 2026-12-17T09:40:00\.000Z/);
  assert.match(report, /Source claims remain unverified/);
});

test("invalid publication metadata is omitted and explicitly labelled", () => {
  const report = buildEntityCorePublicResearchReportText("A bounded research summary.", [{
    ...baseSource,
    publishedAt: "yesterday at noon",
    pagePublishedAt: "2026-02-31",
    pageRetrievedAt: "2026-12-17T15:10:00",
  }]);

  assert.match(report, /Search-provider publication date: not reported \(invalid or unsupported value omitted\)/);
  assert.match(report, /Publisher-page publication metadata: not reported \(invalid or unsupported value omitted\)/);
  assert.match(report, /Original page retrieved: not reported \(invalid or unsupported timestamp omitted\)/);
  assert.doesNotMatch(report, /yesterday at noon|2026-02-31|2026-12-17T15:10:00/);
});

test("search retrieval timestamps require a valid ISO datetime with an explicit timezone", () => {
  for (const retrievedAt of [
    "2026-12-17",
    "2026-12-17T10:00:00",
    "2026-02-31T10:00:00Z",
    "2026-12-17T24:00:00Z",
    "2026-12-17T10:00:00+14:30",
    "2026-12-17T10:00:00-00:00",
    "not a timestamp",
  ]) {
    assert.throws(
      () => buildEntityCorePublicResearchReportText("A bounded research summary.", [{ ...baseSource, retrievedAt }]),
      /ISO timestamp with an explicit timezone/,
      retrievedAt,
    );
  }
});

test("deterministic report verification binds normalized provenance to the accepted source record", () => {
  const source = { ...baseSource };
  const draftAnswer = "A bounded research summary.";
  const reportText = buildEntityCorePublicResearchReportText(draftAnswer, [source]);
  const acceptedSourceUrl = new URL(source.url).href;
  const report = {
    draftAnswer,
    reportText,
    evidenceRefs: ["evidence:public-source-1"],
  };
  const valid = verifyEntityCorePublicResearchReport({
    commanderReport: report,
    acceptedSources: [source],
    expectedEvidenceRefs: ["evidence:public-source-1"],
    acceptedSourceUrls: [acceptedSourceUrl],
  });
  assert.equal(valid.verificationStatus, "passed");

  const altered = verifyEntityCorePublicResearchReport({
    commanderReport: { ...report, reportText: reportText.replace("2026-12-17T09:30:00.000Z", "2026-12-17T10:30:00.000Z") },
    acceptedSources: [source],
    expectedEvidenceRefs: ["evidence:public-source-1"],
    acceptedSourceUrls: [acceptedSourceUrl],
  });
  assert.equal(altered.verificationStatus, "failed");
});


test("empty retrieval summaries retain the public-search retrieval timestamp", () => {
  const summary = buildEntityCorePublicResearchRetrievalSummary({
    query: "empty public-source search",
    sources: [],
    retrievedAt: "2026-12-25T12:02:00.000Z",
    warning: "All configured public search sources returned no eligible results.",
  });

  assert.match(summary, /Data Scout did not retrieve any usable public source leads/);
  assert.match(summary, /Public search results retrieved: 2026-12-25T12:02:00\.000Z/);
  assert.match(summary, /Research warning: All configured public search sources returned no eligible results\./);
});

test("empty retrieval summaries omit invalid public-search timestamps", () => {
  const summary = buildEntityCorePublicResearchRetrievalSummary({
    query: "invalid timestamp source search",
    sources: [],
    retrievedAt: "2026-12-25T12:02:00",
  });

  assert.doesNotMatch(summary, /Public search results retrieved:/);
  assert.match(summary, /Data Scout did not retrieve any usable public source leads/);
});

const requiredReportFooter = [
  "Evidence boundary",
  "Source claims remain unverified.",
  "No trade, broker order or external financial transaction was performed.",
].join("\n");

test("report output remains unchanged below its limit and uses the shared default bound", () => {
  const body = "A complete bounded report.";
  assert.equal(boundEntityCoreReportText(body, requiredReportFooter), body + "\n\n" + requiredReportFooter);
  assert.equal(MAX_ENTITY_CORE_REPORT_CHARS, 10_000);
});

test("oversized reports disclose omission and preserve the complete evidence and transaction footer", () => {
  const body = "Captured source details and analysis. ".repeat(2_000);
  const report = boundEntityCoreReportText(body, requiredReportFooter, 320);

  assert.ok(report.length <= 320, "the complete report must stay inside the configured output limit");
  assert.ok(report.startsWith("Captured source details"));
  assert.match(report, /Some report detail was omitted to fit the response limit/);
  assert.ok(report.endsWith(requiredReportFooter), "the exact required evidence boundary must remain at the end");
  assert.match(report, /No trade, broker order or external financial transaction was performed\./);
});

test("report bounding never leaves a split UTF-16 surrogate before the truncation notice", () => {
  const body = "Evidence " + "😀".repeat(500);
  for (const maxChars of [270, 271, 272, 273]) {
    const report = boundEntityCoreReportText(body, requiredReportFooter, maxChars);
    assert.ok(!/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/.test(report));
    assert.ok(!/(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(report));
    assert.ok(report.length <= maxChars);
    assert.ok(report.endsWith(requiredReportFooter));
  }
});

test("report bounding rejects invalid input and limits too small to keep the required footer", () => {
  assert.throws(() => boundEntityCoreReportText(null, requiredReportFooter), /body must be text/);
  assert.throws(() => boundEntityCoreReportText("body", " "), /footer must be non-empty/);
  assert.throws(() => boundEntityCoreReportText("body", requiredReportFooter, 0), /positive safe integer/);
  assert.throws(() => boundEntityCoreReportText("a long body", requiredReportFooter, 20), /too small to preserve/);
});
