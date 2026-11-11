export const TWO_GROUP_MAX_OBSERVATIONS = 2500;
export const TWO_GROUP_MIN_PER_SAMPLE = 5;
export const TWO_GROUP_DEFAULT_RESAMPLES = 1999;
export const TWO_GROUP_MAX_RESAMPLES = 4999;

export interface TwoGroupInferenceOptions {
  resamples?: number;
  seed?: number;
}

export interface TwoGroupInferenceResult {
  method: "independent two-sided permutation test + percentile bootstrap interval";
  groupACount: number;
  groupBCount: number;
  groupAMean: number;
  groupBMean: number;
  observedDifference: number;
  pValue: number;
  confidenceLevel: 0.95;
  intervalLower: number;
  intervalUpper: number;
  resamples: number;
  seed: number;
}

function mean(values: readonly number[]) {
  let total = 0;
  for (const value of values) total += value;
  const result = total / values.length;
  if (!Number.isFinite(result)) throw new Error("The selected values are too large for a stable numeric calculation.");
  return result;
}

function defaultSeed(groupA: readonly number[], groupB: readonly number[]) {
  const text = groupA.length + "|" + groupA.map(String).join(",") + "|" + groupB.length + "|" + groupB.map(String).join(",");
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
 * Runs deterministic, browser-safe inference for two independent groups.
 * A two-sided permutation test is paired with a 95% percentile bootstrap
 * interval for the difference in means (group A minus group B).
 *
 * The test assumes independent, exchangeable observations under the null.
 * Do not use it for paired, clustered, repeated-measures, or time-dependent data.
 */
export function performTwoGroupInference(
  groupA: readonly number[],
  groupB: readonly number[],
  options: TwoGroupInferenceOptions = {},
): TwoGroupInferenceResult {
  if (!Array.isArray(groupA) || !Array.isArray(groupB)) {
    throw new Error("Choose two groups of numeric observations.");
  }
  if (groupA.length < TWO_GROUP_MIN_PER_SAMPLE || groupB.length < TWO_GROUP_MIN_PER_SAMPLE) {
    throw new Error("At least 5 valid observations are required in each group.");
  }
  if (groupA.length + groupB.length > TWO_GROUP_MAX_OBSERVATIONS) {
    throw new Error("This local analysis is limited to 2,500 combined observations for browser responsiveness.");
  }
  for (const value of [...groupA, ...groupB]) {
    if (typeof value !== "number" || !Number.isFinite(value)) {
      throw new Error("Every observation must be a finite number. Remove or filter invalid values first.");
    }
  }

  const resamples = options.resamples ?? TWO_GROUP_DEFAULT_RESAMPLES;
  if (!Number.isInteger(resamples) || resamples < 99 || resamples > TWO_GROUP_MAX_RESAMPLES) {
    throw new Error("Choose between 99 and 4,999 resamples.");
  }
  const suppliedSeed = options.seed;
  if (suppliedSeed !== undefined && (!Number.isInteger(suppliedSeed) || suppliedSeed < 0 || suppliedSeed > 0xffffffff)) {
    throw new Error("The random seed must be an unsigned 32-bit integer.");
  }

  const groupAMean = mean(groupA);
  const groupBMean = mean(groupB);
  const observedDifference = groupAMean - groupBMean;
  if (!Number.isFinite(observedDifference)) {
    throw new Error("The difference between these groups is outside the supported numeric range.");
  }

  const seed = suppliedSeed === undefined ? defaultSeed(groupA, groupB) : suppliedSeed >>> 0;
  const random = createRandom(seed);
  const pooled = [...groupA, ...groupB];
  const groupASize = groupA.length;
  const indices = Array.from({ length: pooled.length }, (_, index) => index);
  const observedMagnitude = Math.abs(observedDifference);
  const tolerance = Number.EPSILON * Math.max(1, observedMagnitude) * 16;
  let extremeCount = 0;

  // Fisher–Yates shuffling is uniform; reshuffling the prior permutation is valid.
  for (let iteration = 0; iteration < resamples; iteration += 1) {
    for (let index = indices.length - 1; index > 0; index -= 1) {
      const swapIndex = Math.floor(random() * (index + 1));
      const previous = indices[index];
      indices[index] = indices[swapIndex];
      indices[swapIndex] = previous;
    }
    let sumA = 0;
    let sumB = 0;
    for (let index = 0; index < groupASize; index += 1) sumA += pooled[indices[index]];
    for (let index = groupASize; index < indices.length; index += 1) sumB += pooled[indices[index]];
    const difference = sumA / groupASize - sumB / (pooled.length - groupASize);
    if (!Number.isFinite(difference)) {
      throw new Error("A resampled statistic exceeded the supported numeric range.");
    }
    if (Math.abs(difference) + tolerance >= observedMagnitude) extremeCount += 1;
  }
  // The +1 correction prevents a Monte Carlo p-value of zero.
  const pValue = (extremeCount + 1) / (resamples + 1);

  const bootstrapDifferences = new Array<number>(resamples);
  for (let iteration = 0; iteration < resamples; iteration += 1) {
    let sumA = 0;
    let sumB = 0;
    for (let index = 0; index < groupA.length; index += 1) {
      sumA += groupA[Math.floor(random() * groupA.length)];
    }
    for (let index = 0; index < groupB.length; index += 1) {
      sumB += groupB[Math.floor(random() * groupB.length)];
    }
    const difference = sumA / groupA.length - sumB / groupB.length;
    if (!Number.isFinite(difference)) {
      throw new Error("A bootstrap statistic exceeded the supported numeric range.");
    }
    bootstrapDifferences[iteration] = difference;
  }
  bootstrapDifferences.sort((left, right) => left - right);

  return {
    method: "independent two-sided permutation test + percentile bootstrap interval",
    groupACount: groupA.length,
    groupBCount: groupB.length,
    groupAMean,
    groupBMean,
    observedDifference,
    pValue,
    confidenceLevel: 0.95,
    intervalLower: quantile(bootstrapDifferences, 0.025),
    intervalUpper: quantile(bootstrapDifferences, 0.975),
    resamples,
    seed,
  };
}
