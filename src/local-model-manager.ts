export const LOCAL_MODEL_CACHE_NAME = "darkfinmo-local-models-v1";

export interface LocalModelCacheStatus {
  supported: boolean;
  entryCount: number;
  entries: string[];
  checkedAt: string;
}

export interface CacheStoreLike {
  keys(): Promise<readonly Request[]>;
  delete(request: RequestInfo | URL): Promise<boolean>;
}

export interface CacheStorageLike {
  open(name: string): Promise<CacheStoreLike>;
  has(name: string): Promise<boolean>;
}

function browserCacheStorage(): CacheStorageLike | undefined {
  return typeof caches === "undefined" ? undefined : caches;
}

function safeCacheUrl(request: Request): string {
  try {
    const url = new URL(request.url);
    return url.origin + url.pathname;
  } catch {
    return "Stored model asset";
  }
}

/** Inspect only DarkFinMo's explicitly named model cache; never enumerate other origin caches. */
export async function inspectLocalModelCache(
  storage: CacheStorageLike | undefined = browserCacheStorage(),
  now: () => Date = () => new Date(),
): Promise<LocalModelCacheStatus> {
  if (!storage) return { supported: false, entryCount: 0, entries: [], checkedAt: now().toISOString() };
  try {
    if (!(await storage.has(LOCAL_MODEL_CACHE_NAME))) {
      return { supported: true, entryCount: 0, entries: [], checkedAt: now().toISOString() };
    }
    const cache = await storage.open(LOCAL_MODEL_CACHE_NAME);
    const requests = await cache.keys();
    return {
      supported: true,
      entryCount: requests.length,
      entries: requests.map(safeCacheUrl),
      checkedAt: now().toISOString(),
    };
  } catch {
    return { supported: false, entryCount: 0, entries: [], checkedAt: now().toISOString() };
  }
}

/** Delete only entries in DarkFinMo's own model cache. Caller must obtain user confirmation. */
export async function clearLocalModelCache(
  storage: CacheStorageLike | undefined = browserCacheStorage(),
): Promise<boolean> {
  if (!storage) return false;
  try {
    if (!(await storage.has(LOCAL_MODEL_CACHE_NAME))) return true;
    const cache = await storage.open(LOCAL_MODEL_CACHE_NAME);
    const requests = await cache.keys();
    const results = await Promise.all(requests.map((request) => cache.delete(request)));
    return results.every(Boolean);
  } catch {
    return false;
  }
}

export const LOCAL_MODEL_CANDIDATE = {
  id: "smollm2-135m-onnx-int8",
  name: "SmolLM2 135M — ONNX int8 (evaluation candidate)",
  source: "andrzej/SmolLM2-135M-ONNX",
  upstreamSource: "onnx-community/SmolLM2-135M-ONNX",
  upstreamRevision: "d0ae6834f1df45e0e95b5fdae95e536f9ca7cd3f",
  license: "Apache-2.0",
  task: "English text generation",
  status: "blocked-pending-integrity-manifest",
  downloadBytes: null as number | null,
  sha256ManifestVerified: false,
  limitation: "Small general-purpose language model; not validated for finance, scientific reasoning, or factual reliability.",
} as const;

export function canInstallLocalModel(candidate: { status: string; downloadBytes: number | null; sha256ManifestVerified: boolean }): boolean {
  return candidate.status === "verified"
    && candidate.downloadBytes !== null
    && candidate.downloadBytes > 0
    && candidate.sha256ManifestVerified;
}