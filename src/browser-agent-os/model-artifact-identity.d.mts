export const BROWSER_MODEL_LOADER_ATTESTATION_VERSION: 2;
export function rejectUnverifiedModelDigest(value: unknown): null;
export interface BrowserModelVerifiedArtifactFile {
  path: string;
  cacheName: "webllm/model" | "webllm/config" | "webllm/wasm";
  algorithm: "sha256" | "git-sha1";
  expected: string;
  size: number | null;
  actualGitBlobSha1: string | null;
  actualSha256: string | null;
}
export interface BrowserModelLoaderAttestation {
  attestationVersion: 1;
  modelId: string;
  modelRepository: string;
  modelRevision: string;
  webLlmPackageVersion: "0.2.89";
  modelLibraryRepositoryRevision: string;
  modelLibrarySha256: string;
  weightsContentVerified: boolean;
  benchmarkEligible: boolean;
  files: BrowserModelVerifiedArtifactFile[];
  modelDigest: string;
  verifiedAt: string;
}
export function createBrowserModelLoaderAttestation(
  modelId: string,
  verifiedFiles: BrowserModelVerifiedArtifactFile[],
  verifiedAt?: string,
): Promise<BrowserModelLoaderAttestation>;
export function isBrowserModelBenchmarkEligible(value: unknown): boolean;
export function verifyBrowserModelLoaderAttestation(
  value: unknown,
  expectedModelId: string,
): Promise<BrowserModelLoaderAttestation>;
