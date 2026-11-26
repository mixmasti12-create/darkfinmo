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
