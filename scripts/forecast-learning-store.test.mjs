import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const migration = await readFile(
  new URL("../db/migrations/0006_forecast_learning_records.sql", import.meta.url),
  "utf8",
);
const store = await readFile(
  new URL("../src/forecast-learning-store.ts", import.meta.url),
  "utf8",
);
const workspace = await readFile(
  new URL("../src/trading-intelligence.tsx", import.meta.url),
  "utf8",
);
const browser = await readFile(
  new URL("../.qa/trading-intelligence-browser.mjs", import.meta.url),
  "utf8",
);

test("forecast cloud table is private, account-owned and protected by RLS", () => {
  assert.match(migration, /CREATE TABLE IF NOT EXISTS public\.forecast_learning_records/);
  assert.match(migration, /user_id uuid NOT NULL DEFAULT public\.current_user_id\(\)/);
  assert.match(migration, /REFERENCES neon_auth\."user"\(id\) ON DELETE CASCADE/);
  assert.match(migration, /UNIQUE \(user_id, record_key\)/);
  assert.match(migration, /ALTER TABLE public\.forecast_learning_records ENABLE ROW LEVEL SECURITY/);
  assert.match(migration, /REVOKE ALL PRIVILEGES ON TABLE public\.forecast_learning_records FROM PUBLIC, anonymous, authenticated/);
  assert.match(migration, /GRANT SELECT, INSERT, UPDATE ON TABLE public\.forecast_learning_records TO authenticated/);
  for (const policy of [
    "forecast_learning_records_owner_select",
    "forecast_learning_records_owner_insert",
    "forecast_learning_records_owner_settle",
  ]) assert.match(migration, new RegExp("CREATE POLICY " + policy));
  assert.match(migration, /public\.current_user_id\(\)/);
  assert.doesNotMatch(migration, /SECURITY DEFINER/i);
  assert.doesNotMatch(migration, /GRANT .*DELETE.*forecast_learning_records/i);
});

test("new cloud forecast rows must be pending with valid three-class probabilities", () => {
  assert.match(migration, /NEW\.status <> 'pending' OR NEW\.outcome IS NOT NULL/);
  assert.match(migration, /NEW\.forecast->>'schemaVersion' IS DISTINCT FROM '1'/);
  assert.match(migration, /NEW\.forecast->>'kind' IS DISTINCT FROM 'shadow_forecast'/);
  assert.match(migration, /p_up IS NULL OR p_down IS NULL OR p_hold IS NULL/);
  assert.match(migration, /p_up NOT BETWEEN 0 AND 1/);
  assert.match(migration, /abs\(\(p_up \+ p_down \+ p_hold\) - 1\) > 0\.002/);
  assert.match(migration, /pg_column_size\(forecast\) <= 65536/);
  assert.match(migration, /pg_column_size\(outcome\) <= 16384/);
});

test("cloud settlement is one-way and leaves the original prediction immutable", () => {
  assert.match(migration, /OLD\.status <> 'pending' OR NEW\.status <> 'scored'/);
  assert.match(migration, /NEW\.forecast IS DISTINCT FROM OLD\.forecast/);
  assert.match(migration, /NEW\.record_key IS DISTINCT FROM OLD\.record_key/);
  assert.match(migration, /NEW\.user_id IS DISTINCT FROM OLD\.user_id/);
  assert.match(migration, /COALESCE\(NEW\.outcome->>'actualClass', ''\) NOT IN \('up', 'down', 'hold'\)/);
  assert.match(migration, /NEW\.outcome->>'sourceVerified' IS DISTINCT FROM 'false'/);
  assert.match(migration, /NEW\.outcome->>'outcomeSourceName' IS DISTINCT FROM NEW\.forecast->>'sourceName'/);
  assert.match(migration, /NEW\.outcome->>'outcomeSourceReference' IS DISTINCT FROM NEW\.forecast->>'sourceReference'/);
  assert.match(migration, /expected_brier :=/);
  assert.match(migration, /expected_log_loss := -ln/);
  assert.match(migration, /actual_return_pct :=/);
  assert.match(migration, /expected_class := CASE/);
  assert.match(migration, /Forecast scores must match the frozen probabilities and target close/);
  assert.match(migration, /NEW\.settled_at IS DISTINCT FROM \(NEW\.outcome->>'scoredAt'\)::timestamptz/);
  assert.match(migration, /CREATE TRIGGER forecast_learning_records_integrity/);
  assert.match(migration, /WITH CHECK \(\(SELECT public\.current_user_id\(\)\) = user_id AND status = 'scored'\)/);
});

test("client cloud sync requires an authenticated Neon session and never supplies an owner ID", () => {
  assert.match(store, /if \(!authConfigured \|\| !neonClient\)/);
  assert.match(store, /import \{ assertAuthenticatedUserId \} from "\.\/account-session-guard\.mjs"/);
  assert.match(store, /await assertAuthenticatedUserId\(neonClient, expectedUserId\)/);
  assert.match(store, /syncShadowForecastLedger\(\s*expectedUserId: string,\s*localRecords: ShadowForecastRecord\[\]/);
  assert.match(workspace, /syncShadowForecastLedger\(localForecastOwnerScope, visibleShadowForecasts\)/);
  const scopedSessionChecks = store.match(/assertAuthenticatedUserId\(client, expectedUserId\)/g) ?? [];
  assert.ok(scopedSessionChecks.length >= 7, "every multi-step private sync read/write boundary must re-check the initiating account");
  assert.doesNotMatch(store, /user_id\s*:/);
  assert.match(store, /\.from\(TABLE\)/);
  assert.match(store, /\.limit\(MAX_CLOUD_RECORDS \+ 1\)/);
  assert.match(store, /MAX_CLOUD_RECORDS = 5000/);
  assert.match(store, /INSERT_BATCH_SIZE = 100/);
});

test("cloud sync inserts missing forecasts, settles only pending rows and preserves cloud outcomes", () => {
  assert.match(store, /\.insert\(batch\)/);
  assert.match(store, /\.update\(\{[\s\S]*?status: "scored"/);
  assert.match(store, /\.eq\("status", "pending"\)/);
  assert.match(store, /if \(cloudRow\.status === "scored"\)/);
  assert.match(store, /Cloud history wins/);
  assert.match(store, /sameFrozenShadowForecast/);
  assert.match(store, /A forecast with the same identity was concurrently stored with a different frozen prediction/);
  assert.match(store, /normalizeLocalRecords/);
  assert.match(store, /Re-read, then verify both presence and the frozen prediction/);
  assert.match(store, /if \(existing && localRecord\) assertCloudForecastMatchesLocal\(localRecord, existing\)/);
  assert.match(store, /concurrently stored with a different frozen prediction/);
  assert.match(store, /No partial cloud history was merged/);
});

test("missing migration or missing auth fails closed without deleting local forecasts", () => {
  assert.match(store, /Private forecast storage is not configured on this deployment/);
  assert.match(workspace, /catch \(caught\)[\s\S]*?Private forecast history could not be synced\. Local records have been preserved\./);
  assert.match(workspace, /setShadowForecasts\(\[\]\);/);
  assert.match(workspace, /setShadowForecasts\(result\.records\.filter/);
});

test("cloud records are not written into shared browser localStorage and are cleared from memory on sign-out", () => {
  assert.match(workspace, /window\.localStorage\.setItem\(shadowForecastStorageKey\(localForecastOwnerScope\), JSON\.stringify\(shadowForecasts\)\)/);
  assert.match(workspace, /function shadowForecastStorageKey\(ownerScope: string\)/);
  assert.match(workspace, /loadShadowForecastLedger\(userId\)/);
  assert.match(workspace, /loadShadowForecastLedger\("anonymous"\)/);
  assert.doesNotMatch(workspace, /localStorage\.setItem\([^\n]*cloudShadowForecasts/);
  assert.match(workspace, /addEventListener\("darkfinmo:account-signed-out", onSignedOut\)/);
  assert.match(workspace, /setCloudShadowForecasts\(\[\]\)/);
  assert.match(workspace, /darkfinmo:account-signed-in/);
  assert.match(workspace, /const visibleShadowForecasts = useMemo/);
  assert.match(workspace, /setCloudShadowForecasts\(result\.records\)/);
});

test("browser smoke covers disabled account configuration without network writes", () => {
  assert.match(browser, /Sync private account/);
  assert.match(browser, /Private forecast storage is not configured on this deployment\./);
  assert.match(browser, /postRequests\.length, 0/);
});
