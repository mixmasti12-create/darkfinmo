import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCloseSeriesCsv } from './csv-series.mjs';
function csv(n = 20, close = (i) => 100 + i) {
  return 'timestamp,close\n' + Array.from({ length: n }, (_, i) =>
    new Date(Date.UTC(2026, 0, i + 1)).toISOString() + ',' + close(i)).join('\n');
}
test('parses a BOM-prefixed CSV and normalizes symbol and timestamps', () => {
  const data = parseCloseSeriesCsv('\uFEFF' + csv(), ' nifty 50 ');
  assert.equal(data.symbol, 'NIFTY 50'); assert.equal(data.points.length, 20);
  assert.equal(data.points[0].close, 100); assert.equal(data.points[0].timestamp, '2026-01-01T00:00:00.000Z');
});
test('accepts headers in reverse order and quoted cells', () => {
  const input = 'close,timestamp\n' + Array.from({ length: 20 }, (_, i) => (100 + i) + ',"' + new Date(Date.UTC(2026, 0, i + 1)).toISOString() + '"').join('\n');
  assert.equal(parseCloseSeriesCsv(input, 'TCS').points.length, 20);
});
test('enforces row bounds and exact header names', () => {
  assert.throws(() => parseCloseSeriesCsv(csv(19), 'TEST'), { code: 'insufficient_observations' });
  assert.throws(() => parseCloseSeriesCsv(csv(201), 'TEST'), { code: 'too_many_observations' });
  assert.throws(() => parseCloseSeriesCsv('date,price\n' + csv(20).split('\n').slice(1).join('\n'), 'TEST'), { code: 'invalid_header' });
});
test('rejects invalid closes, timezone-free timestamps, and non-chronological rows', () => {
  assert.throws(() => parseCloseSeriesCsv(csv(20, (i) => i === 3 ? 'Infinity' : 100 + i), 'TEST'), { code: 'invalid_close' });
  const timezoneFree = 'timestamp,close\n' + Array.from({ length: 20 }, (_, i) => '2026-01-' + String(i + 1).padStart(2, '0') + 'T00:00:00,' + (i + 1)).join('\n');
  assert.throws(() => parseCloseSeriesCsv(timezoneFree, 'TEST'), { code: 'invalid_timestamp' });
  const lines = csv().split('\n'); [lines[1], lines[2]] = [lines[2], lines[1]];
  assert.throws(() => parseCloseSeriesCsv(lines.join('\n'), 'TEST'), { code: 'invalid_timestamp_order' });
});
test('rejects malformed quotes, inconsistent rows, unsafe symbols, empty and oversized input', () => {
  assert.throws(() => parseCloseSeriesCsv('', 'TEST'), { code: 'empty_csv' });
  assert.throws(() => parseCloseSeriesCsv(csv().replace('100\n', '"100\n'), 'TEST'), { code: 'malformed_csv' });
  const badRow = 'timestamp,close\n' + Array.from({ length: 20 }, (_, i) => new Date(Date.UTC(2026,0,i+1)).toISOString()+','+(100+i)+(i===4?',unexpected':'')).join('\n');
  assert.throws(() => parseCloseSeriesCsv(badRow, 'TEST'), { code: 'invalid_row' });
  assert.throws(() => parseCloseSeriesCsv(csv(), '###'), { code: 'invalid_symbol' });
  assert.throws(() => parseCloseSeriesCsv('x'.repeat(16385), 'TEST'), { code: 'csv_too_large' });
});

test('rejects impossible calendar dates and out-of-range times', () => {
  const impossible = csv().replace('2026-01-06T00:00:00.000Z', '2026-02-31T00:00:00Z');
  assert.throws(() => parseCloseSeriesCsv(impossible, 'TEST'), { code: 'invalid_timestamp' });
  const badTime = csv().replace('2026-01-06T00:00:00.000Z', '2026-01-06T25:00:00Z');
  assert.throws(() => parseCloseSeriesCsv(badTime, 'TEST'), { code: 'invalid_timestamp' });
});
