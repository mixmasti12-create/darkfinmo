import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const [migration, tradingMigration, retiredLedgerMigration] = await Promise.all([
  readFile(new URL("../db/migrations/0002_auth_context_and_research_constraints.sql", import.meta.url), "utf8"),
  readFile(new URL("../db/migrations/0004_trading_intelligence.sql", import.meta.url), "utf8"),
  readFile(new URL("../db/migrations/0015_retire_legacy_order_ledgers.sql", import.meta.url), "utf8"),
]);

test("Neon identity is exposed through a least-privilege owner view", () => {
  assert.match(migration, /CREATE OR REPLACE VIEW public\.auth_user_context\s+WITH \(security_invoker = false\)\s+AS SELECT auth\.user_id\(\)::uuid AS user_id;/);
  assert.match(migration, /CREATE OR REPLACE FUNCTION public\.current_user_id\(\)\s+RETURNS uuid\s+LANGUAGE sql\s+STABLE\s+PARALLEL SAFE\s+AS \$\$ SELECT user_id FROM public\.auth_user_context \$\$/);
  assert.match(migration, /REVOKE ALL ON public\.auth_user_context FROM PUBLIC, anonymous;/);
  assert.match(migration, /GRANT SELECT ON public\.auth_user_context TO authenticated;/);
  assert.match(migration, /REVOKE ALL ON FUNCTION public\.current_user_id\(\) FROM PUBLIC, anonymous;/);
  assert.match(migration, /GRANT EXECUTE ON FUNCTION public\.current_user_id\(\) TO authenticated;/);
  assert.doesNotMatch(migration, /GRANT USAGE ON SCHEMA auth TO authenticated/i);
  assert.doesNotMatch(migration, /SECURITY DEFINER/i);
});

test("all user-owned tables use the authenticated identity for defaults and RLS", () => {
  const tables = [
    "user_profiles",
    "user_watchlist_items",
    "forecast_snapshots",
    "forecast_outcomes",
    "paper_accounts",
    "paper_orders",
    "research_evidence",
  ];
  for (const table of tables) {
    assert.ok(
      migration.includes(`ALTER TABLE public.${table} ALTER COLUMN user_id SET DEFAULT public.current_user_id();`),
      `${table} must default user_id from the authenticated session`,
    );
  }
  assert.equal((migration.match(/CREATE POLICY /g) ?? []).length, 14);
  assert.ok(migration.includes("USING ((SELECT public.current_user_id()) = user_id)"));
  assert.ok(migration.includes("WITH CHECK ((SELECT public.current_user_id()) = user_id)"));
});

test("historical simulated ledgers are retired without deleting their records", () => {
  const tables = ["paper_accounts", "paper_orders", "trading_paper_accounts", "trading_paper_orders"];
  for (const table of tables) {
    const historicalMigration = table.startsWith("trading_paper_") ? tradingMigration : migration;
    assert.ok(historicalMigration.includes("public." + table), table + " remains represented in migration history");
    assert.ok(retiredLedgerMigration.includes("public." + table), table + " must be included in retirement");
  }
  assert.match(retiredLedgerMigration, /REVOKE ALL PRIVILEGES ON TABLE/);
  assert.match(retiredLedgerMigration, /DROP TRIGGER IF EXISTS trading_paper_order_limits/);
  assert.match(retiredLedgerMigration, /DROP FUNCTION IF EXISTS public\\.enforce_trading_paper_order_limits/);
  assert.doesNotMatch(retiredLedgerMigration, /GRANT\\s+(?:SELECT|INSERT|UPDATE|DELETE)/i);
  assert.doesNotMatch(retiredLedgerMigration, /\\b(?:DROP TABLE|TRUNCATE|DELETE\\s+FROM)\\b/i);
  assert.ok(migration.includes("verification_status = 'user_supplied_unverified'"));
  assert.ok(migration.includes("DROP CONSTRAINT IF EXISTS research_evidence_verification_status_check"));
});
