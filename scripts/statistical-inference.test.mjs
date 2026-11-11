import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  performTwoGroupInference,
  TWO_GROUP_DEFAULT_RESAMPLES,
  TWO_GROUP_MAX_OBSERVATIONS
} from "../src/statistical-inference.ts";

test("two-group inference is deterministic for identical data and seed", () => {
  const first = performTwoGroupInference([1, 2, 3, 4, 5, 6], [8, 9, 10, 11, 12, 13], { seed: 42, resamples: 999 });
  const second = performTwoGroupInference([1, 2, 3, 4, 5, 6], [8, 9, 10, 11, 12, 13], { seed: 42, resamples: 999 });
  assert.deepEqual(first, second);
  assert.equal(first.seed, 42);
  assert.equal(first.resamples, 999);
});

test("uses the documented default resample count and derives a repeatable seed", () => {
  const groupA = [1, 2, 3, 4, 5];
  const groupB = [6, 7, 8, 9, 10];
  const first = performTwoGroupInference(groupA, groupB);
  const second = performTwoGroupInference(groupA, groupB);
  assert.equal(first.resamples, TWO_GROUP_DEFAULT_RESAMPLES);
  assert.equal(first.seed, second.seed);
  assert.equal(first.pValue, second.pValue);
});

test("strongly separated groups produce a negative difference and interval below zero", () => {
  const result = performTwoGroupInference(
    [1, 2, 3, 4, 5, 6, 7, 8],
    [20, 21, 22, 23, 24, 25, 26, 27],
    { seed: 7, resamples: 1999 },
  );
  assert.ok(result.observedDifference < 0, "Group A minus Group B should be negative");
  assert.ok(result.intervalUpper < 0);
  assert.ok(result.pValue <= 0.01);
  assert.ok(result.pValue > 0, "Monte Carlo p-values must not be zero");
});

test("identical groups do not report a spurious difference", () => {
  const result = performTwoGroupInference([1, 1, 1, 1, 1], [1, 1, 1, 1, 1], { seed: 3, resamples: 999 });
  assert.equal(result.observedDifference, 0);
  assert.equal(result.pValue, 1);
  assert.equal(result.intervalLower, 0);
  assert.equal(result.intervalUpper, 0);
});

test("input arrays are not mutated", () => {
  const a = [2, 3, 4, 5, 6];
  const b = [7, 8, 9, 10, 11];
  const beforeA = [...a];
  const beforeB = [...b];
  performTwoGroupInference(a, b, { resamples: 999 });
  assert.deepEqual(a, beforeA);
  assert.deepEqual(b, beforeB);
});

test("requires at least five valid observations per group", () => {
  assert.throws(() => performTwoGroupInference([1, 2, 3, 4], [6, 7, 8, 9, 10]), /At least 5 valid observations/);
});

test("rejects non-finite observations and invalid resample counts", () => {
  assert.throws(() => performTwoGroupInference([1, 2, 3, 4, Number.NaN], [6, 7, 8, 9, 10]), /finite number/);
  assert.throws(() => performTwoGroupInference([1, 2, 3, 4, 5], [6, 7, 8, 9, 10], { resamples: 40 }), /between 99 and 4,999/);
  assert.throws(() => performTwoGroupInference([1, 2, 3, 4, 5], [6, 7, 8, 9, 10], { seed: -1 }), /unsigned 32-bit/);
});

test("caps computation for browser responsiveness", () => {
  const groupA = Array.from({ length: 1251 }, (_, index) => index);
  const groupB = Array.from({ length: 1250 }, (_, index) => index + 1);
  assert.equal(groupA.length + groupB.length, TWO_GROUP_MAX_OBSERVATIONS + 1);
  assert.throws(() => performTwoGroupInference(groupA, groupB), /limited to 2,500 combined observations/);
});

test("component is local-only and does not access network or browser persistence", async () => {
  const source = await readFile(new URL("../src/statistical-inference-lab.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(source, /\bfetch\s*\(|XMLHttpRequest|localStorage|sessionStorage|indexedDB|sendBeacon/);
});
