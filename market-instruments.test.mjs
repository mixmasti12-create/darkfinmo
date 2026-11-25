import assert from "node:assert/strict";
import test from "node:test";
import {
  createInstrumentMasterRecord,
  getExchangeMasterRecord,
  getInstrumentMasterRecord,
  getRegularSessionContext,
  listExchangeMaster,
  listInstrumentMaster,
  MARKET_CALENDAR_LIMITATIONS
} from "./market-instruments.mjs";

test("exchange master exposes sourced India and US regular-session metadata", () => {
  const exchanges = listExchangeMaster();
  assert.ok(exchanges.length >= 5);
  assert.equal(getExchangeMasterRecord("NSE").timeZone, "Asia/Kolkata");
  assert.equal(getExchangeMasterRecord("BSE").regularSession.open, "09:15");
  assert.equal(getExchangeMasterRecord("NASDAQ").regularSession.close, "16:00");
  assert.equal(getExchangeMasterRecord("NYSE_ARCA").timeZone, "America/New_York");
  assert.ok(exchanges.every((exchange) => exchange.source.url.startsWith("https://")));
  assert.deepEqual(listExchangeMaster({ country: "IN" }).map((exchange) => exchange.code), ["NSE", "BSE"]);
});

test("reference instruments have stable venue-aware identifiers but stay unverified", () => {
  const items = listInstrumentMaster();
  assert.equal(items.length, 9);
  const nifty = items.find((item) => item.symbol === "NIFTY 50");
  assert.equal(nifty.instrumentId, "nse-equity:index:nifty-50");
  assert.equal(nifty.exchangeId, "nse-equity");
  assert.equal(nifty.metadataStatus, "unverified_reference");
  assert.equal(nifty.source.verified, false);
  assert.equal(nifty.tickSize, null);
  assert.equal(nifty.lotSize, null);
  assert.equal(nifty.quantityStep, null);
  assert.equal(getInstrumentMasterRecord(nifty.instrumentId).symbol, "NIFTY 50");
  assert.equal(items.find((item) => item.symbol === "BTC-USD").exchangeId, null);
});

test("instrument master supports stable text, market, exchange and asset-class filters", () => {
  assert.equal(listInstrumentMaster({ query: "nifty" }).length, 1);
  assert.equal(listInstrumentMaster({ market: "India" }).length, 4);
  assert.ok(listInstrumentMaster({ exchange: "NASDAQ" }).every((item) => item.exchangeId === "nasdaq-equity"));
  assert.equal(listInstrumentMaster({ assetClass: "crypto" }).length, 2);
  assert.equal(listInstrumentMaster({ exchange: "NYSE ARCA" })[0].symbol, "SPY");
});

test("instrument identifiers and source verification are validated", () => {
  const good = createInstrumentMasterRecord({
    symbol: "ABC", name: "Example Security", market: "India", exchangeId: "NSE",
    assetClass: "equity", currency: "INR", tickSize: null, lotSize: null, quantityStep: null,
    metadataStatus: "user_supplied_unverified",
    source: { id: "user-import", name: "User supplied", verified: false }
  });
  assert.equal(good.instrumentId, "nse-equity:equity:abc");
  assert.equal(good.metadataStatus, "user_supplied_unverified");
  assert.throws(() => createInstrumentMasterRecord({
    symbol: "../BAD", name: "Bad", exchangeId: "NSE", assetClass: "equity",
    source: { id: "user-import", name: "User supplied", verified: false }
  }), /symbol/i);
  assert.throws(() => createInstrumentMasterRecord({
    symbol: "ABC", name: "Example Security", exchangeId: "UNKNOWN", assetClass: "equity",
    source: { id: "user-import", name: "User supplied", verified: false }
  }), /exchangeId/i);
  assert.throws(() => createInstrumentMasterRecord({
    symbol: "ABC", name: "Example Security", exchangeId: "NSE", assetClass: "equity",
    metadataStatus: "exchange_verified",
    source: { id: "bad-source", name: "Not verified", verified: false }
  }), /verified/i);
  assert.throws(() => createInstrumentMasterRecord({
    symbol: "ABC", name: "Example Security", exchangeId: "NSE", assetClass: "equity",
    source: { id: "bad-source", name: "Insecure URL", url: "http://invalid.example", verified: false }
  }), /HTTPS/i);
});

test("NSE regular session uses exchange-local time and excludes its closing boundary", () => {
  const open = getRegularSessionContext("NSE", "2026-11-25T03:45:00Z");
  assert.equal(open.localTime, "09:15");
  assert.equal(open.withinRegularSessionWindow, true);
  assert.equal(open.status, "within_regular_session_window");
  assert.equal(open.tradingDayConfirmed, false);
  assert.equal(open.holidayCalendarStatus, "not_configured");
  const close = getRegularSessionContext("NSE", "2026-11-25T10:00:00Z");
  assert.equal(close.localTime, "15:30");
  assert.equal(close.withinRegularSessionWindow, false);
  assert.equal(close.reason, "at_or_after_regular_session_close");
});

test("US market session uses IANA daylight-saving rules rather than a fixed UTC offset", () => {
  const winter = getRegularSessionContext("NASDAQ", "2026-01-05T14:30:00Z");
  assert.equal(winter.localTime, "09:30");
  assert.equal(winter.withinRegularSessionWindow, true);
  const summer = getRegularSessionContext("NASDAQ", "2026-07-06T13:30:00Z");
  assert.equal(summer.localTime, "09:30");
  assert.equal(summer.withinRegularSessionWindow, true);
  assert.equal(getRegularSessionContext("NYSE_ARCA", "2026-07-06T20:00:00Z").withinRegularSessionWindow, false);
});

test("session evaluator identifies weekends but never claims a holiday-aware market-open result", () => {
  const saturday = getRegularSessionContext("NSE", "2026-11-28T04:00:00Z");
  assert.equal(saturday.status, "non_trading_weekday");
  assert.equal(saturday.withinRegularSessionWindow, false);
  assert.equal(saturday.tradingDayConfirmed, false);
  assert.equal(saturday.specialSessionCalendarStatus, "not_configured");
  assert.ok(MARKET_CALENDAR_LIMITATIONS.some((item) => /never proof/i.test(item)));
});

test("session evaluator rejects missing or timezone-free timestamps and unsupported venues", () => {
  assert.throws(() => getRegularSessionContext("NSE", "2026-11-25T09:30:00"), /explicit timezone/i);
  assert.throws(() => getRegularSessionContext("NO-SUCH-EXCHANGE", "2026-11-25T09:30:00Z"), /supported exchange/i);
});
