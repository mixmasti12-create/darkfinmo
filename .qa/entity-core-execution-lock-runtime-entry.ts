import { acquireEntityTaskExecutionLock } from "../src/entity-core-execution-lock.mjs";

Object.assign(globalThis, {
  __darkfinmoEntityTaskExecutionLockAcceptance: { acquireEntityTaskExecutionLock },
});
