import { BrowserAgentOSClient } from "../src/browser-agent-os/client";
import { createBrowserAgentAutoRuntime } from "../src/browser-agent-os/auto-runtime";
import { runBrowserLearningReview } from "../src/browser-agent-os/learning-runtime";
import { getBrowserModelIntegrityFiles } from "../src/browser-model-artifact-manifest";
import { createBrowserModelLoaderAttestation } from "../src/browser-agent-os/model-artifact-identity.mjs";
import { publishBrowserModelKernelStatus } from "../src/browser-model-kernel-status";

declare global {
  interface Window {
    __darkfinmoAutoLifecycleAcceptance?: {
      BrowserAgentOSClient: typeof BrowserAgentOSClient;
      activateSyntheticKernelAttestation: (modelId: string) => Promise<void>;
      createBrowserAgentAutoRuntime: typeof createBrowserAgentAutoRuntime;
      runBrowserLearningReview: typeof runBrowserLearningReview;
    };
  }
}


/** Test-only active-kernel fixture; this does not verify downloaded weight bytes. */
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
    message: "Synthetic active-kernel state for the auto-lifecycle acceptance test.",
    lastError: null,
    requestCount: 0,
    entityCoreCalls: 0,
    agentOsCalls: 0,
    lastInferenceAt: null,
  });
}

window.__darkfinmoAutoLifecycleAcceptance = {
  activateSyntheticKernelAttestation,
  BrowserAgentOSClient,
  createBrowserAgentAutoRuntime,
  runBrowserLearningReview,
};
