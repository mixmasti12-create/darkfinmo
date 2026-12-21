import test from "node:test";
import assert from "node:assert/strict";
import {
  rejectUnverifiedModelDigest,
  createBrowserModelLoaderAttestation,
  verifyBrowserModelLoaderAttestation,
} from "../src/browser-agent-os/model-artifact-identity.mjs";
import {
  BROWSER_MODEL_ARTIFACT_PINS,
  getBrowserModelArtifactPin,
  getBrowserModelIntegrityFiles,
  pinBrowserModelRecords,
} from "../src/browser-model-artifact-manifest.ts";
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

test("shared browser inference worker applies the pinned records before loading the WebLLM engine", async () => {
  const worker = await readFile(new URL("../src/browser-model-inference.worker.ts", import.meta.url), "utf8");
  assert.match(worker, /import \{ pinBrowserModelRecords \} from "\.\/browser-model-artifact-manifest"/);
  assert.match(worker, /model_list: pinBrowserModelRecords\(prebuiltAppConfig\.model_list\)/);
  assert.match(worker, /kind: "setAppConfig"/);
  assert.match(worker, /kind: "reload"/);
});


function verifiedFileRecords(modelId) {
  return getBrowserModelIntegrityFiles(modelId).map((file) => ({
    path: file.path,
    cacheName: file.cacheName,
    algorithm: file.algorithm,
    expected: file.expected,
    size: file.size,
    actualGitBlobSha1: file.algorithm === "git-sha1" ? file.expected : null,
    actualSha256: file.algorithm === "sha256" ? file.expected : null,
  }));
}

test("loader attestation rejects extra digest claims for Git-blob-pinned files", async () => {
  const modelId = "SmolLM2-360M-Instruct-q4f32_1-MLC";
  const files = verifiedFileRecords(modelId).map((file) =>
    file.algorithm === "git-sha1" ? { ...file, actualSha256: "ab".repeat(32) } : file
  );
  await assert.rejects(
    () => createBrowserModelLoaderAttestation(modelId, files),
    /Git blob verification is missing or mismatched/,
  );
});

test("complete loader attestation requires and records every exact pinned artifact", async () => {
  const modelId = "SmolLM2-360M-Instruct-q4f32_1-MLC";
  const pin = getBrowserModelArtifactPin(modelId);
  const files = verifiedFileRecords(modelId);
  const attestation = await createBrowserModelLoaderAttestation(
    modelId,
    files,
    "2026-12-11T04:00:00.000Z",
  );
  assert.equal(attestation.modelId, modelId);
  assert.equal(attestation.modelRevision, pin.modelRevision);
  assert.equal(attestation.webLlmPackageVersion, pin.webLlmPackageVersion);
  assert.equal(attestation.files.length, getBrowserModelIntegrityFiles(modelId).length);
  assert.match(attestation.modelDigest, /^sha256:[a-f0-9]{64}$/);
  assert.equal((await verifyBrowserModelLoaderAttestation(attestation, modelId)).modelDigest, attestation.modelDigest);
});

test("loader attestation rejects partial, duplicate, foreign and mismatched artifacts", async () => {
  const modelId = "SmolLM2-360M-Instruct-q4f32_1-MLC";
  const files = verifiedFileRecords(modelId);
  await assert.rejects(
    () => createBrowserModelLoaderAttestation(modelId, files.slice(1)),
    /cover every pinned artifact exactly once/,
  );
  await assert.rejects(
    () => createBrowserModelLoaderAttestation(modelId, [...files, files[0]]),
    /invalid or duplicate file record/,
  );
  await assert.rejects(
    () => createBrowserModelLoaderAttestation(modelId, files.map((file, index) =>
      index === 0 ? { ...file, path: "unlisted.bin" } : file)),
    /invalid or duplicate file record|outside the pinned manifest|exact pinned manifest/,
  );
  await assert.rejects(
    () => createBrowserModelLoaderAttestation(modelId, files.map((file, index) =>
      index === 0 ? { ...file, expected: "0".repeat(file.expected.length) } : file)),
    /exact pinned manifest/,
  );
  await assert.rejects(
    () => createBrowserModelLoaderAttestation(modelId, files.map((file, index) =>
      index === 0 ? { ...file, actualGitBlobSha1: "0".repeat(40) } : file)),
    /Git blob verification is missing or mismatched/,
  );
  const sha256Index = files.findIndex((file) => file.algorithm === "sha256");
  await assert.rejects(
    () => createBrowserModelLoaderAttestation(modelId, files.map((file, index) =>
      index === sha256Index ? { ...file, actualSha256: "0".repeat(64) } : file)),
    /SHA-256 verification is missing or mismatched/,
  );
});

test("registry-side attestation replay rejects forged aggregate digest and cross-model identity", async () => {
  const modelId = "Llama-3.2-1B-Instruct-q4f16_1-MLC";
  const attestation = await createBrowserModelLoaderAttestation(
    modelId,
    verifiedFileRecords(modelId),
    "2026-12-11T04:05:00.000Z",
  );
  await assert.rejects(
    () => verifyBrowserModelLoaderAttestation({ ...attestation, modelDigest: "sha256:" + "0".repeat(64) }, modelId),
    /composite SHA-256 does not match/,
  );
  await assert.rejects(
    () => verifyBrowserModelLoaderAttestation(attestation, "SmolLM2-360M-Instruct-q4f32_1-MLC"),
    /does not identify the loaded model/,
  );
  await assert.rejects(
    () => verifyBrowserModelLoaderAttestation({ ...attestation, extra: true }, modelId),
    /incomplete or its composite SHA-256 does not match/,
  );
});
