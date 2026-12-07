const SHA256 = /^sha256:[a-f0-9]{64}$/;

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
        && reportText.includes("No broker order, real-money trade or paper trade was placed.")
        ? "passed" : "failed",
    },
  ];
  const verificationStatus = checks.every((item) => item.status === "passed") ? "passed" : "failed";
  return Object.freeze({
    verificationStatus,
    checks: Object.freeze(checks.map((item) => Object.freeze(item))),
    summary: verificationStatus === "passed"
      ? "Commander report integrity passed: the report matches a deterministic rebuild from accepted task evidence and preserves its source and trading limitations. Underlying market and publisher claims remain unverified."
      : "Commander report integrity failed: the draft, accepted evidence references, source links, or required limitations did not match the deterministic task evidence.",
    reportDigestPresent: typeof report?.reportDigest === "string" && SHA256.test(report.reportDigest),
  });
}
