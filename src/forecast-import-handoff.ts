export type ForecastImportPrefill = {
  symbol: string;
  exchange?: string;
  exchangeId?: string;
};

let pendingForecastImportPrefill: ForecastImportPrefill | null = null;

/**
 * Queue only a symbol/exchange hint for the lazily mounted Forecast Intelligence importer.
 * No market data, files or credentials are carried through this handoff.
 */
export function queueForecastImportPrefill(request: ForecastImportPrefill): void {
  const symbol = typeof request.symbol === "string" ? request.symbol.trim().slice(0, 32) : "";
  if (!symbol) return;
  pendingForecastImportPrefill = {
    symbol,
    exchange: typeof request.exchange === "string" ? request.exchange.slice(0, 32) : "",
    exchangeId: typeof request.exchangeId === "string" ? request.exchangeId.slice(0, 32) : "",
  };
  if (typeof document !== "undefined") {
    document.dispatchEvent(new Event("darkfinmo:forecast-import-prefill"));
  }
}

/** Consume the pending hint once, including when the target page loads lazily. */
export function consumeForecastImportPrefill(): ForecastImportPrefill | null {
  const request = pendingForecastImportPrefill;
  pendingForecastImportPrefill = null;
  return request;
}
