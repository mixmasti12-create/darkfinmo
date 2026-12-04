const TRACKING_PARAMETER = /^(?:utm_[a-z0-9_]+|gclid|dclid|fbclid|msclkid|mc_cid|mc_eid|_ga|_gl|ref_src)$/i;

function safeText(value, max = 600) {
  return typeof value === "string"
    ? value.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max)
    : "";
}

function normalizedWords(value) {
  return safeText(value, 500).normalize("NFKC").toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
}

function normalizedTitle(value) {
  return normalizedWords(value).join(" ");
}

function normalizedClaim(value) {
  return normalizedWords(value).join(" ");
}

function canonicalNewsUrl(value) {
  if (typeof value !== "string" || value.length > 2048) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password || (url.port && url.port !== "443")) return null;
    url.hostname = url.hostname.toLowerCase().replace(/\.$/, "");
    url.hash = "";
    for (const key of [...url.searchParams.keys()]) {
      if (TRACKING_PARAMETER.test(key)) url.searchParams.delete(key);
    }
    url.searchParams.sort();
    if (url.pathname.length > 1) url.pathname = url.pathname.replace(/\/+$/, "");
    return url.toString();
  } catch {
    return null;
  }
}

function isCalendarDate(value) {
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return false;
  const parsed = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return parsed.toISOString().slice(0, 10) === value;
}

function normalizeEventDate(value) {
  if (typeof value !== "string") return null;
  const raw = value.trim();
  if (!raw) return null;
  if (isCalendarDate(raw)) return raw;
  const datePrefix = raw.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}T/.test(raw) || !isCalendarDate(datePrefix)) return null;
  return Number.isFinite(Date.parse(raw)) ? datePrefix : null;
}

function stableGroupingHash(value) {
  // Two deterministic 32-bit lanes provide a compact 64-bit grouping key.
  // This is not a cryptographic digest or a content-integrity hash.
  let left = 0x811c9dc5;
  let right = 0x9e3779b9;
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    left = Math.imul(left ^ code, 0x01000193);
    right = Math.imul(right ^ code, 0x85ebca6b);
  }
  return (left >>> 0).toString(16).padStart(8, "0")
    + (right >>> 0).toString(16).padStart(8, "0");
}

function setValues(values, normalizer) {
  const result = new Map();
  for (const value of values) {
    const key = normalizer(value);
    if (key && !result.has(key)) result.set(key, value);
  }
  return [...result.values()];
}

function titleSimilarity(left, right) {
  const a = new Set(normalizedWords(left).filter((word) => word.length > 2));
  const b = new Set(normalizedWords(right).filter((word) => word.length > 2));
  if (a.size < 4 || b.size < 4) return 0;
  let intersection = 0;
  for (const word of a) if (b.has(word)) intersection += 1;
  return intersection / (a.size + b.size - intersection);
}

/**
 * Groups exact duplicate URLs and exact headline/event-date matches. Similar
 * headlines are emitted as review-only candidates and are never merged.
 * Every source report remains individually addressable by its original index.
 */
export function buildNewsEventGroups(input) {
  if (!Array.isArray(input)) throw new TypeError("News event grouping requires an article array.");
  const articles = input.slice(0, 3).map((raw, index) => {
    const article = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
    const title = safeText(article.title, 220);
    const publisher = safeText(article.publisher, 160);
    const claim = safeText(article.claim, 500);
    const sourceUrl = typeof article.sourceLocation === "string" ? article.sourceLocation : "";
    const canonicalUrl = canonicalNewsUrl(sourceUrl);
    const eventDate = normalizeEventDate(article.eventDate);
    const titleKey = normalizedTitle(title);
    return { index, title, publisher, claim, canonicalUrl, eventDate, titleKey };
  });

  const byUrl = new Map();
  const byTitleAndDate = new Map();
  for (const article of articles) {
    if (article.canonicalUrl) {
      const rows = byUrl.get(article.canonicalUrl) ?? [];
      rows.push(article);
      byUrl.set(article.canonicalUrl, rows);
    }
  }

  const consumed = new Set();
  const draftGroups = [];

  // Prefer explicit event identity before URL-level duplicate grouping so
  // same-event reports from several publishers remain in one review group.
  for (const article of articles) {
    if (!article.eventDate || article.titleKey.length < 24
      || article.titleKey.split(" ").length < 5) continue;
    const key = article.eventDate + "|" + article.titleKey;
    const rows = byTitleAndDate.get(key) ?? [];
    rows.push(article);
    byTitleAndDate.set(key, rows);
  }
  for (const [key, rows] of byTitleAndDate) {
    if (rows.length < 2) continue;
    rows.forEach((item) => consumed.add(item.index));
    draftGroups.push({
      key: "event:" + key,
      identityBasis: "exact-normalized-title-and-event-date",
      eventDate: rows[0].eventDate,
      rows,
    });
  }

  // Group repeated URLs only for reports not already assigned to an explicit
  // title + event-date candidate.
  for (const [canonicalUrl, rows] of byUrl) {
    const remaining = rows.filter((item) => !consumed.has(item.index));
    if (remaining.length < 2) continue;
    remaining.forEach((item) => consumed.add(item.index));
    draftGroups.push({
      key: "url:" + canonicalUrl,
      identityBasis: "same-canonical-source-url",
      eventDate: remaining.map((item) => item.eventDate).find(Boolean) ?? null,
      rows: remaining,
    });
  }
  for (const article of articles) {
    if (consumed.has(article.index)) continue;
    draftGroups.push({
      key: "single:" + (article.canonicalUrl ?? article.index) + ":" + article.titleKey,
      identityBasis: "single-report-no-safe-match",
      eventDate: article.eventDate,
      rows: [article],
    });
  }

  draftGroups.sort((a, b) => Math.min(...a.rows.map((item) => item.index)) - Math.min(...b.rows.map((item) => item.index)));
  const groups = draftGroups.map((draft) => {
    const rows = [...draft.rows].sort((a, b) => a.index - b.index);
    const publishers = setValues(rows.map((item) => item.publisher), (value) => normalizedTitle(value));
    const uniqueUrls = setValues(rows.map((item) => item.canonicalUrl), (value) => value);
    const claimVariants = setValues(rows.map((item) => item.claim), (value) => normalizedClaim(value));
    const titleVariants = setValues(rows.map((item) => item.title), (value) => normalizedTitle(value));
    const eventId = "event-" + stableGroupingHash(draft.key);
    const validUrlCount = rows.filter((item) => item.canonicalUrl).length;
    const sameSourceCopies = Math.max(0, validUrlCount - uniqueUrls.length);
    return {
      eventId,
      eventDate: draft.eventDate,
      title: rows[0].title,
      identityBasis: draft.identityBasis,
      identityStatus: draft.identityBasis === "single-report-no-safe-match"
        ? "single-report"
        : draft.identityBasis === "same-canonical-source-url"
          ? "duplicate-source-candidate"
          : "same-event-candidate",
      sourceIndexes: rows.map((item) => item.index),
      sourceCount: rows.length,
      distinctPublisherCount: publishers.length,
      publishers,
      canonicalSourceUrls: uniqueUrls,
      duplicateSourceCopies: sameSourceCopies,
      claimTextDiffers: claimVariants.length > 1,
      claimVariantCount: claimVariants.length,
      titleVariantCount: titleVariants.length,
      requiresReview: true,
      verificationStatus: "unverified-grouping-candidate",
    };
  });

  const relatedCandidates = [];
  for (let leftIndex = 0; leftIndex < groups.length; leftIndex += 1) {
    const left = groups[leftIndex];
    if (!left.eventDate) continue;
    for (let rightIndex = leftIndex + 1; rightIndex < groups.length; rightIndex += 1) {
      const right = groups[rightIndex];
      if (!right.eventDate || left.eventDate !== right.eventDate) continue;
      const similarity = titleSimilarity(left.title, right.title);
      if (similarity < 0.68) continue;
      relatedCandidates.push({
        leftEventId: left.eventId,
        rightEventId: right.eventId,
        eventDate: left.eventDate,
        headlineSimilarity: Number(similarity.toFixed(3)),
        status: "related-candidate-not-merged",
        requiresHumanOrSourceReview: true,
      });
    }
  }

  const sourceAssignments = articles.map((article) => {
    const group = groups.find((item) => item.sourceIndexes.includes(article.index));
    return {
      sourceIndex: article.index,
      eventId: group?.eventId ?? null,
      identityBasis: group?.identityBasis ?? "unresolved",
      identityStatus: group?.identityStatus ?? "unresolved",
    };
  });

  return {
    groups,
    relatedCandidates,
    sourceAssignments,
    note: "Groups are deterministic identity candidates, not proof that reports describe the same event or independently corroborate one another. Original reports, claims and dates remain separate.",
  };
}
