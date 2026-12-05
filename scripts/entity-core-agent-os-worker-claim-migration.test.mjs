import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = path => readFile(new URL("../" + path, import.meta.url), "utf8");

test("Agent OS jobs store the canonical claimant and fencing generation separately from the worker lease", async () => {
  const migration = await read("db/migrations/0021_agent_os_worker_canonical_execution_claims.sql");
  assert.match(migration, /ADD COLUMN IF NOT EXISTS entity_core_claimant_id uuid/);
  assert.match(migration, /ADD COLUMN IF NOT EXISTS entity_core_claim_generation bigint/);
  assert.match(migration, /agent_os_job_queue_entity_core_claim_shape/);
  const claim = migration.slice(
    migration.indexOf("CREATE OR REPLACE FUNCTION public.claim_agent_os_job"),
    migration.indexOf("CREATE OR REPLACE FUNCTION public.renew_agent_os_job_lease"),
  );
  assert.match(claim, /public\.claim_entity_core_task_execution_for_agent_os\(/);
  assert.match(claim, /v_job\.entity_core_task_id,v_job\.user_id,v_claimant_id/);
  assert.match(claim, /entity_core_claimant_id=v_claimant_id/);
  assert.match(claim, /entity_core_claim_generation=v_claim_generation/);
  const canonicalClaimIndex = claim.indexOf("public.claim_entity_core_task_execution_for_agent_os");
  const leaseTransitionIndex = claim.indexOf("SET status='leased'");
  assert.ok(canonicalClaimIndex >= 0 && leaseTransitionIndex > canonicalClaimIndex);
});

test("Agent OS worker-only claim helpers enforce owner-scoped task locking and stay unavailable to API users", async () => {
  const migration = await read("db/migrations/0021_agent_os_worker_canonical_execution_claims.sql");
  const claimStart = migration.indexOf("CREATE OR REPLACE FUNCTION public.claim_entity_core_task_execution_for_agent_os");
  const renewStart = migration.indexOf("CREATE OR REPLACE FUNCTION public.renew_entity_core_task_execution_claim_for_agent_os");
  const releaseStart = migration.indexOf("CREATE OR REPLACE FUNCTION public.release_entity_core_task_execution_claim_for_agent_os");
  const claim = migration.slice(claimStart, renewStart);
  const renew = migration.slice(renewStart, releaseStart);
  for (const body of [claim, renew]) {
    assert.match(body, /SECURITY DEFINER/);
    assert.match(body, /WHERE task_id=p_task_id AND user_id=p_user_id[\s\S]*?FOR UPDATE/);
    assert.match(body, /claim_generation/);
  }
  assert.match(claim, /v_claim\.claim_generation\+1/);
  assert.match(claim, /'task_claimed'/);
  assert.match(renew, /lease_expires_at<=clock_timestamp\(\)/);
  assert.match(migration, /REVOKE ALL ON FUNCTION public\.claim_entity_core_task_execution_for_agent_os\(uuid,uuid,uuid,integer\)[\s\S]*?FROM PUBLIC, anonymous, authenticated, agent_os_worker/);
  assert.match(migration, /GRANT EXECUTE ON FUNCTION public\.claim_entity_core_task_execution_for_agent_os\(uuid,uuid,uuid,integer\)[\s\S]*?TO agent_os_execution_owner, neondb_owner/);
  assert.match(migration, /GRANT EXECUTE ON FUNCTION public\.renew_entity_core_task_execution_claim_for_agent_os\(uuid,uuid,uuid,bigint,integer\)[\s\S]*?TO agent_os_execution_owner, neondb_owner/);
});

test("Agent OS job lease renewal extends the canonical claim and fails closed if its generation has been replaced", async () => {
  const migration = await read("db/migrations/0021_agent_os_worker_canonical_execution_claims.sql");
  const start = migration.indexOf("CREATE OR REPLACE FUNCTION public.renew_agent_os_job_lease");
  const end = migration.indexOf("CREATE OR REPLACE FUNCTION public.mirror_agent_os_job_event_to_entity_core", start);
  const body = migration.slice(start, end);
  assert.match(body, /entity_core_claimant_id/);
  assert.match(body, /entity_core_claim_generation/);
  assert.match(body, /public\.renew_entity_core_task_execution_claim_for_agent_os\(/);
  assert.match(body, /LEAST\(p_lease_seconds,180\)/);
  assert.match(body, /IF NOT v_renewed THEN RETURN false/);
  assert.match(body, /release_entity_core_task_execution_claim_for_agent_os/);
});

test("Agent OS queue mirror requires the current active generation and safely handles explicit cancellation", async () => {
  const migration = await read("db/migrations/0021_agent_os_worker_canonical_execution_claims.sql");
  const start = migration.indexOf("CREATE OR REPLACE FUNCTION public.mirror_agent_os_job_event_to_entity_core");
  const body = migration.slice(start, migration.indexOf("$function$;", start));
  assert.match(body, /NEW\.event_type IN \('queued','leased'\)/);
  assert.match(body, /FOR UPDATE/);
  assert.match(body, /entity_core_claimant_id/);
  assert.match(body, /entity_core_claim_generation/);
  assert.match(body, /claim_generation=v_job\.entity_core_claim_generation/);
  assert.match(body, /lease_expires_at<=clock_timestamp\(\)/);
  assert.match(body, /USING ERRCODE='42501'/);
  assert.match(body, /v_job\.status='cancel_requested'[\s\S]*?task_cancelled/);
  assert.match(body, /v_expiry_event[\s\S]*?RETURN NEW/);
  assert.match(body, /release_entity_core_task_execution_claim_for_agent_os/);
});

test("Agent OS database integration adds no worker activation, new scheduler or external side effect", async () => {
  const migration = await read("db/migrations/0021_agent_os_worker_canonical_execution_claims.sql");
  assert.doesNotMatch(migration, /CREATE TRIGGER/);
  assert.doesNotMatch(migration, /cron\.schedule|CREATE EXTENSION[^;]*pg_cron/i);
  assert.doesNotMatch(migration, /CREATE FUNCTION public\.dispatch_agent_os_job/i);
  assert.doesNotMatch(migration, /DATABASE_URL|api_key|broker_order|place_order/i);
});


test("Agent OS cancellation mirrors never-claimed jobs and cannot cancel a newer claim generation", async () => {
  const migration = await read("db/migrations/0021_agent_os_worker_canonical_execution_claims.sql");
  const start = migration.indexOf("CREATE OR REPLACE FUNCTION public.mirror_agent_os_job_event_to_entity_core");
  const end = migration.indexOf("$function$;", start);
  const body = migration.slice(start, end);
  const cancelledStart = body.indexOf("IF v_job.status='cancelled' THEN");
  const firstClaimLookup = body.indexOf("SELECT * INTO v_claim FROM public.entity_core_task_execution_claims", cancelledStart);
  const cancelledEnd = body.indexOf("SELECT * INTO v_claim FROM public.entity_core_task_execution_claims", firstClaimLookup + 10);
  const cancelled = body.slice(cancelledStart, cancelledEnd);
  assert.ok(cancelledStart >= 0 && firstClaimLookup > cancelledStart && cancelledEnd > firstClaimLookup);
  assert.match(cancelled, /v_job\.entity_core_claim_generation IS NULL AND NOT v_claim_found/);
  assert.match(cancelled, /v_claim\.claim_generation=v_job\.entity_core_claim_generation/);
  assert.match(cancelled, /IF NOT v_claim_matches[\s\S]*?RETURN NEW/);
  assert.match(cancelled, /SET status='cancelled'/);
  assert.match(cancelled, /INSERT INTO public\.entity_core_task_events/);
  assert.match(cancelled, /claim_generation=v_job\.entity_core_claim_generation/);
});


test("Agent OS claim retires superseded queue rows and skips active canonical owners", async () => {
  const migration = await read("db/migrations/0021_agent_os_worker_canonical_execution_claims.sql");
  const cleanupStart = migration.indexOf("CREATE OR REPLACE FUNCTION public.retire_superseded_agent_os_jobs");
  const runnableStart = migration.indexOf("CREATE OR REPLACE FUNCTION public.agent_os_entity_core_task_is_claimable");
  const claimStart = migration.indexOf("CREATE OR REPLACE FUNCTION public.claim_agent_os_job");
  const mirrorStart = migration.indexOf("CREATE OR REPLACE FUNCTION public.mirror_agent_os_job_event_to_entity_core");
  const cleanupBody = migration.slice(cleanupStart, runnableStart);
  const runnableBody = migration.slice(runnableStart, claimStart);
  const claimBody = migration.slice(claimStart, mirrorStart);
  assert.match(cleanupBody, /UPDATE public\.agent_os_job_queue q[\s\S]*?status='failed_terminal'[\s\S]*?FROM public\.entity_core_tasks t/);
  assert.match(cleanupBody, /t\.status IN \('completed','failed','cancelled','expired'\)/);
  assert.match(cleanupBody, /q\.entity_core_claim_generation IS DISTINCT FROM c\.claim_generation/);
  assert.match(runnableBody, /execution_policy IN \('foreground_user_initiated','manual_only'\)/);
  assert.match(runnableBody, /status NOT IN \('waiting_for_approval','delegated','completed','failed','cancelled','expired'\)/);
  assert.match(runnableBody, /NOT EXISTS \([\s\S]*?entity_core_task_execution_claims[\s\S]*?lease_expires_at>clock_timestamp\(\)/);
  assert.match(claimBody, /PERFORM public\.retire_superseded_agent_os_jobs\(\)/);
  assert.match(claimBody, /public\.agent_os_entity_core_task_is_claimable\(q\.entity_core_task_id,q\.user_id\)/);
  assert.doesNotMatch(claimBody, /public\.entity_core_task_execution_claims|public\.entity_core_tasks/);
  assert.match(migration, /IF v_expiry_event AND v_task\.status IN \('completed','failed','cancelled','expired'\) THEN\s+RETURN NEW/);
});


test("Agent OS queue eligibility helpers preserve direct table-deny boundaries", async () => {
  const migration = await read("db/migrations/0021_agent_os_worker_canonical_execution_claims.sql");
  const cleanupStart = migration.indexOf("CREATE OR REPLACE FUNCTION public.retire_superseded_agent_os_jobs");
  const runnableStart = migration.indexOf("CREATE OR REPLACE FUNCTION public.agent_os_entity_core_task_is_claimable");
  const claimStart = migration.indexOf("CREATE OR REPLACE FUNCTION public.claim_agent_os_job");
  const cleanup = migration.slice(cleanupStart, runnableStart);
  const runnable = migration.slice(runnableStart, claimStart);
  assert.ok(cleanup.includes("SECURITY DEFINER"));
  assert.ok(cleanup.includes("SET search_path = pg_catalog, public"));
  assert.ok(runnable.includes("SECURITY DEFINER"));
  assert.ok(runnable.includes("SET search_path = pg_catalog, public"));
  assert.ok(!runnable.includes("STABLE"));
  assert.ok(migration.includes("REVOKE ALL ON FUNCTION public.retire_superseded_agent_os_jobs()"));
  assert.ok(migration.includes("REVOKE ALL ON FUNCTION public.agent_os_entity_core_task_is_claimable(uuid,uuid)"));
  assert.ok(migration.includes("GRANT EXECUTE ON FUNCTION public.retire_superseded_agent_os_jobs()"));
  assert.ok(migration.includes("GRANT EXECUTE ON FUNCTION public.agent_os_entity_core_task_is_claimable(uuid,uuid)"));
  assert.ok(!migration.includes("GRANT SELECT ON TABLE public.entity_core_task_execution_claims"));
  assert.ok(!migration.includes("GRANT SELECT ON TABLE public.entity_core_tasks"));
  assert.ok(!migration.includes("GRANT UPDATE ON TABLE public.agent_os_job_queue"));
  assert.ok(migration.includes("GRANT UPDATE (entity_core_claimant_id, entity_core_claim_generation)"));
});
