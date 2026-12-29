import test from "node:test";
import assert from "node:assert/strict";
import { executePublicNewsResearch } from "../src/browser-agent-os/news-research-execution.mjs";
import { createSourceEvidenceIdempotencyKey, assertEvidenceSourceIdentity } from "../src/browser-agent-os/evidence-idempotency.mjs";
import { consumeVerifiedDataScoutBrief, verifyDataScoutNewsIntegrity } from "../src/browser-agent-os/verified-news-consumption.mjs";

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

test("source-bound evidence keys are deterministic, task-scoped and ignore URL fragments", async () => {
  const sourceA = RBI_URL + "?document=policy#section-a";
  const sourceAWithoutFragment = RBI_URL + "?document=policy";
  const sourceB = RBI_URL + "?document=statistics";
  const keyA = await createSourceEvidenceIdempotencyKey("task-1:public-news-search", sourceA);
  const keyARepeat = await createSourceEvidenceIdempotencyKey("task-1:public-news-search", sourceAWithoutFragment);
  const keyB = await createSourceEvidenceIdempotencyKey("task-1:public-news-search", sourceB);
  const otherTaskKey = await createSourceEvidenceIdempotencyKey("task-2:public-news-search", sourceA);

  assert.equal(keyA, keyARepeat, "URL fragments must not create separate evidence identities.");
  assert.notEqual(keyA, keyB, "Different publisher URLs must not share an evidence idempotency key.");
  assert.notEqual(keyA, otherTaskKey, "Evidence idempotency must remain task-scoped.");
  assert.match(keyA, /^source:[a-f0-9]{64}$/);
  assert.equal(assertEvidenceSourceIdentity(sourceA, sourceAWithoutFragment), true,
    "Evidence replay for the same canonical URL must remain idempotent.");
  assert.throws(() => assertEvidenceSourceIdentity(sourceA, sourceB), /different source URL/,
    "An idempotency key must not be reused for a different publisher URL.");
  assert.throws(() => assertEvidenceSourceIdentity(sourceA, "http://www.rbi.org.in/unsafe"),
    /HTTPS URL/,
    "Evidence source identity must reject non-HTTPS stored or requested values.");
});

test("a reordered public-news retry reuses evidence only for the same source URL", async () => {
  const sourceA = RBI_URL + "?document=policy";
  const sourceB = RBI_URL + "?document=statistics";
  const persisted = new Map();
  let nextFact = 1;

  async function runSearch(order, runId) {
    return executePublicNewsResearch({
      api: async (path, method, body) => {
        assert.equal(path, "/runtime/evidence");
        assert.equal(method, "POST");
        const existing = persisted.get(body.idempotencyKey);
        if (existing) {
          assert.equal(existing.sourceLocation, body.sourceLocation,
            "A retry must never reuse a fact stored for a different publisher URL.");
          return existing;
        }
        const record = {
          factId: "fact-source-" + nextFact++,
          sourceName: body.sourceName,
          publicationDate: body.publicationDate,
          eventDate: body.eventDate,
          claim: body.claim,
          sourceLocation: body.sourceLocation,
          retrievedAtUtc: body.retrievedAtUtc,
          verificationStatus: "unverified_news_lead",
        };
        persisted.set(body.idempotencyKey, record);
        return record;
      },
      agentId: "data-scout",
      missionId: "mission-source-order",
      taskId: "task-source-order-recovery",
      runId,
      query: "RBI policy update",
      searchImpl: async () => searchResponse(order.map((url, index) => ({
        title: "RBI public source " + (index + 1),
        url,
        snippet: "Unverified source excerpt.",
        engine: "test-search",
        publicationDate: "2026-12-09",
        publicationDateStatus: "available",
        retrievedAt: SEARCH_AT,
      }))),
      captureImpl: async url => pageCapture(url),
    });
  }

  const first = await runSearch([sourceA, sourceB], "run-source-order-first");
  const retried = await runSearch([sourceB, sourceA], "run-source-order-retry");
  const firstByUrl = new Map(first.result.evidence.map(item => [item.sourceLocation, item.factId]));
  const retryByUrl = new Map(retried.result.evidence.map(item => [item.sourceLocation, item.factId]));

  assert.equal(persisted.size, 2, "The retry must not create duplicate evidence rows.");
  assert.deepEqual([...retryByUrl.keys()].sort(), [sourceA, sourceB].sort());
  assert.deepEqual(retryByUrl, firstByUrl,
    "Each source must retain its own fact ID when the free-search result order changes.");
});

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
    agentId: "data-scout",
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
    newsEvidenceDiagnostics: [],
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


async function sha256(value) {
  const digest = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(value)));
  return "sha256:" + Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}

async function createVerifiedBriefFixture({ childVerificationStatus = "passed", riskPassed = true, autoDispatch = false } = {}) {
  const missionId = "mission-verified-news";
  const parentTaskId = "task-ux-parent";
  const scoutTaskId = "task-data-scout";
  const riskTaskId = "task-risk-review";
  const sourceRunId = "run-data-scout";
  const riskRunId = "run-risk-review";
  const sourceInvocationId = "inv-source-search";
  const riskInvocationId = "inv-risk-verify";
  const verificationId = "verification-news-source";
  const sourceArtifactId = "artifact-data-scout";
  const riskArtifactId = "artifact-risk-review";
  const query = "RBI policy update";
  const retrievedAtUtc = new Date().toISOString();
  const completedAt = retrievedAtUtc;
  const riskCompletedAt = new Date(Date.parse(retrievedAtUtc) + 1_000).toISOString();
  const expiresAt = new Date(Date.now() + 60 * 60 * 1000).toISOString();
  const publicationDate = "2026-12-09T18:00:00.000Z";
  const sourceName = "Reserve Bank of India";
  const sourceLocation = "https://www.rbi.org.in/Scripts/BS_PressReleaseDisplay.aspx";
  const claim = "Unverified public-page capture: RBI policy communication";
  const content = [
    "Retrieval mode: data_scout_public_news_search",
    "Event date: not supplied; not inferred.",
    "Claim truth: not assessed.",
    "Publisher authenticity: not authenticated.",
    "Captured public page text (unverified): policy communication text retained for review.",
  ].join("\n");
  const factBase = {
    sourceName,
    publicationDate,
    eventDate: null,
    claim,
    sourceLocation,
    retrievedAtUtc,
    content,
  };
  const evidence = {
    factId: "fact-news-source",
    missionId,
    taskId: scoutTaskId,
    agentId: "data-scout",
    ...factBase,
    freshness: { status: "fresh", expiresAt, ageSeconds: 0 },
    contentSha256: await sha256(factBase),
    verificationStatus: "unverified_public_page_capture",
  };
  const toolArguments = { query, requestedResultLimit: 3 };
  const toolOutput = {
    retrievalMode: "data_scout_public_news_search",
    eventDatePolicy: "not_inferred",
    claimTruthStatus: "not_assessed",
    publisherAuthenticityStatus: "not_authenticated",
    independentCorroborationPerformed: false,
    evidence: [{ factId: evidence.factId }],
  };
  const sourceOutput = {
    taskId: scoutTaskId,
    missionId,
    agentId: "data-scout",
    taskType: "finance_research",
    toolId: "public-web-search",
    toolArguments,
    toolOutput,
    evidenceFactIds: [evidence.factId],
  };
  const sourceArtifactHash = await sha256(sourceOutput);
  const sourceArtifact = {
    artifactId: sourceArtifactId,
    missionId,
    taskId: scoutTaskId,
    agentId: "data-scout",
    content: sourceOutput,
    contentHash: sourceArtifactHash,
    createdAt: completedAt,
  };
  const parentTask = {
    taskId: parentTaskId,
    missionId,
    agentId: "ux-intelligence",
    taskType: "news_research",
    status: "running",
    input: { requestType: "public_news_search", query, limit: 3, autoDispatch },
  };
  const childTask = {
    taskId: scoutTaskId,
    missionId,
    parentTaskId,
    agentId: "data-scout",
    taskType: "finance_research",
    status: "completed",
    verificationStatus: childVerificationStatus,
    completedAt,
    outputHash: sourceArtifactHash,
    input: {
      requestType: "owner_public_news_research",
      targetAgentId: "data-scout",
      query,
      limit: 3,
      autoDispatch,
    },
  };
  const sourceRun = {
    runId: sourceRunId,
    missionId,
    taskId: scoutTaskId,
    agentId: "data-scout",
    status: "completed",
    finishedAt: completedAt,
  };
  const sourceInvocation = {
    invocationId: sourceInvocationId,
    missionId,
    taskId: scoutTaskId,
    runId: sourceRunId,
    agentId: "data-scout",
    toolId: "public-web-search",
    status: "succeeded",
    inputHash: await sha256(toolArguments),
    outputHash: await sha256(toolOutput),
  };
  const reviewerTask = {
    taskId: riskTaskId,
    missionId,
    agentId: "risk-auditor",
    taskType: "risk_review",
    status: "completed",
    completedAt: riskCompletedAt,
    outputHash: "",
    input: { targetTaskId: scoutTaskId },
  };
  const reviewerRun = {
    runId: riskRunId,
    missionId,
    taskId: riskTaskId,
    agentId: "risk-auditor",
    status: "completed",
    finishedAt: riskCompletedAt,
  };
  const reviewerInvocationArgs = {
    targetTaskId: scoutTaskId,
    targetRunId: sourceRunId,
    targetArtifactId: sourceArtifactId,
    targetArtifactHash: sourceArtifactHash,
    reviewerTaskId: riskTaskId,
    reviewerRunId: riskRunId,
    reviewerAgentId: "risk-auditor",
    toolId: "evidence-validator",
  };
  const reviewerInputHash = await sha256(reviewerInvocationArgs);
  const checks = {
    artifactHashMatchesTask: true,
    evidenceLinksExist: true,
    calculationLinksExist: true,
    calculationHashesMatch: true,
    independentRecalculationsPass: true,
    sourceCandidateLineagePass: true,
    newsEvidenceContentHashesMatch: true,
    newsEvidenceOwnershipPass: true,
    newsSearchCaptureBoundaryPass: true,
    dataScoutNewsIntegrityPass: true,
    uxVerifiedDataScoutLineagePass: true,
    outputRequirementsPass: true,
  };
  const reviewerOutput = {
    summary: "Risk integrity checks completed.",
    verificationId,
    targetTaskId: scoutTaskId,
    targetRunId: sourceRunId,
    targetArtifactId: sourceArtifactId,
    targetArtifactHash: sourceArtifactHash,
    reviewerTaskId: riskTaskId,
    reviewerRunId: riskRunId,
    reviewerAgentId: "risk-auditor",
    reviewerInvocationId: riskInvocationId,
    reviewerToolId: "evidence-validator",
    passed: riskPassed,
    critical: false,
    checks,
    vetoId: null,
    evidenceFactIds: [evidence.factId],
    calculationIds: [],
  };
  const reviewerOutputHash = await sha256(reviewerOutput);
  reviewerTask.outputHash = reviewerOutputHash;
  const riskArtifact = {
    artifactId: riskArtifactId,
    missionId,
    taskId: riskTaskId,
    content: reviewerOutput,
    contentHash: reviewerOutputHash,
    createdAt: riskCompletedAt,
  };
  const receipt = {
    verificationId,
    missionId,
    taskId: scoutTaskId,
    targetRunId: sourceRunId,
    targetArtifactId: sourceArtifactId,
    targetArtifactHash: sourceArtifactHash,
    reviewerAgentId: "risk-auditor",
    reviewerTaskId: riskTaskId,
    reviewerRunId: riskRunId,
    reviewerToolId: "evidence-validator",
    reviewerInvocationId: riskInvocationId,
    reviewerInputHash,
    reviewerOutputHash,
    passed: riskPassed,
    critical: false,
    checks,
  };
  const riskInvocation = {
    invocationId: riskInvocationId,
    missionId,
    taskId: riskTaskId,
    runId: riskRunId,
    agentId: "risk-auditor",
    toolId: "evidence-validator",
    status: "succeeded",
    inputHash: reviewerInputHash,
    outputHash: reviewerOutputHash,
  };
  const artifacts = [sourceArtifact, riskArtifact];
  const api = async path => {
    if (path === "/missions?limit=120") return { missions: [{ missionId, tasks: [parentTask, childTask, reviewerTask] }] };
    if (path.startsWith("/artifacts?missionId=")) return { artifacts };
    if (path.startsWith("/evidence?missionId=")) return { evidence: [evidence] };
    if (path.startsWith("/verifications?missionId=")) return { verifications: [receipt] };
    if (path === "/runs?agentId=data-scout&limit=100") return { runs: [sourceRun] };
    if (path === "/runs?agentId=risk-auditor&limit=100") return { runs: [reviewerRun] };
    if (path === "/tool-invocations?taskId=" + scoutTaskId + "&limit=100") return { invocations: [sourceInvocation] };
    if (path === "/tool-invocations?taskId=" + riskTaskId + "&limit=100") return { invocations: [riskInvocation] };
    throw new Error("Unexpected test API route: " + path);
  };
  return {
    api, missionId, parentTaskId, scoutTaskId,
    records: {
      parentTask, childTask, reviewerTask,
      sourceArtifact, riskArtifact, evidence, sourceRun, reviewerRun,
      receipt, sourceInvocation, riskInvocation,
      sourceArtifactHash, completedAt,
    },
  };
}

test("Risk Auditor verifies UX parent lineage against the Data Scout artifact's own evidence IDs", async () => {
  const fixture = await createVerifiedBriefFixture();
  const rows = fixture.records;
  const evidenceFactIds = [rows.evidence.factId];
  const completedAt = new Date(Date.parse(rows.completedAt) + 2_000).toISOString();
  const parentToolOutput = {
    status: "ready",
    retrievalMode: "risk_reviewed_data_scout",
    dataScoutTaskId: fixture.scoutTaskId,
    dataScoutArtifactHash: rows.sourceArtifactHash,
    riskVerificationId: rows.receipt.verificationId,
    riskReviewerTaskId: rows.reviewerTask.taskId,
    sourceFactIds: evidenceFactIds,
    independentCorroborationPerformed: false,
    eventDatePolicy: "not_inferred",
    claimTruthStatus: "not_assessed",
    publisherAuthenticityStatus: "not_authenticated",
  };
  const parentOutput = {
    taskId: fixture.parentTaskId,
    missionId: fixture.missionId,
    agentId: "ux-intelligence",
    taskType: "news_research",
    toolOutput: parentToolOutput,
    evidenceFactIds,
  };
  const parentOutputHash = await sha256(parentOutput);
  const parentTask = {
    ...rows.parentTask,
    status: "completed",
    completedAt,
    output: parentOutput,
    outputHash: parentOutputHash,
  };
  const parentRun = {
    runId: "run-ux-parent",
    missionId: fixture.missionId,
    taskId: fixture.parentTaskId,
    agentId: "ux-intelligence",
    status: "completed",
    finishedAt: completedAt,
  };
  const parentArtifact = {
    artifactId: "artifact-ux-parent",
    missionId: fixture.missionId,
    taskId: fixture.parentTaskId,
    agentId: "ux-intelligence",
    content: parentOutput,
    contentHash: parentOutputHash,
    createdAt: completedAt,
  };

  const result = await verifyDataScoutNewsIntegrity({
    targetTask: parentTask,
    targetRun: parentRun,
    artifact: parentArtifact,
    evidence: [rows.evidence],
    allTasks: [parentTask, rows.childTask, rows.reviewerTask],
    allArtifacts: [parentArtifact, rows.sourceArtifact, rows.riskArtifact],
    allRuns: [parentRun, rows.sourceRun, rows.reviewerRun],
    allVerifications: [rows.receipt],
    allToolInvocations: [rows.sourceInvocation, rows.riskInvocation],
  });

  assert.equal(result.uxVerifiedDataScoutLineagePass, true);
  assert.equal(result.newsEvidenceOwnershipPass, true);
  assert.equal(result.newsSearchCaptureBoundaryPass, true);
  assert.equal(result.newsEvidenceContentHashesMatch, true);
  assert.deepEqual(result.newsEvidenceDiagnostics.map((item) => item.checks), [
    {
      taskIdMatches: true,
      accountableAgentIsDataScout: true,
      missionIdMatches: true,
      eventDateIsExplicitlyNull: true,
      contentIsNonEmpty: true,
      sourceUrlIsAllowlisted: true,
      retrievalTimestampIsUtc: true,
      evidenceIsFresh: true,
      contentHashMatchesPersistedFields: true,
      retrievalModeMarkerPresent: true,
      eventDatePolicyMarkerPresent: true,
      claimTruthMarkerPresent: true,
      publisherAuthenticityMarkerPresent: true,
    },
  ]);
});

test("UX consumes the exact Data Scout artifact only after its separate passing Risk receipt", async () => {
  const fixture = await createVerifiedBriefFixture();
  const consumed = await consumeVerifiedDataScoutBrief({
    api: fixture.api,
    agentId: "ux-intelligence",
    missionId: fixture.missionId,
    parentTaskId: fixture.parentTaskId,
    dataScoutTaskId: fixture.scoutTaskId,
    query: "RBI policy update",
  });
  assert.equal(consumed.toolId, "news-source-triage");
  assert.equal(consumed.result.status, "ready");
  assert.equal(consumed.result.retrievalMode, "risk_reviewed_data_scout");
  assert.equal(consumed.result.sourceCount, 1);
  assert.deepEqual(consumed.evidenceFactIds, ["fact-news-source"]);
  assert.equal(consumed.result.sources[0].eventDate, null);
  assert.equal(consumed.result.claimTruthStatus, "not_assessed");
  assert.equal(consumed.result.publisherAuthenticityStatus, "not_authenticated");
});

test("UX consumes the exact Data Scout artifact after Risk review for owner-enabled auto-dispatch", async () => {
  const fixture = await createVerifiedBriefFixture({ autoDispatch: true });
  const consumed = await consumeVerifiedDataScoutBrief({
    api: fixture.api,
    agentId: "ux-intelligence",
    missionId: fixture.missionId,
    parentTaskId: fixture.parentTaskId,
    dataScoutTaskId: fixture.scoutTaskId,
    query: "RBI policy update",
  });
  assert.equal(consumed.result.status, "ready");
  assert.deepEqual(consumed.evidenceFactIds, ["fact-news-source"]);
}); 

test("UX refuses a completed Data Scout child while its independent Risk review is pending", async () => {
  const fixture = await createVerifiedBriefFixture({ childVerificationStatus: "pending" });
  await assert.rejects(
    consumeVerifiedDataScoutBrief({
      api: fixture.api,
      agentId: "ux-intelligence",
      missionId: fixture.missionId,
      parentTaskId: fixture.parentTaskId,
      dataScoutTaskId: fixture.scoutTaskId,
      query: "RBI policy update",
    }),
    /incomplete, unverified/,
  );
});

test("UX refuses Data Scout evidence when the exact independent Risk receipt failed", async () => {
  const fixture = await createVerifiedBriefFixture({ riskPassed: false });
  await assert.rejects(
    consumeVerifiedDataScoutBrief({
      api: fixture.api,
      agentId: "ux-intelligence",
      missionId: fixture.missionId,
      parentTaskId: fixture.parentTaskId,
      dataScoutTaskId: fixture.scoutTaskId,
      query: "RBI policy update",
    }),
    /Expected exactly one passing Risk Auditor receipt/,
  );
});
