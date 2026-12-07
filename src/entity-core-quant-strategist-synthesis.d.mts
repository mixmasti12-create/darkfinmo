export interface QuantStrategistSynthesisSource {
  title: string;
  url: string;
  snippet?: string | null;
  pageExcerpt?: string | null;
  publishedAt?: string | null;
  retrievedAt: string;
  pageStatus?: "retrieved-unverified" | "search-snippet-only" | null;
}
export interface QuantStrategistSynthesisObservation {
  text: string;
  refs: readonly string[];
}
export interface QuantStrategistSynthesis {
  summary: string;
  summaryRefs: readonly string[];
  observations: readonly QuantStrategistSynthesisObservation[];
  gaps: readonly string[];
  reportText: string;
}
export function createQuantStrategistSynthesisRequest(input: {
  query: string;
  quantitativeReviewMaterial: Record<string, unknown>;
  sources?: QuantStrategistSynthesisSource[];
}): {
  messages: Array<{ role: "system" | "user"; content: string }>;
  responseSchema: Record<string, unknown>;
  sourceRefs: string[];
};
export function normalizeQuantStrategistSynthesis(
  value: unknown,
  allowedSourceRefs: string[],
): QuantStrategistSynthesis;
