export interface NumericSummary { count: number; missing: number; mean: number | null; median: number | null; sampleSd: number | null; min: number | null; max: number | null; q1: number | null; q3: number | null }
export interface CategoricalSummary { count: number; missing: number; distinct: number; frequencies: Array<{ value: string; count: number }> }
export declare function quantile(values: number[], probability: number): number | null;
export declare function summarizeNumeric(values: unknown[]): NumericSummary;
export declare function summarizeCategorical(values: unknown[], limit?: number): CategoricalSummary;
