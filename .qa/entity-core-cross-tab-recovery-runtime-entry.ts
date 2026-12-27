import {
  appendEntityAgentMemories,
  createEntityTaskRecord,
  createInitialEntityState,
  recordEntityAgentWorkspaceArtifacts,
  transitionEntityTaskRecord,
} from "../src/autonomous-entity-core";
import {
  listEntityModelInvocations,
  loadEntityState,
  restoreEntityCoreAccountRecoverySnapshot,
  saveEntityState,
} from "../src/autonomous-entity-store";
import {
  createEntityCoreRecoverySnapshot,
  decryptEntityCoreRecoverySnapshot,
  encryptEntityCoreRecoverySnapshot,
} from "../src/entity-core-recovery.mjs";
import { acquireEntityTaskExecutionLock } from "../src/entity-core-execution-lock.mjs";
import { subscribeEntityCoreStateInvalidation } from "../src/entity-core-state-invalidation.mjs";

Object.assign(globalThis, {
  __darkfinmoEntityCoreCrossTabRecoveryAcceptance: {
    appendEntityAgentMemories,
    createEntityTaskRecord,
    createInitialEntityState,
    recordEntityAgentWorkspaceArtifacts,
    transitionEntityTaskRecord,
    createEntityCoreRecoverySnapshot,
    encryptEntityCoreRecoverySnapshot,
    decryptEntityCoreRecoverySnapshot,
    saveEntityState,
    loadEntityState,
    restoreEntityCoreAccountRecoverySnapshot,
    listEntityModelInvocations,
    acquireEntityTaskExecutionLock,
    subscribeEntityCoreStateInvalidation,
  },
});
