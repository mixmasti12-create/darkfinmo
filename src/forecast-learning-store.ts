import { authConfigured, neonClient } from "./auth-client";
import { assertAuthenticatedUserId } from "./account-session-guard.mjs";
import {
  parseShadowForecastLedger,
  sameFrozenShadowForecast,
  type ShadowForecastRecord,
} from "./forecast-learning.js";

const TABLE = "forecast_learning_records";
const MAX_CLOUD_RECORDS = 5000;
const INSERT_BATCH_SIZE = 100;

interface CloudForecastRow {
  record_key: string;
  forecast: unknown;
  status: "pending" | "scored";
  outcome: unknown | null;
  created_at: string;
  settled_at: string | null;
}

export interface ShadowForecastSyncResult {
  records: ShadowForecastRecord[];
  cloudRecords: number;
  uploaded: number;
  settled: number;
  cloudWasUpdated: boolean;
}

function messageFrom(error: unknown, fallback: string) {
  if (error && typeof error === "object" && "message" in error) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === "string" && message.trim()) return message.slice(0, 240);
  }
  return fallback;
}

async function authenticatedClient(expectedUserId: string) {
  if (!authConfigured || !neonClient) {
    throw new Error("Private forecast storage is not configured on this deployment.");
  }
  await assertAuthenticatedUserId(neonClient, expectedUserId);
  return neonClient;
}

/** Stable per-user key; no raw candle rows or credentials are sent to Neon. */
export function shadowForecastRecordKey(record: ShadowForecastRecord): string {
  const key = JSON.stringify([
    record.instrument,
    record.exchange ?? "",
    record.interval,
    record.sourceName,
    record.sourceReference,
    record.adjustmentTreatment,
    record.datasetFingerprint ?? "",
    record.modelVersion,
    record.asOf,
    record.horizonBars,
  ]);
  if (key.length > 4096) throw new Error("The forecast identity is too long to store safely.");
  return key;
}

function normalizeLocalRecords(records: ShadowForecastRecord[]) {
  const parsed = parseShadowForecastLedger(JSON.stringify(records));
  if (parsed.length !== records.length) {
    throw new Error("The local forecast journal contains an invalid record. Export it for review before cloud sync.");
  }
  const seen = new Set<string>();
  for (const record of parsed) {
    const key = shadowForecastRecordKey(record);
    if (seen.has(key)) throw new Error("The local journal contains duplicate forecast identities. No cloud changes were attempted.");
    seen.add(key);
  }
  return parsed;
}

function toInsertRow(record: ShadowForecastRecord) {
  return {
    record_key: shadowForecastRecordKey(record),
    // The original prediction is always stored in its pending form. The
    // separate outcome/status columns are the only fields that can change.
    forecast: { ...record, status: "pending", outcome: null },
    status: "pending" as const,
  };
}

function fromCloudRow(row: CloudForecastRow): ShadowForecastRecord {
  if (!row || !row.forecast || typeof row.forecast !== "object" || Array.isArray(row.forecast)) {
    throw new Error("The private forecast store returned a malformed forecast payload.");
  }
  const candidate = {
    ...(row.forecast as Record<string, unknown>),
    status: row.status,
    outcome: row.status === "scored" ? row.outcome : null,
  };
  const parsed = parseShadowForecastLedger(JSON.stringify([candidate]));
  if (!parsed[0]) throw new Error("A cloud forecast failed integrity validation and was not loaded.");
  if (shadowForecastRecordKey(parsed[0]) !== row.record_key) {
    throw new Error("A cloud forecast identity does not match its stored key. It was not loaded.");
  }
  return parsed[0];
}

function assertCloudForecastMatchesLocal(record: ShadowForecastRecord, row: CloudForecastRow) {
  if (!row.forecast || typeof row.forecast !== "object" || Array.isArray(row.forecast)) {
    throw new Error("A cloud forecast payload is malformed. Local records were preserved.");
  }
  const storedForecast = parseShadowForecastLedger(JSON.stringify([row.forecast]))[0];
  if (!storedForecast || !sameFrozenShadowForecast(record, storedForecast)) {
    throw new Error("A forecast with the same identity was concurrently stored with a different frozen prediction. No cloud version was overwritten; export both copies for review.");
  }
}

async function listCloudRows(
  client: NonNullable<typeof neonClient>,
  expectedUserId: string,
): Promise<CloudForecastRow[]> {
  await assertAuthenticatedUserId(client, expectedUserId);
  const response = await client.from(TABLE)
    .select("record_key,forecast,status,outcome,created_at,settled_at")
    .order("created_at", { ascending: true })
    .order("record_key", { ascending: true })
    .limit(MAX_CLOUD_RECORDS + 1);
  await assertAuthenticatedUserId(client, expectedUserId);
  if (response.error) {
    const code = "code" in response.error ? String(response.error.code ?? "") : "";
    if (["42P01", "PGRST205", "PGRST204"].includes(code)) {
      throw new Error("Private forecast storage is not configured on this deployment.");
    }
    throw new Error(messageFrom(response.error, "Private forecast history could not be loaded."));
  }
  const rows = (response.data ?? []) as CloudForecastRow[];
  if (rows.length > MAX_CLOUD_RECORDS) {
    throw new Error("The private forecast journal exceeds the current 5,000-record safe sync window. No partial cloud history was merged.");
  }
  return rows;
}

/**
 * Explicitly syncs the local prospective journal with the currently signed-in
 * account. Cloud rows are authoritative on conflicts. A pending forecast may
 * be settled once; an existing cloud outcome is never overwritten.
 */
export async function syncShadowForecastLedger(
  expectedUserId: string,
  localRecords: ShadowForecastRecord[],
): Promise<ShadowForecastSyncResult> {
  const records = normalizeLocalRecords(localRecords);
  const recordsByKey = new Map(records.map((record) => [shadowForecastRecordKey(record), record]));
  const client = await authenticatedClient(expectedUserId);
  let cloudRows = await listCloudRows(client, expectedUserId);
  let cloudByKey = new Map(cloudRows.map((row) => [row.record_key, row]));
  for (const record of records) {
    const key = shadowForecastRecordKey(record);
    const existing = cloudByKey.get(key);
    if (!existing) continue;
    assertCloudForecastMatchesLocal(record, existing);
  }
  const missing = records.filter((record) => !cloudByKey.has(shadowForecastRecordKey(record)));
  let uploaded = 0;

  for (let offset = 0; offset < missing.length; offset += INSERT_BATCH_SIZE) {
    const batch = missing.slice(offset, offset + INSERT_BATCH_SIZE).map(toInsertRow);
    await assertAuthenticatedUserId(client, expectedUserId);
    const inserted = await client.from(TABLE)
      .insert(batch)
      .select("record_key");
    await assertAuthenticatedUserId(client, expectedUserId);
    if (inserted.error) {
      // A second tab/device may have inserted the same unique record key.
      // Re-read, then verify both presence and the frozen prediction before
      // treating the collision as an idempotent concurrent insert.
      cloudRows = await listCloudRows(client, expectedUserId);
      cloudByKey = new Map(cloudRows.map((row) => [row.record_key, row]));
      for (const row of batch) {
        const existing = cloudByKey.get(row.record_key);
        const localRecord = recordsByKey.get(row.record_key);
        if (existing && localRecord) assertCloudForecastMatchesLocal(localRecord, existing);
      }
      const allPresent = batch.every((row) => cloudByKey.has(row.record_key));
      if (!allPresent) {
        throw new Error(messageFrom(inserted.error, "Some forecasts could not be uploaded. Existing local and cloud records were preserved."));
      }
    } else {
      uploaded += (inserted.data ?? []).length;
      cloudRows = await listCloudRows(client, expectedUserId);
      cloudByKey = new Map(cloudRows.map((row) => [row.record_key, row]));
    }
  }

  let settled = 0;
  for (const record of records) {
    if (record.status !== "scored" || !record.outcome) continue;
    const key = shadowForecastRecordKey(record);
    const cloudRow = cloudByKey.get(key);
    if (!cloudRow) continue;
    if (cloudRow.status === "scored") {
      // Cloud history wins if another browser/account session has already
      // settled this forecast. Never rewrite its previously recorded result.
      continue;
    }

    await assertAuthenticatedUserId(client, expectedUserId);
    const response = await client.from(TABLE)
      .update({
        status: "scored",
        outcome: record.outcome,
        settled_at: record.outcome.scoredAt,
      })
      .eq("record_key", key)
      .eq("status", "pending")
      .select("record_key");
    await assertAuthenticatedUserId(client, expectedUserId);
    if (response.error) {
      throw new Error(messageFrom(response.error, "A matured forecast could not be settled in private storage."));
    }
    if ((response.data ?? []).length) settled += 1;
    // An empty response means another session may have settled it first. The
    // final authoritative read below decides which version is displayed.
  }

  cloudRows = await listCloudRows(client, expectedUserId);
  const cloudRecords = cloudRows.map(fromCloudRow);
  const cloudKeys = new Set(cloudRows.map((row) => row.record_key));
  const merged = [
    ...cloudRecords,
    ...records.filter((record) => !cloudKeys.has(shadowForecastRecordKey(record))),
  ].slice(-MAX_CLOUD_RECORDS);

  await assertAuthenticatedUserId(client, expectedUserId);
  return {
    records: merged,
    cloudRecords: cloudRows.length,
    uploaded,
    settled,
    cloudWasUpdated: uploaded > 0 || settled > 0,
  };
}
