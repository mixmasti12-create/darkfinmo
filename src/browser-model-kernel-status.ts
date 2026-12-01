export const DEFAULT_SHARED_BROWSER_MODEL_ID = "SmolLM2-360M-Instruct-q4f16_1-MLC";

export interface BrowserModelKernelStatus {
  loaded: boolean;
  loading: boolean;
  modelId: string | null;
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
