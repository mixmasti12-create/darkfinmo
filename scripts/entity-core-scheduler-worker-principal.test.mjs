import assert from "node:assert/strict";
import test from "node:test";
import { readEntityCoreSchedulerWorkerPrincipal } from "../src/entity-core-scheduler-worker-principal.mjs";

const PRINCIPAL_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

function principalRow(overrides = {}) {
  return {
    effective_role: "darkfinmo_entity_core_scheduler_service",
    login_role: "darkfinmo_data_scout_worker",
    principal_id: PRINCIPAL_ID,
    agent_id: "data-scout",
    active: true,
    rolcanlogin: true,
    rolsuper: false,
    rolcreatedb: false,
    rolcreaterole: false,
    rolbypassrls: false,
    rolreplication: false,
    rolinherit: false,
    service_member: true,
    service_membership_valid: true,
    no_extra_memberships: true,
    owner_member: false,
    elevated_owner_member: false,
    ...overrides,
  };
}

function clientFor(rows) {
  return {
    async query(sql) {
      assert.match(sql, /current_user AS effective_role/);
      assert.match(sql, /session_user AS login_role/);
      assert.match(sql, /p\.login_role=r\.rolname/);
      return { rows };
    },
  };
}

test("authenticated scheduler principal resolves from the PostgreSQL login and returns an immutable identity", async () => {
  const identity = await readEntityCoreSchedulerWorkerPrincipal(clientFor([principalRow()]));
  assert.deepEqual(identity, {
    principalId: PRINCIPAL_ID,
    loginRole: "darkfinmo_data_scout_worker",
    agentId: "data-scout",
  });
  assert.equal(Object.isFrozen(identity), true);
});

test("an unregistered PostgreSQL login is rejected even if a caller could supply a worker label elsewhere", async () => {
  await assert.rejects(
    readEntityCoreSchedulerWorkerPrincipal(clientFor([])),
    (error) => error?.code === "worker_principal_unverified",
  );
});

test("a revoked or inactive registered principal cannot resolve", async () => {
  await assert.rejects(
    readEntityCoreSchedulerWorkerPrincipal(clientFor([principalRow({ active: false })])),
    (error) => error?.code === "worker_principal_invalid",
  );
});

test("an elevated login cannot resolve as a scheduler worker", async () => {
  await assert.rejects(
    readEntityCoreSchedulerWorkerPrincipal(clientFor([principalRow({ rolbypassrls: true })])),
    (error) => error?.code === "worker_principal_invalid",
  );
});

test("a login with extra role memberships cannot resolve as a scheduler worker", async () => {
  await assert.rejects(
    readEntityCoreSchedulerWorkerPrincipal(clientFor([principalRow({ no_extra_memberships: false })])),
    (error) => error?.code === "worker_principal_invalid",
  );
});

test("a login mapped to a different effective service role cannot resolve", async () => {
  await assert.rejects(
    readEntityCoreSchedulerWorkerPrincipal(clientFor([principalRow({ effective_role: "neondb_owner" })])),
    (error) => error?.code === "worker_principal_invalid",
  );
});
