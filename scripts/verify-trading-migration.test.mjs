import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const [migration, exchangeMigration, store, engine, declarations] = await Promise.all([
  readFile(new URL("../db/migrations/0004_trading_intelligence.sql", import.meta.url), "utf8"),
  readFile(new URL("../db/migrations/0005_paper_ledger_exchange_identity.sql", import.meta.url), "utf8"),
  readFile(new URL("../src/trading-store.ts", import.meta.url), "utf8"),
  readFile(new URL("../src/trading-engine.js", import.meta.url), "utf8"),
  readFile(new URL("../src/trading-engine.d.ts", import.meta.url), "utf8"),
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

test("non-execution research storage remains available", () => {
  assert.match(store, /export async function saveTradingRun/);
  assert.match(store, /export async function saveTradingAlert/);
  assert.match(store, /export async function saveTradingEvidence/);
});
