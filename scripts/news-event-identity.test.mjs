import test from "node:test";
import assert from "node:assert/strict";
import { buildNewsEventGroups } from "../src/browser-agent-os/news-event-identity.mjs";

const article = (overrides = {}) => ({
  publisher: "Publisher A",
  title: "Central bank announces new monetary policy framework",
  claim: "The central bank announced a new monetary policy framework.",
  sourceLocation: "https://publisher-a.example/news/policy",
  publicationDate: "2026-12-04T09:00:00Z",
  eventDate: "2026-12-04",
  retrievedAtUtc: "2026-12-04T09:05:00Z",
  excerpt: "Source supplied excerpt.",
  ...overrides,
});

test("canonical URL duplicates are grouped while every source index and text variant remains visible", () => {
  const result = buildNewsEventGroups([
    article(),
    article({
      publisher: "Publisher B",
      title: "Central bank confirms new monetary policy framework",
      claim: "The central bank confirmed the framework after its policy meeting.",
      sourceLocation: "https://PUBLISHER-A.example/news/policy/?utm_source=wire&gclid=123#top",
    }),
  ]);
  assert.equal(result.groups.length, 1);
  const group = result.groups[0];
  assert.equal(group.identityBasis, "same-canonical-source-url");
  assert.equal(group.identityStatus, "duplicate-source-candidate");
  assert.deepEqual(group.sourceIndexes, [0, 1]);
  assert.equal(group.sourceCount, 2);
  assert.equal(group.duplicateSourceCopies, 1);
  assert.equal(group.claimTextDiffers, true);
  assert.equal(group.titleVariantCount, 2);
  assert.equal(group.verificationStatus, "unverified-grouping-candidate");
  assert.equal(result.sourceAssignments[1].eventId, group.eventId);
  assert.match(result.note, /not proof/);
});

test("exact headline and explicit event date form a cross-publisher event candidate", () => {
  const result = buildNewsEventGroups([
    article(),
    article({
      publisher: "Publisher B",
      sourceLocation: "https://publisher-b.example/world/central-bank",
      publicationDate: "2026-12-04T10:00:00Z",
    }),
  ]);
  assert.equal(result.groups.length, 1);
  assert.equal(result.groups[0].identityBasis, "exact-normalized-title-and-event-date");
  assert.equal(result.groups[0].identityStatus, "same-event-candidate");
  assert.equal(result.groups[0].distinctPublisherCount, 2);
  assert.deepEqual(result.groups[0].publishers, ["Publisher A", "Publisher B"]);
  assert.equal(result.groups[0].requiresReview, true);
});

test("explicit event grouping includes repeated source copies and reports from other publishers", () => {
  const result = buildNewsEventGroups([
    article(),
    article({ title: "Central bank announces new monetary policy framework", sourceLocation: "https://publisher-a.example/news/policy/?utm_campaign=mail" }),
    article({ publisher: "Publisher B", sourceLocation: "https://publisher-b.example/world/policy" }),
  ]);
  assert.equal(result.groups.length, 1);
  assert.equal(result.groups[0].sourceCount, 3);
  assert.equal(result.groups[0].distinctPublisherCount, 2);
  assert.equal(result.groups[0].duplicateSourceCopies, 1);
  assert.equal(result.groups[0].identityBasis, "exact-normalized-title-and-event-date");
});

test("similar but non-identical headlines are surfaced as related candidates and never auto-merged", () => {
  const result = buildNewsEventGroups([
    article({ title: "Central bank announces new monetary policy framework" }),
    article({
      publisher: "Publisher B",
      title: "Central bank announces new monetary policy plan",
      sourceLocation: "https://publisher-b.example/world/rate-framework",
    }),
  ]);
  assert.equal(result.groups.length, 2);
  assert.equal(result.relatedCandidates.length, 1);
  assert.equal(result.relatedCandidates[0].status, "related-candidate-not-merged");
  assert.equal(result.relatedCandidates[0].requiresHumanOrSourceReview, true);
});

test("reports without an explicit event date are not merged merely because headlines match", () => {
  const result = buildNewsEventGroups([
    article({ eventDate: null }),
    article({ eventDate: null, publisher: "Publisher B", sourceLocation: "https://publisher-b.example/other" }),
  ]);
  assert.equal(result.groups.length, 2);
  assert.ok(result.groups.every((group) => group.identityStatus === "single-report"));
});

test("unsafe URLs are not used as duplicate identities", () => {
  const result = buildNewsEventGroups([
    article({ title: "First unsupported example article about a policy", sourceLocation: "http://publisher.example/news" }),
    article({ title: "Second unsupported article about a separate matter", sourceLocation: "http://publisher.example/news", publisher: "Publisher B" }),
  ]);
  assert.equal(result.groups.length, 2);
  assert.ok(result.groups.every((group) => group.identityBasis === "single-report-no-safe-match"));
});

test("event IDs are stable for the same explicit event identity", () => {
  const first = buildNewsEventGroups([article(), article({ publisher: "Publisher B", sourceLocation: "https://publisher-b.example/news" })]);
  const second = buildNewsEventGroups([article({ publisher: "Publisher B", sourceLocation: "https://publisher-b.example/news" }), article()]);
  assert.equal(first.groups[0].eventId, second.groups[0].eventId);
});

test("explicit event calendar date is preserved when a timestamp includes a timezone offset", () => {
  const result = buildNewsEventGroups([
    article({ eventDate: "2026-12-04T00:30:00+05:30" }),
    article({
      eventDate: "2026-12-04",
      publisher: "Publisher B",
      sourceLocation: "https://publisher-b.example/event",
    }),
  ]);
  assert.equal(result.groups.length, 1);
  assert.equal(result.groups[0].eventDate, "2026-12-04");
});

test("invalid event dates are not normalized into invented dates", () => {
  const result = buildNewsEventGroups([
    article({ eventDate: "2026-02-31" }),
    article({ eventDate: "not a date", publisher: "Publisher B", sourceLocation: "https://publisher-b.example/other" }),
  ]);
  assert.equal(result.groups.length, 2);
  assert.ok(result.groups.every((group) => group.eventDate === null));
});
