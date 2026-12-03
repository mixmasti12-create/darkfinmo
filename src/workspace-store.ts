import { authConfigured, neonClient } from "./auth-client";
import { assertAuthenticatedUserId, readAuthenticatedUserId } from "./account-session-guard.mjs";
import { normalizeAgentOSCloudJob } from "./browser-agent-os/cloud-queue-contract.mjs";

export type WorkspaceRecordType = "dataset" | "experiment";

export interface WorkspaceRecord<T = unknown> {
  id: string;
  record_type: WorkspaceRecordType;
  title: string;
  payload: T;
  created_at: string;
}

export interface ResearchEvidenceRecord {
  id: string;
  source_url: string;
  title: string;
  notes: string | null;
  captured_at: string;
}

export interface AgentOSCloudJobRecord {
  job_id: string;
  task_type: string;
  requested_agent_id: string;
  objective: string;
  input_json: Record<string, unknown>;
  execution_policy: "manual_only";
  status: "queued" | "cancelled";
  created_at: string;
  updated_at: string;
  cancelled_at: string | null;
}

export interface AgentOSCloudJobEvent {
  event_id: string;
  job_id: string;
  event_type: "queued" | "cancelled";
  details_json: Record<string, unknown>;
  created_at: string;
}

export type ConnectorId = "github" | "render";
export type ConnectorConnectionState =
  | "not_connected"
  | "pending_installation"
  | "connected_read_only"
  | "connected_write_pending_approval"
  | "revoked"
  | "error";

export interface UserConnectorLinkRecord {
  id: string;
  connector_id: ConnectorId;
  connection_state: ConnectorConnectionState;
  provider_account_id: string | null;
  provider_label: string | null;
  selected_resources: Array<Record<string, unknown>>;
  permission_summary: Record<string, unknown>;
  created_at: string;
  updated_at: string;
  last_verified_at: string | null;
  revoked_at: string | null;
}

export interface UserConnectorAuditEvent {
  id: string;
  connector_id: ConnectorId;
  event_type:
    | "connect_started"
    | "connect_completed"
    | "connect_failed"
    | "scope_updated"
    | "disconnected"
    | "accessed"
    | "revoked"
    | "credential_rotated"
    | "approval_granted"
    | "approval_used";
  action_summary: string;
  resource_refs: Array<Record<string, unknown>>;
  task_ref: string | null;
  created_at: string;
}

const MAX_WORKSPACE_RECORD_BYTES = 800_000;

async function authenticatedClient() {
  if (!authConfigured || !neonClient) {
    throw new Error("Account storage is not configured on this deployment.");
  }
  const session = await neonClient.auth.getSession();
  if (session.error) {
    throw new Error("Could not verify the current account session. Please sign in again.");
  }
  if (!session.data?.session) {
    throw new Error("Sign in to save or load private account data.");
  }
  return neonClient;
}

function jsonByteLength(value: unknown) {
  const serialized = JSON.stringify(value);
  if (typeof serialized !== "string") throw new Error("This workspace item could not be serialized.");
  return new TextEncoder().encode(serialized).byteLength;
}

function messageFrom(error: unknown, fallback: string) {
  if (error && typeof error === "object" && "message" in error) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === "string" && message.trim()) return message.slice(0, 240);
  }
  return fallback;
}

export async function enqueueAgentOSCloudJob(input: {
  taskType: string;
  objective: string;
  input?: Record<string, unknown>;
}, idempotencyKey: string = crypto.randomUUID()): Promise<AgentOSCloudJobRecord> {
  if (!/^[0-9a-f-]{36}$/i.test(idempotencyKey)) throw new Error("The cloud task idempotency key is invalid.");
  const normalized = normalizeAgentOSCloudJob(input);
  const client = await authenticatedClient();
  const userId = await readAuthenticatedUserId(client);
  await assertAuthenticatedUserId(client, userId);
  const response = await client.from("agent_os_job_queue").insert({
    idempotency_key: idempotencyKey,
    task_type: normalized.taskType,
    requested_agent_id: normalized.requestedAgentId,
    objective: normalized.objective,
    input_json: normalized.input,
    execution_policy: normalized.executionPolicy,
    status: "queued",
  }).select("job_id,task_type,requested_agent_id,objective,input_json,execution_policy,status,created_at,updated_at,cancelled_at");
  await assertAuthenticatedUserId(client, userId);
  if (response.error) {
    const errorCode = String((response.error as { code?: unknown }).code ?? "");
    const errorMessage = messageFrom(response.error, "");
    if (errorCode === "23505" || /duplicate key|unique constraint/i.test(errorMessage)) {
      const existing = await client.from("agent_os_job_queue")
        .select("job_id,task_type,requested_agent_id,objective,input_json,execution_policy,status,created_at,updated_at,cancelled_at")
        .eq("user_id", userId)
        .eq("idempotency_key", idempotencyKey)
        .limit(1);
      await assertAuthenticatedUserId(client, userId);
      if (!existing.error && Array.isArray(existing.data) && existing.data[0]) {
        return existing.data[0] as AgentOSCloudJobRecord;
      }
    }
    throw new Error(messageFrom(response.error, "The cloud task could not be queued."));
  }
  const rows = (response.data ?? []) as AgentOSCloudJobRecord[];
  if (!rows[0]) throw new Error("The cloud queue did not confirm the new task.");
  return rows[0];
}

export async function listAgentOSCloudJobs(limit = 20): Promise<AgentOSCloudJobRecord[]> {
  const client = await authenticatedClient();
  const userId = await readAuthenticatedUserId(client);
  await assertAuthenticatedUserId(client, userId);
  const response = await client.from("agent_os_job_queue")
    .select("job_id,task_type,requested_agent_id,objective,input_json,execution_policy,status,created_at,updated_at,cancelled_at")
    .order("created_at", { ascending: false })
    .limit(Math.max(1, Math.min(50, Math.floor(limit))));
  await assertAuthenticatedUserId(client, userId);
  if (response.error) throw new Error(messageFrom(response.error, "Cloud tasks could not be loaded."));
  return (response.data ?? []) as AgentOSCloudJobRecord[];
}

export async function listAgentOSCloudJobEvents(limit = 40): Promise<AgentOSCloudJobEvent[]> {
  const client = await authenticatedClient();
  const userId = await readAuthenticatedUserId(client);
  await assertAuthenticatedUserId(client, userId);
  const response = await client.from("agent_os_job_events")
    .select("event_id,job_id,event_type,details_json,created_at")
    .order("created_at", { ascending: false })
    .limit(Math.max(1, Math.min(100, Math.floor(limit))));
  await assertAuthenticatedUserId(client, userId);
  if (response.error) throw new Error(messageFrom(response.error, "Cloud task history could not be loaded."));
  return (response.data ?? []) as AgentOSCloudJobEvent[];
}

export async function listUserConnectorLinks(): Promise<UserConnectorLinkRecord[]> {
  const client = await authenticatedClient();
  const userId = await readAuthenticatedUserId(client);
  await assertAuthenticatedUserId(client, userId);
  const response = await client.from("user_connector_links")
    .select("id,user_id,connector_id,connection_state,provider_account_id,provider_label,selected_resources,permission_summary,created_at,updated_at,last_verified_at,revoked_at")
    .order("updated_at", { ascending: false })
    .limit(10);
  await assertAuthenticatedUserId(client, userId);
  if (response.error) throw new Error(messageFrom(response.error, "Connected services could not be loaded."));
  const rows = (response.data ?? []) as Array<UserConnectorLinkRecord & { user_id: string }>;
  if (rows.some((row) => row.user_id !== userId)) {
    throw new Error("The connector registry returned a record outside this account. Nothing was displayed.");
  }
  return rows.map(({ user_id: _userId, ...row }) => row);
}

export async function listUserConnectorAuditEvents(limit = 40): Promise<UserConnectorAuditEvent[]> {
  const client = await authenticatedClient();
  const userId = await readAuthenticatedUserId(client);
  await assertAuthenticatedUserId(client, userId);
  const response = await client.from("user_connector_audit_events")
    .select("id,user_id,connector_id,event_type,action_summary,resource_refs,task_ref,created_at")
    .order("created_at", { ascending: false })
    .limit(Math.max(1, Math.min(100, Math.floor(limit))));
  await assertAuthenticatedUserId(client, userId);
  if (response.error) throw new Error(messageFrom(response.error, "Connector activity could not be loaded."));
  const rows = (response.data ?? []) as Array<UserConnectorAuditEvent & { user_id: string }>;
  if (rows.some((row) => row.user_id !== userId)) {
    throw new Error("The connector audit log returned a record outside this account. Nothing was displayed.");
  }
  return rows.map(({ user_id: _userId, ...row }) => row);
}

export async function cancelAgentOSCloudJob(jobId: string): Promise<void> {
  if (!/^[0-9a-f-]{36}$/i.test(jobId)) throw new Error("The cloud task identifier is invalid.");
  const client = await authenticatedClient();
  const userId = await readAuthenticatedUserId(client);
  await assertAuthenticatedUserId(client, userId);
  const response = await client.rpc("cancel_agent_os_job", { p_job_id: jobId });
  await assertAuthenticatedUserId(client, userId);
  if (response.error) throw new Error(messageFrom(response.error, "The cloud task could not be cancelled."));
  if (response.data !== true) {
    throw new Error("This task is no longer queued or does not belong to the signed-in account.");
  }
}

export const PRIVATE_ACCOUNT_EXPORT_TABLES = [
  { table: "agent_os_cloud_snapshots", sortColumn: "updated_at", tieBreakColumn: "user_id" },
  { table: "agent_os_job_events", sortColumn: "created_at", tieBreakColumn: "event_id" },
  { table: "agent_os_job_queue", sortColumn: "created_at", tieBreakColumn: "job_id" },
  { table: "forecast_outcomes", sortColumn: "recorded_at", tieBreakColumn: "id" },
  { table: "forecast_snapshots", sortColumn: "created_at", tieBreakColumn: "id" },
  { table: "paper_accounts", sortColumn: "created_at", tieBreakColumn: "id" },
  { table: "paper_orders", sortColumn: "created_at", tieBreakColumn: "id" },
  { table: "research_evidence", sortColumn: "captured_at", tieBreakColumn: "id" },
  { table: "trading_alerts", sortColumn: "created_at", tieBreakColumn: "id" },
  { table: "trading_paper_accounts", sortColumn: "created_at", tieBreakColumn: "id" },
  { table: "trading_paper_orders", sortColumn: "filled_at", tieBreakColumn: "id" },
  { table: "trading_research_evidence", sortColumn: "captured_at", tieBreakColumn: "id" },
  { table: "trading_strategy_runs", sortColumn: "created_at", tieBreakColumn: "id" },
  { table: "user_connector_audit_events", sortColumn: "created_at", tieBreakColumn: "id" },
  { table: "user_connector_links", sortColumn: "updated_at", tieBreakColumn: "id" },
  { table: "user_entity_chat_conversations", sortColumn: "updated_at", tieBreakColumn: "conversation_id" },
  { table: "user_profiles", sortColumn: "created_at", tieBreakColumn: "user_id" },
  { table: "user_watchlist_items", sortColumn: "added_at", tieBreakColumn: "id" },
  { table: "workspace_records", sortColumn: "created_at", tieBreakColumn: "id" },
] as const;

export interface PrivateAccountDataExport {
  format: "darkfinmo-account-data-export";
  formatVersion: 1;
  exportedAt: string;
  source: "authenticated-neon-data-api";
  recordCounts: Record<string, number>;
  data: Record<string, Array<Record<string, unknown>>>;
  exclusions: string[];
  restoreNotice: string;
}

const ACCOUNT_EXPORT_MAX_ROWS_PER_TABLE = 500;
const ACCOUNT_EXPORT_MAX_BYTES = 20 * 1024 * 1024;

/**
 * Creates a portable, read-only export of every account-owned public table.
 * All requests use the current signed-in session; Neon RLS remains the owner
 * boundary. Auth credentials, Auth sessions, secrets and browser-local files
 * are deliberately excluded. This is not a Neon database backup or restore.
 */
export async function exportPrivateAccountData(expectedUserId: string): Promise<PrivateAccountDataExport> {
  const client = await authenticatedClient();
  await assertAuthenticatedUserId(client, expectedUserId);
  const data: PrivateAccountDataExport["data"] = {};
  const recordCounts: Record<string, number> = {};

  for (const definition of PRIVATE_ACCOUNT_EXPORT_TABLES) {
    // Pin the entire export to the identity shown in the account panel. Neon RLS
    // remains authoritative; this guard prevents a cross-tab account switch from
    // combining rows read under two different authenticated sessions.
    await assertAuthenticatedUserId(client, expectedUserId);
    const response = await client.from(definition.table)
      .select("*", { count: "exact" })
      .order(definition.sortColumn, { ascending: true })
      .order(definition.tieBreakColumn, { ascending: true })
      .limit(ACCOUNT_EXPORT_MAX_ROWS_PER_TABLE + 1);
    await assertAuthenticatedUserId(client, expectedUserId);

    if (response.error) {
      throw new Error(
        messageFrom(response.error, "Private account data could not be exported from " + definition.table + "."),
      );
    }

    const rows = (response.data ?? []) as Array<Record<string, unknown>>;
    if (typeof response.count !== "number") {
      throw new Error(
        "The Data API did not confirm the total record count for " + definition.table +
        ". No partial export was downloaded.",
      );
    }
    if (response.count > ACCOUNT_EXPORT_MAX_ROWS_PER_TABLE || rows.length !== response.count) {
      throw new Error(
        "The " + definition.table + " table exceeds the safe one-file export limit of " +
        ACCOUNT_EXPORT_MAX_ROWS_PER_TABLE + " records or could not be read completely. No partial export was downloaded.",
      );
    }

    // Check returned ownership as well as the session before and after each
    // request. This catches a token/session change that overlaps a single read.
    if (rows.some((row) => row.user_id !== expectedUserId)) {
      throw new Error(
        "The " + definition.table + " table returned a row outside the initiating account. No export was created.",
      );
    }

    // The authenticated owner ID is used by RLS but is not needed in a
    // portable copy and should not be included in the downloaded file.
    data[definition.table] = rows.map((row) =>
      Object.fromEntries(Object.entries(row).filter(([key]) => key !== "user_id")),
    );
    recordCounts[definition.table] = rows.length;
  }

  const exported: PrivateAccountDataExport = {
    format: "darkfinmo-account-data-export",
    formatVersion: 1,
    exportedAt: new Date().toISOString(),
    source: "authenticated-neon-data-api",
    recordCounts,
    data,
    exclusions: [
      "Neon Auth credentials, password hashes, verification tokens and active sessions",
      "Render/Neon secrets, environment variables and provider credentials",
      "Browser-local files, localStorage and unsaved in-memory analysis sessions",
    ],
    restoreNotice: "Portable account-data export only. It is not a Neon database backup and cannot restore authentication or be imported back into DarkFinMo yet.",
  };

  const byteLength = new TextEncoder().encode(JSON.stringify(exported)).byteLength;
  if (byteLength > ACCOUNT_EXPORT_MAX_BYTES) {
    throw new Error(
      "This account export exceeds the 20 MiB safe download limit. No partial file was created.",
    );
  }

  await assertAuthenticatedUserId(client, expectedUserId);
  return exported;
}

export async function saveWorkspaceRecord<T>(
  recordType: WorkspaceRecordType,
  title: string,
  payload: T,
): Promise<WorkspaceRecord<T>> {
  const cleanTitle = title.trim().slice(0, 120);
  if (!cleanTitle) throw new Error("Give this saved item a name.");
  if (jsonByteLength(payload) > MAX_WORKSPACE_RECORD_BYTES) {
    throw new Error("This item is too large to save to the cloud workspace (800 KB limit). Keep it local or split the dataset.");
  }
  const client = await authenticatedClient();
  const response = await client.from("workspace_records")
    .insert({ record_type: recordType, title: cleanTitle, payload })
    .select("id,record_type,title,payload,created_at");
  if (response.error) {
    throw new Error(messageFrom(response.error, "The workspace item could not be saved."));
  }
  const rows = (response.data ?? []) as WorkspaceRecord<T>[];
  if (!rows[0]) throw new Error("The workspace save was not confirmed by the database.");
  return rows[0];
}

export async function listWorkspaceRecords<T>(
  recordType: WorkspaceRecordType,
  limit = 20,
): Promise<WorkspaceRecord<T>[]> {
  const client = await authenticatedClient();
  const response = await client.from("workspace_records")
    .select("id,record_type,title,payload,created_at")
    .eq("record_type", recordType)
    .order("created_at", { ascending: false })
    .limit(Math.max(1, Math.min(50, Math.floor(limit))));
  if (response.error) {
    throw new Error(messageFrom(response.error, "Saved workspace items could not be loaded."));
  }
  return (response.data ?? []) as WorkspaceRecord<T>[];
}

export async function saveResearchEvidence(input: {
  sourceUrl: string;
  title: string;
  notes?: string;
}): Promise<ResearchEvidenceRecord> {
  let url: URL;
  try {
    url = new URL(input.sourceUrl);
  } catch {
    throw new Error("The source URL is invalid.");
  }
  if (url.protocol !== "https:") throw new Error("Only HTTPS research sources can be saved.");
  const title = input.title.trim().slice(0, 240);
  const notes = input.notes?.slice(0, 3000) ?? null;
  if (!title) throw new Error("A research source needs a title.");
  const client = await authenticatedClient();
  const response = await client.from("research_evidence")
    .insert({ source_url: url.toString(), title, notes })
    .select("id,source_url,title,notes,captured_at");
  if (response.error) {
    throw new Error(messageFrom(response.error, "The research source could not be saved."));
  }
  const rows = (response.data ?? []) as ResearchEvidenceRecord[];
  if (!rows[0]) throw new Error("The research save was not confirmed by the database.");
  return rows[0];
}

export async function listResearchEvidence(limit = 30): Promise<ResearchEvidenceRecord[]> {
  const client = await authenticatedClient();
  const response = await client.from("research_evidence")
    .select("id,source_url,title,notes,captured_at")
    .order("captured_at", { ascending: false })
    .limit(Math.max(1, Math.min(50, Math.floor(limit))));
  if (response.error) {
    throw new Error(messageFrom(response.error, "Saved research sources could not be loaded."));
  }
  return (response.data ?? []) as ResearchEvidenceRecord[];
}

export interface AccountWatchlistRecord {
  id: string;
  symbol: string;
  added_at: string;
}

function normalizeWatchlistSymbol(rawSymbol: string) {
  const symbol = rawSymbol.trim().toUpperCase();
  if (!/^[A-Z0-9][A-Z0-9 .:_-]{0,31}$/.test(symbol)) {
    throw new Error("Use a valid instrument symbol (1–32 letters, numbers, spaces, dots, colons, underscores or hyphens).");
  }
  return symbol;
}

export async function listAccountWatchlist(limit = 50): Promise<AccountWatchlistRecord[]> {
  const client = await authenticatedClient();
  const response = await client.from("user_watchlist_items")
    .select("id,symbol,added_at")
    .order("added_at", { ascending: false })
    .limit(Math.max(1, Math.min(100, Math.floor(limit))));
  if (response.error) {
    throw new Error(messageFrom(response.error, "Your account watchlist could not be loaded."));
  }
  return (response.data ?? []) as AccountWatchlistRecord[];
}

export async function addAccountWatchlistItem(rawSymbol: string): Promise<AccountWatchlistRecord> {
  const symbol = normalizeWatchlistSymbol(rawSymbol);
  const client = await authenticatedClient();
  const response = await client.from("user_watchlist_items")
    .insert({ symbol })
    .select("id,symbol,added_at");
  if (response.error) {
    const message = messageFrom(response.error, "The instrument could not be added to your account watchlist.");
    if (/duplicate|unique/i.test(message)) throw new Error(symbol + " is already in your account watchlist.");
    throw new Error(message);
  }
  const rows = (response.data ?? []) as AccountWatchlistRecord[];
  if (!rows[0]) throw new Error("The watchlist update was not confirmed by the database.");
  return rows[0];
}

export async function removeAccountWatchlistItem(id: string): Promise<void> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new Error("The saved watchlist item identifier is invalid.");
  const client = await authenticatedClient();
  const response = await client.from("user_watchlist_items")
    .delete()
    .eq("id", id)
    .select("id");
  if (response.error) {
    throw new Error(messageFrom(response.error, "The instrument could not be removed from your account watchlist."));
  }
  const rows = (response.data ?? []) as Array<{id:string}>;
  if (!rows[0]) throw new Error("The item was not found in this account's watchlist.");
}
