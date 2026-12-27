export function readEntityCoreResearchResponseJson(
  response: Pick<Response, "json">,
  parentSignal?: AbortSignal,
): Promise<unknown>;
