import { BrowserAgentOSClient } from "../src/browser-agent-os/client";
import { createBrowserAgentAutoRuntime } from "../src/browser-agent-os/auto-runtime";
import { runBrowserLearningReview } from "../src/browser-agent-os/learning-runtime";

declare global {
  interface Window {
    __darkfinmoAutoLifecycleAcceptance?: {
      BrowserAgentOSClient: typeof BrowserAgentOSClient;
      createBrowserAgentAutoRuntime: typeof createBrowserAgentAutoRuntime;
      runBrowserLearningReview: typeof runBrowserLearningReview;
    };
  }
}

window.__darkfinmoAutoLifecycleAcceptance = {
  BrowserAgentOSClient,
  createBrowserAgentAutoRuntime,
  runBrowserLearningReview,
};
