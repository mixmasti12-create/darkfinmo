import type { CorrelationPair, DatasetProfile, ParsedDataset } from "./data-studio.types";

export function calculateCorrelations(
  dataset: ParsedDataset,
  profile: DatasetProfile,
  options?: { minimumPairs?: number; lowSampleThreshold?: number },
): CorrelationPair[];
