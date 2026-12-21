export interface EntityCoreSpecialistRequirement {
  templateId: "public-source-domain-researcher.v1";
  objective: string;
  scope: string;
  reason: string;
  maxToolInvocations: 1;
  maxWallTimeMs: 120_000;
  maxOutputBytes: 8_000;
  maxLifetimeMs: 600_000;
}
export function selectEntityCoreSpecialistRequirement(input: {
  capabilityId: string;
  route: string;
  query: string;
}): EntityCoreSpecialistRequirement | null;
export function buildEntityCorePublicResearchExpansionQuery(query: string): string;
