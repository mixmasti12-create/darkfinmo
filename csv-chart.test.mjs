import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCloseChartGeometry } from './csv-chart.mjs';

const series = (closes) => closes.map((close, index) => ({
  timestamp: new Date(Date.UTC(2026, 0, index + 1)).toISOString(),
  close
}));

test('builds a bounded, responsive chart geometry from actual observations', () => {
  const geometry = buildCloseChartGeometry(series([100, 105, 98, 112]));
  assert.equal(geometry.width, 720);
  assert.equal(geometry.height, 260);
  assert.equal(geometry.points.length, 4);
  assert.equal(geometry.observedMin, 98);
  assert.equal(geometry.observedMax, 112);
  assert.ok(geometry.points.every(({ x, y }) =>
    Number.isFinite(x) && Number.isFinite(y) &&
    x >= geometry.plot.left && x <= geometry.plot.left + geometry.plot.width &&
    y >= geometry.plot.top && y <= geometry.plot.top + geometry.plot.height
  ));
  assert.equal(geometry.dateLabels[0].label, '2026-01-01');
  assert.equal(geometry.dateLabels[2].label, '2026-01-04');
});

test('flat price series produces finite coordinates without division by zero', () => {
  const geometry = buildCloseChartGeometry(series([25, 25, 25]));
  assert.equal(geometry.observedMin, 25);
  assert.equal(geometry.observedMax, 25);
  assert.ok(geometry.points.every((point) => Number.isFinite(point.y)));
  assert.equal(geometry.points[0].y, geometry.points[2].y);
});

test('rejects empty and invalid close/timestamp values', () => {
  assert.throws(() => buildCloseChartGeometry([]), /At least two/);
  assert.throws(() => buildCloseChartGeometry(series([10, Number.NaN])), /positive finite close/);
  assert.throws(() => buildCloseChartGeometry([{ timestamp: 'not-a-date', close: 10 }, { timestamp: '2026-01-02T00:00:00Z', close: 11 }]), /valid timestamp/);
});
