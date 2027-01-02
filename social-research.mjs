import { readLimitedResponseText } from "./upstream-response-limits.mjs";
import { assertEntityCoreExternalResearchQuerySafe, assertEntityCoreExternalResearchHashtagsSafe } from "./src/entity-core-external-query-safety.mjs";

const DEFAULT_BLUESKY_HOSTS = Object.freeze([
  "https://public.api.bsky.app",
  "https://api.bsky.app",
]);
const DEFAULT_MASTODON_INSTANCES = Object.freeze([
  "https://mastodon.social",
  "https://mastodon.online",
  "https://fosstodon.org",
]);
const TIMEOUT_MS = 6500;
const CACHE_TTL_MS = 90000;
const MAX_QUERY = 180;
const MAX_TAGS = 3;
const MAX_LIMIT = 30;
const MAX_BODY_BYTES = 750000;
const MAX_POST_TEXT = 900;
const RATE_WINDOW_MS = 60000;
const MAX_REQUESTS_PER_WINDOW = 20;

function fail(code, message, statusCode = 400) {
  const error = new Error(message);
  error.code = code;
  error.statusCode = statusCode;
  return error;
}

function cleanText(value, limit = MAX_POST_TEXT) {
  if (typeof value !== "string") return "";
  return value
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;|&#160;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, digits) => {
      const value = Number(digits);
      return Number.isInteger(value) && value >= 0 && value <= 0x10ffff ? String.fromCodePoint(value) : " ";
    })
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, limit);
}

function isoDate(value) {
  if (typeof value !== "string" || !value) return null;
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : null;
}

function safeCount(value) {
  return Number.isSafeInteger(value) && value >= 0 ? value : null;
}

function safeHttpsUrl(value) {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password) return null;
    return url.toString();
  } catch {
    return null;
  }
}

function normalizeHashtags(raw) {
  if (raw === undefined || raw === null || raw === "") return [];
  if (typeof raw !== "string" || raw.length > 180) {
    throw fail("invalid_hashtags", "Use up to three comma-separated Mastodon hashtags.");
  }
  const tags = raw.split(/[,\s]+/).map((tag) => tag.trim().replace(/^#+/, "")).filter(Boolean);
  if (tags.length > MAX_TAGS || tags.some((tag) => !/^[a-zA-Z0-9_]{1,40}$/.test(tag))) {
    throw fail("invalid_hashtags", "Use up to three hashtags containing letters, numbers or underscores.");
  }
  return [...new Set(tags.map((tag) => tag.toLowerCase()))];
}

function normalizeLimit(raw) {
  const limit = raw === undefined || raw === null || raw === "" ? 15 : Number(raw);
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_LIMIT) {
    throw fail("invalid_result_limit", "Result limit must be an integer from 1 to " + MAX_LIMIT + ".");
  }
  return limit;
}

function failureReason(error) {
  if (error && error.code) return error.code;
  return "network_error";
}

function httpFailure(status) {
  if (status === 401 || status === 403) return "public_access_restricted";
  if (status === 404) return "endpoint_unavailable";
  if (status === 429) return "rate_limited";
  if (status >= 500) return "upstream_unavailable";
  return "upstream_http_error";
}

async function fetchJson(fetchImpl, url, timeoutMs) {
  const signal = typeof AbortSignal?.timeout === "function" ? AbortSignal.timeout(timeoutMs) : undefined;
  const response = await fetchImpl(url, {
    method: "GET",
    headers: {
      accept: "application/json",
      "user-agent": "DarkFinMoPublicResearch/1.0 (+https://darkfinmo-preview.onrender.com)",
    },
    ...(signal ? { signal } : {}),
  });
  if (!response || !response.ok) {
    const status = Number(response && response.status) || 502;
    throw fail(httpFailure(status), "Public source returned HTTP " + status + ".", status === 429 ? 429 : 503);
  }
  const contentType = response.headers?.get?.("content-type") || "";
  if (contentType && !contentType.toLowerCase().includes("json")) {
    throw fail("invalid_upstream_response", "Public source returned a non-JSON response.", 502);
  }
  const body = await readLimitedResponseText(response, MAX_BODY_BYTES, "Public source response exceeded the collection limit.");
  if (typeof body !== "string") {
    throw fail("invalid_upstream_response", "Public source returned an invalid response body.", 502);
  }
  try {
    return JSON.parse(body);
  } catch {
    throw fail("invalid_upstream_response", "Public source returned invalid JSON.", 502);
  }
}

function mapBlueskyPost(raw, retrievedAt) {
  if (!raw || typeof raw !== "object") return null;
  const record = raw.record && typeof raw.record === "object" ? raw.record : {};
  const author = raw.author && typeof raw.author === "object" ? raw.author : {};
  const uri = typeof raw.uri === "string" ? raw.uri : "";
  const parts = uri.split("/");
  const key = parts.length >= 5 ? parts[parts.length - 1] : "";
  const handle = cleanText(author.handle || author.did, 180);
  const text = cleanText(record.text);
  if (!key || !handle || !text) return null;
  return {
    id: uri,
    platform: "Bluesky",
    source: "Bluesky public AppView",
    author: cleanText(author.displayName || author.handle || author.did, 100),
    handle: author.handle ? "@" + cleanText(author.handle, 180) : "",
    text,
    url: "https://bsky.app/profile/" + encodeURIComponent(handle) + "/post/" + encodeURIComponent(key),
    publishedAt: isoDate(record.createdAt || raw.indexedAt),
    retrievedAt,
    engagement: {
      replies: safeCount(raw.replyCount),
      reposts: safeCount(raw.repostCount),
      likes: safeCount(raw.likeCount),
      quotes: safeCount(raw.quoteCount),
    },
    evidenceStatus: "unverified_social_post",
  };
}

const TOPIC_STOP_WORDS = new Set([
  "about", "after", "again", "against", "also", "among", "and", "are", "because",
  "been", "before", "being", "between", "both", "but", "can", "could", "did",
  "does", "doing", "down", "each", "for", "from", "further", "had", "has", "have",
  "having", "here", "how", "into", "its", "just", "more", "most", "not", "now",
  "off", "once", "only", "other", "our", "out", "over", "own", "same", "should",
  "some", "such", "than", "that", "the", "their", "them", "then", "there", "these",
  "they", "this", "those", "through", "too", "under", "until", "up", "upon", "very",
  "was", "were", "what", "when", "where", "which", "while", "who", "why", "will",
  "with", "would", "you", "your",
]);

function topicTerms(query) {
  return [...new Set(query.toLowerCase().match(/[a-z0-9]+/g) || [])]
    .filter((term) => term.length >= 2 && !TOPIC_STOP_WORDS.has(term));
}

function matchingTopicTerms(text, terms) {
  if (!terms.length) return [];
  const words = new Set(cleanText(text).toLowerCase().match(/[a-z0-9]+/g) || []);
  const matched = terms.filter((term) => words.has(term));
  const requiredMatches = terms.length > 1 ? 2 : 1;
  return matched.length >= requiredMatches ? matched : [];
}

function mapMastodonPost(raw, instance, hashtag, retrievedAt, terms) {
  if (!raw || typeof raw !== "object" || raw.visibility !== "public" || raw.reblog) return null;
  const url = safeHttpsUrl(raw.url);
  const account = raw.account && typeof raw.account === "object" ? raw.account : {};
  const text = cleanText(raw.content);
  if (!url || !text) return null;
  const matchedTerms = matchingTopicTerms(text, terms);
  if (!matchedTerms.length) return null;
  const handle = cleanText(account.acct || account.username, 180);
  return {
    id: typeof raw.uri === "string" ? raw.uri : String(raw.id || url),
    platform: "Mastodon",
    source: new URL(instance).hostname + " public hashtag timeline",
    instance: new URL(instance).hostname,
    hashtag: "#" + hashtag,
    author: cleanText(account.display_name || account.username || handle, 100),
    handle: handle ? "@" + handle : "",
    text,
    matchedTerms,
    url,
    publishedAt: isoDate(raw.created_at),
    retrievedAt,
    engagement: {
      replies: safeCount(raw.replies_count),
      reposts: safeCount(raw.reblogs_count),
      likes: safeCount(raw.favourites_count),
      quotes: null,
    },
    evidenceStatus: "unverified_social_post",
  };
}

function sourceStatus(platform, source, status, resultCount, reason = null, extra = {}) {
  return { platform, source, status, resultCount, ...(reason ? { reason } : {}), ...extra };
}

export function createSocialResearchService(options = {}) {
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const now = options.now || (() => Date.now());
  const timeoutMs = Number.isFinite(options.timeoutMs) && options.timeoutMs > 0 ? options.timeoutMs : TIMEOUT_MS;
  const cacheTtlMs = Number.isFinite(options.cacheTtlMs) && options.cacheTtlMs >= 0 ? options.cacheTtlMs : CACHE_TTL_MS;
  const blueskyHosts = (Array.isArray(options.blueskyHosts) ? options.blueskyHosts : DEFAULT_BLUESKY_HOSTS)
    .filter(safeHttpsUrl).map((value) => new URL(value).origin).filter((value, index, list) => list.indexOf(value) === index);
  const mastodonInstances = (Array.isArray(options.mastodonInstances) ? options.mastodonInstances : DEFAULT_MASTODON_INSTANCES)
    .filter(safeHttpsUrl).map((value) => new URL(value).origin).filter((value, index, list) => list.indexOf(value) === index);
  const cache = new Map();
  let windowStartedAt = 0;
  let requestsInWindow = 0;

  function status() {
    return {
      feature: "public_social_research_v1",
      mode: "read_only_public_post_collection",
      apiKeyRequired: false,
      paidProviderRequired: false,
      sources: [
        { platform: "Bluesky", mode: "public phrase search", hosts: blueskyHosts.map((host) => new URL(host).hostname) },
        { platform: "Mastodon", mode: "public hashtag timelines only", hosts: mastodonInstances.map((host) => new URL(host).hostname) },
      ],
      limitations: [
        "Public endpoint availability and rate limits can change; source-level failures are shown separately.",
        "Mastodon collection requires user-entered hashtags. Public hashtag timelines can be disabled by individual instances.",
        "This collector does not log in, post, follow users, access private accounts, collect direct messages, or bypass instance restrictions.",
        "Posts are unverified opinions or claims, not facts, official market prices, or trading signals.",
        "Results are a bounded sample, not a complete archive or a network-wide firehose.",
        "Post content is not stored on the server; JSON export is created in the user's browser.",
      ],
    };
  }

  async function search(rawQuery, searchOptions = {}) {
    if (typeof rawQuery !== "string") throw fail("invalid_query", "Enter a social research topic.");
    const query = rawQuery.trim();
    if (query.length < 2 || query.length > MAX_QUERY) {
      throw fail("invalid_query", "Topic must contain between 2 and " + MAX_QUERY + " characters.");
    }
    assertEntityCoreExternalResearchQuerySafe(query);
    const hashtags = normalizeHashtags(searchOptions.hashtags);
    assertEntityCoreExternalResearchHashtagsSafe(
      typeof searchOptions.hashtags === "string" ? searchOptions.hashtags : "",
    );
    const terms = topicTerms(query);
    const limit = normalizeLimit(searchOptions.limit);
    const cacheKey = JSON.stringify([query.toLowerCase(), hashtags, limit]);
    const current = now();
    const cached = cache.get(cacheKey);
    if (cached && current - cached.createdAt <= cacheTtlMs) {
      return {
        ...cached.value,
        cache: { hit: true, ageSeconds: Math.max(0, Math.floor((current - cached.createdAt) / 1000)) },
      };
    }

    if (current - windowStartedAt >= RATE_WINDOW_MS) {
      windowStartedAt = current;
      requestsInWindow = 0;
    }
    if (requestsInWindow >= MAX_REQUESTS_PER_WINDOW) {
      throw fail("social_rate_limited", "Social collection is locally rate limited. Try again later.", 429);
    }
    requestsInWindow += 1;

    const retrievedAt = new Date(now()).toISOString();
    const allPosts = [];
    const sourceStatuses = [];
    let blueskyPosts = null;
    let blueskyError = null;
    for (const host of blueskyHosts) {
      try {
        const url = new URL("/xrpc/app.bsky.feed.searchPosts", host);
        url.searchParams.set("q", query);
        url.searchParams.set("limit", String(limit));
        url.searchParams.set("sort", "latest");
        const payload = await fetchJson(fetchImpl, url.toString(), timeoutMs);
        if (!payload || !Array.isArray(payload.posts)) throw fail("invalid_upstream_response", "Bluesky returned an unexpected response.", 502);
        blueskyPosts = payload.posts.map((post) => mapBlueskyPost(post, retrievedAt)).filter(Boolean);
        sourceStatuses.push(sourceStatus("Bluesky", new URL(host).hostname, "available", blueskyPosts.length, null, {
          fallbackUsed: blueskyHosts.indexOf(host) > 0,
        }));
        allPosts.push(...blueskyPosts);
        break;
      } catch (error) {
        blueskyError = error;
      }
    }
    if (!blueskyPosts) {
      sourceStatuses.push(sourceStatus("Bluesky", "public AppView search", "unavailable", 0, failureReason(blueskyError)));
    }

    if (hashtags.length) {
      const jobs = mastodonInstances.flatMap((instance) => hashtags.map(async (hashtag) => {
        try {
          const url = new URL("/api/v1/timelines/tag/" + encodeURIComponent(hashtag), instance);
          url.searchParams.set("limit", String(Math.min(limit, 20)));
          const payload = await fetchJson(fetchImpl, url.toString(), timeoutMs);
          if (!Array.isArray(payload)) throw fail("invalid_upstream_response", "Mastodon returned an unexpected timeline.", 502);
          const posts = payload.map((item) => mapMastodonPost(item, instance, hashtag, retrievedAt, terms)).filter(Boolean);
          return { instance, hashtag, posts, error: null };
        } catch (error) {
          return { instance, hashtag, posts: [], error };
        }
      }));
      const outcomes = await Promise.all(jobs);
      for (const outcome of outcomes) {
        const name = new URL(outcome.instance).hostname + "/#" + outcome.hashtag;
        if (outcome.error) {
          sourceStatuses.push(sourceStatus("Mastodon", name, "unavailable", 0, failureReason(outcome.error)));
        } else {
          sourceStatuses.push(sourceStatus("Mastodon", name, "available", outcome.posts.length));
          allPosts.push(...outcome.posts);
        }
      }
    }

    const seen = new Set();
    const results = allPosts
      .filter((post) => post && !seen.has(post.id) && seen.add(post.id))
      .sort((a, b) => (Date.parse(b.publishedAt || "") || 0) - (Date.parse(a.publishedAt || "") || 0))
      .slice(0, Math.min(50, limit * (hashtags.length ? 2 : 1)));
    const available = sourceStatuses.filter((item) => item.status === "available").length;
    const unavailable = sourceStatuses.filter((item) => item.status === "unavailable").length;
    const value = {
      query,
      hashtags,
      provider: "Public social platform APIs",
      status: available === 0 ? "sources_unavailable" : unavailable ? "partial" : "available",
      resultCount: results.length,
      results,
      sourceStatuses,
      retrievedAt,
      cache: { hit: false, ageSeconds: 0 },
      apiKeyRequired: false,
      paidProviderRequired: false,
      evidenceStatus: "unverified_social_posts",
      limitations: status().limitations,
    };
    cache.set(cacheKey, { createdAt: current, value });
    if (cache.size > 80) cache.delete(cache.keys().next().value);
    return value;
  }

  return { status, search };
}
