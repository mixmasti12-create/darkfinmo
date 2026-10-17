import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeCloseSeries } from './series-analysis.mjs';

function points(n = 25, closeFn = (i) => 100 + i) {
  return Array.from({ length: n }, (_, i) => ({ timestamp: new Date(Date.UTC(2026, 0, 1 + i)).toISOString(), close: closeFn(i) }));
}
test('computes descriptive metrics and explicitly abstains from forecasting', () => {
  const result = analyzeCloseSeries({ symbol: 'TEST', points: points() });
  assert.equal(result.source, 'user_supplied');
  assert.equal(result.sourceVerified, false);
  assert.equal(result.recordSchemaVersion, 1);
  assert.equal(result.provenance.schemaVersion, 1);
  assert.equal(result.provenance.timestamps.retrievedAt, null);
  assert.equal(result.provenance.freshness.status, "unverified");
  assert.equal(result.provenance.quality.sourceVerified, false);
  assert.equal(result.provenance.source.rightsStatus, "user_supplied_rights_unverified");
  assert.equal(result.observations, 25);
  assert.equal(result.firstClose, 100);
  assert.equal(result.lastClose, 124);
  assert.ok(Math.abs(result.totalReturnPct - 24) < 1e-9);
  assert.ok(Math.abs(result.sma5 - 122) < 1e-9);
  assert.ok(Math.abs(result.sma20 - 114.5) < 1e-9);
  assert.equal(result.forecast.status, 'not_generated');
  assert.equal(result.decision, 'abstain');
});
test('rejects series outside observation bounds', () => {
  assert.throws(() => analyzeCloseSeries({ symbol: 'TEST', points: points(19) }), { code: 'insufficient_observations' });
  assert.throws(() => analyzeCloseSeries({ symbol: 'TEST', points: points(201) }), { code: 'too_many_observations' });
});
test('rejects bad symbols, timestamps, timestamp order, and close values', () => {
  assert.throws(() => analyzeCloseSeries({ symbol: '###', points: points() }), { code: 'invalid_symbol' });
  const badTime = points(); badTime[2].timestamp = 'not-a-date';
  assert.throws(() => analyzeCloseSeries({ symbol: 'TEST', points: badTime }), { code: 'invalid_timestamp' });
  const outOfOrder = points(); outOfOrder[10].timestamp = outOfOrder[9].timestamp;
  assert.throws(() => analyzeCloseSeries({ symbol: 'TEST', points: outOfOrder }), { code: 'invalid_timestamp_order' });
  const badClose = points(); badClose[4].close = 0;
  assert.throws(() => analyzeCloseSeries({ symbol: 'TEST', points: badClose }), { code: 'invalid_close' });
});
test('reports drawdown and stable volatility for falling and flat series', () => {
  const falling = [100, 110, 105, 95, 90, 92, 94, 91, 89, 88, 90, 92, 95, 94, 93, 96, 97, 98, 99, 100];
  const result = analyzeCloseSeries({ symbol: 'TEST', points: points(falling.length, (i) => falling[i]) });
  assert.ok(result.maxDrawdownPct < 0);
  assert.equal(result.totalReturnPct, 0);
  assert.equal(result.trend, 'above_sma20');
  const flat = analyzeCloseSeries({ symbol: 'FLAT', points: points(25, () => 50) });
  assert.equal(flat.volatilityPctPerBar, 0);
  assert.equal(flat.totalReturnPct, 0);
});

test('rejects impossible calendar dates and timezone-free timestamps', () => {
  const impossible = points(); impossible[5].timestamp = '2026-02-31T00:00:00Z';
  assert.throws(() => analyzeCloseSeries({ symbol: 'TEST', points: impossible }), { code: 'invalid_timestamp' });
  const noZone = points(); noZone[5].timestamp = '2026-02-06T00:00:00';
  assert.throws(() => analyzeCloseSeries({ symbol: 'TEST', points: noZone }), { code: 'invalid_timestamp' });
});
