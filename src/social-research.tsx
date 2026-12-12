import { useEffect, useRef, useState, type FormEvent } from "react";
import { createTimedAbortController } from "./search-request-guard.mjs";
import "./social-research.css";

type SocialPost = {
  id: string;
  platform: "Bluesky" | "Mastodon";
  source: string;
  hashtag?: string;
  matchedTerms?: string[];
  author: string;
  handle: string;
  text: string;
  url: string;
  publishedAt: string | null;
  retrievedAt: string;
  engagement: { replies: number | null; reposts: number | null; likes: number | null; quotes: number | null };
  evidenceStatus: "unverified_social_post";
};
type SourceStatus = {
  platform: string;
  source: string;
  status: "available" | "unavailable";
  resultCount: number;
  reason?: string;
  fallbackUsed?: boolean;
};
type SocialResponse = {
  query: string;
  hashtags: string[];
  status: "available" | "partial" | "sources_unavailable";
  resultCount: number;
  results: SocialPost[];
  sourceStatuses: SourceStatus[];
  retrievedAt: string;
  evidenceStatus: string;
  limitations: string[];
  cache: { hit: boolean; ageSeconds: number };
};
type CapabilityStatus = {
  sources: Array<{ platform: string; mode: string; hosts: string[] }>;
};

function displayTime(value: string | null) {
  if (!value) return "Timestamp not supplied";
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? new Date(parsed).toLocaleString() : "Timestamp not supplied";
}
function downloadJson(payload: unknown) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: "application/json;charset=utf-8" }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = "darkfinmo-social-research.json";
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function sourceDescription(source: SourceStatus) {
  if (source.status === "available") {
    return source.source + ": " + source.resultCount + " post(s)" + (source.fallbackUsed ? " · fallback host" : "");
  }
  const reason = source.reason === "public_access_restricted" ? "public access restricted"
    : source.reason === "rate_limited" ? "rate limited"
      : source.reason === "endpoint_unavailable" ? "endpoint unavailable" : "temporarily unavailable";
  return source.source + ": " + reason;
}

export function SocialResearch() {
  const [query, setQuery] = useState("");
  const [hashtags, setHashtags] = useState("");
  const [result, setResult] = useState<SocialResponse | null>(null);
  const [capabilities, setCapabilities] = useState<CapabilityStatus | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("Collect a bounded sample of public social posts. Posts are leads and opinions, not verified evidence.");
  const activeSearchRequestRef = useRef<ReturnType<typeof createTimedAbortController> | null>(null);

  useEffect(() => {
    let active = true;
    const statusRequest = createTimedAbortController(5_000);
    void fetch("/api/v1/research/social/status", {
      cache: "no-store",
      headers: { accept: "application/json" },
      signal: statusRequest.controller.signal,
    })
      .then(async (response) => {
        const body = await response.json() as CapabilityStatus;
        if (!response.ok) throw new Error("Social collector capability status is unavailable.");
        if (active && !statusRequest.controller.signal.aborted) setCapabilities(body);
      })
      .catch(() => {
        if (active && !statusRequest.controller.signal.aborted) setCapabilities(null);
      })
      .finally(() => statusRequest.dispose());
    return () => {
      active = false;
      statusRequest.dispose();
      statusRequest.controller.abort();
      const searchRequest = activeSearchRequestRef.current;
      activeSearchRequestRef.current = null;
      searchRequest?.dispose();
      searchRequest?.controller.abort();
    };
  }, []);

  async function collect(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const previousRequest = activeSearchRequestRef.current;
    previousRequest?.dispose();
    previousRequest?.controller.abort();
    activeSearchRequestRef.current = null;
    setLoading(false);

    const topic = query.trim();
    if (topic.length < 2) {
      setResult(null);
      setError("Enter at least two characters for the topic.");
      setNotice("The previous collection was stopped. Enter a longer topic.");
      return;
    }

    const request = createTimedAbortController(15_000);
    activeSearchRequestRef.current = request;
    setLoading(true);
    setError("");
    setResult(null);
    setNotice("Collecting public posts from available sources…");
    try {
      const params = new URLSearchParams({ q: topic, limit: "15" });
      if (hashtags.trim()) params.set("hashtags", hashtags.trim());
      const response = await fetch("/api/v1/research/social/search?" + params.toString(), {
        method: "GET",
        cache: "no-store",
        headers: { accept: "application/json" },
        signal: request.controller.signal,
      });
      const body = await response.json() as SocialResponse & { message?: string };
      if (request.controller.signal.aborted || activeSearchRequestRef.current !== request) return;
      if (!response.ok) throw new Error(body.message || "Social information collection is unavailable.");
      if (!Array.isArray(body.results) || !Array.isArray(body.sourceStatuses) || typeof body.retrievedAt !== "string") {
        throw new Error("Unexpected collector response. No posts were displayed.");
      }
      setResult(body);
      setNotice(body.status === "sources_unavailable"
        ? "The configured public sources could not be reached. No posts were invented; review the source statuses and try again later."
        : body.status === "partial"
          ? "Collection completed with an unavailable source. Review source status before drawing conclusions."
          : "Collection completed. Open the original posts and independently verify factual claims.");
    } catch (caught) {
      if (request.controller.signal.aborted) {
        if (request.didTimeout() && activeSearchRequestRef.current === request) {
          setResult(null);
          setError("Social collection exceeded its 15-second time limit. Try a narrower topic.");
          setNotice("The stalled collection was stopped. No social result was invented.");
        }
        return;
      }
      if (activeSearchRequestRef.current !== request) return;
      setError(caught instanceof Error ? caught.message : "Social collection could not be completed.");
      setNotice("No social result was displayed because the collection request failed.");
    } finally {
      request.dispose();
      if (activeSearchRequestRef.current === request) {
        activeSearchRequestRef.current = null;
        setLoading(false);
      }
    }
  }

  return (
    <section className="social-research" aria-labelledby="social-research-title">
      <div className="social-research-head">
        <div>
          <div className="eyebrow">Public source collection · Read-only</div>
          <h3 id="social-research-title">Social Information Collector</h3>
          <p className="tiny muted">Discover public discussions from Bluesky and Mastodon without signing in or adding a paid API.</p>
        </div>
        <span className="badge">No paid provider</span>
      </div>
      <div className="social-research-disclosure" role="note">
        Social posts are unverified opinions and claims, not proof, official market data or trading signals. DarkFinMo reads public posts only; it does not post, follow accounts or access private messages.
      </div>
      <form className="social-research-form" onSubmit={(event) => void collect(event)}>
        <label className="social-research-field">
          Topic or search phrase
          <input value={query} onChange={(event) => setQuery(event.currentTarget.value)} minLength={2} maxLength={180} placeholder="e.g. RBI policy, inflation, market volatility" aria-label="Social research topic" />
        </label>
        <label className="social-research-field">
          Optional Mastodon hashtags
          <input value={hashtags} onChange={(event) => setHashtags(event.currentTarget.value)} maxLength={180} placeholder="e.g. finance, investing, RBI" aria-label="Optional Mastodon hashtags" />
        </label>
        <button className="btn primary" type="submit" disabled={loading || query.trim().length < 2}>
          {loading ? "Collecting…" : "Collect public posts"}
        </button>
      </form>
      <p className="social-research-hint">Bluesky searches the phrase. Mastodon searches only the hashtags entered here, then requires two topic words (or the only word in a one-word topic) to match.</p>
      {capabilities?.sources?.length ? (
        <div className="social-research-capabilities" aria-label="Configured public sources">
          {capabilities.sources.map((source) => (
            <span key={source.platform}><strong>{source.platform}</strong> · {source.mode} · {source.hosts.join(", ")}</span>
          ))}
        </div>
      ) : null}
      <p className="research-desk-status" role="status" aria-live="polite">{notice}</p>
      {error ? <div className="research-desk-error" role="alert">{error}</div> : null}
      {result ? (
        <div className="social-research-results">
          <div className="social-research-results-head">
            <div><strong>{result.resultCount} public post(s)</strong><span className="tiny muted"> · Retrieved {displayTime(result.retrievedAt)}{result.cache.hit ? " · cached" : ""}</span></div>
            <button className="btn small" type="button" onClick={() => downloadJson({
              formatVersion: 1, product: "DarkFinMo Social Information Collector", exportedAt: new Date().toISOString(), ...result,
              note: "Social posts are unverified claims or opinions. Verify them against independent primary sources.",
            })} disabled={!result.results.length}>Export JSON</button>
          </div>
          <div className="social-research-source-status" aria-label="Source availability">
            {result.sourceStatuses.map((source) => (
              <span key={source.platform + source.source} className={source.status === "available" ? "is-available" : "is-unavailable"}>
                {sourceDescription(source)}
              </span>
            ))}
          </div>
          {result.results.length ? (
            <div className="social-research-list">
              {result.results.map((post) => (
                <article className="social-research-item" key={post.platform + post.id}>
                  <div className="social-research-item-top"><span className="badge">{post.platform}</span><span className="tiny muted">{post.source}</span></div>
                  <p className="social-research-author"><strong>{post.author}</strong>{post.handle ? " · " + post.handle : ""}{post.hashtag ? " · " + post.hashtag : ""}{post.matchedTerms?.length ? " · topic match: " + post.matchedTerms.join(", ") : ""}</p>
                  <p className="social-research-post-text">{post.text}</p>
                  <div className="social-research-meta">
                    <span>Posted {displayTime(post.publishedAt)}</span>
                    {post.engagement.likes !== null ? <span>{post.engagement.likes.toLocaleString()} likes</span> : null}
                    {post.engagement.reposts !== null ? <span>{post.engagement.reposts.toLocaleString()} reposts</span> : null}
                    {post.engagement.replies !== null ? <span>{post.engagement.replies.toLocaleString()} replies</span> : null}
                  </div>
                  <div className="social-research-link-row"><a href={post.url} target="_blank" rel="noopener noreferrer">Open original post</a><span className="tiny muted">Retrieved {displayTime(post.retrievedAt)}</span></div>
                </article>
              ))}
            </div>
          ) : <p className="research-desk-empty">No public posts matched this query and hashtag selection. This does not prove that no discussion exists.</p>}
          <p className="tiny muted">Export includes post text, original URLs and timestamps. Your browser creates the JSON file; post content is not saved to the server.</p>
        </div>
      ) : null}
    </section>
  );
}
