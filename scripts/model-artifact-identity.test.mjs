import test from "node:test";
import assert from "node:assert/strict";
import { rejectUnverifiedModelDigest } from "../src/browser-agent-os/model-artifact-identity.mjs";
import { BROWSER_MODEL_ARTIFACT_PINS, getBrowserModelArtifactPin, pinBrowserModelRecords } from "../src/browser-model-artifact-manifest.ts";
import { readFile } from "node:fs/promises";

test("unavailable artifact attestation leaves the model digest null", () => {
  assert.equal(rejectUnverifiedModelDigest(undefined), null);
  assert.equal(rejectUnverifiedModelDigest(null), null);
});

test("caller-supplied model digests are rejected regardless of shape", () => {
  for (const value of [
    "sha256:" + "a".repeat(64),
    "sha256:" + "b".repeat(64),
    "model-name-derived",
    "",
    7,
    {},
  ]) {
    assert.throws(
      () => rejectUnverifiedModelDigest(value),
      /caller-supplied model digest.*trusted loader/i,
    );
  }
});

test("approved browser models use immutable repository revisions and exact pinned WASM SRI", () => {
  const expectedIds = [
    "Llama-3.2-1B-Instruct-q4f16_1-MLC",
    "Llama-3.2-1B-Instruct-q4f32_1-MLC",
    "SmolLM2-360M-Instruct-q4f16_1-MLC",
    "SmolLM2-360M-Instruct-q4f32_1-MLC",
  ];
  assert.deepEqual(Object.keys(BROWSER_MODEL_ARTIFACT_PINS).sort(), expectedIds.slice().sort());

  for (const modelId of expectedIds) {
    const pin = getBrowserModelArtifactPin(modelId);
    assert.ok(pin, modelId + " must have a reviewed artifact pin");
    assert.equal(pin.schemaVersion, 1);
    assert.equal(pin.modelId, modelId);
    assert.match(pin.modelRevision, /^[0-9a-f]{40}$/);
    assert.match(pin.modelUrl, new RegExp("/resolve/" + pin.modelRevision + "$"));
    assert.match(pin.modelLibraryRepositoryRevision, /^[0-9a-f]{40}$/);
    assert.ok(pin.modelLibraryUrl.includes("/" + pin.modelLibraryRepositoryRevision + "/web-llm-models/v0_2_87/base/"));
    assert.match(pin.modelLibrarySha256, /^[0-9a-f]{64}$/);
    assert.match(pin.modelLibrarySri, /^sha256-[A-Za-z0-9+/]{43}=$/);
    assert.equal(
      Buffer.from(pin.modelLibrarySha256, "hex").toString("base64"),
      pin.modelLibrarySri.slice("sha256-".length),
      "the recorded hexadecimal SHA-256 and SRI encodings must match",
    );
    assert.ok(Object.isFrozen(pin), "reviewed pin records must be immutable");
    assert.equal(pin.configSri, null, "config content SRI has not been verified");
    assert.equal(pin.tokenizerSri, null, "tokenizer content SRI has not been verified");
    assert.equal(pin.weightsContentVerified, false, "weight shards are pinned but not yet verified by the loader");
    assert.equal(pin.benchmarkEligible, false, "a revision pin is not a full benchmark-eligible identity");
    assert.equal(pin.modelDigest, null, "do not synthesize a full model digest");
  }
});

test("WebLLM prebuilt records receive immutable URLs and fail-closed WASM SRI without mutating upstream config", () => {
  const original = Object.values(BROWSER_MODEL_ARTIFACT_PINS).map((pin) => ({
    model_id: pin.modelId,
    model: "https://huggingface.co/" + pin.modelRepository,
    model_lib: "https://raw.githubusercontent.com/mlc-ai/binary-mlc-llm-libs/main/" + pin.modelLibraryPath,
    integrity: { onFailure: "warn" },
  }));
  const originalSnapshot = structuredClone(original);
  const pinned = pinBrowserModelRecords(original);

  assert.notEqual(pinned, original);
  assert.deepEqual(original, originalSnapshot, "pinning must not mutate the shared WebLLM registry");
  for (const model of pinned) {
    const pin = getBrowserModelArtifactPin(model.model_id);
    assert.ok(pin);
    assert.equal(model.model, pin.modelUrl);
    assert.equal(model.model_lib, pin.modelLibraryUrl);
    assert.equal(model.integrity?.model_lib, pin.modelLibrarySri);
    assert.equal(model.integrity?.onFailure, "error");
  }

  const unknown = { model_id: "unapproved-model", model: "mutable-model", model_lib: "mutable-library" };
  assert.equal(pinBrowserModelRecords([unknown])[0], unknown);
});

test("shared browser kernel applies the pinned records before creating the WebLLM engine", async () => {
  const kernel = await readFile(new URL("../src/browser-model-kernel.ts", import.meta.url), "utf8");
  assert.match(kernel, /import \{ pinBrowserModelRecords \} from "\.\/browser-model-artifact-manifest"/);
  assert.match(kernel, /model_list: pinBrowserModelRecords\(prebuiltAppConfig\.model_list\)/);
});
