export interface CorporateActionSourceInput {
  sourceName: string;
  sourceReference: string;
  sourceUrl?: string | null;
}
export interface SplitCorporateActionInput extends CorporateActionSourceInput {
  type: "split";
  symbol: string;
  exchange: string | null;
  exDate: string;
  newShares: number;
  oldShares: number;
}
export interface CashDividendCorporateActionInput extends CorporateActionSourceInput {
  type: "cash_dividend";
  symbol: string;
  exchange: string | null;
  exDate: string;
  cashDividendPerShare: number;
  currency: string;
  referenceClose: number;
  referenceCloseTimestamp: string;
}
export type CorporateActionInput = SplitCorporateActionInput | CashDividendCorporateActionInput;
export interface CorporateActionBar {
  symbol: string;
  exchange: string | null;
  timestamp: string;
  time?: number;
  sessionDate?: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number | null;
  sourceStatus?: "user_supplied_unverified";
}
export interface AppliedCorporateAction {
  eventId: string;
  symbol: string;
  exchange: string | null;
  exDate: string;
  type: "split" | "cash_dividend";
  priceFactor: number;
  quantityFactor: number;
  affectedRows: number;
  sourceStatus: "user_supplied_unverified";
  formula: string;
  source: { name: string; reference: string; url: string | null; verificationStatus: "user_supplied_unverified" };
  newShares?: number;
  oldShares?: number;
  cashDividendPerShare?: number;
  currency?: string;
  referenceClose?: number;
  referenceCloseTimestamp?: string;
}
export interface CorporateActionApplication<TBar extends CorporateActionBar = CorporateActionBar> {
  bars: TBar[];
  events: AppliedCorporateAction[];
  eventCount: number;
  adjustmentTreatment: "unknown_unverified" | "split_adjusted" | "dividend_adjusted" | "split_and_dividend_adjusted";
  sourceStatus: "user_supplied_unverified";
  limitations: string[];
}
export function applyCorporateActions<TBar extends CorporateActionBar>(bars: readonly TBar[], events: readonly CorporateActionInput[]): CorporateActionApplication<TBar>;
export function summarizeCorporateActionTreatment(events: ReadonlyArray<{ type?: string }>): "unknown_unverified" | "split_adjusted" | "dividend_adjusted" | "split_and_dividend_adjusted";
