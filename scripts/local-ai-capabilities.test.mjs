import assert from "node:assert/strict";
import test from "node:test";
import { formatStorageBytes, inspectLocalAiCapabilities } from "../src/local-ai-capabilities.ts";

function environment(overrides = {}) {
  return {
    secureContext: true,
    workerSupport: true,
    wasmSupport: true,
    indexedDbSupport: true,
    cacheStorageSupport: true,
    connection: "online",
    now: () => new Date("2026-11-11T12:00:00.000Z"),
    ...overrides
  };
}

test("reports portable browser capabilities without a GPU or storage estimate", async () => {
  const result = await inspectLocalAiCapabilities(environment());
  assert.equal(result.checkedAt, "2026-11-11T12:00:00.000Z");
  assert.equal(result.wasmSupport, true);
  assert.equal(result.workerSupport, true);
  assert.equal(result.webGpuReadiness, "not-supported");
  assert.equal(result.webGpuShaderF16Support, null);
  assert.equal(result.indexedDbSupport, true);
  assert.equal(result.cacheStorageSupport, true);
  assert.equal(result.storageEstimateAvailable, false);
  assert.equal(result.storageQuotaBytes, null);
  assert.equal(result.storageUsageBytes, null);
});

test("probes WebGPU only through the supplied adapter and releases the test device", async () => {
  let adapterOptions;
  let destroyed = false;
  const result = await inspectLocalAiCapabilities(environment({
    gpu: {
      requestAdapter: async (options) => {
        adapterOptions = options;
        return { features: { has: (feature) => feature === "shader-f16" }, requestDevice: async () => ({ destroy: () => { destroyed = true; } }) };
      }
    }
  }));
  assert.deepEqual(adapterOptions, { powerPreference: "low-power" });
  assert.equal(result.webGpuReadiness, "available");
  assert.equal(result.webGpuShaderF16Support, true);
  assert.equal(destroyed, true);
});

test("reports an unavailable adapter without claiming WebGPU readiness", async () => {
  const result = await inspectLocalAiCapabilities(environment({
    gpu: { requestAdapter: async () => null }
  }));
  assert.equal(result.webGpuReadiness, "adapter-unavailable");
  assert.equal(result.webGpuShaderF16Support, null);
});

test("reports device creation failures and catches GPU exceptions", async () => {
  const deviceFailure = await inspectLocalAiCapabilities(environment({
    gpu: { requestAdapter: async () => ({ requestDevice: async () => { throw new Error("blocked"); } }) }
  }));
  assert.equal(deviceFailure.webGpuReadiness, "device-unavailable");

  const adapterFailure = await inspectLocalAiCapabilities(environment({
    gpu: { requestAdapter: async () => { throw new Error("not allowed"); } }
  }));
  assert.equal(adapterFailure.webGpuReadiness, "check-failed");
});

test("storage estimate is reported as origin-level bytes only", async () => {
  const result = await inspectLocalAiCapabilities(environment({
    estimateStorage: async () => ({ quota: 2 * 1024 * 1024 * 1024, usage: 512 * 1024 * 1024 })
  }));
  assert.equal(result.storageEstimateAvailable, true);
  assert.equal(result.storageQuotaBytes, 2 * 1024 * 1024 * 1024);
  assert.equal(result.storageUsageBytes, 512 * 1024 * 1024);
});

test("storage failures and malformed values remain unavailable rather than fabricated", async () => {
  const failed = await inspectLocalAiCapabilities(environment({
    estimateStorage: async () => { throw new Error("permission unavailable"); }
  }));
  assert.equal(failed.storageEstimateAvailable, false);
  assert.equal(failed.storageQuotaBytes, null);

  const malformed = await inspectLocalAiCapabilities(environment({
    estimateStorage: async () => ({ quota: Infinity, usage: -1 })
  }));
  assert.equal(malformed.storageEstimateAvailable, false);
  assert.equal(malformed.storageQuotaBytes, null);
  assert.equal(malformed.storageUsageBytes, null);
});

test("does not infer connection state where the browser does not report it", async () => {
  const result = await inspectLocalAiCapabilities(environment({ connection: "unknown" }));
  assert.equal(result.connection, "unknown");
});

test("formats origin storage estimates without rounding them into device RAM", () => {
  assert.equal(formatStorageBytes(null), "Not reported");
  assert.equal(formatStorageBytes(512), "512 B");
  assert.equal(formatStorageBytes(1024), "1.0 KiB");
  assert.equal(formatStorageBytes(1.5 * 1024 * 1024), "1.5 MiB");
});

test("reports WebGPU without shader-f16 so the smaller GPU quantization is not offered", async () => {
  const result = await inspectLocalAiCapabilities(environment({
    gpu: {
      requestAdapter: async () => ({
        features: { has: () => false },
        requestDevice: async () => ({ destroy: () => {} })
      })
    }
  }));
  assert.equal(result.webGpuReadiness, "available");
  assert.equal(result.webGpuShaderF16Support, false);
});
