import test from "node:test";
import assert from "node:assert/strict";
import { executePublicNewsResearch } from "../src/browser-agent-os/news-research-execution.mjs";
import { verifyDataScoutNewsIntegrity } from "../src/browser-agent-os/verified-news-consumption.mjs";

const SEARCH_AT = "2026-12-10T10:00:00.000Z";
const PAGE_AT = "2026-12-10T10:02:00.000Z";
const RBI_URL = "https://www.rbi.org.in/Scripts/BS_PressReleaseDisplay.aspx";

function searchResponse(results) {
  return {
    query: "RBI policy update",
    provider: "Free public web search",
    searchNode: "fixed-test-search-node",
    retrievedAt: SEARCH_AT,
    timeRange: "week",
    newsOnlyFallback: false,
    warning: "Test search leads are unverified.",
    results,
  };
}

function pageCapture(url = RBI_URL) {
  return {
    outcome: "captured",
    page: {
      sourceUrl: url,
      finalUrl: url,
      canonicalUrl: url,
      title: "Reserve Bank of India policy communication",
      description: "A public central-bank policy communication.",
      publishedAt: "2026-12-09T18:00:00.000Z",
      publisherDeclaredAuthors: ["RBI Editorial Desk"],
      publisherDeclaredName: "Reserve Bank of India",
      publisherAttributionStatus: "self_declared_unverified",
      text: "The Reserve Bank of India published a policy communication covering financial conditions, the policy framework, supervisory considerations and other public information. This retrieved text is retained as unverified source material for independent review.",
      wordCount: 31,
      contentType: "text/html",
      retrievedAt: PAGE_AT,
      status: "extracted_unverified_public_page",
      limitation: "Publisher claims and identity have not been independently authenticated.",
    },
  };
}

test("Data Scout searches only approved public finance/news hosts and records page provenance", async () => {
  const writes = [];
  const captureCalls = [];
  const result = await executePublicNewsResearch({
    api: async (path, method, body) => {
      assert.equal(path, "/runtime/evidence");
      assert.equal(method, "POST");
      writes.push(body);
      return {
        factId: "fact-public-news-1",
        sourceName: body.sourceName,
        publicationDate: body.publicationDate,
        eventDate: body.eventDate,
        claim: body.claim,
        sourceLocation: body.sourceLocation,
        retrievedAtUtc: body.retrievedAtUtc,
        freshness: { status: "fresh", expiresAt: "2026-12-10T11:02:00.000Z" },
        verificationStatus: "unverified_news_lead",
      };
    },
    agentId: "data-scout",
    missionId: "mission-news-test",
    taskId: "task-news-test",
    runId: "run-news-test",
    query: "RBI policy update",
    limit: 3,
    searchImpl: async query => {
      assert.equal(query, "RBI policy update");
      return searchResponse([
        {
          title: "RBI policy communication",
          url: RBI_URL + "#top",
          snippet: "The RBI published a policy communication.",
          engine: "test-search",
          publicationDate: "2026-12-09",
          publicationDateStatus: "available",
          retrievedAt: SEARCH_AT,
        },
        {
          title: "Unapproved source lead",
          url: "https://attacker.example/market-news",
          snippet: "This result must not be captured.",
          engine: "test-search",
          publicationDate: null,
          publicationDateStatus: "not_provided",
          retrievedAt: SEARCH_AT,
        },
      ]);
    },
    captureImpl: async url => {
      captureCalls.push(url);
      return pageCapture(url);
    },
  });

  assert.equal(captureCalls.length, 1);
  assert.equal(captureCalls[0], RBI_URL);
  assert.equal(writes.length, 1);
  assert.equal(writes[0].agentId, "data-scout");
  assert.equal(writes[0].eventDate, null, "Search results must never invent event dates.");
  assert.equal(writes[0].publicationDate, "2026-12-09T18:00:00.000Z", "Page publication metadata remains separate from retrieval time.");
  assert.equal(writes[0].retrievedAtUtc, PAGE_AT);
  assert.match(writes[0].content, /Retrieval mode: data_scout_public_news_search/);
  assert.match(writes[0].content, /Event date: not supplied; not inferred/);
  assert.match(writes[0].content, /Claim truth: not assessed/);
  assert.match(writes[0].content, /Publisher authenticity: not authenticated/);
  assert.match(writes[0].content, /Captured public page text \(unverified\)/);

  assert.equal(result.toolId, "public-web-search");
  assert.deepEqual(result.evidenceFactIds, ["fact-public-news-1"]);
  assert.equal(result.result.retrievalMode, "data_scout_public_news_search");
  assert.equal(result.result.sourceCount, 1);
  assert.equal(result.result.capturedPageCount, 1);
  assert.equal(result.result.snippetOnlyCount, 0);
  assert.equal(result.result.excludedSourceLeads.length, 1);
  assert.equal(result.result.claimTruthStatus, "not_assessed");
  assert.equal(result.result.publisherAuthenticityStatus, "not_authenticated");
  assert.equal(result.result.independentCorroborationPerformed, false);
});

test("Data Scout preserves a timestamped search lead when the allowlisted page reader is unavailable", async () => {
  const writes = [];
  const result = await executePublicNewsResearch({
    api: async (_path, _method, body) => {
      writes.push(body);
      return { factId: "fact-snippet-only", sourceLocation: body.sourceLocation };
    },
    agentId: "data-scout",
    missionId: "mission-news-snippet",
    taskId: "task-news-snippet",
    runId: "run-news-snippet",
    query: "RBI policy update",
    searchImpl: async () => searchResponse([{
      title: "RBI policy communication",
      url: RBI_URL,
      snippet: "A bounded search-result excerpt, retained as an unverified lead.",
      engine: "test-search",
      publicationDate: "2026-12-09",
      publicationDateStatus: "available",
      retrievedAt: SEARCH_AT,
    }]),
    captureImpl: async () => ({ outcome: "unavailable", reason: "page_reader_timeout" }),
  });

  assert.equal(writes.length, 1);
  assert.equal(writes[0].eventDate, null);
  assert.equal(writes[0].retrievedAtUtc, SEARCH_AT);
  assert.match(writes[0].content, /Page capture status: search_snippet_only/);
  assert.match(writes[0].content, /Page text was not captured/);
  assert.equal(result.result.capturedPageCount, 0);
  assert.equal(result.result.snippetOnlyCount, 1);
  assert.equal(result.result.evidence[0].captureStatus, "search_snippet_only");
});

test("public-news research rejects unapproved hosts and never writes their results as evidence", async () => {
  let evidenceWrites = 0;
  await assert.rejects(
    executePublicNewsResearch({
      api: async () => { evidenceWrites += 1; return { factId: "unexpected" }; },
      agentId: "data-scout",
      missionId: "mission-news-deny",
      taskId: "task-news-deny",
      runId: "run-news-deny",
      query: "RBI policy update",
      searchImpl: async () => searchResponse([{
        title: "Unapproved",
        url: "https://attacker.example/financial-news",
        snippet: "Unapproved result.",
        retrievedAt: SEARCH_AT,
      }]),
      captureImpl: async () => {
        throw new Error("An unapproved URL must not reach the page reader.");
      },
    }),
    /no sources on DarkFinMo's finance\/news allowlist/,
  );
  assert.equal(evidenceWrites, 0);
});

test("public-news research enforces Data Scout ownership, task identity, query and result bounds", async () => {
  const common = {
    api: async () => ({ factId: "unused" }),
    agentId: "ux-intelligence",
    missionId: "mission",
    taskId: "task",
    runId: "run",
    query: "RBI policy update",
    searchImpl: async () => searchResponse([]),
  };
  await assert.rejects(
    executePublicNewsResearch({ ...common, agentId: "ux-intelligence" }),
    /Only Data Scout/,
  );
  await assert.rejects(
    executePublicNewsResearch({ ...common, query: "x" }),
    /2 to 240 characters/,
  );
  await assert.rejects(
    executePublicNewsResearch({ ...common, limit: 4 }),
    /limited to 1–3/,
  );
  await assert.rejects(
    executePublicNewsResearch({ ...common, missionId: "" }),
    /Mission, task and run IDs are required/,
  );
});


test("non-news Risk verification remains unaffected when its target artifact is absent", async () => {
  const result = await verifyDataScoutNewsIntegrity({
    targetTask: {
      taskId: "quant-task",
      missionId: "mission",
      agentId: "quant-strategist",
      taskType: "finance_calculation",
      input: {},
    },
    targetRun: null,
    artifact: null,
    evidence: [],
    allTasks: [],
    allArtifacts: [],
    allRuns: [],
    allVerifications: [],
    allToolInvocations: [],
  });
  assert.deepEqual(result, {
    applicable: false,
    dataScoutNewsIntegrityPass: true,
    uxVerifiedDataScoutLineagePass: true,
    newsEvidenceContentHashesMatch: true,
    newsEvidenceOwnershipPass: true,
    newsSearchCaptureBoundaryPass: true,
  });
});

test("a malformed Data Scout news target fails news integrity rather than throwing", async () => {
  const result = await verifyDataScoutNewsIntegrity({
    targetTask: {
      taskId: "news-task",
      missionId: "mission",
      agentId: "data-scout",
      taskType: "finance_research",
      input: { requestType: "owner_public_news_research" },
    },
    targetRun: null,
    artifact: null,
    evidence: [],
    allTasks: [],
    allArtifacts: [],
    allRuns: [],
    allVerifications: [],
    allToolInvocations: [],
  });
  assert.equal(result.applicable, true);
  assert.equal(result.dataScoutNewsIntegrityPass, false);
  assert.equal(result.newsEvidenceOwnershipPass, false);
  assert.equal(result.newsSearchCaptureBoundaryPass, false);
});
