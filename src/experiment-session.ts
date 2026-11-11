import type { ExperimentRecord } from "./ml-workbench.types";

const EVENT_NAME = "darkfinmo:experiment-session-change";
const MAX_EXPERIMENTS = 20;
let experiments: ExperimentRecord[] = [];
let latestExperiment: ExperimentRecord | null = null;

export function getLatestExperiment() {
  return latestExperiment;
}

export function getExperimentHistory() {
  return [...experiments];
}

export function setLatestExperiment(experiment: ExperimentRecord | null) {
  if (experiment === null) {
    experiments = [];
    latestExperiment = null;
  } else {
    latestExperiment = experiment;
    experiments = [experiment, ...experiments.filter((item) => item.id !== experiment.id)].slice(0, MAX_EXPERIMENTS);
  }
  if (typeof window !== "undefined") window.dispatchEvent(new Event(EVENT_NAME));
}

export function subscribeToExperimentSession(listener: () => void) {
  if (typeof window === "undefined") return () => undefined;
  window.addEventListener(EVENT_NAME, listener);
  return () => window.removeEventListener(EVENT_NAME, listener);
}
