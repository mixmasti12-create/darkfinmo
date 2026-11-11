import type { DatasetProfile, ParsedDataset } from "./data-studio.types";

export function parseNumeric(value: string | number | null | undefined): number | null;
export function quantile(values: number[], probability: number): number | null;
export function profileDataset(dataset: ParsedDataset): DatasetProfile;
