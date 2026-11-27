const GUIDE_DEFINITIONS = Object.freeze({
  "nse-equity": Object.freeze({
    exchange: "National Stock Exchange of India",
    links: [
      {
        label: "NSE annual reports",
        url: "https://www.nseindia.in/companies-listing/corporate-filings-annual-reports",
        purpose: "Annual-report submissions published by NSE for listed Equity and SME companies.",
      },
      {
        label: "NSE financial results and XBRL",
        url: "https://www.nseindia.in/companies-listing/corporate-integrated-filing",
        purpose: "Company financial-result filings with CSV and XBRL attachment options.",
      },
      {
        label: "SEBI corporate-filings directory",
        url: "https://www.sebi.gov.in/curation/corporate_filings.html",
        purpose: "SEBI's directory of official NSE and BSE filing categories.",
      },
    ],
    instructions: "Search the resolved symbol or company name on the NSE page. Select the correct financial year or period, then verify whether the filing is original or revised and whether the statements are standalone or consolidated before using any values.",
    evidenceNote: "NSE states that annual reports shown on its portal are based on company submissions. DarkFinMo links to the source portal but does not download, parse or independently validate those filings in this workflow.",
  }),
  "bse-equity": Object.freeze({
    exchange: "BSE Limited",
    links: [
      {
        label: "BSE corporate filings",
        url: "https://www.bseindia.com/corporates.html",
        purpose: "Official BSE corporate-disclosure starting point for company filings.",
      },
      {
        label: "BSE financial results",
        url: "https://www.bseindia.com/corporates/Comp_Resultsnew.aspx",
        purpose: "Company financial-results filings published by BSE.",
      },
      {
        label: "SEBI corporate-filings directory",
        url: "https://www.sebi.gov.in/curation/corporate_filings.html",
        purpose: "SEBI's directory linking to BSE and NSE filing categories.",
      },
    ],
    instructions: "Open the BSE corporate-filings portal and search by the exact company or security code. For annual reports, follow the Financials/Annual Report route. Check the reporting period, audit status, standalone versus consolidated basis and any revised submission.",
    evidenceNote: "SEBI's corporate-filings directory points to the relevant BSE filing categories. DarkFinMo provides official navigation only; it does not claim to extract or verify the figures from the filing.",
  }),
});

const SYMBOL_PATTERN = /^[A-Z0-9][A-Z0-9 ._:-]{0,39}$/;

export function getOfficialFilingGuide(instrument, preparedAt = new Date().toISOString()) {
  if (!instrument || instrument.assetClass !== "equity") return null;
  const definition = GUIDE_DEFINITIONS[String(instrument.exchangeId ?? "").toLowerCase()];
  if (!definition) return null;
  const symbol = String(instrument.symbol ?? "").trim().toUpperCase();
  if (!SYMBOL_PATTERN.test(symbol)) return null;
  const companyName = String(instrument.name ?? "").trim();
  if (!companyName || companyName.length > 160) return null;
  const timestamp = new Date(preparedAt);
  if (!Number.isFinite(timestamp.getTime())) return null;

  return {
    schemaVersion: 1,
    status: "official_portal_guide_only",
    exchangeId: String(instrument.exchangeId).toLowerCase(),
    exchange: definition.exchange,
    symbol,
    companyName,
    preparedAt: timestamp.toISOString(),
    links: definition.links.map((link) => ({ ...link })),
    instructions: definition.instructions,
    evidenceNote: definition.evidenceNote,
    dataImported: false,
    numericFactsAvailable: false,
  };
}
