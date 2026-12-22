import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const source = await readFile(new URL("../src/free-web-research.tsx", import.meta.url), "utf8");

test("Free Web Research exposes stop controls for active search and page recovery", () => {
  assert.match(source, /function stopSearch\(\)/);
  assert.match(source, /function stopPageRecovery\(\)/);
  assert.match(source, /aria-label="Stop public web search"/);
  assert.match(source, /aria-label="Stop public page recovery"/);
  assert.match(source, /request\.cancelledByOwner = true/);
  assert.match(source, /setSearchLoading\(false\);[\s\S]*?request\.controller\.abort\(\)/,
    "the search UI returns to idle before the request abort is dispatched");
  assert.match(source, /setImportingUrl\(""\);[\s\S]*?request\.controller\.abort\(\)/,
    "page recovery UI returns to idle before the request abort is dispatched");
  assert.doesNotMatch(source.slice(source.indexOf("function stopSearch()"), source.indexOf("async function runSearch")),
    /searchRequestRef\.current = null/,
    "the request's own finally handler retires the cancelled search reference");
});

test("search and page recovery pass their owned AbortSignals to same-origin fetches", () => {
  assert.match(source, /searchRequestRef\.current = request/);
  assert.match(source, /importRequestRef\.current = request/);
  assert.equal((source.match(/signal: request\.controller\.signal/g) ?? []).length, 2);
  assert.match(source, /onTimeout: \(\) => request\.controller\.abort\(\)/);
});

test("cleanup aborts abandoned requests and late handlers cannot overwrite newer state", () => {
  assert.match(source, /const searchRequest = searchRequestRef\.current/);
  assert.match(source, /const importRequest = importRequestRef\.current/);
  assert.match(source, /searchRequestRef\.current = null/);
  assert.match(source, /importRequestRef\.current = null/);
  assert.match(source, /if \(searchRequestRef\.current === request\)/);
  assert.match(source, /if \(importRequestRef\.current === request\)/);
  assert.match(source, /searchRequest\?\.controller\.abort\(\)/);
  assert.match(source, /importRequest\?\.controller\.abort\(\)/);
});

test("late successful search and page responses cannot publish after stop or supersession", () => {
  assert.match(source, /if \(searchRequestRef\.current !== request \|\| request\.cancelledByOwner\) return;/);
  assert.match(source, /if \(importRequestRef\.current !== request \|\| request\.cancelledByOwner\) return;/);
});
