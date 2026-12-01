import { authConfigured, neonClient } from "./auth-client";

export interface TradingRunRecord {
  id: string;
  title: string;
  strategy: string;
  metrics: Record<string, unknown>;
  created_at: string;
}
export interface TradingAlertRecord {
  id: string;
  symbol: string;
  condition: "above" | "below";
  target_price: number | string;
  active: boolean;
  triggered_at: string | null;
  created_at: string;
}
export interface TradingEvidenceRecord {
  id: string;
  symbol: string;
  source_url: string;
  title: string;
  notes: string | null;
  captured_at: string;
  verification_status: "user_supplied_unverified";
}

async function authenticatedClient() {
  if (!authConfigured || !neonClient) {
    throw new Error("Private research storage is not configured on this deployment.");
  }
  const session = await neonClient.auth.getSession();
  if (session.error) throw new Error("Could not verify the signed-in account. Sign in again before saving private research records.");
  if (!session.data?.session) throw new Error("Sign in to save research records to your private account.");
  return neonClient;
}

function errorMessage(error: unknown, fallback: string) {
  if (error && typeof error === "object" && "message" in error) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === "string" && message.trim()) return message.slice(0, 240);
  }
  return fallback;
}

export async function saveTradingRun(input: {
  title: string;
  strategy: string;
  dataHash: string;
  metrics: Record<string, unknown>;
}): Promise<TradingRunRecord> {
  const title = input.title.trim().slice(0, 120);
  if (!title) throw new Error("Give this strategy run a name.");
  const payload = JSON.stringify(input.metrics);
  if (new TextEncoder().encode(payload).byteLength > 200_000) throw new Error("The saved metrics exceed the 200 KB limit.");
  const client = await authenticatedClient();
  const result = await client.from("trading_strategy_runs")
    .insert({ title, strategy: input.strategy, data_hash: input.dataHash, metrics: input.metrics, demo_only: true })
    .select("id,title,strategy,metrics,created_at");
  if (result.error) throw new Error(errorMessage(result.error, "The strategy run could not be saved."));
  const row = (result.data ?? [])[0] as TradingRunRecord | undefined;
  if (!row) throw new Error("The database did not confirm the strategy run.");
  return row;
}

export async function saveTradingAlert(input: {
  symbol: string;
  condition: "above" | "below";
  targetPrice: number;
}): Promise<TradingAlertRecord> {
  const symbol = input.symbol.trim().toUpperCase();
  if (!/^[A-Z0-9][A-Z0-9 .:_-]{0,31}$/.test(symbol) || !Number.isFinite(input.targetPrice) || input.targetPrice <= 0) {
    throw new Error("Enter a valid instrument and positive alert price.");
  }
  const client = await authenticatedClient();
  const result = await client.from("trading_alerts")
    .insert({ symbol, condition: input.condition, target_price: input.targetPrice, active: true, demo_only: true })
    .select("id,symbol,condition,target_price,active,triggered_at,created_at");
  if (result.error) throw new Error(errorMessage(result.error, "The private alert could not be saved."));
  const row = (result.data ?? [])[0] as TradingAlertRecord | undefined;
  if (!row) throw new Error("The database did not confirm the alert.");
  return row;
}

export async function saveTradingEvidence(input: {
  symbol: string;
  sourceUrl: string;
  title: string;
  notes?: string;
}): Promise<TradingEvidenceRecord> {
  let url: URL;
  try { url = new URL(input.sourceUrl); }
  catch { throw new Error("The source URL is invalid."); }
  if (url.protocol !== "https:") throw new Error("Only HTTPS research sources can be saved.");
  const title = input.title.trim().slice(0, 240);
  if (!title) throw new Error("A research record needs a title.");
  const client = await authenticatedClient();
  const result = await client.from("trading_research_evidence")
    .insert({
      symbol: input.symbol.trim().toUpperCase().slice(0, 32),
      source_url: url.toString(),
      title,
      notes: input.notes?.slice(0, 3000) ?? null,
      verification_status: "user_supplied_unverified",
      demo_only: true,
    })
    .select("id,symbol,source_url,title,notes,captured_at,verification_status");
  if (result.error) throw new Error(errorMessage(result.error, "The research evidence could not be saved."));
  const row = (result.data ?? [])[0] as TradingEvidenceRecord | undefined;
  if (!row) throw new Error("The database did not confirm the research record.");
  return row;
}
