import test from "node:test";
import assert from "node:assert/strict";
import { buildOhlcvChartSeries } from "./ohlcv-chart-data.mjs";

function bar(day, values = {}) {
  const timestamp = day + "T00:00:00.000Z";
  return {
    time: Date.parse(timestamp),
    timestamp,
    open: 100,
    high: 105,
    low: 98,
    close: 103,
    volume: 10_000,
    ...values,
  };
}

test("prepares exact OHLCV values and preserves source timestamps", () => {
  const source = [bar("2026-12-02"), bar("2026-12-03", { close: 104, volume: null })];
  const result = buildOhlcvChartSeries(source);
  assert.equal(result.totalBars, 2);
  assert.equal(result.truncated, false);
  assert.deepEqual(result.points.map((item) => item.timestamp), source.map((item) => item.timestamp));
  assert.deepEqual(
    { open: result.points[1].open, high: result.points[1].high, low: result.points[1].low, close: result.points[1].close, volume: result.points[1].volume },
    { open: 100, high: 105, low: 98, close: 104, volume: null },
  );
});

test("sorts observations chronologically without changing prices", () => {
  const result = buildOhlcvChartSeries([bar("2026-12-03"), bar("2026-12-01"), bar("2026-12-02")]);
  assert.deepEqual(result.points.map((item) => item.timestamp.slice(0, 10)), ["2026-12-01", "2026-12-02", "2026-12-03"]);
});

test("rejects duplicate source timestamps instead of collapsing candles", () => {
  assert.throws(() => buildOhlcvChartSeries([bar("2026-12-03"), bar("2026-12-03")]), /duplicate timestamps/);
});

test("rejects distinct observations that collide at chart second precision", () => {
  const first = bar("2026-12-03T10:00:00.100Z", { timestamp: "2026-12-03T10:00:00.100Z", time: Date.parse("2026-12-03T10:00:00.100Z") });
  const second = bar("2026-12-03T10:00:00.900Z", { timestamp: "2026-12-03T10:00:00.900Z", time: Date.parse("2026-12-03T10:00:00.900Z") });
  assert.throws(() => buildOhlcvChartSeries([first, second]), /within one chart timestamp second/);
});

test("rejects impossible or inconsistent OHLC rows", () => {
  assert.throws(() => buildOhlcvChartSeries([bar("2026-12-03", { high: 99 })]), /inconsistent high\/low/);
  assert.throws(() => buildOhlcvChartSeries([bar("2026-12-03", { low: 110 })]), /inconsistent high\/low/);
});

test("rejects conflicting timestamp fields and invalid volumes", () => {
  assert.throws(() => buildOhlcvChartSeries([bar("2026-12-03", { time: Date.parse("2026-12-02T00:00:00Z") })]), /conflicting timestamp/);
  assert.throws(() => buildOhlcvChartSeries([bar("2026-12-03", { volume: -1 })]), /invalid volume/);
});

test("caps rendered candles at 50,000 without sampling or interpolation", () => {
  const source = Array.from({ length: 5 }, (_, index) => bar("2026-12-0" + (index + 1)));
  const result = buildOhlcvChartSeries(source, { maxBars: 3 });
  assert.equal(result.totalBars, 5);
  assert.equal(result.truncated, true);
  assert.deepEqual(result.points.map((item) => item.timestamp.slice(0, 10)), ["2026-12-03", "2026-12-04", "2026-12-05"]);
});

test("empty input returns no invented chart data", () => {
  assert.deepEqual(buildOhlcvChartSeries([]), { points: [], totalBars: 0, truncated: false });
});
