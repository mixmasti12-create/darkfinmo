const HEX_SHA256 = /^[a-f0-9]{64}$/;
const HEX_SHA1 = /^[a-f0-9]{40}$/;
const WEBLLM_CACHE_PREFIX = "webllm/";

function requireRecord(value, field) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new TypeError(field + " must be an object.");
  return value;
}
function bytesToHex(bytes) {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}
async function digestHex(algorithm, bytes) {
  const digest = await globalThis.crypto.subtle.digest(algorithm, bytes);
  return bytesToHex(new Uint8Array(digest));
}
async function gitBlobSha1(bytes) {
  const header = new TextEncoder().encode("blob " + bytes.byteLength + "\0");
  const object = new Uint8Array(header.byteLength + bytes.byteLength);
  object.set(header, 0);
  object.set(bytes, header.byteLength);
  return digestHex("SHA-1", object);
}
function requestUrl(request) {
  if (typeof request === "string" || request instanceof URL) return new URL(String(request)).href;
  if (request && typeof request.url === "string") return new URL(request.url).href;
  throw new TypeError("Browser model cache request has no URL.");
}
function makeResponse(bytes, original) {
  const headers = new Headers(original.headers);
  headers.delete("content-length");
  headers.delete("content-encoding");
  headers.delete("content-range");
  return new Response(bytes, { status: original.status, statusText: original.statusText, headers });
}
function normalizeInventory(inventory, pin) {
  const root = requireRecord(inventory, "Browser model source inventory");
  const model = requireRecord(root.models?.[pin.modelId], "Pinned Browser model source inventory");
  if (model.modelId !== pin.modelId || model.revision !== pin.modelRevision) {
    throw new Error("Browser model source inventory does not match the selected immutable revision.");
  }
  const base = pin.modelUrl.endsWith("/") ? pin.modelUrl : pin.modelUrl + "/";
  const entries = new Map();
  const add = (resource) => {
    const url = new URL(resource.path, base).href;
    if (entries.has(url)) throw new Error("Duplicate Browser model source inventory path: " + resource.path);
    entries.set(url, { ...resource, url });
  };
  add({ ...requireRecord(model.config, "Model config pin"), sourceKind: "git-blob-sha1" });
  add({ ...requireRecord(model.tokenizer, "Model tokenizer pin"), sourceKind: "git-blob-sha1" });
  add({ ...requireRecord(model.tensorCache, "Tensor-cache manifest pin"), sourceKind: "git-blob-sha1" });
  if (!Array.isArray(model.weights) || model.weights.length < 1) throw new Error("Browser model source inventory has no tensor weight shards.");
  const names = new Set();
  for (const item of model.weights) {
    const weight = requireRecord(item, "Tensor weight shard");
    if (typeof weight.path !== "string" || !/^params_shard_\d+\.bin$/.test(weight.path)
      || !Number.isSafeInteger(weight.size) || weight.size < 1
      || !HEX_SHA256.test(weight.sha256 || "") || names.has(weight.path)) {
      throw new Error("Browser model tensor weight inventory contains an invalid or duplicate shard.");
    }
    names.add(weight.path);
    add({ ...weight, sourceKind: "lfs-sha256" });
  }
  const libraryUrl = new URL(pin.modelLibraryUrl).href;
  if (!HEX_SHA256.test(pin.modelLibrarySha256 || "")) throw new Error("Pinned Browser model library SHA-256 is invalid.");
  if (entries.has(libraryUrl)) throw new Error("Browser model library URL collides with the model source inventory.");
  entries.set(libraryUrl, {
    path: "model-library/" + pin.modelLibraryPath, url: libraryUrl,
    sourceKind: "sha256", sha256: pin.modelLibrarySha256, size: null,
  });
  return { model, entries, weightCount: names.size };
}
function validateConfig(bytes, path) {
  let config;
  try { config = JSON.parse(new TextDecoder().decode(bytes)); }
  catch { throw new Error("Pinned Browser model config is not valid JSON: " + path); }
  if (!Array.isArray(config.tokenizer_files) || !config.tokenizer_files.includes("tokenizer.json")) {
    throw new Error("Pinned Browser model config does not name the tokenizer artifact that the loader is expected to verify.");
  }
}
function validateTensorManifest(bytes, expectedWeights) {
  let manifest;
  try { manifest = JSON.parse(new TextDecoder().decode(bytes)); }
  catch { throw new Error("Pinned Browser model tensor-cache manifest is not valid JSON."); }
  if (!Array.isArray(manifest.records) || manifest.records.length !== expectedWeights.length) {
    throw new Error("Tensor-cache manifest shard inventory does not match the pinned source inventory.");
  }
  const expected = new Map(expectedWeights.map((item) => [item.path, item.size]));
  const seen = new Set();
  for (const record of manifest.records) {
    const path = record?.dataPath;
    if (typeof path !== "string" || path.includes("..") || path.startsWith("/")
      || !expected.has(path) || seen.has(path) || record.nbytes !== expected.get(path)) {
      throw new Error("Tensor-cache manifest contains an unknown, duplicate or size-mismatched shard.");
    }
    seen.add(path);
  }
  if (seen.size !== expected.size) throw new Error("Tensor-cache manifest omits a pinned tensor weight shard.");
}

export function createBrowserModelArtifactCacheGate({
  cacheStorage = globalThis.caches,
  fetcher = globalThis.fetch?.bind(globalThis),
  artifactPins,
  sourceInventory,
  now = () => new Date().toISOString(),
} = {}) {
  if (!cacheStorage || typeof cacheStorage.open !== "function") throw new Error("Browser model artifact verification requires Cache Storage.");
  if (typeof fetcher !== "function") throw new Error("Browser model artifact verification requires fetch.");
  if (!artifactPins || typeof artifactPins !== "object" || !sourceInventory) {
    throw new Error("Browser model artifact verification requires immutable pins and source inventory.");
  }
  let activeModel = null;
  let activePin = null;
  let activeInventory = null;
  let installed = false;
  let nativeOpen = null;
  const wrappedCaches = new WeakMap();

  function beginModelLoad(modelId) {
    const pin = artifactPins[modelId];
    if (!pin) throw new Error("Selected Browser model has no reviewed immutable artifact pin.");
    const normalized = normalizeInventory(sourceInventory, pin);
    activeModel = modelId;
    activePin = pin;
    activeInventory = { ...normalized, verified: new Map(), weights: normalized.model.weights };
  }

  async function verifyResponse(urlValue, response) {
    if (!activeModel || !activePin || !activeInventory) {
      throw new Error("Browser model artifact cache access occurred outside a pinned model load.");
    }
    const url = requestUrl(urlValue);
    const expected = activeInventory.entries.get(url);
    if (!expected) throw new Error("Unlisted artifact request was blocked in the Browser model cache: " + url);
    if (!response || response.status !== 200 || response.type === "opaque") {
      throw new Error("Browser model artifact response is not an inspectable HTTP 200: " + expected.path);
    }
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (expected.size !== null && bytes.byteLength !== expected.size) throw new Error("Browser model artifact size mismatch: " + expected.path);

    let sourceHash;
    let sourceHashAlgorithm;
    if (expected.sourceKind === "git-blob-sha1") {
      sourceHash = await gitBlobSha1(bytes);
      sourceHashAlgorithm = "git-blob-sha1";
      if (!HEX_SHA1.test(expected.gitBlobSha1 || "") || sourceHash !== expected.gitBlobSha1) {
        throw new Error("Pinned immutable Git blob identity mismatch: " + expected.path);
      }
    } else if (expected.sourceKind === "lfs-sha256" || expected.sourceKind === "sha256") {
      sourceHash = await digestHex("SHA-256", bytes);
      sourceHashAlgorithm = expected.sourceKind;
      if (!HEX_SHA256.test(expected.sha256 || "") || sourceHash !== expected.sha256) {
        throw new Error("Pinned SHA-256 identity mismatch: " + expected.path);
      }
    } else {
      throw new Error("Unsupported Browser model artifact source hash.");
    }

    if (expected.path === activeInventory.model.config.path) validateConfig(bytes, expected.path);
    if (expected.path === activeInventory.model.tensorCache.path) validateTensorManifest(bytes, activeInventory.weights);
    const contentSha256 = await digestHex("SHA-256", bytes);
    activeInventory.verified.set(expected.url, {
      path: expected.path, size: bytes.byteLength, sourceHashAlgorithm, sourceHash, sha256: contentSha256,
    });
    return makeResponse(bytes, response);
  }

  function wrapCache(cache) {
    if (wrappedCaches.has(cache)) return wrappedCaches.get(cache);
    const wrapped = new Proxy(cache, {
      get(target, property) {
        if (property === "match") {
          return async (request, options) => {
            const url = requestUrl(request);
            const response = await target.match(request, options);
            if (!response) return response;
            try { return await verifyResponse(url, response); }
            catch {
              await target.delete(request, options);
              return undefined;
            }
          };
        }
        if (property === "add") {
          return async (request) => {
            const url = requestUrl(request);
            if (!activeInventory?.entries.has(url)) throw new Error("Unlisted Browser model artifact download was blocked: " + url);
            const req = request instanceof Request ? request : new Request(request);
            const response = await fetcher(req.clone());
            const verified = await verifyResponse(url, response);
            await target.put(req, verified.clone());
          };
        }
        if (property === "addAll") {
          return async (requests) => { for (const request of requests) await wrapped.add(request); };
        }
        if (property === "put") {
          return async (request, response) => {
            const url = requestUrl(request);
            const verified = await verifyResponse(url, response);
            return target.put(request, verified);
          };
        }
        const value = Reflect.get(target, property, target);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
    wrappedCaches.set(cache, wrapped);
    return wrapped;
  }

  function install() {
    if (installed) return;
    const descriptor = Object.getOwnPropertyDescriptor(cacheStorage, "open");
    nativeOpen = cacheStorage.open.bind(cacheStorage);
    try {
      Object.defineProperty(cacheStorage, "open", {
        configurable: true, enumerable: descriptor?.enumerable ?? false, writable: true,
        value: async (name) => {
          const cache = await nativeOpen(name);
          return typeof name === "string" && name.startsWith(WEBLLM_CACHE_PREFIX) ? wrapCache(cache) : cache;
        },
      });
    } catch (error) {
      throw new Error("Browser model Cache Storage could not be protected by the artifact verifier: "
        + (error instanceof Error ? error.message : String(error)));
    }
    installed = true;
  }

  async function createAttestation() {
    if (!activeModel || !activePin || !activeInventory) throw new Error("No pinned Browser model load is active.");
    const required = [...activeInventory.entries.values()];
    const missing = required.filter((item) => !activeInventory.verified.has(item.url));
    if (missing.length) {
      throw new Error("Browser model artifact verification is incomplete: "
        + missing.slice(0, 8).map((item) => item.path).join(", ")
        + (missing.length > 8 ? " and " + (missing.length - 8) + " more" : ""));
    }
    const artifacts = [...activeInventory.verified.values()]
      .sort((a, b) => a.path.localeCompare(b.path, undefined, { numeric: true }));
    const material = {
      schemaVersion: 1,
      modelId: activeModel,
      modelRevision: activePin.modelRevision,
      webLlmPackageVersion: activePin.webLlmPackageVersion,
      modelLibraryRepositoryRevision: activePin.modelLibraryRepositoryRevision,
      artifacts: artifacts.map((item) => ({
        path: item.path, size: item.size, sourceHashAlgorithm: item.sourceHashAlgorithm,
        sourceHash: item.sourceHash, sha256: item.sha256,
      })),
    };
    const modelDigest = "sha256:" + await digestHex("SHA-256", new TextEncoder().encode(JSON.stringify(material)));
    return {
      schemaVersion: 1, modelId: activeModel, modelRevision: activePin.modelRevision,
      webLlmPackageVersion: activePin.webLlmPackageVersion,
      modelLibraryRepositoryRevision: activePin.modelLibraryRepositoryRevision,
      modelDigest, weightsContentVerified: true, benchmarkEligible: true,
      verifiedArtifactCount: artifacts.length, verifiedWeightShardCount: activeInventory.weightCount,
      verifiedAt: now(), artifacts,
    };
  }

  return Object.freeze({ install, beginModelLoad, createAttestation, verifyResponse });
}
