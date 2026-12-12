const FINANCE_SOURCE_PUBLISHER_IDENTITIES = Object.freeze([
  { domain: "reuters.com", category: "publisher", canonicalName: "Reuters", aliases: ["reuters", "reuters news"] },
  { domain: "apnews.com", category: "publisher", canonicalName: "Associated Press", aliases: ["associated press", "ap news"] },
  { domain: "bloomberg.com", category: "publisher", canonicalName: "Bloomberg", aliases: ["bloomberg"] },
  { domain: "cnbc.com", category: "publisher", canonicalName: "CNBC", aliases: ["cnbc"] },
  { domain: "bbc.com", category: "publisher", canonicalName: "BBC", aliases: ["bbc", "bbc news"] },
  { domain: "bbc.co.uk", category: "publisher", canonicalName: "BBC", aliases: ["bbc", "bbc news"] },
  { domain: "ft.com", category: "publisher", canonicalName: "Financial Times", aliases: ["financial times", "ft"] },
  { domain: "wsj.com", category: "publisher", canonicalName: "The Wall Street Journal", aliases: ["the wall street journal", "wall street journal", "wsj"] },
  { domain: "nytimes.com", category: "publisher", canonicalName: "The New York Times", aliases: ["the new york times", "new york times", "nyt", "ny times"] },
  { domain: "theguardian.com", category: "publisher", canonicalName: "The Guardian", aliases: ["the guardian", "guardian"] },
  { domain: "aljazeera.com", category: "publisher", canonicalName: "Al Jazeera", aliases: ["al jazeera"] },
  { domain: "economictimes.indiatimes.com", category: "publisher", canonicalName: "The Economic Times", aliases: ["the economic times", "economic times", "et"] },
  { domain: "moneycontrol.com", category: "publisher", canonicalName: "Moneycontrol", aliases: ["moneycontrol"] },
  { domain: "livemint.com", category: "publisher", canonicalName: "Mint", aliases: ["mint", "livemint"] },
  { domain: "thehindu.com", category: "publisher", canonicalName: "The Hindu", aliases: ["the hindu"] },
  { domain: "indianexpress.com", category: "publisher", canonicalName: "The Indian Express", aliases: ["the indian express", "indian express"] },
  { domain: "rbi.org.in", category: "official", canonicalName: "Reserve Bank of India", aliases: ["reserve bank of india", "rbi"] },
  { domain: "sebi.gov.in", category: "official", canonicalName: "Securities and Exchange Board of India", aliases: ["securities and exchange board of india", "sebi"] },
  { domain: "nseindia.com", category: "official", canonicalName: "National Stock Exchange of India", aliases: ["national stock exchange of india", "nse"] },
  { domain: "bseindia.com", category: "official", canonicalName: "BSE", aliases: ["bse", "bombay stock exchange", "bse limited"] },
  { domain: "sec.gov", category: "official", canonicalName: "U.S. Securities and Exchange Commission", aliases: ["u s securities and exchange commission", "united states securities and exchange commission", "sec"] },
  { domain: "federalreserve.gov", category: "official", canonicalName: "Federal Reserve", aliases: ["federal reserve", "federal reserve system", "board of governors of the federal reserve system", "the fed"] },
  { domain: "ecb.europa.eu", category: "official", canonicalName: "European Central Bank", aliases: ["european central bank", "ecb"] },
  { domain: "bankofengland.co.uk", category: "official", canonicalName: "Bank of England", aliases: ["bank of england", "boe"] },
  { domain: "bis.org", category: "official", canonicalName: "Bank for International Settlements", aliases: ["bank for international settlements", "bis"] },
  { domain: "imf.org", category: "official", canonicalName: "International Monetary Fund", aliases: ["international monetary fund", "imf"] },
  { domain: "worldbank.org", category: "official", canonicalName: "World Bank", aliases: ["world bank", "world bank group"] },
  { domain: "treasury.gov", category: "official", canonicalName: "U.S. Department of the Treasury", aliases: ["u s department of the treasury", "united states department of the treasury", "u s treasury", "treasury department"] },
  { domain: "fca.org.uk", category: "official", canonicalName: "Financial Conduct Authority", aliases: ["financial conduct authority", "fca"] },
  { domain: "esma.europa.eu", category: "official", canonicalName: "European Securities and Markets Authority", aliases: ["european securities and markets authority", "esma"] },
  { domain: "iosco.org", category: "official", canonicalName: "International Organization of Securities Commissions", aliases: ["international organization of securities commissions", "iosco"] },
]);

function normalizeFinanceSourceIdentity(value) {
  return typeof value === "string"
    ? value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()
    : "";
}

/**
 * Returns the canonical allowlisted domain identity for an HTTPS source URL.
 * This is a hostname grouping label, not publisher authentication or proof of
 * authorship, source independence or claim truth.
 */
export function getFinanceSourceIdentityForUrl(sourceUrl, expectedCategory = null) {
  let url;
  try { url = new URL(sourceUrl); } catch { return null; }
  if (url.protocol !== "https:" || url.username || url.password || (url.port && url.port !== "443")) return null;
  const hostname = url.hostname.toLowerCase().replace(/\.$/, "");
  const identity = FINANCE_SOURCE_PUBLISHER_IDENTITIES.find(item =>
    (hostname === item.domain || hostname.endsWith("." + item.domain))
    && (!expectedCategory || item.category === expectedCategory));
  if (!identity) return null;
  return {
    category: identity.category,
    canonicalName: identity.canonicalName,
    domain: identity.domain,
    identityGroup: normalizeFinanceSourceIdentity(identity.canonicalName),
  };
}

/**
 * Checks label consistency against the allowlisted hostname only. It does not
 * authenticate the publisher, author, document or claim.
 */
/**
 * Groups captured source URLs by a curated hostname identity or, when no
 * identity is registered, by exact hostname. These are provenance diagnostics
 * only: they do not establish publisher authenticity, editorial independence,
 * document authorship or claim truth.
 */
export function summarizeFinanceSourceDomainGroups(sources) {
  const rows = Array.isArray(sources) ? sources.slice(0, 6) : [];
  const grouped = new Map();
  let invalidSourceCount = 0;

  for (const source of rows) {
    const rawUrl = typeof source === "string"
      ? source
      : source && typeof source === "object" && typeof source.url === "string"
        ? source.url
        : "";
    let url;
    try { url = new URL(rawUrl); } catch {
      invalidSourceCount += 1;
      continue;
    }
    if (url.protocol !== "https:" || url.username || url.password || (url.port && url.port !== "443")) {
      invalidSourceCount += 1;
      continue;
    }

    const hostname = url.hostname.toLowerCase().replace(/\.$/, "");
    const identity = getFinanceSourceIdentityForUrl(url.toString());
    const key = identity ? "identity:" + identity.identityGroup : "hostname:" + hostname;
    let group = grouped.get(key);
    if (!group) {
      group = {
        kind: identity ? "registered_identity" : "unregistered_hostname",
        canonicalName: identity?.canonicalName ?? null,
        category: identity?.category ?? null,
        domains: new Set(),
        hostnames: new Set(),
        sourceCount: 0,
      };
      grouped.set(key, group);
    }
    group.domains.add(identity?.domain ?? hostname);
    group.hostnames.add(hostname);
    group.sourceCount += 1;
  }

  const groups = [...grouped.values()].map((group) => ({
    kind: group.kind,
    canonicalName: group.canonicalName,
    category: group.category,
    domains: [...group.domains].sort(),
    hostnames: [...group.hostnames].sort(),
    sourceCount: group.sourceCount,
  })).sort((left, right) => {
    if (left.kind !== right.kind) return left.kind === "registered_identity" ? -1 : 1;
    return (left.canonicalName ?? left.hostnames[0] ?? "")
      .localeCompare(right.canonicalName ?? right.hostnames[0] ?? "");
  });

  return {
    version: 1,
    reviewedSourceCount: rows.length,
    validSourceCount: rows.length - invalidSourceCount,
    invalidSourceCount,
    registeredIdentityGroupCount: groups.filter((group) => group.kind === "registered_identity").length,
    unregisteredHostnameGroupCount: groups.filter((group) => group.kind === "unregistered_hostname").length,
    groups,
    publisherAuthenticityStatus: "not_assessed",
    sourceIndependenceStatus: "not_assessed",
    claimTruthStatus: "not_assessed",
  };
}

export function matchFinanceSourceLabelToHostname(sourceUrl, sourceName, sourceCategory) {
  const identity = getFinanceSourceIdentityForUrl(sourceUrl, sourceCategory);
  if (!identity) return { matches: false, canonicalName: null, domain: null };
  const candidate = normalizeFinanceSourceIdentity(sourceName);
  const allowedNames = new Set([
    identity.canonicalName,
    ...FINANCE_SOURCE_PUBLISHER_IDENTITIES.find(item => item.domain === identity.domain).aliases,
  ].map(normalizeFinanceSourceIdentity));
  return {
    matches: allowedNames.has(candidate),
    canonicalName: identity.canonicalName,
    domain: identity.domain,
  };
}

