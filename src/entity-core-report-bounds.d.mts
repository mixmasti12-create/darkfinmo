export const MAX_ENTITY_CORE_REPORT_CHARS: number;

/**
 * Bound a generated report while preserving its required evidence/safety
 * footer and an explicit notice when report detail is omitted.
 */
export function boundEntityCoreReportText(
  reportBody: string,
  requiredFooter: string,
  maxChars?: number,
): string;
