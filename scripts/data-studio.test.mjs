import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { parseCsv, detectDelimiter } from "../src/tabular-csv.js";
import { profileDataset } from "../src/dataset-profile.js";
import { describeDataset } from "../src/descriptive-stats.js";
import { calculateCorrelations } from "../src/correlation.js";
import { escapeCsvCell, toCsv } from "../src/csv-export.js";

test("CSV parser handles BOM, CRLF, quoted delimiters, escaped quotes and embedded newlines", () => {
  const text = "\uFEFFname,notes,amount\r\nAlice,\"Hello, world\",10\r\nBob,\"line one\r\nline two\",20\r\nCarol,\"She said \"\"yes\"\"\",30\r\n";
  const parsed = parseCsv(text);
  assert.deepEqual(parsed.headers, ["name", "notes", "amount"]);
  assert.equal(parsed.rowCount, 3);
  assert.equal(parsed.rows[1][1], "line one\r\nline two");
  assert.equal(parsed.rows[2][1], 'She said "yes"');
  assert.equal(parsed.rows[0][2], "10");
});

test("delimiter detection supports semicolon, tab and pipe files", () => {
  assert.equal(detectDelimiter("name;value\nA;10"), ";");
  assert.equal(detectDelimiter("name\tvalue\nA\t10"), "\t");
  assert.equal(detectDelimiter("name|value\nA|10"), "|");
  assert.equal(parseCsv("name;value\nA;10").delimiter, ";");
});

test("duplicate and blank headers are normalized while ragged rows are preserved", () => {
  const parsed = parseCsv(",score,score\nA,1\nB,2,3,4");
  assert.deepEqual(parsed.headers, ["Column 1", "score", "score (2)", "Extra Column 1"]);
  assert.deepEqual(parsed.rows[0], ["A", "1", "", ""]);
  assert.deepEqual(parsed.rows[1], ["B", "2", "3", "4"]);
  assert.equal(parsed.duplicateHeaderCount, 1);
  assert.equal(parsed.shortRows, 1);
  assert.equal(parsed.expandedRows, 1);
});

test("blank lines and duplicate rows are reported without silently dropping valid empty cells", () => {
  const parsed = parseCsv("a,b\n1,2\n\n1,2\n,");
  assert.equal(parsed.skippedBlankRows, 1);
  assert.equal(parsed.duplicateRows, 1);
  assert.deepEqual(parsed.rows[2], ["", ""]);
});

test("parser rejects malformed quoting, invalid delimiters and resource-limit overruns", () => {
  assert.throws(() => parseCsv('a,b\n1,"unfinished'), /quoted field/);
  assert.throws(() => parseCsv("a,b\n1,2", { delimiter: ":" }), /Choose comma/);
  assert.throws(() => parseCsv("a\n1\n2", { hasHeader: false, maxRows: 1 }), /data-row limit/);
  assert.throws(() => parseCsv("a,b,c\n1,2,3", { maxColumns: 2 }), /column limit/);
  assert.throws(() => parseCsv("a,b\n1,2\n3,4", { maxCells: 2 }), /cell limit/);
});

test("profile identifies missing cells, constants, mixed values and IQR outliers", () => {
  const dataset = parseCsv("value,group,constant,mixed\n1,A,x,1\n2,A,x,2\n3,B,x,3\n4,B,x,4\n100,B,x,word\n,C,x,\n");
  const profile = profileDataset(dataset);
  const value = profile.columns.find((column) => column.name === "value");
  const constant = profile.columns.find((column) => column.name === "constant");
  const mixed = profile.columns.find((column) => column.name === "mixed");
  assert.equal(value.type, "number");
  assert.equal(value.missingCount, 1);
  assert.equal(value.outlierCount, 1);
  assert.equal(constant.isConstant, true);
  assert.equal(mixed.type, "mixed");
  assert.equal(profile.missingCellCount, 2);
});

test("descriptive statistics use sample standard deviation and interpolated type-7 quartiles", () => {
  const dataset = parseCsv("value\n2\n4\n4\n4\n5\n5\n7\n9");
  const profile = profileDataset(dataset);
  const stats = describeDataset(dataset, profile).numericColumns[0];
  assert.equal(stats.count, 8);
  assert.equal(stats.mean, 5);
  assert.equal(stats.median, 4.5);
  assert.equal(stats.q1, 4);
  assert.equal(stats.q3, 5.5);
  assert.ok(Math.abs(stats.sampleStdDev - 2.138089935299395) < 1e-10);
});

test("Pearson correlations use pairwise complete observations and flag constants or small samples", () => {
  const dataset = parseCsv("x,y,z\n1,2,5\n2,4,5\n3,6,5\n,8,5");
  const profile = profileDataset(dataset);
  const pairs = calculateCorrelations(dataset, profile);
  const xy = pairs.find((pair) => pair.xName === "x" && pair.yName === "y");
  const xz = pairs.find((pair) => pair.xName === "x" && pair.yName === "z");
  assert.equal(xy.nPairs, 3);
  assert.equal(xy.correlation, 1);
  assert.match(xy.warning, /Small sample/);
  assert.equal(xz.correlation, null);
  assert.match(xz.warning, /constant/);
});

test("CSV exports quote fields and neutralize formula-leading text while preserving numeric values", () => {
  assert.equal(escapeCsvCell("=1+1"), '"\t=1+1"');
  assert.equal(escapeCsvCell('He said "yes"'), '"He said ""yes"""');
  assert.equal(escapeCsvCell(-12), '"-12"');
  const output = toCsv([["column", "value"], ["@formula", 12]]);
  assert.match(output, /"\t@formula"/);
  assert.match(output, /"12"/);
});

test("Data Studio processing modules contain no network or browser-persistence calls", async () => {
  const paths = [
    "../src/tabular-csv.js",
    "../src/dataset-profile.js",
    "../src/descriptive-stats.js",
    "../src/correlation.js",
    "../src/csv-export.js",
    "../src/data-studio.worker.ts",
    "../src/data-studio.tsx",
    "../src/data-chart.tsx",
  ];
  for (const path of paths) {
    const source = await readFile(new URL(path, import.meta.url), "utf8");
    assert.doesNotMatch(source, /\bfetch\s*\(|XMLHttpRequest|localStorage|sessionStorage|indexedDB|sendBeacon/);
  }
});
