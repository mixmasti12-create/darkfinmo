import assert from "node:assert/strict";
import test from "node:test";
import { clearLocalModelCache, inspectLocalModelCache, LOCAL_MODEL_CACHE_NAME, LOCAL_MODEL_CANDIDATE, canInstallLocalModel } from "../src/local-model-manager.ts";

function fakeStorage(entries = []) {
  let deleted = [];
  let present = entries.length > 0;
  const cache = {
    keys: async () => entries.map((url) => ({ url })),
    delete: async (request) => { deleted.push(request.url); return true; },
  };
  return {
    deleted: () => deleted,
    has: async (name) => name === LOCAL_MODEL_CACHE_NAME && present,
    open: async (name) => { assert.equal(name, LOCAL_MODEL_CACHE_NAME); return cache; },
    setPresent: (value) => { present = value; },
  };
}

test("model cache inspection never opens a cache when none exists", async () => {
  const storage = fakeStorage();
  const status = await inspectLocalModelCache(storage, () => new Date("2026-11-11T12:00:00Z"));
  assert.equal(status.supported, true);
  assert.equal(status.entryCount, 0);
  assert.equal(status.checkedAt, "2026-11-11T12:00:00.000Z");
});

test("model cache inspection lists only entries from the DarkFinMo cache", async () => {
  const storage = fakeStorage(["https://huggingface.co/model/config.json", "https://huggingface.co/model/onnx/model_int8.onnx"]);
  const status = await inspectLocalModelCache(storage);
  assert.equal(status.entryCount, 2);
  assert.deepEqual(status.entries, ["https://huggingface.co/model/config.json", "https://huggingface.co/model/onnx/model_int8.onnx"]);
});

test("cache inspection degrades safely on storage errors", async () => {
  const status = await inspectLocalModelCache({ has: async () => { throw new Error("denied"); }, open: async () => { throw new Error("unreachable"); } });
  assert.equal(status.supported, false);
  assert.equal(status.entryCount, 0);
});

test("cache clearing deletes only entries from the app-owned cache", async () => {
  const storage = fakeStorage(["https://example.test/a", "https://example.test/b"]);
  assert.equal(await clearLocalModelCache(storage), true);
  assert.deepEqual(storage.deleted(), ["https://example.test/a", "https://example.test/b"]);
});

test("cache clearing is harmless when the app-owned cache is absent", async () => {
  const storage = fakeStorage();
  assert.equal(await clearLocalModelCache(storage), true);
  assert.deepEqual(storage.deleted(), []);
});

test("candidate remains blocked until revision, size and checksums are verified", () => {
  assert.equal(LOCAL_MODEL_CANDIDATE.license, "Apache-2.0");
  assert.equal(LOCAL_MODEL_CANDIDATE.downloadBytes, null);
  assert.equal(LOCAL_MODEL_CANDIDATE.sha256ManifestVerified, false);
  assert.equal(canInstallLocalModel(LOCAL_MODEL_CANDIDATE), false);
});