const PAGE_READER_ENDPOINT = "/api/v1/research/page";
const MAX_PAGE_TEXT_CHARS = 18_000;
const MAX_DESCRIPTION_CHARS = 900;
const PAGE_READER_TIMEOUT_MS = 9_000;

function safePublicHttpsUrl(raw) {
  if (typeof raw !== "string" || raw.length > 2_048) return null;
  try {
    const url = new URL(raw);
    const host = url.hostname.toLowerCase().replace(/\.$/, "");
    if (url.protocol !== "https:" || !host || url.username || url.password
      || (url.port && url.port !== "443")
      || host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local")
      || host.endsWith(".internal") || host.startsWith("[") || /^\d+(?:\.\d+){3}$/.test(host)) return null;
    url.hash = "";
    return url.toString();
  } catch {
    return null;
  }
}

function validUtcTimestamp(value) {
  return typeof value === "string" && value.endsWith("Z") && Number.isFinite(Date.parse(value))
    ? new Date(value).toISOString() : null;
}

function cleanText(value, maximum) {
  if (typeof value !== "string") return "";
  return value.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, maximum);
}

function unavailable(reason) {
  return { outcome: "unavailable", reason };
}

/**
 * Use only DarkFinMo's fixed same-origin public-page reader route.
 * This helper never fetches a search result URL directly; the server-side
 * reader enforces HTTPS, public DNS, redirect, size, timeout and page-type rules.
 * Captured text remains unverified source content.
 */
export async function capturePublicResearchPage(rawUrl, fetchImpl = globalThis.fetch) {
  const sourceUrl = safePublicHttpsUrl(rawUrl);
  if (!sourceUrl) return unavailable("invalid_public_https_url");
  if (typeof fetchImpl !== "function") return unavailable("same_origin_page_reader_unavailable");

  const controller = typeof AbortController === "function" ? new AbortController() : null;
  const timeout = controller
    ? setTimeout(() => controller.abort(), PAGE_READER_TIMEOUT_MS)
    : null;
  try {
    const response = await fetchImpl(PAGE_READER_ENDPOINT, {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      redirect: "error",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({ url: sourceUrl }),
      ...(controller ? { signal: controller.signal } : {}),
    });
    let payload;
    try {
      payload = await response.json();
    } catch {
      return unavailable("invalid_page_reader_response");
    }
    if (!response || response.ok !== true) {
      const code = typeof payload?.error === "string" && /^[a-z0-9_-]{1,64}$/.test(payload.error)
        ? payload.error : "";
      return unavailable(code || "public_page_unavailable");
    }
    if (!payload || typeof payload !== "object" || Array.isArray(payload)
      || payload.status !== "extracted_unverified_public_page") {
      return unavailable("invalid_page_reader_response");
    }

    const capturedSourceUrl = safePublicHttpsUrl(payload.sourceUrl);
    const finalUrl = safePublicHttpsUrl(payload.finalUrl);
    const canonicalUrl = safePublicHttpsUrl(payload.canonicalUrl);
    const retrievedAt = validUtcTimestamp(payload.retrievedAt);
    const text = typeof payload.text === "string" ? payload.text.trim().slice(0, MAX_PAGE_TEXT_CHARS) : "";
    const title = cleanText(payload.title, 220);
    if (capturedSourceUrl !== sourceUrl || !finalUrl || !canonicalUrl || !retrievedAt
      || !title || text.length < 120) {
      return unavailable("invalid_page_capture_metadata");
    }
    const publishedAt = typeof payload.publishedAt === "string" && payload.publishedAt.trim().length <= 80
      ? payload.publishedAt.trim() : null;
    const publisherDeclaredAuthors = [];
    const seenAuthors = new Set();
    const authorCandidates = Array.isArray(payload.publisherDeclaredAuthors)
      ? payload.publisherDeclaredAuthors.slice(0, 20) : [];
    for (const candidate of authorCandidates) {
      const author = cleanText(candidate, 180);
      const key = author.toLowerCase();
      if (author && !seenAuthors.has(key) && publisherDeclaredAuthors.length < 5) {
        seenAuthors.add(key);
        publisherDeclaredAuthors.push(author);
      }
    }
    const publisherDeclaredName = cleanText(payload.publisherDeclaredName, 180) || null;
    const publisherAttributionStatus = publisherDeclaredAuthors.length || publisherDeclaredName
      ? "self_declared_unverified" : "not_reported";

    return {
      outcome: "captured",
      page: {
        sourceUrl,
        finalUrl,
        canonicalUrl,
        title,
        description: cleanText(payload.description, MAX_DESCRIPTION_CHARS),
        publishedAt,
        publisherDeclaredAuthors,
        publisherDeclaredName,
        publisherAttributionStatus,
        text,
        wordCount: Number.isFinite(payload.wordCount) ? Math.max(0, Math.floor(payload.wordCount)) : 0,
        contentType: cleanText(payload.contentType, 100) || "text/html",
        retrievedAt,
        status: "extracted_unverified_public_page",
        limitation: cleanText(payload.limitation, 500)
          || "Public page text was retrieved but remains unverified source content.",
      },
    };
  } catch (error) {
    return unavailable(error?.name === "AbortError" ? "page_reader_timeout" : "page_reader_unavailable");
  } finally {
    if (timeout !== null) clearTimeout(timeout);
  }
}
