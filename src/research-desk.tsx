import { useEffect, useRef, useState, type FormEvent } from "react";
import { createTimedAbortController } from "./search-request-guard.mjs";
import { listResearchEvidence, saveResearchEvidence, type ResearchEvidenceRecord } from "./workspace-store";
import { FreeWebResearch } from "./free-web-research";
import { SocialResearch } from "./social-research";
import "./research-desk.css";

type ResearchWork = {
  id: string;
  title: string;
  authors: string[];
  publicationDate: string | null;
  publicationYear: number | null;
  publicationDatePrecision: "day" | "month" | "year" | "not_provided";
  journal: string | null;
  publisher: string | null;
  type: string | null;
  doi: string | null;
  doiUrl: string | null;
  articleUrl: string;
  citedByCount: number | null;
  provider: string;
  retrievedAt: string;
};

type ResearchResponse = {
  query: string;
  status: string;
  provider: string;
  resultCount: number;
  results: ResearchWork[];
  retrievedAt: string;
  cache: { hit: boolean; ageSeconds: number };
  limitations: string[];
};

function citationFor(item: ResearchWork) {
  const author = item.authors.length
    ? item.authors.length > 1 ? item.authors[0] + " et al." : item.authors[0]
    : "Author not supplied";
  const year = item.publicationYear ? " (" + item.publicationYear + "). " : ". ";
  const journal = item.journal ? item.journal + ". " : "";
  const doi = item.doiUrl ? item.doiUrl : item.articleUrl;
  return author + year + item.title + ". " + journal + doi;
}

function publicationLabel(item: ResearchWork) {
  if (item.publicationDate) return item.publicationDate;
  if (item.publicationYear) return String(item.publicationYear) + " (year only)";
  return "Publication date not supplied";
}

function retrievedLabel(value: string) {
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? new Date(parsed).toLocaleString() : "Retrieval time unavailable";
}

export function ResearchDesk() {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<ResearchWork[]>([]);
  const [retrievedAt, setRetrievedAt] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("Search scholarly metadata from Crossref. Results are discovery leads, not verified scientific conclusions.");
  const [loading, setLoading] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const [cacheHit, setCacheHit] = useState(false);
  const [copiedId, setCopiedId] = useState("");
  const [savedSources, setSavedSources] = useState<ResearchEvidenceRecord[]>([]);
  const [savedMessage, setSavedMessage] = useState("");
  const [savedBusy, setSavedBusy] = useState(false);
  const [savingUrl, setSavingUrl] = useState("");
  const activeRequest = useRef<ReturnType<typeof createTimedAbortController> | null>(null);

  useEffect(() => () => {
    const active = activeRequest.current;
    activeRequest.current = null;
    active?.dispose();
    active?.controller.abort();
  }, []);

  useEffect(() => {
    const clearAccountData = () => {
      setSavedSources([]);
      setSavedBusy(false);
      setSavingUrl("");
      setSavedMessage("Signed out. Sign in again to load your saved research sources.");
    };
    document.addEventListener("darkfinmo:account-signed-out", clearAccountData);
    return () => document.removeEventListener("darkfinmo:account-signed-out", clearAccountData);
  }, []);

  async function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const previousRequest = activeRequest.current;
    previousRequest?.dispose();
    previousRequest?.controller.abort();
    activeRequest.current = null;
    setLoading(false);
    const cleanQuery = query.trim();
    if (cleanQuery.length < 2) {
      setResults([]);
      setError("Enter at least two characters.");
      setNotice("The previous search was stopped. Enter a longer query.");
      return;
    }
    const request = createTimedAbortController(15_000);
    const controller = request.controller;
    activeRequest.current = request;
    setLoading(true);
    setError("");
    setNotice("Searching Crossref metadata…");
    setHasSearched(true);
    try {
      const params = new URLSearchParams({ q: cleanQuery, rows: "10" });
      const response = await fetch("/api/v1/research/scholarly?" + params.toString(), {
        method: "GET",
        cache: "no-store",
        headers: { accept: "application/json" },
        signal: controller.signal
      });
      const body = await response.json() as Partial<ResearchResponse> & { error?: string; message?: string };
      if (controller.signal.aborted || activeRequest.current !== request) return;
      if (!response.ok) {
        throw new Error(typeof body.message === "string" ? body.message : "Scholarly metadata search is unavailable.");
      }
      if (!Array.isArray(body.results) || typeof body.retrievedAt !== "string") {
        throw new Error("Crossref returned an unexpected response. No result was displayed.");
      }
      setResults(body.results);
      setRetrievedAt(body.retrievedAt);
      setCacheHit(body.cache?.hit === true);
      setNotice(body.results.length
        ? "Found " + body.results.length + " metadata record(s). Open the original publisher or DOI record to verify each work."
        : "Crossref returned no matching metadata records. Try different terms or use the direct web-search options below.");
    } catch (caught) {
      if (controller.signal.aborted) {
        if (request.didTimeout() && activeRequest.current === request) {
          setResults([]);
          setError("Scholarly search exceeded its 15-second time limit. Try again with a narrower query.");
          setNotice("The stalled Crossref request was stopped. No result was invented.");
        }
        return;
      }
      if (activeRequest.current !== request) return;
      setResults([]);
      setError(caught instanceof Error ? caught.message : "The scholarly search could not be completed.");
      setNotice("Search failed. No result or publication date was invented.");
    } finally {
      request.dispose();
      if (activeRequest.current === request) {
        activeRequest.current = null;
        setLoading(false);
      }
    }
  }

  async function loadSavedSources() {
    if (savedBusy) return;
    setSavedBusy(true);
    setSavedMessage("Loading private research sources…");
    try {
      const records = await listResearchEvidence(30);
      setSavedSources(records);
      setSavedMessage(records.length
        ? "Loaded " + records.length + " saved research source(s)."
        : "No saved research sources were found for this account.");
    } catch (caught) {
      setSavedMessage(caught instanceof Error ? caught.message : "Saved research sources could not be loaded.");
    } finally {
      setSavedBusy(false);
    }
  }

  async function saveSource(item: ResearchWork) {
    if (savingUrl) return;
    setSavingUrl(item.articleUrl);
    setSavedMessage("Saving source metadata to your private account…");
    try {
      const saved = await saveResearchEvidence({
        sourceUrl: item.articleUrl,
        title: item.title,
        notes: JSON.stringify({
          provider: "Crossref",
          doi: item.doi,
          publicationDate: item.publicationDate,
          publicationYear: item.publicationYear,
          journal: item.journal,
          publisher: item.publisher,
          type: item.type,
          authors: item.authors.slice(0, 8),
          retrievedAt: item.retrievedAt
        })
      });
      setSavedSources((current) => [saved, ...current.filter((entry) => entry.source_url !== saved.source_url)].slice(0, 30));
      setSavedMessage("Research source saved. Its metadata remains marked unverified; open the original source before relying on its claims.");
    } catch (caught) {
      setSavedMessage(caught instanceof Error ? caught.message : "The research source could not be saved.");
    } finally {
      setSavingUrl("");
    }
  }

  async function copyCitation(item: ResearchWork) {
    try {
      await navigator.clipboard.writeText(citationFor(item));
      setCopiedId(item.id);
      setError("");
    } catch {
      setError("Clipboard access is unavailable. Open the DOI or publisher link to copy the citation manually.");
    }
  }

  function exportResults() {
    if (!results.length) return;
    const payload = {
      formatVersion: 1,
      product: "DarkFinMo Research Desk",
      provider: "Crossref",
      query,
      retrievedAt,
      exportedAt: new Date().toISOString(),
      metadataOnly: true,
      results,
      limitation: "Bibliographic metadata only. This export contains no abstracts, PDFs or full-text content. Verify original sources before relying on a claim."
    };
    const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: "application/json;charset=utf-8" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "darkfinmo-research-results.json";
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <section className="research-desk-v1 card" aria-labelledby="research-desk-v1-title">
      <SocialResearch />
      <FreeWebResearch />
      <div className="research-desk-head">
        <div>
          <div className="eyebrow">Scholarly discovery · Phase 6</div>
          <h2 id="research-desk-v1-title">Research Scientist</h2>
          <p className="tiny muted">Search DOI-linked journal and conference metadata, inspect publication details, and export a reproducible source list.</p>
        </div>
        <span className="badge">Crossref · no API key</span>
      </div>

      <div className="research-desk-disclosure" role="note">
        Metadata only: DarkFinMo does not fetch abstracts or full-text papers here. Publisher-deposited metadata can be incomplete or corrected later; verify the original work before citing its claims.
      </div>

      <form className="research-desk-form" onSubmit={(event) => void search(event)}>
        <label className="research-desk-query">
          Scholarly topic, method, author or DOI
          <input
            value={query}
            onChange={(event) => setQuery(event.currentTarget.value)}
            maxLength={180}
            minLength={2}
            placeholder="e.g. time-series forecasting under concept drift"
            aria-label="Scholarly topic, method, author or DOI"
          />
        </label>
        <button className="btn primary" type="submit" disabled={loading || query.trim().length < 2}>
          {loading ? "Searching…" : "Search scholarly works"}
        </button>
      </form>

      <p className="research-desk-status" role="status" aria-live="polite">{notice}</p>
      {error ? <div className="research-desk-error" role="alert">{error}</div> : null}

      <section className="research-saved" aria-labelledby="research-saved-title">
        <div className="research-desk-results-head">
          <div><strong id="research-saved-title">Private saved sources</strong><p className="tiny muted">References are saved to your account and remain unverified evidence records.</p></div>
          <button className="btn small" type="button" onClick={() => void loadSavedSources()} disabled={savedBusy}>
            {savedBusy ? "Loading…" : "Load saved sources"}
          </button>
        </div>
        {savedMessage ? <p className="research-desk-status" role="status" aria-live="polite">{savedMessage}</p> : null}
        {savedSources.length ? (
          <div className="research-saved-list">
            {savedSources.map((item) => (
              <article className="research-saved-item" key={item.id}>
                <div><strong><a href={item.source_url} target="_blank" rel="noopener noreferrer">{item.title}</a></strong><span className="tiny muted">Saved {retrievedLabel(item.captured_at)} · user-supplied/unverified evidence status</span></div>
              </article>
            ))}
          </div>
        ) : <p className="tiny muted">Sign in, then load this account’s saved research sources.</p>}
      </section>

      {hasSearched ? (
        <div className="research-desk-results">
          <div className="research-desk-results-head">
            <div>
              <strong>{results.length} result(s)</strong>
              {retrievedAt ? <span className="tiny muted"> · Retrieved {retrievedLabel(retrievedAt)}{cacheHit ? " · cached" : ""}</span> : null}
            </div>
            <button className="btn small" type="button" onClick={exportResults} disabled={!results.length}>Export JSON</button>
          </div>
          {results.length ? (
            <div className="research-desk-list">
              {results.map((item) => (
                <article className="research-desk-item" key={item.id}>
                  <div className="research-desk-item-top">
                    <span className="badge">{item.type || "scholarly work"}</span>
                    <span className="tiny muted">Crossref metadata</span>
                  </div>
                  <h3><a href={item.articleUrl} target="_blank" rel="noopener noreferrer">{item.title}</a></h3>
                  <p className="research-desk-authors">{item.authors.length ? item.authors.join(", ") : "Author metadata not supplied"}</p>
                  <div className="research-desk-meta">
                    <span>{publicationLabel(item)}</span>
                    {item.journal ? <span>{item.journal}</span> : null}
                    {item.publisher ? <span>{item.publisher}</span> : null}
                    {item.citedByCount !== null ? <span>{item.citedByCount.toLocaleString()} Crossref citations</span> : null}
                  </div>
                  <div className="research-desk-actions">
                    {item.doiUrl ? <a href={item.doiUrl} target="_blank" rel="noopener noreferrer">DOI: {item.doi}</a> : null}
                    <div className="research-desk-actions">
                      <button className="btn ghost small" type="button" onClick={() => void copyCitation(item)}>
                        {copiedId === item.id ? "Citation copied" : "Copy citation"}
                      </button>
                      <button
                        className="btn small"
                        type="button"
                        onClick={() => void saveSource(item)}
                        disabled={savingUrl === item.articleUrl || savedSources.some((saved) => saved.source_url === item.articleUrl)}
                      >
                        {savedSources.some((saved) => saved.source_url === item.articleUrl) ? "Saved to account" : savingUrl === item.articleUrl ? "Saving…" : "Save source"}
                      </button>
                    </div>
                  </div>
                  <p className="research-desk-source">Source: Crossref · Retrieved {retrievedLabel(item.retrievedAt)}</p>
                </article>
              ))}
            </div>
          ) : (
            <p className="research-desk-empty">No matching records. Broaden the search terms or use the existing Google and community-search links below.</p>
          )}
        </div>
      ) : null}
    </section>
  );
}
