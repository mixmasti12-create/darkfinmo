const PROFILE_SCHEMA = "entity-core.device-capability-profile.v1";
const NETWORK_TYPES = new Set(["slow-2g", "2g", "3g", "4g"]);
const PERMISSION_STATES = new Set(["granted", "denied", "prompt", "unknown"]);
const FEATURE_KEYS = new Set(["webgpu", "webworkers", "indexeddb", "webcrypto", "serviceworker", "wasm"]);
const PERMISSION_KEYS = new Set(["camera", "microphone", "geolocation", "notifications", "clipboard-read", "clipboard-write"]);

function timestamp(clock) {
  const value = clock();
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) throw new Error("Device profile clock returned an invalid timestamp.");
  return date.toISOString();
}

function observation(value, source, measuredAt, confidence = "observed") {
  return Object.freeze({ value, source, measuredAt, confidence });
}

function unknown(source, measuredAt) {
  return observation(null, source, measuredAt, "unknown");
}

function boundedText(value, max = 100) {
  return typeof value === "string" && value.trim() && value.trim().length <= max
    ? value.trim()
    : null;
}

function finiteNumber(value, min, max) {
  return typeof value === "number" && Number.isFinite(value) && value >= min && value <= max
    ? value
    : null;
}

function booleanValue(value) {
  return typeof value === "boolean" ? value : null;
}

function readObservation(value, { source, measuredAt, validate, confidence = "observed" }) {
  const normalized = validate(value);
  if (normalized === null) return unknown(source, measuredAt);
  return observation(normalized, source, measuredAt, normalized === "unknown" ? "unknown" : confidence);
}

function normalizeMap(input, allowedKeys, allowedValues, source, measuredAt) {
  const output = {};
  for (const key of allowedKeys) {
    const value = input && typeof input === "object" && !Array.isArray(input) ? input[key] : undefined;
    output[key] = allowedValues(value)
      ? observation(value, source, measuredAt)
      : unknown(source, measuredAt);
  }
  return Object.freeze(output);
}

function normalizeSnapshot(snapshot, capturedAt) {
  const raw = snapshot && typeof snapshot === "object" && !Array.isArray(snapshot) ? snapshot : {};
  const source = boundedText(raw.source, 80) ?? "supported-environment-api";
  const runtime = raw.runtime && typeof raw.runtime === "object" ? raw.runtime : {};
  const resources = raw.resources && typeof raw.resources === "object" ? raw.resources : {};
  const network = raw.network && typeof raw.network === "object" ? raw.network : {};
  const health = raw.runtimeHealth && typeof raw.runtimeHealth === "object" ? raw.runtimeHealth : {};

  const registeredCapabilities = Array.isArray(raw.registeredCapabilities)
    ? [...new Set(raw.registeredCapabilities.filter((item) => typeof item === "string" && /^[a-z][a-z0-9._-]{0,79}$/.test(item)))].sort().slice(0, 128)
    : [];

  return Object.freeze({
    schema: PROFILE_SCHEMA,
    capturedAt,
    runtime: Object.freeze({
      applicationVersion: readObservation(runtime.applicationVersion, { source, measuredAt: capturedAt, validate: (v) => boundedText(v, 64) }),
      runtimeName: readObservation(runtime.runtimeName, { source, measuredAt: capturedAt, validate: (v) => boundedText(v, 64) }),
      runtimeVersion: readObservation(runtime.runtimeVersion, { source, measuredAt: capturedAt, validate: (v) => boundedText(v, 64) }),
    }),
    capabilities: Object.freeze({
      registered: Object.freeze(registeredCapabilities),
      browserFeatures: normalizeMap(raw.browserFeatures, FEATURE_KEYS, (v) => typeof v === "boolean", source, capturedAt),
      permissions: normalizeMap(raw.permissions, PERMISSION_KEYS, (v) => PERMISSION_STATES.has(v) && v !== "unknown", source, capturedAt),
    }),
    resources: Object.freeze({
      hardwareConcurrency: readObservation(resources.hardwareConcurrency, { source, measuredAt: capturedAt, validate: (v) => Number.isInteger(v) && v >= 1 && v <= 1024 ? v : null }),
      approximateDeviceMemoryGiB: readObservation(resources.approximateDeviceMemoryGiB, { source, measuredAt: capturedAt, validate: (v) => finiteNumber(v, 0.25, 4096), confidence: "approximate" }),
      storageQuotaBytes: readObservation(resources.storageQuotaBytes, { source, measuredAt: capturedAt, validate: (v) => Number.isSafeInteger(v) && v >= 0 ? v : null, confidence: "approximate" }),
      storageUsageBytes: readObservation(resources.storageUsageBytes, { source, measuredAt: capturedAt, validate: (v) => Number.isSafeInteger(v) && v >= 0 ? v : null, confidence: "approximate" }),
      gpu: readObservation(resources.gpu, { source, measuredAt: capturedAt, validate: (v) => ["available", "unavailable"].includes(v) ? v : null, confidence: "approximate" }),
    }),
    network: Object.freeze({
      online: readObservation(network.online, { source, measuredAt: capturedAt, validate: booleanValue }),
      effectiveType: readObservation(network.effectiveType, { source, measuredAt: capturedAt, validate: (v) => NETWORK_TYPES.has(v) ? v : null, confidence: "approximate" }),
      saveData: readObservation(network.saveData, { source, measuredAt: capturedAt, validate: booleanValue }),
    }),
    runtimeHealth: Object.freeze({
      status: readObservation(health.status, { source, measuredAt: capturedAt, validate: (v) => ["healthy", "degraded", "unavailable"].includes(v) ? v : null }),
      probeDurationMs: readObservation(health.probeDurationMs, { source, measuredAt: capturedAt, validate: (v) => finiteNumber(v, 0, 120000) }),
      sampleCount: readObservation(health.sampleCount, { source, measuredAt: capturedAt, validate: (v) => Number.isInteger(v) && v >= 0 && v <= 10000 ? v : null }),
    }),
  });
}

/**
 * Captures a privacy-minimal capability snapshot from explicitly supplied,
 * supported browser APIs. It does not read user-agent strings, device IDs,
 * screen geometry, installed applications, files, or permission grants.
 */
export async function readBrowserDeviceCapabilitySnapshot({
  navigatorObject = globalThis.navigator,
  applicationVersion = null,
} = {}) {
  const nav = navigatorObject && typeof navigatorObject === "object" ? navigatorObject : {};
  let storage = null;
  if (nav.storage && typeof nav.storage.estimate === "function") {
    try {
      const estimate = await nav.storage.estimate();
      storage = estimate && typeof estimate === "object" ? estimate : null;
    } catch {
      // A storage API failure must not erase unrelated capability observations.
    }
  }
  const connection = nav.connection && typeof nav.connection === "object" ? nav.connection : null;
  const webgpuApiAvailable = Boolean(nav.gpu && typeof nav.gpu.requestAdapter === "function");

  return {
    source: "browser-feature-detection",
    runtime: {
      applicationVersion,
      runtimeName: "browser",
      runtimeVersion: null,
    },
    registeredCapabilities: [],
    browserFeatures: {
      webgpu: webgpuApiAvailable,
      webworkers: typeof globalThis.Worker === "function",
      indexeddb: Boolean(nav.indexedDB ?? globalThis.indexedDB),
      webcrypto: Boolean(globalThis.crypto?.subtle),
      serviceworker: Boolean(nav.serviceWorker),
      wasm: typeof WebAssembly === "object",
    },
    permissions: {},
    resources: {
      hardwareConcurrency: nav.hardwareConcurrency,
      approximateDeviceMemoryGiB: nav.deviceMemory,
      storageQuotaBytes: storage?.quota,
      storageUsageBytes: storage?.usage,
      gpu: undefined,
    },
    network: {
      online: typeof nav.onLine === "boolean" ? nav.onLine : undefined,
      effectiveType: connection?.effectiveType,
      saveData: connection?.saveData,
    },
    runtimeHealth: {
      // Capability API presence is not a runtime-health measurement.
    },
  };
}

export function createEntityCoreDeviceCapabilityProfiler({ readSnapshot, clock = () => new Date() } = {}) {
  if (typeof readSnapshot !== "function") {
    throw new Error("Device capability profiling requires an explicit supported-environment snapshot reader.");
  }
  return Object.freeze({
    schema: PROFILE_SCHEMA,
    async capture() {
      const capturedAt = timestamp(clock);
      let snapshot;
      try {
        snapshot = await readSnapshot();
      } catch {
        snapshot = {};
      }
      return normalizeSnapshot(snapshot, capturedAt);
    },
  });
}

export const ENTITY_CORE_DEVICE_CAPABILITY_PROFILE_SCHEMA = PROFILE_SCHEMA;
