import {
  BROWSER_MODEL_ARTIFACT_PINS,
  getBrowserModelIntegrityFiles,
} from "./browser-model-artifact-manifest.ts";

export const ENTITY_CORE_BROWSER_MODEL_PREFLIGHT_SCHEMA = "entity-core.browser-model-preflight.v1";
export const BROWSER_MODEL_PREFLIGHT_POLICY = Object.freeze({
  largeDownloadThresholdBytes: 100 * 1024 * 1024,
  minimumStorageReserveBytes: 512 * 1024 * 1024,
  minimumStorageReserveFraction: 0.2,
});

/**
 * Resource metadata is derived from the exact WebLLM 0.2.89 prebuiltAppConfig
 * and each model's pinned mlc-chat-config.json. WebLLM overrides all four
 * active model variants to a 4096-token runtime context.
 *
 * KV-cache values are scenarios, not measurements: 16-bit and 32-bit cache
 * element sizes are shown separately because the runtime does not expose the
 * actual KV-cache precision/allocator footprint through a supported browser API.
 */
const WEBLLM_0289_PROFILES = Object.freeze({
  "Llama-3.2-1B-Instruct-q4f16_1-MLC": Object.freeze({
    packageVersion: "0.2.89",
    runtimeContextWindowTokens: 4096,
    hiddenLayers: 16,
    keyValueHeads: 8,
    headDimension: 64,
    estimatedVramRequiredMb: 879.04,
  }),
  "Llama-3.2-1B-Instruct-q4f32_1-MLC": Object.freeze({
    packageVersion: "0.2.89",
    runtimeContextWindowTokens: 4096,
    hiddenLayers: 16,
    keyValueHeads: 8,
    headDimension: 64,
    estimatedVramRequiredMb: 1128.82,
  }),
  "SmolLM2-360M-Instruct-q4f16_1-MLC": Object.freeze({
    packageVersion: "0.2.89",
    runtimeContextWindowTokens: 4096,
    hiddenLayers: 32,
    keyValueHeads: 5,
    headDimension: 64,
    estimatedVramRequiredMb: 376.06,
  }),
  "SmolLM2-360M-Instruct-q4f32_1-MLC": Object.freeze({
    packageVersion: "0.2.89",
    runtimeContextWindowTokens: 4096,
    hiddenLayers: 32,
    keyValueHeads: 5,
    headDimension: 64,
    estimatedVramRequiredMb: 579.61,
  }),
});

function safeByteCount(value, field) {
  if (value === null || value === undefined) return null;
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new TypeError(field + " must be a non-negative safe integer or null.");
  }
  return value;
}

function sumExactArtifactBytes(files) {
  if (!Array.isArray(files) || files.length === 0) {
    return { exact: false, bytes: null, unknownPaths: [] };
  }
  const unknownPaths = files.filter((file) => file.size === null)
    .map((file) => file.path);
  if (unknownPaths.length) {
    return { exact: false, bytes: null, unknownPaths };
  }
  let total = 0;
  for (const file of files) {
    if (!Number.isSafeInteger(file.size) || file.size < 0) {
      return { exact: false, bytes: null, unknownPaths: [file.path] };
    }
    total += file.size;
    if (!Number.isSafeInteger(total)) {
      return { exact: false, bytes: null, unknownPaths: ["artifact-total-overflow"] };
    }
  }
  return { exact: true, bytes: total, unknownPaths: [] };
}

function estimateKvCache(profile, contextTokens, bytesPerElement, batchSize = 1) {
  // K and V tensors: 2 × layers × KV heads × head dimension × context × bytes.
  const bytes = 2
    * profile.hiddenLayers
    * profile.keyValueHeads
    * profile.headDimension
    * contextTokens
    * bytesPerElement
    * batchSize;
  return Number.isSafeInteger(bytes) ? bytes : null;
}

/**
 * Pure, advisory-only preflight. It never downloads assets, requests
 * permissions, opens Cache/IndexedDB, assigns a model, or calls a provider.
 *
 * storageQuotaBytes/storageUsageBytes should come from
 * navigator.storage.estimate(). These are origin-storage observations, not
 * GPU-memory measurements. Existing cache entries are not deducted: the
 * download estimate assumes a fresh complete artifact set for safety.
 */
export function createBrowserModelPreflight(input = {}) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new TypeError("Browser Model Centre preflight requires a structured input.");
  }
  const modelId = typeof input.modelId === "string" ? input.modelId.trim() : "";
  if (!modelId) throw new TypeError("A pinned browser model ID is required.");

  const pin = BROWSER_MODEL_ARTIFACT_PINS[modelId];
  const profile = WEBLLM_0289_PROFILES[modelId];
  if (!pin || !profile) throw new Error("No reviewed ECAI-2 resource profile exists for model " + modelId + ".");
  if (pin.webLlmPackageVersion !== profile.packageVersion) {
    throw new Error("Model preflight metadata does not match the pinned WebLLM package version.");
  }

  const files = getBrowserModelIntegrityFiles(modelId);
  const artifactBytes = sumExactArtifactBytes(files);
  const contextTokens = input.requestedContextTokens === undefined
    ? profile.runtimeContextWindowTokens
    : input.requestedContextTokens;
  if (!Number.isSafeInteger(contextTokens)
    || contextTokens < 1
    || contextTokens > profile.runtimeContextWindowTokens) {
    throw new RangeError("Requested context must be a whole number from 1 through "
      + profile.runtimeContextWindowTokens + " tokens for this pinned runtime model.");
  }

  const quotaBytes = safeByteCount(input.storageQuotaBytes, "Storage quota");
  const usageBytes = safeByteCount(input.storageUsageBytes, "Storage usage");
  if (quotaBytes !== null && usageBytes !== null && usageBytes > quotaBytes) {
    throw new RangeError("Storage usage cannot exceed the reported storage quota.");
  }
  let availableStorageBytes = null;
  let storageReserveBytes = null;
  let requiredStorageBytes = null;
  let storageStatus = "unknown";
  if (quotaBytes !== null && usageBytes !== null) {
    availableStorageBytes = quotaBytes - usageBytes;
    storageReserveBytes = Math.max(
      BROWSER_MODEL_PREFLIGHT_POLICY.minimumStorageReserveBytes,
      Math.ceil(quotaBytes * BROWSER_MODEL_PREFLIGHT_POLICY.minimumStorageReserveFraction),
    );
    if (artifactBytes.exact) {
      requiredStorageBytes = artifactBytes.bytes + storageReserveBytes;
      storageStatus = availableStorageBytes >= requiredStorageBytes ? "sufficient" : "insufficient";
    } else {
      storageStatus = "manifest_incomplete";
    }
  }

  const requiresOwnerConsent = !artifactBytes.exact
    || artifactBytes.bytes > BROWSER_MODEL_PREFLIGHT_POLICY.largeDownloadThresholdBytes;
  const ownerConsentReceived = input.ownerConsent === true;
  const kv16 = estimateKvCache(profile, contextTokens, 2, 1);
  const kv32 = estimateKvCache(profile, contextTokens, 4, 1);

  let downloadPrerequisite = "blocked_manifest_incomplete";
  if (artifactBytes.exact) {
    if (storageStatus === "unknown") downloadPrerequisite = "storage_unknown";
    else if (storageStatus === "insufficient") downloadPrerequisite = "insufficient_storage";
    else if (storageStatus !== "sufficient") downloadPrerequisite = "storage_not_qualified";
    else if (requiresOwnerConsent && !ownerConsentReceived) downloadPrerequisite = "owner_consent_required";
    else downloadPrerequisite = "storage_and_consent_satisfied";
  }

  return Object.freeze({
    schema: ENTITY_CORE_BROWSER_MODEL_PREFLIGHT_SCHEMA,
    modelId,
    modelRevision: pin.modelRevision,
    modelLibraryRevision: pin.modelLibraryRepositoryRevision,
    webLlmPackageVersion: pin.webLlmPackageVersion,
    runtimeProfileSource: "WebLLM prebuiltAppConfig v0.2.89 plus the model's pinned mlc-chat-config.json",
    artifacts: Object.freeze({
      exactByteCount: artifactBytes.bytes,
      byteCountStatus: artifactBytes.exact ? "exact_from_pinned_manifest" : "incomplete",
      unknownSizePaths: Object.freeze([...artifactBytes.unknownPaths]),
      fileCount: files.length,
      files: Object.freeze(files.map((file) => Object.freeze({
        path: file.path,
        cacheName: file.cacheName,
        sizeBytes: file.size,
        sizeStatus: file.size === null ? "unknown" : "pinned_exact",
      }))),
      cacheReuseCredited: false,
      note: "Uses the full pinned artifact set as a fresh-download upper bound; existing Cache API entries are not credited.",
    }),
    storage: Object.freeze({
      quotaBytes,
      usageBytes,
      availableBytes: availableStorageBytes,
      reserveBytes: storageReserveBytes,
      requiredBytes: requiredStorageBytes,
      status: storageStatus,
      source: "navigator.storage.estimate",
      confidence: "approximate_browser_origin_storage",
      note: "Origin storage quota is not device RAM or GPU memory.",
    }),
    runtimeMemory: Object.freeze({
      estimatedModelVramRequiredMb: profile.estimatedVramRequiredMb,
      availableGpuMemoryBytes: null,
      gpuHeadroomBytes: null,
      status: "unknown_not_exposed_by_supported_browser_api",
      runtimeOverheadBytes: null,
      runtimeOverheadStatus: "unknown",
      note: "The model VRAM figure is WebLLM's prebuilt estimate. This browser cannot report live free GPU memory or the runtime's allocator/workspace overhead; no headroom is inferred.",
    }),
    kvCache: Object.freeze({
      requestedContextTokens: contextTokens,
      runtimeContextWindowTokens: profile.runtimeContextWindowTokens,
      assumedBatchSize: 1,
      architecture: Object.freeze({
        hiddenLayers: profile.hiddenLayers,
        keyValueHeads: profile.keyValueHeads,
        headDimension: profile.headDimension,
      }),
      formula: "2 × layers × KV heads × head dimension × context tokens × bytes per element × batch size",
      scenarios: Object.freeze([
        Object.freeze({ scenario: "fp16_equivalent", bytesPerElement: 2, estimatedBytes: kv16 }),
        Object.freeze({ scenario: "fp32_equivalent", bytesPerElement: 4, estimatedBytes: kv32 }),
      ]),
      status: "scenario_estimate_not_runtime_measurement",
      note: "KV-cache tensor scenarios exclude allocator padding, fragmentation, scratch buffers, kernels and concurrent workloads. Runtime cache dtype is not measured here.",
    }),
    download: Object.freeze({
      requiresOwnerConsent,
      ownerConsentReceived,
      prerequisite: downloadPrerequisite,
      authorizationGranted: false,
      downloadStarted: false,
      note: "This function does not grant execution authority. The explicit owner action and a separately qualified device-load path remain required.",
    }),
    assignment: Object.freeze({
      automaticAssignmentPerformed: false,
      modelSelectionChanged: false,
      paidFallbackUsed: false,
    }),
    readiness: Object.freeze({
      status: downloadPrerequisite === "insufficient_storage"
        ? "blocked_insufficient_storage"
        : downloadPrerequisite === "storage_unknown" || downloadPrerequisite === "storage_not_qualified"
          ? "inconclusive_storage"
          : downloadPrerequisite === "owner_consent_required"
            ? "awaiting_owner_consent"
            : downloadPrerequisite === "storage_and_consent_satisfied"
              ? "manual_device_validation_required"
              : "blocked_incomplete_artifact_manifest",
      modelLoadQualified: false,
      reason: "Storage and consent checks are advisory prerequisites only; GPU headroom and runtime overhead remain unmeasured.",
    }),
  });
}
