import { useState } from "react";
import { authConfigured, neonClient } from "../auth-client";
import { assertAuthenticatedUserId, readAuthenticatedUserId } from "../account-session-guard.mjs";
import { getBrowserAgentOSClient } from "./client";

type CloudSnapshot = {
  format: "darkfinmo-agent-os-cloud-snapshot";
  formatVersion: 1;
  schemaVersion: number;
  exportedAt: string;
  stores: Record<string, unknown[]>;
};

type SnapshotRow = {
  snapshot_version: number;
  payload: CloudSnapshot;
  updated_at: string;
};

const MAX_SNAPSHOT_BYTES = 800_000;

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : "The account snapshot operation failed.";
}

function displayTime(value: string | null): string {
  if (!value) return "Not checked";
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toLocaleString() : "Unknown";
}

async function getSignedInAccount() {
  const client = neonClient;
  if (!authConfigured || !client) {
    throw new Error("Private cloud snapshots are not configured on this deployment.");
  }
  const userId = await readAuthenticatedUserId(client);
  await assertAuthenticatedUserId(client, userId);
  return { client, userId };
}

async function ensureBrowserAccountBinding(userId: string, bindNow: boolean): Promise<void> {
  const api = getBrowserAgentOSClient();
  const binding = await api.request<{ ownerUserId: string | null }>("/cloud-snapshot/binding");
  if (binding.ownerUserId && binding.ownerUserId !== userId) {
    throw new Error("This browser Agent OS profile is already linked to another account. Use a separate browser profile for each account.");
  }
  if (binding.ownerUserId === userId) return;
  const confirmed = window.confirm(
    "Link this browser's local Agent OS state to the currently signed-in DarkFinMo account? Continue only if all existing missions, memories, messages and tasks belong to this account. Another account must use a separate browser profile."
  );
  if (!confirmed) throw new Error("Local account binding was cancelled. No data was transferred.");
  if (bindNow) {
    await api.request("/cloud-snapshot/bind-account", "POST", { userId });
  }
}

async function readSnapshotRow(client: NonNullable<typeof neonClient>, userId: string): Promise<SnapshotRow | null> {
  const response = await client
    .from("agent_os_cloud_snapshots")
    .select("snapshot_version,payload,updated_at")
    .limit(1);
  await assertAuthenticatedUserId(client, userId);
  if (response.error) {
    throw new Error("Cloud snapshot storage is unavailable. Confirm the account snapshot migration is applied. " +
      String(response.error.message ?? "").slice(0, 180));
  }
  const rows = Array.isArray(response.data) ? response.data as SnapshotRow[] : [];
  return rows[0] ?? null;
}

export function AgentOSCloudBackupPanel() {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("Cloud backup is manual and account-scoped. No agent data is uploaded automatically.");
  const [lastBackupAt, setLastBackupAt] = useState<string | null>(null);
  const [hasSnapshot, setHasSnapshot] = useState<boolean | null>(null);

  const checkCloudBackup = async () => {
    setBusy(true);
    setMessage("Checking the signed-in account’s cloud snapshot…");
    try {
      const { client, userId } = await getSignedInAccount();
      const row = await readSnapshotRow(client, userId);
      await assertAuthenticatedUserId(client, userId);
      setHasSnapshot(Boolean(row));
      setLastBackupAt(row?.updated_at ?? null);
      setMessage(row
        ? "A cloud snapshot exists for this account. Last saved: " + displayTime(row.updated_at)
        : "No cloud snapshot exists for this account yet.");
    } catch (error) {
      setMessage(errorText(error));
    } finally {
      setBusy(false);
    }
  };

  const backupToAccount = async () => {
    setBusy(true);
    setMessage("Preparing a consistent local Agent OS snapshot…");
    try {
      const { client, userId } = await getSignedInAccount();
      await ensureBrowserAccountBinding(userId, true);
      await assertAuthenticatedUserId(client, userId);
      const snapshot = await getBrowserAgentOSClient().request<CloudSnapshot>("/cloud-snapshot/export");
      if (snapshot.format !== "darkfinmo-agent-os-cloud-snapshot" || snapshot.formatVersion !== 1) {
        throw new Error("The local Agent OS returned an unsupported snapshot format.");
      }
      const bytes = new TextEncoder().encode(JSON.stringify(snapshot)).byteLength;
      if (bytes > MAX_SNAPSHOT_BYTES) {
        throw new Error("This Agent OS snapshot is larger than the 800 KB account limit. No cloud data was changed.");
      }
      await assertAuthenticatedUserId(client, userId);
      const existing = await readSnapshotRow(client, userId);
      const updatedAt = new Date().toISOString();
      const values = { user_id: userId, snapshot_version: 1, payload: snapshot, updated_at: updatedAt };
      const response = existing
        ? await client.from("agent_os_cloud_snapshots").update(values).eq("user_id", userId)
        : await client.from("agent_os_cloud_snapshots").insert(values);
      await assertAuthenticatedUserId(client, userId);
      if (response.error) {
        throw new Error("Cloud backup was not saved. " + String(response.error.message ?? "").slice(0, 220));
      }
      setHasSnapshot(true);
      setLastBackupAt(updatedAt);
      setMessage("Cloud snapshot saved to this signed-in account at " + displayTime(updatedAt) +
        ". This replaces the previous snapshot for this account; local records are unchanged.");
    } catch (error) {
      setMessage(errorText(error));
    } finally {
      setBusy(false);
    }
  };

  const restoreToBrowser = async () => {
    setBusy(true);
    setMessage("Checking the signed-in account and loading its snapshot…");
    try {
      const { client, userId } = await getSignedInAccount();
      const row = await readSnapshotRow(client, userId);
      if (!row) {
        setHasSnapshot(false);
        setLastBackupAt(null);
        throw new Error("No cloud snapshot exists for this account.");
      }
      if (row.snapshot_version !== 1 || !row.payload || row.payload.format !== "darkfinmo-agent-os-cloud-snapshot") {
        throw new Error("The saved account snapshot is not a supported version.");
      }
      await ensureBrowserAccountBinding(userId, false);
      await assertAuthenticatedUserId(client, userId);
      const result = await getBrowserAgentOSClient().request<{ restored: boolean; restoredRecords: number }>(
        "/cloud-snapshot/restore",
        "POST",
        { snapshot: row.payload, ownerUserId: userId },
      );
      await assertAuthenticatedUserId(client, userId);
      setHasSnapshot(true);
      setLastBackupAt(row.updated_at);
      setMessage("Restored " + result.restoredRecords + " Agent OS records to this browser. Pending tasks remain manual; the local model must be downloaded on this device.");
      window.dispatchEvent(new CustomEvent("darkfinmo:agent-os-cloud-restored"));
    } catch (error) {
      setMessage(errorText(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="mc-cloud-backup card" aria-labelledby="mc-cloud-backup-title">
      <div className="cardhead">
        <div>
          <h2 id="mc-cloud-backup-title">Account cloud snapshot</h2>
          <p className="tiny muted">Manually back up private missions, memories, evidence, reviews and agent records to the signed-in account. One latest snapshot is kept per account.</p>
        </div>
        <span className={"badge " + (hasSnapshot ? "success" : "amber")}>
          {hasSnapshot === null ? "Not checked" : hasSnapshot ? "Snapshot available" : "No snapshot"}
        </span>
      </div>
      <div className="mc-cloud-backup-facts">
        <div><span>Last account backup</span><strong>{displayTime(lastBackupAt)}</strong></div>
        <div><span>Transfer limit</span><strong>800 KB per snapshot</strong></div>
        <div><span>Sync mode</span><strong>Manual only</strong></div>
      </div>
      <div className="mc-actions">
        <button className="btn" type="button" disabled={busy} onClick={() => void checkCloudBackup()}>Check cloud backup</button>
        <button className="btn primary" type="button" disabled={busy} onClick={() => void backupToAccount()}>{busy ? "Working…" : "Back up to account"}</button>
        <button className="btn" type="button" disabled={busy || hasSnapshot === false} onClick={() => void restoreToBrowser()}>Restore to this browser</button>
      </div>
      <p className="tiny muted" role="status" aria-live="polite">{message}</p>
      <p className="tiny muted">This browser profile is linked to one account on first use. Restore is additive-only and refuses to overwrite agent work already present in this browser. Restored running tasks are returned to the manual queue; automatic dispatch is disarmed. Model files are never uploaded or downloaded by this feature.</p>
    </section>
  );
}
