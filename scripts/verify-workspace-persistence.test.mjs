import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const migration = await readFile(
  new URL("../db/migrations/0003_workspace_records.sql", import.meta.url),
  "utf8",
);
const store = await readFile(
  new URL("../src/workspace-store.ts", import.meta.url),
  "utf8",
);
const baseMigration = await readFile(
  new URL("../db/migrations/0001_private_user_data.sql", import.meta.url),
  "utf8",
);
const dataStudio = await readFile(new URL("../src/data-studio.tsx", import.meta.url), "utf8");
const mlWorkbench = await readFile(new URL("../src/ml-workbench.tsx", import.meta.url), "utf8");

test("workspace records are account-owned and restricted to supported record types", () => {
  assert.match(migration, /record_type IN \('dataset', 'experiment'\)/);
  assert.match(migration, /DEFAULT public\.current_user_id\(\)/);
  assert.match(migration, /REFERENCES neon_auth\."user"\(id\) ON DELETE CASCADE/);
  assert.match(migration, /ENABLE ROW LEVEL SECURITY/);
  assert.equal((migration.match(/CREATE POLICY workspace_records_owner_/g) ?? []).length, 3);
  assert.match(migration, /USING \(\(SELECT public\.current_user_id\(\)\) = user_id\)/);
  assert.match(migration, /WITH CHECK \(\(SELECT public\.current_user_id\(\)\) = user_id\)/);
});

test("workspace records have a database size limit and the client applies a smaller bound", () => {
  assert.match(migration, /pg_column_size\(payload\) <= 1048576/);
  assert.match(store, /MAX_WORKSPACE_RECORD_BYTES = 800_000/);
  assert.match(store, /Sign in to save or load private account data/);
});

test("client relies on authenticated identity defaults and does not accept an owner id", () => {
  assert.match(store, /\.insert\(\{ record_type: recordType, title: cleanTitle, payload \}\)/);
  assert.doesNotMatch(store, /user_id\s*:/);
  assert.match(store, /\.eq\("record_type", recordType\)/);
});

test("saved research writes HTTPS source metadata to the existing protected evidence table", () => {
  assert.match(store, /url\.protocol !== "https:"/);
  assert.match(store, /\.from\("research_evidence"\)/);
  assert.match(baseMigration, /verification_status text NOT NULL DEFAULT 'user_supplied_unverified'/);
  assert.doesNotMatch(store, /verification_status\s*:/);
});

test("datasets are saved only through a user-triggered action", () => {
  assert.match(dataStudio, /saveWorkspaceRecord\("dataset", analysis\.fileName, analysis\)/);
  assert.match(dataStudio, /Save current dataset to account/);
  assert.match(dataStudio, /openSavedDataset\(record\)/);
});

test("experiment persistence stores metrics and omits row-level predictions", () => {
  assert.match(mlWorkbench, /saveWorkspaceRecord\("experiment"/);
  const summary = mlWorkbench.slice(mlWorkbench.indexOf("function summarizeResult"), mlWorkbench.indexOf("function summaryLabel"));
  assert.doesNotMatch(summary, /predictions\s*:/);
  assert.doesNotMatch(summary, /intervalPredictions\s*:/);
});
