export const MAX_ENTITY_CORE_REPORT_CHARS = 10_000;

const REPORT_TRUNCATION_NOTICE =
  "Some report detail was omitted to fit the response limit. Inspect the source disclosure and task trace for supporting evidence details.";

function safePrefix(value, maxChars) {
  let prefix = value.slice(0, maxChars);
  if (prefix.length) {
    const lastCodeUnit = prefix.charCodeAt(prefix.length - 1);
    if (lastCodeUnit >= 0xd800 && lastCodeUnit <= 0xdbff) {
      prefix = prefix.slice(0, -1);
    }
  }
  return prefix.trimEnd();
}

/**
 * Bound a generated report without dropping its required evidence/safety
 * footer. The omitted-detail notice makes the loss of lower-priority report
 * text explicit instead of silently cutting the response at an arbitrary
 * character offset.
 */
export function boundEntityCoreReportText(
  reportBody,
  requiredFooter,
  maxChars = MAX_ENTITY_CORE_REPORT_CHARS,
) {
  if (typeof reportBody !== "string") {
    throw new TypeError("Entity Core report body must be text.");
  }
  if (typeof requiredFooter !== "string" || !requiredFooter.trim()) {
    throw new TypeError("Entity Core report footer must be non-empty text.");
  }
  if (!Number.isSafeInteger(maxChars) || maxChars < 1) {
    throw new TypeError("Entity Core report character limit must be a positive safe integer.");
  }

  const completeReport = reportBody
    ? reportBody + "\n\n" + requiredFooter
    : requiredFooter;
  if (completeReport.length <= maxChars) return completeReport;

  const suffix = "\n\n" + REPORT_TRUNCATION_NOTICE + "\n\n" + requiredFooter;
  const availableBodyChars = maxChars - suffix.length;
  if (availableBodyChars < 1) {
    throw new RangeError("Entity Core report character limit is too small to preserve its required evidence footer.");
  }

  const boundedReport = safePrefix(reportBody, availableBodyChars) + suffix;
  if (boundedReport.length > maxChars) {
    throw new Error("Entity Core report exceeded its enforced character limit.");
  }
  return boundedReport;
}
