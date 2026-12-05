import { useEffect, useRef, useState } from "react";

const diagnosticsEnabled = import.meta.env.VITE_ENABLE_DEVICE_DIAGNOSTICS === "true";
import { AutonomousEntityConsole } from "./autonomous-entity-console";
import { EntityCoreChat, executeEntityCoreDeviceTask, isEntityCoreLocalModelReady } from "./entity-core-chat";
import { EntityCoreDiagnostics } from "./entity-core-diagnostics";
import {
  getNativeDeviceRunnerStatus,
  isNativeDeviceRunnerAvailable,
  pairNativeDeviceRunner,
  revokeNativeDeviceRunner,
  enqueueNativeDeviceRunnerTask,
  startNativeDeviceRunnerSession,
  stopNativeDeviceRunnerSession,
  refreshNativeDeviceSession,
  completeNativeDeviceRunnerTask,
  failNativeDeviceRunnerTask,
  resumeNativeDeviceRunnerTask,
  listNativeDeviceRunnerTasks,
  type DeviceRunnerTaskType,
  type NativeDeviceRunnerStatus,
} from "./device-runner-native";
import "./entity-core-home.css";

function NativeCompanionStatus() {
  const [status, setStatus] = useState<NativeDeviceRunnerStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [runnerRunning, setRunnerRunning] = useState(false);
  const [message, setMessage] = useState("");
  const [taskType, setTaskType] = useState<DeviceRunnerTaskType>("research");
  const [objective, setObjective] = useState("");
  const [taskContext, setTaskContext] = useState("");
  const [pausedTaskId, setPausedTaskId] = useState<string | null>(null);
  const activeTaskIds = useRef(new Set<string>());

  const refresh = async () => {
    const next = await getNativeDeviceRunnerStatus();
    setStatus(next);
    setRunnerRunning(next.runnerRunning === true);
    if (next.devicePaired === true && next.deviceOwnerMatches === true) {
      const tasks = await listNativeDeviceRunnerTasks();
      const paused = tasks.find((task) => task.status === "paused");
      setPausedTaskId(paused?.taskId ?? null);
    } else {
      setPausedTaskId(null);
    }
    return next;
  };

  useEffect(() => {
    let active = true;
    if (!isNativeDeviceRunnerAvailable()) return () => { active = false; };
    void getNativeDeviceRunnerStatus().then((next) => {
      if (active) {
        setStatus(next);
        setRunnerRunning(next.runnerRunning === true);
      }
    }).catch((error) => {
      if (active) setMessage(error instanceof Error ? error.message : "Android companion status is unavailable.");
    });

    const onClaimedTask = async (event: Event) => {
      const task = (event as CustomEvent<unknown>).detail as { taskId?: unknown } | undefined;
      const taskId = typeof task?.taskId === "string" ? task.taskId : "";
      if (!taskId || activeTaskIds.current.has(taskId)) return;
      activeTaskIds.current.add(taskId);
      setMessage("A user-approved task is running with the local Model Centre…");
      try {
        const result = await executeEntityCoreDeviceTask(task);
        await completeNativeDeviceRunnerTask(taskId, result);
        setPausedTaskId(null);
        setPausedTaskId(null);
        setMessage("Task completed. Its structured result is saved in the account task ledger.");
      } catch (error) {
        const reason = error instanceof Error ? error.message : "The local task executor failed.";
        if (/Load an approved local model/i.test(reason)) {
          await stopNativeDeviceRunnerSession().catch(() => undefined);
          setPausedTaskId(taskId);
          setMessage(reason + " The unfinished task was paused; load the model and resume it.");
        } else {
          await failNativeDeviceRunnerTask(taskId, "task_error").catch(() => undefined);
          setMessage(reason);
        }
      } finally {
        activeTaskIds.current.delete(taskId);
        try { await refresh(); } catch { /* Keep the last verified status. */ }
      }
    };

    const onRunnerStatus = (event: Event) => {
      const detail = (event as CustomEvent<{ status?: unknown; runnerRunning?: unknown }>).detail;
      if (typeof detail?.runnerRunning === "boolean") setRunnerRunning(detail.runnerRunning);
      if (typeof detail?.status === "string") setMessage(detail.status);
    };

    const onVisibility = () => {
      if (document.visibilityState === "visible") void refresh().catch(() => undefined);
    };
    window.addEventListener("darkfinmo:device-runner-task", onClaimedTask);
    window.addEventListener("darkfinmo:device-runner-status", onRunnerStatus);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      active = false;
      window.removeEventListener("darkfinmo:device-runner-task", onClaimedTask);
      window.removeEventListener("darkfinmo:device-runner-status", onRunnerStatus);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  useEffect(() => {
    if (!runnerRunning) return;
    const timer = window.setInterval(() => {
      void refreshNativeDeviceSession().catch((error) => {
        setMessage(error instanceof Error
          ? "Account session refresh failed. Stop the task session and sign in again."
          : "Account session refresh failed.");
      });
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [runnerRunning]);

  const pair = async () => {
    setBusy(true);
    setMessage("");
    try {
      const next = await pairNativeDeviceRunner();
      setStatus(next);
      setMessage("This Android device is paired. Load a local model before queueing work.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Device pairing failed.");
      try { await refresh(); } catch { /* Keep the last verified status on refresh failure. */ }
    } finally {
      setBusy(false);
    }
  };

  const revoke = async () => {
    setBusy(true);
    setMessage("");
    try {
      await stopNativeDeviceRunnerSession().catch(() => undefined);
      await revokeNativeDeviceRunner();
      const next = await refresh();
      setMessage(next.devicePaired
        ? "Device revocation was confirmed, but the local status still reports a paired device."
        : "Device access revoked and local credentials cleared.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Device revocation failed.");
    } finally {
      setBusy(false);
    }
  };

  const queueTask = async () => {
    setBusy(true);
    setMessage("");
    try {
      const modelReady = await isEntityCoreLocalModelReady();
      if (!modelReady) throw new Error("Load an approved local model in Model Centre before queueing an Android task.");
      if (!objective.trim()) throw new Error("Enter a task objective before approving the task.");
      const created = await enqueueNativeDeviceRunnerTask({
        taskType,
        objective: objective.trim(),
        context: taskContext.trim() ? { context: taskContext.trim() } : {},
      });
      setRunnerRunning(true);
      setMessage("Task " + created.taskId + " was explicitly approved and queued on this Android device.");
      setObjective("");
      setTaskContext("");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "The Android task could not be queued.");
      try { await refresh(); } catch { /* Keep the last verified status. */ }
    } finally {
      setBusy(false);
    }
  };

  const resumeTask = async () => {
    if (!pausedTaskId) return;
    setBusy(true);
    setMessage("");
    try {
      if (!await isEntityCoreLocalModelReady()) {
        throw new Error("Load an approved local model in Model Centre before resuming this task.");
      }
      await resumeNativeDeviceRunnerTask(pausedTaskId);
      setPausedTaskId(null);
      setRunnerRunning(true);
      setMessage("Paused task was requeued and the foreground session restarted.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "The paused task could not be resumed.");
    } finally {
      setBusy(false);
    }
  };

  const start = async () => {
    setBusy(true);
    setMessage("");
    try {
      await startNativeDeviceRunnerSession();
      setRunnerRunning(true);
      setMessage("Foreground task session started. The app must stay open while a task runs.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "The Android task session could not start.");
    } finally {
      setBusy(false);
    }
  };

  const stop = async () => {
    setBusy(true);
    try {
      await stopNativeDeviceRunnerSession();
      setRunnerRunning(false);
      setMessage("Task session stopped. Any unfinished task was returned to the paused queue.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "The Android task session could not stop.");
    } finally {
      setBusy(false);
      try { await refresh(); } catch { /* Keep the last verified status. */ }
    }
  };

  if (!isNativeDeviceRunnerAvailable()) return null;
  const connected = status?.bridgeAvailable === true;
  const pairedToCurrentAccount = status?.devicePaired === true && status.deviceOwnerMatches === true;
  const accountMismatch = status?.devicePaired === true && status.deviceOwnerMatches !== true;
  const deviceState = status === null
    ? "Checking the secure Android bridge…"
    : !connected
      ? "The native bridge is unavailable."
      : pairedToCurrentAccount
        ? "Paired to the currently signed-in DarkFinMo account."
        : accountMismatch
          ? "This device is paired to a different account. Sign in to that account to revoke it before switching accounts."
          : "This Android device is not paired.";

  return (
    <section className="entity-core-native-status" aria-label="Android device runner">
      <div className="entity-core-native-copy">
        <strong>Android device runner</strong>
        <p>{deviceState}</p>
        <p>Tasks use the local Model Centre and run only while this app is open. Background execution is not enabled.</p>
        {message ? <p className="entity-core-native-message" role="status">{message}</p> : null}
      </div>
      <div className="entity-core-native-actions">
        {pairedToCurrentAccount ? (
          <>
            <span>{runnerRunning ? "Running · foreground" : "Paired · idle"}</span>
            {runnerRunning ? (
              <button type="button" className="btn btn-secondary" onClick={() => void stop()} disabled={busy}>
                {busy ? "Stopping…" : "Stop session"}
              </button>
            ) : (
              <button type="button" className="btn btn-secondary" onClick={() => void start()} disabled={busy}>
                {busy ? "Starting…" : "Start queue"}
              </button>
            )}
            <button type="button" className="btn btn-secondary" onClick={() => void revoke()} disabled={busy}>
              {busy ? "Working…" : "Revoke device"}
            </button>
          </>
        ) : accountMismatch ? (
          <span className="entity-core-native-blocked">Account confirmation required</span>
        ) : (
          <button type="button" className="btn" onClick={() => void pair()} disabled={busy || !connected || status === null}>
            {busy ? "Pairing…" : "Pair this Android device"}
          </button>
        )}
      </div>
      {pairedToCurrentAccount && pausedTaskId ? (
        <div className="entity-core-native-task-actions">
          <button type="button" className="btn" onClick={() => void resumeTask()} disabled={busy || runnerRunning}>
            {busy ? "Resuming…" : "Resume paused task"}
          </button>
        </div>
      ) : null}
      {pairedToCurrentAccount ? (
        <div className="entity-core-native-task-form">
          <label>
            Task type
            <select value={taskType} onChange={(event) => setTaskType(event.target.value as DeviceRunnerTaskType)} disabled={busy || runnerRunning}>
              <option value="research">Research notes</option>
              <option value="repository_inspection">Repository inspection</option>
              <option value="code_review">Code review</option>
              <option value="document_processing">Document processing</option>
              <option value="data_processing">Data processing</option>
              <option value="patch_proposal">Patch proposal (no writes)</option>
            </select>
          </label>
          <label>
            Objective
            <textarea value={objective} onChange={(event) => setObjective(event.target.value)} maxLength={500}
              placeholder="Describe exactly what the local agent should analyze…" rows={2} disabled={busy || runnerRunning} />
          </label>
          <label>
            Supplied context or source text
            <textarea value={taskContext} onChange={(event) => setTaskContext(event.target.value)} maxLength={8_000}
              placeholder="Paste source excerpts, document text, code, or data. Do not include secrets." rows={3}
              disabled={busy || runnerRunning} />
          </label>
          <div className="entity-core-native-task-actions">
            <button type="button" className="btn" onClick={() => void queueTask()}
              disabled={busy || !objective.trim()}>
              {busy ? "Queueing…" : "Approve and queue task"}
            </button>
          </div>
          <p className="entity-core-native-footnote">
            Queueing is explicit approval. Only the six allowlisted task types can run. Inputs and results are size-limited and checked by database safeguards. Sources must be supplied in the task context; this executor does not claim independent web access.
          </p>
        </div>
      ) : null}
    </section>
  );
}

type EntityCorePanelId = "entity-memory-status" | "entity-skills-title";

export function EntityCoreHome() {
  const [showResearchTools, setShowResearchTools] = useState(false);
  const [focusTarget, setFocusTarget] = useState<{ id: EntityCorePanelId; sequence: number } | null>(null);
  const focusSequence = useRef(0);

  useEffect(() => {
    const openSection = (event: Event) => {
      const target = (event as CustomEvent<unknown>).detail;
      if (target !== "entity-memory-status" && target !== "entity-skills-title") return;
      focusSequence.current += 1;
      setFocusTarget({ id: target, sequence: focusSequence.current });
      setShowResearchTools(true);
    };
    document.addEventListener("darkfinmo:entity-core-open-section", openSection);
    return () => document.removeEventListener("darkfinmo:entity-core-open-section", openSection);
  }, []);

  useEffect(() => {
    if (!showResearchTools || !focusTarget) return;
    document.getElementById(focusTarget.id)?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [showResearchTools, focusTarget]);

  return (
    <div className="entity-core-home">
      <NativeCompanionStatus />
      <EntityCoreChat />
      <section className="entity-core-tools-toggle">
        <div>
          <strong>Knowledge, skills and specialist tools</strong>
          <p>Open the shared memory, versioned skills, model runtime, document intake, experience review and task ledger.</p>
        </div>
        <button type="button" className="btn" aria-expanded={showResearchTools}
          onClick={() => setShowResearchTools((current) => !current)}>
          {showResearchTools ? "Hide tools" : "Open tools"}
        </button>
      </section>
      {showResearchTools ? <AutonomousEntityConsole /> : null}
      {diagnosticsEnabled ? <EntityCoreDiagnostics /> : null}
    </div>
  );
}
