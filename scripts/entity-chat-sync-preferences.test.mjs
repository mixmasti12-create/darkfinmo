import assert from "node:assert/strict";
import { test } from "node:test";
import {
  clearEntityChatSyncRuntimeOwners,
  getEntityChatSyncPreference,
  getEntityChatSyncRuntimeOwner,
  setEntityChatSyncPreference,
  setEntityChatSyncRuntimeOwner,
} from "../src/entity-chat-sync-preferences.mjs";

function createStorage() {
  const values = new Map();
  return {
    getItem(key) { return values.has(key) ? values.get(key) : null; },
    setItem(key, value) { values.set(key, String(value)); },
    values,
  };
}

test("conversation sync consent is isolated by both account and conversation", () => {
  const storage = createStorage();
  assert.equal(setEntityChatSyncPreference(storage, "account-a", "chat-1", true), true);
  assert.equal(getEntityChatSyncPreference(storage, "account-a", "chat-1"), true);
  assert.equal(getEntityChatSyncPreference(storage, "account-a", "chat-2"), false);
  assert.equal(getEntityChatSyncPreference(storage, "account-b", "chat-1"), false);
});

test("turning off sync for one conversation leaves other account consents intact", () => {
  const storage = createStorage();
  setEntityChatSyncPreference(storage, "account-a", "chat-1", true);
  setEntityChatSyncPreference(storage, "account-a", "chat-2", true);
  assert.equal(setEntityChatSyncPreference(storage, "account-a", "chat-1", false), true);
  assert.equal(getEntityChatSyncPreference(storage, "account-a", "chat-1"), false);
  assert.equal(getEntityChatSyncPreference(storage, "account-a", "chat-2"), true);
});

test("invalid identities and unavailable browser storage fail closed", () => {
  const storage = createStorage();
  assert.equal(getEntityChatSyncPreference(null, "account-a", "chat-1"), false);
  assert.equal(setEntityChatSyncPreference(null, "account-a", "chat-1", true), false);
  assert.equal(setEntityChatSyncPreference(storage, "", "chat-1", true), false);
  assert.equal(setEntityChatSyncPreference(storage, "account-a", "", true), false);
  assert.equal(getEntityChatSyncPreference(storage, "account-a", ""), false);
});

test("runtime sync authority is conversation-scoped and removed on disable or account change", () => {
  clearEntityChatSyncRuntimeOwners();
  setEntityChatSyncRuntimeOwner("chat-1", "account-a", true);
  setEntityChatSyncRuntimeOwner("chat-2", "account-b", true);
  assert.equal(getEntityChatSyncRuntimeOwner("chat-1"), "account-a");
  assert.equal(getEntityChatSyncRuntimeOwner("chat-2"), "account-b");
  setEntityChatSyncRuntimeOwner("chat-1", null, false);
  assert.equal(getEntityChatSyncRuntimeOwner("chat-1"), null);
  assert.equal(getEntityChatSyncRuntimeOwner("chat-2"), "account-b");
  clearEntityChatSyncRuntimeOwners();
  assert.equal(getEntityChatSyncRuntimeOwner("chat-2"), null);
});
