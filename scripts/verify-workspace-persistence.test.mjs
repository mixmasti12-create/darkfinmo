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

const researchDesk = await readFile(new URL("../src/research-desk.tsx", import.meta.url), "utf8");

test("private account export covers all account-owned public tables without exporting owner IDs or Auth secrets", async () => {
  const tables = [
    "forecast_outcomes",
    "forecast_snapshots",
    "paper_accounts",
    "paper_orders",
    "research_evidence",
    "trading_alerts",
    "trading_paper_accounts",
    "trading_paper_orders",
    "trading_research_evidence",
    "trading_strategy_runs",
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

test("account watchlist uses authenticated row-level storage without a client-supplied owner ID", () => {
  assert.match(store, /\.from\("user_watchlist_items"\)/);
  assert.match(store, /function normalizeWatchlistSymbol/);
  assert.match(store, /\.insert\(\{ symbol \}\)/);
  assert.match(store, /\.delete\(\)/);
  assert.match(store, /\.eq\("id", id\)/);
  assert.doesNotMatch(store, /user_id\s*:/);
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
    ["workspace_records", "research_evidence", "user_watchlist_items", "user_watchlist_items"],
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
  assert.match(cloudMigration, /CREATE TABLE IF NOT EXISTS public\\.agent_os_cloud_snapshots/);
  assert.match(cloudMigration, /user_id uuid PRIMARY KEY DEFAULT public\\.current_user_id\\(\\)/);
  assert.match(cloudMigration, /REFERENCES neon_auth\\."user"\\(id\\) ON DELETE CASCADE/);
  assert.match(cloudMigration, /pg_column_size\\(payload\\) <= 900000/);
  assert.match(cloudMigration, /ENABLE ROW LEVEL SECURITY/);
  assert.equal((cloudMigration.match(/CREATE POLICY agent_os_cloud_snapshots_owner_/g) ?? []).length, 3);
  assert.match(cloudMigration, /FOR SELECT TO authenticated[\\s\\S]*?USING \\(\\(SELECT public\\.current_user_id\\(\\)\\) = user_id\\)/);
  assert.match(cloudMigration, /FOR INSERT TO authenticated[\\s\\S]*?WITH CHECK \\(\\(SELECT public\\.current_user_id\\(\\)\\) = user_id\\)/);
  assert.match(cloudMigration, /FOR UPDATE TO authenticated[\\s\\S]*?USING \\(\\(SELECT public\\.current_user_id\\(\\)\\) = user_id\\)/);
  assert.match(cloudMigration, /GRANT SELECT, INSERT, UPDATE ON TABLE public\\.agent_os_cloud_snapshots/);
  assert.doesNotMatch(cloudMigration, /GRANT[^;]*DELETE/i);
  assert.doesNotMatch(cloudMigration, /DROP TABLE|TRUNCATE|ALTER TABLE public\\.(?!agent_os_cloud_snapshots)/i);
});

test("Agent OS snapshots export only user state and enforce a bounded, consistent read", () => {
  assert.match(agentCore, /CLOUD_SNAPSHOT_STORE_NAMES = \\[/);
  assert.match(agentCore, /CLOUD_SNAPSHOT_MAX_BYTES = 800_000/);
  assert.match(agentCore, /format: "darkfinmo-agent-os-cloud-snapshot"/);
  assert.match(agentCore, /const transaction = this\\.db\\(\\)\\.transaction\\(storeNames, "readonly"\\)/);
  assert.match(agentCore, /getAll\\(\\)\\) as Array<Record<string, unknown>>/);
  for (const excluded of ["agents", "skills", "workspaces", "meta"]) {
    assert.doesNotMatch(
      agentCore.slice(agentCore.indexOf("const CLOUD_SNAPSHOT_STORE_NAMES"), agentCore.indexOf("const SAFE_TASK_TYPES")),
      new RegExp('"' + excluded + '"'),
    );
  }
});

test("Agent OS restore never overwrites local work and disarms restored execution", () => {
  const restore = agentCore.slice(agentCore.indexOf("async restoreCloudSnapshot"), agentCore.indexOf("async snapshot()"));
  assert.match(restore, /schemaVersion !== BROWSER_AGENT_OS_SCHEMA_VERSION/);
  assert.match(restore, /transaction\\.objectStore\\(name\\)\\.count\\(\\)/);
  assert.match(restore, /clean browser Agent OS profile/);
  assert.match(restore, /autoDispatch: false/);
  assert.match(restore, /status: next\\.status === "running" \\? "queued" : next\\.status/);
  assert.match(restore, /installed: false/);
  assert.match(restore, /enabled: false/);
  assert.match(restore, /transaction\\.objectStore\\(storeName\\)\\.put\\(record\\)/);
  assert.doesNotMatch(restore, /objectStore\\([^)]*\\)\\.clear\\(/);
  assert.match(agentCore, /route === "\\/cloud-snapshot/export"/);
  assert.match(agentCore, /route === "\\/cloud-snapshot/restore"/);
});

test("Agent OS cloud upload and restore require explicit actions bound to the active account", () => {
  assert.match(cloudBackupPanel, /assertAuthenticatedUserId\\(client, userId\\)/);
  assert.match(cloudBackupPanel, /readAuthenticatedUserId\\(client\\)/);
  assert.match(cloudBackupPanel, /\\.from\\("agent_os_cloud_snapshots"\\)/);
  assert.match(cloudBackupPanel, /\\.insert\\(values\\)/);
  assert.match(cloudBackupPanel, /\\.update\\(values\\)\\.eq\\("user_id", userId\\)/);
  assert.match(cloudBackupPanel, /Back up to account/);
  assert.match(cloudBackupPanel, /Restore to this browser/);
  assert.match(cloudBackupPanel, /Restore is additive-only/);
  assert.doesNotMatch(cloudBackupPanel, /user_id\\s*:/);
  assert.doesNotMatch(cloudBackupPanel, /useEffect\\(/);
  assert.match(missionControlSource, /<AgentOSCloudBackupPanel \\/>/);
});
