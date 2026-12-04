export interface OhlcvChartBar {
  time: number;
  timestamp: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number | null;
}
export interface OhlcvChartSeries {
  points: OhlcvChartBar[];
  totalBars: number;
  truncated: boolean;
}
export function buildOhlcvChartSeries(
  bars: readonly unknown[],
  options?: { maxBars?: number }
): OhlcvChartSeries;
