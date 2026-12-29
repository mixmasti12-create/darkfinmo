import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { Pool } from "pg";
import test from "node:test";

const OWNER = "11111111-1111-4111-8111-111111111111";
const CLAIMANT = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const OTHER_CLAIMANT = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const AUTH_LOGIN = "darkfinmo_task_ledger_test_login";
const AUTH_PASSWORD = "task-ledger-test-login-only";
const ADMIN_URL = process.env.DARKFINMO_TASK_LEDGER_TEST_ADMIN_DATABASE_URL;
const OWNER_URL = process.env.DARKFINMO_TASK_LEDGER_TEST_OWNER_DATABASE_URL;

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

async function callClaim(client, taskId, claimantId) {
  const result = await client.query(
    "SELECT public.claim_entity_core_task_execution($1::uuid,$2::uuid,90,'entity_core_web') AS value",
    [taskId, claimantId],
  );
  return result.rows[0].value;
}

async function callRenew(client, taskId, claimantId, generation) {
  const result = await client.query(
    "SELECT public.renew_entity_core_task_execution_claim($1::uuid,$2::uuid,$3::bigint,90) AS value",
    [taskId, claimantId, generation],
  );
  return result.rows[0].value;
}

async function callRelease(client, taskId, claimantId, generation) {
  const result = await client.query(
    "SELECT public.release_entity_core_task_execution_claim($1::uuid,$2::uuid,$3::bigint) AS value",
    [taskId, claimantId, generation],
  );
  return result.rows[0].value;
}

async function callEvent(client, input) {
  const result = await client.query(
    "SELECT public.record_entity_core_task_event(" +
      "$1::uuid,$2::bigint,$3::uuid,'task_progress','running',$4::text,$5::jsonb," +
      "'entity_core_web','worker','test-worker',$6::uuid,$7::bigint) AS value",
    [
      input.taskId,
      input.expectedVersion,
      input.idempotencyKey,
      input.summary,
      JSON.stringify(input.details),
      input.claimantId,
      input.generation,
    ],
  );
  return result.rows[0].value;
}

async function callCheckpoint(client, input) {
  const result = await client.query(
    "SELECT public.save_entity_core_task_checkpoint(" +
      "$1::uuid,$2::bigint,$3::uuid,'data-scout','collect-public-sources','progress',40," +
      "$4::jsonb,'entity_core_web',$5::integer,$6::uuid,$7::bigint) AS value",
    [
      input.taskId,
      input.expectedVersion,
      input.idempotencyKey,
      JSON.stringify(input.state),
      input.sourceSequence,
      input.claimantId,
      input.generation,
    ],
  );
  return result.rows[0].value;
}


async function waitForTaskLedgerLockWaiters(admin, expectedCount, timeoutMs = 5_000) {
  const deadline = Date.now() + timeoutMs;
  let observedCount = 0;
  while (Date.now() < deadline) {
    const result = await admin.query(
      "SELECT count(*)::integer AS count FROM pg_stat_activity " +
        "WHERE datname = current_database() AND wait_event_type = 'Lock' " +
        "AND (query ILIKE '%claim_entity_core_task_execution%' " +
        "OR query ILIKE '%record_entity_core_task_event%' " +
        "OR query ILIKE '%save_entity_core_task_checkpoint%')",
    );
    observedCount = Number(result.rows[0]?.count ?? 0);
    if (observedCount >= expectedCount) return observedCount;
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  throw new Error(
    "Expected " + expectedCount + " canonical task-ledger calls to queue behind the held task-row lock; observed " + observedCount + ".",
  );
}

async function insertFencingTask(admin, taskId, label) {
  const createdAt = new Date().toISOString();
  await admin.query(
    "INSERT INTO public.entity_core_tasks (" +
      "task_id,user_id,client_task_id,trace_id,conversation_id,source_surface," +
      "capability_id,objective,idempotency_key,execution_policy,status," +
      "assigned_agent_ids,plan_json,evidence_refs,version,event_sequence," +
      "checkpoint_sequence,created_at,updated_at" +
    ") VALUES (" +
      "$1,$2,$3,$4,$5,'entity_core_web','general.public-web-research'," +
      "'Synthetic test task for concurrent claim fencing.',$6,'manual_only'," +
      "'planned',$8::jsonb,NULL,'[]'::jsonb,1,1,0,$7,$7)",
    [
      taskId,
      OWNER,
      "task-ledger-concurrent-" + label + "-" + taskId,
      "trace-" + taskId,
      "conversation-" + taskId,
      randomUUID(),
      createdAt,
      JSON.stringify(["commander", "data-scout"]),
    ],
  );
}

test("expired canonical task claim fences the former generation from renew, release, event and checkpoint writes", {
  skip: !isDisposableLocalUrl(ADMIN_URL) || !isDisposableLocalUrl(OWNER_URL)
    ? "Set task-ledger test database URLs to the disposable localhost PostgreSQL database."
    : false,
}, async () => {
  const admin = new Pool({ connectionString: ADMIN_URL, max: 2 });
  const owner = new Pool({ connectionString: OWNER_URL, max: 2 });
  let authenticated;
  try {
    const fixture = await readFile(
      new URL("./fixtures/entity-core-scheduler-postgres-base.sql", import.meta.url),
      "utf8",
    );
    const claimMigration = await readFile(
      new URL("../db/migrations/0018_entity_core_task_execution_claims.sql", import.meta.url),
      "utf8",
    );
    const fencingMigration = await readFile(
      new URL("../db/migrations/0019_entity_core_task_write_fencing.sql", import.meta.url),
      "utf8",
    );

    await admin.query(fixture);

    // The real transition function is required by the production event RPC.
    await owner.query([
      "CREATE OR REPLACE FUNCTION public.entity_core_task_transition_allowed(p_from text, p_to text)",
      "RETURNS boolean LANGUAGE sql IMMUTABLE PARALLEL SAFE",
      "SET search_path = pg_catalog, public AS $function$",
      "SELECT CASE p_from",
      "WHEN 'created' THEN p_to IN ('planned','queued','waiting_for_input','waiting_for_approval','running','blocked','cancelled')",
      "WHEN 'planned' THEN p_to IN ('queued','waiting_for_input','waiting_for_approval','running','blocked','cancelled')",
      "WHEN 'queued' THEN p_to IN ('running','paused','blocked','cancelled','expired','failed')",
      "WHEN 'waiting_for_input' THEN p_to IN ('planned','running','cancelled','expired')",
      "WHEN 'waiting_for_approval' THEN p_to IN ('planned','queued','delegated','cancelled','expired')",
      "WHEN 'running' THEN p_to IN ('waiting_for_input','waiting_for_approval','paused','delegated','blocked','interrupted','completed','failed','cancelled')",
      "WHEN 'paused' THEN p_to IN ('queued','running','cancelled','expired','failed')",
      "WHEN 'delegated' THEN p_to IN ('running','completed','failed','blocked','cancelled')",
      "WHEN 'blocked' THEN p_to IN ('planned','queued','running','cancelled','expired')",
      "WHEN 'interrupted' THEN p_to IN ('planned','queued','running','cancelled','expired')",
      "ELSE false END;",
      "$function$;",
    ].join("\n"));
    await owner.query(claimMigration);
    await owner.query(fencingMigration);

    await admin.query("CREATE ROLE " + AUTH_LOGIN + " LOGIN INHERIT PASSWORD '" + AUTH_PASSWORD + "'");
    await admin.query("GRANT authenticated TO " + AUTH_LOGIN);
    authenticated = new Pool({
      connectionString: "postgresql://" + AUTH_LOGIN + ":" + AUTH_PASSWORD
        + "@127.0.0.1:5432/darkfinmo_scheduler_test",
      max: 4,
    });
    const client = await authenticated.connect();
    let contenderA;
    let contenderB;
    let contenderC;
    const backgroundPromises = [];

    try {
      await client.query(
        "SELECT set_config('request.jwt.claims',$1,false)",
        [JSON.stringify({ sub: OWNER })],
      );

      const taskId = randomUUID();
      const createdAt = new Date().toISOString();
      await admin.query(
        "INSERT INTO public.entity_core_tasks (" +
          "task_id,user_id,client_task_id,trace_id,conversation_id,source_surface," +
          "capability_id,objective,idempotency_key,execution_policy,status," +
          "assigned_agent_ids,plan_json,evidence_refs,version,event_sequence," +
          "checkpoint_sequence,created_at,updated_at" +
        ") VALUES (" +
          "$1,$2,$3,$4,$5,'entity_core_web','general.public-web-research'," +
          "'Synthetic test task for expired-lease claim fencing.',$6,'manual_only'," +
          "'planned','[\"commander\",\"data-scout\"]'::jsonb,NULL,'[]'::jsonb,1,1,0,$7,$7)",
        [
          taskId,
          OWNER,
          "task-ledger-fencing-" + taskId,
          "trace-" + taskId,
          "conversation-" + taskId,
          randomUUID(),
          createdAt,
        ],
      );

      const firstClaim = await callClaim(client, taskId, CLAIMANT);
      assert.equal(firstClaim.acquired, true);
      assert.equal(firstClaim.claimantId, CLAIMANT);
      assert.equal(firstClaim.generation, 1);
      assert.equal(firstClaim.status, "running");

      const sameActiveClaim = await callClaim(client, taskId, CLAIMANT);
      assert.equal(sameActiveClaim.acquired, true);
      assert.equal(sameActiveClaim.generation, 1,
        "an active reacquisition by the same claimant may retain its generation");

      const competingClaim = await callClaim(client, taskId, OTHER_CLAIMANT);
      assert.equal(competingClaim.acquired, false);
      assert.equal(competingClaim.reason, "already_claimed");

      const eventIdempotencyKey = randomUUID();
      const checkpointIdempotencyKey = randomUUID();
      const eventDetails = { cursor: 1, acceptedSourceCount: 1 };
      const checkpointState = { cursor: 1, acceptedSourceCount: 1 };

      const firstEvent = await callEvent(client, {
        taskId,
        claimantId: CLAIMANT,
        generation: firstClaim.generation,
        idempotencyKey: eventIdempotencyKey,
        expectedVersion: firstClaim.version,
        summary: "Old generation recorded bounded progress.",
        details: eventDetails,
      });
      assert.equal(firstEvent.duplicate, false);
      assert.equal(firstEvent.status, "running");

      const firstCheckpoint = await callCheckpoint(client, {
        taskId,
        claimantId: CLAIMANT,
        generation: firstClaim.generation,
        idempotencyKey: checkpointIdempotencyKey,
        expectedVersion: firstEvent.version,
        sourceSequence: 1,
        state: checkpointState,
      });
      assert.equal(firstCheckpoint.duplicate, false);

      // Expire the lease only through this disposable database's admin connection.
      await admin.query(
        "UPDATE public.entity_core_task_execution_claims " +
          "SET lease_expires_at = clock_timestamp() - interval '1 second' " +
          "WHERE task_id=$1 AND user_id=$2",
        [taskId, OWNER],
      );

      // Reacquire with the SAME claimant UUID. Generation must still rotate:
      // claimant identity alone cannot distinguish a process that woke late.
      const replacementClaim = await callClaim(client, taskId, CLAIMANT);
      assert.equal(replacementClaim.acquired, true);
      assert.equal(replacementClaim.claimantId, CLAIMANT);
      assert.equal(replacementClaim.generation, 2);
      assert.ok(Date.parse(replacementClaim.leaseExpiresAt) > Date.now());

      const storedClaim = await admin.query(
        "SELECT claimant_id,claim_generation FROM public.entity_core_task_execution_claims " +
          "WHERE task_id=$1 AND user_id=$2",
        [taskId, OWNER],
      );
      assert.equal(storedClaim.rows[0].claimant_id, CLAIMANT);
      assert.equal(Number(storedClaim.rows[0].claim_generation), 2);

      const oldRenewal = await callRenew(client, taskId, CLAIMANT, firstClaim.generation);
      assert.equal(oldRenewal.renewed, false,
        "a former generation cannot extend the replacement lease");
      const oldRelease = await callRelease(client, taskId, CLAIMANT, firstClaim.generation);
      assert.equal(oldRelease.released, false,
        "a former generation cannot release the replacement lease");

      await assert.rejects(
        callEvent(client, {
          taskId,
          claimantId: CLAIMANT,
          generation: firstClaim.generation,
          idempotencyKey: eventIdempotencyKey,
          expectedVersion: firstCheckpoint.version,
          summary: "Old generation recorded bounded progress.",
          details: eventDetails,
        }),
        (error) => error?.code === "42501",
        "the old generation must fail before an existing event idempotency key can be replayed",
      );
      await assert.rejects(
        callCheckpoint(client, {
          taskId,
          claimantId: CLAIMANT,
          generation: firstClaim.generation,
          idempotencyKey: checkpointIdempotencyKey,
          expectedVersion: firstCheckpoint.version,
          sourceSequence: 1,
          state: checkpointState,
        }),
        (error) => error?.code === "42501",
        "the old generation must fail before an existing checkpoint idempotency key can be replayed",
      );

      // A current-generation retry may replay the idempotent acknowledgement
      // without duplicating the existing event or checkpoint row.
      const currentEventReplay = await callEvent(client, {
        taskId,
        claimantId: CLAIMANT,
        generation: replacementClaim.generation,
        idempotencyKey: eventIdempotencyKey,
        expectedVersion: replacementClaim.version,
        summary: "Old generation recorded bounded progress.",
        details: eventDetails,
      });
      assert.equal(currentEventReplay.duplicate, true);
      const currentCheckpointReplay = await callCheckpoint(client, {
        taskId,
        claimantId: CLAIMANT,
        generation: replacementClaim.generation,
        idempotencyKey: checkpointIdempotencyKey,
        expectedVersion: replacementClaim.version,
        sourceSequence: 1,
        state: checkpointState,
      });
      assert.equal(currentCheckpointReplay.duplicate, true);

      const counts = await admin.query(
        "SELECT " +
          "(SELECT count(*)::integer FROM public.entity_core_task_events WHERE task_id=$1) AS events," +
          "(SELECT count(*)::integer FROM public.entity_core_task_checkpoints WHERE task_id=$1) AS checkpoints",
        [taskId],
      );
      assert.equal(counts.rows[0].events, 4,
        "initial claim, progress, checkpoint and replacement claim are the only task events");
      assert.equal(counts.rows[0].checkpoints, 1,
        "stale attempts and current-generation idempotent replay must not duplicate checkpoints");

      const claimEvents = await admin.query(
        "SELECT details_json->>'claimGeneration' AS generation " +
          "FROM public.entity_core_task_events " +
          "WHERE task_id=$1 AND event_type='task_claimed' ORDER BY sequence",
        [taskId],
      );
      assert.deepEqual(claimEvents.rows.map((row) => Number(row.generation)), [1, 2]);

      // Force two claimants to queue behind one held parent-task row lock.
      // Releasing the blocker makes both claim RPCs race through their real
      // row-lock order; exactly one may acquire the canonical claim.
      const concurrentTaskId = randomUUID();
      await insertFencingTask(admin, concurrentTaskId, "two-claimants");
      contenderA = await authenticated.connect();
      contenderB = await authenticated.connect();
      contenderC = await authenticated.connect();
      const claimBarrier = await admin.connect();
      let concurrentClaimPromises = [];
      let concurrentClaimWaiters = 0;
      try {
        await Promise.all([contenderA, contenderB, contenderC].map((connection) =>
          connection.query("SELECT set_config('request.jwt.claims',$1,false)", [
            JSON.stringify({ sub: OWNER }),
          ]),
        ));
        await claimBarrier.query("BEGIN");
        await claimBarrier.query(
          "SELECT task_id FROM public.entity_core_tasks WHERE task_id=$1 FOR UPDATE",
          [concurrentTaskId],
        );
        concurrentClaimPromises = [
          callClaim(contenderA, concurrentTaskId, CLAIMANT),
          callClaim(contenderB, concurrentTaskId, OTHER_CLAIMANT),
        ];
        backgroundPromises.push(...concurrentClaimPromises);
        try {
          concurrentClaimWaiters = await waitForTaskLedgerLockWaiters(admin, 2);
        } finally {
          await claimBarrier.query("ROLLBACK");
        }
      } finally {
        claimBarrier.release();
      }
      const concurrentClaimResults = await Promise.all(concurrentClaimPromises);
      assert.equal(concurrentClaimWaiters, 2,
        "both independent claim RPCs must be observed waiting before the parent lock is released");
      assert.equal(concurrentClaimResults.filter(item => item.acquired).length, 1,
        "two concurrent claimants must never both acquire the same task");
      assert.equal(concurrentClaimResults.filter(item => !item.acquired && item.reason === "already_claimed").length, 1,
        "the losing concurrent claimant must observe the committed active claim");
      assert.deepEqual(
        concurrentClaimResults.filter(item => item.acquired).map(item => Number(item.generation)),
        [1],
        "the single winning concurrent claim must start at generation one",
      );

      // Force an expired-lease takeover to win the row-lock queue ahead of
      // writes from the old generation. Both stale writers must wake only
      // after generation two is committed, then fail before idempotent replay.
      const interleavingTaskId = randomUUID();
      await insertFencingTask(admin, interleavingTaskId, "takeover-stale-writers");
      const originalClaim = await callClaim(client, interleavingTaskId, CLAIMANT);
      const interleavingEventKey = randomUUID();
      const interleavingCheckpointKey = randomUUID();
      const interleavingDetails = { cursor: 5, acceptedSourceCount: 2 };
      const interleavingState = { cursor: 5, acceptedSourceCount: 2 };
      const originalEvent = await callEvent(client, {
        taskId: interleavingTaskId,
        claimantId: CLAIMANT,
        generation: originalClaim.generation,
        idempotencyKey: interleavingEventKey,
        expectedVersion: originalClaim.version,
        summary: "Old generation recorded a durable progress event.",
        details: interleavingDetails,
      });
      const originalCheckpoint = await callCheckpoint(client, {
        taskId: interleavingTaskId,
        claimantId: CLAIMANT,
        generation: originalClaim.generation,
        idempotencyKey: interleavingCheckpointKey,
        expectedVersion: originalEvent.version,
        sourceSequence: 1,
        state: interleavingState,
      });
      await admin.query(
        "UPDATE public.entity_core_task_execution_claims " +
          "SET lease_expires_at = clock_timestamp() - interval '1 second' " +
          "WHERE task_id=$1 AND user_id=$2",
        [interleavingTaskId, OWNER],
      );

      const takeoverBarrier = await admin.connect();
      let takeoverPromise;
      let staleEventPromise;
      let staleCheckpointPromise;
      let takeoverWaiters = 0;
      let staleEventWaiters = 0;
      let staleCheckpointWaiters = 0;
      try {
        await takeoverBarrier.query("BEGIN");
        await takeoverBarrier.query(
          "SELECT task_id FROM public.entity_core_tasks WHERE task_id=$1 FOR UPDATE",
          [interleavingTaskId],
        );

        // Enqueue takeover first, then the two old-generation writes. Waiting
        // for each to appear in pg_stat_activity makes the lock order explicit.
        takeoverPromise = callClaim(contenderB, interleavingTaskId, OTHER_CLAIMANT);
        backgroundPromises.push(takeoverPromise);
        takeoverWaiters = await waitForTaskLedgerLockWaiters(admin, 1);
        staleEventPromise = callEvent(contenderA, {
          taskId: interleavingTaskId,
          claimantId: CLAIMANT,
          generation: originalClaim.generation,
          idempotencyKey: interleavingEventKey,
          expectedVersion: originalCheckpoint.version,
          summary: "Old generation recorded a durable progress event.",
          details: interleavingDetails,
        });
        backgroundPromises.push(staleEventPromise);
        staleEventWaiters = await waitForTaskLedgerLockWaiters(admin, 2);
        staleCheckpointPromise = callCheckpoint(contenderC, {
          taskId: interleavingTaskId,
          claimantId: CLAIMANT,
          generation: originalClaim.generation,
          idempotencyKey: interleavingCheckpointKey,
          expectedVersion: originalCheckpoint.version,
          sourceSequence: 1,
          state: interleavingState,
        });
        backgroundPromises.push(staleCheckpointPromise);
        staleCheckpointWaiters = await waitForTaskLedgerLockWaiters(admin, 3);
      } finally {
        await takeoverBarrier.query("ROLLBACK");
        takeoverBarrier.release();
      }

      const takeover = await takeoverPromise;
      const staleWrites = await Promise.allSettled([staleEventPromise, staleCheckpointPromise]);
      assert.equal(takeoverWaiters, 1,
        "the replacement claim must be queued before old-generation writes");
      assert.equal(staleEventWaiters, 2,
        "the stale event must be queued behind the replacement claim");
      assert.equal(staleCheckpointWaiters, 3,
        "the stale checkpoint must be queued behind the replacement claim and stale event");
      assert.equal(takeover.acquired, true);
      assert.equal(takeover.generation, originalClaim.generation + 1,
        "the takeover must rotate the generation before stale writers are released");
      assert.deepEqual(
        staleWrites.map(item => item.status),
        ["rejected", "rejected"],
        "both stale writes must fail after the replacement claim wins the lock queue",
      );
      assert.deepEqual(
        staleWrites.map(item => item.reason?.code),
        ["42501", "42501"],
        "stale event/checkpoint writes must fail the SQL claim authorization check",
      );

    } finally {
      await Promise.allSettled(backgroundPromises);
      contenderA?.release();
      contenderB?.release();
      contenderC?.release();
      client.release();
    }
  } finally {
    if (authenticated) await authenticated.end();
    await owner.end();
    await admin.end();
  }
});
