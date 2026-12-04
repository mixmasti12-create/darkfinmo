import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { normalizeAgentOSCloudJob, AGENT_OS_CLOUD_JOB_TYPES } from "../src/browser-agent-os/cloud-queue-contract.mjs";

const read = path => readFile(new URL("../" + path, import.meta.url), "utf8");

test("cloud queue supports only the existing execution specialists and fixed task types", () => {
  assert.deepEqual(Object.keys(AGENT_OS_CLOUD_JOB_TYPES).sort(), [
    "finance_calculation", "finance_research", "forecast_review", "risk_review",
  ]);
  assert.equal(AGENT_OS_CLOUD_JOB_TYPES.finance_research.agentId, "data-scout");
  assert.equal(AGENT_OS_CLOUD_JOB_TYPES.finance_calculation.agentId, "quant-strategist");
  assert.equal(AGENT_OS_CLOUD_JOB_TYPES.risk_review.agentId, "risk-auditor");
  assert.equal(AGENT_OS_CLOUD_JOB_TYPES.forecast_review.agentId, "risk-auditor");
});

test("cloud queue normalizes bounded task requests as manual-only", () => {
  const job = normalizeAgentOSCloudJob({
    taskType: "finance_research",
    objective: "Review the current RBI policy statement and cite its official publication.",
    input: { sourceUrl: "https://rbi.org.in/" },
  });
  assert.equal(job.requestedAgentId, "data-scout");
  assert.equal(job.executionPolicy, "manual_only");
  assert.deepEqual(job.input, { sourceUrl: "https://rbi.org.in/" });
  assert.ok(Object.isFrozen(job));
});

test("cloud queue rejects mismatched agent identities and unsupported task types", () => {
  assert.throws(() => normalizeAgentOSCloudJob({
    taskType: "finance_research", requestedAgentId: "evolution-agent", objective: "Review an official source.",
  }), /does not match/);
  assert.throws(() => normalizeAgentOSCloudJob({
    taskType: "evolution_review", objective: "Review task outcomes.",
  }), /not supported/);
});

test("cloud queue rejects trade execution, secret access and production operations", () => {
  for (const objective of [
    "Execute a live buy order for ABC.",
    "Read API secrets from the user account.",
    "Run a shell command to install software.",
    "Make a production deployment.",
  ]) {
    assert.throws(() => normalizeAgentOSCloudJob({ taskType: "finance_research", objective }), /research and review tasks only/);
  }
});

test("cloud queue rejects sensitive input keys and excessive JSON", () => {
  assert.throws(() => normalizeAgentOSCloudJob({
    taskType: "finance_research", objective: "Review an official source.", input: { nested: { api_key: "not-allowed" } },
  }), /credentials or secret fields/);
  assert.throws(() => normalizeAgentOSCloudJob({
    taskType: "finance_research", objective: "Review an official source.", input: { text: "x".repeat(12_100) },
  }), /12 KB/);
  assert.throws(() => normalizeAgentOSCloudJob({
    taskType: "finance_research", objective: "Review an official source.", input: { nested: [[[[[[[{ value: 1 }]]]]]]] },
  }), /nested-object depth/);
});

test("cloud queue database migration is owner-scoped, append-only for events and manual-only", async () => {
  const migration = await read("db/migrations/0009_agent_os_job_queue.sql");
  for (const fragment of [
    "CREATE TABLE IF NOT EXISTS public.agent_os_job_queue",
    "DEFAULT public.current_user_id()",
    "REFERENCES neon_auth.\"user\"(id) ON DELETE CASCADE",
    "UNIQUE (user_id, idempotency_key)",
    "execution_policy text NOT NULL DEFAULT 'manual_only' CHECK (execution_policy = 'manual_only')",
    "GRANT SELECT, INSERT ON TABLE public.agent_os_job_queue TO authenticated",
    "GRANT SELECT ON TABLE public.agent_os_job_events TO authenticated",
    "FOR SELECT TO authenticated",
    "FOR INSERT TO authenticated",
    "CREATE OR REPLACE FUNCTION public.cancel_agent_os_job(p_job_id uuid)",
    "GRANT EXECUTE ON FUNCTION public.cancel_agent_os_job(uuid) TO authenticated",
    "SECURITY DEFINER",
    "AFTER INSERT OR UPDATE OF status",
  ]) assert.ok(migration.includes(fragment), "migration must include " + fragment);
  assert.ok(!/GRANT\s+(?:ALL|[^;]*UPDATE|[^;]*DELETE)[^;]*agent_os_job_queue/i.test(migration));
  assert.ok(!migration.includes("CREATE FUNCTION public.claim_agent_os_job"));
  assert.ok(!migration.includes("CREATE FUNCTION public.execute_agent_os_job"));
  assert.ok(!migration.includes("CREATE EXTENSION"));
});

test("cloud queue UI explains the bounded multi-source Data Scout input shape", async () => {
  const panel = await read("src/browser-agent-os/cloud-queue-panel.tsx");
  assert.ok(panel.includes("sourceUrls"));
  assert.ok(panel.includes("2–3 source bundle"));
  assert.ok(panel.includes("distinct official hosts"));
  assert.ok(panel.includes("does not run AI analysis"));
  assert.ok(panel.includes("https://rbi.org.in/"));
  assert.ok(panel.includes("https://sebi.gov.in/"));
});

test("cloud queue retries reuse the same idempotency key and clear the panel on account changes", async () => {
  const store = await read("src/workspace-store.ts");
  const panel = await read("src/browser-agent-os/cloud-queue-panel.tsx");
  assert.ok(store.includes("idempotencyKey: string = crypto.randomUUID()"));
  assert.ok(store.includes('.eq("idempotency_key", idempotencyKey)'));
  assert.ok(store.includes('errorCode === "23505"'));
  assert.ok(panel.includes("idempotencyKey.current ??= crypto.randomUUID()"));
  assert.ok(panel.includes('document.addEventListener("darkfinmo:account-signed-in"'));
  assert.ok(panel.includes('document.addEventListener("darkfinmo:account-signed-out"'));
  assert.ok(panel.includes("setJobs([])"));
  assert.ok(panel.includes("setEvents([])"));
});

test("cloud queue client pins every write/read to the verified signed-in account and uses RPC cancellation", async () => {
  const store = await read("src/workspace-store.ts");
  assert.ok(store.includes("normalizeAgentOSCloudJob"));
  assert.ok(store.includes('.from("agent_os_job_queue")'));
  assert.ok(store.includes('.from("agent_os_job_events")'));
  assert.ok(store.includes('.rpc("cancel_agent_os_job"'));
  const enqueueStart = store.indexOf("export async function enqueueAgentOSCloudJob(");
  const enqueueEnd = store.indexOf("\nexport async function listAgentOSCloudJobs(", enqueueStart);
  assert.ok(enqueueStart >= 0 && enqueueEnd > enqueueStart, "the authenticated cloud enqueue function exists");
  const enqueue = store.slice(enqueueStart, enqueueEnd);
  assert.match(enqueue, /const userId = await readAuthenticatedUserId\\(client\\)/);
  assert.match(enqueue, /assertAuthenticatedUserId\\(client, userId\\)/);
  assert.doesNotMatch(enqueue, /user_id\\s*:/, "the owner id is derived from the verified Neon Auth JWT, not supplied in the insert payload");
  assert.ok(store.includes("execution_policy: normalized.executionPolicy"));
  assert.ok(store.includes("assertAuthenticatedUserId(client, userId)"));
  assert.ok(store.includes('"agent_os_job_queue"'));
  assert.ok(store.includes('"agent_os_job_events"'));
});

test("persistent execution architecture records its safeguards without enabling a worker", async () => {
  const design = await read("docs/agent-os-persistent-core-execution-architecture-2026-12-02.md");
  const migration = await read("db/migrations/0009_agent_os_job_queue.sql");
  const server = await read("server.mjs");

  assert.match(design, /Status:\*\* Migrations .* applied to production Neon `main`/);
  assert.match(design, /explicit user consent attached to that exact job/);
  assert.match(design, /parseTriggerDelivery/);
  assert.match(design, /candidate `agent_os_worker` role/);
  assert.match(design, /No order generation, brokerage API, account credential use, real-money transaction/);
  assert.match(migration, /execution_policy text NOT NULL DEFAULT 'manual_only' CHECK \(execution_policy = 'manual_only'\)/);
  assert.ok(!migration.includes("claim_agent_os_job"));
  assert.ok(!migration.includes("execute_agent_os_job"));
  assert.ok(!server.includes("agent_os_job_queue"), "the current web server must not execute persistent queue jobs");
});
