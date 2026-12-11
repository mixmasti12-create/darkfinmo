/**
 * Deterministic UX Intelligence review for the exact unpublished Finance & News
 * draft. This checks presentation and disclosure structure only; it does not
 * evaluate financial facts, publisher authenticity, data accuracy, WCAG
 * conformance, or actual user behaviour.
 */
function boundedReferences(value, field) {
  if (!Array.isArray(value) || value.length > 40
    || value.some((item) => typeof item !== "string" || !item.trim() || item.length > 180)) {
    throw new TypeError(field + " must be an array of at most forty bounded text references.");
  }
  return [...new Set(value.map((item) => item.trim()))];
}

export function reviewEntityCoreFinanceReportPresentation(input = {}) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new TypeError("Finance report UX review input must be an object.");
  }
  const reportText = typeof input.reportText === "string" ? input.reportText : "";
  const reportSha256 = typeof input.reportSha256 === "string" ? input.reportSha256 : "";
  const expectedRequest = typeof input.expectedRequest === "string"
    ? input.expectedRequest.replace(/\s+/g, " ").trim().slice(0, 220) : "";
  const acceptedSourceUrls = boundedReferences(input.acceptedSourceUrls ?? [], "Accepted source URLs");
  const evidenceRefs = boundedReferences(input.evidenceRefs ?? [], "Evidence references");
  const title = reportText.indexOf("Finance & News research report");
  const request = reportText.indexOf("Request:");
  const status = reportText.indexOf("Instrument and quantitative status");
  const boundary = reportText.indexOf("Evidence boundary");
  const lineEnd = request >= 0 ? reportText.indexOf("\n", request) : -1;
  const requestLine = request >= 0 ? reportText.slice(request, lineEnd < 0 ? undefined : lineEnd) : "";
  const sourceAttributionClear = acceptedSourceUrls.length
    ? acceptedSourceUrls.every((url) => reportText.includes("Publisher link: " + url))
    : reportText.includes("No usable public source leads were retrieved for this request.");
  const limitationsClear = reportText.includes("Evidence boundary")
    && reportText.includes("not verified facts")
    && reportText.includes("not a calibrated prediction")
    && reportText.includes("No trade, broker order or external financial transaction was performed.");
  const checks = [
    {
      checkId: "report_length_bounded",
      status: reportText.length >= 120 && reportText.length <= 10_000
        && /^sha256:[a-f0-9]{64}$/.test(reportSha256) ? "passed" : "failed",
    },
    {
      checkId: "report_section_hierarchy_clear",
      status: title >= 0 && request > title && status > request && boundary > status ? "passed" : "failed",
    },
    {
      checkId: "request_scope_visible",
      status: Boolean(expectedRequest && requestLine === "Request: " + expectedRequest) ? "passed" : "failed",
    },
    {
      checkId: "accepted_sources_attributed",
      status: sourceAttributionClear ? "passed" : "failed",
    },
    {
      checkId: "limitations_and_no_trade_boundary_visible",
      status: limitationsClear ? "passed" : "failed",
    },
  ];
  const verificationStatus = checks.every((item) => item.status === "passed") ? "passed" : "failed";
  return Object.freeze({
    reviewType: "finance-report-presentation-review.v1",
    reportSha256,
    verificationStatus,
    summary: verificationStatus === "passed"
      ? "UX Intelligence completed bounded presentation checks for the exact report. This does not verify financial claims, accessibility conformance or actual usability."
      : "UX Intelligence found presentation or disclosure checks that did not pass. The report must not proceed to final publication.",
    evidenceRefs: Object.freeze(evidenceRefs),
    checks: Object.freeze(checks.map((item) => Object.freeze(item))),
  });
}
