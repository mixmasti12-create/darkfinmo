export type EntityTaskExecutionLockErrorCode =
  | "unsupported"
  | "unavailable"
  | "already_running"
  | "lease_lost"
  | "release_failed";

export class EntityTaskExecutionLockError extends Error {
  readonly code: EntityTaskExecutionLockErrorCode;
  constructor(code: EntityTaskExecutionLockErrorCode, message: string, options?: ErrorOptions);
}

export interface EntityTaskExecutionLockClaim {
  readonly name: string;
  release(): Promise<void>;
}

export function isEntityTaskExecutionLockError(value: unknown): value is EntityTaskExecutionLockError;

export function entityTaskExecutionLockName(identity: {
  taskId: string;
  traceId: string;
}): string;

export interface EntityTaskExecutionLockOptions {
  /** Queue bounded maintenance work until the shared browser-profile lock is available. */
  waitForAvailable?: boolean;
}

export function acquireEntityTaskExecutionLock(
  identity: { taskId: string; traceId: string },
  lockManager?: unknown,
  options?: EntityTaskExecutionLockOptions,
): Promise<EntityTaskExecutionLockClaim>;
