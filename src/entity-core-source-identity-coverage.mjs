import { getFinanceSourceIdentityForUrl } from "../agent-os/finance-source-identity.mjs";

const MAX_SOURCES = 6;

/**
 * Summarize the coverage of the curated hostname identity registry for an
 * Entity Core Finance & News source set. Registry matches are labels only:
 * they are not proof of publisher ownership, authorship or independence.
 */
export function summarizeEntityCoreSourceIdentityCoverage(sources) {
  const uniqueSources = new Map();
  for (const source of (Array.isArray(sources) ? sources : []).slice(0, MAX_SOURCES)) {
    if (!source || typeof source !== "object" || Array.isArray(source)
      || typeof source.url !== "string") continue;
    let url;
    try { url = new URL(source.url); } catch { continue; }
    if (url.protocol !== "https:" || url.username || url.password || (url.port && url.port !== "443")) continue;
    const canonicalUrl = url.href;
    if (uniqueSources.has(canonicalUrl)) continue;
    uniqueSources.set(canonicalUrl, {
      host: url.hostname.toLowerCase().replace(/\.$/, ""),
      pageRetrieved: source.pageStatus === "retrieved-unverified",
      identity: getFinanceSourceIdentityForUrl(canonicalUrl),
    });
  }

  const identityGroups = new Map();
  const unregisteredHosts = new Set();
  const hosts = new Set();
  let retrievedPageCount = 0;
  for (const source of uniqueSources.values()) {
    hosts.add(source.host);
    if (source.pageRetrieved) retrievedPageCount += 1;
    if (!source.identity) {
      unregisteredHosts.add(source.host);
      continue;
    }
    const key = source.identity.identityGroup;
    const existing = identityGroups.get(key);
    if (existing) {
      existing.sourceUrlCount += 1;
    } else {
      identityGroups.set(key, {
        canonicalName: source.identity.canonicalName,
        category: source.identity.category,
        domain: source.identity.domain,
        sourceUrlCount: 1,
      });
    }
  }

  const registeredIdentities = [...identityGroups.values()]
    .sort((left, right) => left.canonicalName.localeCompare(right.canonicalName));
  const unknownHosts = [...unregisteredHosts].sort();
  const sourceUrlCount = uniqueSources.size;
  const snippetOnlyCount = sourceUrlCount - retrievedPageCount;
  const registeredIdentityCount = registeredIdentities.length;
  const base = sourceUrlCount === 0
    ? "No accepted HTTPS source URLs were available for hostname identity classification."
    : "Hostname identity coverage: " + registeredIdentityCount
      + " distinct curated registry label(s) across " + sourceUrlCount
      + " accepted source URL(s), " + hosts.size + " hostname(s), and "
      + unknownHosts.length + " unregistered hostname(s).";
  const summary = [
    base,
    "Retrieved public pages: " + retrievedPageCount + "; search-snippet-only or otherwise uncaptured leads: " + snippetOnlyCount + ".",
    "Registry labels and hostnames are descriptive metadata only. They do not prove distinct ownership, editorial independence, publisher authenticity, document authorship or claim truth; those assessments remain not assessed.",
  ].join(" ");

  return {
    version: 1,
    sourceUrlCount,
    distinctHostnameCount: hosts.size,
    retrievedPageCount,
    snippetOnlyCount,
    registeredIdentityCount,
    registeredIdentities,
    unregisteredHostCount: unknownHosts.length,
    unregisteredHosts: unknownHosts,
    publisherAuthenticityStatus: "not_assessed",
    sourceIndependenceStatus: "not_assessed",
    claimTruthStatus: "not_assessed",
    summary,
  };
}
