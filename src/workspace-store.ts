import { authConfigured, neonClient } from "./auth-client";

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
    .select("id,record_type,title,payload,created_at")
    .limit(1);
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
    .select("id,source_url,title,notes,captured_at")
    .limit(1);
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
    .select("id,symbol,added_at")
    .limit(1);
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
    .select("id")
    .limit(1);
  if (response.error) {
    throw new Error(messageFrom(response.error, "The instrument could not be removed from your account watchlist."));
  }
  const rows = (response.data ?? []) as Array<{id:string}>;
  if (!rows[0]) throw new Error("The item was not found in this account's watchlist.");
}
