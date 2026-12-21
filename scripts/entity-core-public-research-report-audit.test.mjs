import test from "node:test";
import assert from "node:assert/strict";
import {
  buildEntityCorePublicResearchReportText,
  verifyEntityCorePublicResearchReport,
} from "../src/entity-core-public-research-report-audit.mjs";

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
