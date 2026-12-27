import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright";
import { fileURLToPath } from "node:url";

const modulePath = fileURLToPath(new URL("../src/entity-core-device-capability-profile.mjs", import.meta.url));
const moduleSource = await readFile(modulePath, "utf8");
const server = createServer((request, response) => {
  if (request.url === "/device-capability-profile.mjs") {
    response.writeHead(200, {
      "content-type": "text/javascript; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    });
    response.end(moduleSource);
    return;
  }
  if (request.url === "/" || request.url === "/index.html") {
    response.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
    response.end("<!doctype html><html><head><meta charset=\"utf-8\"><title>Entity Core device profile QA</title></head><body>Device profile QA</body></html>");
    return;
  }
  response.writeHead(404);
  response.end("not found");
});

await new Promise((resolve, reject) => {
  server.once("error", reject);
  server.listen(0, "127.0.0.1", resolve);
});

const address = server.address();
if (!address || typeof address === "string") throw new Error("The QA browser server did not expose a TCP port.");
const origin = "http://127.0.0.1:" + address.port;
const browser = await chromium.launch({ headless: true });

try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  await page.addInitScript(() => {
    window.__deviceProfilePermissionQueries = 0;
    window.__deviceProfileSensitiveApiCalls = [];
    try {
      const permissions = navigator.permissions;
      if (permissions && typeof permissions.query === "function") {
        const originalQuery = permissions.query.bind(permissions);
        Object.defineProperty(permissions, "query", {
          configurable: true,
          value(...args) {
            window.__deviceProfilePermissionQueries += 1;
            return originalQuery(...args);
          },
        });
      }
    } catch {
      // If a browser locks down the Permissions object, the profile must still
      // leave its permission observations unknown without requesting grants.
    }
    for (const [owner, method] of [
      [navigator.geolocation, "getCurrentPosition"],
      [navigator.geolocation, "watchPosition"],
      [navigator.clipboard, "readText"],
      [navigator.clipboard, "writeText"],
    ]) {
      if (!owner || typeof owner[method] !== "function") continue;
      try {
        const original = owner[method].bind(owner);
        Object.defineProperty(owner, method, {
          configurable: true,
          value(...args) {
            window.__deviceProfileSensitiveApiCalls.push(method);
            return original(...args);
          },
        });
      } catch {
        // A non-configurable browser API remains unused by the profiler.
      }
    }
  });

  await page.goto(origin, { waitUntil: "domcontentloaded" });
  const result = await page.evaluate(async () => {
    const {
      readBrowserDeviceCapabilitySnapshot,
      createEntityCoreDeviceCapabilityProfiler,
      ENTITY_CORE_DEVICE_CAPABILITY_PROFILE_SCHEMA,
    } = await import("/device-capability-profile.mjs");

    const snapshot = await readBrowserDeviceCapabilitySnapshot({
      applicationVersion: "ci-browser",
    });
    const profiler = createEntityCoreDeviceCapabilityProfiler({
      readSnapshot: () => snapshot,
      clock: () => new Date(),
    });
    const profile = await profiler.capture();

    const throwingNavigator = Object.defineProperties({}, {
      storage: { get() { throw new Error("storage getter blocked"); } },
      connection: { get() { throw new Error("connection getter blocked"); } },
      gpu: { get() { throw new Error("GPU getter blocked"); } },
      hardwareConcurrency: { get() { throw new Error("CPU getter blocked"); } },
      deviceMemory: { get() { throw new Error("memory getter blocked"); } },
      onLine: { get() { throw new Error("network getter blocked"); } },
      serviceWorker: { get() { throw new Error("service-worker getter blocked"); } },
      indexedDB: { get() { throw new Error("IndexedDB getter blocked"); } },
    });
    const throwingSnapshot = await readBrowserDeviceCapabilitySnapshot({
      navigatorObject: throwingNavigator,
      applicationVersion: "ci-throwing-api",
    });
    const throwingProfiler = createEntityCoreDeviceCapabilityProfiler({
      readSnapshot: () => throwingSnapshot,
      clock: () => new Date("2026-12-25T00:00:00.000Z"),
    });
    const throwingProfile = await throwingProfiler.capture();

    const inaccurateSnapshot = await readBrowserDeviceCapabilitySnapshot({
      navigatorObject: {
        storage: { estimate: async () => ({ quota: -1, usage: "not-a-number" }) },
        connection: { effectiveType: "wifi-7", saveData: "false" },
        gpu: { requestAdapter: async () => null },
        hardwareConcurrency: -2,
        deviceMemory: Infinity,
        onLine: "online",
        serviceWorker: false,
        indexedDB: false,
      },
      applicationVersion: "ci-inaccurate-api",
    });
    const inaccurateProfiler = createEntityCoreDeviceCapabilityProfiler({
      readSnapshot: () => inaccurateSnapshot,
      clock: () => new Date("2026-12-25T00:00:01.000Z"),
    });
    const inaccurateProfile = await inaccurateProfiler.capture();

    const indeterminateSnapshot = await readBrowserDeviceCapabilitySnapshot({
      navigatorObject: { indexedDB: undefined },
      globalObject: Object.defineProperties({
        Worker: function Worker() {},
        crypto: { subtle: {} },
        WebAssembly: null,
      }, {
        indexedDB: { get() { throw new Error("global IndexedDB getter blocked"); } },
      }),
      applicationVersion: "ci-indeterminate-global-api",
    });
    const indeterminateProfiler = createEntityCoreDeviceCapabilityProfiler({
      readSnapshot: () => indeterminateSnapshot,
      clock: () => new Date("2026-12-25T00:00:02.000Z"),
    });
    const indeterminateProfile = await indeterminateProfiler.capture();

    const indexedDbFallbackSnapshot = await readBrowserDeviceCapabilitySnapshot({
      navigatorObject: { indexedDB: null },
      globalObject: { indexedDB: {} },
      applicationVersion: "ci-indexeddb-global-fallback",
    });
    const indexedDbFallbackProfiler = createEntityCoreDeviceCapabilityProfiler({
      readSnapshot: () => indexedDbFallbackSnapshot,
      clock: () => new Date("2026-12-25T00:00:03.000Z"),
    });
    const indexedDbFallbackProfile = await indexedDbFallbackProfiler.capture();

    return {
      profile,
      throwingProfile,
      inaccurateProfile,
      indeterminateProfile,
      indexedDbFallbackProfile,
      permissionQueries: window.__deviceProfilePermissionQueries,
      sensitiveApiCalls: window.__deviceProfileSensitiveApiCalls,
      expectedSchema: ENTITY_CORE_DEVICE_CAPABILITY_PROFILE_SCHEMA,
      storageEstimateAvailable: Boolean(navigator.storage && typeof navigator.storage.estimate === "function"),
    };
  });

  const profile = result.profile;
  assert.equal(profile.schema, "entity-core.device-capability-profile.v1");
  assert.equal(result.expectedSchema, profile.schema);
  assert.equal(profile.runtime.applicationVersion.value, "ci-browser");
  assert.equal(profile.runtime.runtimeName.value, "browser");
  assert.ok(Number.isFinite(Date.parse(profile.capturedAt)));

  const observations = [
    profile.runtime.applicationVersion,
    profile.runtime.runtimeName,
    profile.runtime.runtimeVersion,
    ...Object.values(profile.capabilities.browserFeatures),
    ...Object.values(profile.capabilities.permissions),
    ...Object.values(profile.resources),
    ...Object.values(profile.network),
    ...Object.values(profile.runtimeHealth),
  ];
  assert.ok(observations.length > 20);
  assert.ok(observations.every((item) => item.measuredAt === profile.capturedAt),
    "All observations must carry the same capture time.");
  assert.ok(observations.every((item) => typeof item.source === "string" && item.source.length > 0));
  assert.ok(observations.every((item) => ["observed", "approximate", "unknown"].includes(item.confidence)));

  for (const feature of ["webworkers", "indexeddb", "webcrypto", "wasm"]) {
    assert.equal(profile.capabilities.browserFeatures[feature].value, true,
      "Chromium QA must observe the supported " + feature + " browser feature.");
  }
  assert.equal(typeof profile.capabilities.browserFeatures.webgpu.value, "boolean",
    "WebGPU API presence is a boolean feature observation, not proof of a working adapter.");

  const cpu = profile.resources.hardwareConcurrency;
  assert.ok(cpu.value === null || (Number.isInteger(cpu.value) && cpu.value >= 1));
  if (cpu.value === null) assert.equal(cpu.confidence, "unknown");

  for (const permission of Object.values(profile.capabilities.permissions)) {
    assert.equal(permission.value, null,
      "The profiler must not infer permission state without an explicit permission observation.");
    assert.equal(permission.confidence, "unknown");
  }
  assert.equal(result.permissionQueries, 0,
    "Device profiling must not query or prompt for user permissions.");
  assert.deepEqual(result.sensitiveApiCalls, [],
    "Device profiling must not read geolocation or clipboard contents.");

  assert.equal(profile.resources.gpu.value, null,
    "A WebGPU API surface alone must not be promoted to an available physical GPU.");
  assert.equal(profile.resources.gpu.confidence, "unknown");
  assert.equal(profile.runtimeHealth.status.value, null,
    "Browser feature availability must not be presented as runtime-health proof.");
  assert.equal(profile.runtimeHealth.status.confidence, "unknown");

  if (!result.storageEstimateAvailable) {
    assert.equal(profile.resources.storageQuotaBytes.value, null);
    assert.equal(profile.resources.storageUsageBytes.value, null);
  }
  const throwingProfile = result.throwingProfile;
  assert.equal(throwingProfile.runtime.applicationVersion.value, "ci-throwing-api");
  assert.equal(throwingProfile.capabilities.browserFeatures.webgpu.value, null,
    "A throwing WebGPU getter must stay unknown, not crash the capture or imply no hardware.");
  assert.equal(throwingProfile.resources.hardwareConcurrency.value, null);
  assert.equal(throwingProfile.resources.approximateDeviceMemoryGiB.value, null);
  assert.equal(throwingProfile.resources.storageQuotaBytes.value, null);
  assert.equal(throwingProfile.resources.storageUsageBytes.value, null);
  assert.equal(throwingProfile.network.online.value, null);
  assert.equal(throwingProfile.network.effectiveType.value, null);
  assert.equal(throwingProfile.capabilities.browserFeatures.webworkers.value, true,
    "An unrelated supported API must remain observable when other getters fail.");
  assert.equal(throwingProfile.capabilities.browserFeatures.wasm.value, true);

  const inaccurateProfile = result.inaccurateProfile;
  assert.equal(inaccurateProfile.capabilities.browserFeatures.webgpu.value, true,
    "WebGPU API presence must not be confused with a successful GPU adapter.");
  assert.equal(inaccurateProfile.resources.gpu.value, null);
  assert.equal(inaccurateProfile.resources.hardwareConcurrency.value, null,
    "Out-of-range processor counts must remain unknown.");
  assert.equal(inaccurateProfile.resources.approximateDeviceMemoryGiB.value, null,
    "Non-finite memory estimates must remain unknown.");
  assert.equal(inaccurateProfile.resources.storageQuotaBytes.value, null,
    "Negative storage quotas must remain unknown.");
  assert.equal(inaccurateProfile.resources.storageUsageBytes.value, null,
    "Non-numeric storage usage must remain unknown.");
  assert.equal(inaccurateProfile.network.online.value, null,
    "Non-boolean network observations must remain unknown.");
  assert.equal(inaccurateProfile.network.effectiveType.value, null,
    "Unrecognized network categories must remain unknown.");
  assert.equal(inaccurateProfile.network.saveData.value, null);

  const indeterminateProfile = result.indeterminateProfile;
  assert.equal(indeterminateProfile.capabilities.browserFeatures.indexeddb.value, null,
    "A readable-but-absent navigator property plus a throwing global getter must remain unknown.");
  assert.equal(indeterminateProfile.capabilities.browserFeatures.indexeddb.confidence, "unknown");
  assert.equal(indeterminateProfile.capabilities.browserFeatures.wasm.value, false,
    "A null WebAssembly namespace must not be reported as an available API.");
  assert.equal(result.indexedDbFallbackProfile.capabilities.browserFeatures.indexeddb.value, true,
    "A null navigator IndexedDB value must fall back to a readable global IndexedDB API.");

  const serialized = JSON.stringify(profile);
  for (const forbidden of ["userAgent", "deviceId", "serialNumber", "screenWidth", "screenHeight", "platformVersion"]) {
    assert.equal(serialized.includes(forbidden), false,
      "The profile must not collect invasive fingerprinting field: " + forbidden);
  }

  console.log("PASS: real Chromium browser capability capture → typed observations and measurement times → unsupported measurements remain unknown → no permission queries, geolocation or clipboard reads → no device identifier/fingerprint fields. This is CI-browser evidence, not owner-device qualification.");
  await context.close();
} finally {
  await browser.close();
  await new Promise((resolve) => server.close(resolve));
}
