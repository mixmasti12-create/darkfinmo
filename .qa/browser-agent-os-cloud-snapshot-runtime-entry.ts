import { BrowserAgentOSClient } from "../src/browser-agent-os/client";

declare global {
  interface Window {
    __darkfinmoBrowserCloudSnapshotRuntime?: {
      BrowserAgentOSClient: typeof BrowserAgentOSClient;
    };
    __darkfinmoBrowserCloudSnapshotClient?: BrowserAgentOSClient;
  }
}

window.__darkfinmoBrowserCloudSnapshotRuntime = { BrowserAgentOSClient };
