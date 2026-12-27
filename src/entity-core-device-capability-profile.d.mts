export type DeviceCapabilityConfidence = "observed" | "approximate" | "unknown";
export type DeviceCapabilityObservation<T> = Readonly<{
  value: T | null;
  source: string;
  measuredAt: string;
  confidence: DeviceCapabilityConfidence;
}>;
export type EntityCoreDeviceCapabilityProfile = Readonly<{
  schema: "entity-core.device-capability-profile.v1";
  capturedAt: string;
  runtime: Readonly<{
    applicationVersion: DeviceCapabilityObservation<string>;
    runtimeName: DeviceCapabilityObservation<string>;
    runtimeVersion: DeviceCapabilityObservation<string>;
  }>;
  capabilities: Readonly<{
    registered: readonly string[];
    browserFeatures: Readonly<Record<"webgpu" | "webworkers" | "indexeddb" | "webcrypto" | "serviceworker" | "wasm", DeviceCapabilityObservation<boolean>>>;
    permissions: Readonly<Record<"camera" | "microphone" | "geolocation" | "notifications" | "clipboard-read" | "clipboard-write", DeviceCapabilityObservation<"granted" | "denied" | "prompt" | "unknown">>>;
  }>;
  resources: Readonly<{
    hardwareConcurrency: DeviceCapabilityObservation<number>;
    approximateDeviceMemoryGiB: DeviceCapabilityObservation<number>;
    storageQuotaBytes: DeviceCapabilityObservation<number>;
    storageUsageBytes: DeviceCapabilityObservation<number>;
    gpu: DeviceCapabilityObservation<"available" | "unavailable">;
  }>;
  network: Readonly<{
    online: DeviceCapabilityObservation<boolean>;
    effectiveType: DeviceCapabilityObservation<"slow-2g" | "2g" | "3g" | "4g">;
    saveData: DeviceCapabilityObservation<boolean>;
  }>;
  runtimeHealth: Readonly<{
    status: DeviceCapabilityObservation<"healthy" | "degraded" | "unavailable">;
    probeDurationMs: DeviceCapabilityObservation<number>;
    sampleCount: DeviceCapabilityObservation<number>;
  }>;
}>;
export function readBrowserDeviceCapabilitySnapshot(options?: {
  navigatorObject?: Navigator | Record<string, unknown>;
  globalObject?: typeof globalThis | Record<string, unknown>;
  applicationVersion?: string | null;
}): Promise<Record<string, unknown>>;
export function createEntityCoreDeviceCapabilityProfiler(options: {
  readSnapshot: () => Promise<Record<string, unknown>> | Record<string, unknown>;
  clock?: () => Date | string | number;
}): Readonly<{
  schema: "entity-core.device-capability-profile.v1";
  capture: () => Promise<EntityCoreDeviceCapabilityProfile>;
}>;
export const ENTITY_CORE_DEVICE_CAPABILITY_PROFILE_SCHEMA: "entity-core.device-capability-profile.v1";
