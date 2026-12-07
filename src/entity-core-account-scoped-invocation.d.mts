import type { EntityModelInvocationRecord } from "./autonomous-entity-core";
export function createAccountScopedEntityModelInvocationRecorder(options: {
  getSession: () => Promise<unknown> | unknown;
  recordInvocation: (record: EntityModelInvocationRecord) => Promise<boolean>;
}): (record: EntityModelInvocationRecord) => Promise<boolean>;
