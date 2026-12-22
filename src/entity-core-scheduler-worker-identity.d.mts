export declare const ENTITY_CORE_SCHEDULER_WORKER_IDENTITY_SCHEMA:
  "entity-core.scheduler-worker-identity.v1";

export declare const ENTITY_CORE_SCHEDULER_WORKER_IDENTITY_LIMITS: Readonly<{
  maxCredentialBytes: number;
  maxCredentialLifetimeSeconds: number;
  maxClockSkewSeconds: number;
  maxAgentRoles: number;
}>;

export declare class EntityCoreSchedulerWorkerIdentityError extends Error {
  code: string;
  constructor(code: string, message: string);
}

export interface EntityCoreSchedulerWorkerIdentityRecord {
  keyId: string;
  workerId: string;
  status: "active" | "revoked" | "suspended";
  publicKey: string | Buffer | object;
  credentialVersion: number;
  agentIds: readonly (
    | "commander"
    | "data-scout"
    | "quant-strategist"
    | "risk-auditor"
    | "ux-intelligence"
  )[];
}

export interface EntityCoreSchedulerWorkerPrincipal {
  workerId: string;
  keyId: string;
  credentialId: string;
  credentialVersion: number;
  authorizedAgentIds: readonly string[];
  authenticatedAt: string;
  expiresAt: string;
}

export interface EntityCoreSchedulerWorkerIdentityVerifierOptions {
  /** Server-owned registry lookup; never derive records from request data. */
  resolveWorkerIdentity: (keyId: string) =>
    Promise<EntityCoreSchedulerWorkerIdentityRecord | null>;
  /** Atomic one-use reservation keyed by (keyId, credentialId). */
  consumeCredential: (request: {
    keyId: string;
    workerId: string;
    credentialId: string;
    expiresAt: string;
  }) => Promise<boolean>;
  now?: () => number | Date;
  maxCredentialLifetimeSeconds?: number;
  clockSkewSeconds?: number;
}

export interface EntityCoreSchedulerWorkerIdentityVerifier {
  schema: "entity-core.scheduler-worker-identity.v1";
  verify(credential: string): Promise<Readonly<EntityCoreSchedulerWorkerPrincipal>>;
}

export declare function createEntityCoreSchedulerWorkerIdentityVerifier(
  options: EntityCoreSchedulerWorkerIdentityVerifierOptions,
): EntityCoreSchedulerWorkerIdentityVerifier;
