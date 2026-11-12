export const PAIRED_INFERENCE_MAX_PAIRS = 2500;
export const PAIRED_INFERENCE_MIN_PAIRS = 5;
export const PAIRED_INFERENCE_EXACT_MAX_PAIRS = 16;
export const PAIRED_INFERENCE_DEFAULT_RESAMPLES = 1999;
export const PAIRED_INFERENCE_MAX_RESAMPLES = 4999;

export interface PairedInferenceOptions {
  resamples?: number;
  seed?: number;
}

export interface PairedInferenceResult {
  method: "paired sign-flip permutation test + paired percentile bootstrap interval";
  pairCount: number;
  meanBefore: number;
  meanAfter: number;
  meanChange: number;
  medianChange: number;
  sampleStdDevChange: number;
  standardizedMeanChange: number | null;
  pValue: number;
  confidenceLevel: 0.95;
  intervalLower: number;
  intervalUpper: number;
  permutationMode: "exact" | "monte-carlo";
  resamples: number;
  seed: number;
}

function mean(values: readonly number[]) {
  let total = 0;
  for (const value of values) total += value;
  const result = total / values.length;
  if (!Number.isFinite(result)) throw new Error("The selected measurements are too large for a stable numeric calculation.");
  return result;
}

function median(values: readonly number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[middle - 1] + sorted[middle]) / 2
    : sorted[middle];
}

function sampleStandardDeviation(values: readonly number[], average: number) {
  if (values.length < 2) return 0;
  let sumSquares = 0;
  for (const value of values) sumSquares += (value - average) ** 2;
  const result = Math.sqrt(sumSquares / (values.length - 1));
  if (!Number.isFinite(result)) throw new Error("The measurement differences are outside the supported numeric range.");
  return result;
}

function defaultSeed(values: readonly number[]) {
  const text = values.length + "|" + values.map(String).join(",");
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

function createRandom(seed: number) {
  let state = seed >>> 0 || 0x6d2b79f5;
  return () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 0x100000000;
  };
}

function quantile(sorted: readonly number[], probability: number) {
  const position = (sorted.length - 1) * probability;
  const lowerIndex = Math.floor(position);
  const upperIndex = Math.ceil(position);
  const fraction = position - lowerIndex;
  return sorted[lowerIndex] + (sorted[upperIndex] - sorted[lowerIndex]) * fraction;
}

/**
 * Paired before/after inference. Each difference is after - before.
 *
 * The sign-flip permutation test assumes the two labels are exchangeable
 * within each pair under the null. The exact distribution is enumerated up
 * to 16 pairs; larger samples use a seeded Monte Carlo approximation.
 * The percentile bootstrap resamples whole paired differences.
 */
export function performPairedInference(
  before: readonly number[],
  after: readonly number[],
  options: PairedInferenceOptions = {},
): PairedInferenceResult {
  if (!Array.isArray(before) || !Array.isArray(after)) {
    throw new Error("Choose two aligned columns of numeric measurements.");
  }
  if (before.length !== after.length) {
    throw new Error("Before and after measurements must have the same number of rows.");
  }
  if (before.length < PAIRED_INFERENCE_MIN_PAIRS) {
    throw new Error("At least 5 complete matched pairs are required.");
  }
  if (before.length > PAIRED_INFERENCE_MAX_PAIRS) {
    throw new Error("This local analysis is limited to 2,500 matched pairs for browser responsiveness.");
  }
  for (const value of [...before, ...after]) {
    if (typeof value !== "number" || !Number.isFinite(value)) {
      throw new Error("Every paired measurement must be a finite number. Filter incomplete rows first.");
    }
  }

  const exact = before.length <= PAIRED_INFERENCE_EXACT_MAX_PAIRS;
  const requestedResamples = options.resamples ?? PAIRED_INFERENCE_DEFAULT_RESAMPLES;
  if (!Number.isInteger(requestedResamples) || requestedResamples < 99 || requestedResamples > PAIRED_INFERENCE_MAX_RESAMPLES) {
    throw new Error("Choose between 99 and 4,999 resamples.");
  }
  const suppliedSeed = options.seed;
  if (suppliedSeed !== undefined && (!Number.isInteger(suppliedSeed) || suppliedSeed < 0 || suppliedSeed > 0xffffffff)) {
    throw new Error("The random seed must be an unsigned 32-bit integer.");
  }

  const differences = after.map((value, index) => value - before[index]);
  if (differences.some((value) => !Number.isFinite(value))) {
    throw new Error("A paired difference exceeded the supported numeric range.");
  }
  const meanBefore = mean(before);
  const meanAfter = mean(after);
  const meanChange = mean(differences);
  const medianChange = median(differences);
  const sampleStdDevChange = sampleStandardDeviation(differences, meanChange);
  const standardizedMeanChange = sampleStdDevChange > 0
    ? meanChange / sampleStdDevChange
    : null;
  const observedMagnitude = Math.abs(meanChange);
  const tolerance = Number.EPSILON * Math.max(1, observedMagnitude) * 16;
  const seed = suppliedSeed === undefined ? defaultSeed(differences) : suppliedSeed >>> 0;
  let extremeCount = 0;
  let resamples = requestedResamples;
  let permutationMode: "exact" | "monte-carlo" = "monte-carlo";

  if (exact) {
    permutationMode = "exact";
    resamples = 2 ** differences.length;
    for (let mask = 0; mask < resamples; mask += 1) {
      let signedTotal = 0;
      for (let index = 0; index < differences.length; index += 1) {
        signedTotal += (mask & (1 << index)) === 0 ? -differences[index] : differences[index];
      }
      const permutedMean = signedTotal / differences.length;
      if (Math.abs(permutedMean) + tolerance >= observedMagnitude) extremeCount += 1;
    }
  } else {
    const random = createRandom(seed);
    for (let iteration = 0; iteration < requestedResamples; iteration += 1) {
      let signedTotal = 0;
      for (const difference of differences) {
        signedTotal += random() < 0.5 ? -difference : difference;
      }
      const permutedMean = signedTotal / differences.length;
      if (Math.abs(permutedMean) + tolerance >= observedMagnitude) extremeCount += 1;
    }
  }

  const pValue = exact
    ? extremeCount / resamples
    : (extremeCount + 1) / (requestedResamples + 1);

  const random = createRandom(seed ^ 0x9e3779b9);
  const bootstrapChanges = new Array<number>(requestedResamples);
  for (let iteration = 0; iteration < requestedResamples; iteration += 1) {
    let total = 0;
    for (let index = 0; index < differences.length; index += 1) {
      total += differences[Math.floor(random() * differences.length)];
    }
    const bootstrapMean = total / differences.length;
    if (!Number.isFinite(bootstrapMean)) {
      throw new Error("A bootstrap statistic exceeded the supported numeric range.");
    }
    bootstrapChanges[iteration] = bootstrapMean;
  }
  bootstrapChanges.sort((a, b) => a - b);

  return {
    method: "paired sign-flip permutation test + paired percentile bootstrap interval",
    pairCount: differences.length,
    meanBefore,
    meanAfter,
    meanChange,
    medianChange,
    sampleStdDevChange,
    standardizedMeanChange,
    pValue,
    confidenceLevel: 0.95,
    intervalLower: quantile(bootstrapChanges, 0.025),
    intervalUpper: quantile(bootstrapChanges, 0.975),
    permutationMode,
    resamples,
    seed,
  };
}
