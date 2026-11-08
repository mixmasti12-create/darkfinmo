import type { ExperimentRecord } from "./ml-workbench.types";

const EVENT_NAME = "darkfinmo:experiment-session-change";
let latestExperiment: ExperimentRecord | null = null;

export function getLatestExperiment() {
  return latestExperiment;
}

export function setLatestExperiment(experiment: ExperimentRecord | null) {
  latestExperiment = experiment;
  if (typeof window !== "undefined") window.dispatchEvent(new Event(EVENT_NAME));
}

export function subscribeToExperimentSession(listener: () => void) {
  if (typeof window === "undefined") return () => undefined;
  window.addEventListener(EVENT_NAME, listener);
  return () => window.removeEventListener(EVENT_NAME, listener);
}
