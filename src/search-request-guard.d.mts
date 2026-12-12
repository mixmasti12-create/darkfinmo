export interface TimedAbortRequest {
  controller: AbortController;
  didTimeout(): boolean;
  dispose(): void;
}
export function createTimedAbortController(timeoutMs: number): TimedAbortRequest;
