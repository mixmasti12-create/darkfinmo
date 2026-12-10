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
const mainEntry = await readFile(new URL("../src/main.tsx", import.meta.url), "utf8");
const indexHtml = await readFile(new URL("../index.html", import.meta.url), "utf8");
const accountWatchlist = await readFile(new URL("../src/account-watchlist.tsx", import.meta.url), "utf8");
const accountPanel = await readFile(new URL("../src/account-panel.tsx", import.meta.url), "utf8");
const cloudMigration = await readFile(new URL("../db/migrations/0008_agent_os_cloud_snapshots.sql", import.meta.url), "utf8");
const agentCore = await readFile(new URL("../src/browser-agent-os/core.ts", import.meta.url), "utf8");
const cloudBackupPanel = await readFile(new URL("../src/browser-agent-os/cloud-backup-panel.tsx", import.meta.url), "utf8");
const missionControlSource = await readFile(new URL("../src/mission-control.tsx", import.meta.url), "utf8");
const cloudQueueMigration = await readFile(new URL("../db/migrations/0009_agent_os_job_queue.sql", import.meta.url), "utf8");
const cloudQueuePanel = await readFile(new URL("../src/browser-agent-os/cloud-queue-panel.tsx", import.meta.url), "utf8");

const researchDesk = await readFile(new URL("../src/research-desk.tsx", import.meta.url), "utf8");

test("private account export covers all account-owned public tables without exporting owner IDs or Auth secrets", async () => {
  const tables = [
    "agent_os_cloud_snapshots",
    "agent_os_job_events",
    "agent_os_job_queue",
    "forecast_outcomes",
    "forecast_snapshots",
    "research_evidence",
    "trading_alerts",
    "trading_research_evidence",
    "trading_strategy_runs",
    "user_connector_audit_events",
    "user_connector_links",
    "user_entity_chat_conversations",
    "user_profiles",
    "user_watchlist_items",
    "workspace_records",
  ];
  assert.match(store, /export async function exportPrivateAccountData/);
  assert.match(store, /const client = await authenticatedClient\(\)/);
  assert.match(store, /\.select\("\*", \{ count: "exact" \}\)/);
  assert.match(store, /\.limit\(ACCOUNT_EXPORT_MAX_ROWS_PER_TABLE \+ 1\)/);
  assert.match(store, /typeof response\.count !== "number"/);
  assert.match(store, /key !== "user_id"/);
  assert.match(store, /ACCOUNT_EXPORT_MAX_ROWS_PER_TABLE = 500/);
  assert.doesNotMatch(store, /\.range\(/);
  assert.match(store, /ACCOUNT_EXPORT_MAX_BYTES = 20 \* 1024 \* 1024/);
  assert.match(store, /darkfinmo-account-data-export/);
  assert.match(store, /not a Neon database backup/);
  for (const table of tables) assert.match(store, new RegExp('table: "' + table + '"'));
  const registryStart = store.indexOf("export const PRIVATE_ACCOUNT_EXPORT_TABLES");
  const registryEnd = store.indexOf("] as const;", registryStart);
  const exportRegistry = store.slice(registryStart, registryEnd);
  for (const retired of ["paper_accounts", "paper_orders", "trading_paper_accounts", "trading_paper_orders"]) {
    assert.ok(!exportRegistry.includes('table: "' + retired + '"'), retired + " must not be exported");
  }
  assert.doesNotMatch(accountPanel, /paper-trading/i);
  assert.match(accountPanel, /retired legacy ledger data/);
  assert.doesNotMatch(store, /\.from\("neon_auth/);
});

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
  const saveStart = store.indexOf("export async function saveWorkspaceRecord");
  const saveEnd = store.indexOf("export async function listWorkspaceRecords", saveStart);
  assert.ok(saveStart >= 0 && saveEnd > saveStart);
  const saveFunction = store.slice(saveStart, saveEnd);
  assert.match(saveFunction, /\.insert\(\{ record_type: recordType, title: cleanTitle, payload \}\)/);
  assert.doesNotMatch(saveFunction, /user_id\s*:/);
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

test("account watchlist uses authenticated row-level storage without a client-supplied owner ID", () => {
  assert.match(store, /\.from\("user_watchlist_items"\)/);
  assert.match(store, /function normalizeWatchlistSymbol/);
  assert.match(store, /\.insert\(\{ symbol \}\)/);
  assert.match(store, /\.delete\(\)/);
  assert.match(store, /\.eq\("id", id\)/);
  const addStart = store.indexOf("export async function addAccountWatchlistItem");
  const addEnd = store.indexOf("export async function removeAccountWatchlistItem", addStart);
  assert.ok(addStart >= 0 && addEnd > addStart);
  const addFunction = store.slice(addStart, addEnd);
  assert.match(addFunction, /\.insert\(\{ symbol \}\)/);
  assert.doesNotMatch(addFunction, /user_id\s*:/);
  assert.match(baseMigration, /ALTER TABLE public\.user_watchlist_items ENABLE ROW LEVEL SECURITY/);
  assert.match(baseMigration, /CREATE POLICY watchlist_owner_all ON public\.user_watchlist_items/);
});

test("Portfolio Studio mounts account watchlist separately from browser-local watchlist", () => {
  assert.match(indexHtml, /id="accountWatchlistMount"/);
  assert.match(mainEntry, /createRoot\(accountWatchlistHost\)/);
  assert.match(mainEntry, /<AccountWatchlist \/>/);
  assert.match(accountWatchlist, /Load account list/);
  assert.match(accountWatchlist, /Add to account/);
  assert.match(accountWatchlist, /Remove/);
});

test("sign-out clears account-only records from every workspace panel", () => {
  assert.match(accountPanel, /darkfinmo:account-signed-out/);
  for (const source of [dataStudio, mlWorkbench, researchDesk, accountWatchlist]) {
    assert.match(source, /addEventListener\("darkfinmo:account-signed-out"/);
  }
  assert.match(dataStudio, /setSavedDatasets\(\[\]\)/);
  assert.match(mlWorkbench, /setSavedExperiments\(\[\]\)/);
  assert.match(researchDesk, /setSavedSources\(\[\]\)/);
  assert.match(accountWatchlist, /setItems\(\[\]\)/);
});


test("account panel reconciles the Neon session when a tab regains focus or visibility", () => {
  assert.match(accountPanel, /addEventListener\("focus", reconcileSession\)/);
  assert.match(accountPanel, /addEventListener\("visibilitychange", reconcileSession\)/);
  assert.match(accountPanel, /userRef\.current/);
  assert.match(accountPanel, /darkfinmo:account-signed-out/);
});

test("Data API write requests do not append pagination parameters", () => {
  const writeRequests = [...store.matchAll(
    /const response = await client\.from\("([^"]+)"\)([\s\S]*?);/g,
  )].filter(([, , query]) => /^\s*\.(?:insert|update|delete)\(/.test(query));

  assert.deepEqual(
    writeRequests.map(([ , table ]) => table),
    ["agent_os_job_queue", "workspace_records", "research_evidence", "user_watchlist_items", "user_watchlist_items"],
  );
  for (const [, table, query] of writeRequests) {
    assert.doesNotMatch(query, /\.limit\s*\(/, table + " writes must not include Data API pagination");
  }
});

test("private account exports and profile loads are pinned to the initiating authenticated user", () => {
  assert.match(store, /exportPrivateAccountData\(expectedUserId: string\)/);
  assert.match(store, /assertAuthenticatedUserId\(client, expectedUserId\)/);
  assert.match(store, /rows\.some\(\(row\) => row\.user_id !== expectedUserId\)/);
  assert.match(accountPanel, /exportPrivateAccountData\(requestingUserId\)/);
  assert.match(accountPanel, /assertAuthenticatedUserId\(neonClient, requestingUserId\)/);

  const profileLoader = accountPanel.slice(
    accountPanel.indexOf("async function loadProfile"),
    accountPanel.indexOf("async function submit"),
  );
  assert.equal((profileLoader.split("assertAuthenticatedUserId(client, current.id)").length - 1), 4);
  assert.match(profileLoader, /userRef\.current\?\.id !== current\.id/);
});




test("Agent OS cloud snapshots are additive, one-per-account and protected by owner RLS", () => {
  for (const fragment of [
    "CREATE TABLE IF NOT EXISTS public.agent_os_cloud_snapshots",
    "user_id uuid PRIMARY KEY DEFAULT public.current_user_id()",
    'REFERENCES neon_auth."user"(id) ON DELETE CASCADE',
    "pg_column_size(payload) <= 900000",
    "ENABLE ROW LEVEL SECURITY",
    "GRANT SELECT, INSERT, UPDATE ON TABLE public.agent_os_cloud_snapshots",
    "FOR SELECT TO authenticated",
    "FOR INSERT TO authenticated",
    "FOR UPDATE TO authenticated",
    "USING ((SELECT public.current_user_id()) = user_id)",
    "WITH CHECK ((SELECT public.current_user_id()) = user_id)",
  ]) assert.ok(cloudMigration.includes(fragment), "migration must include " + fragment);
  assert.equal((cloudMigration.match(/CREATE POLICY agent_os_cloud_snapshots_owner_/g) ?? []).length, 3);
  assert.ok(!/GRANT[^;]*DELETE/i.test(cloudMigration));
  assert.ok(!/DROP TABLE|TRUNCATE/i.test(cloudMigration));
  assert.ok(!cloudMigration.includes("ALTER TABLE public.") || cloudMigration.includes("ALTER TABLE public.agent_os_cloud_snapshots"));
});

test("Agent OS snapshots export only user state and enforce a bounded, consistent read", () => {
  assert.ok(agentCore.includes("const CLOUD_SNAPSHOT_STORE_NAMES = ["));
  assert.ok(agentCore.includes("const CLOUD_SNAPSHOT_MAX_BYTES = 800_000"));
  assert.ok(agentCore.includes('format: "darkfinmo-agent-os-cloud-snapshot"'));
  assert.ok(agentCore.includes('this.db().transaction(storeNames, "readonly")'));
  assert.ok(agentCore.includes("transaction.objectStore(name).getAll()"));
  const exportStores = agentCore.slice(agentCore.indexOf("const CLOUD_SNAPSHOT_STORE_NAMES"), agentCore.indexOf("const EXECUTABLE_SPECIALIST_IDS"));
  for (const excluded of ['"agents"', '"skills"', '"workspaces"', '"meta"']) {
    assert.ok(!exportStores.includes(excluded), "snapshot must not export canonical " + excluded + " state");
  }
});

test("Agent OS restore never overwrites local work and disarms restored execution", () => {
  const restore = agentCore.slice(agentCore.indexOf("async restoreCloudSnapshot"), agentCore.indexOf("async snapshot()"));
  for (const fragment of [
    "snapshot.schemaVersion === 4",
    "snapshot.schemaVersion === BROWSER_AGENT_OS_SCHEMA_VERSION",
    "!supportedSnapshotSchema",
    "transaction.objectStore(name).count()",
    "clean browser Agent OS profile",
    "autoDispatch: false",
    'status: next.status === "running" ? "queued" : next.status',
    "installed: false",
    "enabled: false",
    "transaction.objectStore(storeName).put(record)",
  ]) assert.ok(restore.includes(fragment), "restore must enforce " + fragment);
  assert.ok(!restore.includes(".clear("), "restore must never clear existing stores");
  assert.ok(agentCore.includes('route === "/cloud-snapshot/export"'));
  assert.ok(agentCore.includes('route === "/cloud-snapshot/restore"'));
  assert.ok(agentCore.includes('route === "/cloud-snapshot/binding"'));
  assert.ok(agentCore.includes('route === "/cloud-snapshot/bind-account"'));
  assert.ok(restore.includes('transaction.objectStore("meta").get("cloudSnapshotOwner")'));
  assert.ok(restore.includes("ownerUserId"));
  assert.ok(restore.includes("accountBound: true"));
});

test("Agent OS cloud upload and restore require explicit actions bound to the active account", () => {
  for (const fragment of [
    "assertAuthenticatedUserId(client, userId)",
    "user_id: userId",
    '"/cloud-snapshot/binding"',
    '"/cloud-snapshot/bind-account"',
    "window.confirm",
    "separate browser profile",
    "readAuthenticatedUserId(client)",
    '.from("agent_os_cloud_snapshots")',
    ".insert(values)",
    '.update(values).eq("user_id", userId)',
    "Back up to account",
    "Restore to this browser",
    "Restore is additive-only",
  ]) assert.ok(cloudBackupPanel.includes(fragment), "cloud panel must include " + fragment);
  assert.ok(cloudBackupPanel.includes("user_id: userId"), "the client binds the insert to the verified session owner");
  assert.ok(!cloudBackupPanel.includes("useEffect("), "cloud backup must not run automatically");
  assert.ok(missionControlSource.includes("<AgentOSCloudBackupPanel />"));
  assert.ok(cloudBackupPanel.includes('darkfinmo:agent-os-cloud-restored'));
  assert.ok(missionControlSource.includes('darkfinmo:agent-os-cloud-restored'));
});


test("private account export includes the private Agent OS queue and audit event tables", () => {
  assert.ok(store.includes('table: "agent_os_job_queue"'));
  assert.ok(store.includes('table: "agent_os_job_events"'));
  assert.ok(cloudQueueMigration.includes("ENABLE ROW LEVEL SECURITY"));
  assert.ok(cloudQueueMigration.includes("agent_os_job_queue_owner_select"));
  assert.ok(cloudQueueMigration.includes("agent_os_job_events_owner_select"));
  assert.ok(cloudQueuePanel.includes("Persistent cloud task queue"));
  assert.ok(cloudQueuePanel.includes("Manual only"));
  assert.ok(cloudQueuePanel.includes("No task is claimed, executed, retried or scheduled"));
  assert.ok(missionControlSource.includes("<AgentOSCloudQueuePanel />"));
});
