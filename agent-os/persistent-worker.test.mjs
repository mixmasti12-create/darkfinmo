import test from "node:test";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
import { createPersistentAgentOSWorker, executePersistentAgentOSTask } from "./persistent-worker.mjs";
import { parseTriggerDelivery } from "@neon/functions/triggers";

const VALID_IDENTITY = Object.freeze({
  effective_role: "agent_os_worker",
  login_role: "darkfinmo_worker_login",
  login_can_login: true,
  login_is_superuser: false,
  login_bypasses_rls: false,
  login_can_create_db: false,
  login_can_create_role: false,
  effective_can_login: false,
  effective_is_superuser: false,
  effective_bypasses_rls: false,
  effective_can_create_db: false,
  effective_can_create_role: false,
  worker_member: true,
  owner_member: false,
  database_owner_member: false,
  public_schema_create: false,
  queue_select: false,
  queue_update: false,
  queue_delete: false,
  queue_insert: false,
  queue_truncate: false,
  queue_references: false,
  queue_trigger: false,
  events_select: false,
  events_insert: false,
  events_update: false,
  events_delete: false,
  events_truncate: false,
  consent_select: false,
  consent_insert: false,
  consent_update: false,
  consent_delete: false,
  slots_select: false,
  slots_update: false,
  snapshots_select: false,
  auth_context_select: false,
  profiles_select: false,
  watchlist_select: false,
  workspace_records_select: false,
  research_evidence_select: false,
  forecast_snapshots_select: false,
  forecast_outcomes_select: false,
  paper_accounts_select: false,
  paper_orders_select: false,
  trading_alerts_select: false,
  trading_paper_accounts_select: false,
  trading_paper_orders_select: false,
  trading_research_evidence_select: false,
  trading_strategy_runs_select: false,
});

const ENV = Object.freeze({
  AGENT_OS_WORKER_ENABLED: "true",
  AGENT_OS_EXPECTED_BRANCH_ID: "br-darkfinmo-test",
  NEON_BRANCH_ID: "br-darkfinmo-test",
  AGENT_OS_WORKER_ID: "test-worker",
  AGENT_OS_WORKER_LEASE_SECONDS: "120",
  AGENT_OS_WORKER_DATABASE_URL: "postgresql://agent_os_function_login:synthetic-password@ep-darkfinmo.aws-ap-southeast-1.aws.neon.tech/neondb?sslmode=require",
  AGENT_OS_EXPECTED_DATABASE_HOST: "ep-darkfinmo.aws-ap-southeast-1.aws.neon.tech",
  DATABASE_URL: "postgresql://neondb_owner:owner-password@ep-darkfinmo.aws-ap-southeast-1.aws.neon.tech/neondb?sslmode=require",
});

function scheduleRequest({ method = "POST", path = "/run", headerId = "trigger-invocation-1", body } = {}) {
  const payload = body ?? {
    version: 1,
    invocation_id: headerId,
    trigger: { type: "schedule", id: "trigger-test", name: "agent-os-worker" },
    data: { scheduled_at: "2026-12-02T00:00:00.000Z" },
  };
  const headers = new Headers({ "content-type": "application/json" });
  if (headerId !== null) headers.set("x-neon-trigger-invocation-id", headerId);
  return new Request(`https://worker.test${path}`, {
    method,
    headers,
    body: method === "GET" || method === "HEAD" ? undefined : JSON.stringify(payload),
  });
}

function calculationJob(overrides = {}) {
  return {
    job_id: "40f7e364-f8be-4b94-b1d0-f07d4ae53582",
    user_id: "2d94f0b5-1b8f-4452-a99c-38d16af0a4c7",
    task_type: "finance_calculation",
    requested_agent_id: "quant-strategist",
    objective: "Calculate a supplied long risk/reward setup.",
    input_json: { operation: "risk_reward", direction: "long", entry: 100, stopLoss: 95, target: 115 },
    attempt_count: 1,
    max_attempts: 2,
    lease_token: "a213e3db-9c3b-4a2f-91f2-1bc03ba8aaca",
    lease_expires_at: "2026-12-02T00:02:00.000Z",
    consent_policy_version: "agent-os-background-v1",
    provider_class: "deterministic_only",
    ...overrides,
  };
}

function harness({ job = calculationJob(), identity = VALID_IDENTITY, stops = [], start = true, renewed = true, completed = true, acknowledged = true, checkpoints = [], checkpointSaved = true, fetchImpl = globalThis.fetch, executeTask, taskTimeoutMs } = {}) {
  const calls = [];
  const released = [];
  let stopIndex = 0;
  const client = {
    async query(sql, values = []) {
      calls.push({ sql, values });
      if (sql.startsWith("SET ROLE ") || sql === "RESET ROLE") return { rows: [], rowCount: 0 };
      if (sql.includes("agent_os_worker_identity")) return { rows: [identity], rowCount: 1 };
      if (sql.includes("public.claim_agent_os_job")) return { rows: job ? [job] : [], rowCount: job ? 1 : 0 };
      if (sql.includes("public.start_agent_os_job")) return { rows: [{ started: start }], rowCount: 1 };
      if (sql.includes("public.agent_os_job_should_stop")) {
        const shouldStop = stops[Math.min(stopIndex, Math.max(0, stops.length - 1))] ?? false;
        stopIndex += 1;
        return { rows: [{ should_stop: shouldStop }], rowCount: 1 };
      }
      if (sql.includes("public.renew_agent_os_job_lease")) return { rows: [{ renewed }], rowCount: 1 };
      if (sql.includes("public.list_agent_os_job_checkpoints")) return { rows: checkpoints, rowCount: checkpoints.length };
      if (sql.includes("public.save_agent_os_job_checkpoint")) {
        return { rows: [{ result: { saved: checkpointSaved, duplicate: false } }], rowCount: 1 };
      }
      if (sql.includes("public.acknowledge_agent_os_job_cancel")) return { rows: [{ acknowledged }], rowCount: 1 };
      if (sql.includes("public.fail_agent_os_job")) return { rows: [{ failed: true }], rowCount: 1 };
      if (sql.includes("sha256(convert_to($1::jsonb::text")) return { rows: [{ digest: "a".repeat(64) }], rowCount: 1 };
      if (sql.includes("public.complete_agent_os_job")) return { rows: [{ completed }], rowCount: 1 };
      throw new Error("Unexpected worker SQL: " + sql);
    },
    release(destroy = false) {
      released.push(destroy);
    },
  };
  const createdPools = [];
  const worker = createPersistentAgentOSWorker({
    parseTriggerDelivery,
    createPool: async connectionString => {
      createdPools.push(connectionString);
      return { connect: async () => client };
    },
    now: () => new Date("2026-12-02T12:00:00.000Z"),
    fetchImpl,
    executeTask,
    taskTimeoutMs,
  });
  return { worker, calls, released, createdPools };
}

async function payload(response) {
  return response.json();
}

test("rejects methods and paths before parsing a trigger or opening a database connection", async () => {
  const h = harness();
  const method = await h.worker(scheduleRequest({ method: "GET" }), ENV);
  const path = await h.worker(scheduleRequest({ path: "/" }), ENV);
  assert.equal(method.status, 405);
  assert.equal((await payload(method)).status, "method_not_allowed");
  assert.equal(path.status, 404);
  assert.equal((await payload(path)).status, "not_found");
  assert.equal(h.createdPools.length, 0);
});

test("requires a genuine Neon trigger delivery header and matching invocation id", async () => {
  const h = harness();
  const missing = await h.worker(scheduleRequest({ headerId: null }), ENV);
  const mismatched = await h.worker(scheduleRequest({ headerId: "header-id", body: {
    version: 1,
    invocation_id: "different-body-id",
    trigger: { type: "schedule", id: "trigger-test", name: "agent-os-worker" },
    data: { scheduled_at: "2026-12-02T00:00:00.000Z" },
  } }), ENV);
  assert.equal(missing.status, 401);
  assert.equal(mismatched.status, 401);
  assert.equal(h.createdPools.length, 0);
});

test("rejects storage triggers and leaves worker disabled unless explicitly enabled", async () => {
  const h = harness();
  const storage = await h.worker(scheduleRequest({ body: {
    version: 1,
    invocation_id: "trigger-invocation-1",
    trigger: { type: "storage_object_created", id: "trigger-test", name: "agent-os-worker" },
    data: { bucket_name: "test", object_key: "file.txt" },
  } }), ENV);
  const wrongName = await h.worker(scheduleRequest({ body: {
    version: 1,
    invocation_id: "trigger-invocation-1",
    trigger: { type: "schedule", id: "trigger-test", name: "unapproved-schedule" },
    data: { scheduled_at: "2026-12-02T00:00:00.000Z" },
  } }), ENV);
  const disabled = await h.worker(scheduleRequest(), { ...ENV, AGENT_OS_WORKER_ENABLED: "false" });
  assert.equal(storage.status, 400);
  assert.equal((await payload(storage)).status, "unsupported_trigger_type");
  assert.equal(wrongName.status, 403);
  assert.equal((await payload(wrongName)).status, "unexpected_trigger");
  assert.equal(disabled.status, 503);
  assert.equal((await payload(disabled)).code, "worker_disabled");
  assert.equal(h.createdPools.length, 0);
});

test("fails closed on branch mismatch, missing dedicated DB credentials, and owner URL reuse", async () => {
  for (const override of [
    { NEON_BRANCH_ID: "br-production", AGENT_OS_EXPECTED_BRANCH_ID: "br-test" },
    { AGENT_OS_WORKER_DATABASE_URL: "" },
    { AGENT_OS_EXPECTED_DATABASE_HOST: "" },
    { AGENT_OS_EXPECTED_DATABASE_HOST: "ep-unrelated-branch.aws-ap-southeast-1.aws.neon.tech" },
    { AGENT_OS_WORKER_DATABASE_URL: ENV.DATABASE_URL },
    { AGENT_OS_WORKER_DATABASE_URL: "postgresql://neondb_owner:password@ep-test.aws-ap-southeast-1.aws.neon.tech/neondb?sslmode=require" },
    { AGENT_OS_WORKER_DATABASE_URL: "postgresql://agent_os_function_login:password@ep-test.aws-ap-southeast-1.aws.neon.tech/neondb?sslmode=disable" },
  ]) {
    const h = harness();
    const response = await h.worker(scheduleRequest(), { ...ENV, ...override });
    assert.equal(response.status, 503);
    assert.equal((await payload(response)).status, "blocked");
    assert.equal(h.createdPools.length, 0);
  }
});

test("rejects a login with elevated roles or direct access to user data before claiming work", async () => {
  for (const identity of [
    { ...VALID_IDENTITY, database_owner_member: true },
    { ...VALID_IDENTITY, owner_member: true },
    { ...VALID_IDENTITY, queue_select: true },
    { ...VALID_IDENTITY, profiles_select: true },
    { ...VALID_IDENTITY, login_bypasses_rls: true },
  ]) {
    const h = harness({ identity });
    const response = await h.worker(scheduleRequest(), ENV);
    assert.equal(response.status, 503);
    assert.equal((await payload(response)).code, "worker_database_role_invalid");
    assert.equal(h.calls.some(call => call.sql.includes("public.claim_agent_os_job")), false);
    assert.deepEqual(h.released, [false]);
  }
});

test("valid restricted worker with an empty queue returns idle", async () => {
  const h = harness({ job: null });
  const response = await h.worker(scheduleRequest(), ENV);
  const body = await payload(response);
  assert.equal(response.status, 200);
  assert.equal(body.status, "idle");
  assert.equal(body.branchId, ENV.NEON_BRANCH_ID);
  assert.equal(h.calls.some(call => call.sql.includes("public.claim_agent_os_job")), true);
  assert.deepEqual(h.released, [false]);
});

test("completes a deterministic finance calculation and persists a digest-checked artifact", async () => {
  const h = harness();
  const response = await h.worker(scheduleRequest(), ENV);
  const body = await payload(response);
  assert.equal(response.status, 200);
  assert.equal(body.status, "completed");
  assert.equal(body.jobId, calculationJob().job_id);
  assert.match(body.resultSha256, /^[0-9a-f]{64}$/);

  const completion = h.calls.find(call => call.sql.includes("public.complete_agent_os_job"));
  assert.ok(completion);
  const storedResult = JSON.parse(completion.values[3]);
  assert.equal(storedResult.executionMode, "deterministic_only");
  assert.equal(storedResult.provenance.kind, "user_supplied_parameters");
  assert.equal(storedResult.calculation.rewardToRiskRatio, 3);
  assert.equal(completion.values[4], "a".repeat(64));
  assert.deepEqual(h.released, [false]);
});

test("Data Scout collects a bounded allowlisted public finance source without claiming AI analysis", async () => {
  const html = '<html><head><title>RBI monetary policy statement</title>' +
    '<meta property="article:published_time" content="2026-12-01T10:30:00Z"></head><body>' +
    "The Reserve Bank of India monetary policy committee kept the repo rate at 6.5% in December 2026. ".repeat(8) +
    "</body></html>";
  const h = harness({
    job: calculationJob({
      task_type: "finance_research",
      requested_agent_id: "data-scout",
      provider_class: "public_sources_only",
      objective: "Research the RBI monetary policy interest rate statement.",
      input_json: {
        query: "RBI monetary policy interest rate statement",
        sourceUrl: "https://rbi.org.in/Scripts/BS_PressReleaseDisplay.aspx",
      },
    }),
    fetchImpl: async (url, options) => {
      assert.equal(url, "https://rbi.org.in/Scripts/BS_PressReleaseDisplay.aspx");
      assert.equal(options.redirect, "manual");
      return new Response(html, { status: 200, headers: { "content-type": "text/html; charset=utf-8" } });
    },
  });
  const response = await h.worker(scheduleRequest(), ENV);
  const body = await payload(response);
  assert.equal(response.status, 200);
  assert.equal(body.status, "completed");
  const completion = h.calls.find(call => call.sql.includes("public.complete_agent_os_job"));
  const artifact = JSON.parse(completion.values[3]);
  assert.equal(artifact.executionMode, "public_sources_only");
  assert.equal(artifact.reviewStatus, "source_collected_not_ai_summarized");
  assert.equal(artifact.provenance.externalModelUsed, false);
  assert.equal(artifact.source.title, "RBI monetary policy statement");
  assert.match(artifact.source.text, /Reserve Bank of India/);
  assert.match(artifact.source.sha256, /^[0-9a-f]{64}$/);
  assert.equal(artifact.source.publicationDate, "2026-12-01");
  assert.equal(artifact.source.publicationDateStatus, "metadata_extracted_not_independently_verified");
  assert.equal(artifact.evidenceReview.status, "candidate_claims_extracted_unverified");
  assert.equal(artifact.evidenceReview.candidateCount, 1);
  assert.equal(artifact.evidenceReview.candidates[0].numericMentions[0].raw, "6.5%");
  assert.equal(artifact.evidenceReview.crossSourceAgreement, "not_assessed");
  assert.equal(artifact.evidenceReview.crossSourceConflicts, "not_assessed");
  assert.ok(artifact.limitations.length >= 3);
});

test("Data Scout bundles up to three distinct official sources with bounded excerpts and full-text hashes", async () => {
  const requestedHosts = [];
  const longParagraph = "Official financial policy evidence and publication details. ".repeat(900);
  const labels = new Map([
    ["rbi.org.in", "RBI monetary policy statement"],
    ["sebi.gov.in", "SEBI market regulation circular"],
    ["www.sec.gov", "SEC issuer filing"],
  ]);
  const h = harness({
    job: calculationJob({
      task_type: "finance_research",
      requested_agent_id: "data-scout",
      provider_class: "public_sources_only",
      objective: "Compare official monetary policy and market regulation evidence.",
      input_json: {
        query: "official financial policy and market regulation",
        sourceUrls: [
          "https://rbi.org.in/press-release",
          "https://sebi.gov.in/legal/circular",
          "https://www.sec.gov/Archives/edgar/data/0000000000/index.json",
        ],
      },
    }),
    fetchImpl: async (url, options) => {
      const host = new URL(url).hostname;
      requestedHosts.push(host);
      assert.equal(options.redirect, "manual");
      const label = labels.get(host);
      assert.ok(label, "only the three supplied official hosts should be fetched");
      const html = '<html><head><title>' + label + '</title>' +
        '<meta property="article:published_time" content="2026-12-01T00:00:00Z"></head><body>' +
        "The market capitalization reached INR 123,456 crore in December 2026. " +
        longParagraph + label + "</body></html>";
      return new Response(html, { status: 200, headers: { "content-type": "text/html; charset=utf-8" } });
    },
  });

  const response = await h.worker(scheduleRequest(), ENV);
  const body = await payload(response);
  assert.equal(response.status, 200);
  assert.equal(body.status, "completed");
  assert.deepEqual(requestedHosts.sort(), ["rbi.org.in", "sebi.gov.in", "www.sec.gov"]);
  const completion = h.calls.find(call => call.sql.includes("public.complete_agent_os_job"));
  const artifact = JSON.parse(completion.values[3]);
  assert.equal(artifact.schemaVersion, 2);
  assert.equal(artifact.sourceCount, 3);
  assert.equal(artifact.sources.length, 3);
  assert.equal(artifact.provenance.kind, "allowlisted_public_finance_source_bundle");
  assert.deepEqual(artifact.provenance.sources.map(source => source.sourceIndex), [0, 1, 2]);
  assert.ok(artifact.provenance.sources.every(source => !Object.hasOwn(source, "url")));
  for (const provenance of artifact.provenance.sources) {
    assert.equal(artifact.sources[provenance.sourceIndex].url.startsWith("https://"), true);
    assert.equal(artifact.sources[provenance.sourceIndex].sha256, provenance.contentSha256);
  }
  assert.equal(artifact.provenance.externalModelUsed, false);
  assert.equal(artifact.reviewStatus, "source_collected_not_ai_summarized");
  assert.equal(artifact.evidenceReview.crossSourceAgreement, "not_assessed");
  assert.equal(artifact.evidenceReview.crossSourceConflicts, "not_assessed");
  assert.ok(artifact.evidenceReview.candidateCount >= 1);
  for (const source of artifact.sources) {
    assert.equal(source.text.length, 6000);
    assert.equal(source.textTruncated, true);
    assert.equal(source.extractedTextChars, 16000);
    assert.equal(source.publicationDate, "2026-12-01");
    assert.equal(source.publicationDateStatus, "metadata_extracted_not_independently_verified");
    assert.match(source.sha256, /^[0-9a-f]{64}$/);
    assert.ok(source.retrievedAt);
  }
  assert.ok(Buffer.byteLength(JSON.stringify(artifact), "utf8") <= 32 * 1024);
  assert.ok(artifact.limitations.some(value => value.includes("6,000 characters")));
});

test("Data Scout validates every source URL and bundle boundary before any network request", async () => {
  const validRbi = "https://rbi.org.in/report";
  const invalidBundles = [
    [validRbi, "https://example.com/report"],
    [validRbi, "https://rbi.org.in/another-report"],
    [validRbi, "https://sebi.gov.in/report", "https://www.sec.gov/filing", "https://federalreserve.gov/report"],
  ];

  for (const sourceUrls of invalidBundles) {
    let requests = 0;
    const h = harness({
      job: calculationJob({
        task_type: "finance_research",
        requested_agent_id: "data-scout",
        provider_class: "public_sources_only",
        objective: "Research official financial market policy.",
        input_json: { query: "financial market policy", sourceUrls },
      }),
      fetchImpl: async () => { requests += 1; return new Response("not used"); },
    });
    const body = await payload(await h.worker(scheduleRequest(), ENV));
    assert.equal(body.status, "failed");
    assert.equal(body.failureCode, "source_rejected");
    assert.equal(requests, 0);
  }

  let requests = 0;
  const conflict = harness({
    job: calculationJob({
      task_type: "finance_research",
      requested_agent_id: "data-scout",
      provider_class: "public_sources_only",
      objective: "Research RBI market policy.",
      input_json: {
        query: "RBI market policy",
        sourceUrl: validRbi,
        sourceUrls: [validRbi, "https://sebi.gov.in/report"],
      },
    }),
    fetchImpl: async () => { requests += 1; return new Response("not used"); },
  });
  const conflictBody = await payload(await conflict.worker(scheduleRequest(), ENV));
  assert.equal(conflictBody.status, "failed");
  assert.equal(conflictBody.failureCode, "source_rejected");
  assert.equal(requests, 0);
});

test("Data Scout rejects non-allowlisted URLs before making a network request", async () => {
  let requests = 0;
  const h = harness({
    job: calculationJob({
      task_type: "finance_research",
      requested_agent_id: "data-scout",
      provider_class: "public_sources_only",
      objective: "Research financial market policy.",
      input_json: { query: "financial market policy", sourceUrl: "https://example.com/report" },
    }),
    fetchImpl: async () => { requests += 1; return new Response("not used"); },
  });
  const body = await payload(await h.worker(scheduleRequest(), ENV));
  assert.equal(body.status, "failed");
  assert.equal(body.failureCode, "source_rejected");
  assert.equal(requests, 0);
});

test("Data Scout rejects cross-host redirects and preserves the source boundary", async () => {
  let requests = 0;
  const h = harness({
    job: calculationJob({
      task_type: "finance_research",
      requested_agent_id: "data-scout",
      provider_class: "public_sources_only",
      objective: "Research SEBI market regulation.",
      input_json: { query: "SEBI market regulation", sourceUrl: "https://sebi.gov.in/report" },
    }),
    fetchImpl: async () => {
      requests += 1;
      return new Response(null, { status: 302, headers: { location: "https://attacker.example/collect" } });
    },
  });
  const body = await payload(await h.worker(scheduleRequest(), ENV));
  assert.equal(body.status, "failed");
  assert.equal(body.failureCode, "source_rejected");
  assert.equal(requests, 1);
});

test("cooperatively acknowledges cancellation and clears the execution slot", async () => {
  const h = harness({ stops: [true], acknowledged: true });
  const response = await h.worker(scheduleRequest(), ENV);
  const body = await payload(response);
  assert.equal(response.status, 200);
  assert.equal(body.status, "cancelled");
  assert.equal(h.calls.some(call => call.sql.includes("public.acknowledge_agent_os_job_cancel")), true);
  assert.equal(h.calls.some(call => call.sql.includes("public.complete_agent_os_job")), false);
});

test("stops without completing when lease renewal fails and consent has been revoked", async () => {
  const h = harness({ renewed: false, stops: [false, true], acknowledged: false });
  const response = await h.worker(scheduleRequest(), ENV);
  const body = await payload(response);
  assert.equal(response.status, 200);
  assert.equal(body.status, "stopped");
  assert.equal(h.calls.some(call => call.sql.includes("public.complete_agent_os_job")), false);
});

test("does not execute or complete when the database start RPC rejects the lease", async () => {
  const h = harness({ start: false });
  const response = await h.worker(scheduleRequest(), ENV);
  assert.equal(response.status, 409);
  assert.equal((await payload(response)).status, "lease_not_started");
  assert.equal(h.calls.some(call => call.sql.includes("public.complete_agent_os_job")), false);
});

test("handles an incompatible trigger payload without touching Postgres", async () => {
  const h = harness();
  const response = await h.worker(scheduleRequest({ body: {
    version: 1,
    invocation_id: "trigger-invocation-1",
    trigger: { type: "unexpected", id: "trigger-test", name: "agent-os-worker" },
    data: {},
  } }), ENV);
  assert.equal(response.status, 400);
  assert.equal(h.createdPools.length, 0);
});

test("Data Scout resumes a completed source step from a safe canonical checkpoint", async () => {
  const source = {
    query: "RBI monetary policy statement",
    url: "https://rbi.org.in/Scripts/BS_PressReleaseDisplay.aspx",
    contentType: "text/html",
    title: "RBI monetary policy statement",
    retrievedAt: "2026-12-06T10:00:00.000Z",
    publicationDate: "2026-12-05T10:00:00.000Z",
    publicationDateStatus: "metadata_extracted_not_independently_verified",
    publicationDateSource: "article:published_time",
    text: "The Reserve Bank of India published its monetary policy statement. The policy rate was unchanged.",
    sourceSha256: createHash("sha256").update("The Reserve Bank of India published its monetary policy statement. The policy rate was unchanged.").digest("hex"),
  };
  let fetchCount = 0;
  const artifact = await executePersistentAgentOSTask({
    task_type: "finance_research", requested_agent_id: "data-scout",
    provider_class: "public_sources_only", objective: "Research the RBI monetary policy statement.",
    input_json: { query: "RBI monetary policy statement", sourceUrl: source.url },
  }, () => new Date("2026-12-06T11:00:00.000Z"), async () => {
    fetchCount += 1;
    throw new Error("A completed source checkpoint should avoid another fetch.");
  }, { previousCheckpoints: [{
    attempt_count: 1, checkpoint_sequence: 2, agent_id: "data-scout",
    step_id: "research.source.1", phase: "completed", progress: 100,
    state_json: { sourceUrl: source.url, resumable: true, source },
  }] });
  assert.equal(fetchCount, 0);
  assert.equal(artifact.source.url, source.url);
  assert.equal(artifact.source.text, source.text);
  assert.equal(artifact.provenance.contentSha256, source.sourceSha256);
});


test("Data Scout ignores URL-mismatched, query-mismatched, or hash-invalid source checkpoints and refetches", async () => {
  const sourceUrl = "https://rbi.org.in/Scripts/BS_PressReleaseDisplay.aspx";
  const query = "RBI monetary policy statement";
  const checkpointSource = {
    query,
    url: sourceUrl,
    contentType: "text/html",
    title: "Old RBI statement",
    retrievedAt: "2026-12-06T10:00:00.000Z",
    publicationDate: "2026-12-05",
    publicationDateStatus: "metadata_extracted_not_independently_verified",
    publicationDateSource: "article:published_time",
    text: "Old source text that must not be trusted after a checkpoint integrity mismatch.",
    sourceSha256: "b".repeat(64),
  };
  const corruptedSources = [
    { ...checkpointSource, url: "https://sebi.gov.in/another-source" },
    { ...checkpointSource, query: "A different research query" },
    { ...checkpointSource, text: checkpointSource.text + " altered after capture" },
    { ...checkpointSource, sourceSha256: "c".repeat(64) },
  ];

  for (const corruptedSource of corruptedSources) {
    let fetchCount = 0;
    const artifact = await executePersistentAgentOSTask({
      task_type: "finance_research",
      requested_agent_id: "data-scout",
      provider_class: "public_sources_only",
      objective: "Research the RBI monetary policy statement.",
      input_json: { query, sourceUrl },
    }, () => new Date("2026-12-08T10:00:00.000Z"), async (url) => {
      fetchCount += 1;
      assert.equal(url, sourceUrl);
      const html = "<html><head><title>Fresh RBI statement</title></head><body>" +
        "The Reserve Bank of India published a fresh monetary policy statement with the latest official context. ".repeat(2) +
        "</body></html>";
      return new Response(html, { status: 200, headers: { "content-type": "text/html; charset=utf-8" } });
    }, { previousCheckpoints: [{
      attempt_count: 1,
      checkpoint_sequence: 2,
      agent_id: "data-scout",
      step_id: "research.source.1",
      phase: "completed",
      progress: 100,
      state_json: { sourceUrl, resumable: true, source: corruptedSource },
    }] });

    assert.equal(fetchCount, 1, "an invalid saved source must be fetched again");
    assert.equal(artifact.source.url, sourceUrl);
    assert.equal(artifact.source.title, "Fresh RBI statement");
    assert.notEqual(artifact.source.text, checkpointSource.text);
    assert.match(artifact.source.sha256, /^[0-9a-f]{64}$/);
  }
});

test("Data Scout resumes a partially completed official-source bundle without refetching verified checkpoint content", async () => {
  const sourceUrls = [
    "https://rbi.org.in/press-release",
    "https://sebi.gov.in/legal/circular",
  ];
  const query = "official financial policy and market regulation";
  const checkpoints = [];
  let sequence = 0;
  let resolveFirstSourceCheckpoint;
  const firstSourceCheckpointSaved = new Promise(resolve => {
    resolveFirstSourceCheckpoint = resolve;
  });
  const job = {
    task_type: "finance_research",
    requested_agent_id: "data-scout",
    provider_class: "public_sources_only",
    objective: "Research official financial policy and market regulation.",
    input_json: { query, sourceUrls },
  };
  const htmlFor = title => "<html><head><title>" + title
    + "</title><meta property=\"article:published_time\" content=\"2026-12-07T00:00:00Z\"></head><body>"
    + ("Official source material for financial policy and market regulation. ").repeat(4)
    + "</body></html>";

  let firstAttemptRbiFetches = 0;
  let firstAttemptSebiFetches = 0;
  const firstAttempt = executePersistentAgentOSTask(job,
    () => new Date("2026-12-08T10:00:00.000Z"),
    async url => {
      const host = new URL(url).hostname;
      if (host === "rbi.org.in") {
        firstAttemptRbiFetches += 1;
        return new Response(htmlFor("RBI policy release"), {
          status: 200, headers: { "content-type": "text/html; charset=utf-8" },
        });
      }
      if (host === "sebi.gov.in") {
        firstAttemptSebiFetches += 1;
        await firstSourceCheckpointSaved;
        throw Object.assign(new Error("Synthetic interruption during the second source fetch."), { code: "source_timeout" });
      }
      throw new Error("Unexpected source host: " + host);
    },
    {
      checkpoint: async (stepId, phase, progress, stateJson) => {
        sequence += 1;
        checkpoints.push({
          attempt_count: 1,
          checkpoint_sequence: sequence,
          agent_id: "data-scout",
          step_id: stepId,
          phase,
          progress,
          state_json: stateJson,
        });
        if (stepId === "research.source.1" && phase === "completed") resolveFirstSourceCheckpoint();
        return { saved: true, duplicate: false };
      },
    });

  await assert.rejects(firstAttempt);
  assert.equal(firstAttemptRbiFetches, 1);
  assert.equal(firstAttemptSebiFetches, 1);
  assert.ok(checkpoints.some(row => row.step_id === "research.source.1" && row.phase === "completed"));
  assert.ok(checkpoints.some(row => row.step_id === "research.source.2" && row.phase === "started"));

  let resumedRbiFetches = 0;
  let resumedSebiFetches = 0;
  const resumedArtifact = await executePersistentAgentOSTask(job,
    () => new Date("2026-12-08T10:05:00.000Z"),
    async url => {
      const host = new URL(url).hostname;
      if (host === "rbi.org.in") {
        resumedRbiFetches += 1;
        return new Response(htmlFor("Unexpected duplicate RBI fetch"), {
          status: 200, headers: { "content-type": "text/html; charset=utf-8" },
        });
      }
      if (host === "sebi.gov.in") {
        resumedSebiFetches += 1;
        return new Response(htmlFor("SEBI circular"), {
          status: 200, headers: { "content-type": "text/html; charset=utf-8" },
        });
      }
      throw new Error("Unexpected source host: " + host);
    },
    { previousCheckpoints: checkpoints });

  assert.equal(resumedRbiFetches, 0, "the first source must be restored from its validated checkpoint");
  assert.equal(resumedSebiFetches, 1, "only the unfinished source should be fetched on retry");
  assert.equal(resumedArtifact.sourceCount, 2);
  assert.deepEqual(resumedArtifact.sources.map(source => new URL(source.url).hostname), ["rbi.org.in", "sebi.gov.in"]);
  assert.equal(resumedArtifact.reviewStatus, "source_collected_not_ai_summarized");
});

test("Quant Strategist reuses a completed deterministic calculation checkpoint", async () => {
  const artifact = {
    schemaVersion: 1, taskType: "finance_calculation", requestedAgentId: "quant-strategist",
    executionMode: "deterministic_only", providerClass: "deterministic_only",
    calculatedAt: "2026-12-06T10:00:00.000Z",
    provenance: { kind: "user_supplied_parameters", externalSources: [] },
    calculation: { operation: "risk_reward", rewardToRiskRatio: 3 },
  };
  const resumed = await executePersistentAgentOSTask({
    task_type: "finance_calculation", requested_agent_id: "quant-strategist",
    provider_class: "deterministic_only", objective: "Calculate a supplied long risk/reward setup.",
    input_json: { operation: "risk_reward", direction: "long", entry: 100, stopLoss: 95, target: 115 },
  }, () => new Date("2026-12-06T11:00:00.000Z"), undefined, {
    previousCheckpoints: [{
      attempt_count: 1, checkpoint_sequence: 2, agent_id: "quant-strategist",
      step_id: "finance.calculation", phase: "completed", progress: 100,
      state_json: { resumable: true, artifact },
    }],
  });
  assert.deepEqual(resumed, artifact);
});




test("worker enforces a bounded per-task deadline and fails without saving a completed result", async () => {
  let observedSignal;
  const h = harness({
    taskTimeoutMs: 10,
    executeTask: async (_job, _clock, context) => {
      observedSignal = context.signal;
      await new Promise(resolve => {
        if (observedSignal.aborted) {
          resolve();
          return;
        }
        observedSignal.addEventListener("abort", resolve, { once: true });
      });
      throw observedSignal.reason ?? new Error("Task execution deadline expired.");
    },
  });

  const response = await h.worker(scheduleRequest(), ENV);
  const body = await payload(response);
  assert.equal(response.status, 200);
  assert.equal(body.status, "failed");
  assert.equal(body.failureCode, "budget_exhausted");
  assert.equal(observedSignal.aborted, true);
  const failed = h.calls.find(call => call.sql.includes("public.fail_agent_os_job"));
  assert.ok(failed);
  assert.equal(failed.values[3], "budget_exhausted");
  assert.equal(h.calls.some(call => call.sql.includes("public.complete_agent_os_job")), false);
});

test("worker identity preflight treats an absent optional snapshot table as no granted access", async () => {
  const source = await readFile(new URL("./persistent-worker.mjs", import.meta.url), "utf8");
  const identitySql = source.split("const IDENTITY_SQL = `")[1]?.split("`;", 1)[0] ?? "";
  assert.ok(identitySql.includes(
    "COALESCE(has_table_privilege(session_user, to_regclass('public.agent_os_cloud_snapshots'), 'SELECT'), false) AS snapshots_select,",
  ));
});
