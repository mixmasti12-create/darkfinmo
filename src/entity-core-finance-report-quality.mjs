const SHA256 = /^sha256:[a-f0-9]{64}$/;
const MAX_REPORT_CHARS = 10_000;
const MAX_EVIDENCE_REFS = 80;

function isRecord(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function readInvocation(value) {
  if (!isRecord(value)
    || typeof value.invocationId !== "string"
    || !value.invocationId.trim()
    || value.invocationId.length > 200
    || typeof value.outputHash !== "string"
    || !SHA256.test(value.outputHash)) return null;
  return { invocationId: value.invocationId.trim(), outputHash: value.outputHash };
}

function readReport(value) {
  if (!isRecord(value)) return { reportText: "", evidenceRefs: [], evidenceRefsValid: false };
  const reportText = typeof value.reportText === "string" ? value.reportText : "";
  const rawRefs = value.evidenceRefs;
  const evidenceRefsValid = Array.isArray(rawRefs)
    && rawRefs.length <= MAX_EVIDENCE_REFS
    && rawRefs.every((item) => typeof item === "string"
      && item.trim().length > 0
      && item.trim().length <= 180
      && !/[\u0000-\u001f\u007f]/.test(item));
  const evidenceRefs = evidenceRefsValid ? [...new Set(rawRefs.map((item) => item.trim()))] : [];
  return { reportText, evidenceRefs, evidenceRefsValid };
}

function makeCheck(checkId, condition, notApplicable = false) {
  return { checkId, status: notApplicable ? "not_applicable" : condition ? "passed" : "failed" };
}

function stableJson(value) {
  if (Array.isArray(value)) return "[" + value.map(stableJson).join(",") + "]";
  if (isRecord(value)) return "{" + Object.keys(value).sort()
    .map((key) => JSON.stringify(key) + ":" + stableJson(value[key])).join(",") + "}";
  return JSON.stringify(value);
}

const RECOMMENDATIONS = Object.freeze({
  finance_report_title_clear: "Keep a clear Finance & News title and an explicit request heading.",
  finance_report_structure_scannable: "Separate the report into short, clearly labelled sections before publication.",
  finance_report_sources_and_dates_disclosed: "Show publisher links and distinguish publication metadata from retrieval timestamps, or explicitly state when no usable public sources were found.",
  finance_report_evidence_boundary_explicit: "Keep the evidence-boundary section explicit about discovery leads versus verified facts.",
  finance_report_uncertainty_disclosed: "Label historical scenarios, unsupported data and unvalidated forecasts as uncertain rather than predictive.",
  finance_report_no_trade_boundary_explicit: "Retain the explicit statement that no trade, broker order or external financial transaction was performed.",
  finance_report_quant_commentary_disclosed: "Keep supplemental Quant commentary visibly labelled as unverified unless separately Risk-reviewed.",
});

export function reviewEntityCoreFinanceReportQuality(input = {}) {
  const report = readReport(input.commanderReport);
  const commanderInvocation = readInvocation(input.commanderInvocation);
  const text = report.reportText;
  const paragraphs = text.split(/\n\s*\n/).map((item) => item.trim()).filter(Boolean);
  const hasPublisherLink = /Publisher link:\s*https:\/\/\S+/i.test(text);
  const explicitNoSources = /No usable public source leads were retrieved for this request\./i.test(text);
  const hasDateDisclosure = /(?:Search-provider publication date|Publisher-page publication metadata|Search retrieval timestamp|Page retrieval timestamp):/i.test(text);
  const hasQuantCommentary = /Quant Strategist qualitative evidence commentary/i.test(text);
  const checks = [
    makeCheck("finance_report_present", text.length >= 120 && text.length <= MAX_REPORT_CHARS),
    makeCheck("finance_report_title_clear", /^Finance & News research report(?:\r?\n|$)/.test(text)),
    makeCheck("finance_report_structure_scannable",
      paragraphs.length >= 5
      && /^Request:\s*\S/m.test(text)
      && /^Evidence boundary$/m.test(text)
      && !text.split(/\r?\n/).some((line) => line.length > 1_500)),
    makeCheck("finance_report_sources_and_dates_disclosed",
      (hasPublisherLink && hasDateDisclosure) || explicitNoSources,
      !hasPublisherLink && explicitNoSources),
    makeCheck("finance_report_evidence_boundary_explicit",
      /^Evidence boundary$/m.test(text) && /not verified facts/i.test(text)),
    makeCheck("finance_report_uncertainty_disclosed",
      /unvalidated,\s*not a calibrated prediction/i.test(text)
      && /unavailable[^.]*not inferred/i.test(text)),
    makeCheck("finance_report_no_trade_boundary_explicit",
      /No trade, broker order or external financial transaction was performed\./i.test(text)),
    makeCheck("finance_report_quant_commentary_disclosed",
      hasQuantCommentary ? /supplemental; not independently verified/i.test(text) : true,
      !hasQuantCommentary),
    makeCheck("finance_report_evidence_refs_bounded", report.evidenceRefsValid),
    makeCheck("finance_report_commander_invocation_bound", Boolean(commanderInvocation)),
  ];
  const qualityStatus = checks.some((item) => item.status === "failed") ? "needs-improvement" : "passed";
  const findings = checks.filter((item) => item.status === "failed")
    .map((item) => RECOMMENDATIONS[item.checkId] ?? "Correct the failed report-quality check before publication.");
  return {
    schemaVersion: 1,
    reviewType: "finance-news-report-quality",
    qualityStatus,
    commanderReportInvocationId: commanderInvocation?.invocationId ?? null,
    commanderReportOutputHash: commanderInvocation?.outputHash ?? null,
    reportTextCharacters: Math.min(text.length, MAX_REPORT_CHARS),
    evidenceRefCount: report.evidenceRefs.length,
    checks,
    findings,
    recommendations: findings,
    limitations: [
      "This deterministic UX review assesses report structure, readability and required disclosures only.",
      "It does not verify publisher identity, underlying facts, market data, investment suitability, forecast calibration or legal reuse rights.",
      "It does not test the live interface, accessibility conformance or user behaviour.",
    ],
  };
}

export function verifyFinanceReportQualityReview(input = {}) {
  const expected = reviewEntityCoreFinanceReportQuality({
    commanderReport: input.commanderReport,
    commanderInvocation: input.commanderInvocation,
  });
  const suppliedReview = input.uxReview;
  const uxReviewMatches = isRecord(suppliedReview) && stableJson(suppliedReview) === stableJson(expected);
  const actualCommanderInvocation = readInvocation(input.commanderInvocation);
  const suppliedTargetMatches = Boolean(actualCommanderInvocation)
    && suppliedReview?.commanderReportInvocationId === actualCommanderInvocation.invocationId
    && suppliedReview?.commanderReportOutputHash === actualCommanderInvocation.outputHash;
  const uxToolInvocation = readInvocation(input.uxReviewToolInvocation);
  const checks = [
    ...expected.checks,
    makeCheck("ux_review_matches_deterministic_reconstruction", uxReviewMatches),
    makeCheck("ux_review_target_receipt_matches_commander", suppliedTargetMatches),
    makeCheck("ux_review_tool_invocation_receipt_valid", Boolean(uxToolInvocation)),
    makeCheck("ux_review_step_completed", input.uxStepCompleted === true),
    makeCheck("risk_audit_step_completed", input.riskStepCompleted === true),
  ];
  const verificationStatus = expected.qualityStatus === "passed"
    && uxReviewMatches
    && suppliedTargetMatches
    && Boolean(uxToolInvocation)
    && input.uxStepCompleted === true
    && input.riskStepCompleted === true
    ? "passed" : "failed";
  const failedCount = checks.filter((item) => item.status === "failed").length;
  return {
    verificationStatus,
    summary: verificationStatus === "passed"
      ? "Risk Auditor independently reconstructed the UX review against the exact Commander report invocation; all report-quality checks passed."
      : "Risk Auditor blocked publication because the UX review, exact Commander report binding or one or more report-quality checks failed (" + failedCount + " failed check(s)).",
    checks,
    claimsIndependentlyVerified: false,
  };
}
