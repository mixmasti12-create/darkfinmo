import type { BrowserModelLoaderAttestation } from "./browser-agent-os/model-artifact-identity.mjs";

export const DEFAULT_SHARED_BROWSER_MODEL_ID = "Llama-3.2-1B-Instruct-q4f16_1-MLC";
export const COMPATIBLE_SHARED_BROWSER_MODEL_ID = "SmolLM2-360M-Instruct-q4f32_1-MLC";

export interface BrowserModelCatalogEntry {
  modelId: string;
  label: string;
  family: string;
  parameterSize: string;
  quantizationLevel: string;
  estimatedVramMb: number;
  requiredFeatures: string[];
}

export const BROWSER_MODEL_CATALOG: readonly BrowserModelCatalogEntry[] = Object.freeze([
  {
    modelId: "Llama-3.2-1B-Instruct-q4f16_1-MLC",
    label: "Llama 3.2 1B · recommended reasoning",
    family: "Llama 3.2",
    parameterSize: "1B",
    quantizationLevel: "q4f16_1",
    estimatedVramMb: 879,
    requiredFeatures: [],
  },
  {
    modelId: "Llama-3.2-1B-Instruct-q4f32_1-MLC",
    label: "Llama 3.2 1B · compatible precision",
    family: "Llama 3.2",
    parameterSize: "1B",
    quantizationLevel: "q4f32_1",
    estimatedVramMb: 1129,
    requiredFeatures: [],
  },
  {
    modelId: "SmolLM2-360M-Instruct-q4f16_1-MLC",
    label: "SmolLM2 360M · compact shader-f16",
    family: "SmolLM2",
    parameterSize: "360M",
    quantizationLevel: "q4f16_1",
    estimatedVramMb: 376,
    requiredFeatures: ["shader-f16"],
  },
  {
    modelId: "SmolLM2-360M-Instruct-q4f32_1-MLC",
    label: "SmolLM2 360M · compact compatibility",
    family: "SmolLM2",
    parameterSize: "360M",
    quantizationLevel: "q4f32_1",
    estimatedVramMb: 580,
    requiredFeatures: [],
  },
]);

export const BROWSER_MODEL_IDS: readonly string[] = Object.freeze(
  BROWSER_MODEL_CATALOG.map((model) => model.modelId),
);

export function getBrowserModelCatalogEntry(modelId: string): BrowserModelCatalogEntry | null {
  return BROWSER_MODEL_CATALOG.find((model) => model.modelId === modelId) ?? null;
}

export interface BrowserModelKernelStatus {
  loaded: boolean;
  loading: boolean;
  modelId: string | null;
  modelAttestation: BrowserModelLoaderAttestation | null;
  progress: number | null;
  message: string;
  lastError: string | null;
  requestCount: number;
  entityCoreCalls: number;
  agentOsCalls: number;
  lastInferenceAt: string | null;
}

type Listener = (status: BrowserModelKernelStatus) => void;

function initialStatus(): BrowserModelKernelStatus {
  return {
    loaded: false,
    loading: false,
    modelId: null,
    modelAttestation: null,
    progress: null,
    message: "No browser model is loaded.",
    lastError: null,
    requestCount: 0,
    entityCoreCalls: 0,
    agentOsCalls: 0,
    lastInferenceAt: null,
  };
}

let currentStatus = initialStatus();
const listeners = new Set<Listener>();

export function getBrowserModelKernelStatus(): BrowserModelKernelStatus {
  return { ...currentStatus };
}

export function subscribeBrowserModelKernelStatus(listener: Listener): () => void {
  listeners.add(listener);
  try {
    listener(getBrowserModelKernelStatus());
  } catch {
    // Observers cannot interrupt the shared model kernel.
  }
  return () => listeners.delete(listener);
}

export function publishBrowserModelKernelStatus(status: BrowserModelKernelStatus): void {
  currentStatus = { ...status };
  const snapshot = getBrowserModelKernelStatus();
  for (const listener of listeners) {
    try {
      listener(snapshot);
    } catch {
      // Observers cannot interrupt the shared model kernel.
    }
  }
}
