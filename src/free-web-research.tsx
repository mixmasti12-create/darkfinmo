import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { runWithTimeout } from "./async-operation-timeout.mjs";
import { inspectEntityCoreExternalResearchQuery } from "./entity-core-external-query-safety.mjs";
import {
  listRecoveredResearchPages,
  removeRecoveredResearchPage,
  saveRecoveredResearchPage,
  type RecoveredResearchPage,
} from "./research-page-store";
import "./free-web-research.css";

type FreeSearchResult = {
  title: string;
  url: string;
  snippet: string;
  engine: string;
  publishedDate: string | null;
  publicationDateStatus: "available" | "not_provided" | "invalid_or_unsupported";
  retrievedAt: string;
};
type FreeSearchResponse = {
  query: string;
  provider: string;
  searchNode: string;
  retrievedAt: string;
  resultCount: number;
  results: FreeSearchResult[];
  cache: { hit: boolean; ageSeconds: number };
  warning: string;
  newsOnlyFallback?: boolean;
};
type RecoveredResponse = RecoveredResearchPage & {
  cache?: { hit: boolean; ageSeconds: number };
};
type ActiveResearchRequest = {
  controller: AbortController;
  cancelledByOwner: boolean;
};
type LocalAnalysis = {
  wordCount: number;
  paragraphCount: number;
  topTerms: Array<{ term: string; count: number }>;
  notablePassages: string[];
};

const STOP_WORDS = new Set([
  "about", "after", "again", "against", "also", "among", "and", "are", "because", "been",
  "before", "being", "between", "both", "but", "can", "could", "does", "each", "for",
  "from", "further", "had", "has", "have", "here", "how", "into", "its", "just", "may",
  "more", "most", "not", "one", "only", "other", "our", "out", "over", "same", "should",
  "some", "such", "than", "that", "the", "their", "them", "then", "there", "these",
  "they", "this", "those", "through", "under", "until", "upon", "use", "used", "using",
  "was", "were", "what", "when", "where", "which", "while", "who", "will", "with",
  "within", "would", "you", "your", "all", "any", "its", "per", "via", "also", "new"
]);

function localAnalyze(page: RecoveredResearchPage): LocalAnalysis {
  const text = (page.text ?? "").slice(0, 18_000);
  const tokens = text.toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}'’-]{2,}/gu) ?? [];
  const counts = new Map<string, number>();
  for (const token of tokens) {
    const term = token.replace(/^['’-]+|['’-]+$/g, "");
    if (!term || STOP_WORDS.has(term) || /^\d+$/.test(term)) continue;
    counts.set(term, (counts.get(term) ?? 0) + 1);
  }
  const topTerms = [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 10)
    .map(([term, count]) => ({ term, count }));
  const sentences = text
    .replace(/\n+/g, " ")
    .split(/(?<=[.!?])\s+/)
    .map((sentence) => sentence.trim())
    .filter((sentence) => sentence.length >= 55 && sentence.length <= 420);
  const scored = sentences.map((sentence, index) => {
    const normalized = sentence.toLowerCase();
    const keywordScore = topTerms.reduce((sum, item) => sum + (normalized.includes(item.term) ? item.count : 0), 0);
    const numericSignal = /\b\d+(?:\.\d+)?%?\b/.test(sentence) ? 1 : 0;
    const evidenceLanguage = /\b(found|shows|showed|reported|observed|results?|evidence|increase|decrease|risk|limit|limitation|conclude|conclusion|measured|estimate|compared)\b/i.test(sentence) ? 2 : 0;
    return { sentence, index, score: keywordScore + numericSignal + evidenceLanguage };
  });
  const notablePassages = scored
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .slice(0, 3)
    .sort((a, b) => a.index - b.index)
    .map((item) => item.sentence);
  return {
    wordCount: tokens.length,
    paragraphCount: page.paragraphCount,
    topTerms,
    notablePassages,
  };
}

function displayDate(value: string | null | undefined) {
  if (!value) return "Date not supplied by source";
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? new Date(timestamp).toLocaleString() : "Date not supplied by source";
}

function downloadJson(fileName: string, payload: unknown) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: "application/json;charset=utf-8" }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function FreeWebResearch() {
  const [query, setQuery] = useState("");
  const [timeRange, setTimeRange] = useState("");
  const [manualUrl, setManualUrl] = useState("");
  const [results, setResults] = useState<FreeSearchResult[]>([]);
  const [searchNode, setSearchNode] = useState("");
  const [searchedAt, setSearchedAt] = useState("");
  const [searchCacheHit, setSearchCacheHit] = useState(false);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchError, setSearchError] = useState("");
  const [searchNotice, setSearchNotice] = useState("Search free public HTML sources first, with Google News RSS as a news-only fallback. No paid search provider is used.");
  const [importingUrl, setImportingUrl] = useState("");
  const [importError, setImportError] = useState("");
  const [importNotice, setImportNotice] = useState("");
  const [activePage, setActivePage] = useState<RecoveredResponse | null>(null);
  const [savedPages, setSavedPages] = useState<RecoveredResearchPage[]>([]);
  const [savedLoading, setSavedLoading] = useState(false);
  const [saveBusy, setSaveBusy] = useState(false);
  const [saveNotice, setSaveNotice] = useState("");
  const [savedError, setSavedError] = useState("");
  const searchRequestRef = useRef<ActiveResearchRequest | null>(null);
  const importRequestRef = useRef<ActiveResearchRequest | null>(null);

  const analysis = useMemo(() => activePage ? localAnalyze(activePage) : null, [activePage]);

  useEffect(() => {
    let mounted = true;
    setSavedLoading(true);
    void listRecoveredResearchPages(25).then((records) => {
      if (mounted) setSavedPages(records);
    }).catch((error) => {
      if (mounted) setSavedError(error instanceof Error ? error.message : "Local saved pages could not be loaded.");
    }).finally(() => {
      if (mounted) setSavedLoading(false);
    });
    return () => {
      mounted = false;
      const searchRequest = searchRequestRef.current;
      const importRequest = importRequestRef.current;
      searchRequestRef.current = null;
      importRequestRef.current = null;
      searchRequest?.controller.abort();
      importRequest?.controller.abort();
    };
  }, []);

  function stopSearch() {
    const request = searchRequestRef.current;
    if (request) {
      request.cancelledByOwner = true;
    }
    // Update the UI before aborting. Keep the request reference until its own
    // catch/finally path settles so cleanup can retire the matching request.
    setSearchError("");
    setSearchNotice("Search stopped. No partial results were added.");
    setSearchLoading(false);
    if (request && !request.controller.signal.aborted) request.controller.abort();
  }

  function stopPageRecovery() {
    const request = importRequestRef.current;
    if (request) {
      request.cancelledByOwner = true;
    }
    setImportError("");
    setImportNotice("Page recovery stopped. No page content was saved.");
    setImportingUrl("");
    if (request && !request.controller.signal.aborted) request.controller.abort();
  }

  async function runSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const cleanQuery = query.trim();
    if (cleanQuery.length < 2) {
      setSearchError("Enter at least two characters to search.");
      return;
    }
    if (cleanQuery.length > 220) {
      setSearchError("Search terms must be 220 characters or fewer.");
      return;
    }
    const request: ActiveResearchRequest = { controller: new AbortController(), cancelledByOwner: false };
    searchRequestRef.current?.controller.abort();
    searchRequestRef.current = request;
    setSearchLoading(true);
    setSearchError("");
    setResults([]);
    setSearchNotice("Searching free public sources…");
    setSearchNode("");
    setSearchedAt("");
    try {
      const { response, body } = await runWithTimeout(async () => {
        const response = await fetch("/api/v1/research/search", {
          method: "POST",
          cache: "no-store",
          headers: { "content-type": "application/json", accept: "application/json" },
          body: JSON.stringify({ query: cleanQuery, timeRange }),
          signal: request.controller.signal,
        });
        const body = await response.json() as Partial<FreeSearchResponse> & { message?: string };
        return { response, body };
      }, {
        timeoutMs: 25_000,
        errorMessage: "Public web search timed out after 25 seconds. Retry or use one of the direct search engines below.",
        onTimeout: () => request.controller.abort(),
      });
      if (!response.ok) throw new Error(body.message || "Free public HTML search is unavailable.");
      if (!Array.isArray(body.results) || typeof body.retrievedAt !== "string") {
        throw new Error("The HTML search response did not match the expected result format.");
      }
      // A superseded or owner-cancelled fetch may still resolve successfully.
      // It must not write into the current search UI.
      if (searchRequestRef.current !== request || request.cancelledByOwner) return;
      setResults(body.results);
      setSearchNode(body.searchNode || body.provider || "Free HTML search");
      setSearchedAt(body.retrievedAt);
      setSearchCacheHit(body.cache?.hit === true);
      const resultNotice = body.newsOnlyFallback
        ? body.results.length
          ? "General web search returned no usable pages. These are news-only Google News RSS stories, not general web pages or market prices."
          : "No usable general web pages or news-only Google News RSS stories were returned. Try a different query or use a direct search engine."
        : body.results.length
          ? "Found " + body.results.length + " result(s). Choose a public page to bring its readable text into DarkFinMo."
          : "No results were returned. Try a different query or open a search engine directly below.";
      const providerWarning = typeof body.warning === "string" ? body.warning.trim() : "";
      setSearchNotice(body.newsOnlyFallback && body.results.length === 0
        ? providerWarning || resultNotice
        : [resultNotice, providerWarning].filter(Boolean).join(" "));
    } catch (error) {
      if (searchRequestRef.current === request) {
        if (request.cancelledByOwner) {
          setSearchError("");
          setSearchNotice("Search stopped. No partial results were added.");
        } else {
          setSearchError(error instanceof Error ? error.message : "Free search could not be completed.");
          setSearchNotice("Search could not complete. No result was invented.");
        }
      }
    } finally {
      if (searchRequestRef.current === request) {
        searchRequestRef.current = null;
        setSearchLoading(false);
      }
    }
  }

  async function importPage(item: FreeSearchResult) {
    const previousRequest = importRequestRef.current;
    if (previousRequest && !previousRequest.cancelledByOwner) return;
    if (previousRequest && !previousRequest.controller.signal.aborted) previousRequest.controller.abort();
    setImportingUrl(item.url);
    setImportError("");
    setImportNotice("Opening the selected public page and extracting readable text…");
    setActivePage(null);
    const request: ActiveResearchRequest = { controller: new AbortController(), cancelledByOwner: false };
    importRequestRef.current = request;
    try {
      const { response, body } = await runWithTimeout(async () => {
        const response = await fetch("/api/v1/research/page", {
          method: "POST",
          cache: "no-store",
          headers: { "content-type": "application/json", accept: "application/json" },
          body: JSON.stringify({ url: item.url }),
          signal: request.controller.signal,
        });
        const body = await response.json() as Partial<RecoveredResponse> & { message?: string };
        return { response, body };
      }, {
        timeoutMs: 30_000,
        errorMessage: "Public page recovery timed out after 30 seconds. Check the link and retry.",
        onTimeout: () => request.controller.abort(),
      });
      if (!response.ok) throw new Error(body.message || "The selected page could not be recovered.");
      if (body.status !== "extracted_unverified_public_page" || typeof body.text !== "string" || typeof body.retrievedAt !== "string") {
        throw new Error("The page reader returned no verified extraction record.");
      }
      // A superseded or owner-cancelled import must not publish recovered content.
      if (importRequestRef.current !== request || request.cancelledByOwner) return;
      const page = body as RecoveredResponse;
      setActivePage(page);
      setImportNotice("Public page text returned to DarkFinMo. Run the local analysis below or save a copy on this device.");
    } catch (error) {
      if (importRequestRef.current === request) {
        if (request.cancelledByOwner) {
          setImportError("");
          setImportNotice("Page recovery stopped. No page content was saved.");
        } else {
          setImportError(error instanceof Error ? error.message : "The public page could not be imported.");
          setImportNotice("The page was not imported. Login, paywall, CAPTCHA and JavaScript-only pages are not bypassed.");
        }
      }
    } finally {
      if (importRequestRef.current === request) {
        importRequestRef.current = null;
        setImportingUrl("");
      }
    }
  }

  async function importManualUrl(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    let parsed: URL;
    try {
      parsed = new URL(manualUrl.trim());
    } catch {
      setImportError("Paste a complete public HTTPS page URL.");
      return;
    }
    if (parsed.protocol !== "https:" || !parsed.hostname) {
      setImportError("Only public HTTPS page URLs can be imported.");
      return;
    }
    const item: FreeSearchResult = {
      title: parsed.hostname,
      url: parsed.toString(),
      snippet: "User-supplied page link",
      engine: "Manual public URL",
      publishedDate: null,
      publicationDateStatus: "not_provided",
      retrievedAt: new Date().toISOString(),
    };
    await importPage(item);
  }

  async function savePage() {
    if (!activePage || saveBusy) return;
    setSaveBusy(true);
    setSaveNotice("Saving page text to this browser…");
    setSavedError("");
    try {
      const saved = await saveRecoveredResearchPage(activePage);
      setSavedPages((current) => [saved, ...current.filter((item) => item.sourceUrl !== saved.sourceUrl)].slice(0, 25));
      setSaveNotice("Saved locally on this device. This page is not uploaded to an account or synced to another device.");
    } catch (error) {
      setSavedError(error instanceof Error ? error.message : "The page could not be saved locally.");
      setSaveNotice("");
    } finally {
      setSaveBusy(false);
    }
  }

  async function loadSavedPage(page: RecoveredResearchPage) {
    setImportError("");
    setImportNotice("Loaded an earlier page capture from this browser.");
    setActivePage({ ...page });
  }

  async function removeSavedPage(page: RecoveredResearchPage) {
    try {
      await removeRecoveredResearchPage(page.sourceUrl);
      setSavedPages((current) => current.filter((item) => item.sourceUrl !== page.sourceUrl));
      setSaveNotice("Saved page removed from this browser.");
    } catch (error) {
      setSavedError(error instanceof Error ? error.message : "Saved page could not be removed.");
    }
  }

  const directQueryInspection = inspectEntityCoreExternalResearchQuery(query.trim());
  const directQuery = encodeURIComponent(query.trim());
  const directLinks = directQueryInspection.allowed ? [
    { name: "Google", href: "https://www.google.com/search?q=" + directQuery },
    { name: "Bing", href: "https://www.bing.com/search?q=" + directQuery },
    { name: "DuckDuckGo", href: "https://html.duckduckgo.com/html/?q=" + directQuery },
    { name: "Brave Search", href: "https://search.brave.com/search?q=" + directQuery },
  ] : [];

  return (
    <section className="free-web-research" aria-labelledby="free-web-research-title">
      <div className="free-web-research-head">
        <div>
          <div className="eyebrow">Free web recovery · no-key workflow</div>
          <h2 id="free-web-research-title">Search → Bring back → Analyze</h2>
          <p className="tiny muted">Search public pages, recover readable content into DarkFinMo, then inspect and analyze it locally.</p>
        </div>
        <span className="badge">No paid search API</span>
      </div>

      <div className="free-web-disclosure" role="note">
        Uses ordinary HTML search pages from community SearXNG nodes, then DuckDuckGo HTML. If both fail, it tries Google News RSS for news stories only. Google web search remains a direct user-opened fallback; DarkFinMo does not scrape Google or bypass sign-in, CAPTCHA, paywalls or provider controls. No paid search key or external AI model is used by this workflow.
      </div>

      <form className="free-web-search-form" onSubmit={(event) => {
        const submitter = (event.nativeEvent as SubmitEvent).submitter;
        if (submitter instanceof HTMLButtonElement && submitter.dataset.action === "stop-search") {
          event.preventDefault();
          stopSearch();
          return;
        }
        void runSearch(event);
      }}>
        <label>
          Search the public web
          <input
            value={query}
            onChange={(event) => setQuery(event.currentTarget.value)}
            maxLength={220}
            minLength={2}
            placeholder="e.g. RBI monetary policy transmission report"
            aria-label="Search the public web"
          />
        </label>
        <label className="free-web-time-filter">
          Date range
          <select value={timeRange} onChange={(event) => setTimeRange(event.currentTarget.value)}>
            <option value="">Any time</option>
            <option value="day">Past day</option>
            <option value="month">Past month</option>
            <option value="year">Past year</option>
          </select>
        </label>
        {searchLoading ? (
          <button className="btn" type="submit" data-action="stop-search" aria-label="Stop public web search">
            Stop search
          </button>
        ) : (
          <button className="btn primary" type="submit" disabled={query.trim().length < 2}>
            Search free web
          </button>
        )}
      </form>
      <p className="free-web-status" role="status" aria-live="polite">{searchNotice}</p>
      {searchError ? <p className="free-web-error" role="alert">{searchError}</p> : null}

      {results.length > 0 ? (
        <div className="free-web-results">
          <div className="free-web-section-head">
            <strong>{results.length} search result(s)</strong>
            <span className="tiny muted">{searchNode} · Retrieved {displayDate(searchedAt)}{searchCacheHit ? " · cached" : ""}</span>
          </div>
          {results.map((item) => (
            <article className="free-web-result" key={item.url}>
              <div className="free-web-result-content">
                <h3><a href={item.url} target="_blank" rel="noopener noreferrer">{item.title}</a></h3>
                {item.snippet ? <p>{item.snippet}</p> : <p className="tiny muted">The search page did not supply a summary. Import the page to retrieve readable text if it is publicly accessible.</p>}
                <div className="free-web-meta">
                  <span>{item.engine || searchNode}</span>
                  <span>{item.publishedDate ? "Published " + item.publishedDate : "Publication date not supplied"}</span>
                </div>
                <a className="free-web-url" href={item.url} target="_blank" rel="noopener noreferrer">{item.url}</a>
              </div>
              <button className="btn small" type="button" onClick={() => void importPage(item)} disabled={Boolean(importingUrl)}>
                {importingUrl === item.url ? "Recovering…" : "Bring into analysis"}
              </button>
            </article>
          ))}
        </div>
      ) : null}

      {directLinks.length > 0 ? (
        <div className="free-web-direct">
          <span className="tiny muted">Open a search engine directly when community HTML search is unavailable:</span>
          <div>
            {directLinks.map((link) => (
              <a key={link.name} href={link.href} target="_blank" rel="noopener noreferrer">{link.name}</a>
            ))}
          </div>
        </div>
      ) : query.trim().length >= 2 ? (
        <p className="free-web-error" role="note">Direct search-engine links are withheld because this query appears to contain private information. Remove the private details before searching externally.</p>
      ) : null}
      <form className="free-web-manual-import" onSubmit={(event) => void importManualUrl(event)}>
        <label>
          Paste a public page URL from Google or another search engine
          <input
            type="url"
            value={manualUrl}
            onChange={(event) => setManualUrl(event.currentTarget.value)}
            placeholder="https://example.com/research-page"
            aria-label="Paste a public page URL from Google or another search engine"
          />
        </label>
        <button className="btn small" type="submit" disabled={Boolean(importingUrl) || manualUrl.trim().length < 10}>
          {importingUrl ? "Recovering…" : "Import pasted URL"}
        </button>
      </form>

      {importNotice ? (
        <div className="free-web-import-status">
          <p className="free-web-status" role="status" aria-live="polite">{importNotice}</p>
          {importingUrl ? (
            <form className="free-web-stop-recovery" onSubmit={(event) => {
              event.preventDefault();
              stopPageRecovery();
            }}>
              <button className="btn ghost small" type="submit" aria-label="Stop public page recovery">
                Stop recovery
              </button>
            </form>
          ) : null}
        </div>
      ) : null}
      {importError ? <p className="free-web-error" role="alert">{importError}</p> : null}

      {activePage ? (
        <section className="free-web-recovered" aria-labelledby="free-web-recovered-title">
          <div className="free-web-section-head">
            <div>
              <div className="eyebrow">Recovered public page · unverified source content</div>
              <h3 id="free-web-recovered-title">{activePage.title}</h3>
              <p className="tiny muted">Retrieved {displayDate(activePage.retrievedAt)} · {activePage.wordCount.toLocaleString()} extracted words · {activePage.paragraphCount} paragraphs</p>
            </div>
            <div className="free-web-recovered-actions">
              <button className="btn small" type="button" onClick={() => void savePage()} disabled={saveBusy}>
                {saveBusy ? "Saving…" : "Save on this device"}
              </button>
              <button className="btn ghost small" type="button" onClick={() => downloadJson("darkfinmo-recovered-page.json", activePage)}>
                Export page JSON
              </button>
            </div>
          </div>
          {activePage.description ? <p>{activePage.description}</p> : null}
          <div className="free-web-source-meta">
            <span>Original: <a href={activePage.sourceUrl} target="_blank" rel="noopener noreferrer">{activePage.sourceUrl}</a></span>
            {activePage.finalUrl !== activePage.sourceUrl ? <span>Final page: <a href={activePage.finalUrl} target="_blank" rel="noopener noreferrer">{activePage.finalUrl}</a></span> : null}
            <span>Publication date: {activePage.publishedAt || "Not supplied"}</span>
            <span>Captured: {displayDate(activePage.retrievedAt)}</span>
          </div>

          {analysis ? (
            <div className="free-web-analysis">
              <div className="free-web-analysis-title">
                <strong>Local content analysis</strong>
                <span className="badge">Runs in this browser · no AI API</span>
              </div>
              <div className="free-web-analysis-metrics">
                <div><strong>{analysis.wordCount.toLocaleString()}</strong><span>words</span></div>
                <div><strong>{analysis.paragraphCount.toLocaleString()}</strong><span>paragraphs</span></div>
                <div><strong>{activePage.headings.length.toLocaleString()}</strong><span>headings</span></div>
              </div>
              {analysis.topTerms.length ? (
                <div>
                  <strong>Frequent topic terms</strong>
                  <div className="free-web-terms">
                    {analysis.topTerms.map((item) => <span key={item.term}>{item.term} <small>{item.count}</small></span>)}
                  </div>
                </div>
              ) : null}
              {analysis.notablePassages.length ? (
                <div>
                  <strong>Passages worth reviewing</strong>
                  <ul className="free-web-passages">
                    {analysis.notablePassages.map((sentence, index) => <li key={index}>{sentence}</li>)}
                  </ul>
                </div>
              ) : null}
              <p className="tiny muted">This is deterministic text analysis, not a truth check, fact-check, scientific peer review or financial forecast. Frequent terms and selected passages are pointers for your own review.</p>
            </div>
          ) : null}

          <details className="free-web-page-text">
            <summary>Read the recovered page text</summary>
            <pre>{activePage.text}</pre>
          </details>
          {saveNotice ? <p className="free-web-status" role="status" aria-live="polite">{saveNotice}</p> : null}
          {savedError ? <p className="free-web-error" role="alert">{savedError}</p> : null}
        </section>
      ) : null}

      <section className="free-web-library" aria-labelledby="free-web-library-title">
        <div className="free-web-section-head">
          <div>
            <strong id="free-web-library-title">Recovered pages on this device</strong>
            <p className="tiny muted">Browser-local IndexedDB · up to 25 saved pages · not uploaded or synced.</p>
          </div>
          <button className="btn ghost small" type="button" disabled={savedLoading} onClick={() => {
            setSavedLoading(true);
            void listRecoveredResearchPages(25).then(setSavedPages).catch((error) => setSavedError(error instanceof Error ? error.message : "Local pages could not be loaded.")).finally(() => setSavedLoading(false));
          }}>{savedLoading ? "Loading…" : "Refresh local library"}</button>
        </div>
        {savedPages.length ? savedPages.map((page) => (
          <article className="free-web-saved-row" key={page.sourceUrl}>
            <button type="button" className="free-web-saved-title" onClick={() => void loadSavedPage(page)}>{page.title}</button>
            <span className="tiny muted">{page.wordCount.toLocaleString()} words · saved {displayDate(page.savedAt)}</span>
            <button type="button" className="btn ghost small" onClick={() => void removeSavedPage(page)}>Remove</button>
          </article>
        )) : <p className="tiny muted">{savedLoading ? "Loading local pages…" : "No recovered pages saved in this browser yet."}</p>}
        {savedError ? <p className="free-web-error" role="alert">{savedError}</p> : null}
      </section>
    </section>
  );
}
