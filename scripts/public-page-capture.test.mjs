import test from "node:test";
import assert from "node:assert/strict";
import { capturePublicResearchPage } from "../src/browser-agent-os/public-page-capture.mjs";

function fakeResponse(payload, ok = true) {
  return { ok, status: ok ? 200 : 422, json: async () => payload };
}

function publicPage(sourceUrl = "https://issuer.example/filing") {
  return {
    sourceUrl,
    finalUrl: sourceUrl,
    canonicalUrl: sourceUrl,
    title: "Issuer public filing",
    description: "A public issuer filing page.",
    publishedAt: "2026-12-08",
    publisherDeclaredAuthors: ["Issuer Research Desk"],
    publisherDeclaredName: "Issuer Company",
    text: "The filing describes a financial result, reporting period, audited statements and material assumptions. ".repeat(4),
    wordCount: 64,
    contentType: "text/html; charset=utf-8",
    retrievedAt: "2026-12-09T04:15:00.000Z",
    status: "extracted_unverified_public_page",
    limitation: "Retrieved public HTML; claims remain unverified.",
  };
}

test("captures only through the fixed same-origin public-page reader and validates provenance", async () => {
  const calls = [];
  const result = await capturePublicResearchPage("https://issuer.example/filing#section", async (url, options) => {
    calls.push({ url, options });
    return fakeResponse(publicPage());
  });
  assert.deepEqual(calls.map(call => call.url), ["/api/v1/research/page"]);
  assert.equal(calls[0].options.method, "POST");
  assert.equal(calls[0].options.credentials, "same-origin");
  assert.equal(calls[0].options.cache, "no-store");
  assert.equal(calls[0].options.redirect, "error");
  assert.deepEqual(JSON.parse(calls[0].options.body), { url: "https://issuer.example/filing" });
  assert.equal(result.outcome, "captured");
  assert.equal(result.page.sourceUrl, "https://issuer.example/filing");
  assert.equal(result.page.finalUrl, "https://issuer.example/filing");
  assert.equal(result.page.publishedAt, "2026-12-08");
  assert.deepEqual(result.page.publisherDeclaredAuthors, ["Issuer Research Desk"]);
  assert.equal(result.page.publisherDeclaredName, "Issuer Company");
  assert.equal(result.page.publisherAttributionStatus, "self_declared_unverified");
  assert.equal(result.page.retrievedAt, "2026-12-09T04:15:00.000Z");
  assert.equal(result.page.status, "extracted_unverified_public_page");
  assert.match(result.page.text, /audited statements/);
});

test("does not promote a missing or sender-supplied attribution status into authenticated authorship", async () => {
  const payload = publicPage();
  delete payload.publisherDeclaredAuthors;
  delete payload.publisherDeclaredName;
  payload.publisherAttributionStatus = "authenticated";
  const result = await capturePublicResearchPage("https://issuer.example/filing", async () => fakeResponse(payload));
  assert.equal(result.outcome, "captured");
  assert.deepEqual(result.page.publisherDeclaredAuthors, []);
  assert.equal(result.page.publisherDeclaredName, null);
  assert.equal(result.page.publisherAttributionStatus, "not_reported");
});

test("never sends insecure, credentialed, IP-literal, local or nonstandard-port URLs to the page reader", async () => {
  let calls = 0;
  for (const url of [
    "http://issuer.example/filing",
    "https://user:pass@issuer.example/filing",
    "https://127.0.0.1/private",
    "https://localhost/admin",
    "https://service.internal/secret",
    "https://service.localhost/secret",
    "https://issuer.example:8443/filing",
  ]) {
    const result = await capturePublicResearchPage(url, async () => {
      calls += 1;
      return fakeResponse(publicPage());
    });
    assert.deepEqual(result, { outcome: "unavailable", reason: "invalid_public_https_url" });
  }
  assert.equal(calls, 0);
});

test("returns bounded page-reader errors so Data Scout can retain the search lead", async () => {
  for (const code of ["page_text_unavailable", "page_timeout", "page_too_large", "unsafe_page_destination", "page_rate_limited"]) {
    const result = await capturePublicResearchPage("https://issuer.example/filing", async () =>
      fakeResponse({ error: code, message: "The page could not be retrieved." }, false));
    assert.deepEqual(result, { outcome: "unavailable", reason: code });
  }
});

test("rejects mismatched source URLs, invalid timestamps and unverified response shapes", async () => {
  const invalidMetadata = [
    { ...publicPage(), sourceUrl: "https://other.example/filing" },
    { ...publicPage(), retrievedAt: "not-a-utc-date" },
    { ...publicPage(), text: "too short" },
    { ...publicPage(), canonicalUrl: "http://issuer.example/filing" },
  ];
  for (const payload of invalidMetadata) {
    const result = await capturePublicResearchPage("https://issuer.example/filing", async () => fakeResponse(payload));
    assert.deepEqual(result, { outcome: "unavailable", reason: "invalid_page_capture_metadata" });
  }
  const wrongStatus = await capturePublicResearchPage("https://issuer.example/filing", async () =>
    fakeResponse({ ...publicPage(), status: "ok" }));
  assert.deepEqual(wrongStatus, { outcome: "unavailable", reason: "invalid_page_reader_response" });
});

test("caps publisher metadata and page text before returning source content to the agent", async () => {
  const payload = {
    ...publicPage(),
    description: "description ".repeat(200),
    publisherDeclaredAuthors: ["A".repeat(250), "B".repeat(250), "C", "D", "E", "F", "G"],
    publisherDeclaredName: "P".repeat(250),
    text: "financial disclosure ".repeat(2_000),
  };
  const result = await capturePublicResearchPage("https://issuer.example/filing", async () => fakeResponse(payload));
  assert.equal(result.outcome, "captured");
  assert.equal(result.page.description.length, 900);
  assert.equal(result.page.publisherDeclaredAuthors.length, 5);
  assert.equal(result.page.publisherDeclaredAuthors[0].length, 180);
  assert.equal(result.page.publisherDeclaredName.length, 180);
  assert.equal(result.page.publisherAttributionStatus, "self_declared_unverified");
  assert.equal(result.page.text.length, 18_000);
});
