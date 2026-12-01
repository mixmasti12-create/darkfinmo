import assert from "node:assert/strict";
import test from "node:test";
import {
  assertAuthenticatedUserId,
  readAuthenticatedUserId,
} from "../src/account-session-guard.mjs";

function clientFor(results) {
  let index = 0;
  return {
    auth: {
      async getSession() {
        const result = results[Math.min(index, results.length - 1)];
        index += 1;
        return result;
      },
    },
  };
}

test("reads the owner identity from the verified active session", async () => {
  const client = clientFor([{ data: { session: { user: { id: "user-a" } }, user: { id: "user-a" } } }]);
  assert.equal(await readAuthenticatedUserId(client), "user-a");
});

test("supports the auth response user field when the session user is omitted", async () => {
  const client = clientFor([{ data: { session: {}, user: { id: "user-b" } } }]);
  assert.equal(await readAuthenticatedUserId(client), "user-b");
});

test("rejects missing auth clients, auth errors and absent sessions", async () => {
  await assert.rejects(() => readAuthenticatedUserId(null), /verify the current account session/);
  await assert.rejects(
    () => readAuthenticatedUserId(clientFor([{ error: new Error("expired") }])),
    /verify the current account session/,
  );
  await assert.rejects(
    () => readAuthenticatedUserId(clientFor([{ data: { session: null, user: null } }])),
    /Sign in to continue/,
  );
});

test("requires the operation to remain bound to the original account", async () => {
  const client = clientFor([
    { data: { session: { user: { id: "user-a" } }, user: { id: "user-a" } } },
    { data: { session: { user: { id: "user-b" } }, user: { id: "user-b" } } },
  ]);
  assert.equal(await assertAuthenticatedUserId(client, "user-a"), "user-a");
  await assert.rejects(
    () => assertAuthenticatedUserId(client, "user-a"),
    /account changed during this operation/,
  );
});

test("rejects an empty expected identity before reading session state", async () => {
  let reads = 0;
  const client = { auth: { async getSession() { reads += 1; return { data: { user: { id: "user-a" } } }; } } };
  await assert.rejects(() => assertAuthenticatedUserId(client, ""), /identity.*missing/);
  assert.equal(reads, 0);
});
