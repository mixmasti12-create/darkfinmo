import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const migration = await readFile(
  new URL("../db/migrations/0002_auth_context_and_research_constraints.sql", import.meta.url),
  "utf8",
);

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

test("paper trading remains simulated and research evidence stays unverified", () => {
  assert.ok(migration.includes("currency = 'INR' AND initial_virtual_cash = 1000 AND demo_only = true"));
  assert.ok(migration.includes("state = 'simulated' AND demo_only = true"));
  assert.ok(migration.includes("verification_status = 'user_supplied_unverified'"));
  assert.ok(migration.includes("DROP CONSTRAINT IF EXISTS research_evidence_verification_status_check"));
});
