import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const migration = await readFile(
  new URL("../db/migrations/0004_trading_intelligence.sql", import.meta.url),
  "utf8",
);

test("Trading Intelligence migration has a valid PostgreSQL trigger-function delimiter", () => {
  assert.match(
    migration,
    /CREATE OR REPLACE FUNCTION public\.enforce_trading_paper_order_limits\(\)[\s\S]*?LANGUAGE plpgsql[\s\S]*?AS \$\$[\s\S]*?END;\s*\$\$;/,
  );
  assert.doesNotMatch(migration, /AS \$\nDECLARE/);
  assert.doesNotMatch(migration, /\nEND;\n\$;\n/);
});

test("paper ledger tables enforce owner identity, simulation-only state and RLS", () => {
  for (const table of [
    "trading_paper_accounts",
    "trading_paper_orders",
    "trading_strategy_runs",
    "trading_alerts",
    "trading_research_evidence",
  ]) {
    assert.match(migration, new RegExp("ALTER TABLE public\\." + table + " ENABLE ROW LEVEL SECURITY"));
  }
  assert.match(migration, /DEFAULT public\.current_user_id\(\)/);
  assert.match(migration, /REFERENCES neon_auth\."user"\(id\) ON DELETE CASCADE/);
  assert.match(migration, /demo_only boolean NOT NULL DEFAULT true CHECK \(demo_only = true\)/);
  assert.match(migration, /state text NOT NULL DEFAULT 'simulated_filled' CHECK \(state = 'simulated_filled'\)/);
  assert.match(migration, /CREATE POLICY trading_paper_orders_owner_insert/);
  assert.match(migration, /CREATE POLICY trading_paper_accounts_owner_insert/);
});

test("database trigger rejects over-cash buys and short-selling", () => {
  assert.match(migration, /pg_advisory_xact_lock\(hashtextextended\(NEW\.account_id::text, 0\)\)/);
  assert.match(migration, /NEW\.quantity \* NEW\.fill_price \+ NEW\.fees > available_cash/);
  assert.match(migration, /NEW\.side = 'sell' AND NEW\.quantity > held_quantity/);
  assert.match(migration, /CREATE TRIGGER trading_paper_order_limits/);
});
const exchangeMigration = await readFile(
  new URL("../db/migrations/0005_paper_ledger_exchange_identity.sql", import.meta.url),
  "utf8",
);

test("forward paper-ledger migration keeps migration 0004 intact and is transaction-wrapped", () => {
  assert.match(exchangeMigration, /^-- Forward migration:[\s\S]*?BEGIN;/);
  assert.match(exchangeMigration, /COMMIT;\s*$/);
  assert.match(exchangeMigration, /CREATE OR REPLACE FUNCTION public\.enforce_trading_paper_order_limits\(\)/);
  assert.match(exchangeMigration, /CREATE INDEX IF NOT EXISTS trading_paper_orders_account_instrument_filled_idx/);
  assert.match(exchangeMigration, /account_id, user_id, symbol, exchange, filled_at/);
});

test("paper sell inventory is isolated by account, owner, symbol and null-safe exchange identity", () => {
  for (const predicate of [
    /order_row\.account_id = NEW\.account_id/,
    /order_row\.user_id = NEW\.user_id/,
    /order_row\.symbol = NEW\.symbol/,
    /order_row\.exchange IS NOT DISTINCT FROM NEW\.exchange/,
    /order_row\.state = 'simulated_filled'/,
  ]) {
    assert.match(exchangeMigration, predicate);
  }
  assert.match(exchangeMigration, /NEW\.side = 'sell' AND NEW\.quantity > held_quantity/);
});

test("paper cash buying power stays account-wide rather than exchange-scoped", () => {
  const cashQuery = exchangeMigration.match(
    /SELECT\s+account_initial_cash[\s\S]*?INTO available_cash[\s\S]*?;/,
  )?.[0];
  assert.ok(cashQuery, "the forward migration must calculate remaining account cash");
  assert.match(cashQuery, /order_row\.account_id = NEW\.account_id/);
  assert.match(cashQuery, /order_row\.user_id = NEW\.user_id/);
  assert.match(cashQuery, /order_row\.state = 'simulated_filled'/);
  assert.doesNotMatch(cashQuery, /order_row\.(?:symbol|exchange)/);
});
