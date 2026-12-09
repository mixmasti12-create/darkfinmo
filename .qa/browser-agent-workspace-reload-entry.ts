import { BrowserAgentOSClient } from "../src/browser-agent-os/client";

declare global {
  interface Window {
    __darkfinmoBrowserWorkspaceReload?: {
      BrowserAgentOSClient: typeof BrowserAgentOSClient;
    };
  }
}

window.__darkfinmoBrowserWorkspaceReload = { BrowserAgentOSClient };
