export interface CorrelationResult { n: number; value: number | null; reason: string | null }
export declare function pearsonCorrelation(left: unknown[], right: unknown[]): CorrelationResult;
export declare function correlationMatrix(dataset: { columns: Array<{ index: number; inferredType?: string }>; rows: string[][] }, columnIndices?: number[]): Array<{ index: number; pairs: Array<CorrelationResult & { index: number }> }>;
