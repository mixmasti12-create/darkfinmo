const APPROVED_FINANCE_NEWS_HOSTS = Object.freeze([
  "rbi.org.in", "sebi.gov.in", "nseindia.com", "bseindia.com", "sec.gov",
  "federalreserve.gov", "ecb.europa.eu", "bankofengland.co.uk", "bis.org",
  "imf.org", "worldbank.org", "treasury.gov", "fca.org.uk", "esma.europa.eu",
  "iosco.org", "reuters.com", "apnews.com", "bloomberg.com", "cnbc.com",
  "bbc.com", "bbc.co.uk", "ft.com", "wsj.com", "nytimes.com",
  "theguardian.com", "aljazeera.com", "economictimes.indiatimes.com",
  "moneycontrol.com", "livemint.com", "thehindu.com", "indianexpress.com",
]);

export function safeFinanceOrNewsSourceUrl(raw) {
  if (typeof raw !== "string" || raw.length > 2_048) {
    throw new Error("Source URL is invalid or too long.");
  }
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new Error("Source URL is invalid.");
  }
  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  const allowed = APPROVED_FINANCE_NEWS_HOSTS.some(
    domain => host === domain || host.endsWith("." + domain),
  );
  if (url.protocol !== "https:" || !allowed || url.username || url.password
    || (url.port && url.port !== "443")) {
    throw new Error("Only HTTPS URLs on the official finance or approved news publisher allowlist can be recorded.");
  }
  return url;
}

export function isApprovedFinanceOrNewsSourceUrl(raw) {
  try {
    safeFinanceOrNewsSourceUrl(raw);
    return true;
  } catch {
    return false;
  }
}
