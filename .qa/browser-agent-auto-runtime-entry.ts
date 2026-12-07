import { BrowserAgentOSClient } from "../src/browser-agent-os/client";
import { createBrowserAgentAutoRuntime } from "../src/browser-agent-os/auto-runtime";

declare global {
  interface Window {
    __darkfinmoAutoLifecycleAcceptance?: {
      BrowserAgentOSClient: typeof BrowserAgentOSClient;
      createBrowserAgentAutoRuntime: typeof createBrowserAgentAutoRuntime;
    };
  }
}

window.__darkfinmoAutoLifecycleAcceptance = {
  BrowserAgentOSClient,
  createBrowserAgentAutoRuntime,
};
