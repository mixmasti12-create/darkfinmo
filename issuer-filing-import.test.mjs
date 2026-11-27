import assert from "node:assert/strict";
import test from "node:test";
import { parseIssuerFilingFile } from "./issuer-filing-import.mjs";

const instrument = {
  symbol: "TCS",
  name: "Tata Consultancy Services Limited",
  exchangeId: "nse-equity",
  currency: "INR",
};

function options(overrides = {}) {
  return {
    format: "xml",
    fileName: "tcs-integrated-filing.xml",
    instrument,
    currency: "INR",
    filing: {
      sourceUrl: "https://www.nseindia.com/companies-listing/corporate-integrated-filing",
      filedAt: "2026-11-14",
      reportingPeriodEnd: "2026-09-30",
      revisionStatus: "original",
      auditStatus: "unaudited",
      statementBasis: "consolidated",
    },
    reviewConfirmed: true,
    ...overrides,
  };
}

const xbrl = `<?xml version="1.0" encoding="UTF-8"?>
<xbrli:xbrl xmlns:xbrli="http://www.xbrl.org/2003/instance" xmlns:in-ci="https://example.test/taxonomy" xmlns:iso4217="http://www.xbrl.org/2003/iso4217">
  <xbrli:context id="D2026Q2"><xbrli:entity><xbrli:identifier scheme="https://example.test/CIN">L12345MH2000PLC123456</xbrli:identifier></xbrli:entity><xbrli:period><xbrli:startDate>2026-07-01</xbrli:startDate><xbrli:endDate>2026-09-30</xbrli:endDate></xbrli:period></xbrli:context>
  <xbrli:context id="I2026Q2"><xbrli:entity><xbrli:identifier scheme="https://example.test/CIN">L12345MH2000PLC123456</xbrli:identifier></xbrli:entity><xbrli:period><xbrli:instant>2026-09-30</xbrli:instant></xbrli:period></xbrli:context>
  <xbrli:unit id="INR"><xbrli:measure>iso4217:INR</xbrli:measure></xbrli:unit>
  <in-ci:RevenueFromOperations contextRef="D2026Q2" unitRef="INR" decimals="-3">1234567</in-ci:RevenueFromOperations>
  <in-ci:ProfitLoss contextRef="D2026Q2" unitRef="INR" decimals="-3">250000</in-ci:ProfitLoss>
  <in-ci:Assets contextRef="I2026Q2" unitRef="INR" decimals="-3">9876543</in-ci:Assets>
</xbrli:xbrl>`;

const csv = `concept,value,unit,period_start,period_end,period_type,context_id,decimals,dimensions,label
in-ci:RevenueFromOperations,1234567,iso4217:INR,2026-04-01,2026-09-30,duration,H1-2026,-3,,Revenue from operations
in-ci:Assets,9876543,iso4217:INR,,2026-09-30,instant,Q2-2026,-3,,Total assets
`;

test("parses XBRL instance contexts, units, facts and entity identifiers without mapping taxonomy tags", async () => {
  const result = await parseIssuerFilingFile(xbrl, options());
  assert.equal(result.parser.format, "xbrl_instance_xml");
  assert.deepEqual(result.xbrl.entityIdentifiers, ["L12345MH2000PLC123456"]);
  assert.equal(result.facts.length, 3);
  assert.equal(result.facts[0].concept, "in-ci:RevenueFromOperations");
  assert.equal(result.facts[0].value, 1234567);
  assert.equal(result.facts[0].rawValue, "1234567");
  assert.equal(result.filing.contentHashAlgorithm, "SHA-256");
  assert.match(result.filing.contentHash, /^[a-f0-9]{64}$/);
  assert.equal(result.facts[0].unit, "iso4217:INR");
  assert.equal(result.facts[0].currency, "INR");
  assert.deepEqual(result.facts[0].period, { type: "duration", start: "2026-07-01", end: "2026-09-30" });
  assert.deepEqual(result.facts[2].period, { type: "instant", start: null, end: "2026-09-30" });
  assert.equal(result.facts[0].mappingStatus, "raw_taxonomy_tag_unmapped");
  assert.equal(result.xbrl.taxonomyConceptsMapped, false);
  assert.equal(result.validation.status, "ready_for_manual_review");
  assert.equal(result.validation.sourceVerified, false);
  assert.match(result.filing.contentHash, /^[a-f0-9]{64}$/);
  assert.equal(result.filing.contentHashAlgorithm, "SHA-256");
  assert.equal(result.facts[0].entityIdentifier, "L12345MH2000PLC123456");
  assert.equal(result.facts[0].rawValue, "1234567");
});

test("parses only the documented normalized CSV schema and preserves units and periods", async () => {
  const result = await parseIssuerFilingFile(csv, options({
    format: "csv",
    fileName: "tcs-normalized-facts.csv",
  }));
  assert.equal(result.parser.format, "darkfinmo_normalized_csv");
  assert.equal(result.facts.length, 2);
  assert.equal(result.facts[0].label, "Revenue from operations");
  assert.equal(result.facts[0].rawValue, "1234567");
  assert.equal(result.facts[0].currency, "INR");
  assert.equal(result.facts[1].period.type, "instant");
  assert.equal(result.facts[1].period.start, null);
});

test("marks comparative reporting periods and unknown basis/audit state for review", async () => {
  const result = await parseIssuerFilingFile(xbrl, options({
    filing: {
      ...options().filing,
      auditStatus: "unknown",
      statementBasis: "unknown",
      reportingPeriodEnd: "2026-03-31",
    },
  }));
  assert.equal(result.validation.status, "review_required");
  assert.ok(result.validation.warnings.some((warning) => /comparative periods/i.test(warning)));
  assert.ok(result.validation.warnings.some((warning) => /Audit status/i.test(warning)));
  assert.ok(result.validation.warnings.some((warning) => /Standalone\/consolidated/i.test(warning)));
});

test("rejects XML external entity and document type declarations", async () => {
  await assert.rejects(
    parseIssuerFilingFile('<!DOCTYPE xbrl [<!ENTITY leak SYSTEM "file:///etc/passwd">]>' + xbrl, options()),
    (error) => error.code === "unsafe_xbrl_xml",
  );
});

test("rejects unbound namespace prefixes and a non-XBRL instance namespace", async () => {
  const unboundPrefix = xbrl.replace(' xmlns:in-ci="https://example.test/taxonomy"', "");
  await assert.rejects(
    parseIssuerFilingFile(unboundPrefix, options()),
    (error) => error.code === "unbound_xml_namespace_prefix",
  );
  const wrongNamespace = xbrl.replace("http://www.xbrl.org/2003/instance", "https://example.test/not-xbrl");
  await assert.rejects(
    parseIssuerFilingFile(wrongNamespace, options()),
    (error) => error.code === "unsupported_xbrl_namespace",
  );
});

test("rejects Inline XBRL/HTML and XBRL ZIP-style content rather than guessing at its structure", async () => {
  await assert.rejects(
    parseIssuerFilingFile("<html><body><ix:nonFraction>100</ix:nonFraction></body></html>", options()),
    (error) => error.code === "unsupported_xbrl_format",
  );
  await assert.rejects(
    parseIssuerFilingFile("PK\u0003\u0004binary", options({ format: "zip" })),
    (error) => error.code === "unsupported_filing_file",
  );
});

test("rejects inconsistent context/unit references and conflicting duplicate facts", async () => {
  const brokenContext = xbrl.replace('contextRef="D2026Q2"', 'contextRef="MISSING"');
  await assert.rejects(
    parseIssuerFilingFile(brokenContext, options()),
    (error) => error.code === "unknown_fact_context",
  );
  const duplicate = xbrl.replace("</xbrli:xbrl>", '<in-ci:RevenueFromOperations contextRef="D2026Q2" unitRef="INR">99</in-ci:RevenueFromOperations></xbrli:xbrl>');
  await assert.rejects(
    parseIssuerFilingFile(duplicate, options()),
    (error) => error.code === "conflicting_duplicate_facts",
  );
});

test("rejects invalid source URLs, missing user review and malformed CSV", async () => {
  await assert.rejects(
    parseIssuerFilingFile(xbrl, options({ filing: { ...options().filing, sourceUrl: "http://not-https.example/filing" } })),
    (error) => error.code === "invalid_filing_metadata",
  );
  await assert.rejects(
    parseIssuerFilingFile(xbrl, options({ reviewConfirmed: false })),
    (error) => error.code === "filing_review_not_confirmed",
  );
  await assert.rejects(
    parseIssuerFilingFile("symbol,period,amount\nTCS,Q2,123", options({ format: "csv" })),
    (error) => error.code === "unsupported_filing_csv_columns",
  );
});

test("rejects malformed fact values and preserves a multi-currency warning", async () => {
  const nonNumeric = xbrl.replace(">1234567</in-ci:RevenueFromOperations>", ">not-a-number</in-ci:RevenueFromOperations>");
  await assert.rejects(
    parseIssuerFilingFile(nonNumeric, options()),
    (error) => error.code === "invalid_numeric_fact",
  );
  const mixedCurrency = xbrl.replace(
    '<xbrli:unit id="INR"><xbrli:measure>iso4217:INR</xbrli:measure></xbrli:unit>',
    '<xbrli:unit id="INR"><xbrli:measure>iso4217:INR</xbrli:measure></xbrli:unit><xbrli:unit id="USD"><xbrli:measure>iso4217:USD</xbrli:measure></xbrli:unit>',
  ).replace("</xbrli:xbrl>", '<in-ci:ForeignRevenue contextRef="D2026Q2" unitRef="USD">10</in-ci:ForeignRevenue></xbrli:xbrl>');
  const result = await parseIssuerFilingFile(mixedCurrency, options());
  assert.ok(result.validation.warnings.some((warning) => /more than one currency/i.test(warning)));
});

test("rejects a caller-declared file size that differs from decoded UTF-8 bytes", async () => {
  await assert.rejects(
    parseIssuerFilingFile(xbrl, options({ fileBytes: 1 })),
    (error) => error.code === "filing_file_size_mismatch",
  );
});

test("keeps the source record blocked from any forecast or actionable use", async () => {
  const result = await parseIssuerFilingFile(csv, options({
    format: "csv",
    fileName: "tcs-normalized-facts.csv",
  }));
  assert.equal(result.validation.actionability, "not_eligible_for_forecasting");
  assert.equal(result.validation.sourceVerified, false);
  assert.equal(result.validation.rightsVerified, false);
  assert.equal(result.xbrl.automaticFundamentalMapping, false);
  assert.equal(result.facts[0].entityIdentifier, null);
});
