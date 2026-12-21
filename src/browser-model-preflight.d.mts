export interface BrowserModelPreflightInput {
  modelId: string;
  storageQuotaBytes?: number | null;
  storageUsageBytes?: number | null;
  requestedContextTokens?: number;
  ownerConsent?: boolean;
}

export interface BrowserModelPreflightFile {
  readonly path: string;
  readonly cacheName: string;
  readonly sizeBytes: number | null;
  readonly sizeStatus: "unknown" | "pinned_exact";
}

export interface BrowserModelPreflight {
  readonly schema: "entity-core.browser-model-preflight.v1";
  readonly modelId: string;
  readonly modelRevision: string;
  readonly modelLibraryRevision: string;
  readonly webLlmPackageVersion: "0.2.89";
  readonly runtimeProfileSource: string;
  readonly artifacts: {
    readonly exactByteCount: number | null;
    readonly byteCountStatus: "exact_from_pinned_manifest" | "incomplete";
    readonly unknownSizePaths: readonly string[];
    readonly fileCount: number;
    readonly files: readonly BrowserModelPreflightFile[];
    readonly cacheReuseCredited: false;
    readonly note: string;
  };
  readonly storage: {
    readonly quotaBytes: number | null;
    readonly usageBytes: number | null;
    readonly availableBytes: number | null;
    readonly reserveBytes: number | null;
    readonly requiredBytes: number | null;
    readonly status: "unknown" | "sufficient" | "insufficient" | "manifest_incomplete";
    readonly source: "navigator.storage.estimate";
    readonly confidence: "approximate_browser_origin_storage";
    readonly note: string;
  };
  readonly runtimeMemory: {
    readonly estimatedModelVramRequiredMb: number;
    readonly availableGpuMemoryBytes: null;
    readonly gpuHeadroomBytes: null;
    readonly status: "unknown_not_exposed_by_supported_browser_api";
    readonly runtimeOverheadBytes: null;
    readonly runtimeOverheadStatus: "unknown";
    readonly note: string;
  };
  readonly kvCache: {
    readonly requestedContextTokens: number;
    readonly runtimeContextWindowTokens: 4096;
    readonly assumedBatchSize: 1;
    readonly architecture: {
      readonly hiddenLayers: number;
      readonly keyValueHeads: number;
      readonly headDimension: number;
    };
    readonly formula: string;
    readonly scenarios: readonly [
      { readonly scenario: "fp16_equivalent"; readonly bytesPerElement: 2; readonly estimatedBytes: number | null },
      { readonly scenario: "fp32_equivalent"; readonly bytesPerElement: 4; readonly estimatedBytes: number | null },
    ];
    readonly status: "scenario_estimate_not_runtime_measurement";
    readonly note: string;
  };
  readonly download: {
    readonly requiresOwnerConsent: boolean;
    readonly ownerConsentReceived: boolean;
    readonly prerequisite:
      | "blocked_manifest_incomplete"
      | "storage_unknown"
      | "insufficient_storage"
      | "storage_not_qualified"
      | "owner_consent_required"
      | "storage_and_consent_satisfied";
    readonly authorizationGranted: false;
    readonly downloadStarted: false;
    readonly note: string;
  };
  readonly assignment: {
    readonly automaticAssignmentPerformed: false;
    readonly modelSelectionChanged: false;
    readonly paidFallbackUsed: false;
  };
  readonly readiness: {
    readonly status:
      | "blocked_insufficient_storage"
      | "inconclusive_storage"
      | "awaiting_owner_consent"
      | "manual_device_validation_required"
      | "blocked_incomplete_artifact_manifest";
    readonly modelLoadQualified: false;
    readonly reason: string;
  };
}

export const ENTITY_CORE_BROWSER_MODEL_PREFLIGHT_SCHEMA: "entity-core.browser-model-preflight.v1";
export const BROWSER_MODEL_PREFLIGHT_POLICY: Readonly<{
  largeDownloadThresholdBytes: number;
  minimumStorageReserveBytes: number;
  minimumStorageReserveFraction: number;
}>;

export function createBrowserModelPreflight(input: BrowserModelPreflightInput): BrowserModelPreflight;
