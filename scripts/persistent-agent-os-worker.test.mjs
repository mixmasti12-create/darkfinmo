import test from "node:test";
import assert from "node:assert/strict";
import { createPersistentAgentOSWorker, AGENT_OS_WORKER_IDENTITY_SQL } from "../agent-os/persistent-worker.mjs";

const VALID_ENV = Object.freeze({
  AGENT_OS_WORKER_ENABLED: "true",
  NEON_BRANCH_ID: "br-isolated-agent-worker",
  AGENT_OS_EXPECTED_BRANCH_ID: "br-isolated-agent-worker",
  AGENT_OS_WORKER_DATABASE_URL: "postgresql://darkfinmo_worker_login:secret@ep-isolated.ap-southeast-1.aws.neon.tech/neondb?sslmode=require",
  AGENT_OS_EXPECTED_DATABASE_HOST: "ep-isolated.ap-southeast-1.aws.neon.tech",
  AGENT_OS_EXPECTED_TRIGGER_NAME: "agent-os-worker",
  DATABASE_URL: "postgresql://neondb_owner:owner-secret@ep-isolated.ap-southeast-1.aws.neon.tech/neondb?sslmode=require",
  AGENT_OS_WORKER_ID: "test-worker",
  AGENT_OS_WORKER_LEASE_SECONDS: "120",
});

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

const DEFAULT_JOB = Object.freeze({
  job_id: "c5d0b563-8faf-40b8-99b3-7b5d673116fa",
  user_id: "4ad7c561-01e7-4ca4-a1ae-23ef3eb65f90",
  task_type: "finance_calculation",
  requested_agent_id: "quant-strategist",
  objective: "Calculate the percentage change from 100 to 110.",
  input_json: { operation: "percent_change", fromValue: 100, toValue: 110 },
  attempt_count: 1,
  max_attempts: 2,
  lease_token: "e3b49e03-6641-4c19-93af-3bcb3f27ad7d",
  lease_expires_at: "2026-12-02T12:00:00.000Z",
  consent_policy_version: "agent-os-background-v1",
  provider_class: "deterministic_only",
});

const DIGEST = "a".repeat(64);
const INVOCATION = Object.freeze({
  type: "schedule",
  invocationId: "trigger-invocation-1",
  trigger: { id: "trigger-test", name: "agent-os-worker" },
  data: { scheduledAt: "2026-12-02T06:00:00.000Z" },
});

function responseJson(response) {
  return response.json();
}

function makeHarness({
  env = VALID_ENV,
  identity = VALID_IDENTITY,
  job = DEFAULT_JOB,
  parseResult = { ok: true, invocation: INVOCATION },
  parseError,
  start = true,
  renew = true,
  shouldStop = [false, false, false],
  acknowledge = true,
  fail = true,
  complete = true,
  executeTask,
  checkpoints = [],
  checkpointSaved = true,
  createPoolError,
  logger,
} = {}) {
  const calls = [];
  const events = [];
  const eventLogger = logger ?? { info(line) { events.push(JSON.parse(line)); } };
  let poolCount = 0;
  let released = 0;
  let destroyed = 0;
  let parseCount = 0;
  let shouldStopIndex = 0;
  const client = {
    async query(sql, values = []) {
      calls.push({ sql: String(sql), values });
      if (sql === "SET ROLE agent_os_worker" || sql === "RESET ROLE") return { rows: [] };
      if (sql.includes("agent_os_worker_identity")) return { rows: [identity] };
      if (sql.includes("public.claim_agent_os_job")) return { rows: job ? [job] : [] };
      if (sql.includes("public.start_agent_os_job")) return { rows: [{ started: start }] };
      if (sql.includes("public.renew_agent_os_job_lease")) return { rows: [{ renewed: renew }] };
      if (sql.includes("public.list_agent_os_job_checkpoints")) return { rows: checkpoints };
      if (sql.includes("public.save_agent_os_job_checkpoint")) {
        return { rows: [{ result: { saved: checkpointSaved, duplicate: false } }] };
      }
      if (sql.includes("public.agent_os_job_should_stop")) {
        const value = shouldStop[Math.min(shouldStopIndex, shouldStop.length - 1)] ?? false;
        shouldStopIndex += 1;
        return { rows: [{ should_stop: value }] };
      }
      if (sql.includes("public.acknowledge_agent_os_job_cancel")) return { rows: [{ acknowledged: acknowledge }] };
      if (sql.includes("public.fail_agent_os_job")) return { rows: [{ failed: fail }] };
      if (sql.includes("public.complete_agent_os_job")) return { rows: [{ completed: complete }] };
      if (sql.includes("AS digest")) return { rows: [{ digest: DIGEST }] };
      throw new Error("Unexpected SQL in worker unit test: " + sql);
    },
    release(destroy = false) {
      released += 1;
      if (destroy) destroyed += 1;
    },
  };
  const pool = {
    async connect() {
      return client;
    },
  };
  const parseTriggerDelivery = async () => {
    parseCount += 1;
    if (parseError) throw parseError;
    return parseResult;
  };
  const handler = createPersistentAgentOSWorker({
    parseTriggerDelivery,
    createPool(connectionString) {
      poolCount += 1;
      assert.equal(connectionString, env.AGENT_OS_WORKER_DATABASE_URL);
      if (createPoolError) throw createPoolError;
      return pool;
    },
    now: () => new Date("2026-12-02T06:10:00.000Z"),
    executeTask,
    logger: eventLogger,
  });
  const request = new Request("https://function.example/run", { method: "POST", body: "{}" });
  return {
    handler,
    request,
    calls,
    pool,
    events,
    stats: () => ({ poolCount, released, destroyed, parseCount }),
    env,
  };
}

test("worker refuses methods and paths before parsing trigger deliveries or connecting to Postgres", async () => {
  const h = makeHarness();
  const get = await h.handler(new Request("https://function.example/run"), h.env);
  assert.equal(get.status, 405);

  const wrongPath = await h.handler(new Request("https://function.example/not-run", { method: "POST" }), h.env);
  assert.equal(wrongPath.status, 404);

  assert.deepEqual(h.stats(), { poolCount: 0, released: 0, destroyed: 0, parseCount: 0 });
});

test("worker authenticates schedule trigger deliveries and rejects invalid or unsupported deliveries", async () => {
  const invalid = makeHarness({ parseResult: { ok: false, error: "missing_header" } });
  const denied = await responseJson(await invalid.handler(invalid.request, invalid.env));
  assert.equal(denied.status, "invalid_trigger_delivery");
  assert.equal(denied.code, "missing_header");
  assert.equal(invalid.stats().poolCount, 0);

  const malformed = makeHarness({ parseResult: { ok: false, error: "invalid_body" } });
  assert.equal((await malformed.handler(malformed.request, malformed.env)).status, 400);

  const thrown = makeHarness({ parseError: new Error("bad delivery") });
  assert.equal((await thrown.handler(thrown.request, thrown.env)).status, 401);

  const storage = makeHarness({ parseResult: { ok: true, invocation: { ...INVOCATION, type: "storage_object_created" } } });
  assert.equal((await storage.handler(storage.request, storage.env)).status, 400);
  assert.equal(storage.stats().poolCount, 0);
});

test("worker is disabled unless enable flag, branch identity and a separate worker DB URL are present", async () => {
  const cases = [
    [{ ...VALID_ENV, AGENT_OS_WORKER_ENABLED: "false" }, "worker_disabled"],
    [{ ...VALID_ENV, NEON_BRANCH_ID: "br-production" }, "worker_branch_mismatch"],
    [{ ...VALID_ENV, AGENT_OS_EXPECTED_BRANCH_ID: "" }, "worker_branch_mismatch"],
    [{ ...VALID_ENV, AGENT_OS_WORKER_DATABASE_URL: "" }, "worker_database_credential_missing"],
    [{ ...VALID_ENV, AGENT_OS_WORKER_DATABASE_URL: VALID_ENV.DATABASE_URL }, "worker_database_credential_missing"],
    [{ ...VALID_ENV, AGENT_OS_WORKER_DATABASE_URL: "not a database URL" }, "worker_database_credential_invalid"],
    [{ ...VALID_ENV, AGENT_OS_WORKER_DATABASE_URL: "postgres://u:p@example.com/db?sslmode=require" }, "worker_database_credential_invalid"],
    [{ ...VALID_ENV, AGENT_OS_WORKER_DATABASE_URL: "postgres://u:p@ep-test.ap-southeast-1.aws.neon.tech/db?sslmode=disable" }, "worker_database_credential_invalid"],
    [{ ...VALID_ENV, AGENT_OS_WORKER_DATABASE_URL: "postgres://neondb_owner:p@ep-test.ap-southeast-1.aws.neon.tech/db?sslmode=require" }, "worker_database_credential_invalid"],
    [{ ...VALID_ENV, AGENT_OS_WORKER_DATABASE_URL: "postgres://agent_os_worker:p@ep-test.ap-southeast-1.aws.neon.tech/db?sslmode=require" }, "worker_database_credential_invalid"],
    [{ ...VALID_ENV, AGENT_OS_WORKER_DATABASE_URL: "postgres://agent_os_execution_owner:p@ep-test.ap-southeast-1.aws.neon.tech/db?sslmode=require" }, "worker_database_credential_invalid"],
    [{ ...VALID_ENV, AGENT_OS_WORKER_DATABASE_URL: "postgres://bad%zz:p@ep-test.ap-southeast-1.aws.neon.tech/db?sslmode=require" }, "worker_database_credential_invalid"],
    [{ ...VALID_ENV, AGENT_OS_WORKER_LEASE_SECONDS: "29" }, "worker_lease_config_invalid"],
    [{ ...VALID_ENV, AGENT_OS_WORKER_LEASE_SECONDS: "301" }, "worker_lease_config_invalid"],
    [{ ...VALID_ENV, AGENT_OS_WORKER_ID: "bad worker id" }, "worker_identity_invalid"],
  ];

  for (const [env, expectedCode] of cases) {
    const h = makeHarness({ env });
    const result = await responseJson(await h.handler(h.request, env));
    assert.equal(result.code, expectedCode);
    assert.equal(h.stats().poolCount, 0, expectedCode);
  }
});

test("worker verifies the actual login and effective Postgres roles before claiming a job", async () => {
  const badIdentities = [
    { ...VALID_IDENTITY, effective_role: "neondb_owner" },
    { ...VALID_IDENTITY, login_role: "neondb_owner" },
    { ...VALID_IDENTITY, login_role: "agent_os_execution_owner" },
    { ...VALID_IDENTITY, login_role: "agent_os_worker" },
    { ...VALID_IDENTITY, login_can_login: false },
    { ...VALID_IDENTITY, effective_can_login: true },
    { ...VALID_IDENTITY, effective_is_superuser: true },
    { ...VALID_IDENTITY, login_is_superuser: true },
    { ...VALID_IDENTITY, login_bypasses_rls: true },
    { ...VALID_IDENTITY, worker_member: false },
    { ...VALID_IDENTITY, owner_member: true },
    { ...VALID_IDENTITY, database_owner_member: true },
    { ...VALID_IDENTITY, public_schema_create: true },
    { ...VALID_IDENTITY, queue_select: true },
    { ...VALID_IDENTITY, queue_insert: true },
    { ...VALID_IDENTITY, queue_update: true },
    { ...VALID_IDENTITY, events_select: true },
    { ...VALID_IDENTITY, events_update: true },
    { ...VALID_IDENTITY, consent_select: true },
    { ...VALID_IDENTITY, slots_update: true },
    { ...VALID_IDENTITY, trading_strategy_runs_select: true },
    { ...VALID_IDENTITY, profiles_select: true },
    { ...VALID_IDENTITY, trading_paper_orders_select: true },
  ];

  for (const identity of badIdentities) {
    const h = makeHarness({ identity });
    const result = await responseJson(await h.handler(h.request, h.env));
    assert.equal(result.status, "worker_unavailable");
    assert.equal(result.code, "worker_database_role_invalid");
    assert.equal(h.calls.some(call => call.sql.includes("public.claim_agent_os_job")), false);
    assert.equal(h.stats().released, 1);
  }
  assert.match(AGENT_OS_WORKER_IDENTITY_SQL, /has_table_privilege\(session_user, 'public\.trading_paper_orders'/);
});

test("worker returns idle without modifying a queue when no authorized task is claimable", async () => {
  const h = makeHarness({ job: null });
  const result = await responseJson(await h.handler(h.request, h.env));
  assert.equal(result.status, "idle");
  assert.equal(result.invocationId, INVOCATION.invocationId);
  assert.equal(h.calls.some(call => call.sql.includes("public.start_agent_os_job")), false);
  assert.equal(h.calls.some(call => call.sql.includes("public.complete_agent_os_job")), false);
  assert.equal(h.stats().released, 1);
});

test("worker executes only a deterministic calculation and stores its hash-checked artifact", async () => {
  const h = makeHarness();
  const response = await h.handler(h.request, h.env);
  const result = await responseJson(response);

  assert.equal(response.status, 200);
  assert.equal(result.status, "completed");
  assert.equal(result.jobId, DEFAULT_JOB.job_id);
  assert.equal(result.attemptCount, 1);
  assert.equal(result.resultSha256, DIGEST);

  const completion = h.calls.find(call => call.sql.includes("public.complete_agent_os_job"));
  assert.ok(completion);
  assert.equal(completion.values[0], DEFAULT_JOB.job_id);
  const artifact = JSON.parse(completion.values[3]);
  assert.equal(artifact.executionMode, "deterministic_only");
  assert.equal(artifact.provenance.kind, "user_supplied_parameters");
  assert.equal(artifact.calculation.percentChange, 10);
  assert.equal(artifact.calculatedAt, "2026-12-02T06:10:00.000Z");

  assert.equal(h.calls.some(call => call.sql.includes("public.renew_agent_os_job_lease")), true);
  assert.equal(h.calls.some(call => call.sql.includes("AS digest")), true);
  assert.equal(h.calls.some(call => call.sql === "RESET ROLE"), true);
  assert.equal(h.stats().released, 1);
});

test("worker never substitutes a generative or research adapter for an unsupported task", async () => {
  const researchJob = {
    ...DEFAULT_JOB,
    task_type: "finance_research",
    requested_agent_id: "data-scout",
    provider_class: "public_sources_only",
    objective: "Research a financial market policy statement.",
    input_json: {
      query: "financial market policy statement",
      sourceUrl: "https://example.com/unapproved-report",
    },
  };
  const h = makeHarness({ job: researchJob });
  const result = await responseJson(await h.handler(h.request, h.env));
  assert.equal(result.status, "failed");
  assert.equal(result.failureCode, "source_rejected");

  const failure = h.calls.find(call => call.sql.includes("public.fail_agent_os_job"));
  assert.ok(failure);
  assert.equal(failure.values[3], "source_rejected");
  assert.equal(h.calls.some(call => call.sql.includes("public.complete_agent_os_job")), false);
});

test("worker reads and persists bounded per-step checkpoints before completing a task", async () => {
  const h = makeHarness({
    executeTask: async (_job, _clock, context) => {
      assert.equal(context.attemptCount, 1);
      assert.deepEqual(context.previousCheckpoints, []);
      await Promise.all([
        context.checkpoint("custom.step.one", "started", 20, { resumable: false }),
        context.checkpoint("custom.step.two", "started", 20, { resumable: false }),
      ]);
      await context.checkpoint("custom.step.one", "completed", 100, { resumable: true, output: "one" });
      return { schemaVersion: 1, outcome: "verified" };
    },
  });
  const response = await h.handler(h.request, h.env);
  const body = await responseJson(response);
  assert.equal(response.status, 200);
  assert.equal(body.status, "completed");
  const writes = h.calls.filter(call => call.sql.includes("public.save_agent_os_job_checkpoint"));
  assert.equal(writes.length, 5);
  assert.deepEqual(writes.map(call => call.values[3]), [1, 2, 3, 4, 5]);
  assert.deepEqual(writes.map(call => call.values[4]), [
    "worker.execution", "custom.step.one", "custom.step.two", "custom.step.one", "worker.result_validation",
  ]);
  assert.equal(h.calls.some(call => call.sql.includes("public.list_agent_os_job_checkpoints")), true);
});

test("worker makes previous attempt checkpoints available to its executor", async () => {
  const prior = [{
    attempt_count: 1, checkpoint_sequence: 2, agent_id: "quant-strategist",
    step_id: "finance.calculation", phase: "completed", progress: 100,
    state_json: { resumable: true, artifact: { schemaVersion: 1, resumed: true } },
  }];
  let seen;
  const h = makeHarness({
    checkpoints: prior,
    executeTask: async (_job, _clock, context) => { seen = context.previousCheckpoints; return { schemaVersion: 1, resumed: true }; },
  });
  const response = await h.handler(h.request, h.env);
  assert.equal(response.status, 200);
  assert.equal(seen.length, 1);
  assert.equal(seen[0].step_id, "finance.calculation");
});

test("worker never completes a task after a checkpoint lease rejection", async () => {
  const h = makeHarness({
    checkpointSaved: false,
    executeTask: async (_job, _clock, context) => {
      await context.checkpoint("custom.step", "completed", 100, { resumable: true });
      return { schemaVersion: 1, outcome: "must-not-complete" };
    },
  });
  const response = await h.handler(h.request, h.env);
  assert.equal(h.calls.some(call => call.sql.includes("public.complete_agent_os_job")), false);
  assert.notEqual(response.status, 200);
});

test("worker preserves provider rate-limit failures as retryable database failure codes", async () => {
  const rateLimitError = Object.assign(
    new Error("provider requested a retry after its rate limit window"),
    { code: "provider_rate_limited" },
  );
  const h = makeHarness({ executeTask: async () => { throw rateLimitError; } });
  const response = await h.handler(h.request, h.env);
  const result = await responseJson(response);

  assert.equal(response.status, 200);
  assert.equal(result.status, "failed");
  assert.equal(result.failureCode, "provider_rate_limited");

  const failure = h.calls.find(call => call.sql.includes("public.fail_agent_os_job"));
  assert.ok(failure);
  assert.equal(failure.values[3], "provider_rate_limited");
  assert.equal(h.calls.some(call => call.sql.includes("public.complete_agent_os_job")), false);
  assert.ok(h.events.some(event =>
    event.event === "job_failed" && event.failureCode === "provider_rate_limited"
  ));
});

test("worker reports lease loss when the task failure transition is rejected", async () => {
  const taskError = Object.assign(new Error("synthetic calculation failure"), { code: "output_invalid" });
  const h = makeHarness({
    fail: false,
    executeTask: async () => { throw taskError; },
  });
  const response = await h.handler(h.request, h.env);
  const result = await responseJson(response);

  assert.equal(response.status, 409);
  assert.equal(result.status, "lease_not_failed");
  assert.equal(result.jobId, DEFAULT_JOB.job_id);
  assert.ok(h.calls.some(call =>
    call.sql.includes("public.fail_agent_os_job") && call.values[3] === "output_invalid"
  ));
  assert.ok(h.events.some(event =>
    event.event === "job_lease_lost" && event.outcome === "lease_lost" && event.failureCode === "output_invalid"
  ));
  assert.equal(h.events.some(event => event.event === "job_failed"), false);
  assert.equal(h.calls.some(call => call.sql.includes("public.complete_agent_os_job")), false);
});

test("worker does not report an oversized result as failed when the database rejects the transition", async () => {
  const h = makeHarness({
    fail: false,
    executeTask: async () => ({ payload: "x".repeat(40_000) }),
  });
  const response = await h.handler(h.request, h.env);
  const result = await responseJson(response);

  assert.equal(response.status, 409);
  assert.equal(result.status, "lease_not_failed");
  const failure = h.calls.find(call => call.sql.includes("public.fail_agent_os_job"));
  assert.ok(failure);
  assert.equal(failure.values[3], "output_invalid");
  assert.equal(h.events.some(event => event.event === "job_failed"), false);
  assert.ok(h.events.some(event => event.event === "job_lease_lost" && event.outcome === "lease_lost"));
  assert.equal(h.calls.some(call => call.sql.includes("public.complete_agent_os_job")), false);
});

test("worker acknowledges cooperative cancellation and does not write a result", async () => {
  const h = makeHarness({ shouldStop: [false, true] });
  const result = await responseJson(await h.handler(h.request, h.env));
  assert.equal(result.status, "cancelled");
  assert.equal(h.calls.some(call => call.sql.includes("public.acknowledge_agent_os_job_cancel")), true);
  assert.equal(h.calls.some(call => call.sql.includes("AS digest")), false);
  assert.equal(h.calls.some(call => call.sql.includes("public.complete_agent_os_job")), false);
  assert.ok(h.events.some(event => event.event === "job_stopped" && event.outcome === "cancelled"));
});

test("worker stops when its lease cannot be renewed and does not run the task", async () => {
  let executed = false;
  const h = makeHarness({
    renew: false,
    shouldStop: [false],
    executeTask: async () => {
      executed = true;
      return {};
    },
  });
  const response = await h.handler(h.request, h.env);
  const result = await responseJson(response);
  assert.equal(response.status, 409);
  assert.equal(result.status, "lease_not_renewed");
  assert.equal(executed, false);
  assert.equal(h.calls.some(call => call.sql.includes("public.complete_agent_os_job")), false);
  assert.ok(h.events.some(event => event.event === "job_lease_lost" && event.outcome === "lease_lost"));
});

test("worker fails closed on pool creation errors and releases a claimed client", async () => {
  const h = makeHarness({ createPoolError: new Error("pool unavailable") });
  const response = await h.handler(h.request, h.env);
  const result = await responseJson(response);
  assert.equal(response.status, 503);
  assert.equal(result.status, "worker_unavailable");
  assert.equal(h.stats().poolCount, 1);
  assert.equal(h.stats().released, 0);
});


test("worker emits structured lifecycle logs without account, task-input or credential data", async () => {
  const h = makeHarness();
  const response = await h.handler(h.request, h.env);
  const result = await responseJson(response);

  assert.equal(result.status, "completed");
  const names = h.events.map(event => event.event);
  assert.ok(names.includes("invocation_accepted"));
  assert.ok(names.includes("worker_identity_verified"));
  assert.ok(names.includes("job_started"));
  assert.ok(names.includes("job_completed"));

  const startedEvent = h.events.find(event => event.event === "job_started");
  assert.match(startedEvent.jobHash, /^[0-9a-f]{16}$/);
  assert.equal(startedEvent.branchId, VALID_ENV.NEON_BRANCH_ID);
  assert.equal(startedEvent.taskType, "finance_calculation");
  assert.equal(startedEvent.attemptCount, 1);
  assert.equal(startedEvent.component, "darkfinmo.agent-os.worker");
  assert.equal(startedEvent.schemaVersion, 1);

  const serialized = JSON.stringify(h.events);
  for (const sensitive of [
    DEFAULT_JOB.job_id,
    DEFAULT_JOB.user_id,
    DEFAULT_JOB.objective,
    VALID_ENV.AGENT_OS_WORKER_DATABASE_URL,
    VALID_ENV.DATABASE_URL,
    "secret",
  ]) {
    assert.equal(serialized.includes(sensitive), false, `log output must not include ${sensitive}`);
  }
});

test("worker execution remains successful when the observability sink throws", async () => {
  const h = makeHarness({ logger: { info() { throw new Error("log sink unavailable"); } } });
  const response = await h.handler(h.request, h.env);
  const result = await responseJson(response);
  assert.equal(response.status, 200);
  assert.equal(result.status, "completed");
  assert.equal(h.stats().released, 1);
});


test("worker logs a cancellation that arrives after a task error without exposing the error", async () => {
  const h = makeHarness({
    shouldStop: [false, true],
    executeTask: async () => {
      throw new Error("private task details must never appear in worker logs");
    },
  });
  const response = await h.handler(h.request, h.env);
  const result = await responseJson(response);

  assert.equal(response.status, 200);
  assert.equal(result.status, "cancelled");
  assert.ok(h.events.some(event => event.event === "job_stopped" && event.outcome === "cancelled"));
  assert.equal(JSON.stringify(h.events).includes("private task details"), false);
  assert.equal(h.calls.some(call => call.sql.includes("public.fail_agent_os_job")), false);
});
