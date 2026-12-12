import { getFinanceSourceIdentityForUrl } from "../agent-os/finance-source-identity.mjs";

const MAX_SOURCES = 6;
const INTERPRETATION = "domain_registry_diversity_only_not_publisher_independence";

function captureCoverageStatus(sourceCount, retrievedPageCount, snippetOnlyCount, unclassifiedCount) {
  if (sourceCount === 0) return "no_sources";
  if (retrievedPageCount === sourceCount) return "all_pages_retrieved_unverified";
  if (snippetOnlyCount === sourceCount) return "all_search_snippet_only";
  if (unclassifiedCount > 0) return "unclassified_capture_status";
  return "mixed_retrieved_and_search_snippets";
}


function safeHttpsUrl(value) {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password || (url.port && url.port !== "443")) return null;
    return url.href;
  } catch {
    return null;
  }
}

/**
 * Summarises URL/hostname diversity and curated directory labels for the
 * accepted source set. Registry labels are not publisher authentication,
 * document authorship, editorial independence, or claim verification.
 */
export function assessEntityCoreSourceDiversity(sources) {
  const uniqueUrls = new Set();
  const hosts = new Set();
  const unregisteredHosts = new Set();
  const identities = new Map();
  let retrievedPageCount = 0;
  let snippetOnlyCount = 0;
  let unclassifiedCount = 0;

  for (const source of Array.isArray(sources) ? sources.slice(0, MAX_SOURCES) : []) {
    const sourceUrl = safeHttpsUrl(source?.url);
    if (!sourceUrl || uniqueUrls.has(sourceUrl)) continue;
    uniqueUrls.add(sourceUrl);
    if (source?.pageStatus === "retrieved-unverified") retrievedPageCount += 1;
    else if (source?.pageStatus === "search-snippet-only") snippetOnlyCount += 1;
    else unclassifiedCount += 1;

    const host = new URL(sourceUrl).hostname.toLowerCase().replace(/\.$/, "");
    hosts.add(host);
    const identity = getFinanceSourceIdentityForUrl(sourceUrl);
    if (!identity) {
      unregisteredHosts.add(host);
      continue;
    }

    const existing = identities.get(identity.identityGroup) ?? {
      canonicalName: identity.canonicalName,
      category: identity.category,
    };
    identities.set(identity.identityGroup, existing);
  }

  const registeredIdentities = [...identities.values()]
    .sort((left, right) => left.canonicalName.localeCompare(right.canonicalName));
  const registeredPublisherCount = registeredIdentities.filter((item) => item.category === "publisher").length;
  const registeredOfficialCount = registeredIdentities.filter((item) => item.category === "official").length;
  const uniqueHostCount = hosts.size;
  const registeredIdentityCount = registeredIdentities.length;
  const status = uniqueUrls.size === 0 ? "no_sources"
    : registeredIdentityCount >= 2 ? "multiple_registered_domain_labels"
      : uniqueHostCount >= 2 ? "multiple_hostnames"
        : "single_hostname";

  return {
    version: 1,
    sourceCount: uniqueUrls.size,
    retrievedPageCount,
    snippetOnlyCount,
    unclassifiedCount,
    captureCoverageStatus: captureCoverageStatus(uniqueUrls.size, retrievedPageCount, snippetOnlyCount, unclassifiedCount),
    uniqueHostCount,
    registeredIdentityCount,
    registeredPublisherCount,
    registeredOfficialCount,
    unregisteredHostCount: unregisteredHosts.size,
    registeredIdentities,
    status,
    interpretation: INTERPRETATION,
    publisherAuthenticityStatus: "not_assessed",
    documentAuthorshipStatus: "not_assessed",
    sourceIndependenceStatus: "not_assessed",
    claimTruthStatus: "not_assessed",
    contentReuseRightsStatus: "not_assessed",
  };
}
