import assert from "node:assert/strict";
import test from "node:test";
import { webcrypto } from "node:crypto";
import { applyCorporateActions } from "./market-corporate-actions.mjs";
import {
  createMarketDatasetManifest,
  MARKET_DATASET_CANONICALIZATION,
  MARKET_DATASET_MANIFEST_SCHEMA_VERSION
} from "./market-dataset.mjs";

const bars = [
  { symbol: "RELIANCE", exchange: "NSE", timestamp: "2026-01-02T09:15:00+05:30", open: 100, high: 103, low: 99, close: 102, volume: 1000 },
  { symbol: "RELIANCE", exchange: "NSE", timestamp: "2026-01-02T09:20:00+05:30", open: 102, high: 104, low: 101, close: 103, volume: 1200 },
  { symbol: "CUSTOM", exchange: "NSE", timestamp: "2026-01-02T09:15:00+05:30", open: 20, high: 21, low: 19, close: 20.5, volume: null }
];

test("creates a SHA-256 content hash over all normalized OHLCV rows", async () => {
  const manifest = await createMarketDatasetManifest(bars, { crypto: webcrypto, interval: "5m" });
  assert.equal(manifest.schemaVersion, MARKET_DATASET_MANIFEST_SCHEMA_VERSION);
  assert.deepEqual(manifest.adjustment, { treatment: "unknown_unverified", declarationStatus: "not_declared" });
  assert.equal(manifest.canonicalization, MARKET_DATASET_CANONICALIZATION);
  assert.match(manifest.contentHash, /^sha256:[a-f0-9]{64}$/);
  assert.equal(manifest.hashAlgorithm, "SHA-256");
  assert.equal(manifest.rowCount, 3);
  assert.equal(manifest.instrumentCount, 2);
  assert.equal(manifest.firstTimestamp, "2026-01-02T03:45:00.000Z");
  assert.equal(manifest.lastTimestamp, "2026-01-02T03:50:00.000Z");
  assert.deepEqual(manifest.interval, { value: "5m", status: "user_declared_unverified" });
  assert.equal(manifest.source.sourceVerified, false);
  assert.equal(manifest.source.rightsStatus, "user_supplied_rights_unverified");
  assert.equal(manifest.instruments.find((item) => item.symbol === "RELIANCE").instrumentId, "nse-equity:equity:reliance");
  assert.equal(manifest.instruments.find((item) => item.symbol === "RELIANCE").mappingStatus, "reference_match_unverified");
  assert.equal(manifest.instruments.find((item) => item.symbol === "CUSTOM").instrumentId, null);
  assert.equal(manifest.instruments.find((item) => item.symbol === "CUSTOM").mappingStatus, "unresolved");
  assert.equal(manifest.quality.duplicateBarCount, 0);
});

test("hash is deterministic across equivalent input offsets and row ordering", async () => {
  const first = await createMarketDatasetManifest(bars, { crypto: webcrypto });
  const reordered = [bars[2], { ...bars[0], timestamp: "2026-01-02T03:45:00Z" }, { ...bars[1], timestamp: "2026-01-02T03:50:00Z" }];
  const second = await createMarketDatasetManifest(reordered, { crypto: webcrypto });
  assert.equal(first.contentHash, second.contentHash);
});

test("hash changes when any OHLCV value changes or the declared interval changes", async () => {
  const baseline = await createMarketDatasetManifest(bars, { crypto: webcrypto, interval: "5m" });
  const changedClose = await createMarketDatasetManifest(
    bars.map((bar, index) => index === 1 ? { ...bar, close: 103.25, high: 104.25 } : bar),
    { crypto: webcrypto, interval: "5m" }
  );
  const changedInterval = await createMarketDatasetManifest(bars, { crypto: webcrypto, interval: "1d" });
  const splitAdjustedDeclaration = await createMarketDatasetManifest(bars, {
    crypto: webcrypto,
    interval: "5m",
    adjustmentTreatment: "split_adjusted"
  });
  assert.notEqual(baseline.contentHash, changedClose.contentHash);
  assert.notEqual(baseline.contentHash, changedInterval.contentHash);
  assert.notEqual(baseline.contentHash, splitAdjustedDeclaration.contentHash);
  assert.equal(splitAdjustedDeclaration.adjustment.treatment, "split_adjusted");
  assert.equal(splitAdjustedDeclaration.adjustment.declarationStatus, "user_declared_unverified");
});

test("manifest does not expose raw rows or make a verified-source claim", async () => {
  const manifest = await createMarketDatasetManifest(bars, { crypto: webcrypto });
  assert.equal("rows" in manifest, false);
  assert.equal("observations" in manifest, false);
  assert.deepEqual(manifest.interval, { value: null, status: "not_declared" });
  assert.equal(manifest.source.verificationStatus, "user_supplied_unverified");
  assert.equal(manifest.source.sourceVerified, false);
  assert.ok(manifest.limitations.some((item) => /does not verify/i.test(item)));
});

test("validates input size, required OHLCV fields, timezones, OHLC and duplicate bars", async () => {
  await assert.rejects(createMarketDatasetManifest([], { crypto: webcrypto }), { code: "invalid_dataset_size" });
  await assert.rejects(createMarketDatasetManifest([{ ...bars[0], timestamp: "2026-01-02T09:15:00" }], { crypto: webcrypto }), { code: "invalid_dataset_timestamp" });
  await assert.rejects(createMarketDatasetManifest([{ ...bars[0], high: 98 }], { crypto: webcrypto }), { code: "invalid_dataset_ohlc" });
  await assert.rejects(createMarketDatasetManifest([{ ...bars[0], volume: -1 }], { crypto: webcrypto }), { code: "invalid_dataset_volume" });
  await assert.rejects(createMarketDatasetManifest([bars[0], bars[0]], { crypto: webcrypto }), { code: "duplicate_dataset_bar" });
});

test("rejects non-chronological rows within an instrument rather than silently reordering them", async () => {
  await assert.rejects(createMarketDatasetManifest([bars[1], bars[0]], { crypto: webcrypto }), { code: "invalid_dataset_chronology" });
});

test("rejects unsupported adjustment declarations rather than silently accepting them", async () => {
  await assert.rejects(
    createMarketDatasetManifest(bars, { crypto: webcrypto, adjustmentTreatment: "verified_split_adjusted" }),
    { code: "invalid_dataset_adjustment_treatment" }
  );
});

test("never falls back to a weak summary hash if Web Crypto is unavailable", async () => {
  await assert.rejects(createMarketDatasetManifest(bars, { crypto: null }), { code: "dataset_hash_unavailable" });
});


test("global manifest date bounds include every instrument, not only the sorted first and last symbols", async () => {
  const multi = [
    { symbol: "AAA", exchange: "NSE", timestamp: "2026-01-02T10:00:00Z", open: 10, high: 11, low: 9, close: 10, volume: 1 },
    { symbol: "ZZZ", exchange: "NSE", timestamp: "2026-01-02T09:00:00Z", open: 20, high: 21, low: 19, close: 20, volume: 1 }
  ];
  const manifest = await createMarketDatasetManifest(multi, { crypto: webcrypto });
  assert.equal(manifest.firstTimestamp, "2026-01-02T09:00:00.000Z");
  assert.equal(manifest.lastTimestamp, "2026-01-02T10:00:00.000Z");
});

test("rejects impossible calendar dates even when Date.parse would normalize them", async () => {
  await assert.rejects(
    createMarketDatasetManifest([{ ...bars[0], timestamp: "2026-02-30T09:15:00Z" }], { crypto: webcrypto }),
    { code: "invalid_dataset_timestamp" }
  );
});

test("manifest hashes corporate-action event provenance and formula metadata", async () => {
  const rawBars = [
    { symbol: "RELIANCE", exchange: "NSE", timestamp: "2026-01-02T09:15:00Z", open: 100, high: 105, low: 99, close: 104, volume: 1000 },
    { symbol: "RELIANCE", exchange: "NSE", timestamp: "2026-01-05T09:15:00Z", open: 50, high: 52, low: 49, close: 51, volume: 2000 }
  ];
  const applied = applyCorporateActions(rawBars.map((bar, index) => ({
    ...bar, sessionDate: index === 0 ? "2026-01-02" : "2026-01-05", time: Date.parse(bar.timestamp)
  })), [{
    type: "split", symbol: "RELIANCE", exchange: "NSE", exDate: "2026-01-05",
    newShares: 2, oldShares: 1,
    sourceName: "User supplied issuer notice",
    sourceReference: "Filing page 12",
    sourceUrl: "https://example.test/issuer/filing.pdf"
  }]);
  const first = await createMarketDatasetManifest(applied.bars, {
    crypto: webcrypto,
    interval: "1d",
    adjustmentTreatment: applied.adjustmentTreatment,
    adjustmentEvents: applied.events
  });
  assert.equal(first.schemaVersion, MARKET_DATASET_MANIFEST_SCHEMA_VERSION);
  assert.equal(first.adjustmentEvents.length, 1);
  assert.equal(first.adjustmentEvents[0].sourceStatus, "user_supplied_unverified");
  assert.equal(first.adjustmentEvents[0].source.reference, "Filing page 12");
  assert.ok(first.limitations.some((item) => /does not verify/i.test(item)));

  const differentSource = await createMarketDatasetManifest(applied.bars, {
    crypto: webcrypto,
    interval: "1d",
    adjustmentTreatment: applied.adjustmentTreatment,
    adjustmentEvents: [{ ...applied.events[0], source: { ...applied.events[0].source, reference: "Filing page 13" } }]
  });
  assert.notEqual(first.contentHash, differentSource.contentHash);
});


test("hash includes user-declared source and rights provenance without verifying either", async () => {
  const base = await createMarketDatasetManifest(bars, { crypto: webcrypto });
  const declared = await createMarketDatasetManifest(bars, {
    crypto: webcrypto,
    sourceDeclaration: {
      name: "Example exchange data export",
      reference: "https://data.example.test/export/RELIANCE",
      rightsClaim: "internal_research_declared",
      rightsEvidenceReference: "Agreement reference RF-2026-01"
    }
  });
  const changedSource = await createMarketDatasetManifest(bars, {
    crypto: webcrypto,
    sourceDeclaration: {
      name: "Different provider",
      reference: "https://data.example.test/export/RELIANCE",
      rightsClaim: "internal_research_declared",
      rightsEvidenceReference: "Agreement reference RF-2026-01"
    }
  });
  const changedRightsClaim = await createMarketDatasetManifest(bars, {
    crypto: webcrypto,
    sourceDeclaration: {
      name: "Example exchange data export",
      reference: "https://data.example.test/export/RELIANCE",
      rightsClaim: "derived_outputs_declared",
      rightsEvidenceReference: "Agreement reference RF-2026-01"
    }
  });
  assert.notEqual(base.contentHash, declared.contentHash);
  assert.notEqual(declared.contentHash, changedSource.contentHash);
  assert.notEqual(declared.contentHash, changedRightsClaim.contentHash);
  assert.equal(declared.source.declaration.name, "Example exchange data export");
  assert.equal(declared.source.declaration.rightsClaim, "internal_research_declared");
  assert.equal(declared.source.declaration.declarationStatus, "user_declared_unverified");
  assert.equal(declared.source.declaration.rightsStatus, "user_supplied_rights_unverified");
  assert.equal(declared.source.sourceVerified, false);
  assert.equal(declared.source.rightsStatus, "user_supplied_rights_unverified");
  assert.ok(declared.limitations.some((item) => /user declarations only/i.test(item)));
});

test("public display and redistribution claims require an evidence reference but remain unverified", async () => {
  await assert.rejects(
    createMarketDatasetManifest(bars, {
      crypto: webcrypto,
      sourceDeclaration: { name: "Provider", rightsClaim: "public_display_permission_claimed" }
    }),
    { code: "dataset_public_rights_evidence_required" }
  );
  const manifest = await createMarketDatasetManifest(bars, {
    crypto: webcrypto,
    sourceDeclaration: {
      name: "Provider",
      rightsClaim: "public_redistribution_permission_claimed",
      rightsEvidenceReference: "Written agreement section 4.2"
    }
  });
  assert.equal(manifest.source.declaration.rightsClaim, "public_redistribution_permission_claimed");
  assert.equal(manifest.source.declaration.rightsStatus, "user_supplied_rights_unverified");
  assert.equal(manifest.source.sourceVerified, false);
});

test("rejects unsafe or unsupported source-declaration values", async () => {
  await assert.rejects(
    createMarketDatasetManifest(bars, {
      crypto: webcrypto,
      sourceDeclaration: { name: "Provider", reference: "http://insecure.example.test" }
    }),
    { code: "invalid_dataset_source_reference" }
  );
  await assert.rejects(
    createMarketDatasetManifest(bars, {
      crypto: webcrypto,
      sourceDeclaration: { name: "Provider", rightsClaim: "licensed_and_verified" }
    }),
    { code: "invalid_dataset_source_rights_claim" }
  );
  await assert.rejects(
    createMarketDatasetManifest(bars, {
      crypto: webcrypto,
      sourceDeclaration: { name: " ".repeat(4) }
    }),
    { code: "invalid_dataset_source_name" }
  );
});

test("manifest rejects adjustment events that claim verification or inconsistent factors", async () => {
  const event = {
    eventId: "RELIANCE:NSE:2026-01-05:split",
    symbol: "RELIANCE",
    exchange: "NSE",
    exDate: "2026-01-05",
    type: "split",
    newShares: 2,
    oldShares: 1,
    priceFactor: 0.5,
    quantityFactor: 2,
    affectedRows: 10,
    formula: "price divided by split ratio",
    sourceStatus: "user_supplied_unverified",
    source: { name: "User input", reference: "Notice text", url: null, verificationStatus: "user_supplied_unverified" }
  };
  await assert.rejects(
    createMarketDatasetManifest(bars, { crypto: webcrypto, adjustmentTreatment: "split_adjusted", adjustmentEvents: [{ ...event, sourceStatus: "exchange_verified" }] }),
    { code: "invalid_dataset_adjustment_event_provenance" }
  );
  await assert.rejects(
    createMarketDatasetManifest(bars, { crypto: webcrypto, adjustmentTreatment: "split_adjusted", adjustmentEvents: [{ ...event, priceFactor: 0.6 }] }),
    { code: "invalid_dataset_adjustment_event_ratio" }
  );
  await assert.rejects(
    createMarketDatasetManifest(bars, { crypto: webcrypto, adjustmentTreatment: "dividend_adjusted", adjustmentEvents: [event] }),
    { code: "adjustment_treatment_event_mismatch" }
  );
});

test("same ticker on multiple exchanges remains separate in canonical manifest identity", async () => {
  const crossExchange = [
    { symbol: "ABC", exchange: "NSE", timestamp: "2026-01-02T09:15:00Z", open: 100, high: 102, low: 99, close: 101, volume: 1000 },
    { symbol: "ABC", exchange: "BSE", timestamp: "2026-01-02T09:15:00Z", open: 200, high: 202, low: 199, close: 201, volume: 2000 },
    { symbol: "ABC", exchange: "NSE", timestamp: "2026-01-02T09:20:00Z", open: 101, high: 103, low: 100, close: 102, volume: 1100 },
    { symbol: "ABC", exchange: "BSE", timestamp: "2026-01-02T09:20:00Z", open: 201, high: 203, low: 200, close: 202, volume: 2100 }
  ];
  const manifest = await createMarketDatasetManifest(crossExchange, { crypto: webcrypto, interval: "5m" });
  assert.equal(manifest.rowCount, 4);
  assert.equal(manifest.instrumentCount, 2);
  assert.deepEqual(
    manifest.instruments.map(({ symbol, exchange, count }) => ({ symbol, exchange, count })),
    [
      { symbol: "ABC", exchange: "BSE", count: 2 },
      { symbol: "ABC", exchange: "NSE", count: 2 }
    ]
  );
  assert.equal(manifest.quality.chronologicalValidation, "passed_per_symbol_and_exchange");
  assert.equal(manifest.source.sourceVerified, false);

  const otherVenue = await createMarketDatasetManifest(
    crossExchange.map((bar) => bar.exchange === "BSE" ? { ...bar, exchange: "NYSE" } : bar),
    { crypto: webcrypto, interval: "5m" }
  );
  assert.notEqual(manifest.contentHash, otherVenue.contentHash);
});
