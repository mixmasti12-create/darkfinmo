import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const [migration, exchangeMigration, readOnlyMigration, fullyRetiredMigration, store, engine, declarations, indexHtml, navigation, workspaceStore, accountBrowserQa] = await Promise.all([
  readFile(new URL("../db/migrations/0004_trading_intelligence.sql", import.meta.url), "utf8"),
  readFile(new URL("../db/migrations/0005_paper_ledger_exchange_identity.sql", import.meta.url), "utf8"),
  readFile(new URL("../db/migrations/0007_legacy_paper_ledger_read_only.sql", import.meta.url), "utf8"),
  readFile(new URL("../db/migrations/0015_retire_legacy_order_ledgers.sql", import.meta.url), "utf8"),
  readFile(new URL("../src/trading-store.ts", import.meta.url), "utf8"),
  readFile(new URL("../src/trading-engine.js", import.meta.url), "utf8"),
  readFile(new URL("../src/trading-engine.d.ts", import.meta.url), "utf8"),
  readFile(new URL("../index.html", import.meta.url), "utf8"),
  readFile(new URL("../src/navigation.tsx", import.meta.url), "utf8"),
  readFile(new URL("../src/workspace-store.ts", import.meta.url), "utf8"),
  readFile(new URL("../.qa/account-workspace-browser.mjs", import.meta.url), "utf8"),
]);

test("existing private-ledger migrations are retained without destructive data changes", () => {
  assert.match(migration, /CREATE TABLE IF NOT EXISTS public\.trading_paper_accounts/);
  assert.match(migration, /CREATE TABLE IF NOT EXISTS public\.trading_paper_orders/);
  assert.match(exchangeMigration, /CREATE OR REPLACE FUNCTION public\.enforce_trading_paper_order_limits\(\)/);
  assert.doesNotMatch(migration + exchangeMigration, /DROP TABLE\s+public\.trading_paper_(?:accounts|orders)/i);
});

test("application runtime exposes no paper account, paper order or fill-management API", () => {
  assert.doesNotMatch(store, /TradingAccountRecord|TradingOrderRecord|listTradingAccounts|createTradingAccount|listTradingOrders|saveTradingOrder|trading_paper_(?:accounts|orders)/);
  assert.doesNotMatch(engine, /simulatePaperFill|calculatePaperPortfolio|legacyPaperMode/);
  assert.doesNotMatch(declarations, /PaperFill|PaperOrder|PaperPortfolio|simulatePaperFill|calculatePaperPortfolio/);
});

test("public UI and account exports contain no legacy paper-trading path", () => {
  assert.doesNotMatch(indexHtml, /id=["']page-paper["']|id=["']paperForm["']|renderPaper|paperForm/);
  assert.doesNotMatch(navigation, /page:\s*["']paper["']/);
  assert.doesNotMatch(store, /TradingAccountRecord|TradingOrderRecord|listTradingAccounts|createTradingAccount|listTradingOrders|saveTradingOrder|trading_paper_(?:accounts|orders)/);
  assert.doesNotMatch(engine, /simulatePaperFill|calculatePaperPortfolio|legacyPaperMode/);
  assert.doesNotMatch(declarations, /PaperFill|PaperOrder|PaperPortfolio|simulatePaperFill|calculatePaperPortfolio/);

  const exportStart = workspaceStore.indexOf("export const PRIVATE_ACCOUNT_EXPORT_TABLES");
  const exportEnd = workspaceStore.indexOf("] as const;", exportStart);
  assert.ok(exportStart >= 0 && exportEnd > exportStart, "private export table registry must exist");
  const exportRegistry = workspaceStore.slice(exportStart, exportEnd);
  const retired = ["paper_accounts", "paper_orders", "trading_paper_accounts", "trading_paper_orders"];
  for (const table of retired) {
    assert.doesNotMatch(exportRegistry, new RegExp('table: "' + table + '"'));
  }

  const mockStart = accountBrowserQa.indexOf("const privateExportTables = new Set([");
  const mockEnd = accountBrowserQa.indexOf("]);", mockStart);
  assert.ok(mockStart >= 0 && mockEnd > mockStart, "browser account-export fixtures must exist");
  const exportMock = accountBrowserQa.slice(mockStart, mockEnd);
  for (const table of retired) assert.equal(exportMock.includes('"' + table + '"'), false, table + " must not be mocked as exportable");
  assert.match(accountBrowserQa, /retiredOrderLedgerTables/);
});

test("non-execution research storage remains available", () => {
  assert.match(store, /export async function saveTradingRun/);
  assert.match(store, /export async function saveTradingAlert/);
  assert.match(store, /export async function saveTradingEvidence/);
});


test("legacy order-ledger records remain preserved but are inaccessible to application accounts", () => {
  const tables = ["paper_accounts", "paper_orders", "trading_paper_accounts", "trading_paper_orders"];
  for (const table of tables) {
    assert.ok(fullyRetiredMigration.includes("public." + table), table + " must be covered");
  }
  assert.match(fullyRetiredMigration, /REVOKE ALL PRIVILEGES ON TABLE/);
  for (const policy of [
    "paper_accounts_owner_select", "paper_orders_owner_select",
    "trading_paper_accounts_owner_select", "trading_paper_orders_owner_select",
  ]) assert.ok(fullyRetiredMigration.includes("DROP POLICY IF EXISTS " + policy));
  assert.match(fullyRetiredMigration, /DROP TRIGGER IF EXISTS trading_paper_order_limits/);
  assert.match(fullyRetiredMigration, /DROP FUNCTION IF EXISTS public\.enforce_trading_paper_order_limits/);
  assert.doesNotMatch(fullyRetiredMigration, /GRANT\s+SELECT/i);
  assert.doesNotMatch(fullyRetiredMigration, /\b(?:DROP TABLE|TRUNCATE|DELETE\s+FROM)\b/i);
});

test("legacy paper ledgers are read-only without deleting historical tables or rows", () => {
  const tables = [
    "paper_accounts",
    "paper_orders",
    "trading_paper_accounts",
    "trading_paper_orders",
  ];
  for (const table of tables) {
    assert.match(readOnlyMigration, new RegExp(`REVOKE ALL PRIVILEGES ON TABLE[\\s\\S]*?public\\.${table}[\\s\\S]*?FROM PUBLIC, anonymous, authenticated;`));
    assert.match(readOnlyMigration, new RegExp(`GRANT SELECT ON TABLE[\\s\\S]*?public\\.${table}[\\s\\S]*?TO authenticated;`));
  }
  for (const policy of [
    "paper_accounts_owner_insert",
    "paper_orders_owner_insert",
    "trading_paper_accounts_owner_insert",
    "trading_paper_orders_owner_insert",
  ]) {
    assert.match(readOnlyMigration, new RegExp(`DROP POLICY IF EXISTS ${policy}`));
  }
  assert.doesNotMatch(readOnlyMigration, /\b(?:DROP TABLE|TRUNCATE|DELETE\s+FROM)\b/i);
  assert.ok(readOnlyMigration.includes("GRANT SELECT ON TABLE"));
});
