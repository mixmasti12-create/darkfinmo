import { authConfigured, neonClient } from "./auth-client";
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

async function authenticatedClient() {
  if (!authConfigured || !neonClient) {
    throw new Error("Private forecast storage is not configured on this deployment.");
  }
  const session = await neonClient.auth.getSession();
  if (session.error) throw new Error("Could not verify the signed-in account. Sign in again before syncing forecasts.");
  if (!session.data?.session) throw new Error("Sign in to sync forecasts to your private account.");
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

async function listCloudRows(client: NonNullable<typeof neonClient>): Promise<CloudForecastRow[]> {
  const response = await client.from(TABLE)
    .select("record_key,forecast,status,outcome,created_at,settled_at")
    .order("created_at", { ascending: true })
    .order("record_key", { ascending: true })
    .limit(MAX_CLOUD_RECORDS + 1);
  if (response.error) {
    const code = "code" in response.error ? String(response.error.code ?? "") : "";
    if (["42P01", "PGRST205", "PGRST204"].includes(code)) {
      throw new Error("Private forecast storage is not installed yet. Apply database migration 0006 on the isolated validation database, then retry.");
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
  localRecords: ShadowForecastRecord[],
): Promise<ShadowForecastSyncResult> {
  const records = normalizeLocalRecords(localRecords);
  const client = await authenticatedClient();
  let cloudRows = await listCloudRows(client);
  let cloudByKey = new Map(cloudRows.map((row) => [row.record_key, row]));
  for (const record of records) {
    const key = shadowForecastRecordKey(record);
    const existing = cloudByKey.get(key);
    if (!existing) continue;
    if (!existing.forecast || typeof existing.forecast !== "object" || Array.isArray(existing.forecast)) {
      throw new Error("A cloud forecast payload is malformed. Local records were preserved.");
    }
    const storedForecast = parseShadowForecastLedger(JSON.stringify([existing.forecast]))[0];
    if (!storedForecast || !sameFrozenShadowForecast(record, storedForecast)) {
      throw new Error("A local forecast conflicts with an existing cloud prediction under the same identity. No version was overwritten; export both copies for review.");
    }
  }
  const missing = records.filter((record) => !cloudByKey.has(shadowForecastRecordKey(record)));
  let uploaded = 0;

  for (let offset = 0; offset < missing.length; offset += INSERT_BATCH_SIZE) {
    const batch = missing.slice(offset, offset + INSERT_BATCH_SIZE).map(toInsertRow);
    const inserted = await client.from(TABLE)
      .insert(batch)
      .select("record_key");
    if (inserted.error) {
      // A second tab/device may have inserted the same unique record key.
      // Re-read before declaring failure; never overwrite its existing row.
      cloudRows = await listCloudRows(client);
      cloudByKey = new Map(cloudRows.map((row) => [row.record_key, row]));
      const allPresent = batch.every((row) => cloudByKey.has(row.record_key));
      if (!allPresent) {
        throw new Error(messageFrom(inserted.error, "Some forecasts could not be uploaded. Existing local and cloud records were preserved."));
      }
    } else {
      uploaded += (inserted.data ?? []).length;
      cloudRows = await listCloudRows(client);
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

    const response = await client.from(TABLE)
      .update({
        status: "scored",
        outcome: record.outcome,
        settled_at: record.outcome.scoredAt,
      })
      .eq("record_key", key)
      .eq("status", "pending")
      .select("record_key");
    if (response.error) {
      throw new Error(messageFrom(response.error, "A matured forecast could not be settled in private storage."));
    }
    if ((response.data ?? []).length) settled += 1;
    // An empty response means another session may have settled it first. The
    // final authoritative read below decides which version is displayed.
  }

  cloudRows = await listCloudRows(client);
  const cloudRecords = cloudRows.map(fromCloudRow);
  const cloudKeys = new Set(cloudRows.map((row) => row.record_key));
  const merged = [
    ...cloudRecords,
    ...records.filter((record) => !cloudKeys.has(shadowForecastRecordKey(record))),
  ].slice(-MAX_CLOUD_RECORDS);

  return {
    records: merged,
    cloudRecords: cloudRows.length,
    uploaded,
    settled,
    cloudWasUpdated: uploaded > 0 || settled > 0,
  };
}
