import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const migration = await readFile(new URL("./db/migrations/0014_entity_chat_account_copies.sql", import.meta.url), "utf8");
const component = await readFile(new URL("./src/entity-chat-cloud.tsx", import.meta.url), "utf8");
const chat = await readFile(new URL("./src/entity-core-chat.tsx", import.meta.url), "utf8");
const store = await readFile(new URL("./src/entity-chat-store.ts", import.meta.url), "utf8");
const accountStore = await readFile(new URL("./src/workspace-store.ts", import.meta.url), "utf8");

test("Entity Core account chat copies are isolated by authenticated owner RLS", () => {
  assert.match(migration, /PRIMARY KEY \(user_id, conversation_id\)/);
  assert.match(migration, /DEFAULT public\.current_user_id\(\)/);
  assert.match(migration, /REFERENCES neon_auth\."user"\(id\) ON DELETE CASCADE/);
  assert.match(migration, /pg_column_size\(payload\) <= 900000/);
  assert.match(migration, /ENABLE ROW LEVEL SECURITY/);
  assert.equal((migration.match(/CREATE POLICY user_entity_chat_conversations_owner_/g) ?? []).length, 4);
  assert.match(migration, /GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public\.user_entity_chat_conversations\s+TO authenticated/);
});

test("Cloud chat transfer is explicit, bounded and pinned to the signed-in identity", () => {
  assert.match(component, /window\.confirm\(/);
  assert.match(component, /assertAuthenticatedUserId\(client, userId\)/);
  assert.match(component, /row\.user_id !== userId/);
  assert.match(component, /MAX_CLOUD_CONVERSATION_BYTES = 800_000/);
  assert.match(component, /Original files are not uploaded/);
  assert.match(component, /Existing local conversations are never overwritten/);
  assert.match(component, /\.delete\(\)/);
  assert.match(component, /darkfinmo:account-signed-out/);
  assert.match(component, /darkfinmo:account-signed-in/);
});

test("Restored chat content validates attachment bounds and rejects non-HTTPS source links", () => {
  assert.match(component, /function validHttpsUrl/);
  assert.match(component, /url\.protocol === "https:"/);
  assert.match(component, /file\.fileSize <= \(file\.kind === "word" \|\| file\.kind === "spreadsheet" \? 5 \* 1024 \* 1024 : 256 \* 1024\)/);
  assert.match(component, /message\.sources\.length > 6/);
  assert.match(component, /message\.attachments\.length > 3/);
  assert.match(component, /"word", "spreadsheet"/);
  assert.match(component, /validTimestamp\(message\.createdAt\)/);
});

test("Cloud conversation restore validates typed public research results against task identity", () => {
  assert.match(component, /message\.result !== undefined/);
  assert.match(component, /isEntityCorePublicResearchChatResult\(message\.result, message\.taskId\)/);
});

test("Restoring a cloud chat is additive and refuses local overwrites and capacity overflow", () => {
  assert.match(component, /loadEntityChatConversation\(row\.conversation_id\)/);
  assert.match(component, /if \(local\) throw new Error/);
  assert.match(component, /localRows\.length >= 80/);
  assert.match(component, /saveEntityChatConversation\(payload\.conversation\)/);
  assert.match(chat, /<EntityChatCloud activeConversation=\{active\}/);
  assert.match(chat, /onRestored=\{onCloudRestored\}/);
  assert.match(store, /scope: "this-browser-profile"/);
  assert.match(store, /crossDeviceSync: false/);
});

test("Account data export includes private Entity Core conversation records", () => {
  assert.match(accountStore, /table: "user_entity_chat_conversations"/);
});

test("Cloud chat restore validates public-page retrieval metadata and excerpt bounds", () => {
  assert.match(component, /item\.pageTitle === undefined \|\| item\.pageTitle === null/);
  assert.match(component, /item\.pagePublishedAt === undefined \|\| item\.pagePublishedAt === null/);
  assert.match(component, /item\.pageRetrievedAt === undefined \|\| item\.pageRetrievedAt === null \|\| validTimestamp/);
  assert.match(component, /item\.pageExcerpt.length <= 2_200/);
  assert.match(component, /item\.pageStatus === "retrieved-unverified" \|\| item\.pageStatus === "search-snippet-only"/);
});
