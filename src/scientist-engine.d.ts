import type { AnalysisResult } from "./data-studio.types";
import type { ExperimentRecord } from "./ml-workbench.types";
import type { ScientistReport } from "./scientist-lab.types";

export function generateScientistReport(
  analysis: AnalysisResult,
  experiments?: ExperimentRecord[],
  researchQuestion?: string,
): ScientistReport;
export function scientistReportToMarkdown(report: ScientistReport): string;
