import { useEffect, useRef, useState } from "react";
import {
  decryptEntityCoreRecoverySnapshot,
  encryptEntityCoreRecoverySnapshot,
  createEntityCoreRecoverySnapshot,
  restoreEntityCoreRecoverySnapshot,
  ENTITY_CORE_RECOVERY_MAX_FILE_BYTES,
} from "./entity-core-recovery-snapshot.mjs";
import {
  inspectEntityPersistence,
  loadEntityState,
  saveEntityState,
  listEntityModelInvocations,
  restoreEntityModelInvocations,
} from "./autonomous-entity-store";
import { authConfigured, neonClient } from "./auth-client";
import "./entity-core-recovery.css";

async function getSignedInAccountId(): Promise<string> {
  if (!authConfigured || !neonClient) {
    throw new Error("Sign in before creating or restoring an account recovery file.");
  }
  const response = await neonClient.auth.getSession();
  if (response.error) throw new Error("The signed-in account could not be verified.");
  const accountId = response.data?.user?.id;
  if (typeof accountId !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(accountId)) {
    throw new Error("An active signed-in account is required for recovery.");
  }
  return accountId.toLowerCase();
}

function downloadRecoveryFile(envelope: unknown) {
  const blob = new Blob([JSON.stringify(envelope, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = "darkfinmo-entity-core-recovery-" + new Date().toISOString().slice(0, 10) + ".json";
  anchor.style.display = "none";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

export function EntityCoreRecovery() {
  const [passphrase, setPassphrase] = useState("");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [busy, setBusy] = useState<"export" | "import" | null>(null);
  const [notice, setNotice] = useState("Recovery files are encrypted locally. DarkFinMo does not receive the file or passphrase.");
  const [error, setError] = useState("");
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const clearOnSignOut = () => {
      setSelectedFile(null);
      setPassphrase("");
      setNotice("Signed out. Recovery actions require an active account.");
    };
    document.addEventListener("darkfinmo:account-signed-out", clearOnSignOut);
    return () => document.removeEventListener("darkfinmo:account-signed-out", clearOnSignOut);
  }, []);

  const exportRecovery = async () => {
    if (busy) return;
    setBusy("export");
    setError("");
    try {
      if (passphrase.length < 12) throw new Error("Use a recovery passphrase of at least 12 characters.");
      const accountId = await getSignedInAccountId();
      const persistence = inspectEntityPersistence();
      if (!persistence.supported) throw new Error("Persistent browser storage is unavailable. No recovery file was created.");
      const state = await loadEntityState();
      if (!state) throw new Error("No local Entity Core state is available in this browser profile.");
      const accountTasks = (state.tasks ?? []).filter((task) => task.canonicalAccountId === accountId);
      const taskIds = [...new Set(accountTasks.flatMap((task) => [task.taskId, task.canonicalTaskId])
        .filter((value): value is string => typeof value === "string" && value.trim().length > 0))];
      const modelInvocations = taskIds.length
        ? await listEntityModelInvocations({ taskIds, limit: 1000 })
        : [];
      const latestAccountId = await getSignedInAccountId();
      if (latestAccountId !== accountId) throw new Error("The signed-in account changed during recovery export. Retry after refreshing.");
      const snapshot = createEntityCoreRecoverySnapshot(state, { accountId, modelInvocations });
      const envelope = await encryptEntityCoreRecoverySnapshot(snapshot, passphrase);
      const finalAccountId = await getSignedInAccountId();
      if (finalAccountId !== accountId) throw new Error("The signed-in account changed before the encrypted file could be delivered.");
      downloadRecoveryFile(envelope);
      setNotice("Encrypted recovery file created. Keep the file and passphrase separately; neither can replace the other.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Entity Core recovery export failed.");
    } finally {
      setBusy(null);
    }
  };

  const importRecovery = async () => {
    if (busy) return;
    setBusy("import");
    setError("");
    try {
      if (!selectedFile) throw new Error("Choose a DarkFinMo Entity Core recovery JSON file first.");
      if (selectedFile.size <= 0 || selectedFile.size > ENTITY_CORE_RECOVERY_MAX_FILE_BYTES) {
        throw new Error("The recovery file is empty or exceeds the 12 MB size limit.");
      }
      if (passphrase.length < 12) throw new Error("Enter the recovery passphrase of at least 12 characters.");
      const accountId = await getSignedInAccountId();
      const envelope = JSON.parse(await selectedFile.text()) as unknown;
      const snapshot = await decryptEntityCoreRecoverySnapshot(envelope, passphrase);
      const latestAccountId = await getSignedInAccountId();
      if (latestAccountId !== accountId) throw new Error("The signed-in account changed during recovery import. No state was restored.");
      const currentState = await loadEntityState();
      const existingInvocations = await listEntityModelInvocations({ limit: 1000 });
      if (existingInvocations.length > 0) {
        throw new Error("This browser profile already contains Model Centre invocation history. Import into a clean profile so separate model history is not overwritten or combined.");
      }
      const restoredState = restoreEntityCoreRecoverySnapshot(snapshot, currentState, { accountId, now: new Date() });
      const taskIds = [...new Set(restoredState.tasks?.flatMap((task) => [task.taskId, task.canonicalTaskId])
        .filter((value): value is string => typeof value === "string" && value.trim().length > 0) ?? [])];
      const persistence = inspectEntityPersistence();
      if (!persistence.supported) throw new Error("Persistent browser storage is unavailable. Recovery import was stopped.");
      const finalAccountId = await getSignedInAccountId();
      if (finalAccountId !== accountId) throw new Error("The signed-in account changed before recovery could be committed.");
      const modelResult = await restoreEntityModelInvocations({
        records: (snapshot as { modelInvocations?: never[] }).modelInvocations ?? [],
        accountId,
        taskIds,
      });
      const saved = await saveEntityState(restoredState);
      if (!saved.supported) throw new Error(saved.message || "Restored Entity Core state could not be durably saved.");
      setSelectedFile(null);
      setPassphrase("");
      if (fileInputRef.current) fileInputRef.current.value = "";
      setNotice(
        "Recovery restored " + (restoredState.tasks?.length ?? 0) + " account-linked task(s), "
        + (restoredState.agentWorkspaces?.length ?? 0) + " employee workspace(s), "
        + (restoredState.agentCheckpoints?.length ?? 0) + " checkpoint(s), and "
        + modelResult.restoredCount + " model invocation record(s). Active tasks were marked interrupted; nothing was resumed."
      );
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Entity Core recovery import failed.");
    } finally {
      setBusy(null);
    }
  };

  return (
    <section className="entity-core-recovery" aria-label="Entity Core encrypted recovery">
      <div className="entity-core-recovery-heading">
        <div>
          <strong>Encrypted recovery</strong>
          <p>Move account-linked Entity Core work and employee records to another browser profile.</p>
        </div>
        <span>Owner controlled</span>
      </div>
      <label className="entity-core-recovery-passphrase">
        <span>Recovery passphrase</span>
        <input
          type="password"
          value={passphrase}
          onChange={(event) => setPassphrase(event.target.value)}
          minLength={12}
          maxLength={1024}
          autoComplete="new-password"
          placeholder="At least 12 characters"
          disabled={busy !== null}
        />
      </label>
      <div className="entity-core-recovery-actions">
        <button type="button" className="btn" onClick={() => void exportRecovery()} disabled={busy !== null || passphrase.length < 12}>
          {busy === "export" ? "Encrypting…" : "Export encrypted backup"}
        </button>
        <label className="entity-core-recovery-file">
          <span>{selectedFile ? selectedFile.name : "Choose recovery file"}</span>
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json,.json"
            disabled={busy !== null}
            onChange={(event) => {
              setSelectedFile(event.target.files?.[0] ?? null);
              setError("");
            }}
          />
        </label>
        <button type="button" className="btn btn-secondary" onClick={() => void importRecovery()} disabled={busy !== null || !selectedFile || passphrase.length < 12}>
          {busy === "import" ? "Verifying…" : "Restore into clean profile"}
        </button>
      </div>
      <p className="entity-core-recovery-notice" role="status">{notice}</p>
      {error ? <p className="entity-core-recovery-error" role="alert">{error}</p> : null}
      <p className="entity-core-recovery-footnote">
        AES-256-GCM encryption with PBKDF2-SHA-256. The export includes account-linked tasks, task evidence, private employee memories created with account binding, workspaces, checkpoints, tool and Risk receipts, and model invocation provenance. It excludes original attachments, local model files, chat transcripts, role pause settings and unbound legacy employee memories. Imported task records are for inspection; because the originating chat transcript is not included, this file does not restore a resumable conversation. Import requires the same signed-in account and a clean Entity Core/Model Centre profile. In-flight work is marked interrupted and is never restarted automatically.
      </p>
    </section>
  );
}
