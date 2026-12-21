function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function normalizeReferences(value, field) {
  if (!Array.isArray(value) || value.length > 40
    || value.some((item) => typeof item !== "string" || !item.trim() || item.length > 180)) {
    throw new TypeError(field + " must be an array of at most forty bounded text references.");
  }
  return [...new Set(value.map((item) => item.trim()))];
}

/**
 * Deterministically verifies the structure and provenance boundary of a
 * Commander Finance & News report. It compares the delivered report with a
 * fresh reconstruction from the accepted task evidence; it does not verify
 * the truth of issuer, publisher, or market-data claims.
 */
export function verifyEntityCoreFinanceReport(input = {}) {
  const report = isObject(input.commanderReport) ? input.commanderReport : null;
  const expectedReportText = typeof input.expectedReportText === "string" ? input.expectedReportText : "";
  if (!expectedReportText || expectedReportText.length > 10_000) {
    throw new TypeError("Expected Finance & News report must contain between one and ten thousand characters.");
  }
  const expectedEvidenceRefs = normalizeReferences(input.expectedEvidenceRefs ?? [], "Expected evidence references");
  const acceptedSourceUrls = normalizeReferences(input.acceptedSourceUrls ?? [], "Accepted source URLs");
  const actualEvidenceRefs = report ? normalizeReferences(report.evidenceRefs ?? [], "Commander evidence references") : [];
  const reportText = report && typeof report.reportText === "string" ? report.reportText : "";
  const expectedReportSha256 = typeof input.expectedReportSha256 === "string" ? input.expectedReportSha256 : "";
  const rawUxReview = isObject(input.financeReportUxReview) ? input.financeReportUxReview : null;
  const uxCheckIds = [
    "report_length_bounded",
    "report_section_hierarchy_clear",
    "request_scope_visible",
    "accepted_sources_attributed",
    "limitations_and_no_trade_boundary_visible",
  ];
  const uxChecks = rawUxReview && Array.isArray(rawUxReview.checks) ? rawUxReview.checks : [];
  const uxEvidenceRefs = rawUxReview && Array.isArray(rawUxReview.evidenceRefs)
    ? normalizeReferences(rawUxReview.evidenceRefs, "UX review evidence references") : [];
  const uxReviewBoundToExactReport = Boolean(
    expectedReportSha256 && /^sha256:[a-f0-9]{64}$/.test(expectedReportSha256)
    && rawUxReview
    && rawUxReview.reviewType === "finance-report-presentation-review.v1"
    && rawUxReview.verificationStatus === "passed"
    && rawUxReview.reportSha256 === expectedReportSha256
    && JSON.stringify(uxEvidenceRefs) === JSON.stringify(expectedEvidenceRefs)
    && uxChecks.length === uxCheckIds.length
    && uxCheckIds.every((checkId) => uxChecks.some((check) =>
      isObject(check) && check.checkId === checkId && check.status === "passed"))
  );

  const checks = [
    {
      checkId: "commander_report_present",
      status: report && report.reportText && report.reportText.length <= 10_000 ? "passed" : "failed",
    },
    {
      checkId: "report_matches_deterministic_rebuild",
      status: reportText === expectedReportText ? "passed" : "failed",
    },
    {
      checkId: "evidence_references_match_accepted_ledger",
      status: JSON.stringify(actualEvidenceRefs) === JSON.stringify(expectedEvidenceRefs) ? "passed" : "failed",
    },
    {
      checkId: "accepted_source_urls_present",
      status: acceptedSourceUrls.every((url) => reportText.includes(url)) ? "passed" : "failed",
    },
    {
      checkId: "limitations_and_no_trade_boundary_preserved",
      status: reportText.includes("Evidence boundary")
        && reportText.includes("not verified facts")
        && reportText.includes("No trade, broker order or external financial transaction was performed.")
        ? "passed" : "failed",
    },
    {
      checkId: "ux_review_bound_to_exact_report",
      status: uxReviewBoundToExactReport ? "passed" : "failed",
    },
  ];
  const verificationStatus = checks.every((item) => item.status === "passed") ? "passed" : "failed";
  return Object.freeze({
    verificationStatus,
    checks: Object.freeze(checks.map((item) => Object.freeze(item))),
    summary: verificationStatus === "passed"
      ? "Commander report integrity passed: the report matches a deterministic rebuild from accepted task evidence and preserves its source and trading limitations. Underlying market and publisher claims remain unverified."
      : "Commander report integrity failed: the draft, accepted evidence references, source links, UX review binding or required limitations did not match the deterministic task evidence.",
  });
}
