import { Resolver as DnsResolver } from "node:dns/promises";
import { request as httpsRequest } from "node:https";
import { isIP } from "node:net";

const MAX_URL_LENGTH = 2048;
const MAX_PAGE_BYTES = 1_000_000;
const MAX_TEXT_CHARS = 18_000;
const TIMEOUT_MS = 7_000;
const MAX_REDIRECTS = 2;
const CACHE_TTL_MS = 10 * 60 * 1000;
const MAX_CALLS_PER_MINUTE = 12;

function makeError(code, message, statusCode = 503) {
  const error = new Error(message);
  error.code = code;
  error.statusCode = statusCode;
  return error;
}
function throwIfPageAborted(signal) {
  if (!signal?.aborted) return;
  const reason = signal.reason;
  throw reason instanceof Error
    ? reason
    : makeError("page_cancelled", "The public page recovery was cancelled by the requester.");
}

function awaitBoundedPageOperation(operationFactory, signal, timeoutMs, timeoutMessage) {
  throwIfPageAborted(signal);
  let cancelOperation = null;
  let timeout;
  let abortListener;
  const cancelPendingOperation = () => {
    if (typeof cancelOperation !== "function") return;
    const cancel = cancelOperation;
    cancelOperation = null;
    try { cancel(); } catch { /* A completed resolver may have nothing left to cancel. */ }
  };
  const pending = Promise.resolve().then(() => {
    throwIfPageAborted(signal);
    const operation = operationFactory();
    if (operation && typeof operation === "object"
      && operation.promise && typeof operation.cancel === "function") {
      cancelOperation = operation.cancel;
      return operation.promise;
    }
    return operation;
  });
  const blockers = [
    new Promise((_resolve, reject) => {
      timeout = setTimeout(() => {
        cancelPendingOperation();
        reject(makeError("page_timeout", timeoutMessage));
      }, timeoutMs);
    }),
  ];
  if (signal) {
    blockers.push(new Promise((_resolve, reject) => {
      abortListener = () => {
        cancelPendingOperation();
        reject(signal.reason instanceof Error
          ? signal.reason
          : makeError("page_cancelled", "The public page recovery was cancelled by the requester."));
      };
      signal.addEventListener("abort", abortListener, { once: true });
      if (signal.aborted) abortListener();
    }));
  }
  return Promise.race([pending, ...blockers]).finally(() => {
    clearTimeout(timeout);
    if (abortListener) signal.removeEventListener("abort", abortListener);
    cancelOperation = null;
  });
}

function ipv4Number(address) {
  const parts = address.split(".");
  if (parts.length !== 4 || parts.some((part) => !/^\d{1,3}$/.test(part) || Number(part) > 255)) return null;
  return parts.reduce((value, part) => ((value * 256) + Number(part)) >>> 0, 0);
}

function inCidr(address, network, bits) {
  const value = ipv4Number(address);
  const base = ipv4Number(network);
  if (value === null || base === null) return true;
  const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
  return (value & mask) === (base & mask);
}

function isPublicIpv4(address) {
  if (isIP(address) !== 4) return false;
  const blocked = [
    ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8],
    ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24],
    ["192.88.99.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24],
    ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4]
  ];
  return !blocked.some(([network, bits]) => inCidr(address, network, bits));
}

function validatePageUrl(raw) {
  if (typeof raw !== "string" || raw.length > MAX_URL_LENGTH) {
    throw makeError("invalid_page_url", "Choose a valid public HTTPS page URL.", 400);
  }
  let url;
  try { url = new URL(raw); } catch { throw makeError("invalid_page_url", "The source URL is not valid.", 400); }
  const host = url.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (url.protocol !== "https:" || (url.port && url.port !== "443")
    || !host || url.username || url.password || isIP(host)
    || host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local")
    || host.endsWith(".internal")) {
    throw makeError("unsafe_page_url", "Only public HTTPS websites on the standard secure port can be imported.", 400);
  }
  url.hash = "";
  return url;
}

function decodeEntities(value) {
  const named = {
    amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'", nbsp: " ",
    mdash: "—", ndash: "–", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“",
    hellip: "…", copy: "©", reg: "®", trade: "™", euro: "€", pound: "£"
  };
  return String(value ?? "").replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, entity) => {
    if (entity[0] === "#") {
      const hex = entity[1]?.toLowerCase() === "x";
      const number = Number.parseInt(entity.slice(hex ? 2 : 1), hex ? 16 : 10);
      if (!Number.isFinite(number) || number <= 0 || number > 0x10ffff) return " ";
      try { return String.fromCodePoint(number); } catch { return " "; }
    }
    return named[entity.toLowerCase()] ?? " ";
  });
}

function cleanInline(value, max = 600) {
  return decodeEntities(String(value ?? "").replace(/<[^>]*>/g, " "))
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

function readAttribute(tag, name) {
  const match = tag.match(new RegExp("\\b" + name + "\\s*=\\s*(?:\"([^\"]*)\"|'([^']*)'|([^\\s>]+))", "i"));
  return match ? decodeEntities(match[1] ?? match[2] ?? match[3] ?? "") : "";
}

function validPublishedDate(raw) {
  const value = String(raw ?? "").trim();
  if (!value || value.length > 80) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const date = new Date(value + "T00:00:00.000Z");
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value ? value : null;
  }
  if (!/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/i.test(value)) return null;
  const milliseconds = Date.parse(value);
  return Number.isFinite(milliseconds) ? new Date(milliseconds).toISOString() : null;
}

function extractMetadata(html, sourceUrl) {
  let title = "";
  const titleMatch = html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
  if (titleMatch) title = cleanInline(titleMatch[1], 240);
  let description = "";
  let openGraphTitle = "";
  let publishedAt = null;
  let canonicalUrl = "";
  let canonicalUrlDeclared = false;
  const publisherDeclaredAuthors = [];
  let publisherDeclaredName = null;
  const authorMetaKeys = new Set(["author", "article:author", "dc.creator", "citation_author"]);
  const publisherMetaKeys = new Set(["publisher", "dc.publisher", "og:site_name"]);
  for (const match of html.matchAll(/<meta\b[^>]*>/gi)) {
    const tag = match[0];
    const key = (readAttribute(tag, "property") || readAttribute(tag, "name") || readAttribute(tag, "itemprop")).toLowerCase();
    const value = readAttribute(tag, "content");
    if (!value) continue;
    if (key === "og:title" || key === "twitter:title") openGraphTitle ||= cleanInline(value, 240);
    if (key === "description" || key === "og:description" || key === "twitter:description") description ||= cleanInline(value, 900);
    if (!publishedAt && ["article:published_time", "datepublished", "date", "pubdate", "dc.date"].includes(key)) {
      publishedAt = validPublishedDate(value);
    }
    if (authorMetaKeys.has(key)) {
      const author = cleanInline(value, 180).replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 180);
      if (author && !publisherDeclaredAuthors.some(item => item.toLowerCase() === author.toLowerCase())
        && publisherDeclaredAuthors.length < 5) publisherDeclaredAuthors.push(author);
    }
    if (!publisherDeclaredName && publisherMetaKeys.has(key)) {
      publisherDeclaredName = cleanInline(value, 180)
        .replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 180) || null;
    }
  }
  const publisherAttributionStatus = publisherDeclaredAuthors.length || publisherDeclaredName
    ? "self_declared_unverified" : "not_reported";
  for (const match of html.matchAll(/<link\b[^>]*>/gi)) {
    const tag = match[0];
    if (readAttribute(tag, "rel").toLowerCase().split(/\s+/).includes("canonical")) {
      canonicalUrlDeclared = true;
      const href = readAttribute(tag, "href");
      try {
        const candidate = new URL(href, sourceUrl);
        if (candidate.protocol === "https:" && !candidate.username && !candidate.password) canonicalUrl = candidate.toString();
      } catch {}
    }
  }
  if (!publishedAt) {
    const timeMatch = html.match(/<time\b[^>]*datetime\s*=\s*(?:"([^"]+)"|'([^']+)')[^>]*>/i);
    if (timeMatch) publishedAt = validPublishedDate(timeMatch[1] ?? timeMatch[2]);
  }
  if (openGraphTitle) title = openGraphTitle;
  const headingMatches = [...html.matchAll(/<h([1-3])\b[^>]*>([\s\S]*?)<\/h\1>/gi)];
  const headings = [];
  for (const match of headingMatches) {
    const heading = cleanInline(match[2], 180);
    if (heading && !headings.includes(heading)) headings.push(heading);
    if (headings.length >= 20) break;
  }
  if (!title) title = headings[0] || new URL(sourceUrl).hostname;
  return {
    title, description, publishedAt,
    publisherDeclaredAuthors, publisherDeclaredName, publisherAttributionStatus,
    canonicalUrl: canonicalUrl || sourceUrl,
    canonicalUrlTarget: canonicalUrl || null,
    canonicalUrlDeclared,
    headings,
  };
}

export function extractReadablePage(html, sourceUrl, retrievedAt = new Date().toISOString()) {
  if (typeof html !== "string") throw makeError("invalid_page_content", "The source page did not return readable HTML.");
  const metadata = extractMetadata(html, sourceUrl);
  const withoutNoise = html
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|noscript|svg|nav|header|footer|aside|form|iframe|template|button|select|textarea|canvas|video|audio)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, " ")
    .replace(/<(br|\/p|p|\/div|div|\/section|section|\/article|article|\/main|main|\/li|li|\/h[1-6]|h[1-6]|\/tr|tr)\b[^>]*>/gi, "\n")
    .replace(/<[^>]*>/g, " ");
  const text = decodeEntities(withoutNoise)
    .replace(/[\t\r ]+/g, " ")
    .replace(/[ \t]*\n[ \t]*/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .join("\n")
    .slice(0, MAX_TEXT_CHARS);
  const paragraphs = text.split(/\n+/).map((item) => item.trim()).filter((item) => item.length >= 35);
  const wordCount = (text.match(/[\p{L}\p{N}]+(?:['’.-][\p{L}\p{N}]+)*/gu) || []).length;
  if (text.length < 120 || wordCount < 20) {
    throw makeError("page_text_unavailable", "The page returned too little readable text. It may require JavaScript, sign-in, a subscription, or a different format.", 422);
  }
  return {
    sourceUrl,
    finalUrl: sourceUrl,
    canonicalUrl: metadata.canonicalUrl,
    canonicalUrlTarget: metadata.canonicalUrlTarget,
    canonicalUrlDeclared: metadata.canonicalUrlDeclared,
    title: metadata.title,
    description: metadata.description,
    publishedAt: metadata.publishedAt,
    publisherDeclaredAuthors: metadata.publisherDeclaredAuthors,
    publisherDeclaredName: metadata.publisherDeclaredName,
    publisherAttributionStatus: metadata.publisherAttributionStatus,
    headings: metadata.headings,
    text,
    wordCount,
    paragraphCount: paragraphs.length,
    paragraphs: paragraphs.slice(0, 8).map((item) => item.slice(0, 900)),
    retrievedAt,
    contentType: "text/html",
    status: "extracted_unverified_public_page",
    apiKeyRequired: false,
    limitation: "Text was extracted from a public HTML page. It is unverified source content, not a confirmed fact or licensed full-text archive."
  };
}

async function requestPinnedHttps(url, address, options = {}) {
  const timeoutMs = options.timeoutMs || TIMEOUT_MS;
  const maxBytes = options.maxBytes || MAX_PAGE_BYTES;
  const signal = options.signal;
  throwIfPageAborted(signal);
  return new Promise((resolve, reject) => {
    let settled = false;
    let request;
    let abortListener;
    const finish = (fn, value) => {
      if (settled) return;
      settled = true;
      if (abortListener) signal.removeEventListener("abort", abortListener);
      fn(value);
    };
    const abortRequest = () => {
      const reason = signal?.reason instanceof Error
        ? signal.reason
        : makeError("page_cancelled", "The public page recovery was cancelled by the requester.");
      if (request && !request.destroyed) request.destroy(reason);
      finish(reject, reason);
    };
    try {
      request = httpsRequest(url, {
        method: "GET",
        servername: url.hostname,
        lookup: (_hostname, lookupOptions, callback) => {
          if (lookupOptions?.all) callback(null, [{ address, family: 4 }]);
          else callback(null, address, 4);
        },
        headers: {
          accept: "text/html,application/xhtml+xml,text/plain;q=0.8",
          "accept-encoding": "identity",
          "user-agent": "DarkFinMoPublicPageReader/1.0 (+https://darkfinmo-preview.onrender.com)"
        }
      }, (response) => {
        const headers = response.headers || {};
        const statusCode = Number(response.statusCode || 0);
        const location = String(headers.location || "");
        if (statusCode >= 300 && statusCode < 400 && location) {
          response.resume();
          finish(resolve, { statusCode, location, headers, body: "" });
          return;
        }
        const contentType = String(headers["content-type"] || "").toLowerCase();
        const declared = Number(headers["content-length"] || 0);
        if (declared > maxBytes) {
          response.destroy();
          request.destroy();
          finish(reject, makeError("page_too_large", "The source page is larger than the allowed 1 MB limit.", 413));
          return;
        }
        if (statusCode !== 200) {
          response.resume();
          finish(resolve, { statusCode, headers, contentType, body: "" });
          return;
        }
        if (!(contentType.includes("text/html") || contentType.includes("application/xhtml+xml") || contentType.startsWith("text/plain"))) {
          response.resume();
          finish(resolve, { statusCode: 415, headers, contentType, body: "" });
          return;
        }
        const chunks = [];
        let bytes = 0;
        response.on("data", (chunk) => {
          if (settled) return;
          bytes += chunk.length;
          if (bytes > maxBytes) {
            response.destroy();
            request.destroy();
            finish(reject, makeError("page_too_large", "The source page is larger than the allowed 1 MB limit.", 413));
            return;
          }
          chunks.push(Buffer.from(chunk));
        });
        response.on("end", () => finish(resolve, {
          statusCode,
          headers,
          contentType,
          body: Buffer.concat(chunks).toString("utf8")
        }));
        response.on("error", (error) => finish(reject, error));
      });
      request.setTimeout(timeoutMs, () => {
        request.destroy(makeError("page_timeout", "The source page took too long to respond."));
      });
      request.on("error", (error) => finish(reject, error));
      if (signal) {
        abortListener = abortRequest;
        signal.addEventListener("abort", abortListener, { once: true });
        if (signal.aborted) abortRequest();
      }
      if (!settled) request.end();
    } catch (error) {
      finish(reject, error);
    }
  });
}

export function createResearchPageService(options = {}) {
  const lookupAll = options.lookupAll || null;
  const createDnsResolver = options.createDnsResolver || (() => new DnsResolver());
  const requestImpl = options.requestImpl || requestPinnedHttps;
  const now = options.now || (() => Date.now());
  const timeoutMs = Number.isFinite(options.timeoutMs) && options.timeoutMs > 0 ? options.timeoutMs : TIMEOUT_MS;
  const cacheTtlMs = Number.isFinite(options.cacheTtlMs) && options.cacheTtlMs >= 0 ? options.cacheTtlMs : CACHE_TTL_MS;
  const cache = new Map();
  let windowStartedAt = 0;
  let callsInWindow = 0;

  async function resolvePublicAddress(host, signal) {
    let records;
    try {
      records = await awaitBoundedPageOperation(
        () => {
          if (lookupAll) return lookupAll(host);
          const resolver = createDnsResolver();
          return {
            promise: resolver.resolve4(host).then((addresses) =>
              addresses.map((address) => ({ address, family: 4 })),
            ),
            cancel: () => resolver.cancel(),
          };
        },
        signal,
        timeoutMs,
        "The source website hostname lookup took too long.",
      );
    } catch (error) {
      throwIfPageAborted(signal);
      if (error?.code === "page_timeout") throw error;
      throw makeError("page_host_unavailable", "The public website hostname could not be resolved.");
    }
    const ipv4 = (Array.isArray(records) ? records : [records]).filter((record) => record && (record.family === 4 || isIP(record.address) === 4));
    if (!ipv4.length) throw makeError("page_host_unavailable", "This website has no usable public IPv4 address from this server.");
    if (ipv4.some((record) => !isPublicIpv4(record.address))) {
      throw makeError("unsafe_page_destination", "The source resolves to a private, local, reserved or otherwise non-public network address.", 400);
    }
    return ipv4[0].address;
  }

  function status() {
    return {
      mode: "public_https_html_extraction",
      apiKeyRequired: false,
      paidProviderRequired: false,
      maximumPageBytes: MAX_PAGE_BYTES,
      maximumTextCharacters: MAX_TEXT_CHARS,
      maximumRedirects: MAX_REDIRECTS,
      localSave: "browser_indexeddb_only",
      limitation: "Public HTML pages only. Login, CAPTCHA, paywall, JavaScript-only content and unsupported file downloads are not bypassed."
    };
  }

  async function retrieve(rawUrl, retrieveOptions = {}) {
    const requestSignal = retrieveOptions?.signal;
    if (requestSignal && (typeof requestSignal.addEventListener !== "function"
      || typeof requestSignal.removeEventListener !== "function"
      || typeof requestSignal.aborted !== "boolean")) {
      throw makeError("invalid_signal", "The public page-recovery cancellation signal is invalid.", 400);
    }
    throwIfPageAborted(requestSignal);
    let currentUrl = validatePageUrl(rawUrl);
    const cacheKey = currentUrl.toString();
    const currentMs = now();
    const cached = cache.get(cacheKey);
    if (cached && currentMs - cached.cachedAt < cacheTtlMs) {
      throwIfPageAborted(requestSignal);
      return { ...cached.value, cache: { hit: true, ageSeconds: Math.floor((currentMs - cached.cachedAt) / 1000) } };
    }
    if (currentMs - windowStartedAt >= 60_000 || currentMs < windowStartedAt) {
      windowStartedAt = currentMs;
      callsInWindow = 0;
    }
    if (callsInWindow >= MAX_CALLS_PER_MINUTE) {
      throw makeError("page_rate_limited", "The free public-page reader reached its short-window limit. Wait briefly before importing another page.", 429);
    }
    callsInWindow += 1;

    const visited = new Set();
    let response;
    for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
      throwIfPageAborted(requestSignal);
      if (visited.has(currentUrl.toString())) throw makeError("page_redirect_loop", "The source page returned a redirect loop.");
      visited.add(currentUrl.toString());
      let address;
      try {
        address = await resolvePublicAddress(currentUrl.hostname, requestSignal);
      } catch (error) {
        throwIfPageAborted(requestSignal);
        throw error;
      }
      throwIfPageAborted(requestSignal);
      try {
        response = await requestImpl(currentUrl, address, { timeoutMs, maxBytes: MAX_PAGE_BYTES, signal: requestSignal });
      } catch (error) {
        throwIfPageAborted(requestSignal);
        if (error?.code === "page_too_large" || error?.code === "page_timeout") throw error;
        throw makeError("page_fetch_failed", "The public page could not be downloaded from this server.");
      }
      if (response.statusCode >= 300 && response.statusCode < 400 && response.location) {
        if (hop >= MAX_REDIRECTS) throw makeError("page_redirect_limit", "The source page redirected too many times.");
        let redirected;
        try { redirected = new URL(response.location, currentUrl); } catch { throw makeError("page_redirect_invalid", "The source page returned an invalid redirect."); }
        currentUrl = validatePageUrl(redirected.toString());
        continue;
      }
      break;
    }
    throwIfPageAborted(requestSignal);
    if (!response || response.statusCode !== 200) {
      if (response?.statusCode === 415) throw makeError("unsupported_page_type", "Only public HTML and plain-text pages can be imported.", 415);
      throw makeError("page_fetch_failed", "The public page returned an unavailable response. Sign-in and paywall pages are not bypassed.");
    }
    const responseContentType = String(response.contentType || response.headers?.["content-type"] || "").toLowerCase();
    if (!(responseContentType.includes("text/html") || responseContentType.includes("application/xhtml+xml") || responseContentType.startsWith("text/plain"))) {
      throw makeError("unsupported_page_type", "Only public HTML and plain-text pages can be imported.", 415);
    }
    throwIfPageAborted(requestSignal);
    const retrievedAt = new Date(now()).toISOString();
    const page = extractReadablePage(response.body, currentUrl.toString(), retrievedAt);
    page.sourceUrl = cacheKey;
    page.finalUrl = currentUrl.toString();
    page.canonicalUrl = page.canonicalUrl || currentUrl.toString();
    page.contentType = response.contentType || "text/html";
    const value = { ...page, cache: { hit: false, ageSeconds: 0 } };
    throwIfPageAborted(requestSignal);
    cache.set(cacheKey, { cachedAt: now(), value });
    if (cache.size > 50) cache.delete(cache.keys().next().value);
    return value;
  }

  return Object.freeze({ retrieve, status });
}
