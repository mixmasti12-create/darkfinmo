import React from "react";
import { createRoot } from "react-dom/client";
import { EntityCoreRecoveryControls } from "../src/entity-core-recovery-controls";
import {
  createEntityTaskRecord,
  createInitialEntityState,
  transitionEntityTaskRecord,
} from "../src/autonomous-entity-core";
import { loadEntityState, saveEntityState } from "../src/autonomous-entity-store";
import { createEntityCoreRecoverySnapshot, encryptEntityCoreRecoverySnapshot } from "../src/entity-core-recovery.mjs";

const OWNER_ACCOUNT_ID = "11111111-1111-4111-8111-111111111111";
const FIXTURE_TIME = "2026-12-30T12:00:00.000Z";
const BACKUP_PASSPHRASE = "destination merge preview test passphrase";

function createCompletedTask(state, taskId, summary) {
  let sequence = 0;
  const makeId = (prefix) => prefix + "-" + taskId + "-" + (++sequence);
  const created = createEntityTaskRecord(state, {
    taskId,
    traceId: "trace-" + taskId,
    conversationId: "conversation-" + taskId,
    query: "Research recent RBI monetary policy announcements and their timing.",
    domain: "finance-news",
    capabilityId: "finance-news.direct-research",
    complexity: "standard",
  }, new Date(FIXTURE_TIME), makeId);
  let next = transitionEntityTaskRecord(created.state, taskId, "running", {
    summary,
    executionRunId: "run-" + taskId,
  }, new Date(FIXTURE_TIME), makeId);
  next = transitionEntityTaskRecord(next, taskId, "completed", {
    summary,
    evidenceMemoryIds: [],
  }, new Date(FIXTURE_TIME), makeId);
  return {
    ...next,
    tasks: next.tasks.map((task) => task.taskId === taskId
      ? { ...task, canonicalAccountId: OWNER_ACCOUNT_ID }
      : task),
  };
}

async function seedAndCreateBackup() {
  const destination = createCompletedTask(
    createInitialEntityState(),
    "task-identity-collision",
    "Destination version must be preserved.",
  );
  const saved = await saveEntityState(destination);
  if (!saved.supported || saved.backend !== "indexeddb") {
    throw new Error("Could not seed the destination IndexedDB profile.");
  }

  let source = createCompletedTask(
    createInitialEntityState(),
    "task-identity-collision",
    "Backup version must not overwrite the destination.",
  );
  source = createCompletedTask(source, "task-new-from-backup", "New task from encrypted backup.");
  const snapshot = createEntityCoreRecoverySnapshot(
    source,
    OWNER_ACCOUNT_ID,
    FIXTURE_TIME,
  );
  const encrypted = await encryptEntityCoreRecoverySnapshot(snapshot, BACKUP_PASSPHRASE);
  return {
    encrypted,
    passphrase: BACKUP_PASSPHRASE,
    destinationTaskId: "task-identity-collision",
    importedTaskId: "task-new-from-backup",
    destinationSummary: destination.tasks[0].summary,
  };
}

Object.assign(globalThis, {
  __darkfinmoEntityCoreRecoveryControlsAcceptance: {
    mount(element) {
      const root = createRoot(element);
      root.render(React.createElement(EntityCoreRecoveryControls));
      return root;
    },
    seedAndCreateBackup,
    loadEntityState,
  },
});
