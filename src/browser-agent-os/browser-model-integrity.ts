import {
  BROWSER_MODEL_ARTIFACT_PINS,
  getBrowserModelIntegrityFileUrl,
  getBrowserModelIntegrityFiles,
  type BrowserModelIntegrityFile,
} from "../browser-model-artifact-manifest.ts";
import { createBrowserModelLoaderAttestation } from "./model-artifact-identity.mjs";

export interface BrowserModelIntegrityWorkerScope {
  fetch: typeof fetch;
  caches: CacheStorage;
  crypto: Crypto;
  location: Location;
  postMessage?: (message: unknown) => void;
}

type FailureHandler = () => void | Promise<void>;
type VerifiedArtifactDigests = {
  actualGitBlobSha1: string | null;
  actualSha256: string | null;
};
type VerificationHandler = (digests: VerifiedArtifactDigests) => void | Promise<void>;

const INSTALLED_SCOPES = new WeakSet<object>();
const WEBLLM_CACHE_NAMES = new Set(["webllm/model", "webllm/config", "webllm/wasm"]);

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function rotateRight(value: number, count: number): number {
  return (value >>> count) | (value << (32 - count));
}

/** Incremental SHA-256. Memory usage is bounded by a single 64-byte block. */
export class BrowserSha256 {
  private readonly state = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]);
  private readonly block = new Uint8Array(64);
  private readonly words = new Uint32Array(64);
  private blockLength = 0;
  private totalBytes = 0;
  private finished = false;

  update(input: Uint8Array): void {
    if (this.finished) throw new Error("SHA-256 hasher is already finalized.");
    this.totalBytes += input.byteLength;
    let offset = 0;

    if (this.blockLength > 0) {
      const copied = Math.min(64 - this.blockLength, input.byteLength);
      this.block.set(input.subarray(0, copied), this.blockLength);
      this.blockLength += copied;
      offset += copied;
      if (this.blockLength === 64) {
        this.processBlock(this.block);
        this.blockLength = 0;
      }
    }

    while (offset + 64 <= input.byteLength) {
      this.processBlock(input.subarray(offset, offset + 64));
      offset += 64;
    }

    if (offset < input.byteLength) {
      const remaining = input.subarray(offset);
      this.block.set(remaining, 0);
      this.blockLength = remaining.byteLength;
    }
  }

  digestHex(): string {
    if (this.finished) throw new Error("SHA-256 digest may only be read once.");
    this.finished = true;
    const bitLength = this.totalBytes * 8;

    this.block[this.blockLength++] = 0x80;
    if (this.blockLength > 56) {
      this.block.fill(0, this.blockLength);
      this.processBlock(this.block);
      this.blockLength = 0;
    }
    this.block.fill(0, this.blockLength, 56);

    const high = Math.floor(bitLength / 0x1_0000_0000) >>> 0;
    const low = bitLength >>> 0;
    this.block[56] = high >>> 24;
    this.block[57] = high >>> 16;
    this.block[58] = high >>> 8;
    this.block[59] = high;
    this.block[60] = low >>> 24;
    this.block[61] = low >>> 16;
    this.block[62] = low >>> 8;
    this.block[63] = low;
    this.processBlock(this.block);

    return Array.from(this.state, (word) => word.toString(16).padStart(8, "0")).join("");
  }

  private processBlock(block: Uint8Array): void {
    const words = this.words;
    for (let index = 0; index < 16; index += 1) {
      const offset = index * 4;
      words[index] = (
        (block[offset] << 24)
        | (block[offset + 1] << 16)
        | (block[offset + 2] << 8)
        | block[offset + 3]
      ) >>> 0;
    }
    for (let index = 16; index < 64; index += 1) {
      const a = words[index - 15];
      const b = words[index - 2];
      const sigma0 = rotateRight(a, 7) ^ rotateRight(a, 18) ^ (a >>> 3);
      const sigma1 = rotateRight(b, 17) ^ rotateRight(b, 19) ^ (b >>> 10);
      words[index] = (words[index - 16] + sigma0 + words[index - 7] + sigma1) >>> 0;
    }

    let a = this.state[0];
    let b = this.state[1];
    let c = this.state[2];
    let d = this.state[3];
    let e = this.state[4];
    let f = this.state[5];
    let g = this.state[6];
    let h = this.state[7];

    for (let index = 0; index < 64; index += 1) {
      const sum1 = rotateRight(e, 6) ^ rotateRight(e, 11) ^ rotateRight(e, 25);
      const choose = (e & f) ^ (~e & g);
      const temp1 = (h + sum1 + choose + SHA256_K[index] + words[index]) >>> 0;
      const sum0 = rotateRight(a, 2) ^ rotateRight(a, 13) ^ rotateRight(a, 22);
      const majority = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (sum0 + majority) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    this.state[0] = (this.state[0] + a) >>> 0;
    this.state[1] = (this.state[1] + b) >>> 0;
    this.state[2] = (this.state[2] + c) >>> 0;
    this.state[3] = (this.state[3] + d) >>> 0;
    this.state[4] = (this.state[4] + e) >>> 0;
    this.state[5] = (this.state[5] + f) >>> 0;
    this.state[6] = (this.state[6] + g) >>> 0;
    this.state[7] = (this.state[7] + h) >>> 0;
  }
}

function requestUrl(input: RequestInfo | URL, baseUrl: string): string {
  if (typeof input === "string") return new URL(input, baseUrl).href;
  if (input instanceof URL) return input.href;
  return input.url;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function verifiedResponseHeaders(response: Response): Headers {
  const headers = new Headers(response.headers);
  headers.delete("content-length");
  headers.delete("content-encoding");
  headers.delete("content-range");
  headers.delete("transfer-encoding");
  return headers;
}


async function verifyGitBlobResponse(
  response: Response,
  file: BrowserModelIntegrityFile,
  cryptoProvider: Crypto,
  onFailure?: FailureHandler,
  onVerified?: VerificationHandler,
): Promise<Response> {
  if (!response.ok) return response;
  try {
    const content = await response.arrayBuffer();
    if (file.size !== null && content.byteLength !== file.size) {
      throw new Error("Size mismatch for " + file.path + ": expected " + file.size + ", received " + content.byteLength + ".");
    }

    const header = new TextEncoder().encode("blob " + content.byteLength + String.fromCharCode(0));
    const input = new Uint8Array(header.byteLength + content.byteLength);
    input.set(header, 0);
    input.set(new Uint8Array(content), header.byteLength);
    const digest = await cryptoProvider.subtle.digest("SHA-1", input);
    const actual = bytesToHex(new Uint8Array(digest));
    if (actual !== file.expected) {
      throw new Error("Pinned Git blob identity mismatch for " + file.path + ".");
    }
    // Git blob identity covers the exact bytes and byte length. Do not emit a
    // second digest claim for files whose reviewed manifest pins Git SHA-1.
    await onVerified?.({ actualGitBlobSha1: actual, actualSha256: null });
    return new Response(content, {
      status: response.status,
      statusText: response.statusText,
      headers: verifiedResponseHeaders(response),
    });
  } catch (error) {
    await onFailure?.();
    throw error;
  }
}

async function createSha256Response(
  response: Response,
  file: BrowserModelIntegrityFile,
  onFailure?: FailureHandler,
  onVerified?: VerificationHandler,
): Promise<Response> {
  if (!response.ok) return response;
  if (!response.body) {
    await onFailure?.();
    throw new Error("Response body is missing for pinned artifact " + file.path + ".");
  }
  const reader = response.body.getReader();
  const hasher = new BrowserSha256();
  let totalBytes = 0;
  const stream = new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const result = await reader.read();
        if (result.done) {
          const actual = hasher.digestHex();
          if (file.size !== null && totalBytes !== file.size) {
            throw new Error("Size mismatch for " + file.path + ": expected " + file.size + ", received " + totalBytes + ".");
          }
          if (actual !== file.expected) {
            throw new Error("Pinned SHA-256 identity mismatch for " + file.path + ".");
          }
          await onVerified?.({ actualGitBlobSha1: null, actualSha256: actual });
          controller.close();
          return;
        }
        hasher.update(result.value);
        totalBytes += result.value.byteLength;
        controller.enqueue(result.value);
      } catch (error) {
        try { await onFailure?.(); } catch { /* Cleanup cannot hide the integrity failure. */ }
        controller.error(error);
      }
    },
    async cancel(reason) {
      await reader.cancel(reason);
    },
  });

  return new Response(stream, {
    status: response.status,
    statusText: response.statusText,
    headers: verifiedResponseHeaders(response),
  });
}

export async function createBrowserIntegrityGuardedResponse(
  response: Response,
  file: BrowserModelIntegrityFile,
  cryptoProvider: Crypto,
  onFailure?: FailureHandler,
  onVerified?: VerificationHandler,
): Promise<Response> {
  if (file.algorithm === "sha256") return createSha256Response(response, file, onFailure, onVerified);
  return verifyGitBlobResponse(response, file, cryptoProvider, onFailure, onVerified);
}

type ModelIntegrityFileRef = { modelId: string; file: BrowserModelIntegrityFile };

function findIntegrityFile(
  filesByCacheAndUrl: ReadonlyMap<string, ModelIntegrityFileRef>,
  cacheName: string,
  input: RequestInfo | URL,
  baseUrl: string,
): ModelIntegrityFileRef | undefined {
  const url = requestUrl(input, baseUrl);
  return filesByCacheAndUrl.get(cacheName + "|" + url);
}

export function installBrowserModelIntegrityGuard(
  scope: BrowserModelIntegrityWorkerScope,
): void {
  if (INSTALLED_SCOPES.has(scope as object)) return;
  const filesByCacheAndUrl = new Map<string, ModelIntegrityFileRef>();
  const filesByUrl = new Map<string, ModelIntegrityFileRef>();
  const expectedFilesByModel = new Map<string, readonly BrowserModelIntegrityFile[]>();
  const verifiedByModel = new Map<string, Map<string, VerifiedArtifactDigests>>();
  const emittedModels = new Set<string>();

  for (const modelId of Object.keys(BROWSER_MODEL_ARTIFACT_PINS)) {
    const expectedFiles = getBrowserModelIntegrityFiles(modelId);
    expectedFilesByModel.set(modelId, expectedFiles);
    verifiedByModel.set(modelId, new Map());
    for (const file of expectedFiles) {
      const url = getBrowserModelIntegrityFileUrl(modelId, file);
      const entry = { modelId, file };
      filesByCacheAndUrl.set(file.cacheName + "|" + url, entry);
      filesByUrl.set(url, entry);
    }
  }

  const recordVerifiedArtifact: (entry: ModelIntegrityFileRef, digests: VerifiedArtifactDigests) => Promise<void> = async (entry, digests) => {
    const expectedFiles = expectedFilesByModel.get(entry.modelId);
    const verifiedFiles = verifiedByModel.get(entry.modelId);
    if (!expectedFiles || !verifiedFiles) throw new Error("Browser model integrity tracker is not initialized.");
    const previous = verifiedFiles.get(entry.file.path);
    if (previous && (previous.actualSha256 !== digests.actualSha256
      || previous.actualGitBlobSha1 !== digests.actualGitBlobSha1)) {
      throw new Error("Browser model artifact bytes changed after an earlier successful verification: " + entry.file.path + ".");
    }
    verifiedFiles.set(entry.file.path, digests);
    if (verifiedFiles.size !== expectedFiles.length || emittedModels.has(entry.modelId)) return;

    const completeRecords = expectedFiles.map((file) => {
      const proof = verifiedFiles.get(file.path);
      if (!proof) throw new Error("Browser model attestation is missing a verified artifact: " + file.path + ".");
      return {
        path: file.path,
        cacheName: file.cacheName,
        algorithm: file.algorithm,
        expected: file.expected,
        size: file.size,
        actualGitBlobSha1: proof.actualGitBlobSha1,
        actualSha256: proof.actualSha256,
      };
    });
    const attestation = await createBrowserModelLoaderAttestation(entry.modelId, completeRecords);
    emittedModels.add(entry.modelId);
    scope.postMessage?.({ type: "darkfinmo-browser-model-attestation", attestation });
  };

  const originalFetch = scope.fetch.bind(scope);
  Object.defineProperty(scope, "fetch", {
    configurable: true,
    writable: true,
    value: async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const url = requestUrl(input, scope.location.href);
      const entry = filesByUrl.get(url);
      const response = await originalFetch(input, init);
      if (!entry) return response;
      return createBrowserIntegrityGuardedResponse(
        response,
        entry.file,
        scope.crypto,
        undefined,
        (digests) => recordVerifiedArtifact(entry, digests),
      );
    },
  });

  const originalOpen = scope.caches.open.bind(scope.caches);
  Object.defineProperty(scope.caches, "open", {
    configurable: true,
    writable: true,
    value: async (cacheName: string): Promise<Cache> => {
      const cache = await originalOpen(cacheName);
      if (!WEBLLM_CACHE_NAMES.has(cacheName)) return cache;
      return new Proxy(cache, {
        get(target, property) {
          if (property === "add") {
            return async (input: RequestInfo | URL): Promise<void> => {
              const url = requestUrl(input, scope.location.href);
              const entry = findIntegrityFile(filesByCacheAndUrl, cacheName, url, scope.location.href);
              if (!entry) {
                await target.add(input);
                return;
              }
              try {
                // Cache.add() performs its own internal fetch, bypassing the
                // worker's fetch hook. Fetch through our guard and only write
                // after the complete response has passed its pinned identity.
                const response = await scope.fetch(input);
                if (!response.ok) {
                  throw new Error("Pinned artifact fetch failed for " + entry.file.path + ": HTTP " + response.status + ".");
                }
                await target.put(url, response);
              } catch (error) {
                await target.delete(url).catch(() => false);
                throw error;
              }
            };
          }
          if (property === "match") {
            return async (input: RequestInfo | URL, options?: CacheQueryOptions): Promise<Response | undefined> => {
              const url = requestUrl(input, scope.location.href);
              const response = await target.match(url, options);
              if (!response) return undefined;
              const entry = findIntegrityFile(filesByCacheAndUrl, cacheName, url, scope.location.href);
              if (!entry) return response;
              return createBrowserIntegrityGuardedResponse(
                response,
                entry.file,
                scope.crypto,
                async () => { await target.delete(url, options); },
                (digests) => recordVerifiedArtifact(entry, digests),
              );
            };
          }
          if (property === "put") {
            return async (input: RequestInfo | URL, response: Response): Promise<void> => {
              const url = requestUrl(input, scope.location.href);
              const entry = findIntegrityFile(filesByCacheAndUrl, cacheName, url, scope.location.href);
              if (!entry) {
                await target.put(input, response);
                return;
              }
              const verified = await createBrowserIntegrityGuardedResponse(
                response.clone(),
                entry.file,
                scope.crypto,
                async () => { await target.delete(url); },
                (digests) => recordVerifiedArtifact(entry, digests),
              );
              await target.put(input, verified);
            };
          }
          const value = Reflect.get(target, property, target) as unknown;
          return typeof value === "function" ? value.bind(target) : value;
        },
      });
    },
  });

  const originalStorageMatch = scope.caches.match.bind(scope.caches);
  Object.defineProperty(scope.caches, "match", {
    configurable: true,
    writable: true,
    value: async (input: RequestInfo | URL, options?: MultiCacheQueryOptions): Promise<Response | undefined> => {
      const url = requestUrl(input, scope.location.href);
      const entry = filesByUrl.get(url);
      const response = await originalStorageMatch(input, options);
      if (!response || !entry) return response;
      return createBrowserIntegrityGuardedResponse(
        response,
        entry.file,
        scope.crypto,
        async () => {
          await Promise.all([...WEBLLM_CACHE_NAMES].map(async (cacheName) => {
            const cache = await originalOpen(cacheName);
            await cache.delete(url, options);
          }));
        },
        (digests) => recordVerifiedArtifact(entry, digests),
      );
    },
  });
  INSTALLED_SCOPES.add(scope as object);
}

export function getBrowserModelIntegrityInventory(): Array<{
  modelId: string;
  gitBlobFiles: number;
  sha256Files: number;
  binaryShardFiles: number;
}> {
  return Object.keys(BROWSER_MODEL_ARTIFACT_PINS).map((modelId) => {
    const files = getBrowserModelIntegrityFiles(modelId);
    return {
      modelId,
      gitBlobFiles: files.filter((file) => file.algorithm === "git-sha1").length,
      sha256Files: files.filter((file) => file.algorithm === "sha256").length,
      binaryShardFiles: files.filter((file) => file.path.startsWith("params_shard_")).length,
    };
  });
}
