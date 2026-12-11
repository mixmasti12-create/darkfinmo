import test from "node:test";
import assert from "node:assert/strict";
import {
  reviewEntityCoreFinanceReportQuality,
  verifyFinanceReportQualityReview,
} from "../src/entity-core-finance-report-quality.mjs";

const commanderInvocation = {
  invocationId: "commander-finance-synthesis-1",
  outputHash: "sha256:" + "a".repeat(64),
};
const uxReviewToolInvocation = {
  invocationId: "ux-finance-review-1",
  outputHash: "sha256:" + "b".repeat(64),
};
const reportText = [
  "Finance & News research report",
  "",
  "Request: Review the selected listed company and recent evidence.",
  "",
  "Instrument and quantitative status",
  "No instrument-level quantitative report was returned for this request.",
  "",
  "Public sources",
  "1. Company update",
  "Publisher link: https://example.com/company-update",
  "Search-provider publication date (unverified): 2026-12-10",
  "Search retrieval timestamp: 2026-12-11T00:00:00.000Z",
  "",
  "Evidence boundary",
  "Search titles and excerpts are discovery leads, not verified facts. The report distinguishes source status and market-data availability; unavailable prices, fundamentals or forecasts are not inferred.",
  "Any historical-distribution scenario is experimental and unvalidated, not a calibrated prediction or personalised investment recommendation.",
  "No trade, broker order or external financial transaction was performed.",
].join("\n");

function fixture(overrides = {}) {
  return {
    commanderReport: {
      reportText,
      evidenceRefs: ["entity-evidence-1", "entity-evidence-2"],
    },
    commanderInvocation,
    ...overrides,
  };
}

test("UX Intelligence accepts a structured Finance & News report with explicit evidence and risk limits", () => {
  const review = reviewEntityCoreFinanceReportQuality(fixture());
  assert.equal(review.qualityStatus, "passed");
  assert.equal(review.commanderReportInvocationId, commanderInvocation.invocationId);
  assert.equal(review.commanderReportOutputHash, commanderInvocation.outputHash);
  assert.ok(review.checks.every((item) => item.status !== "failed"));
  assert.equal(JSON.stringify(review).includes(reportText), false);
});

test("UX Intelligence identifies missing evidence, uncertainty and no-trade disclosures", () => {
  const review = reviewEntityCoreFinanceReportQuality(fixture({
    commanderReport: {
      reportText: reportText
        .replace("Evidence boundary", "Evidence")
        .replace("not verified facts", "facts")
        .replace("unvalidated, not a calibrated prediction", "likely future return")
        .replace("No trade, broker order or external financial transaction was performed.", ""),
      evidenceRefs: [],
    },
  }));
  assert.equal(review.qualityStatus, "needs-improvement");
  for (const id of [
    "finance_report_evidence_boundary_explicit",
    "finance_report_uncertainty_disclosed",
    "finance_report_no_trade_boundary_explicit",
  ]) assert.ok(review.checks.some((item) => item.checkId === id && item.status === "failed"));
});

test("a report without source leads is acceptable only when that limitation is stated explicitly", () => {
  const noSources = reportText
    .replace(/Public sources[\s\S]*?Evidence boundary/, "Public sources\nNo usable public source leads were retrieved for this request.\n\nEvidence boundary");
  const review = reviewEntityCoreFinanceReportQuality(fixture({
    commanderReport: { reportText: noSources, evidenceRefs: [] },
  }));
  assert.equal(review.checks.find((item) => item.checkId === "finance_report_sources_and_dates_disclosed").status, "not_applicable");
  assert.equal(review.qualityStatus, "passed");
});

test("Risk Auditor accepts only an exact recomputation tied to the Commander and UX tool receipts", () => {
  const input = fixture();
  const uxReview = reviewEntityCoreFinanceReportQuality(input);
  const verification = verifyFinanceReportQualityReview({
    ...input,
    uxReview,
    uxReviewToolInvocation,
    uxStepCompleted: true,
    riskStepCompleted: true,
  });
  assert.equal(verification.verificationStatus, "passed");
  assert.ok(verification.checks.every((item) => item.status !== "failed"));
});

test("Risk Auditor rejects a changed Commander receipt or modified UX review", () => {
  const input = fixture();
  const uxReview = reviewEntityCoreFinanceReportQuality(input);
  const tampered = {
    ...uxReview,
    commanderReportOutputHash: "sha256:" + "c".repeat(64),
  };
  const verification = verifyFinanceReportQualityReview({
    ...input,
    commanderInvocation: {
      ...commanderInvocation,
      outputHash: "sha256:" + "d".repeat(64),
    },
    uxReview: tampered,
    uxReviewToolInvocation,
    uxStepCompleted: true,
    riskStepCompleted: true,
  });
  assert.equal(verification.verificationStatus, "failed");
  assert.ok(verification.checks.some((item) => item.checkId === "ux_review_matches_deterministic_reconstruction" && item.status === "failed"));
});

test("Risk Auditor does not pass when either specialist step is incomplete or its receipt is absent", () => {
  const input = fixture();
  const uxReview = reviewEntityCoreFinanceReportQuality(input);
  const verification = verifyFinanceReportQualityReview({
    ...input,
    uxReview,
    uxReviewToolInvocation: null,
    uxStepCompleted: false,
    riskStepCompleted: true,
  });
  assert.equal(verification.verificationStatus, "failed");
  assert.ok(verification.checks.some((item) => item.checkId === "ux_review_tool_invocation_receipt_valid" && item.status === "failed"));
  assert.ok(verification.checks.some((item) => item.checkId === "ux_review_step_completed" && item.status === "failed"));
});
