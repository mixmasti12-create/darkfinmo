import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  performPairedInference,
  PAIRED_INFERENCE_DEFAULT_RESAMPLES,
  PAIRED_INFERENCE_EXACT_MAX_PAIRS,
  PAIRED_INFERENCE_MAX_PAIRS,
} from "../src/paired-statistical-inference.ts";

test("uses exact sign-flip enumeration for small paired samples", () => {
  const result = performPairedInference(
    [10, 20, 30, 40, 50, 60, 70, 80],
    [12, 22, 32, 42, 52, 62, 72, 82],
  );
  assert.equal(result.permutationMode, "exact");
  assert.equal(result.resamples, 2 ** 8);
  assert.equal(result.pValue, 2 / 256);
  assert.equal(result.pairCount, 8);
  assert.equal(result.meanChange, 2);
  assert.equal(result.intervalLower, 2);
  assert.equal(result.intervalUpper, 2);
});

test("paired bootstrap samples differences and preserves pairing", () => {
  const result = performPairedInference(
    [10, 20, 30, 40, 50, 60],
    [11, 23, 32, 45, 52, 66],
    { seed: 99, resamples: 999 },
  );
  assert.equal(result.meanChange, 3.1666666666666665);
  assert.ok(result.intervalLower <= result.meanChange);
  assert.ok(result.intervalUpper >= result.meanChange);
  assert.equal(result.pairCount, 6);
});

test("Monte Carlo sign-flip test is deterministic above the exact limit", () => {
  const before = Array.from({ length: PAIRED_INFERENCE_EXACT_MAX_PAIRS + 1 }, (_, index) => index);
  const after = before.map((value) => value + (value < 8 ? 2 : 0.25));
  const first = performPairedInference(before, after, { seed: 123, resamples: 999 });
  const second = performPairedInference(before, after, { seed: 123, resamples: 999 });
  assert.deepEqual(first, second);
  assert.equal(first.permutationMode, "monte-carlo");
  assert.equal(first.resamples, 999);
  assert.equal(first.seed, 123);
});

test("identical before and after measurements return no difference", () => {
  const values = [1, 2, 3, 4, 5, 6];
  const result = performPairedInference(values, values);
  assert.equal(result.meanChange, 0);
  assert.equal(result.pValue, 1);
  assert.equal(result.intervalLower, 0);
  assert.equal(result.intervalUpper, 0);
});

test("calculates paired standardized change and handles zero variance", () => {
  const varying = performPairedInference([1, 2, 3, 4, 5], [2, 4, 6, 8, 10]);
  assert.ok(typeof varying.standardizedMeanChange === "number");
  const constant = performPairedInference([1, 2, 3, 4, 5], [3, 4, 5, 6, 7]);
  assert.equal(constant.sampleStdDevChange, 0);
  assert.equal(constant.standardizedMeanChange, null);
});

test("rejects insufficient, misaligned, invalid and oversized pairs", () => {
  assert.throws(() => performPairedInference([1, 2, 3, 4], [2, 3, 4, 5]), /At least 5 complete matched pairs/);
  assert.throws(() => performPairedInference([1, 2, 3, 4, 5], [2, 3, 4, 5]), /same number of rows/);
  assert.throws(() => performPairedInference([1, 2, 3, 4, Number.NaN], [2, 3, 4, 5, 6]), /finite number/);
  const before = Array.from({ length: PAIRED_INFERENCE_MAX_PAIRS + 1 }, (_, index) => index);
  const after = before.map((value) => value + 1);
  assert.throws(() => performPairedInference(before, after), /limited to 2,500 matched pairs/);
});

test("rejects invalid resample counts and seeds", () => {
  const values = [1, 2, 3, 4, 5];
  const after = [2, 3, 4, 5, 6];
  assert.throws(() => performPairedInference(values, after, { resamples: 10 }), /between 99 and 4,999/);
  assert.throws(() => performPairedInference(values, after, { seed: -1 }), /unsigned 32-bit/);
});

test("does not mutate the paired arrays", () => {
  const before = [1, 2, 3, 4, 5];
  const after = [2, 3, 5, 7, 8];
  const beforeCopy = [...before];
  const afterCopy = [...after];
  performPairedInference(before, after);
  assert.deepEqual(before, beforeCopy);
  assert.deepEqual(after, afterCopy);
});

test("component performs only local analysis", async () => {
  const source = await readFile(new URL("../src/paired-statistical-inference-lab.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(source, /\bfetch\s*\(|XMLHttpRequest|localStorage|sessionStorage|indexedDB|sendBeacon/);
});
