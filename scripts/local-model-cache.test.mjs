import assert from "node:assert/strict";
import test from "node:test";
import {
  clearLocalModelCache,
  inspectLocalModelCache,
  LOCAL_MODEL_CACHE_NAME
} from "../src/local-model-cache.ts";

function fakeStorage(entries = []) {
  const deleted = [];
  let present = entries.length > 0;
  const cache = {
    keys: async () => entries.map((url) => ({ url })),
    delete: async (request) => {
      deleted.push(request.url);
      return true;
    }
  };
  return {
    deleted,
    has: async (name) => name === LOCAL_MODEL_CACHE_NAME && present,
    open: async (name) => {
      assert.equal(name, LOCAL_MODEL_CACHE_NAME);
      return cache;
    },
    setPresent: (value) => { present = value; }
  };
}

test("inspection does not open a cache when DarkFinMo has no cache yet", async () => {
  const storage = fakeStorage();
  const result = await inspectLocalModelCache(storage, () => new Date("2026-11-11T12:00:00.000Z"));
  assert.equal(result.supported, true);
  assert.equal(result.entryCount, 0);
  assert.deepEqual(result.entries, []);
  assert.equal(result.checkedAt, "2026-11-11T12:00:00.000Z");
});

test("inspection lists only entries in the app-owned cache and strips query strings", async () => {
  const storage = fakeStorage([
    "https://huggingface.co/HuggingFaceTB/SmolLM2-360M-Instruct/resolve/6849e9f/config.json?token=secret",
    "https://huggingface.co/HuggingFaceTB/SmolLM2-360M-Instruct/resolve/6849e9f/onnx/model_q4.onnx"
  ]);
  const result = await inspectLocalModelCache(storage);
  assert.equal(result.entryCount, 2);
  assert.deepEqual(result.entries, [
    "https://huggingface.co/HuggingFaceTB/SmolLM2-360M-Instruct/resolve/6849e9f/config.json",
    "https://huggingface.co/HuggingFaceTB/SmolLM2-360M-Instruct/resolve/6849e9f/onnx/model_q4.onnx"
  ]);
});

test("inspection handles unavailable storage and storage exceptions safely", async () => {
  const absent = await inspectLocalModelCache(undefined);
  assert.equal(absent.supported, false);

  const denied = await inspectLocalModelCache({
    has: async () => { throw new Error("blocked"); },
    open: async () => { throw new Error("not reached"); }
  });
  assert.equal(denied.supported, false);
  assert.equal(denied.entryCount, 0);
});

test("clear operation deletes only entries from DarkFinMo's named cache", async () => {
  const storage = fakeStorage(["https://example.test/a", "https://example.test/b"]);
  assert.equal(await clearLocalModelCache(storage), true);
  assert.deepEqual(storage.deleted, ["https://example.test/a", "https://example.test/b"]);
});

test("clear operation is harmless when DarkFinMo's cache is absent", async () => {
  const storage = fakeStorage();
  assert.equal(await clearLocalModelCache(storage), true);
  assert.deepEqual(storage.deleted, []);
});

test("clear operation reports failure instead of claiming a successful deletion", async () => {
  const storage = {
    has: async () => true,
    open: async () => ({
      keys: async () => [{ url: "https://example.test/a" }],
      delete: async () => false
    })
  };
  assert.equal(await clearLocalModelCache(storage), false);
});
