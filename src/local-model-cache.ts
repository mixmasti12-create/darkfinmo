export const LOCAL_MODEL_CACHE_NAME = "darkfinmo-local-models-v1";

export interface LocalModelCacheStatus {
  supported: boolean;
  entryCount: number;
  entries: string[];
  checkedAt: string;
}

export interface ModelCacheLike {
  keys(): Promise<readonly Request[]>;
  delete(request: RequestInfo | URL): Promise<boolean>;
}

export interface ModelCacheStorageLike {
  has(name: string): Promise<boolean>;
  open(name: string): Promise<ModelCacheLike>;
}

function browserCacheStorage(): ModelCacheStorageLike | undefined {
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

/**
 * Inspect only the explicitly named DarkFinMo model cache. Do not enumerate
 * every origin cache: other applications/features may own those caches.
 */
export async function inspectLocalModelCache(
  storage: ModelCacheStorageLike | undefined = browserCacheStorage(),
  now: () => Date = () => new Date(),
): Promise<LocalModelCacheStatus> {
  if (!storage) {
    return { supported: false, entryCount: 0, entries: [], checkedAt: now().toISOString() };
  }

  try {
    if (!(await storage.has(LOCAL_MODEL_CACHE_NAME))) {
      return { supported: true, entryCount: 0, entries: [], checkedAt: now().toISOString() };
    }

    const cache = await storage.open(LOCAL_MODEL_CACHE_NAME);
    const requests = await cache.keys();
    const entries = requests.map(safeCacheUrl).sort();
    return {
      supported: true,
      entryCount: entries.length,
      entries,
      checkedAt: now().toISOString(),
    };
  } catch {
    return { supported: false, entryCount: 0, entries: [], checkedAt: now().toISOString() };
  }
}

/**
 * Remove only entries inside DarkFinMo's own model cache. The UI must obtain
 * explicit user confirmation before calling this function.
 */
export async function clearLocalModelCache(
  storage: ModelCacheStorageLike | undefined = browserCacheStorage(),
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
