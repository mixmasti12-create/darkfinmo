export interface VerifiedDataScoutBriefOptions {
  api: <T = Record<string, unknown>>(
    path: string,
    method?: "GET" | "POST",
    body?: unknown,
  ) => Promise<T>;
  agentId: string;
  missionId: string;
  parentTaskId: string;
  dataScoutTaskId: string;
  query: string;
}

export interface VerifiedDataScoutBriefOutput {
  toolId: "ux.news.consume_verified_scout";
  summary: string;
  arguments: Record<string, unknown>;
  result: Record<string, unknown>;
  evidenceFactIds: string[];
  calculationIds: [];
}

export function consumeVerifiedDataScoutBrief(
  options: VerifiedDataScoutBriefOptions,
): Promise<VerifiedDataScoutBriefOutput>;
