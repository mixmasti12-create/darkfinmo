import { useState } from "react";
import { authConfigured, neonClient } from "./auth-client";
import { loadEntityState, inspectEntityPersistence, restoreEntityCoreAccountRecoverySnapshot, readEntityCoreRecoverySidecars } from "./autonomous-entity-store";
import { broadcastEntityCoreStateInvalidation } from "./entity-core-state-invalidation.mjs";
import { acquireEntityTaskExecutionLock } from "./entity-core-execution-lock.mjs";
import {
  createEntityCoreRecoverySnapshot,
  decryptEntityCoreRecoverySnapshot,
  encryptEntityCoreRecoverySnapshot,
  summarizeEntityCoreRecoverySnapshot,
  ENTITY_CORE_RECOVERY_LIMITS,
  type EntityCoreRecoverySnapshot,
} from "./entity-core-recovery.mjs";
import "./entity-core-recovery.css";

const MAX_ENVELOPE_FILE_BYTES = Math.ceil(ENTITY_CORE_RECOVERY_LIMITS.maxBackupBytes * 4 / 3) + 8_192;

async function getSignedInAccountId(): Promise<string> {
  if (!authConfigured || !neonClient) {
    throw new Error("Sign-in is not configured. Account-bound Entity Core recovery is unavailable.");
  }
  const session = await neonClient.auth.getSession();
  const accountId = session.data?.user?.id;
  if (session.error || typeof accountId !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(accountId)) {
    throw new Error("Sign in with the account that owns the Entity Core task history before creating or restoring a backup.");
  }
  return accountId.toLowerCase();
}

function downloadBackup(content: string) {
  const blob = new Blob([content], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = "darkfinmo-entity-core-backup-" + new Date().toISOString().slice(0, 10) + ".json";
  anchor.style.display = "none";
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
}

function displayCount(value: number) {
  return new Intl.NumberFormat().format(value);
}

export function EntityCoreRecoveryControls() {
  const [backupPassphrase, setBackupPassphrase] = useState("");
  const [restorePassphrase, setRestorePassphrase] = useState("");
  const [confirmPassphrase, setConfirmPassphrase] = useState("");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [preparedSnapshot, setPreparedSnapshot] = useState<EntityCoreRecoverySnapshot | null>(null);
  const [preview, setPreview] = useState<ReturnType<typeof summarizeEntityCoreRecoverySnapshot> | null>(null);
  const [busy, setBusy] = useState<"export" | "inspect" | "restore" | null>(null);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  const resetMessages = () => { setNotice(""); setError(""); };

  const createBackup = async () => {
    if (busy) return;
    resetMessages();
    if (backupPassphrase.length < 12) {
      setError("Use a recovery passphrase of at least 12 characters.");
      return;
    }
    if (backupPassphrase !== confirmPassphrase) {
      setError("The recovery passphrase and confirmation do not match.");
      return;
    }
    setBusy("export");
    let backupLock: { release: () => Promise<void> } | null = null;
    try {
      if (!inspectEntityPersistence().supported) {
        throw new Error("IndexedDB is unavailable. A durable Entity Core backup cannot be created from this browser.");
      }
      const accountId = await getSignedInAccountId();
      // Keep the task state and its separate evidence stores at one stable
      // profile point while the encrypted backup snapshot is assembled.
      backupLock = await acquireEntityTaskExecutionLock({
        taskId: "entity-core-recovery-backup",
        traceId: "entity-core-recovery-backup-" + new Date().toISOString(),
      });
      const [state, sidecars] = await Promise.all([
        loadEntityState(),
        readEntityCoreRecoverySidecars(accountId),
      ]);
      if (!state) throw new Error("No persisted Entity Core state is available to back up.");
      const snapshot = createEntityCoreRecoverySnapshot(state, accountId, new Date().toISOString(), sidecars);
      const encrypted = await encryptEntityCoreRecoverySnapshot(snapshot, backupPassphrase);
      const activeAccountId = await getSignedInAccountId();
      if (activeAccountId !== accountId) {
        throw new Error("The signed-in account changed while the backup was being created. No file was downloaded.");
      }
      const summary = summarizeEntityCoreRecoverySnapshot(snapshot);
      downloadBackup(encrypted);
      setNotice(
        "Encrypted backup created: " + displayCount(summary.taskCount) + " account-bound tasks, "
        + displayCount(summary.privateMemoryCount) + " private memories, "
        + displayCount(summary.checkpointCount) + " checkpoints, "
        + displayCount(summary.workspaceCount) + " employee workspaces, "
        + displayCount(summary.modelInvocationCount) + " Entity Core model invocations and "
        + displayCount(summary.taskBenchmarkReceiptCount) + " Risk-qualified Quant receipts.",
      );
      setBackupPassphrase("");
      setRestorePassphrase("");
      setConfirmPassphrase("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Entity Core backup could not be created.");
    } finally {
      if (backupLock) {
        try { await backupLock.release(); } catch {
          setError("Backup was created, but the browser profile lock could not be released cleanly. Reload this tab before continuing.");
        }
      }
      setBusy(null);
    }
  };

  const inspectBackup = async () => {
    if (busy) return;
    resetMessages();
    if (!selectedFile) {
      setError("Select a DarkFinMo Entity Core backup file first.");
      return;
    }
    if (selectedFile.size < 1 || selectedFile.size > MAX_ENVELOPE_FILE_BYTES) {
      setError("The selected backup file is empty or exceeds the supported 20 MB encrypted-payload limit.");
      return;
    }
    if (restorePassphrase.length < 12) {
      setError("Enter the recovery passphrase used when the backup was created.");
      return;
    }
    setBusy("inspect");
    setPreparedSnapshot(null);
    setPreview(null);
    try {
      const accountId = await getSignedInAccountId();
      const snapshot = await decryptEntityCoreRecoverySnapshot(
        await selectedFile.arrayBuffer(), restorePassphrase, accountId,
      );
      const activeAccountId = await getSignedInAccountId();
      if (activeAccountId !== accountId) {
        throw new Error("The signed-in account changed while the backup was being inspected. Inspect it again after signing in to the owning account.");
      }
      const summary = summarizeEntityCoreRecoverySnapshot(snapshot);
      setPreparedSnapshot(snapshot);
      setPreview(summary);
      setNotice("Backup decrypted and validated for the currently signed-in account. No data has been changed.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The backup could not be inspected.");
    } finally {
      setBusy(null);
    }
  };

  const restoreBackup = async () => {
    if (busy || !preparedSnapshot) return;
    resetMessages();
    setBusy("restore");
    let recoveryLock: { release: () => Promise<void> } | null = null;
    try {
      // Use the same profile-wide exclusion as foreground task execution. A
      // restore must fail closed while another tab is mutating Entity Core.
      recoveryLock = await acquireEntityTaskExecutionLock({
        taskId: "entity-core-recovery-restore",
        traceId: "entity-core-recovery-" + preparedSnapshot.createdAt,
      });
      const result = await restoreEntityCoreAccountRecoverySnapshot(preparedSnapshot, {
        getCurrentAccountId: async () => {
          try { return await getSignedInAccountId(); } catch { return null; }
        },
      });
      // Other idle tabs reload the authoritative state before their next
      // interaction; the broadcast contains no task or owner information.
      broadcastEntityCoreStateInvalidation();
      const counts = result.counts;
      const skippedForCapacity = counts.skippedPrivateMemoriesForCapacity
        + counts.skippedCheckpointsForCapacity
        + counts.skippedWorkspacesForCapacity
        + counts.skippedWorkspaceArtifactsForCapacity
        + counts.skippedModelInvocationsForCapacity
        + counts.skippedTaskBenchmarkReceiptsForCapacity;
      setNotice(
        result.message + " Added " + displayCount(counts.importedTasks) + " tasks, "
        + displayCount(counts.importedPrivateMemories) + " private memories, "
        + displayCount(counts.importedCheckpoints) + " checkpoints, "
        + displayCount(counts.importedWorkspaceArtifacts) + " workspace artifacts, "
        + displayCount(counts.importedModelInvocations) + " model invocation records, "
        + displayCount(counts.importedTaskBenchmarkReceipts) + " Quant benchmark receipts and "
        + displayCount(counts.importedRiskVerifications) + " task Risk receipts. "
        + displayCount(counts.interruptedTasks) + " previously running tasks were marked interrupted."
        + (skippedForCapacity ? " " + displayCount(skippedForCapacity)
          + " older backup records were not added because this profile's bounded stores are full; existing local records were preserved." : ""),
      );
      setPreparedSnapshot(null);
      setPreview(null);
      setSelectedFile(null);
      setBackupPassphrase("");
      setRestorePassphrase("");
      setConfirmPassphrase("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Entity Core recovery could not be restored.");
    } finally {
      if (recoveryLock) {
        try { await recoveryLock.release(); } catch {
          setError("Recovery completed, but the browser profile lock could not be released cleanly. Reload this tab before continuing.");
        }
      }
      setBusy(null);
    }
  };

  return (
    <section className="entity-core-recovery" aria-labelledby="entity-core-recovery-title" aria-busy={busy !== null}>
      <div className="entity-core-recovery-heading">
        <div>
          <span className="entity-core-recovery-eyebrow">Owner-controlled · encrypted · manual</span>
          <h3 id="entity-core-recovery-title">Entity Core recovery</h3>
          <p>Create an encrypted backup file and restore it on another browser or device.</p>
        </div>
        <span className="entity-core-recovery-local-tag">No cloud sync</span>
      </div>

      <div className="entity-core-recovery-grid">
        <div className="entity-core-recovery-panel">
          <strong>1. Create a backup</strong>
          <p>Sign in to the owning account and choose a private passphrase. Keep the downloaded file and passphrase separately.</p>
          <label htmlFor="entity-core-recovery-passphrase">Recovery passphrase</label>
          <input
            id="entity-core-recovery-passphrase"
            type="password"
            autoComplete="new-password"
            value={backupPassphrase}
            onChange={(event) => { setBackupPassphrase(event.target.value); resetMessages(); }}
            minLength={12}
            maxLength={256}
            placeholder="At least 12 characters"
            disabled={busy !== null}
          />
          <label htmlFor="entity-core-recovery-confirm">Confirm passphrase</label>
          <input
            id="entity-core-recovery-confirm"
            type="password"
            autoComplete="new-password"
            value={confirmPassphrase}
            onChange={(event) => { setConfirmPassphrase(event.target.value); resetMessages(); }}
            minLength={12}
            maxLength={256}
            placeholder="Re-enter passphrase"
            disabled={busy !== null}
          />
          <button type="button" className="btn entity-core-recovery-button"
            onClick={() => void createBackup()} disabled={busy !== null}>
            {busy === "export" ? "Encrypting backup…" : "Create encrypted backup"}
          </button>
        </div>

        <div className="entity-core-recovery-panel">
          <strong>2. Inspect and restore</strong>
          <p>Select a backup created for the same signed-in account. Inspection decrypts and validates it without changing local data.</p>
          <label htmlFor="entity-core-recovery-file">Backup file</label>
          <input
            id="entity-core-recovery-file"
            type="file"
            accept="application/json,.json"
            disabled={busy !== null}
            onChange={(event) => {
              setSelectedFile(event.target.files?.[0] ?? null);
              setPreparedSnapshot(null);
              setPreview(null);
              resetMessages();
            }}
          />
          <label htmlFor="entity-core-recovery-restore-passphrase">Recovery passphrase</label>
          <input
            id="entity-core-recovery-restore-passphrase"
            type="password"
            autoComplete="current-password"
            value={restorePassphrase}
            onChange={(event) => { setRestorePassphrase(event.target.value); setPreparedSnapshot(null); setPreview(null); resetMessages(); }}
            minLength={12}
            maxLength={256}
            placeholder="Backup passphrase"
            disabled={busy !== null}
          />
          <button type="button" className="btn btn-secondary entity-core-recovery-button"
            onClick={() => void inspectBackup()} disabled={busy !== null || !selectedFile}>
            {busy === "inspect" ? "Inspecting backup…" : "Inspect backup"}
          </button>
          {preview ? (
            <div className="entity-core-recovery-preview" role="status">
              <strong>Validated backup · {new Date(preview.createdAt).toLocaleString()}</strong>
              <span>{displayCount(preview.taskCount)} tasks · {displayCount(preview.privateMemoryCount)} private memories</span>
              <span>{displayCount(preview.checkpointCount)} checkpoints · {displayCount(preview.workspaceCount)} workspaces</span>
              <span>{displayCount(preview.toolInvocationCount)} tool receipts · {displayCount(preview.riskVerificationCount)} task Risk verifications</span>
              <span>{displayCount(preview.modelInvocationCount)} model invocations · {displayCount(preview.taskBenchmarkReceiptCount)} Quant receipts</span>
              <button type="button" className="btn entity-core-recovery-button"
                onClick={() => void restoreBackup()} disabled={busy !== null}>
                {busy === "restore" ? "Restoring…" : "Restore into this browser"}
              </button>
            </div>
          ) : null}
        </div>
      </div>

      {notice ? <p className="entity-core-recovery-notice" role="status">{notice}</p> : null}
      {error ? <p className="entity-core-recovery-error" role="alert">{error}</p> : null}

      <p className="entity-core-recovery-footnote">
        Recovery is account-bound and encrypted with AES-256-GCM; the passphrase is not stored by DarkFinMo.
        Export and restore use the same browser-profile lock as foreground task execution, so they are refused
        while another tab is mutating Entity Core. Export reads task state and model/Quant evidence under one stable
        profile lock. A successful restore notifies other tabs to reload the committed IndexedDB state. Import merges
        records without overwriting existing identities. Tasks that were running in the backup are restored as
        interrupted and are not re-executed. The recovery file includes account-bound tasks, referenced evidence,
        private employee memories, checkpoints, workspaces, tool receipts, task Risk verifications, owner claim
        dispositions, task-bound Entity Core model invocation history and independently Risk-qualified standard/
        complex Quant benchmark receipts. Readiness benchmark history without account ownership metadata remains
        local to the source browser profile. Other users' or legacy unscoped data, shared Entity Core observations,
        role pause/resume controls, Browser Agent OS and Node Agent OS ledgers, cached model weights and provider
        credentials are not included. It does not create server sync or a background worker.
      </p>
    </section>
  );
}
