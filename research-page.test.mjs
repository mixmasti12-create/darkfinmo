import test from "node:test";
import assert from "node:assert/strict";
import {
  createResearchPageService,
  extractReadablePage
} from "./research-page.mjs";

const articleHtml = [
  "<!doctype html><html><head>",
  "<title>Public research article</title>",
  '<meta name="description" content="A readable public research summary.">',
  '<meta name="author" content="Jane Doe">',
  '<meta property="article:author" content="Research Desk">',
  '<meta name="publisher" content="Example Publishing Group">',
  '<meta property="article:published_time" content="2026-11-20">',
  '<link rel="canonical" href="https://publisher.example/article">',
  "</head><body><nav>Navigation links that should be removed</nav>",
  "<main><h1>Public research article</h1><h2>Method</h2>",
  "<p>This is a public article paragraph with enough words to demonstrate safe extraction from a normal HTML page. It includes a readable explanation of a research method and why the reported observations matter.</p>",
  "<p>The second paragraph describes a limitation, a source boundary, and the need to review original evidence before using any result in a later analysis.</p>",
  "<script>window.secret = 'not page text';</script><footer>Footer noise</footer>",
  "</main></body></html>"
].join("");

test("cancelling page recovery aborts upstream fetch and does not cache partial work", async () => {
  const controller = new AbortController();
  let requestSignal;
  let requestCalls = 0;
  const service = createResearchPageService({
    lookupAll: async () => [{ address: "93.184.216.34", family: 4 }],
    timeoutMs: 1_000,
    requestImpl: async (_url, _address, options) => {
      requestCalls += 1;
      if (requestCalls === 1) {
        requestSignal = options.signal;
        return new Promise((_resolve, reject) => {
          requestSignal.addEventListener("abort", () => reject(requestSignal.reason), { once: true });
        });
      }
      return {
        statusCode: 200,
        contentType: "text/html",
        headers: { "content-type": "text/html" },
        body: articleHtml,
      };
    },
  });

  const pending = service.retrieve("https://publisher.example/article", { signal: controller.signal });
  await new Promise((resolve) => setImmediate(resolve));
  assert.ok(requestSignal instanceof AbortSignal, "the pinned HTTPS reader must receive a request-scoped signal");
  controller.abort(new Error("Page recovery was stopped by the owner."));
  await assert.rejects(pending, /Page recovery was stopped by the owner/);
  assert.equal(requestSignal.aborted, true);

  const recovered = await service.retrieve("https://publisher.example/article");
  assert.equal(requestCalls, 2, "cancelled content must not enter the page cache");
  assert.equal(recovered.status, "extracted_unverified_public_page");
});

test("cancelling during DNS resolution cancels the per-request resolver before HTTPS starts", async () => {
  const controller = new AbortController();
  let resolveLookupStarted;
  let rejectLookup;
  let cancelCalls = 0;
  const lookupStarted = new Promise((resolve) => { resolveLookupStarted = resolve; });
  const resolver = {
    resolve4() {
      resolveLookupStarted();
      return new Promise((_resolve, reject) => { rejectLookup = reject; });
    },
    cancel() {
      cancelCalls += 1;
      const error = new Error("DNS resolver cancelled.");
      error.code = "ECANCELLED";
      rejectLookup?.(error);
    },
  };
  let requestCalls = 0;
  const service = createResearchPageService({
    createDnsResolver: () => resolver,
    timeoutMs: 1_000,
    requestImpl: async () => {
      requestCalls += 1;
      throw new Error("HTTPS must not start after DNS cancellation.");
    },
  });

  const pending = service.retrieve("https://publisher.example/article", { signal: controller.signal });
  await lookupStarted;
  controller.abort(new Error("Page recovery was stopped during hostname resolution."));
  await assert.rejects(pending, /stopped during hostname resolution/i);
  assert.equal(cancelCalls, 1, "the dedicated DNS resolver must receive cancel() on owner stop");
  assert.equal(requestCalls, 0, "cancelled DNS resolution must not proceed to the pinned HTTPS request");
});

test("hostname resolution timeout cancels the per-request resolver", async () => {
  let resolveLookupStarted;
  let rejectLookup;
  let cancelCalls = 0;
  const lookupStarted = new Promise((resolve) => { resolveLookupStarted = resolve; });
  const resolver = {
    resolve4() {
      resolveLookupStarted();
      return new Promise((_resolve, reject) => { rejectLookup = reject; });
    },
    cancel() {
      cancelCalls += 1;
      const error = new Error("DNS resolver cancelled after timeout.");
      error.code = "ECANCELLED";
      rejectLookup?.(error);
    },
  };
  let requestCalls = 0;
  const service = createResearchPageService({
    createDnsResolver: () => resolver,
    timeoutMs: 20,
    requestImpl: async () => {
      requestCalls += 1;
      throw new Error("HTTPS must not start after DNS timeout.");
    },
  });

  const pending = service.retrieve("https://publisher.example/article");
  await lookupStarted;
  await assert.rejects(
    pending,
    (error) => error?.code === "page_timeout" && /hostname lookup took too long/i.test(error.message),
  );
  assert.equal(cancelCalls, 1, "the dedicated DNS resolver must receive cancel() on timeout");
  assert.equal(requestCalls, 0, "a timed-out DNS lookup must not proceed to HTTPS");
});

test("the default DNS resolver maps all returned IPv4 records into the SSRF checks", async () => {
  let cancelCalls = 0;
  let pinnedAddress;
  const service = createResearchPageService({
    createDnsResolver: () => ({
      resolve4: async (host) => {
        assert.equal(host, "publisher.example");
        return ["93.184.216.34"];
      },
      cancel: () => { cancelCalls += 1; },
    }),
    requestImpl: async (_url, address) => {
      pinnedAddress = address;
      return {
        statusCode: 200,
        contentType: "text/html",
        headers: { "content-type": "text/html" },
        body: articleHtml,
      };
    },
  });

  const recovered = await service.retrieve("https://publisher.example/article");
  assert.equal(pinnedAddress, "93.184.216.34");
  assert.equal(recovered.status, "extracted_unverified_public_page");
  assert.equal(cancelCalls, 0, "a successful DNS lookup must not be cancelled");
});

test("extracts page title, description, date, headings and readable text while removing page chrome", () => {
  const result = extractReadablePage(articleHtml, "https://publisher.example/article", "2026-11-29T09:00:00.000Z");
  assert.equal(result.title, "Public research article");
  assert.equal(result.description, "A readable public research summary.");
  assert.equal(result.publishedAt, "2026-11-20");
  assert.deepEqual(result.publisherDeclaredAuthors, ["Jane Doe", "Research Desk"]);
  assert.equal(result.publisherDeclaredName, "Example Publishing Group");
  assert.equal(result.publisherAttributionStatus, "self_declared_unverified");
  assert.equal(result.canonicalUrl, "https://publisher.example/article");
  assert.equal(result.canonicalUrlTarget, "https://publisher.example/article");
  assert.equal(result.canonicalUrlDeclared, true);
  assert.deepEqual(result.headings, ["Public research article", "Method"]);
  assert.ok(result.text.includes("reported observations matter"));
  assert.ok(!result.text.includes("window.secret"));
  assert.ok(!result.text.includes("Navigation links"));
  assert.ok(!result.text.includes("Footer noise"));
  assert.equal(result.wordCount > 20, true);
  assert.equal(result.retrievedAt, "2026-11-29T09:00:00.000Z");
  assert.equal(result.status, "extracted_unverified_public_page");
});

test("deduplicates and bounds publisher-declared byline metadata", () => {
  const html = articleHtml
    + '<meta name="author" content="jane doe">'
    + '<meta name="author" content="Third Author">'
    + '<meta name="author" content="Fourth Author">'
    + '<meta name="author" content="Fifth Author">'
    + '<meta name="author" content="Sixth Author">'
    + '<meta name="author" content="Seventh Author">';
  const result = extractReadablePage(html, "https://publisher.example/article", "2026-11-29T09:00:00.000Z");
  assert.deepEqual(result.publisherDeclaredAuthors, [
    "Jane Doe", "Research Desk", "Third Author", "Fourth Author", "Fifth Author",
  ]);
  assert.equal(result.publisherDeclaredAuthors.length, 5);
  assert.ok(result.publisherDeclaredAuthors.every(author => author.length <= 180));
});

test("does not infer author or publisher identity when page metadata is absent", () => {
  const html = articleHtml
    .replace('<meta name="author" content="Jane Doe">', "")
    .replace('<meta property="article:author" content="Research Desk">', "")
    .replace('<meta name="publisher" content="Example Publishing Group">', "");
  const result = extractReadablePage(html, "https://publisher.example/article", "2026-11-29T09:00:00.000Z");
  assert.deepEqual(result.publisherDeclaredAuthors, []);
  assert.equal(result.publisherDeclaredName, null);
  assert.equal(result.publisherAttributionStatus, "not_reported");
});

test("distinguishes an explicitly declared but unusable canonical URL from no declaration", () => {
  const html = articleHtml.replace(
    'href="https://publisher.example/article"',
    'href="http://publisher.example/article"',
  );
  const result = extractReadablePage(html, "https://publisher.example/article", "2026-11-29T09:00:00.000Z");
  assert.equal(result.canonicalUrlDeclared, true);
  assert.equal(result.canonicalUrlTarget, null);
  assert.equal(result.canonicalUrl, "https://publisher.example/article");
});

test("rejects insecure, credentialed and IP-literal page URLs before DNS or network access", async () => {
  let lookups = 0;
  let requests = 0;
  const service = createResearchPageService({
    lookupAll: async () => { lookups += 1; return [{ address: "93.184.216.34", family: 4 }]; },
    requestImpl: async () => { requests += 1; return {}; }
  });
  for (const url of [
    "http://publisher.example/article",
    "https://user:pass@publisher.example/article",
    "https://127.0.0.1/private",
    "https://localhost/private",
    "https://service.internal/secret",
    "https://publisher.example:8443/article"
  ]) {
    await assert.rejects(service.retrieve(url), (error) =>
      ["unsafe_page_url", "invalid_page_url"].includes(error.code));
  }
  assert.equal(lookups, 0);
  assert.equal(requests, 0);
});

test("rejects DNS answers in private, loopback, link-local and reserved IPv4 ranges", async () => {
  for (const address of ["10.1.2.3", "127.0.0.1", "169.254.10.20", "192.168.1.4", "100.64.0.2", "203.0.113.8"]) {
    let requests = 0;
    const service = createResearchPageService({
      lookupAll: async () => [{ address, family: 4 }],
      requestImpl: async () => { requests += 1; return {}; }
    });
    await assert.rejects(service.retrieve("https://publisher.example/article"), (error) => error.code === "unsafe_page_destination");
    assert.equal(requests, 0);
  }
});

test("pins each request to a checked public address and validates every redirect hop", async () => {
  const requestedHosts = [];
  const requestedUrls = [];
  const service = createResearchPageService({
    lookupAll: async (host) => {
      requestedHosts.push(host);
      return [{ address: "93.184.216.34", family: 4 }];
    },
    requestImpl: async (url, address) => {
      requestedUrls.push({ url: url.toString(), address });
      if (url.hostname === "publisher.example") {
        return { statusCode: 302, location: "https://www.publisher.example/article", headers: {}, body: "" };
      }
      return { statusCode: 200, contentType: "text/html; charset=utf-8", body: articleHtml };
    },
    now: () => Date.parse("2026-11-29T09:00:00.000Z")
  });
  const result = await service.retrieve("https://publisher.example/article#top");
  assert.deepEqual(requestedHosts, ["publisher.example", "www.publisher.example"]);
  assert.equal(requestedUrls.length, 2);
  assert.ok(requestedUrls.every((item) => item.address === "93.184.216.34"));
  assert.equal(result.sourceUrl, "https://publisher.example/article");
  assert.equal(result.finalUrl, "https://www.publisher.example/article");
  assert.equal(result.canonicalUrlTarget, "https://publisher.example/article");
  assert.equal(result.canonicalUrlDeclared, true);
  assert.equal(result.title, "Public research article");
});

test("refuses a redirect to an insecure or internal address", async () => {
  let requests = 0;
  const service = createResearchPageService({
    lookupAll: async () => [{ address: "93.184.216.34", family: 4 }],
    requestImpl: async () => {
      requests += 1;
      return { statusCode: 302, location: "http://127.0.0.1/admin", headers: {}, body: "" };
    }
  });
  await assert.rejects(service.retrieve("https://publisher.example/article"), (error) => error.code === "unsafe_page_url");
  assert.equal(requests, 1);
});

test("only extracts normal HTML/plain text and fails on pages without enough readable content", async () => {
  const empty = createResearchPageService({
    lookupAll: async () => [{ address: "93.184.216.34", family: 4 }],
    requestImpl: async () => ({ statusCode: 200, contentType: "application/pdf", body: "%PDF" })
  });
  await assert.rejects(empty.retrieve("https://publisher.example/file.pdf"), (error) => error.code === "unsupported_page_type");

  const jsOnly = createResearchPageService({
    lookupAll: async () => [{ address: "93.184.216.34", family: 4 }],
    requestImpl: async () => ({ statusCode: 200, contentType: "text/html", body: "<html><body><div id='app'></div><script>render later</script></body></html>" })
  });
  await assert.rejects(jsOnly.retrieve("https://publisher.example/app"), (error) => error.code === "page_text_unavailable");
});

test("caches a recovered public page without changing its original retrieval timestamp", async () => {
  let now = Date.parse("2026-11-29T09:00:00.000Z");
  let requests = 0;
  const service = createResearchPageService({
    lookupAll: async () => [{ address: "93.184.216.34", family: 4 }],
    requestImpl: async () => {
      requests += 1;
      return { statusCode: 200, contentType: "text/html", body: articleHtml };
    },
    now: () => now
  });
  const first = await service.retrieve("https://publisher.example/article");
  now += 15_000;
  const second = await service.retrieve("https://publisher.example/article");
  assert.equal(requests, 1);
  assert.equal(second.cache.hit, true);
  assert.equal(second.cache.ageSeconds, 15);
  assert.equal(second.retrievedAt, first.retrievedAt);
});

test("does not accept redirect chains beyond the configured cap", async () => {
  let requests = 0;
  const service = createResearchPageService({
    lookupAll: async () => [{ address: "93.184.216.34", family: 4 }],
    requestImpl: async (url) => {
      requests += 1;
      return { statusCode: 302, location: "https://publisher.example/next-" + requests, headers: {}, body: "" };
    }
  });
  await assert.rejects(service.retrieve("https://publisher.example/start"), (error) => error.code === "page_redirect_limit");
  assert.equal(requests, 3);
});
