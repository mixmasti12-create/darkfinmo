import { runWithTimeout } from "./async-operation-timeout.mjs";
import { sha256EntityCoreSourceText } from "./entity-core-source-hash.mjs";
import { sanitizeEntityCoreCapturedPageExcerpt } from "./entity-core-quant-source-candidates.mjs";

export const MAX_ENTITY_CORE_RESEARCH_PAGE_FETCHES = 2;
const PAGE_TIMEOUT_MS = 15_000;

function createForwardedResearchAbortController(parentSignal) {
  const controller = new AbortController();
  const abortFromParent = () => controller.abort(
    parentSignal?.reason ?? new Error("Parent task cancelled public research."),
  );
  if (parentSignal?.aborted) abortFromParent();
  else parentSignal?.addEventListener("abort", abortFromParent, { once: true });
  return {
    controller,
    cleanup: () => parentSignal?.removeEventListener("abort", abortFromParent),
  };
}

/**
 * Read at most two independent public pages concurrently. Dependencies that
 * touch the network or validate URLs are injectable so the exact production
 * orchestration can be exercised without external services.
 */
export async function retrieveEntityCorePublicResearchPages(sources, parentSignal, options = {}) {
  if (!Array.isArray(sources)) throw new TypeError("Public research sources must be an array.");
  if (sources.length === 0) {
    return { sources: [], warning: "No usable public source results were returned.", analysis: null };
  }

  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const safePublicUrl = options.safePublicUrl;
  const timeoutMs = options.timeoutMs ?? PAGE_TIMEOUT_MS;
  if (typeof fetchImpl !== "function") throw new TypeError("A public research page fetch function is required.");
  if (typeof safePublicUrl !== "function") throw new TypeError("A public URL validator is required.");
  if (!Number.isFinite(timeoutMs) || timeoutMs < 1) {
    throw new RangeError("The public page timeout must be a positive finite number.");
  }

  const pageWarnings = (await Promise.all(
    sources.slice(0, MAX_ENTITY_CORE_RESEARCH_PAGE_FETCHES).map(async (source) => {
      const linkedAbort = createForwardedResearchAbortController(parentSignal);
      try {
        const { pageResponse, pageBody } = await runWithTimeout(async () => {
          const pageResponse = await fetchImpl("/api/v1/research/page", {
            method: "POST",
            headers: { Accept: "application/json", "Content-Type": "application/json" },
            cache: "no-store",
            body: JSON.stringify({ url: source.url }),
            signal: linkedAbort.controller.signal,
          });
          const pageBody = await pageResponse.json().catch((caught) => {
            if (parentSignal?.aborted) throw parentSignal.reason ?? caught;
            return null;
          });
          return { pageResponse, pageBody };
        }, {
          timeoutMs,
          errorMessage: "Public source page retrieval timed out after "
            + (timeoutMs >= 1_000 ? timeoutMs / 1_000 + " seconds." : timeoutMs + " ms."),
          onTimeout: () => linkedAbort.controller.abort(),
        });

        if (parentSignal?.aborted) {
          throw parentSignal.reason ?? new Error("Parent task cancelled public research.");
        }
        if (!pageResponse.ok || !pageBody || typeof pageBody !== "object" || Array.isArray(pageBody)) {
          const failure = pageBody && typeof pageBody === "object" && !Array.isArray(pageBody)
            ? pageBody.message
            : null;
          return source.title + ": " + (typeof failure === "string"
            ? failure.slice(0, 140)
            : "Public page retrieval was unavailable.");
        }

        const page = pageBody;
        const pageText = typeof page.text === "string" ? page.text.trim() : "";
        const pageRetrievedAt = typeof page.retrievedAt === "string" && Number.isFinite(Date.parse(page.retrievedAt))
          ? new Date(page.retrievedAt).toISOString()
          : null;
        if (!pageText || !pageRetrievedAt) {
          return source.title + ": the reader returned no bounded text or retrieval timestamp.";
        }

        const pageFinalUrl = typeof page.finalUrl === "string" ? safePublicUrl(page.finalUrl) : null;
        if (page.finalUrl !== undefined && page.finalUrl !== null && !pageFinalUrl) {
          return source.title + ": the page reader returned an invalid final URL.";
        }
        const canonicalUrlDeclared = page.canonicalUrlDeclared === true;
        const canonicalUrlValue = Object.prototype.hasOwnProperty.call(page, "canonicalUrlTarget")
          ? page.canonicalUrlTarget
          : page.canonicalUrl;
        const pageCanonicalUrl = canonicalUrlDeclared && typeof canonicalUrlValue === "string"
          ? safePublicUrl(canonicalUrlValue)
          : null;

        source.pageTitle = typeof page.title === "string" ? page.title.slice(0, 220) : source.title;
        source.pagePublishedAt = typeof page.publishedAt === "string" ? page.publishedAt.slice(0, 100) : null;
        source.pageRetrievedAt = pageRetrievedAt;
        source.pageFinalUrl = pageFinalUrl;
        source.pageFinalUrlStatus = pageFinalUrl ? "reported_unverified" : "not_reported";
        source.pageCanonicalUrl = pageCanonicalUrl;
        source.pageCanonicalUrlStatus = !canonicalUrlDeclared
          ? "not_reported"
          : pageCanonicalUrl ? "declared_unverified" : "declared_unusable";
        const pageExcerpt = sanitizeEntityCoreCapturedPageExcerpt(pageText);
        source.pageExcerpt = pageExcerpt;
        source.pageExcerptSha256 = await sha256EntityCoreSourceText(pageExcerpt);
        if (parentSignal?.aborted) {
          throw parentSignal.reason ?? new Error("Parent task cancelled public research.");
        }
        source.pageStatus = "retrieved-unverified";
        return null;
      } catch (caught) {
        if (parentSignal?.aborted) throw parentSignal.reason ?? caught;
        return source.title + ": " + (caught instanceof Error
          ? caught.message.slice(0, 140)
          : "Public page retrieval failed.");
      } finally {
        linkedAbort.cleanup();
      }
    }),
  )).filter((warning) => typeof warning === "string");

  const retrievedCount = sources.filter((source) => source.pageStatus === "retrieved-unverified").length;
  const warningParts = pageWarnings.slice(0, 2);
  const unattemptedCount = Math.max(0, sources.length - MAX_ENTITY_CORE_RESEARCH_PAGE_FETCHES);
  if (unattemptedCount > 0) {
    warningParts.push(unattemptedCount + " additional public source result(s) were not opened; their content remains search snippets only.");
  }
  return {
    sources,
    warning: warningParts.length
      ? "Retrieved " + retrievedCount + " of up to "
        + Math.min(sources.length, MAX_ENTITY_CORE_RESEARCH_PAGE_FETCHES)
        + " public page(s). Remaining results are search snippets only. " + warningParts.join(" ")
      : null,
    analysis: null,
  };
}
