import { BrowserAgentOSClient } from "../src/browser-agent-os/client";
import { runBrowserAgentTask } from "../src/browser-agent-os/execution-runtime";

declare global {
  interface Window {
    __darkfinmoBrowserQuantSensitivity?: {
      BrowserAgentOSClient: typeof BrowserAgentOSClient;
      runBrowserAgentTask: typeof runBrowserAgentTask;
    };
  }
}

window.__darkfinmoBrowserQuantSensitivity = {
  BrowserAgentOSClient,
  runBrowserAgentTask,
};
