import type { EntityExecutionPlan, EntityTaskCapabilityId, EntityTaskDomain } from "./autonomous-entity-core.js";
export type EntityPlannerConnectorIntent = "github" | "render" | "both" | null;
export interface EntityCorePlannerInput {
  query: string; connectorIntent?: EntityPlannerConnectorIntent; financeDomain?: boolean;
  hasAttachments?: boolean; containsSourceCode?: boolean; researchEnabled?: boolean; pendingCapabilityId?: string | null;
}
export interface EntityCorePlannerResult {
  version: 1; route: string; domain: EntityTaskDomain; capabilityId: EntityTaskCapabilityId;
  shouldResearch: boolean; experienceReviewRequested: boolean; taskTraceReviewRequested: boolean; codeRelated: boolean;
  approvalGate: "user-action" | "commander-human-review" | "local-model-opt-in"; plan: EntityExecutionPlan;
}
export function planEntityCoreRequest(input: EntityCorePlannerInput, now?: Date): EntityCorePlannerResult;
