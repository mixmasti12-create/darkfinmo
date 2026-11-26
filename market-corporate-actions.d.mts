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
  sessionDate?: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number | null;
  [key: string]: unknown;
}
export interface AppliedCorporateAction extends Record<string, unknown> {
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
}
export interface CorporateActionApplication {
  bars: CorporateActionBar[];
  events: AppliedCorporateAction[];
  eventCount: number;
  adjustmentTreatment: "unknown_unverified" | "split_adjusted" | "dividend_adjusted" | "split_and_dividend_adjusted";
  sourceStatus: "user_supplied_unverified";
  limitations: string[];
}
export function applyCorporateActions(bars: readonly CorporateActionBar[], events: readonly CorporateActionInput[]): CorporateActionApplication;
export function summarizeCorporateActionTreatment(events: readonly Array<{ type?: string }>): "unknown_unverified" | "split_adjusted" | "dividend_adjusted" | "split_and_dividend_adjusted";
