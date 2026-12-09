import test from "node:test";
import assert from "node:assert/strict";
import { isApprovedFinanceOrNewsSourceUrl, safeFinanceOrNewsSourceUrl } from "../src/browser-agent-os/source-url-policy.mjs";

test("accepts the existing official finance and approved news host policy", () => {
  for (const url of [
    "https://www.rbi.org.in/Scripts/NotificationUser.aspx",
    "https://investor.nseindia.com/results",
    "https://www.sebi.gov.in/legal/circulars",
    "https://www.reuters.com/world/india/",
    "https://www.moneycontrol.com/news/business/",
  ]) {
    assert.equal(isApprovedFinanceOrNewsSourceUrl(url), true, url);
    assert.equal(safeFinanceOrNewsSourceUrl(url).protocol, "https:");
  }
});

test("rejects non-allowlisted hosts and deceptive host suffixes", () => {
  for (const url of [
    "https://unapproved.example/research-note",
    "https://rbi.org.in.attacker.example/notice",
    "https://notrbi.org.in/notice",
    "https://google.com/search?q=finance",
    "https://news.google.com/rss/articles/123",
  ]) {
    assert.equal(isApprovedFinanceOrNewsSourceUrl(url), false, url);
    assert.throws(() => safeFinanceOrNewsSourceUrl(url));
  }
});

test("rejects insecure, credentialed and nonstandard-port publisher URLs", () => {
  for (const url of [
    "http://rbi.org.in/notice",
    "https://user:pass@rbi.org.in/notice",
    "https://rbi.org.in:8443/notice",
    "not-a-url",
    42,
    null,
  ]) {
    assert.equal(isApprovedFinanceOrNewsSourceUrl(url), false);
    assert.throws(() => safeFinanceOrNewsSourceUrl(url));
  }
});

test("allowlist matching is case-insensitive and permits HTTPS subdomains only", () => {
  assert.equal(isApprovedFinanceOrNewsSourceUrl("https://NEWS.BBC.CO.UK/markets"), true);
  assert.equal(isApprovedFinanceOrNewsSourceUrl("https://bbc.co.uk.evil.example/markets"), false);
});
