import { authConfigured, neonClient } from "./auth-client";

export interface TradingAccountRecord {
  id: string;
  account_name: string;
  currency: string;
  initial_cash: number | string;
  created_at: string;
  demo_only: true;
}
export interface TradingOrderRecord {
  id: string;
  client_order_id: string;
  account_id: string;
  symbol: string;
  exchange: string | null;
  side: "buy" | "sell";
  quantity: number | string;
  reference_price: number | string;
  fill_price: number | string;
  fees: number | string;
  slippage_bps: number;
  state: "simulated_filled";
  source_timestamp: string;
  filled_at: string;
  demo_only: true;
}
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
    throw new Error("Private trading storage is not configured on this deployment. Use the clearly labelled browser-local paper session or configure the isolated validation database.");
  }
  const session = await neonClient.auth.getSession();
  if (session.error) throw new Error("Could not verify the signed-in account. Sign in again before saving private trading records.");
  if (!session.data?.session) throw new Error("Sign in to save trading records to your private account.");
  return neonClient;
}

function errorMessage(error: unknown, fallback: string) {
  if (error && typeof error === "object" && "message" in error) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === "string" && message.trim()) return message.slice(0, 240);
  }
  return fallback;
}

export async function listTradingAccounts(): Promise<TradingAccountRecord[]> {
  const client = await authenticatedClient();
  const result = await client.from("trading_paper_accounts")
    .select("id,account_name,currency,initial_cash,created_at,demo_only")
    .order("created_at", { ascending: false })
    .limit(20);
  if (result.error) throw new Error(errorMessage(result.error, "Private paper accounts could not be loaded. The Trading Intelligence database migration may not yet be installed on this validation branch."));
  return (result.data ?? []) as TradingAccountRecord[];
}

export async function createTradingAccount(input: {
  accountName: string;
  currency: string;
  initialCash: number;
}): Promise<TradingAccountRecord> {
  const accountName = input.accountName.trim().slice(0, 80);
  const currency = input.currency.trim().toUpperCase();
  if (!accountName) throw new Error("Give the paper account a name.");
  if (!["INR", "USD"].includes(currency)) throw new Error("The first release supports INR and USD paper accounts.");
  if (!Number.isFinite(input.initialCash) || input.initialCash <= 0 || input.initialCash > 1_000_000_000) {
    throw new Error("Enter a positive initial virtual balance up to 1,000,000,000.");
  }
  const client = await authenticatedClient();
  const result = await client.from("trading_paper_accounts")
    .insert({ account_name: accountName, currency, initial_cash: input.initialCash, demo_only: true })
    .select("id,account_name,currency,initial_cash,created_at,demo_only");
  if (result.error) throw new Error(errorMessage(result.error, "The private paper account could not be created."));
  const row = (result.data ?? [])[0] as TradingAccountRecord | undefined;
  if (!row) throw new Error("The database did not confirm the paper account creation.");
  return row;
}

export async function listTradingOrders(accountId: string): Promise<TradingOrderRecord[]> {
  if (!/^[0-9a-f-]{36}$/i.test(accountId)) throw new Error("The paper account identifier is invalid.");
  const client = await authenticatedClient();
  const result = await client.from("trading_paper_orders")
    .select("id,client_order_id,account_id,symbol,exchange,side,quantity,reference_price,fill_price,fees,slippage_bps,state,source_timestamp,filled_at,demo_only")
    .eq("account_id", accountId)
    .order("filled_at", { ascending: true })
    .limit(1000);
  if (result.error) throw new Error(errorMessage(result.error, "Paper orders could not be loaded."));
  return (result.data ?? []) as TradingOrderRecord[];
}

export async function saveTradingOrder(input: {
  accountId: string;
  clientOrderId: string;
  symbol: string;
  exchange?: string | null;
  side: "buy" | "sell";
  quantity: number;
  referencePrice: number;
  fillPrice: number;
  fees: number;
  slippageBps: number;
  sourceTimestamp: string;
  filledAt: string;
}): Promise<TradingOrderRecord> {
  if (!/^[0-9a-f-]{36}$/i.test(input.accountId) || !/^[0-9a-f-]{36}$/i.test(input.clientOrderId)) {
    throw new Error("The account or idempotency identifier is invalid.");
  }
  const symbol = input.symbol.trim().toUpperCase();
  if (!/^[A-Z0-9][A-Z0-9 .:_-]{0,31}$/.test(symbol)) throw new Error("The paper order symbol is invalid.");
  if (!["buy", "sell"].includes(input.side) || !Number.isFinite(input.quantity) || input.quantity <= 0 ||
      !Number.isFinite(input.referencePrice) || input.referencePrice <= 0 ||
      !Number.isFinite(input.fillPrice) || input.fillPrice <= 0 ||
      !Number.isFinite(input.fees) || input.fees < 0) {
    throw new Error("The simulated order values are invalid.");
  }
  const client = await authenticatedClient();
  const result = await client.from("trading_paper_orders")
    .insert({
      account_id: input.accountId,
      client_order_id: input.clientOrderId,
      symbol,
      exchange: input.exchange ?? null,
      side: input.side,
      quantity: input.quantity,
      reference_price: input.referencePrice,
      fill_price: input.fillPrice,
      fees: input.fees,
      slippage_bps: Math.max(0, Math.min(10_000, Math.floor(input.slippageBps))),
      state: "simulated_filled",
      source_timestamp: input.sourceTimestamp,
      filled_at: input.filledAt,
      demo_only: true,
    })
    .select("id,client_order_id,account_id,symbol,exchange,side,quantity,reference_price,fill_price,fees,slippage_bps,state,source_timestamp,filled_at,demo_only");
  if (result.error) throw new Error(errorMessage(result.error, "The simulated paper order could not be saved."));
  const row = (result.data ?? [])[0] as TradingOrderRecord | undefined;
  if (!row) throw new Error("The database did not confirm this paper order.");
  return row;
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
