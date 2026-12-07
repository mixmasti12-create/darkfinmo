export type CoordinationSystem = "entity-core" | "agent-os";
export type CoordinationAgentId = "commander" | "data-scout" | "quant-strategist" | "risk-auditor" | "ux-intelligence";
export type CoordinationMessageType = "question" | "handoff" | "status" | "review-request";
export type CoordinationKnowledgeKind = "unverified-lead" | "observation" | "calculation" | "review-note" | "operational-note";
export interface CoordinationActor { system: CoordinationSystem; id: "entity-core" | CoordinationAgentId }
export interface CoordinationMessageDraft {
  senderSystem: CoordinationSystem;
  senderId: "entity-core" | CoordinationAgentId;
  recipientSystem: CoordinationSystem;
  recipientId: "entity-core" | CoordinationAgentId;
  messageType: CoordinationMessageType;
  subject: string;
  body: string;
  missionRef: string | null;
  entityTaskRef: string | null;
  expiresAtUtc?: string;
  idempotencyKey?: string;
}
export interface CoordinationKnowledgeDraft {
  authorSystem: CoordinationSystem;
  authorId: "entity-core" | CoordinationAgentId;
  kind: CoordinationKnowledgeKind;
  title: string;
  summary: string;
  evidenceRefs: string[];
  tags: string[];
  sourceUrl: string | null;
  missionRef: string | null;
  verificationStatus: "unverified";
}
export function normalizeActor(systemInput: unknown, idInput: unknown): CoordinationActor;
export function normalizeMessageDraft(input: Record<string, unknown>): CoordinationMessageDraft;
export function normalizeKnowledgeDraft(input: Record<string, unknown>): CoordinationKnowledgeDraft;
export function canRecipientUpdateMessage(message: unknown, actorSystem: unknown, actorId: unknown): boolean;
export function canAuthorWithdrawKnowledge(entry: unknown, actorSystem: unknown, actorId: unknown): boolean;
export const COORDINATION_BUS_DB_NAME: string;
export const COORDINATION_BUS_SCHEMA_VERSION: number;
export const COORDINATION_BUS_CHANNEL: string;
export const COORDINATION_AGENT_IDS: readonly CoordinationAgentId[];
