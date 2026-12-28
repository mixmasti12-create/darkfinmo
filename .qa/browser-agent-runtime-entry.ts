import { BrowserAgentOSClient } from "../src/browser-agent-os/client";
import { getBrowserModelIntegrityFiles } from "../src/browser-model-artifact-manifest";
import { createBrowserModelLoaderAttestation } from "../src/browser-agent-os/model-artifact-identity.mjs";
import { publishBrowserModelKernelStatus } from "../src/browser-model-kernel-status";
import { planMissionWithCommander, runBrowserAgentTask } from "../src/browser-agent-os/execution-runtime";
import { runBrowserLearningReview } from "../src/browser-agent-os/learning-runtime";
import { createBrowserAgentOSHandoffProjection } from "../src/browser-agent-os/handoff-projections.mjs";
import { reconcileEntityCoreMissionTerminalReceipt } from "../src/entity-core-mission-terminal-reconciliation.mjs";
import {
  createInitialEntityState,
  createEntityTaskRecord,
  transitionEntityTaskRecord,
  updateEntityTaskMissionProgress,
} from "../src/autonomous-entity-core";
import {
  clearEntityState,
  loadEntityState,
  saveEntityState,
} from "../src/autonomous-entity-store";

declare global {
  interface Window {
    __darkfinmoAcceptanceRuntime?: {
      BrowserAgentOSClient: typeof BrowserAgentOSClient;
      activateSyntheticKernelAttestation: (modelId: string) => Promise<void>;
      runBrowserAgentTask: typeof runBrowserAgentTask;
      planMissionWithCommander: typeof planMissionWithCommander;
      runBrowserLearningReview: typeof runBrowserLearningReview;
      createBrowserAgentOSHandoffProjection: typeof createBrowserAgentOSHandoffProjection;
      reconcileEntityCoreMissionTerminalReceipt: typeof reconcileEntityCoreMissionTerminalReceipt;
      createInitialEntityState: typeof createInitialEntityState;
      createEntityTaskRecord: typeof createEntityTaskRecord;
      transitionEntityTaskRecord: typeof transitionEntityTaskRecord;
      updateEntityTaskMissionProgress: typeof updateEntityTaskMissionProgress;
      clearEntityState: typeof clearEntityState;
      loadEntityState: typeof loadEntityState;
      saveEntityState: typeof saveEntityState;
    };
  }
}


/**
 * Test-only fixture: publish a deterministic active-kernel snapshot so the
 * production BrowserAgentOSClient can exercise its real attestation handoff.
 * This does not load WebLLM or assert that model weights were downloaded.
 */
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
    message: "Synthetic active-kernel state for the IndexedDB acceptance test.",
    lastError: null,
    requestCount: 0,
    entityCoreCalls: 0,
    agentOsCalls: 0,
    lastInferenceAt: null,
  });
}

window.__darkfinmoAcceptanceRuntime = {
  activateSyntheticKernelAttestation,
  BrowserAgentOSClient,
  runBrowserAgentTask,
  planMissionWithCommander,
  runBrowserLearningReview,
  createBrowserAgentOSHandoffProjection,
  reconcileEntityCoreMissionTerminalReceipt,
  createInitialEntityState,
  createEntityTaskRecord,
  transitionEntityTaskRecord,
  updateEntityTaskMissionProgress,
  clearEntityState,
  loadEntityState,
  saveEntityState,
};
