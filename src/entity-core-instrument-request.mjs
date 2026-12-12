export function isEntityCoreInstrumentResearchRequest(value) {
  if (typeof value !== "string") return false;
  const query = value.trim();
  if (/\b(?:stock|stocks|share|shares|equity|ticker|issuer|market cap|market capitalization|nse|bse|nasdaq|nyse|sensex|nifty)\b/i.test(query)) {
    return true;
  }
  const stopWords = new Set(["US", "USA", "USD", "INR", "EUR", "GBP", "GDP", "CPI", "PCE", "RBI", "SEBI", "NSE", "BSE", "NYSE", "NASDAQ", "ETF", "CEO", "IPO", "API", "AI"]);
  if (/^[A-Z][A-Z0-9.^-]{1,11}$/.test(query)) return !stopWords.has(query);
  const candidates = query.match(/\b[A-Z][A-Z0-9.^-]{1,11}\b/g) ?? [];
  return candidates.some((token) => token === token.toUpperCase() && !stopWords.has(token));
}
