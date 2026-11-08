export declare function buildHistogram(values: unknown[], requestedBins?: number): { bins: Array<{ start: number; end: number; count: number }>; count: number };
export declare function buildCategoryBars(values: unknown[], limit?: number): { bars: Array<{ value: string; count: number }>; count: number; missing: number };
export declare function buildScatterData(xValues: unknown[], yValues: unknown[]): Array<{ x: number; y: number; row: number }>;
export declare function buildLineData(xValues: unknown[], yValues: unknown[]): Array<{ x: string; y: number; row: number }>;
