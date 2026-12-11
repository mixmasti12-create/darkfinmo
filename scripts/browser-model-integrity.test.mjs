import test from "node:test";
import assert from "node:assert/strict";
import { createHash, webcrypto } from "node:crypto";
import {
  getBrowserModelArtifactPin,
  getBrowserModelIntegrityFileUrl,
  getBrowserModelIntegrityFiles,
} from "../src/browser-model-artifact-manifest.ts";
import { BrowserModelKernel } from "../src/browser-model-kernel.ts";
import {
  BrowserSha256,
  createBrowserIntegrityGuardedResponse,
  getBrowserModelIntegrityInventory,
  installBrowserModelIntegrityGuard,
} from "../src/browser-agent-os/browser-model-integrity.ts";

function hex(algorithm, value) {
  return createHash(algorithm).update(value).digest("hex");
}
function gitBlobSha1(value) {
  const bytes = Buffer.from(value);
  return createHash("sha1")
    .update(Buffer.from("blob " + bytes.byteLength + String.fromCharCode(0)))
    .update(bytes)
    .digest("hex");
}
function binaryFile(expected, size = null, path = "params_shard_0.bin") {
  return { path, cacheName: "webllm/model", algorithm: "sha256", expected, size };
}
function gitFile(expected, size, path = "mlc-chat-config.json") {
  return { path, cacheName: "webllm/config", algorithm: "git-sha1", expected, size };
}

test("incremental SHA-256 matches standard vectors across arbitrary chunk boundaries", () => {
  const vectors = [
    Buffer.from(""),
    Buffer.from("abc"),
    Buffer.from("The quick brown fox jumps over the lazy dog"),
    Buffer.from(Array.from({ length: 257_123 }, (_, index) => index % 251)),
  ];
  const chunkSizes = [1, 7, 63, 64, 65, 1024, 8191];

  for (const input of vectors) {
    const expected = hex("sha256", input);
    for (const chunkSize of chunkSizes) {
      const hasher = new BrowserSha256();
      for (let offset = 0; offset < input.length; offset += chunkSize) {
        hasher.update(input.subarray(offset, Math.min(input.length, offset + chunkSize)));
      }
      assert.equal(hasher.digestHex(), expected, "chunk size " + chunkSize);
      assert.throws(() => hasher.digestHex(), /only be read once/);
    }
  }
  assert.equal(hex("sha256", "abc"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
});

test("Git blob identity includes the canonical object header and exact byte length", async () => {
  const content = new TextEncoder().encode('{"model":"darkfinmo","version":1}');
  const file = gitFile(gitBlobSha1(content), content.byteLength);
  const guarded = await createBrowserIntegrityGuardedResponse(
    new Response(content),
    file,
    webcrypto,
  );
  assert.deepEqual(new Uint8Array(await guarded.arrayBuffer()), content);

  const wrong = { ...file, expected: "0".repeat(40) };
  await assert.rejects(
    async () => {
      const response = await createBrowserIntegrityGuardedResponse(new Response(content), wrong, webcrypto);
      await response.arrayBuffer();
    },
    /Pinned Git blob identity mismatch/,
  );
});

test("Git blob identity rejects the wrong content length", async () => {
  const content = new TextEncoder().encode("short");
  const file = gitFile(gitBlobSha1(content), content.byteLength + 1);
  await assert.rejects(
    () => createBrowserIntegrityGuardedResponse(new Response(content), file, webcrypto),
    /Size mismatch/,
  );
});

test("streaming SHA-256 response forwards bytes only while hashing and errors on tampering", async () => {
  const content = Buffer.from(Array.from({ length: 128_771 }, (_, index) => (index * 17) % 251));
  const expected = hex("sha256", content);
  const file = binaryFile(expected, content.byteLength);
  const guarded = await createBrowserIntegrityGuardedResponse(
    new Response(new ReadableStream({
      start(controller) {
        controller.enqueue(content.subarray(0, 1023));
        controller.enqueue(content.subarray(1023, 65_537));
        controller.enqueue(content.subarray(65_537));
        controller.close();
      },
    }), {
      headers: {
        "content-length": String(content.byteLength),
        "content-encoding": "gzip",
        "content-type": "application/octet-stream",
      },
    }),
    file,
    webcrypto,
  );
  assert.equal(guarded.headers.has("content-length"), false);
  assert.equal(guarded.headers.has("content-encoding"), false);
  assert.equal(guarded.headers.get("content-type"), "application/octet-stream");
  assert.deepEqual(Buffer.from(await guarded.arrayBuffer()), content);

  const cleanup = { calls: 0 };
  const tampered = Buffer.from(content);
  tampered[65_000] ^= 0xff;
  const bad = await createBrowserIntegrityGuardedResponse(
    new Response(tampered),
    file,
    webcrypto,
    () => { cleanup.calls += 1; },
  );
  await assert.rejects(() => bad.arrayBuffer(), /Pinned SHA-256 identity mismatch/);
  assert.equal(cleanup.calls, 1);
});

test("streaming SHA-256 response also enforces exact shard size", async () => {
  const content = Buffer.from("size-checked");
  const file = binaryFile(hex("sha256", content), content.byteLength + 3);
  const guarded = await createBrowserIntegrityGuardedResponse(new Response(content), file, webcrypto);
  await assert.rejects(() => guarded.arrayBuffer(), /Size mismatch/);
});

test("every tensor-cache shard for all four approved models has a pinned LFS SHA-256 and byte size", () => {
  const inventory = getBrowserModelIntegrityInventory();
  assert.equal(inventory.length, 4);

  const expected = new Map([
    ["Llama-3.2-1B-Instruct-q4f16_1-MLC", { shards: 22, git: 3, sha: 23 }],
    ["Llama-3.2-1B-Instruct-q4f32_1-MLC", { shards: 22, git: 3, sha: 23 }],
    ["SmolLM2-360M-Instruct-q4f16_1-MLC", { shards: 7, git: 3, sha: 8 }],
    ["SmolLM2-360M-Instruct-q4f32_1-MLC", { shards: 7, git: 3, sha: 8 }],
  ]);

  for (const summary of inventory) {
    const pin = getBrowserModelArtifactPin(summary.modelId);
    assert.ok(pin);
    const files = getBrowserModelIntegrityFiles(summary.modelId);
    const counts = expected.get(summary.modelId);
    assert.ok(counts);
    assert.equal(summary.binaryShardFiles, counts.shards);
    assert.equal(summary.gitBlobFiles, counts.git);
    assert.equal(summary.sha256Files, counts.sha);
    assert.equal(files.length, counts.git + counts.sha);
    assert.equal(new Set(files.map((file) => file.path)).size, files.length);

    for (const file of files) {
      assert.match(file.expected, file.algorithm === "sha256" ? /^[0-9a-f]{64}$/ : /^[0-9a-f]{40}$/);
      if (file.path.startsWith("params_shard_")) {
        assert.equal(file.algorithm, "sha256");
        assert.ok(Number.isSafeInteger(file.size) && file.size > 0);
      }
      assert.ok(getBrowserModelIntegrityFileUrl(summary.modelId, file).startsWith("https://"));
    }
    assert.equal(pin.modelDigest, null, "the runtime still must not synthesize a composite model digest");
  }
});

test("Cache.add routes pinned network data through verification before Cache.put", async () => {
  const modelId = "SmolLM2-360M-Instruct-q4f32_1-MLC";
  const file = getBrowserModelIntegrityFiles(modelId).find((entry) => entry.path === "tokenizer.json");
  assert.ok(file);
  const url = getBrowserModelIntegrityFileUrl(modelId, file);
  const corrupted = Buffer.alloc(file.size, 0x41);
  let putCalls = 0;
  let deleteCalls = 0;
  let nativeAddCalls = 0;
  const cache = {
    match: async () => undefined,
    add: async () => { nativeAddCalls += 1; },
    put: async () => { putCalls += 1; },
    delete: async () => { deleteCalls += 1; return true; },
  };
  const scope = {
    fetch: async () => new Response(corrupted),
    caches: { open: async () => cache, match: async () => undefined },
    crypto: webcrypto,
    location: { href: "https://darkfinmo.example/" },
  };
  installBrowserModelIntegrityGuard(scope);
  const guardedCache = await scope.caches.open("webllm/model");
  await assert.rejects(() => guardedCache.add(url), /Pinned Git blob identity mismatch/);
  assert.equal(putCalls, 0, "an unverified network response must never enter Cache.put");
  assert.equal(deleteCalls, 1, "any prior partial cache value is removed on failure");
  assert.equal(nativeAddCalls, 0, "native Cache.add would bypass the worker fetch verifier");
});

test("Cache.add only commits a fully verified response and bypasses native Cache.add", async () => {
  const modelId = "SmolLM2-360M-Instruct-q4f32_1-MLC";
  const file = getBrowserModelIntegrityFiles(modelId).find((entry) => entry.path === "tokenizer.json");
  assert.ok(file);
  const url = getBrowserModelIntegrityFileUrl(modelId, file);
  const bytes = Buffer.alloc(file.size, 0x42);
  let putCalls = 0;
  let nativeAddCalls = 0;
  let digestCalls = 0;
  const cache = {
    match: async () => undefined,
    add: async () => { nativeAddCalls += 1; },
    put: async (request, response) => {
      assert.equal(request, url);
      const stored = await response.arrayBuffer();
      assert.equal(stored.byteLength, file.size);
      putCalls += 1;
    },
    delete: async () => true,
  };
  const cryptoStub = {
    subtle: {
      digest: async (algorithm, data) => {
        if (algorithm === "SHA-1") {
          assert.ok(data.byteLength > bytes.byteLength, "Git blob header is included in the digest input");
          digestCalls += 1;
          const expected = Buffer.from(file.expected, "hex");
          return expected.buffer.slice(expected.byteOffset, expected.byteOffset + expected.byteLength);
        }
        return webcrypto.subtle.digest(algorithm, data);
      },
    },
  };
  const scope = {
    fetch: async () => new Response(bytes),
    caches: { open: async () => cache, match: async () => undefined },
    crypto: cryptoStub,
    location: { href: "https://darkfinmo.example/" },
  };
  installBrowserModelIntegrityGuard(scope);
  const guardedCache = await scope.caches.open("webllm/model");
  await guardedCache.add(url);
  assert.equal(putCalls, 1);
  assert.equal(nativeAddCalls, 0);
  assert.equal(digestCalls, 1);
});

test("a tampered Cache API hit is rejected and evicted before WebLLM can consume it", async () => {
  const modelId = "SmolLM2-360M-Instruct-q4f32_1-MLC";
  const files = getBrowserModelIntegrityFiles(modelId);
  const merges = files.find((file) => file.path === "tokenizer.json");
  assert.ok(merges);
  const url = getBrowserModelIntegrityFileUrl(modelId, merges);
  const content = Buffer.alloc(merges.size, 0x41);
  let deleted = 0;
  const cache = {
    match: async (request) => {
      assert.equal(typeof request, "string");
      return new Response(content);
    },
    delete: async () => { deleted += 1; return true; },
    put: async () => undefined,
  };
  const cacheStorage = {
    open: async (name) => {
      assert.equal(name, "webllm/model");
      return cache;
    },
    match: async () => undefined,
  };
  const scope = {
    fetch: async () => new Response("not-used"),
    caches: cacheStorage,
    crypto: webcrypto,
    location: { href: "https://darkfinmo.example/" },
  };
  installBrowserModelIntegrityGuard(scope);
  const guardedCache = await scope.caches.open("webllm/model");
  await assert.rejects(() => guardedCache.match(url), /Pinned Git blob identity mismatch/);
  assert.equal(deleted, 1);
});

test("the browser worker source installs the integrity guard before accepting WebLLM messages", async () => {
  const { readFile } = await import("node:fs/promises");
  const worker = await readFile(new URL("../src/browser-model-inference.worker.ts", import.meta.url), "utf8");
  const guardIndex = worker.indexOf("installBrowserModelIntegrityGuard(");
  const handlerIndex = worker.indexOf("new WebWorkerMLCEngineHandler()");
  assert.ok(guardIndex >= 0);
  assert.ok(handlerIndex > guardIndex);
});


test("verified Git-blob response reports only its pinned blob identity", async () => {
  const content = new TextEncoder().encode("model-config-fixture");
  const file = gitFile(gitBlobSha1(content), content.byteLength);
  let proof = null;
  const guarded = await createBrowserIntegrityGuardedResponse(
    new Response(content),
    file,
    webcrypto,
    undefined,
    (value) => { proof = value; },
  );
  assert.equal(proof.actualGitBlobSha1, file.expected);
  assert.equal(proof.actualSha256, null);
  assert.deepEqual(new Uint8Array(await guarded.arrayBuffer()), content);
});

test("streaming weight verification reports a byte digest only after full consumption", async () => {
  const content = Buffer.from("model-shard-fixture");
  const file = binaryFile(hex("sha256", content), content.byteLength);
  let proof = null;
  const guarded = await createBrowserIntegrityGuardedResponse(
    new Response(content),
    file,
    webcrypto,
    undefined,
    (value) => { proof = value; },
  );
  assert.equal(proof, null, "the loader cannot attest before the response has been consumed");
  assert.deepEqual(Buffer.from(await guarded.arrayBuffer()), content);
  assert.deepEqual(proof, {
    actualGitBlobSha1: null,
    actualSha256: hex("sha256", content),
  });
});

test("CacheStorage.match results pass through the integrity verifier", async () => {
  const modelId = "SmolLM2-360M-Instruct-q4f32_1-MLC";
  const file = getBrowserModelIntegrityFiles(modelId).find((entry) => entry.path === "mlc-chat-config.json");
  assert.ok(file);
  const url = getBrowserModelIntegrityFileUrl(modelId, file);
  const bytes = Buffer.alloc(file.size, 0x41);
  const cache = { delete: async () => true };
  const caches = {
    open: async () => cache,
    match: async () => new Response(bytes),
  };
  const cryptoStub = {
    subtle: {
      digest: async (algorithm, data) => {
        if (algorithm === "SHA-1") {
          const expected = Buffer.from(file.expected, "hex");
          return expected.buffer.slice(expected.byteOffset, expected.byteOffset + expected.byteLength);
        }
        return webcrypto.subtle.digest(algorithm, data);
      },
    },
  };
  const scope = {
    fetch: async () => new Response("unused"),
    caches,
    crypto: cryptoStub,
    location: { href: "https://darkfinmo.example/" },
    postMessage: () => undefined,
  };
  installBrowserModelIntegrityGuard(scope);
  const guarded = await scope.caches.match(url);
  assert.ok(guarded);
  assert.deepEqual(Buffer.from(await guarded.arrayBuffer()), bytes);
});

test("Cache.put cannot store pinned config bytes without integrity verification", async () => {
  const modelId = "SmolLM2-360M-Instruct-q4f32_1-MLC";
  const file = getBrowserModelIntegrityFiles(modelId).find((entry) => entry.path === "mlc-chat-config.json");
  assert.ok(file);
  const url = getBrowserModelIntegrityFileUrl(modelId, file);
  const bytes = Buffer.alloc(file.size, 0x42);
  let putCalls = 0;
  const cache = {
    put: async (request, response) => {
      assert.equal(request, url);
      assert.deepEqual(Buffer.from(await response.arrayBuffer()), bytes);
      putCalls += 1;
    },
    delete: async () => true,
  };
  const cryptoStub = {
    subtle: {
      digest: async (algorithm, data) => {
        if (algorithm === "SHA-1") {
          const expected = Buffer.from(file.expected, "hex");
          return expected.buffer.slice(expected.byteOffset, expected.byteOffset + expected.byteLength);
        }
        return webcrypto.subtle.digest(algorithm, data);
      },
    },
  };
  const scope = {
    fetch: async () => new Response("unused"),
    caches: { open: async () => cache, match: async () => undefined },
    crypto: cryptoStub,
    location: { href: "https://darkfinmo.example/" },
  };
  installBrowserModelIntegrityGuard(scope);
  const guardedCache = await scope.caches.open(file.cacheName);
  await guardedCache.put(url, new Response(bytes));
  assert.equal(putCalls, 1);
});


function createReadyBrowserKernel(createCompletion) {
  const kernel = new BrowserModelKernel();
  kernel.engine = {
    chat: { completions: { create: createCompletion } },
    unload: async () => undefined,
  };
  kernel.status = {
    loaded: true,
    loading: false,
    modelId: "Llama-3.2-1B-Instruct-q4f16_1-MLC",
    modelAttestation: null,
    progress: 1,
    message: "Test browser model ready.",
    lastError: null,
    requestCount: 0,
    entityCoreCalls: 0,
    agentOsCalls: 0,
    lastInferenceAt: null,
  };
  return kernel;
}

test("Browser Agent OS rechecks authorization inside the shared model queue and after inference", async () => {
  let signalProviderStarted;
  let releaseProvider;
  const providerStarted = new Promise((resolve) => { signalProviderStarted = resolve; });
  const providerGate = new Promise((resolve) => { releaseProvider = resolve; });
  let providerCalls = 0;
  let authorizationCalls = 0;
  let paused = false;
  const kernel = createReadyBrowserKernel(async () => {
    providerCalls += 1;
    signalProviderStarted();
    await providerGate;
    return {
      choices: [{ message: { content: JSON.stringify({ answer: "test result" }) } }],
      usage: { prompt_tokens: 5, completion_tokens: 3 },
    };
  });
  const authorize = async () => {
    authorizationCalls += 1;
    if (paused) throw new Error("agent_paused");
  };
  const request = () => kernel.generate(
    [{ role: "user", content: "Run the bounded test request." }],
    { temperature: 0, maxTokens: 64, system: "agent-os", authorize },
  );

  const first = request();
  await providerStarted;
  const queued = request();
  await Promise.resolve();
  paused = true;
  releaseProvider();

  await assert.rejects(first, /agent_paused/,
    "an in-flight response that returns after pause must not be accepted");
  await assert.rejects(queued, /agent_paused/,
    "a queued request must re-check role authorization after acquiring the queue");
  assert.equal(providerCalls, 1, "the queued request must never reach the model provider");
  assert.equal(authorizationCalls, 3, "the running request is checked before/after inference and the queued request before inference");
  assert.equal(kernel.getStatus().requestCount, 0, "rejected Agent OS inference must not increment successful request counters");
});

test("Entity Core inference retains its separate shared-kernel authorization path", async () => {
  let providerCalls = 0;
  const kernel = createReadyBrowserKernel(async () => {
    providerCalls += 1;
    return {
      choices: [{ message: { content: JSON.stringify({ answer: "entity result" }) } }],
      usage: { prompt_tokens: 4, completion_tokens: 2 },
    };
  });
  const result = await kernel.generate(
    [{ role: "user", content: "Entity Core request." }],
    { temperature: 0, maxTokens: 64, system: "entity-core" },
  );
  assert.match(result.content, /entity result/);
  assert.equal(providerCalls, 1);
  assert.equal(kernel.getStatus().entityCoreCalls, 1);
  assert.equal(kernel.getStatus().agentOsCalls, 0);
});
