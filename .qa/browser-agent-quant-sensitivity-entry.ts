import { BrowserAgentOSClient } from "../src/browser-agent-os/client";
import { runBrowserAgentTask } from "../src/browser-agent-os/execution-runtime";
import { getBrowserModelIntegrityFiles } from "../src/browser-model-artifact-manifest";
import { createBrowserModelLoaderAttestation } from "../src/browser-agent-os/model-artifact-identity.mjs";
import { publishBrowserModelKernelStatus } from "../src/browser-model-kernel-status";

declare global {
  interface Window {
    __darkfinmoBrowserQuantSensitivity?: {
      BrowserAgentOSClient: typeof BrowserAgentOSClient;
      runBrowserAgentTask: typeof runBrowserAgentTask;
      activateSyntheticKernelAttestation: (modelId: string) => Promise<void>;
    };
  }
}


/** Test-only fixture: active kernel state, without asserting weight-byte verification. */
async function activateSyntheticKernelAttestation(modelId: string): Promise<void> {
  const verifiedFiles = getBrowserModelIntegrityFiles(modelId).map((file) => ({
    ...file,
    actualGitBlobSha1: file.algorithm === "git-sha1" ? file.expected : null,
    actualSha256: file.algorithm === "sha256" ? file.expected : null,
  }));
  const modelAttestation = await createBrowserModelLoaderAttestation(
    modelId,
    verifiedFiles,
    "2026-12-28T00:00:00.000Z",
  );
  publishBrowserModelKernelStatus({
    loaded: true,
    loading: false,
    modelId,
    modelAttestation,
    progress: 1,
    message: "Synthetic active-kernel state for the Quant sensitivity reload acceptance test.",
    lastError: null,
    requestCount: 0,
    entityCoreCalls: 0,
    agentOsCalls: 0,
    lastInferenceAt: null,
  });
}

window.__darkfinmoBrowserQuantSensitivity = {
  activateSyntheticKernelAttestation,
  BrowserAgentOSClient,
  runBrowserAgentTask,
};
