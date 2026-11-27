import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import test from "node:test";
import {
  INSTRUMENT_REFERENCE_MAX_BYTES,
  parseInstrumentReferenceFile
} from "./instrument-reference.mjs";

test("NSE securities CSV imports symbol, name, series, ISIN, lot and tick as unverified local references", async () => {
  const text = [
    "SYMBOL,NAME OF COMPANY,SERIES,ISIN NUMBER,MARKET LOT,TICK SIZE",
    "RELIANCE,Reliance Industries Limited,EQ,INE002A01018,1,0.05",
    "TCS,Tata Consultancy Services Limited,EQ,INE467B01029,1,0.05"
  ].join("\n");
  const result = await parseInstrumentReferenceFile(text, {
    exchange: "NSE",
    sourceFileName: "nse-equity.csv",
    sourceReference: "https://www.nseindia.in/static/market-data/securities-available-for-trading",
    crypto: webcrypto
  });
  assert.equal(result.exchange, "NSE");
  assert.equal(result.rowCount, 2);
  assert.equal(result.records[0].symbol, "RELIANCE");
  assert.equal(result.records[0].name, "Reliance Industries Limited");
  assert.equal(result.records[0].isin, "INE002A01018");
  assert.equal(result.records[0].series, "EQ");
  assert.equal(result.records[0].roundLotSize, 1);
  assert.equal(result.records[0].tickSize, 0.05);
  assert.equal(result.records[0].exchangeIdentityStatus, "user_selected_exchange_unverified");
  assert.equal(result.sourceVerified, false);
  assert.equal(result.rightsStatus, "user_supplied_rights_unverified");
  assert.equal(result.records[0].mappingStatus, "user_supplied_reference_unverified");
  assert.match(result.contentHash, /^sha256:[a-f0-9]{64}$/);
  assert.ok(result.limitations.some((item) => /not uploaded/i.test(item)));
});

test("BSE Scrip Master maps Instrument Code to symbol and preserves numeric Scrip Code separately", async () => {
  const text = [
    "Scrip Code,Instrument Code,Group Name,Scrip Name,ISIN CODE,Market Lot,Security Type Flag,New Tick Size",
    "500180,HDFCBANK,A,HDFC Bank Limited,INE040A01034,1,EQ,0.05"
  ].join("\n");
  const result = await parseInstrumentReferenceFile(text, { exchange: "BSE", crypto: webcrypto });
  assert.equal(result.records[0].symbol, "HDFCBANK");
  assert.equal(result.records[0].scripCode, "500180");
  assert.equal(result.records[0].series, "A");
  assert.equal(result.records[0].securityType, "EQ");
  assert.equal(result.records[0].assetClass, "equity");
  assert.equal(result.records[0].roundLotSize, 1);
  assert.equal(result.records[0].tickSize, 0.05);
  assert.equal(result.records[0].exchangeIdentityStatus, "user_selected_exchange_unverified");
});

test("Nasdaq pipe-delimited directory excludes and captures the File Creation Time footer", async () => {
  const text = [
    "Symbol|Security Name|Market Category|Test Issue|Financial Status|Round Lot Size|ETF|NextShares",
    "AAPL|Apple Inc. - Common Stock|Q|N|N|100|N|N",
    "AAXJ|iShares MSCI All Country Asia ex Japan Index Fund|G|N|N|100|Y|N",
    "File Creation Time: 1127202609:15|||||||"
  ].join("\n");
  const result = await parseInstrumentReferenceFile(text, { exchange: "NASDAQ", crypto: webcrypto });
  assert.equal(result.delimiter, "|");
  assert.equal(result.rowCount, 2);
  assert.equal(result.ignoredFooterRows, 1);
  assert.deepEqual(result.fileCreationTime, { raw: "1127202609:15", format: "nasdaq_file_creation_time_unverified" });
  assert.equal(result.records[1].isEtf, true);
  assert.equal(result.records[1].assetClass, "etf");
  assert.equal(result.records[0].financialStatus, "N");
});

test("other-listed symbol directory is filtered to the selected NYSE or NYSE Arca exchange", async () => {
  const text = [
    "ACT Symbol|Security Name|Exchange|CQS Symbol|ETF|Round Lot Size|Test Issue|NASDAQ Symbol",
    "IBM|International Business Machines|N|IBM|N|100|N|IBM",
    "SPY|SPDR S&P 500 ETF Trust|P|SPY|Y|100|N|SPY",
    "BBDC|Example BATS Listing|Z|BBDC|N|100|N|BBDC",
    "File Creation Time: 112720260915|||||||"
  ].join("\n");
  const nyse = await parseInstrumentReferenceFile(text, { exchange: "NYSE", crypto: webcrypto });
  const arca = await parseInstrumentReferenceFile(text, { exchange: "NYSE_ARCA", crypto: webcrypto });
  assert.deepEqual(nyse.records.map((item) => item.symbol), ["IBM"]);
  assert.deepEqual(arca.records.map((item) => item.symbol), ["SPY"]);
  assert.equal(nyse.records[0].exchangeIdentityStatus, "file_exchange_code_matched");
  assert.equal(arca.records[0].exchangeIdentityStatus, "file_exchange_code_matched");
  assert.equal(nyse.ignoredOtherExchangeRows, 2);
  assert.equal(arca.ignoredOtherExchangeRows, 2);
});

test("blank exchange-code cells stay user-assigned rather than being labelled as file-matched", async () => {
  const text = [
    "Symbol,Exchange,Security Name",
    "ABC,NSE,Example Corp",
    "XYZ,,Another Example"
  ].join("\\n");
  const result = await parseInstrumentReferenceFile(text, { exchange: "NSE", crypto: webcrypto });
  assert.equal(result.records.find((record) => record.symbol === "ABC").exchangeIdentityStatus, "file_exchange_code_matched");
  assert.equal(result.records.find((record) => record.symbol === "XYZ").exchangeIdentityStatus, "user_selected_exchange_unverified");
});

test("same symbol with distinct exchange series is allowed but duplicate exchange/symbol/series is rejected", async () => {
  const allowed = [
    "Symbol,Name,Series",
    "ABC,Example A,EQ",
    "ABC,Example B,BE"
  ].join("\n");
  const result = await parseInstrumentReferenceFile(allowed, { exchange: "NSE", crypto: webcrypto });
  assert.equal(result.rowCount, 2);
  const duplicate = [
    "Symbol,Name,Series",
    "ABC,Example A,EQ",
    "ABC,Example A,EQ"
  ].join("\n");
  await assert.rejects(
    parseInstrumentReferenceFile(duplicate, { exchange: "NSE", crypto: webcrypto }),
    { code: "duplicate_reference_listing" }
  );
});

test("rejects unsupported exchange, missing symbol column and invalid positive tick/lot values", async () => {
  await assert.rejects(parseInstrumentReferenceFile("Symbol\nABC", { exchange: "LSE", crypto: webcrypto }), { code: "unsupported_reference_exchange" });
  await assert.rejects(parseInstrumentReferenceFile("Name\nExample", { exchange: "NSE", crypto: webcrypto }), { code: "reference_symbol_column_missing" });
  await assert.rejects(
    parseInstrumentReferenceFile("Symbol,Lot Size\nABC,-1", { exchange: "NSE", crypto: webcrypto }),
    { code: "invalid_reference_number" }
  );
  await assert.rejects(
    parseInstrumentReferenceFile("Symbol,Tick Size\nABC,0", { exchange: "NSE", crypto: webcrypto }),
    { code: "invalid_reference_number" }
  );
});

test("source references must be HTTPS and imported ISINs are format checked without asserting validity", async () => {
  await assert.rejects(
    parseInstrumentReferenceFile("Symbol\nABC", { exchange: "NSE", sourceReference: "http://example.com", crypto: webcrypto }),
    { code: "invalid_reference_source" }
  );
  const result = await parseInstrumentReferenceFile("Symbol,ISIN\nABC,not-an-isin", { exchange: "NSE", crypto: webcrypto });
  assert.equal(result.records[0].isin, null);
  assert.equal(result.invalidIsinCount, 1);
  assert.ok(result.warnings.some((item) => /ISIN/i.test(item)));
});

test("hash calculation fails closed if Web Crypto is unavailable and rejects oversized files", async () => {
  await assert.rejects(
    parseInstrumentReferenceFile("Symbol\nABC", { exchange: "NSE", crypto: null }),
    { code: "reference_hash_unavailable" }
  );
  const large = "Symbol,Name\nABC," + "x".repeat(INSTRUMENT_REFERENCE_MAX_BYTES);
  await assert.rejects(
    parseInstrumentReferenceFile(large, { exchange: "NSE", crypto: webcrypto }),
    { code: "reference_file_too_large" }
  );
});
