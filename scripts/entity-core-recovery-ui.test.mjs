import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = (path) => readFile(new URL("../" + path, import.meta.url), "utf8");

test("encrypted recovery is exposed from the single Entity Core command centre", async () => {
  const home = await read("src/entity-core-home.tsx");
  const component = await read("src/entity-core-recovery.tsx");
  assert.match(home, /import \{ EntityCoreRecovery \} from "\.\/entity-core-recovery"/);
  assert.match(home, /<EntityCoreRecovery \/>/);
  assert.match(component, /Export encrypted backup/);
  assert.match(component, /Restore into clean profile/);
  assert.match(component, /getSignedInAccountId/);
  assert.match(component, /inspectEntityPersistence/);
  assert.match(component, /restoreEntityModelInvocations/);
  assert.match(component, /existingInvocations\.length > 0/);
  assert.match(component, /originating chat transcript is not included/);
});

test("recovery requires encrypted export, same-account verification, and an empty destination", async () => {
  const component = await read("src/entity-core-recovery.tsx");
  const snapshot = await read("src/entity-core-recovery-snapshot.mjs");
  assert.match(component, /encryptEntityCoreRecoverySnapshot\(snapshot, passphrase\)/);
  assert.match(component, /decryptEntityCoreRecoverySnapshot\(envelope, passphrase\)/);
  assert.match(component, /latestAccountId !== accountId/);
  assert.match(component, /saveEntityState\(restoredState\)/);
  assert.match(snapshot, /AES-256-GCM/);
  assert.match(snapshot, /PBKDF2-SHA-256/);
  assert.match(snapshot, /already contains Entity Core history/);
  assert.match(snapshot, /different signed-in account/);
});

test("recovery import clears stale session ownership and does not claim or resume work", async () => {
  const snapshot = await read("src/entity-core-recovery-snapshot.mjs");
  const component = await read("src/entity-core-recovery.tsx");
  assert.match(snapshot, /executionSessionId: null/);
  assert.match(snapshot, /executionHeartbeatAt: null/);
  assert.match(snapshot, /interruptUnfinishedEntityTasks/);
  assert.doesNotMatch(snapshot, /claimCanonicalEntityCoreTaskExecution|resumeInterruptedEntityTask|\.claimExecution\s*\(/);
  assert.doesNotMatch(component, /claimCanonicalEntityCoreTaskExecution|resumeInterruptedEntityTask|\.claimExecution\s*\(/);
  assert.match(component, /nothing was resumed/);
});
