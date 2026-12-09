import { BrowserAgentOSClient } from "../src/browser-agent-os/client";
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

window.__darkfinmoAcceptanceRuntime = {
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
