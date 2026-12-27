import test from "node:test";
import assert from "node:assert/strict";
import { retrieveEntityCorePublicResearchPages } from "../src/entity-core-public-page-retrieval.mjs";

const safePublicUrl = (value) => {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
};

function makeSources(count) {
  return Array.from({ length: count }, (_, index) => ({
    title: "Source " + (index + 1),
    url: "https://example.test/page-" + (index + 1),
    snippet: "Search snippet " + (index + 1),
    publishedAt: null,
    retrievedAt: "2026-12-22T00:00:00.000Z",
    pageTitle: null,
    pagePublishedAt: null,
    pageRetrievedAt: null,
    pageExcerpt: null,
    pageStatus: "search-snippet-only",
  }));
}

function pageResponse(title) {
  return {
    ok: true,
    status: 200,
    async json() {
      return {
        title,
        text: "A bounded public page excerpt for " + title + ".",
        retrievedAt: "2026-12-22T00:01:00.000Z",
        finalUrl: "https://example.test/final/" + encodeURIComponent(title),
        canonicalUrlDeclared: true,
        canonicalUrl: "https://example.test/canonical/" + encodeURIComponent(title),
      };
    },
  };
}

function abortError() {
  const error = new Error("The test fetch was aborted.");
  error.name = "AbortError";
  return error;
}

async function waitFor(predicate) {
  const deadline = Date.now() + 2_000;
  while (!predicate()) {
    if (Date.now() > deadline) throw new Error("Timed out waiting for the expected page-fetch state.");
    await new Promise((resolve) => setImmediate(resolve));
  }
}

test("public research page retrieval overlaps two reads, caps fan-out, and preserves source order", async () => {
  const sources = makeSources(3);
  const pending = new Map();
  const startOrder = [];
  let active = 0;
  let maxActive = 0;

  const fetchImpl = (_path, options) => {
    const url = JSON.parse(options.body).url;
    startOrder.push(url);
    active += 1;
    maxActive = Math.max(maxActive, active);
    return new Promise((resolve, reject) => {
      const onAbort = () => {
        active -= 1;
        reject(abortError());
      };
      options.signal.addEventListener("abort", onAbort, { once: true });
      pending.set(url, (response) => {
        options.signal.removeEventListener("abort", onAbort);
        active -= 1;
        resolve(response);
      });
    });
  };

  const operation = retrieveEntityCorePublicResearchPages(sources, undefined, {
    fetchImpl,
    safePublicUrl,
  });
  await waitFor(() => pending.size === 2);

  assert.equal(maxActive, 2, "both independent page reads must be in flight together");
  assert.deepEqual(startOrder, sources.slice(0, 2).map((source) => source.url));
  assert.equal(pending.has(sources[2].url), false, "the third page must remain outside the two-page cap");

  // Resolve in reverse order to prove the result is still associated with its
  // original source and that the source array itself is not reordered.
  pending.get(sources[1].url)(pageResponse("Second page"));
  pending.get(sources[0].url)(pageResponse("First page"));
  const result = await operation;

  assert.match(result.warning, /1 additional public source result\(s\) were not opened/i);
  assert.match(result.warning, /content remains search snippets only/i);
  assert.deepEqual(result.sources.map((source) => source.title), ["Source 1", "Source 2", "Source 3"]);
  assert.equal(result.sources[0].pageTitle, "First page");
  assert.equal(result.sources[1].pageTitle, "Second page");
  assert.equal(result.sources[0].pageStatus, "retrieved-unverified");
  assert.equal(result.sources[1].pageStatus, "retrieved-unverified");
  assert.equal(result.sources[2].pageStatus, "search-snippet-only");
});

test("one failed page read does not discard an independent successful page or promote unopened snippets", async () => {
  const sources = makeSources(3);
  const requested = [];
  const fetchImpl = async (_path, options) => {
    const url = JSON.parse(options.body).url;
    requested.push(url);
    if (url === sources[0].url) {
      return {
        ok: false,
        status: 503,
        async json() { return { message: "Temporary page reader outage." }; },
      };
    }
    if (url === sources[1].url) return pageResponse("Successfully recovered second page");
    throw new Error("The third source must remain beyond the bounded page-fetch cap.");
  };

  const result = await retrieveEntityCorePublicResearchPages(sources, undefined, {
    fetchImpl,
    safePublicUrl,
  });

  assert.deepEqual(requested, [sources[0].url, sources[1].url],
    "Only the first two sources may be opened.");
  assert.deepEqual(result.sources.map((source) => source.title), ["Source 1", "Source 2", "Source 3"],
    "Partial completion must preserve the original search-source order.");
  assert.equal(result.sources[0].pageStatus, "search-snippet-only");
  assert.equal(result.sources[0].pageExcerpt, null,
    "A failed page request must not create an excerpt.");
  assert.equal(result.sources[1].pageStatus, "retrieved-unverified",
    "A valid independent page remains usable when its peer fails.");
  assert.equal(result.sources[1].pageTitle, "Successfully recovered second page");
  assert.ok(result.sources[1].pageExcerpt,
    "The successful page retains its bounded captured excerpt.");
  assert.equal(result.sources[2].pageStatus, "search-snippet-only",
    "A source that was not opened must remain a snippet-only lead.");
  assert.equal(result.sources[2].pageExcerpt, null,
    "An unopened source must not gain fabricated page evidence.");
  assert.match(result.warning, /Retrieved 1 of up to 2 public page\(s\)/);
  assert.match(result.warning, /Source 1: Temporary page reader outage\./);
  assert.match(result.warning, /1 additional public source result\(s\) were not opened/);
});

test("parent-task cancellation reaches both in-flight page requests and rejects the retrieval", async () => {
  const parent = new AbortController();
  const signals = [];
  const fetchImpl = (_path, options) => new Promise((_resolve, reject) => {
    signals.push(options.signal);
    options.signal.addEventListener("abort", () => reject(abortError()), { once: true });
  });

  const operation = retrieveEntityCorePublicResearchPages(makeSources(3), parent.signal, {
    fetchImpl,
    safePublicUrl,
  });
  await waitFor(() => signals.length === 2);
  const ownerReason = new Error("Owner cancelled the task.");
  parent.abort(ownerReason);

  await assert.rejects(operation, (caught) => caught === ownerReason);
  assert.equal(signals.length, 2);
  assert.ok(signals.every((signal) => signal.aborted), "both in-flight page requests must receive cancellation");
});

test("parent cancellation during page response JSON streaming rejects with the owner reason", async () => {
  const parent = new AbortController();
  const ownerReason = new Error("Owner cancelled while public page JSON was streaming.");
  let markJsonStarted;
  const jsonStarted = new Promise((resolve) => { markJsonStarted = resolve; });
  let requestSignal;
  const fetchImpl = async (_path, options) => {
    requestSignal = options.signal;
    return {
      ok: true,
      status: 200,
      json() {
        markJsonStarted();
        return new Promise((_resolve, reject) => {
          requestSignal.addEventListener("abort", () => {
            reject(requestSignal.reason instanceof Error ? requestSignal.reason : abortError());
          }, { once: true });
        });
      },
    };
  };

  const operation = retrieveEntityCorePublicResearchPages(makeSources(1), parent.signal, {
    fetchImpl,
    safePublicUrl,
  });
  await jsonStarted;
  assert.equal(requestSignal.aborted, false, "the body read must be pending before owner cancellation.");
  parent.abort(ownerReason);

  await assert.rejects(operation, (caught) => caught === ownerReason,
    "an aborted response-body read must not be converted into a normal page-unavailable warning.");
  assert.equal(requestSignal.aborted, true);
});

test("a page timeout aborts its fetch and degrades to a bounded source warning", async () => {
  let fetchSignal;
  const fetchImpl = (_path, options) => new Promise((_resolve, reject) => {
    fetchSignal = options.signal;
    options.signal.addEventListener("abort", () => reject(abortError()), { once: true });
  });

  const result = await retrieveEntityCorePublicResearchPages(makeSources(1), undefined, {
    fetchImpl,
    safePublicUrl,
    timeoutMs: 5,
  });

  assert.equal(fetchSignal.aborted, true);
  assert.equal(result.sources[0].pageStatus, "search-snippet-only");
  assert.match(result.warning, /timed out after 5 ms/i);
});
