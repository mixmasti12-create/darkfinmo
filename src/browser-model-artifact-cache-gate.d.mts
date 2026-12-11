export interface BrowserModelArtifactAttestation {
  schemaVersion: 1;
  modelId: string;
  modelRevision: string;
  webLlmPackageVersion: string;
  modelLibraryRepositoryRevision: string;
  modelDigest: `sha256:${string}`;
  weightsContentVerified: true;
  benchmarkEligible: true;
  verifiedArtifactCount: number;
  verifiedWeightShardCount: number;
  verifiedAt: string;
  artifacts: Array<{
    path: string;
    size: number;
    sourceHashAlgorithm: "git-blob-sha1" | "lfs-sha256" | "sha256";
    sourceHash: string;
    sha256: string;
  }>;
}
export function createBrowserModelArtifactCacheGate(input: {
  cacheStorage?: CacheStorage;
  fetcher?: typeof fetch;
  artifactPins: Record<string, {
    modelId: string;
    modelRevision: string;
    modelUrl: string;
    modelLibraryUrl: string;
    modelLibraryPath: string;
    modelLibrarySha256: string;
    webLlmPackageVersion: string;
    modelLibraryRepositoryRevision: string;
  }>;
  sourceInventory: unknown;
  now?: () => string;
}): {
  install(): void;
  beginModelLoad(modelId: string): void;
  createAttestation(): Promise<BrowserModelArtifactAttestation>;
  verifyResponse(url: string | URL | Request, response: Response): Promise<Response>;
};
