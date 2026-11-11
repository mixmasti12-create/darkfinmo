const CROSSREF_URL = "https://api.crossref.org/works";
const USER_AGENT = "DarkFinmoResearchDesk/1.0 (https://github.com/mixmasti12-create/darkfinmo)";
const MAX_QUERY_LENGTH = 180;
const DEFAULT_ROWS = 10;
const MAX_ROWS = 20;
const CACHE_TTL_MS = 10 * 60 * 1000;
const RATE_WINDOW_MS = 60 * 1000;
const DEFAULT_REQUESTS_PER_MINUTE = 10;
const DEFAULT_TIMEOUT_MS = 7000;
const SELECT_FIELDS = [
  "DOI",
  "title",
  "author",
  "published",
  "published-print",
  "issued",
  "container-title",
  "publisher",
  "type",
  "URL",
  "is-referenced-by-count"
].join(",");

function makeError(code, message, statusCode = 503) {
  const error = new Error(message);
  error.code = code;
  error.statusCode = statusCode;
  return error;
}

function cleanText(value, limit = 500) {
  if (typeof value !== "string") return "";
  return value.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, limit);
}

function normalizeDoi(value) {
  let doi = cleanText(value, 300);
  doi = doi.replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, "").trim();
  if (!/^10\.\d{4,9}\/[^\s<>]+$/i.test(doi)) return null;
  return doi;
}

function safeHttpsUrl(value) {
  if (typeof value !== "string" || value.length > 2048) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || !url.hostname || url.username || url.password) return null;
    return url.toString();
  } catch {
    return null;
  }
}

function publicationDate(item) {
  const candidates = [item?.published, item?.["published-print"], item?.issued];
  for (const candidate of candidates) {
    const parts = candidate?.["date-parts"];
    if (!Array.isArray(parts) || !Array.isArray(parts[0])) continue;
    const [year, month, day] = parts[0];
    if (!Number.isInteger(year) || year < 1500 || year > 2200) continue;
    if (month === undefined) return { date: null, year, precision: "year" };
    if (!Number.isInteger(month) || month < 1 || month > 12) continue;
    if (day === undefined) return { date: String(year).padStart(4, "0") + "-" + String(month).padStart(2, "0"), year, precision: "month" };
    if (!Number.isInteger(day) || day < 1 || day > 31) continue;
    const date = new Date(Date.UTC(year, month - 1, day));
    if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) continue;
    return { date: date.toISOString().slice(0, 10), year, precision: "day" };
  }
  return { date: null, year: null, precision: "not_provided" };
}

function normalizeAuthors(rawAuthors) {
  if (!Array.isArray(rawAuthors)) return [];
  return rawAuthors.slice(0, 8).map((author) => {
    if (!author || typeof author !== "object") return "";
    const name = cleanText([author.given, author.family].filter((part) => typeof part === "string").join(" "), 120)
      || cleanText(author.name, 120);
    return name;
  }).filter(Boolean);
}

function normalizeWork(item, retrievedAt) {
  if (!item || typeof item !== "object") return null;
  const title = cleanText(Array.isArray(item.title) ? item.title[0] : item.title, 500);
  if (!title) return null;
  const doi = normalizeDoi(item.DOI);
  const doiUrl = doi ? "https://doi.org/" + doi : null;
  const articleUrl = safeHttpsUrl(item.URL) || doiUrl;
  if (!articleUrl) return null;
  const published = publicationDate(item);
  const citedBy = Number(item["is-referenced-by-count"]);
  return {
    id: doi ? "doi:" + doi.toLowerCase() : "title:" + title.toLowerCase(),
    title,
    authors: normalizeAuthors(item.author),
    publicationDate: published.date,
    publicationYear: published.year,
    publicationDatePrecision: published.precision,
    journal: cleanText(Array.isArray(item["container-title"]) ? item["container-title"][0] : "", 240) || null,
    publisher: cleanText(item.publisher, 180) || null,
    type: cleanText(item.type, 80) || null,
    doi,
    doiUrl,
    articleUrl,
    citedByCount: Number.isSafeInteger(citedBy) && citedBy >= 0 ? citedBy : null,
    provider: "Crossref",
    retrievedAt
  };
}

function normalizeRows(rawRows, retrievedAt, limit) {
  const unique = new Map();
  for (const raw of rawRows) {
    const item = normalizeWork(raw, retrievedAt);
    if (!item) continue;
    if (!unique.has(item.id)) unique.set(item.id, item);
    if (unique.size >= limit) break;
  }
  return [...unique.values()];
}

function validateRows(value) {
  if (value === undefined || value === null || value === "") return DEFAULT_ROWS;
  const rows = Number(value);
  if (!Number.isInteger(rows) || rows < 1 || rows > MAX_ROWS) {
    throw makeError("invalid_result_limit", "Result count must be an integer from 1 to " + MAX_ROWS + ".", 400);
  }
  return rows;
}

export function createScholarlyResearchService(options = {}) {
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const now = options.now || (() => Date.now());
  const timeoutMs = Number.isFinite(options.timeoutMs) && options.timeoutMs > 0 ? options.timeoutMs : DEFAULT_TIMEOUT_MS;
  const cacheTtlMs = Number.isFinite(options.cacheTtlMs) && options.cacheTtlMs >= 0 ? options.cacheTtlMs : CACHE_TTL_MS;
  const requestsPerMinute = Number.isInteger(options.requestsPerMinute) && options.requestsPerMinute > 0
    ? options.requestsPerMinute : DEFAULT_REQUESTS_PER_MINUTE;
  const cache = new Map();
  const inFlight = new Map();
  let windowStartedAt = 0;
  let requestCount = 0;

  function status() {
    return {
      provider: "Crossref REST API",
      mode: "publisher-deposited scholarly metadata",
      apiKeyRequired: false,
      fullTextFetched: false,
      abstractsFetched: false,
      cacheTtlSeconds: Math.floor(cacheTtlMs / 1000),
      maxResults: MAX_ROWS,
      limitations: [
        "Search uses bibliographic metadata deposited by publishers and other Crossref members; records may be incomplete or corrected later.",
        "A result is a discovery lead, not verification that its claims are correct or that its methods are sound.",
        "DarkFinMo does not fetch abstracts, PDFs, or full-text articles in this feature.",
        "Open the publisher or DOI record and review the original work before citing a claim."
      ]
    };
  }

  async function requestCrossref(query, rows) {
    const url = new URL(CROSSREF_URL);
    url.searchParams.set("query", query);
    url.searchParams.set("rows", String(rows));
    url.searchParams.set("select", SELECT_FIELDS);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    let response;
    try {
      response = await fetchImpl(url.toString(), {
        method: "GET",
        headers: { accept: "application/json", "user-agent": USER_AGENT },
        signal: controller.signal
      });
    } catch (error) {
      if (controller.signal.aborted) {
        throw makeError("research_provider_timeout", "Crossref did not respond before the request timeout.", 503);
      }
      throw makeError("research_provider_unavailable", "Crossref could not be reached. Use the existing direct web-search links as a fallback.", 503);
    } finally {
      clearTimeout(timeout);
    }

    if (response?.status === 429) {
      throw makeError("research_provider_rate_limited", "Crossref is rate-limiting requests. Wait before searching again.", 429);
    }
    if (!response?.ok) {
      throw makeError("research_provider_unavailable", "Crossref returned an unavailable response. Try again later or use direct web search.", 503);
    }

    let payload;
    try {
      payload = await response.json();
    } catch {
      throw makeError("research_provider_invalid_response", "Crossref returned unreadable metadata.", 502);
    }
    if (!Array.isArray(payload?.message?.items)) {
      throw makeError("research_provider_invalid_response", "Crossref returned an unexpected metadata format.", 502);
    }
    return payload.message.items;
  }

  async function search(rawQuery, searchOptions = {}) {
    if (typeof rawQuery !== "string") {
      throw makeError("invalid_query", "Enter a scholarly search query.", 400);
    }
    const query = rawQuery.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
    if (query.length < 2) throw makeError("invalid_query", "Enter at least 2 characters to search.", 400);
    if (query.length > MAX_QUERY_LENGTH) {
      throw makeError("invalid_query", "Search query must be " + MAX_QUERY_LENGTH + " characters or fewer.", 400);
    }
    const rows = validateRows(searchOptions.rows);
    const key = query.toLowerCase() + "\n" + rows;
    const currentMs = now();
    const cached = cache.get(key);
    if (cached && currentMs - cached.cachedAt < cacheTtlMs) {
      return {
        ...cached.value,
        cache: { hit: true, ageSeconds: Math.max(0, Math.floor((currentMs - cached.cachedAt) / 1000)) }
      };
    }
    if (inFlight.has(key)) return inFlight.get(key);
    if (inFlight.size > 0) {
      throw makeError("research_busy", "Another scholarly search is still running. Try again in a moment.", 429);
    }
    if (currentMs - windowStartedAt >= RATE_WINDOW_MS || currentMs < windowStartedAt) {
      windowStartedAt = currentMs;
      requestCount = 0;
    }
    if (requestCount >= requestsPerMinute) {
      throw makeError("research_rate_limited", "The local scholarly-search safety limit was reached. Wait briefly or use direct web search.", 429);
    }
    requestCount += 1;

    const task = (async () => {
      const rawRows = await requestCrossref(query, rows);
      const retrievedAt = new Date(now()).toISOString();
      const results = normalizeRows(rawRows, retrievedAt, rows);
      const value = {
        query,
        status: "ok",
        provider: "Crossref",
        apiKeyRequired: false,
        resultCount: results.length,
        results,
        retrievedAt,
        publicationDateNote: "Publication dates are returned only when the provider supplies a valid date; otherwise the date is shown as not provided.",
        limitations: status().limitations,
        cache: { hit: false, ageSeconds: 0 }
      };
      cache.set(key, { cachedAt: now(), value });
      if (cache.size > 100) cache.delete(cache.keys().next().value);
      return value;
    })();
    inFlight.set(key, task);
    try {
      return await task;
    } finally {
      inFlight.delete(key);
    }
  }

  return Object.freeze({ search, status });
}
