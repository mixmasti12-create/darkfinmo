export type WebGpuReadiness =
  | "not-supported"
  | "adapter-unavailable"
  | "device-unavailable"
  | "available"
  | "check-failed";

export interface LocalAiCapabilities {
  checkedAt: string;
  secureContext: boolean;
  workerSupport: boolean;
  wasmSupport: boolean;
  webGpuReadiness: WebGpuReadiness;
  webGpuShaderF16Support: boolean | null;
  indexedDbSupport: boolean;
  cacheStorageSupport: boolean;
  connection: "online" | "offline" | "unknown";
  storageQuotaBytes: number | null;
  storageUsageBytes: number | null;
  storageEstimateAvailable: boolean;
}

interface LocalGpuDevice {
  destroy?: () => void;
}

interface LocalGpuAdapter {
  features?: { has: (feature: string) => boolean };
  requestDevice: () => Promise<LocalGpuDevice>;
}

interface LocalGpu {
  requestAdapter: (options?: { powerPreference?: "low-power" | "high-performance" }) => Promise<LocalGpuAdapter | null>;
}

interface StorageEstimate {
  quota?: number;
  usage?: number;
}

export interface LocalAiEnvironment {
  secureContext: boolean;
  workerSupport: boolean;
  wasmSupport: boolean;
  indexedDbSupport: boolean;
  cacheStorageSupport: boolean;
  connection: "online" | "offline" | "unknown";
  gpu?: LocalGpu;
  estimateStorage?: () => Promise<StorageEstimate>;
  now?: () => Date;
}

function browserEnvironment(): LocalAiEnvironment {
  const browserNavigator = typeof navigator !== "undefined" ? navigator : undefined;
  const gpu = (browserNavigator as (Navigator & { gpu?: LocalGpu }) | undefined)?.gpu;
  const storage = browserNavigator?.storage;

  return {
    secureContext: typeof isSecureContext !== "undefined" && isSecureContext,
    workerSupport: typeof Worker !== "undefined",
    wasmSupport: typeof WebAssembly !== "undefined"
      && WebAssembly.validate(new Uint8Array([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00])),
    indexedDbSupport: typeof indexedDB !== "undefined",
    cacheStorageSupport: typeof caches !== "undefined",
    connection: typeof browserNavigator?.onLine === "boolean"
      ? browserNavigator.onLine ? "online" : "offline"
      : "unknown",
    gpu,
    estimateStorage: storage?.estimate ? () => storage.estimate() : undefined,
  };
}

function finiteNonNegative(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
}

/**
 * Inspect browser APIs that may support optional on-device inference.
 * This does not download a model, upload user data, or run model inference.
 * WebGPU probing is deliberately performed only when the caller invokes this function.
 */
export async function inspectLocalAiCapabilities(
  environment: LocalAiEnvironment = browserEnvironment(),
): Promise<LocalAiCapabilities> {
  let webGpuReadiness: WebGpuReadiness = "not-supported";
  let webGpuShaderF16Support: boolean | null = null;

  if (environment.gpu) {
    try {
      const adapter = await environment.gpu.requestAdapter({ powerPreference: "low-power" });
      if (!adapter) {
        webGpuReadiness = "adapter-unavailable";
      } else {
        webGpuShaderF16Support = adapter.features?.has("shader-f16") === true;
        try {
          const device = await adapter.requestDevice();
          device.destroy?.();
          webGpuReadiness = "available";
        } catch {
          webGpuReadiness = "device-unavailable";
        }
      }
    } catch {
      webGpuReadiness = "check-failed";
    }
  }

  let storageQuotaBytes: number | null = null;
  let storageUsageBytes: number | null = null;
  let storageEstimateAvailable = false;
  if (environment.estimateStorage) {
    try {
      const estimate = await environment.estimateStorage();
      storageQuotaBytes = finiteNonNegative(estimate.quota);
      storageUsageBytes = finiteNonNegative(estimate.usage);
      storageEstimateAvailable = storageQuotaBytes !== null || storageUsageBytes !== null;
    } catch {
      storageEstimateAvailable = false;
    }
  }

  return {
    checkedAt: (environment.now ?? (() => new Date()))().toISOString(),
    secureContext: environment.secureContext,
    workerSupport: environment.workerSupport,
    wasmSupport: environment.wasmSupport,
    webGpuReadiness,
    webGpuShaderF16Support,
    indexedDbSupport: environment.indexedDbSupport,
    cacheStorageSupport: environment.cacheStorageSupport,
    connection: environment.connection,
    storageQuotaBytes,
    storageUsageBytes,
    storageEstimateAvailable,
  };
}

export function formatStorageBytes(value: number | null): string {
  if (value === null || !Number.isFinite(value) || value < 0) return "Not reported";
  if (value < 1024) return value + " B";
  const units = ["KiB", "MiB", "GiB", "TiB"];
  let scaled = value;
  let unitIndex = -1;
  do {
    scaled /= 1024;
    unitIndex += 1;
  } while (scaled >= 1024 && unitIndex < units.length - 1);
  return scaled.toFixed(1) + " " + units[unitIndex];
}
