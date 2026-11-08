import type { AnalysisResult } from "./data-studio.types";

const EVENT_NAME = "darkfinmo:dataset-session-change";
let activeDataset: AnalysisResult | null = null;

export function getActiveDataset() {
  return activeDataset;
}

export function setActiveDataset(dataset: AnalysisResult | null) {
  activeDataset = dataset;
  if (typeof window !== "undefined") window.dispatchEvent(new Event(EVENT_NAME));
}

export function subscribeToDatasetSession(listener: () => void) {
  if (typeof window === "undefined") return () => undefined;
  window.addEventListener(EVENT_NAME, listener);
  return () => window.removeEventListener(EVENT_NAME, listener);
}
