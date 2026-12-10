export interface PublicResearchPageCapture {
  sourceUrl: string;
  finalUrl: string;
  canonicalUrl: string;
  title: string;
  description: string;
  publishedAt: string | null;
  publisherDeclaredAuthors: string[];
  publisherDeclaredName: string | null;
  publisherAttributionStatus: "self_declared_unverified" | "not_reported";
  text: string;
  wordCount: number;
  contentType: string;
  retrievedAt: string;
  status: "extracted_unverified_public_page";
  limitation: string;
}
export type PublicResearchPageCaptureResult =
  | { outcome: "captured"; page: PublicResearchPageCapture }
  | { outcome: "unavailable"; reason: string };
export function capturePublicResearchPage(
  rawUrl: string,
  fetchImpl?: typeof fetch,
): Promise<PublicResearchPageCaptureResult>;
