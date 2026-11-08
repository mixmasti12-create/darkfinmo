import test from "node:test";
import assert from "node:assert/strict";
import { parseTabularCsv } from "./tabular-csv.mjs";
import { profileDataset } from "./dataset-profile.mjs";
import { summarizeNumeric, summarizeCategorical } from "./descriptive-stats.mjs";
import { pearsonCorrelation } from "./correlation.mjs";
import { buildHistogram, buildCategoryBars, buildScatterData, buildLineData } from "./data-chart.mjs";

test("parses quoted commas, escaped quotes, BOM and CRLF locally", () => {
  const data = parseTabularCsv('\uFEFFname,score,note\r\n"Ada, Lovelace",10,"said ""hello"""\r\nGrace,12,analyst');
  assert.equal(data.rowCount, 2);
  assert.equal(data.rows[0][0], "Ada, Lovelace");
  assert.equal(data.rows[0][2], 'said "hello"');
  assert.equal(data.columns[1].name, "score");
});

test("preserves text cell whitespace instead of silently normalizing raw data", () => {
  const data = parseTabularCsv('name,amount\n"  keep spaces  "," 42 "');
  assert.equal(data.rows[0][0], "  keep spaces  ");
  assert.equal(data.rows[0][1], " 42 ");
});

test("detects semicolon and tab delimiters", () => {
  assert.equal(parseTabularCsv("name;score\nA;1\nB;2").delimiter, ";");
  assert.equal(parseTabularCsv("name\tscore\nA\t1\nB\t2").delimiter, "tab");
});

test("preserves duplicate headers with unique internal keys", () => {
  const data = parseTabularCsv("name,name\nA,1\nB,2");
  assert.deepEqual(data.duplicateHeaders, ["name"]);
  assert.notEqual(data.columns[0].key, data.columns[1].key);
});

test("rejects malformed quoting, inconsistent rows and oversized input", () => {
  assert.throws(() => parseTabularCsv('a,b\n"unfinished,1'), { code: "malformed_csv" });
  assert.throws(() => parseTabularCsv("a,b\n1"), { code: "invalid_row" });
  assert.throws(() => parseTabularCsv("a\n" + "x".repeat(40), { maxBytes: 10 }), { code: "csv_too_large" });
  assert.throws(() => parseTabularCsv("a\n1\n2", { maxRows: 1 }), { code: "too_many_rows" });
  assert.throws(() => parseTabularCsv("a,b\n1,2", { maxColumns: 1 }), { code: "too_many_columns" });
  assert.throws(() => parseTabularCsv("a\n" + "x".repeat(20), { maxCellLength: 10 }), { code: "cell_too_large" });
});

test("profiles missing values, duplicate rows, constants, and numeric outliers", () => {
  const data = parseTabularCsv("value,group,constant\n1,A,x\n2,A,x\n3,B,x\n4,B,x\n5,,x\n6,C,x\n7,C,x\n1000,D,x\n1000,D,x");
  const profile = profileDataset(data);
  assert.equal(profile.quality.duplicateRows, 1);
  assert.equal(profile.quality.constantColumns.includes("constant"), true);
  assert.equal(profile.quality.potentialOutliers, 2);
  assert.equal(profile.quality.missingCells, 1);
  assert.equal(profile.columns[0].inferredType, "numeric");
});

test("numeric summaries use sample standard deviation, interpolated quartiles, and missing values", () => {
  const result = summarizeNumeric([1, 2, 3, 4]);
  assert.equal(result.mean, 2.5);
  assert.equal(result.median, 2.5);
  assert.equal(result.sampleSd, Math.sqrt(5 / 3));
  assert.equal(result.q1, 1.75);
  assert.equal(result.q3, 3.25);
  const withMissing = summarizeNumeric(["", " ", null, 0, 2]);
  assert.equal(withMissing.count, 2);
  assert.equal(withMissing.missing, 3);
  assert.equal(withMissing.mean, 1);
});

test("categorical summaries count blanks separately", () => {
  const result = summarizeCategorical(["red", "blue", "red", "", null]);
  assert.equal(result.count, 3);
  assert.equal(result.missing, 2);
  assert.equal(result.frequencies[0].value, "red");
});

test("Pearson correlation uses pairwise complete observations and handles constants", () => {
  const result = pearsonCorrelation([1, 2, 3, ""], [2, 4, 6, 8]);
  assert.equal(result.n, 3);
  assert.equal(result.value, 1);
  assert.equal(pearsonCorrelation([1, 1, 1], [2, 3, 4]).value, null);
});

test("chart transforms exclude blanks and return bounded histogram and valid scatter points", () => {
  const histogram = buildHistogram([1, 2, 3, 4, 5], 2);
  assert.equal(histogram.count, 5);
  assert.equal(histogram.bins.length, 2);
  assert.equal(histogram.bins.reduce((sum, bin) => sum + bin.count, 0), 5);
  assert.equal(buildHistogram(["", " ", null, 0, 2]).count, 2);
  assert.equal(buildCategoryBars(["a", "b", "a"]).bars[0].value, "a");
  assert.equal(buildScatterData([1, "bad", 3], [2, 4, 6]).length, 2);
  assert.equal(buildScatterData([1, "", 3], [2, 4, ""]).length, 1);
  assert.equal(buildLineData(["2026-01-01", "2026-01-02"], [3, ""]).length, 1);
});

test("line chart transform preserves source row order", () => {
  const points = buildLineData(["2026-01-01", "2026-01-02", "2026-01-03"], [3, 1, 2]);
  assert.equal(points.length, 3);
  assert.equal(points[0].x, "2026-01-01");
  assert.equal(points[1].y, 1);
});

test("decodes UTF-8 bytes strictly and rejects invalid byte sequences", () => {
  const bytes = new TextEncoder().encode("name,value\\nAda,1");
  assert.equal(parseTabularCsv(bytes).rows[0][0], "Ada");
  assert.throws(() => parseTabularCsv(new Uint8Array([0x61, 0x2c, 0xff])), { code: "invalid_encoding" });
  assert.throws(() => parseTabularCsv(new Uint8Array([0x61, 0x00, 0x62])), { code: "invalid_encoding" });
});

test("numeric summaries remain finite for large-magnitude values when the result is representable", () => {
  const result = summarizeNumeric([1e300, 1e300 + 1e285, 1e300 - 1e285]);
  assert.equal(Number.isFinite(result.mean), true);
  assert.equal(Number.isFinite(result.sampleSd), true);
});

test("Pearson correlation remains stable for large-magnitude numeric values", () => {
  const result = pearsonCorrelation([1e300, 2e300, 3e300], [2e300, 4e300, 6e300]);
  assert.equal(result.value, 1);
});
