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
  parent.abort(new Error("Owner cancelled the task."));

  await assert.rejects(operation, { name: "AbortError" });
  assert.equal(signals.length, 2);
  assert.ok(signals.every((signal) => signal.aborted), "both in-flight page requests must receive cancellation");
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
