import assert from "node:assert/strict";
import test from "node:test";
import { getOfficialFilingGuide } from "./official-filing-guides.mjs";

const nseInstrument = {
  symbol: "TCS",
  name: "Tata Consultancy Services",
  exchangeId: "nse-equity",
  assetClass: "equity",
};

test("NSE guide links to official annual reports and financial-result XBRL pages without claiming imported facts", () => {
  const guide = getOfficialFilingGuide(nseInstrument, "2026-11-27T12:00:00Z");

  assert.equal(guide.status, "official_portal_guide_only");
  assert.equal(guide.exchange, "National Stock Exchange of India");
  assert.equal(guide.symbol, "TCS");
  assert.equal(guide.preparedAt, "2026-11-27T12:00:00.000Z");
  assert.ok(guide.links.some((link) => link.url === "https://www.nseindia.in/companies-listing/corporate-filings-annual-reports"));
  assert.ok(guide.links.some((link) => link.url === "https://www.nseindia.in/companies-listing/corporate-integrated-filing"));
  assert.ok(guide.links.every((link) => link.url.startsWith("https://")));
  assert.equal(guide.dataImported, false);
  assert.equal(guide.numericFactsAvailable, false);
  assert.match(guide.evidenceNote, /company submissions/i);
});

test("BSE guide links to official filings, financial results and SEBI directory", () => {
  const guide = getOfficialFilingGuide({
    symbol: "500209",
    name: "Infosys Limited",
    exchangeId: "bse-equity",
    assetClass: "equity",
  });

  assert.equal(guide.exchange, "BSE Limited");
  assert.ok(guide.links.some((link) => link.url === "https://www.bseindia.com/corporates/Comp_Resultsnew.aspx"));
  assert.ok(guide.links.some((link) => link.url === "https://www.sebi.gov.in/curation/corporate_filings.html"));
  assert.equal(guide.numericFactsAvailable, false);
});

test("indices, funds, unsupported exchanges and malformed symbols do not receive an issuer-filing guide", () => {
  assert.equal(getOfficialFilingGuide({ ...nseInstrument, assetClass: "index" }), null);
  assert.equal(getOfficialFilingGuide({ ...nseInstrument, assetClass: "etf" }), null);
  assert.equal(getOfficialFilingGuide({ ...nseInstrument, exchangeId: "nasdaq-equity" }), null);
  assert.equal(getOfficialFilingGuide({ ...nseInstrument, symbol: "javascript:alert(1)" }), null);
  assert.equal(getOfficialFilingGuide({ ...nseInstrument, name: "" }), null);
  assert.equal(getOfficialFilingGuide(nseInstrument, "not a timestamp"), null);
});
