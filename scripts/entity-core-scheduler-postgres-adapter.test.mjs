import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import test from "node:test";
import { createEntityCoreSchedulerPostgresAdapter } from "../src/entity-core-scheduler-postgres-adapter.mjs";
import { runOneEntityCoreScheduledWorkItem } from "../src/entity-core-scheduler-manual-runner.mjs";
import {
  createEntityCoreSchedulerRiskReviewPayload,
  hashEntityCoreSchedulerRiskReviewPayload,
} from "../src/entity-core-scheduler-risk-review-payload.mjs";

const OWNER = "11111111-1111-4111-8111-111111111111";
const OTHER_OWNER = "99999999-9999-4999-8999-999999999999";
const WORKER_PRINCIPAL_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const FORGED_WORKER_PRINCIPAL_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const RISK_WORKER_PRINCIPAL_ID = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const DIGEST = "sha256:" + "a".repeat(64);
const NOW = "2026-12-22T00:00:00.000Z";
const ADMIN_URL = process.env.DARKFINMO_SCHEDULER_TEST_ADMIN_DATABASE_URL;
const SERVICE_URL = process.env.DARKFINMO_SCHEDULER_TEST_DATABASE_URL;

function isDisposableLocalUrl(value) {
  if (!value) return false;
  try {
    const url = new URL(value);
    return ["localhost", "127.0.0.1", "postgres"].includes(url.hostname)
      && url.pathname === "/darkfinmo_scheduler_test";
  } catch {
    return false;
  }
}

function envelope(overrides = {}) {
  const taskId = randomUUID();
  return {
    schema: "entity-core.scheduler-work-envelope.v1",
    schemaVersion: 1,
    taskId,
    ownerId: OWNER,
    rootTaskId: taskId,
    parentTaskId: null,
    conversationId: "scheduler-postgres-test",
    traceId: "trace-" + taskId,
    taskVersion: 1,
    planRevision: 1,
    agentId: "data-scout",
    supervisorAgentId: "commander",
    reviewerAgentId: "risk-auditor",
    requiresRiskReview: true,
    capabilityIds: ["general.public-web-research"],
    permissionCeiling: ["public.search.read"],
    toolAllowlist: ["public-search"],
    executionSurface: "entity_core_web",
    privacyClass: "owner_private",
    modelProfileId: null,
    createdAt: NOW,
    notBeforeAt: NOW,
    deadlineAt: "2026-12-22T01:00:00.000Z",
    maxAttempts: 3,
    idempotencyKey: randomUUID(),
    payloadDigest: DIGEST,
    checkpointVersion: 0,
    cancellationEpoch: 0,
    priority: 2,
    budget: {
      wallTimeMs: 60_000,
      maxToolInvocations: 4,
      maxNetworkBytes: 1_000_000,
      maxInputBytes: 16_000,
      maxOutputBytes: 32_000,
      maxModelTokens: 2_000,
    },
    evidenceRequirementIds: ["source-capture"],
    ...overrides,
  };
}

function enqueueCommand(value) {
  return {
    envelope: value,
    now: NOW,
    initialEvent: {
      eventId: randomUUID(),
      ownerId: value.ownerId,
      taskId: value.taskId,
      sequence: 1,
      taskVersion: 1,
      eventType: "task_enqueued",
      occurredAt: NOW,
      payloadDigest: value.payloadDigest,
    },
  };
}

async function tx(adapter, operation) {
  return adapter.transaction(operation, { isolationLevel: "serializable", readOnly: false });
}

const RISK_REVIEW_DIGEST = "sha256:" + "c".repeat(64);

async function runRiskAuditorTask(
  adapter,
  target,
  reviewedDeliverableDigest,
  workerId,
  { privacyClass = target.privacyClass, evidenceRefs, reviewPayload, allowIdle = false, notBeforeAt = NOW } = {},
) {
  const canonicalReviewPayload = createEntityCoreSchedulerRiskReviewPayload({
    reviewedTaskId: target.taskId,
    reviewedDeliverableDigest,
    evidenceRefs,
  });
  const riskReviewPayload = reviewPayload ?? canonicalReviewPayload;
  const riskReviewPayloadDigest = hashEntityCoreSchedulerRiskReviewPayload(riskReviewPayload);
  assert.equal(
    riskReviewPayloadDigest,
    hashEntityCoreSchedulerRiskReviewPayload(canonicalReviewPayload),
    "The Risk task payload must bind the exact task, deliverable digest and evidence set.",
  );

  const rootTaskId = target.parentTaskId ? target.rootTaskId : target.taskId;
  const parentTaskId = target.parentTaskId ?? target.taskId;
  const reviewEnvelope = envelope({
    rootTaskId,
    parentTaskId,
    conversationId: target.conversationId,
    traceId: "risk-review-" + randomUUID(),
    agentId: "risk-auditor",
    privacyClass,
    notBeforeAt,
    reviewerAgentId: null,
    requiresRiskReview: false,
    capabilityIds: [...target.capabilityIds],
    payloadDigest: riskReviewPayloadDigest,
  });
  const enqueued = await tx(adapter, (transaction) =>
    transaction.insertTaskAndReserveIdempotency(enqueueCommand(reviewEnvelope)));
  assert.equal(enqueued.outcome, "applied");

  const result = await runOneEntityCoreScheduledWorkItem({
    adapter,
    workerId,
    leaseDurationMs: 60_000,
    now: () => NOW,
    monotonicNow: (() => { let value = 0; return () => { value += 5; return value; }; })(),
    authorize: async (request) => ({
      allowed: true,
      ownerId: request.ownerId,
      taskId: request.taskId,
      purpose: request.purpose,
      decisionId: "risk-decision-" + request.purpose,
      evidenceRef: "evidence://risk-review/permission/" + request.purpose,
      checkedAt: NOW,
      grantedPermissions: [...request.permissionCeiling],
      grantedTools: [...request.toolAllowlist],
    }),
    loadPayload: async (request) => {
      assert.equal(request.payloadDigest, riskReviewPayloadDigest);
      return { payload: riskReviewPayload, payloadDigest: riskReviewPayloadDigest };
    },
    execute: async (request) => {
      assert.equal(request.record.agentId, "risk-auditor");
      assert.equal(request.record.requiresRiskReview, false);
      assert.deepEqual(request.payload, canonicalReviewPayload);
      return {
        deliverableDigest: RISK_REVIEW_DIGEST,
        evidenceRefs: ["evidence://risk-review/report/" + reviewEnvelope.taskId],
        riskReviewAttestation: {
          status: "passed",
          reviewerAgentId: "risk-auditor",
          reviewedTaskId: target.taskId,
          reviewedDeliverableDigest,
          reviewId: "risk-review-" + reviewEnvelope.taskId,
        },
        usage: {
          toolInvocations: 1,
          networkBytes: 0,
          inputBytes: 256,
          outputBytes: 512,
          modelTokens: 0,
        },
      };
    },
  });
  if (result.status === "idle" && allowIdle) {
    return Object.freeze({ ...result, requestedTaskId: reviewEnvelope.taskId });
  }
  assert.equal(result.status, "completed");
  assert.equal(result.taskId, reviewEnvelope.taskId);
  return Object.freeze({ ...result, requestedTaskId: reviewEnvelope.taskId });
}


test("PostgreSQL scheduler adapter passes durable conformance against a disposable PostgreSQL 18 database", {
  skip: !isDisposableLocalUrl(ADMIN_URL) || !isDisposableLocalUrl(SERVICE_URL)
    ? "Set both scheduler test database URLs to the disposable localhost test database."
    : false,
}, async (t) => {
  const admin = new Pool({ connectionString: ADMIN_URL, max: 2 });
  const pool = new Pool({ connectionString: SERVICE_URL, max: 8 });
  let adapter;
  let workerPool;
  let riskPool;
  let riskAdapter;
  try {
    const fixture = await readFile(new URL("./fixtures/entity-core-scheduler-postgres-base.sql", import.meta.url), "utf8");
    const migration = await readFile(new URL("../db/migrations/0024_entity_core_scheduler_durable_state.sql", import.meta.url), "utf8");
    const principalMigration = await readFile(new URL("../db/migrations/0025_entity_core_scheduler_worker_principals.sql", import.meta.url), "utf8");
    const riskProvenanceMigration = await readFile(new URL("../db/migrations/0026_entity_core_scheduler_risk_provenance.sql", import.meta.url), "utf8");
    await admin.query(fixture);
    // Create a realistically over-privileged but non-superuser role through
    // neondb_owner itself. PostgreSQL grants the creator ADMIN OPTION on the
    // new role; the migration must safely downgrade it using Neon owner grants.
    const ownerClient = await pool.connect();
    try {
      // Role attributes are not inherited in PostgreSQL. The Neon project
      // owner must explicitly SET ROLE neon_superuser to create or alter roles.
      await ownerClient.query("SET ROLE neon_superuser");
      await ownerClient.query(
        `CREATE ROLE darkfinmo_entity_core_scheduler_service
           LOGIN CREATEDB CREATEROLE BYPASSRLS INHERIT PASSWORD 'unsafe-scheduler-role-only'`,
      );
      await ownerClient.query("RESET ROLE");

      // Seed an unsafe membership: the project owner can inherit and delegate
      // the service role. Migration 0024 must reduce this to SET-only.
      await ownerClient.query("SET ROLE neon_superuser");
      await ownerClient.query(
        `GRANT darkfinmo_entity_core_scheduler_service TO neondb_owner
           WITH INHERIT TRUE, SET TRUE, ADMIN TRUE`,
      );
      // Also seed an unrelated principal; the migration must reject it rather
      // than silently retaining an unauthorized way into the service role.
      await ownerClient.query(
        "GRANT darkfinmo_entity_core_scheduler_service TO authenticated",
      );
      await ownerClient.query("RESET ROLE");
      await assert.rejects(
        ownerClient.query(migration),
        /unexpected role membership/i,
        "migration must reject unauthorized principals already attached to the service role",
      );
      await ownerClient.query("ROLLBACK");

      // Remove the test-only unauthorized membership and apply the migration.
      await ownerClient.query("SET ROLE neon_superuser");
      await ownerClient.query(
        "REVOKE darkfinmo_entity_core_scheduler_service FROM authenticated",
      );
      await ownerClient.query("RESET ROLE");

      // The migration itself temporarily switches into neon_superuser only
      // for role DDL, then must restore the original project-owner identity.
      await ownerClient.query(migration);
      await ownerClient.query(principalMigration);
      await ownerClient.query(riskProvenanceMigration);
      await ownerClient.query("SET ROLE neon_superuser");
      await ownerClient.query("CREATE ROLE darkfinmo_scheduler_test_worker LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS PASSWORD $$scheduler-test-worker-only$$");
      await ownerClient.query("CREATE ROLE darkfinmo_scheduler_test_risk_worker LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS PASSWORD $$scheduler-test-risk-only$$");
      await ownerClient.query("GRANT darkfinmo_entity_core_scheduler_service TO darkfinmo_scheduler_test_worker WITH INHERIT FALSE, SET TRUE, ADMIN FALSE");
      await ownerClient.query("GRANT darkfinmo_entity_core_scheduler_service TO darkfinmo_scheduler_test_risk_worker WITH INHERIT FALSE, SET TRUE, ADMIN FALSE");
      await ownerClient.query("RESET ROLE");
      await ownerClient.query(
        "INSERT INTO public.entity_core_scheduler_worker_principals (principal_id, login_role, agent_id, active) VALUES ($1,$2,$3,true),($4,$5,$6,true)",
        [WORKER_PRINCIPAL_ID, "darkfinmo_scheduler_test_worker", "data-scout", RISK_WORKER_PRINCIPAL_ID, "darkfinmo_scheduler_test_risk_worker", "risk-auditor"],
      );
      const restoredIdentity = await ownerClient.query(
        "SELECT current_user AS current_user, session_user AS session_user",
      );
      assert.deepEqual(restoredIdentity.rows[0], {
        current_user: "neondb_owner",
        session_user: "neondb_owner",
      }, "migration must restore the application-object owner after role DDL");
    } finally {
      ownerClient.release();
    }

    const serviceRole = await admin.query(
      `SELECT r.rolcanlogin, r.rolsuper, r.rolcreatedb, r.rolcreaterole, r.rolbypassrls,
              r.rolreplication, r.rolinherit, (a.rolpassword IS NULL) AS password_cleared
         FROM pg_roles r
         JOIN pg_authid a ON a.oid = r.oid
        WHERE r.rolname = 'darkfinmo_entity_core_scheduler_service'`,
    );
    assert.deepEqual(serviceRole.rows[0], {
      rolcanlogin: false,
      rolsuper: false,
      rolcreatedb: false,
      rolcreaterole: false,
      rolbypassrls: false,
      rolreplication: false,
      rolinherit: false,
      password_cleared: true,
    }, "migration 0024 must downgrade an unsafe pre-existing non-superuser role");

    const membership = await admin.query(
      `SELECT m.admin_option, m.inherit_option, m.set_option
         FROM pg_auth_members m
         JOIN pg_roles granted ON granted.oid = m.roleid
         JOIN pg_roles member ON member.oid = m.member
        WHERE granted.rolname = 'darkfinmo_entity_core_scheduler_service'
          AND member.rolname = 'neondb_owner'`,
    );
    assert.deepEqual(membership.rows, [{
      admin_option: false,
      inherit_option: false,
      set_option: true,
    }], "neondb_owner must use explicit SET ROLE and must not inherit or delegate the service role");

    workerPool = new Pool({
      connectionString: "postgresql://darkfinmo_scheduler_test_worker:scheduler-test-worker-only@127.0.0.1:5432/darkfinmo_scheduler_test",
      max: 8,
    });
    riskPool = new Pool({
      connectionString: "postgresql://darkfinmo_scheduler_test_risk_worker:scheduler-test-risk-only@127.0.0.1:5432/darkfinmo_scheduler_test",
      max: 8,
    });
    adapter = createEntityCoreSchedulerPostgresAdapter({
      pool: workerPool,
      getOwnerId: async () => OWNER,
      now: () => new Date(NOW),
    });
    riskAdapter = createEntityCoreSchedulerPostgresAdapter({
      pool: riskPool,
      getOwnerId: async () => OWNER,
      now: () => new Date(NOW),
    });

    await t.test("unregistered owner database sessions cannot claim work even when they supply a worker label", async () => {
      const ownerAdapter = createEntityCoreSchedulerPostgresAdapter({ pool, getOwnerId: async () => OWNER, now: () => new Date(NOW) });
      await assert.rejects(
        tx(ownerAdapter, (transaction) => transaction.claimNextEligibleTask({ workerId: WORKER_PRINCIPAL_ID, now: NOW, leaseDurationMs: 60_000, expectedControlEpoch: 0 })),
        (error) => error?.code === "worker_principal_unverified",
        "a caller-supplied UUID cannot turn the owner DB login into a worker principal",
      );
    });

    await t.test("a registered database login cannot claim under a forged worker label", async () => {
      await assert.rejects(
        tx(adapter, (transaction) => transaction.claimNextEligibleTask({ workerId: FORGED_WORKER_PRINCIPAL_ID, now: NOW, leaseDurationMs: 60_000, expectedControlEpoch: 0 })),
        (error) => error?.code === "worker_identity_mismatch",
        "a registered login may act only as its database-mapped principal",
      );
    });

    await t.test("a worker login cannot modify the owner-administered principal registry", async () => {
      const client = await workerPool.connect();
      try {
        await client.query("SET ROLE darkfinmo_entity_core_scheduler_service");
        await assert.rejects(
          client.query("UPDATE public.entity_core_scheduler_worker_principals SET active=false, revoked_at=now() WHERE principal_id=$1", [WORKER_PRINCIPAL_ID]),
          (error) => error?.code === "42501",
          "the scheduler service role must be read-only against principal registration",
        );
      } finally {
        try { await client.query("RESET ROLE"); } catch { /* Preserve any earlier test failure. */ }
        client.release();
      }
    });

    await t.test("recovery reads execute inside a database-enforced serializable read-only transaction", async () => {
      const snapshot = await adapter.transaction(async (transaction) => {
        assert.equal(transaction.readOnly, true);
        const controlState = await transaction.readControlState();
        const records = await transaction.listRecoverableTasks({
          ownerId: OWNER,
          now: NOW,
          limit: 50,
        });
        return { controlState, records };
      }, { isolationLevel: "serializable", readOnly: true });

      assert.deepEqual(snapshot.controlState, { controlEpoch: 0, paused: false, stopped: false });
      assert.deepEqual(snapshot.records, []);
      await assert.rejects(
        adapter.transaction(
          (transaction) => transaction.compareAndSetControlState({
            expectedControlEpoch: 0,
            nextState: { paused: true, stopped: false },
            event: {},
          }),
          { isolationLevel: "serializable", readOnly: true },
        ),
        (error) => error?.code === "25006" || /read-only transaction/i.test(error?.message ?? ""),
        "PostgreSQL must reject scheduler mutations on a READ ONLY transaction.",
      );
    });

    let taskA;
    let taskB;
    let claimed;
    let rollbackTask;
    let taskC;

    await t.test("enqueue atomically writes the canonical task, scheduler envelope and initial event", async () => {
      const command = enqueueCommand(envelope());
      taskA = command.envelope;
      const result = await tx(adapter, (transaction) => transaction.insertTaskAndReserveIdempotency(command));
      assert.equal(result.outcome, "applied");
      assert.equal(result.duplicate, false);
      assert.equal(result.record.taskId, taskA.taskId);
      assert.equal(result.record.ownerId, OWNER);
      assert.equal(result.record.status, "queued");
      assert.equal(result.record.schedulerVersion, 1);
      assert.equal(result.record.eventSequence, 1);
      assert.equal(result.record.controlEpoch, 0,
        "durable scheduler reads expose the owner control epoch at record level for recovery assessment");

      const duplicate = await tx(adapter, (transaction) => transaction.insertTaskAndReserveIdempotency(command));
      assert.equal(duplicate.outcome, "applied");
      assert.equal(duplicate.duplicate, true);
      assert.equal(duplicate.record.taskId, taskA.taskId);

      const conflicting = {
        ...command,
        envelope: { ...command.envelope, payloadDigest: "sha256:" + "b".repeat(64) },
        initialEvent: { ...command.initialEvent, payloadDigest: "sha256:" + "b".repeat(64) },
      };
      await assert.rejects(
        tx(adapter, (transaction) => transaction.insertTaskAndReserveIdempotency(conflicting)),
        /idempotency key was reused for different task content/i,
      );

      const events = await tx(adapter, (transaction) => transaction.readTaskEvents({ ownerId: OWNER, taskId: taskA.taskId }));
      assert.equal(events.length, 1);
      assert.equal(events[0].eventType, "task_enqueued");
      assert.equal(events[0].eventId, command.initialEvent.eventId);
      assert.equal(events[0].payloadDigest, DIGEST);

      const stored = await admin.query(
        "SELECT objective,plan_json FROM public.entity_core_tasks WHERE task_id=$1",
        [taskA.taskId],
      );
      assert.equal(stored.rows[0].objective, "Execute bounded capability general.public-web-research.");
      assert.equal(stored.rows[0].plan_json, null);
    });

    await t.test("database rejects reviewed terminal states without a persisted Risk attestation", async () => {
      const riskAuditorEnvelope = envelope({
        agentId: "risk-auditor",
        reviewerAgentId: null,
        requiresRiskReview: false,
        // This row exists only to assert the database completion constraint.
        // Keep it out of the subsequent concurrent-claim queue.
        notBeforeAt: "2026-12-22T00:30:00.000Z",
      });
      const inserted = await tx(adapter, (transaction) =>
        transaction.insertTaskAndReserveIdempotency(enqueueCommand(riskAuditorEnvelope)));
      assert.equal(inserted.outcome, "applied");

      const assertReviewReceiptRequired = async (taskId) => {
        await assert.rejects(
          admin.query(
            `UPDATE public.entity_core_scheduler_task_state
                SET scheduler_status='completed', terminal_at=$3::timestamptz
              WHERE user_id=$1 AND task_id=$2`,
            [OWNER, taskId, NOW],
          ),
          (error) => error?.code === "23514"
            && error?.constraint === "entity_core_scheduler_task_state_completed_review_check",
        );
      };
      await assertReviewReceiptRequired(taskA.taskId);
      await assertReviewReceiptRequired(riskAuditorEnvelope.taskId);
      await assert.rejects(
        admin.query(
          `UPDATE public.entity_core_scheduler_task_state SET risk_review_receipt=$3::jsonb WHERE user_id=$1 AND task_id=$2`,
          [OWNER, riskAuditorEnvelope.taskId, JSON.stringify({ status: "passed", reviewerAgentId: "risk-auditor", reviewId: "missing-task-binding" })],
        ),
        (error) => error?.code === "23514" && error?.constraint === "entity_core_scheduler_task_state_receipt_check",
        "the forward migration must reject a Risk Auditor receipt without the reviewed task and digest",
      );
      // Force this constraint-only fixture out of the claim queue. The row is
      // deliberately not part of the concurrency or completion scenarios.
      await admin.query(
        `UPDATE public.entity_core_scheduler_task_state
            SET not_before_at=$3::timestamptz
          WHERE user_id=$1 AND task_id=$2`,
        [OWNER, riskAuditorEnvelope.taskId, "2026-12-22T00:30:00.000Z"],
      );
      const deferred = await admin.query(
        "SELECT not_before_at FROM public.entity_core_scheduler_task_state WHERE user_id=$1 AND task_id=$2",
        [OWNER, riskAuditorEnvelope.taskId],
      );
      assert.equal(deferred.rows[0].not_before_at.toISOString(), "2026-12-22T00:30:00.000Z");
    });

    await t.test("an interrupted enqueue rolls back canonical task, sidecar and event together", async () => {
      const command = enqueueCommand(envelope());
      rollbackTask = command.envelope;
      await assert.rejects(
        tx(adapter, async (transaction) => {
          await transaction.insertTaskAndReserveIdempotency(command);
          throw new Error("synthetic transaction interruption");
        }),
        /synthetic transaction interruption/,
      );
      const missing = await tx(adapter, (transaction) =>
        transaction.readTask({ ownerId: OWNER, taskId: rollbackTask.taskId }));
      assert.equal(missing, null);
      const canonical = await admin.query("SELECT task_id FROM public.entity_core_tasks WHERE task_id=$1", [rollbackTask.taskId]);
      assert.equal(canonical.rowCount, 0);
    });

    await t.test("owner isolation prevents another account from reading the first owner's task", async () => {
      const otherAdapter = createEntityCoreSchedulerPostgresAdapter({
        pool,
        getOwnerId: async () => OTHER_OWNER,
        now: () => new Date(NOW),
      });
      const hidden = await tx(otherAdapter, (transaction) =>
        transaction.readTask({ ownerId: OTHER_OWNER, taskId: taskA.taskId }));
      assert.equal(hidden, null);
      await assert.rejects(
        tx(otherAdapter, (transaction) => transaction.readTask({ ownerId: OWNER, taskId: taskA.taskId })),
        /requested owner does not match|owner scope/i,
      );
    });

    await t.test("two concurrent claim transactions cannot receive the same task lease", async () => {
      const claim = () => tx(adapter, (transaction) => transaction.claimNextEligibleTask({
        workerId: WORKER_PRINCIPAL_ID,
        now: NOW,
        leaseDurationMs: 60_000,
        expectedControlEpoch: 0,
      }));
      const results = await Promise.allSettled([claim(), claim()]);
      const successful = results.filter((item) => item.status === "fulfilled" && item.value !== null);
      assert.equal(successful.length, 1);
      claimed = successful[0].value;
      assert.equal(claimed.record.taskId, taskA.taskId);
      assert.equal(claimed.record.status, "leased");
      assert.equal(claimed.lease.fencingToken, 1);

      const staleWrite = await tx(adapter, (transaction) => transaction.compareAndSetTaskAndAppendEvent({
        fence: {
          ownerId: OWNER, taskId: taskA.taskId,
          expectedTaskVersion: claimed.record.schedulerVersion,
          expectedState: "leased",
          leaseId: claimed.lease.leaseId,
          fencingToken: claimed.lease.fencingToken - 1,
          cancellationEpoch: claimed.lease.cancellationEpoch,
          controlEpoch: claimed.lease.controlEpoch,
          deadlineAt: claimed.record.deadlineAt,
        },
        nextState: "running",
        patch: { startedAt: NOW, lease: claimed.lease },
        event: {
          eventId: randomUUID(), ownerId: OWNER, taskId: taskA.taskId,
          sequence: claimed.record.eventSequence + 1,
          taskVersion: claimed.record.schedulerVersion + 1,
          eventType: "task_started", occurredAt: NOW, payloadDigest: DIGEST,
        },
      }));
      assert.equal(staleWrite.outcome, "conflict");
      assert.equal(staleWrite.currentTaskVersion, claimed.record.schedulerVersion);

      assert.ok(results.some((item) => item.status === "fulfilled" && item.value === null)
        || results.some((item) => item.status === "rejected" && item.reason?.code === "serialization_conflict"));
    });

    await t.test("fenced state updates, checkpoints and Risk-reviewed completion commit atomically", async () => {
      const startEvent = {
        eventId: randomUUID(), ownerId: OWNER, taskId: taskA.taskId,
        sequence: claimed.record.eventSequence + 1,
        taskVersion: claimed.record.schedulerVersion + 1,
        eventType: "task_started", occurredAt: NOW, payloadDigest: DIGEST,
      };
      const started = await tx(adapter, (transaction) => transaction.compareAndSetTaskAndAppendEvent({
        fence: {
          ownerId: OWNER, taskId: taskA.taskId,
          expectedTaskVersion: claimed.record.schedulerVersion,
          expectedState: "leased",
          leaseId: claimed.lease.leaseId,
          fencingToken: claimed.lease.fencingToken,
          cancellationEpoch: claimed.lease.cancellationEpoch,
          controlEpoch: claimed.lease.controlEpoch,
          deadlineAt: claimed.record.deadlineAt,
        },
        nextState: "running",
        patch: { startedAt: NOW, lease: claimed.lease },
        event: startEvent,
      }));
      assert.equal(started.outcome, "applied");
      assert.equal(started.record.status, "running");
      assert.equal(started.record.schedulerVersion, claimed.record.schedulerVersion + 1);

      const checkpointEvent = {
        eventId: randomUUID(), ownerId: OWNER, taskId: taskA.taskId,
        sequence: started.record.eventSequence + 1,
        taskVersion: started.record.schedulerVersion + 1,
        eventType: "task_checkpointed", occurredAt: NOW, payloadDigest: DIGEST,
      };
      const checkpoint = await tx(adapter, (transaction) => transaction.appendCheckpointAndTransition({
        fence: {
          ownerId: OWNER, taskId: taskA.taskId,
          expectedTaskVersion: started.record.schedulerVersion,
          expectedState: "running",
          leaseId: claimed.lease.leaseId,
          fencingToken: claimed.lease.fencingToken,
          cancellationEpoch: claimed.lease.cancellationEpoch,
          controlEpoch: claimed.lease.controlEpoch,
          deadlineAt: started.record.deadlineAt,
        },
        checkpointRef: "checkpoint://scheduler-test/1",
        checkpointDigest: DIGEST,
        checkpointVersion: 1,
        event: checkpointEvent,
      }));
      assert.equal(checkpoint.outcome, "applied");
      assert.equal(checkpoint.record.status, "checkpointed");
      assert.equal(checkpoint.record.checkpointVersion, 1);
      assert.equal(checkpoint.record.checkpointDigest, DIGEST);

      const targetEvidenceRefs = [...new Set([
        ...checkpoint.record.evidenceRefs,
        "evidence://source-1",
        "evidence://risk-review-1",
      ])];
      const reviewTask = await runRiskAuditorTask(
        riskAdapter, taskA, DIGEST, RISK_WORKER_PRINCIPAL_ID,
        { evidenceRefs: targetEvidenceRefs },
      );
      const completionFence = {
        ownerId: OWNER, taskId: taskA.taskId,
        expectedTaskVersion: checkpoint.record.schedulerVersion,
        expectedState: "checkpointed",
        leaseId: claimed.lease.leaseId,
        fencingToken: claimed.lease.fencingToken,
        cancellationEpoch: claimed.lease.cancellationEpoch,
        controlEpoch: claimed.lease.controlEpoch,
        deadlineAt: checkpoint.record.deadlineAt,
      };
      const forgedReceiptEvent = {
        eventId: randomUUID(), ownerId: OWNER, taskId: taskA.taskId,
        sequence: checkpoint.record.eventSequence + 1,
        taskVersion: checkpoint.record.schedulerVersion + 1,
        eventType: "task_completed", occurredAt: NOW, payloadDigest: DIGEST,
      };
      await assert.rejects(
        tx(adapter, (transaction) => transaction.completeTaskAndAppendEvidence({
          fence: completionFence,
          deliverableDigest: DIGEST,
          evidenceRefs: targetEvidenceRefs,
          requiresRiskReview: true,
          riskReviewReceipt: {
            status: "passed", reviewerAgentId: "risk-auditor",
            taskId: taskA.taskId, deliverableDigest: DIGEST, reviewId: "caller-forged",
          },
          event: forgedReceiptEvent,
        })),
        /Free-form Risk receipts are not accepted/,
      );

      const downgradedPrivacyReview = await runRiskAuditorTask(
        riskAdapter, taskA, DIGEST, RISK_WORKER_PRINCIPAL_ID,
        { privacyClass: "public", evidenceRefs: targetEvidenceRefs },
      );
      const downgradedPrivacyEvent = {
        eventId: randomUUID(), ownerId: OWNER, taskId: taskA.taskId,
        sequence: checkpoint.record.eventSequence + 1,
        taskVersion: checkpoint.record.schedulerVersion + 1,
        eventType: "task_completed", occurredAt: NOW, payloadDigest: DIGEST,
      };
      await assert.rejects(
        tx(adapter, (transaction) => transaction.completeTaskAndAppendEvidence({
          fence: completionFence,
          deliverableDigest: DIGEST,
          evidenceRefs: targetEvidenceRefs,
          requiresRiskReview: true,
          riskReviewTaskId: downgradedPrivacyReview.taskId,
          event: downgradedPrivacyEvent,
        })),
        /same canonical owner task scope/,
      );

      const sameWorkerReview = await runRiskAuditorTask(
        adapter, taskA, DIGEST, WORKER_PRINCIPAL_ID, { evidenceRefs: targetEvidenceRefs, allowIdle: true, notBeforeAt: "2026-12-22T00:30:00.000Z" },
      );
      assert.equal(sameWorkerReview.status, "idle", "a Data Scout login cannot execute a Risk Auditor task");
      const sameWorkerCompletionEvent = {
        eventId: randomUUID(), ownerId: OWNER, taskId: taskA.taskId,
        sequence: checkpoint.record.eventSequence + 1,
        taskVersion: checkpoint.record.schedulerVersion + 1,
        eventType: "task_completed", occurredAt: NOW, payloadDigest: DIGEST,
      };
      await assert.rejects(
        tx(adapter, (transaction) => transaction.completeTaskAndAppendEvidence({
          fence: completionFence,
          deliverableDigest: DIGEST,
          evidenceRefs: targetEvidenceRefs,
          requiresRiskReview: true,
          riskReviewTaskId: sameWorkerReview.requestedTaskId,
          event: sameWorkerCompletionEvent,
        })),
        /not a completed independent Risk Auditor execution/,
      );

      const mismatchedDigestEvent = {
        eventId: randomUUID(), ownerId: OWNER, taskId: taskA.taskId,
        sequence: checkpoint.record.eventSequence + 1,
        taskVersion: checkpoint.record.schedulerVersion + 1,
        eventType: "task_completed", occurredAt: NOW, payloadDigest: RISK_REVIEW_DIGEST,
      };
      await assert.rejects(
        tx(adapter, (transaction) => transaction.completeTaskAndAppendEvidence({
          fence: completionFence,
          deliverableDigest: RISK_REVIEW_DIGEST,
          evidenceRefs: ["evidence://source-1"],
          requiresRiskReview: true,
          riskReviewTaskId: reviewTask.taskId,
          event: mismatchedDigestEvent,
        })),
        /does not bind the exact target task and deliverable digest/,
      );

      const incompleteEvidenceReview = await runRiskAuditorTask(
        riskAdapter, taskA, DIGEST, RISK_WORKER_PRINCIPAL_ID,
        { evidenceRefs: targetEvidenceRefs.slice(1) },
      );
      const incompleteEvidenceEvent = {
        eventId: randomUUID(), ownerId: OWNER, taskId: taskA.taskId,
        sequence: checkpoint.record.eventSequence + 1,
        taskVersion: checkpoint.record.schedulerVersion + 1,
        eventType: "task_completed", occurredAt: NOW, payloadDigest: DIGEST,
      };
      await assert.rejects(
        tx(adapter, (transaction) => transaction.completeTaskAndAppendEvidence({
          fence: completionFence,
          deliverableDigest: DIGEST,
          evidenceRefs: targetEvidenceRefs,
          requiresRiskReview: true,
          riskReviewTaskId: incompleteEvidenceReview.taskId,
          event: incompleteEvidenceEvent,
        })),
        /Risk review task payload does not bind the exact source evidence references/,
      );

      await admin.query(
        "UPDATE public.entity_core_scheduler_worker_principals SET active=false, revoked_at=$2::timestamptz WHERE principal_id=$1",
        [RISK_WORKER_PRINCIPAL_ID, NOW],
      );
      const revokedRiskEvent = {
        eventId: randomUUID(), ownerId: OWNER, taskId: taskA.taskId,
        sequence: checkpoint.record.eventSequence + 1,
        taskVersion: checkpoint.record.schedulerVersion + 1,
        eventType: "task_completed", occurredAt: NOW, payloadDigest: DIGEST,
      };
      await assert.rejects(
        tx(adapter, (transaction) => transaction.completeTaskAndAppendEvidence({
          fence: completionFence,
          deliverableDigest: DIGEST,
          evidenceRefs: targetEvidenceRefs,
          requiresRiskReview: true,
          riskReviewTaskId: reviewTask.taskId,
          event: revokedRiskEvent,
        })),
        /active, separately registered database worker principals/,
        "revoking a Risk Auditor principal must invalidate a previously completed review",
      );
      await admin.query(
        "UPDATE public.entity_core_scheduler_worker_principals SET active=true, revoked_at=NULL WHERE principal_id=$1",
        [RISK_WORKER_PRINCIPAL_ID],
      );

      const completionEvent = {
        eventId: randomUUID(), ownerId: OWNER, taskId: taskA.taskId,
        sequence: checkpoint.record.eventSequence + 1,
        taskVersion: checkpoint.record.schedulerVersion + 1,
        eventType: "task_completed", occurredAt: NOW, payloadDigest: DIGEST,
      };
      const completed = await tx(adapter, (transaction) => transaction.completeTaskAndAppendEvidence({
        fence: completionFence,
        deliverableDigest: DIGEST,
        evidenceRefs: targetEvidenceRefs,
        requiresRiskReview: true,
        riskReviewTaskId: reviewTask.taskId,
        event: completionEvent,
      }));
      assert.equal(completed.outcome, "applied");
      assert.equal(completed.record.status, "completed");
      assert.equal(completed.record.lease, null);
      assert.deepEqual(completed.record.evidenceRefs, ["evidence://source-1", "evidence://risk-review-1"]);
      assert.equal(completed.record.riskReviewReceipt.riskReviewTaskId, reviewTask.taskId);
      assert.equal(completed.record.riskReviewReceipt.reviewerWorkerId, RISK_WORKER_PRINCIPAL_ID);
      assert.notEqual(completed.record.riskReviewReceipt.reviewerWorkerId, WORKER_PRINCIPAL_ID);
      assert.equal(typeof completed.record.riskReviewReceipt.reviewerCompletionEventId, "string");
      assert.ok(Number.isSafeInteger(completed.record.riskReviewReceipt.reviewerCompletionEventSequence));

      const canonical = await admin.query(
        "SELECT status,version,event_sequence,checkpoint_sequence,evidence_refs,completed_at FROM public.entity_core_tasks WHERE task_id=$1",
        [taskA.taskId],
      );
      assert.equal(canonical.rows[0].status, "completed");
      assert.equal(Number(canonical.rows[0].checkpoint_sequence), 1);
      assert.equal(canonical.rows[0].completed_at.toISOString(), NOW);
      assert.deepEqual(canonical.rows[0].evidence_refs, ["evidence://source-1", "evidence://risk-review-1"]);
    });

    await t.test("the existing one-task manual runner completes through the PostgreSQL adapter and Risk gate", async () => {
      const command = enqueueCommand(envelope());
      taskC = command.envelope;
      await tx(adapter, (transaction) => transaction.insertTaskAndReserveIdempotency(command));

      let monotonic = 0;
      const authorizationPurposes = [];
      const result = await runOneEntityCoreScheduledWorkItem({
        adapter,
        workerId: WORKER_PRINCIPAL_ID,
        leaseDurationMs: 60_000,
        now: () => NOW,
        monotonicNow: () => { monotonic += 5; return monotonic; },
        authorize: async (request) => {
          authorizationPurposes.push(request.purpose);
          return {
            allowed: true,
            ownerId: OWNER,
            taskId: taskC.taskId,
            purpose: request.purpose,
            decisionId: "decision-" + request.purpose,
            evidenceRef: "evidence://permission/" + request.purpose,
            checkedAt: NOW,
            grantedPermissions: ["public.search.read"],
            grantedTools: ["public-search"],
          };
        },
        loadPayload: async (request) => {
          assert.equal(request.ownerId, OWNER);
          assert.equal(request.taskId, taskC.taskId);
          assert.equal(request.payloadDigest, DIGEST);
          return { payload: { source: "synthetic-source-pointer" }, payloadDigest: DIGEST };
        },
        execute: async (request) => {
          assert.equal(request.record.taskId, taskC.taskId);
          assert.equal(request.signal.aborted, false);
          return {
            deliverableDigest: DIGEST,
            evidenceRefs: ["evidence://manual-runner/deliverable"],
            usage: {
              toolInvocations: 1,
              networkBytes: 0,
              inputBytes: 512,
              outputBytes: 1024,
              modelTokens: 0,
            },
          };
        },
        riskReview: async (request) => {
          const review = await runRiskAuditorTask(
            riskAdapter,
            request,
            request.deliverableDigest,
            RISK_WORKER_PRINCIPAL_ID,
            {
              evidenceRefs: request.evidenceRefs,
              reviewPayload: request.reviewPayload,
            },
          );
          return { status: "completed", riskReviewTaskId: review.taskId };
        },
      });

      assert.equal(result.status, "completed");
      assert.equal(result.taskId, taskC.taskId);
      assert.equal(result.record.status, "completed");
      assert.deepEqual(authorizationPurposes, ["read_task_payload", "execute_task"]);
      assert.equal(result.record.riskReviewReceipt.reviewerAgentId, "risk-auditor");
      assert.notEqual(result.record.riskReviewReceipt.riskReviewTaskId, taskC.taskId);
      assert.equal(result.record.riskReviewReceipt.reviewerWorkerId, RISK_WORKER_PRINCIPAL_ID);
      assert.notEqual(result.record.riskReviewReceipt.reviewerWorkerId, WORKER_PRINCIPAL_ID);
      assert.ok(result.record.evidenceRefs.includes("evidence://permission/read_task_payload"));
      assert.ok(result.record.evidenceRefs.includes("evidence://permission/execute_task"));
      assert.ok(result.record.evidenceRefs.includes("evidence://manual-runner/deliverable"));
    });

    await t.test("owner cancellation fences a leased task and records the authenticated owner as actor", async () => {
      const command = enqueueCommand(envelope());
      taskB = command.envelope;
      await tx(adapter, (transaction) => transaction.insertTaskAndReserveIdempotency(command));
      const claim = await tx(adapter, (transaction) => transaction.claimNextEligibleTask({
        workerId: WORKER_PRINCIPAL_ID,
        now: NOW,
        leaseDurationMs: 60_000,
        expectedControlEpoch: 0,
      }));
      assert.equal(claim.record.taskId, taskB.taskId);
      assert.equal(claim.record.status, "leased");
      const before = await tx(adapter, (transaction) => transaction.readTask({ ownerId: OWNER, taskId: taskB.taskId }));
      const cancelled = await tx(adapter, (transaction) => transaction.cancelOwnerTaskAndAppendEvent({
        ownerId: OWNER,
        taskId: taskB.taskId,
        reason: "owner_cancelled",
        now: NOW,
        event: {
          eventId: randomUUID(), ownerId: OWNER, taskId: taskB.taskId,
          sequence: before.eventSequence + 1,
          taskVersion: before.schedulerVersion + 1,
          eventType: "task_cancelled", occurredAt: NOW, payloadDigest: DIGEST,
        },
      }));
      assert.equal(cancelled.outcome, "applied");
      assert.equal(cancelled.record.status, "cancelled");
      assert.equal(cancelled.record.cancellationEpoch, 1);
      assert.equal(cancelled.record.fencingToken, 2);
      assert.equal(cancelled.record.lease, null);
      const cancellationEvent = await admin.query(
        `SELECT actor_type, actor_id FROM public.entity_core_task_events
          WHERE user_id=$1 AND task_id=$2 AND event_type='task_cancelled'
          ORDER BY sequence DESC LIMIT 1`,
        [OWNER, taskB.taskId],
      );
      assert.equal(cancellationEvent.rows[0]?.actor_type, "user");
      assert.equal(cancellationEvent.rows[0]?.actor_id, OWNER);
      const repeated = await tx(adapter, (transaction) => transaction.cancelOwnerTaskAndAppendEvent({
        ownerId: OWNER, taskId: taskB.taskId, reason: "owner_cancelled", now: NOW,
        event: { eventId: randomUUID(), ownerId: OWNER, taskId: taskB.taskId,
          sequence: before.eventSequence + 1, taskVersion: before.schedulerVersion + 1,
          eventType: "task_cancelled", occurredAt: NOW, payloadDigest: DIGEST },
      }));
      assert.equal(repeated.outcome, "already_terminal");
    });

    await t.test("pause and stop control changes increment a monotonic owner control epoch", async () => {
      const paused = await tx(adapter, (transaction) => transaction.compareAndSetControlState({
        expectedControlEpoch: 0,
        nextState: { paused: true, stopped: false },
        event: {
          eventId: randomUUID(), sequence: 1, taskVersion: 1,
          eventType: "scheduler_paused", occurredAt: NOW, payloadDigest: DIGEST,
        },
      }));
      assert.deepEqual(paused, { controlEpoch: 1, paused: true, stopped: false });
      const deniedClaim = await tx(adapter, (transaction) => transaction.claimNextEligibleTask({
        workerId: WORKER_PRINCIPAL_ID, now: NOW, leaseDurationMs: 60_000, expectedControlEpoch: 1,
      }));
      assert.equal(deniedClaim, null);
      const stopped = await tx(adapter, (transaction) => transaction.compareAndSetControlState({
        expectedControlEpoch: 1,
        nextState: { paused: true, stopped: true },
        event: {
          eventId: randomUUID(), sequence: 2, taskVersion: 2,
          eventType: "scheduler_stopped", occurredAt: NOW, payloadDigest: DIGEST,
        },
      }));
      assert.deepEqual(stopped, { controlEpoch: 2, paused: true, stopped: true });
      assert.equal(await tx(adapter, (transaction) => transaction.readControlState()).then((value) => value.stopped), true);
    });

    await t.test("database constraints reject bigint counters above the JavaScript safe integer range", async () => {
      const unsafe = "9007199254740992";

      for (const column of ["fencing_token", "cancellation_epoch", "control_epoch"]) {
        await assert.rejects(
          admin.query(
            `UPDATE public.entity_core_scheduler_task_state
                SET ${column}=$3::bigint
              WHERE user_id=$1 AND task_id=$2`,
            [OWNER, taskB.taskId, unsafe],
          ),
          (error) => error.code === "23514"
            && error.constraint === "entity_core_scheduler_task_state_revision_check",
          `task-state ${column} must not exceed Number.MAX_SAFE_INTEGER`,
        );
      }

      await assert.rejects(
        admin.query(
          `UPDATE public.entity_core_scheduler_controls
              SET control_epoch=$2::bigint
            WHERE user_id=$1`,
          [OWNER, unsafe],
        ),
        (error) => error.code === "23514"
          && error.constraint === "entity_core_scheduler_controls_epoch_safe_check",
        "owner control epoch must not exceed Number.MAX_SAFE_INTEGER",
      );

      await assert.rejects(
        admin.query(
          `INSERT INTO public.entity_core_scheduler_control_events
            (event_id,user_id,control_epoch,idempotency_key,event_type,paused,stopped,occurred_at,payload_digest)
           VALUES ($1,$2,$3::bigint,$4,'scheduler_paused',true,false,$5,$6)`,
          [randomUUID(), OWNER, unsafe, randomUUID(), NOW, DIGEST],
        ),
        (error) => error.code === "23514"
          && error.constraint === "entity_core_scheduler_control_events_epoch_safe_check",
        "control-event epoch must not exceed Number.MAX_SAFE_INTEGER",
      );

      const stillReadable = await tx(adapter, (transaction) =>
        transaction.readTask({ ownerId: OWNER, taskId: taskB.taskId }));
      assert.equal(stillReadable.fencingToken, 2,
        "rejected oversized counter writes must leave the original durable fencing token intact");
      assert.equal((await tx(adapter, (transaction) => transaction.readControlState())).controlEpoch, 2,
        "rejected oversized control writes must leave the original owner control epoch intact");
    });

    await t.test("recovery reads are owner-scoped and exclude terminal task records", async () => {
      const records = await tx(adapter, (transaction) =>
        transaction.listRecoverableTasks({ ownerId: OWNER, now: NOW, limit: 100 }));
      assert.ok(records.every((record) => record.ownerId === OWNER));
      assert.ok(records.every((record) => !["completed","failed","cancelled","expired"].includes(record.status)));
    });

    await t.test("durable bigint counters fail closed at and above the JavaScript safe integer boundary", async () => {
      const resumed = await tx(adapter, (transaction) => transaction.compareAndSetControlState({
        expectedControlEpoch: 2,
        nextState: { paused: false, stopped: false },
        event: {
          eventId: randomUUID(), sequence: 3, taskVersion: 3,
          eventType: "scheduler_resumed", occurredAt: NOW, payloadDigest: DIGEST,
        },
      }));
      assert.deepEqual(resumed, { controlEpoch: 3, paused: false, stopped: false });

      const overflowCommand = enqueueCommand(envelope());
      const overflowTask = overflowCommand.envelope;
      await tx(adapter, (transaction) => transaction.insertTaskAndReserveIdempotency(overflowCommand));
      // The adapter claims the next eligible task, not an arbitrary task ID.
      // Park any earlier Data Scout work so this assertion exercises the exact
      // row whose fencing token was moved to Number.MAX_SAFE_INTEGER.
      await admin.query(
        `UPDATE public.entity_core_scheduler_task_state
            SET not_before_at='2026-12-22T00:30:00.000Z'::timestamptz
          WHERE user_id=$1 AND task_id<>$2 AND agent_id='data-scout'
            AND scheduler_status IN ('queued','leased','checkpointed')`,
        [OWNER, overflowTask.taskId],
      );
      await admin.query(
        "UPDATE public.entity_core_scheduler_task_state SET fencing_token=$3::bigint WHERE user_id=$1 AND task_id=$2",
        [OWNER, overflowTask.taskId, "9007199254740991"],
      );
      await assert.rejects(
        tx(adapter, (transaction) => transaction.claimNextEligibleTask({
          workerId: WORKER_PRINCIPAL_ID, now: NOW, leaseDurationMs: 60_000, expectedControlEpoch: 3,
        })),
        (error) => error?.code === "counter_exhausted",
        "the adapter must not issue a lease when a safe-integer fencing token cannot be incremented exactly",
      );

      const originalTaskCounters = await admin.query(
        `SELECT fencing_token::text, cancellation_epoch::text, control_epoch::text
           FROM public.entity_core_scheduler_task_state
          WHERE user_id=$1 AND task_id=$2`,
        [OWNER, taskB.taskId],
      );
      const taskCounters = originalTaskCounters.rows[0];
      for (const [column, originalValue] of [
        ["fencing_token", taskCounters.fencing_token],
        ["cancellation_epoch", taskCounters.cancellation_epoch],
        ["control_epoch", taskCounters.control_epoch],
      ]) {
        await admin.query(
          "ALTER TABLE public.entity_core_scheduler_task_state DROP CONSTRAINT entity_core_scheduler_task_state_revision_check",
        );
        try {
          await admin.query(
            `UPDATE public.entity_core_scheduler_task_state SET ${column}=$3::bigint WHERE user_id=$1 AND task_id=$2`,
            [OWNER, taskB.taskId, "9007199254740992"],
          );
          await assert.rejects(
            tx(adapter, (transaction) => transaction.readTask({ ownerId: OWNER, taskId: taskB.taskId })),
            (error) => error?.code === "corrupt_record" && /safe integer range/i.test(error.message),
            `corrupt ${column} values must not be rounded into a JavaScript Number`,
          );
        } finally {
          await admin.query(
            `UPDATE public.entity_core_scheduler_task_state SET ${column}=$3::bigint WHERE user_id=$1 AND task_id=$2`,
            [OWNER, taskB.taskId, originalValue],
          );
          await admin.query(
            `ALTER TABLE public.entity_core_scheduler_task_state
               ADD CONSTRAINT entity_core_scheduler_task_state_revision_check
               CHECK (envelope_task_version >= 1 AND plan_revision >= 1 AND checkpoint_version >= 0
                 AND cancellation_epoch BETWEEN 0 AND 9007199254740991
                 AND fencing_token BETWEEN 0 AND 9007199254740991
                 AND control_epoch BETWEEN 0 AND 9007199254740991)`,
          );
        }
      }

      const controlBefore = await admin.query(
        "SELECT control_epoch::text FROM public.entity_core_scheduler_controls WHERE user_id=$1",
        [OWNER],
      );
      await admin.query(
        "ALTER TABLE public.entity_core_scheduler_controls DROP CONSTRAINT entity_core_scheduler_controls_epoch_safe_check",
      );
      try {
        await admin.query(
          "UPDATE public.entity_core_scheduler_controls SET control_epoch=$2::bigint WHERE user_id=$1",
          [OWNER, "9007199254740992"],
        );
        await assert.rejects(
          tx(adapter, (transaction) => transaction.readControlState()),
          (error) => error?.code === "corrupt_record" && /safe integer range/i.test(error.message),
          "a corrupt owner control epoch must not be used for compare-and-set",
        );
      } finally {
        await admin.query(
          "UPDATE public.entity_core_scheduler_controls SET control_epoch=$2::bigint WHERE user_id=$1",
          [OWNER, controlBefore.rows[0].control_epoch],
        );
        await admin.query(
          `ALTER TABLE public.entity_core_scheduler_controls
             ADD CONSTRAINT entity_core_scheduler_controls_epoch_safe_check
             CHECK (control_epoch BETWEEN 0 AND 9007199254740991)`,
        );
      }

      const stillReadable = await tx(adapter, (transaction) =>
        transaction.readTask({ ownerId: OWNER, taskId: taskB.taskId }));
      assert.equal(stillReadable.fencingToken, Number(taskCounters.fencing_token));
      assert.equal((await tx(adapter, (transaction) => transaction.readControlState())).controlEpoch,
        Number(controlBefore.rows[0].control_epoch));
    });
  } finally {
    if (riskPool) await riskPool.end();
    if (workerPool) await workerPool.end();
    await pool.end();
    await admin.end();
  }
});
