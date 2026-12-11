export interface BrowserModelSourceFile {
  path: string;
  size: number;
  gitBlobSha1?: string;
  sha256?: string;
}
export interface BrowserModelSourceRecord {
  modelId: string;
  revision: string;
  repository: string;
  config: BrowserModelSourceFile;
  tokenizer: BrowserModelSourceFile;
  tensorCache: BrowserModelSourceFile;
  weights: Array<BrowserModelSourceFile & { sha256: string }>;
}
export const BROWSER_MODEL_SOURCE_INVENTORY: {
  schemaVersion: 1;
  source: string;
  models: Record<string, BrowserModelSourceRecord>;
};
export function getBrowserModelSourceInventory(modelId: string): BrowserModelSourceRecord | null;
