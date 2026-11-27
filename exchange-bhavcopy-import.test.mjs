import test from "node:test";
import assert from "node:assert/strict";
import { normalizeExchangeBhavcopyFiles } from "./exchange-bhavcopy-import.mjs";
import { parseOhlcvCsv } from "./src/trading-engine.js";
import { createMarketDatasetManifest } from "./market-dataset.mjs";
import { listInstrumentMaster } from "./market-instruments.mjs";

const HEADER = "TradDt,Sgmt,FinInstrmTp,TckrSymb,SctySrs,OpnPric,HghPric,LwPric,ClsPric,TtlTradgVol,ISIN,FinInstrmNm";

function row(date, symbol, series = "EQ", type = "STK", segment = "CM", close = 100) {
  return [date, segment, type, symbol, series, close - 1, close + 2, close - 2, close, 1000, "INE000A01000", symbol + " Limited"].join(",");
}

function file(fileName, rows) {
  return { fileName, text: HEADER + "\n" + rows.join("\n") + "\n" };
}

test("converts multi-day NSE UDiFF CM EQ rows to canonical OHLCV CSV", () => {
  const result = normalizeExchangeBhavcopyFiles([
    file("nse-2026-11-25.csv", [row("2026-11-25", "TCS", "EQ", "STK", "CM", 3200)]),
    file("nse-2026-11-26.csv", [row("2026-11-26", "TCS", "EQ", "STK", "CM", 3210)]),
  ], "NSE");
  assert.equal(result.exchange, "NSE");
  assert.equal(result.fileCount, 2);
  assert.equal(result.inputRows, 2);
  assert.equal(result.importedRows, 2);
  assert.equal(result.instrumentCount, 1);
  assert.equal(result.firstDate, "2026-11-25");
  assert.equal(result.lastDate, "2026-11-26");
  assert.match(result.csv, /timestamp,symbol,exchange,open,high,low,close,volume/);
  assert.match(result.csv, /2026-11-25,TCS,NSE,3199,3202,3198,3200,1000/);
  assert.equal(result.sourceStatus, "user_supplied_unverified");
  assert.equal(result.rightsStatus, "user_supplied_rights_unverified");
});

test("converts BSE UDiFF stock rows with the BSE scrip-group code and preserves the selected venue", () => {
  const result = normalizeExchangeBhavcopyFiles([
    file("bse-2026-11-25.csv", [row("2026-11-25", "RELIANCE", "A", "STK", "CM", 1300)]),
    file("bse-2026-11-26.csv", [row("2026-11-26", "RELIANCE", "A", "STK", "CM", 1310)]),
  ], "BSE");
  assert.equal(result.exchange, "BSE");
  assert.match(result.csv, /RELIANCE,BSE/);
});

test("accepts representative one- and two-character BSE SctySrs groups, but rejects malformed values", () => {
  const groups = [
    ["RELIANCE", "A"], ["ITC", "B"], ["BHEL", "T"], ["INFY", "TS"], ["TCS", "Z"],
  ];
  const firstDay = groups.map(([symbol, group]) => row("2026-11-25", symbol, group, "STK", "CM"));
  const secondDay = groups.map(([symbol, group]) => row("2026-11-26", symbol, group, "STK", "CM"));
  firstDay.push(row("2026-11-25", "BADGROUP", "A!", "STK", "CM"));
  secondDay.push(row("2026-11-26", "BADGROUP", "A!", "STK", "CM"));
  const result = normalizeExchangeBhavcopyFiles([
    file("bse-2026-11-25.csv", firstDay),
    file("bse-2026-11-26.csv", secondDay),
  ], "BSE");
  assert.equal(result.importedRows, 10);
  assert.equal(result.instrumentCount, 5);
  assert.equal(result.skippedUnsupportedSeriesRows, 2);
  assert.doesNotMatch(result.csv, /BADGROUP/);
  for (const [symbol] of groups) assert.match(result.csv, new RegExp(symbol + ",BSE"));
});

test("keeps only CM stock EQ rows and reports skipped derivatives and other series", () => {
  const result = normalizeExchangeBhavcopyFiles([
    file("mixed-1.csv", [
      row("2026-11-25", "TCS", "EQ", "STK", "CM", 3200),
      row("2026-11-25", "INFY", "BE", "STK", "CM", 1500),
      row("2026-11-25", "BSEONLY", "A", "STK", "CM", 200),
      row("2026-11-25", "BANKNIFTY", "EQ", "FUT", "FO", 50000),
      row("2026-11-25", "GOVT", "EQ", "GOVT", "CM", 100),
    ]),
    file("mixed-2.csv", [
      row("2026-11-26", "TCS", "EQ", "STK", "CM", 3210),
      row("2026-11-26", "INFY", "BE", "STK", "CM", 1510),
      row("2026-11-26", "BSEONLY", "A", "STK", "CM", 210),
      row("2026-11-26", "BANKNIFTY", "EQ", "FUT", "FO", 50100),
      row("2026-11-26", "GOVT", "EQ", "GOVT", "CM", 101),
    ]),
  ], "NSE");
  assert.equal(result.importedRows, 2);
  assert.equal(result.instrumentCount, 1);
  assert.equal(result.skippedNonCashRows, 2);
  assert.equal(result.skippedNonStockRows, 2);
  assert.equal(result.skippedUnsupportedSeriesRows, 4);
  assert.equal(result.droppedSingleObservationSymbols, 0);
  assert.doesNotMatch(result.csv, /INFY|BANKNIFTY|GOVT|BSEONLY/);
});

test("drops symbols seen on only one selected trading date rather than breaking other series", () => {
  const result = normalizeExchangeBhavcopyFiles([
    file("one.csv", [row("2026-11-25", "NEWIPO"), row("2026-11-25", "TCS")]),
    file("two.csv", [row("2026-11-26", "TCS")]),
  ], "NSE");
  assert.equal(result.importedRows, 2);
  assert.equal(result.instrumentCount, 1);
  assert.equal(result.droppedSingleObservationSymbols, 1);
  assert.doesNotMatch(result.csv, /NEWIPO/);
});

test("rejects repeated symbol/date observations instead of double-counting them", () => {
  assert.throws(
    () => normalizeExchangeBhavcopyFiles([
      file("day-1.csv", [row("2026-11-25", "TCS")]),
      file("duplicate-day-1.csv", [row("2026-11-25", "TCS")]),
    ], "NSE"),
    (error) => error.code === "duplicate_udiff_bar"
  );
});

test("requires ISO-date UDiFF headers and a valid venue", () => {
  assert.throws(() => normalizeExchangeBhavcopyFiles([
    { fileName: "legacy.csv", text: "SYMBOL,DATE,OPEN\nTCS,25-Nov-2026,100\n" },
  ], "NSE"), /not a supported UDiFF/);
  assert.throws(() => normalizeExchangeBhavcopyFiles([
    file("one.csv", [row("2026-11-25", "TCS")]),
  ], "NYSE"), (error) => error.code === "invalid_exchange");
});

test("rejects invalid dates, numbers, OHLC ranges and over-sized selections", () => {
  assert.throws(() => normalizeExchangeBhavcopyFiles([
    file("bad-date.csv", [row("2026-02-30", "TCS")]),
  ], "NSE"), /not a valid calendar date/);
  const badPrice = row("2026-11-25", "TCS").split(",");
  badPrice[5] = "not-a-price";
  assert.throws(() => normalizeExchangeBhavcopyFiles([
    file("bad-price.csv", [badPrice.join(",")]),
  ], "NSE"), /OpnPric must be a finite positive number/);
  const badRange = row("2026-11-25", "TCS").split(",");
  badRange[6] = "99";
  assert.throws(() => normalizeExchangeBhavcopyFiles([
    file("bad-range.csv", [badRange.join(",")]),
  ], "NSE"), /OHLC prices are inconsistent/);
  assert.throws(() => normalizeExchangeBhavcopyFiles([], "NSE"), /Select between/);
});

test("requires at least two dates for each retained instrument", () => {
  assert.throws(() => normalizeExchangeBhavcopyFiles([
    file("one-day.csv", [row("2026-11-25", "TCS")]),
  ], "NSE"), /at least two distinct trading dates/);
});

test("preserves ampersand tickers through the full local data-import and manifest path", async () => {
  const result = normalizeExchangeBhavcopyFiles([
    file("m-and-m-day-1.csv", [row("2026-11-25", "M&M", "EQ", "STK", "CM", 3300)]),
    file("m-and-m-day-2.csv", [row("2026-11-26", "M&M", "EQ", "STK", "CM", 3310)]),
  ], "NSE");
  const parsed = parseOhlcvCsv(result.csv);
  assert.equal(parsed.bars[0].symbol, "M&M");
  assert.equal(parsed.instruments[0].symbol, "M&M");
  assert.doesNotThrow(() => listInstrumentMaster({ query: "M&M", exchange: "NSE" }));
  const manifest = await createMarketDatasetManifest(parsed.bars, {
    interval: "1d",
    sourceDeclaration: {
      name: "NSE UDiFF user-selected file",
      reference: "https://www.nseindia.in/all-reports",
    },
  });
  assert.equal(manifest.rowCount, 2);
  assert.equal(manifest.instruments[0].symbol, "M&M");
});
