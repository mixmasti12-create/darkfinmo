import { useEffect, useRef, useState } from "react";

const diagnosticsEnabled = import.meta.env.VITE_ENABLE_DEVICE_DIAGNOSTICS === "true";
import { AutonomousEntityConsole } from "./autonomous-entity-console";
import { DigitalWorkforceOutcomes } from "./digital-workforce-outcomes-panel";
import {
  EntityCoreChat,
  executeEntityCoreDeviceTask,
  getEntityCoreModelProviderSelection,
  isEntityCoreDeviceTaskModelReady,
  selectEntityCoreModelProvider,
} from "./entity-core-chat";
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
  getNativeLocalAgentOSStatus,
  pairNativeLocalAgentOS,
  assignNativeLocalAgentOSModel,
  clearNativeLocalAgentOSPairing,
  type DeviceRunnerTaskType,
  type NativeDeviceRunnerStatus,
  type NativeLocalAgentOSStatus,
} from "./device-runner-native";
import { BROWSER_WEBLLM_PROVIDER_ID, LOCAL_AGENT_OS_PROVIDER_ID } from "./entity-core-model-centre.mjs";
import { listCanonicalEntityCoreTasks } from "./entity-core-task-ledger.ts";
import type { EntityCoreTaskRecord } from "./entity-core-task-contract.mjs";
import { normalizeEntityCoreTaskLink } from "./device-runner-task-contract.mjs";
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
  const [pausedTaskType, setPausedTaskType] = useState<DeviceRunnerTaskType | null>(null);
  const [localAgentStatus, setLocalAgentStatus] = useState<NativeLocalAgentOSStatus | null>(null);
  const [localAgentToken, setLocalAgentToken] = useState("");
  const [localAgentTargetAgentId, setLocalAgentTargetAgentId] = useState("commander");
  const [localAgentSelectedModelName, setLocalAgentSelectedModelName] = useState("");
  const [activeModelProviderId, setActiveModelProviderId] = useState(getEntityCoreModelProviderSelection);
  const [accountTasks, setAccountTasks] = useState<EntityCoreTaskRecord[]>([]);
  const [selectedEntityTaskId, setSelectedEntityTaskId] = useState("");
  const [loadingAccountTasks, setLoadingAccountTasks] = useState(false);
  const [accountTaskNotice, setAccountTaskNotice] = useState("Checking signed-in account task history…");
  const activeTaskIds = useRef(new Set<string>());


  const refreshAccountTasks = async () => {
    setLoadingAccountTasks(true);
    try {
      const result = await listCanonicalEntityCoreTasks(50);
      if (result.status !== "listed") {
        setAccountTasks([]);
        setSelectedEntityTaskId("");
        setAccountTaskNotice(result.reason === "signed_out"
          ? "Sign in to view and link tasks from this account."
          : "The shared account task ledger is not available on this deployment.");
        return;
      }
      const tasks = result.tasks ?? [];
      setAccountTasks(tasks);
      setSelectedEntityTaskId((current) => tasks.some((task) => task.taskId === current) ? current : "");
      const linkableCount = tasks.filter((task) => !["completed", "failed", "cancelled", "expired"].includes(task.status)).length;
      setAccountTaskNotice(linkableCount
        ? linkableCount + " active account task(s) can be linked. Terminal tasks are excluded."
        : "No active canonical tasks are available to link yet.");
    } catch (error) {
      setAccountTasks([]);
      setSelectedEntityTaskId("");
      setAccountTaskNotice(error instanceof Error
        ? "Account task history could not be loaded: " + error.message.slice(0, 160)
        : "Account task history could not be loaded.");
    } finally {
      setLoadingAccountTasks(false);
    }
  };

  const refresh = async () => {
    const [next, localAgent] = await Promise.all([
      getNativeDeviceRunnerStatus(),
      getNativeLocalAgentOSStatus().catch((): NativeLocalAgentOSStatus => ({ paired: false, connected: false })),
    ]);
    setStatus(next);
    setLocalAgentStatus(localAgent);
    setLocalAgentSelectedModelName((current) => current || (
      typeof localAgent.models?.[0]?.name === "string" ? localAgent.models[0].name : ""
    ));
    setActiveModelProviderId(getEntityCoreModelProviderSelection());
    setRunnerRunning(next.runnerRunning === true);
    if (next.devicePaired === true && next.deviceOwnerMatches === true) {
      const tasks = await listNativeDeviceRunnerTasks();
      const paused = tasks.find((task) => task.status === "paused");
      setPausedTaskId(paused?.taskId ?? null);
      setPausedTaskType(paused && ["research", "repository_inspection", "code_review", "document_processing", "data_processing", "patch_proposal"].includes(paused.taskType)
        ? paused.taskType as DeviceRunnerTaskType
        : null);
    } else {
      setPausedTaskId(null);
      setPausedTaskType(null);
    }
    return next;
  };

  useEffect(() => {
    let active = true;
    if (!isNativeDeviceRunnerAvailable()) return () => { active = false; };
    void refresh().catch((error) => {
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


  useEffect(() => {
    if (!isNativeDeviceRunnerAvailable()) return;
    void refreshAccountTasks();
    const onSignedIn = () => { void refreshAccountTasks(); };
    const onSignedOut = () => {
      setAccountTasks([]);
      setSelectedEntityTaskId("");
      setAccountTaskNotice("Signed out. Sign in again to link account tasks.");
    };
    document.addEventListener("darkfinmo:account-signed-in", onSignedIn);
    document.addEventListener("darkfinmo:account-signed-out", onSignedOut);
    return () => {
      document.removeEventListener("darkfinmo:account-signed-in", onSignedIn);
      document.removeEventListener("darkfinmo:account-signed-out", onSignedOut);
    };
  }, []);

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

  const pairLocalAgent = async () => {
    setBusy(true);
    setMessage("");
    try {
      const next = await pairNativeLocalAgentOS(localAgentToken.trim());
      setLocalAgentStatus(next);
      setLocalAgentToken("");
      setMessage(next.connected
        ? "Termux Agent OS paired. " + (next.modelCount ?? 0) + " local model(s) are available."
        : "Termux Agent OS credential is stored in Android Keystore, but its model runtime is not ready yet. Start Termux and inspect again.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Local Agent OS pairing failed.");
      try { await refresh(); } catch { /* Keep the last verified status. */ }
    } finally {
      setBusy(false);
    }
  };

  const assignLocalAgentModel = async () => {
    setBusy(true);
    setMessage("");
    try {
      if (!localAgentSelectedModelName.trim()) throw new Error("Select an installed local model.");
      await assignNativeLocalAgentOSModel(localAgentTargetAgentId, localAgentSelectedModelName);
      const next = await getNativeLocalAgentOSStatus();
      setLocalAgentStatus(next);
      setMessage("Assigned " + localAgentSelectedModelName + " to " + localAgentTargetAgentId + ". Only this specialist's local model assignment changed.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Local model assignment failed.");
    } finally {
      setBusy(false);
    }
  };

  const unpairLocalAgent = async () => {
    setBusy(true);
    setMessage("");
    try {
      if (activeModelProviderId === LOCAL_AGENT_OS_PROVIDER_ID) {
        await selectEntityCoreModelProvider(BROWSER_WEBLLM_PROVIDER_ID);
        setActiveModelProviderId(BROWSER_WEBLLM_PROVIDER_ID);
      }
      await clearNativeLocalAgentOSPairing();
      setLocalAgentStatus({ paired: false, connected: false });
      setMessage("Termux Agent OS pairing removed from Android Keystore.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Local Agent OS disconnection failed.");
    } finally {
      setBusy(false);
    }
  };

  const useLocalAgentModel = async () => {
    setBusy(true);
    setMessage("");
    try {
      await selectEntityCoreModelProvider(LOCAL_AGENT_OS_PROVIDER_ID);
      setActiveModelProviderId(LOCAL_AGENT_OS_PROVIDER_ID);
      setMessage("Entity Core is now using the paired phone-local Termux model. No cloud fallback is enabled.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "The Termux model could not be selected.");
    } finally {
      setBusy(false);
    }
  };

  const useBrowserModel = async () => {
    setBusy(true);
    setMessage("");
    try {
      await selectEntityCoreModelProvider(BROWSER_WEBLLM_PROVIDER_ID);
      setActiveModelProviderId(BROWSER_WEBLLM_PROVIDER_ID);
      setMessage("Browser-local WebLLM is selected. Load a model before submitting model-backed requests.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "The browser-local model could not be selected.");
    } finally {
      setBusy(false);
    }
  };

  const linkableAccountTasks = accountTasks.filter((task) => !["completed", "failed", "cancelled", "expired"].includes(task.status));
  const selectedEntityTask = accountTasks.find((task) => task.taskId === selectedEntityTaskId) ?? null;

  const queueTask = async () => {
    setBusy(true);
    setMessage("");
    try {
      const modelReady = await isEntityCoreDeviceTaskModelReady(taskType);
      if (!modelReady) throw new Error("Load an approved local model in Model Centre before queueing an Android task.");
      if (!objective.trim()) throw new Error("Enter a task objective before approving the task.");
      if (selectedEntityTaskId && !selectedEntityTask) {
        throw new Error("The selected account task is no longer in the loaded task list. Refresh task history and select it again.");
      }
      const taskLink = selectedEntityTask ? normalizeEntityCoreTaskLink(selectedEntityTask) : null;
      const suppliedContext = taskContext.trim() ? { context: taskContext.trim() } : {};
      const created = await enqueueNativeDeviceRunnerTask({
        taskType,
        objective: objective.trim(),
        context: { ...(taskLink?.context ?? {}), ...suppliedContext },
        entityConversationId: taskLink?.entityConversationId ?? null,
        entityTaskId: taskLink?.entityTaskId ?? null,
      });
      setRunnerRunning(true);
      setMessage(taskLink
        ? "Android task " + created.taskId + " was explicitly approved and linked to Entity Core task " + taskLink.canonicalTaskId.slice(0, 8) + "."
        : "Task " + created.taskId + " was explicitly approved and queued as a separate Android task.");
      setObjective("");
      setTaskContext("");
      setSelectedEntityTaskId("");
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
      if (!pausedTaskType || !await isEntityCoreDeviceTaskModelReady(pausedTaskType)) {
        throw new Error("Assign an installed local model to the paused task's specialist before resuming it.");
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
            <button type="button" className="btn btn-secondary" onClick={() => void revoke()} disabled={busy || runnerRunning}>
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
      <div className="entity-core-native-local-agent">
        <div className="entity-core-native-local-agent-copy">
          <strong>Phone-local Model Centre</strong>
          <p>
            {localAgentStatus === null
              ? "Checking the Termux Agent OS companion…"
              : !localAgentStatus.paired
                ? "Not paired. Start the local Agent OS in Termux on this same phone."
                : localAgentStatus.connected
                  ? (localAgentStatus.runtimeName || localAgentStatus.provider || "Local runtime")
                    + " connected · " + (localAgentStatus.modelCount ?? 0) + " model(s)"
                  : "Paired in Android Keystore · local runtime currently unavailable"}
          </p>
          <p>Local inference stays on this phone. The bearer token is stored in Android Keystore, not browser storage.</p>
          {localAgentStatus?.models?.length ? (
            <p className="entity-core-native-local-agent-models">
              {localAgentStatus.models.slice(0, 4).map((model) =>
                typeof model.name === "string" ? model.name : "Local model"
              ).join(" · ")}
            </p>
          ) : null}
          {localAgentStatus?.assignments?.length ? (
            <p className="entity-core-native-local-agent-models">
              {localAgentStatus.assignments.map((assignment) =>
                assignment.agentId + ": " + (assignment.modelAvailable ? assignment.modelName : "not assigned")
              ).join(" · ")}
            </p>
          ) : null}
        </div>
        {localAgentStatus?.paired && localAgentStatus.connected && localAgentStatus.models?.length ? (
          <div className="entity-core-native-local-agent-assign">
            <label>
              Specialist
              <select value={localAgentTargetAgentId} onChange={(event) => setLocalAgentTargetAgentId(event.target.value)} disabled={busy}>
                <option value="commander">Commander</option>
                <option value="data-scout">Data Scout</option>
                <option value="quant-strategist">Quant Strategist</option>
                <option value="risk-auditor">Risk Auditor</option>
                <option value="ux-intelligence">UX Intelligence</option>
              </select>
            </label>
            <label>
              Installed model
              <select value={localAgentSelectedModelName} onChange={(event) => setLocalAgentSelectedModelName(event.target.value)} disabled={busy}>
                <option value="">Choose a local model</option>
                {localAgentStatus.models.map((model, index) => (
                  <option key={typeof model.name === "string" ? model.name : index}
                    value={typeof model.name === "string" ? model.name : ""}>
                    {typeof model.name === "string" ? model.name : "Local model"}
                  </option>
                ))}
              </select>
            </label>
            <button type="button" className="btn btn-secondary" onClick={() => void assignLocalAgentModel()}
              disabled={busy || !localAgentSelectedModelName.trim()}>
              {busy ? "Assigning…" : "Assign to specialist"}
            </button>
          </div>
        ) : null}
        {localAgentStatus?.paired ? (
          <div className="entity-core-native-local-agent-actions">
            {activeModelProviderId === LOCAL_AGENT_OS_PROVIDER_ID ? (
              <span>Active in Entity Core</span>
            ) : (
              <button type="button" className="btn" onClick={() => void useLocalAgentModel()}
                disabled={busy || !localAgentStatus.connected || (localAgentStatus.modelCount ?? 0) < 1
                  || !localAgentStatus.assignments?.some((assignment) => assignment.agentId === "commander" && assignment.modelAvailable)}>
                {busy ? "Selecting…" : "Use Termux model"}
              </button>
            )}
            {activeModelProviderId === BROWSER_WEBLLM_PROVIDER_ID ? (
              <span>Browser model selected</span>
            ) : (
              <button type="button" className="btn btn-secondary" onClick={() => void useBrowserModel()} disabled={busy}>
                Use browser model
              </button>
            )}
            <button type="button" className="btn btn-secondary" onClick={() => void unpairLocalAgent()} disabled={busy}>
              Disconnect Termux
            </button>
          </div>
        ) : (
          <div className="entity-core-native-local-agent-pair">
            <label>
              Termux Agent OS bearer token
              <input type="password" value={localAgentToken} maxLength={64} autoComplete="off"
                placeholder="Paste the 64-character token printed by Termux"
                onChange={(event) => setLocalAgentToken(event.target.value)} disabled={busy} />
            </label>
            <button type="button" className="btn" onClick={() => void pairLocalAgent()}
              disabled={busy || localAgentToken.trim().length !== 64}>
              {busy ? "Pairing…" : "Pair Termux model"}
            </button>
          </div>
        )}
        <p className="entity-core-native-local-agent-footnote">
          Start Termux with scripts/termux-phone-start.sh and keep its session running. Pairing is explicit; model selection is separate. No cloud provider, background worker or automatic task execution is enabled.
        </p>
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
          <div className="entity-core-native-task-link">
            <label>
              Attach to existing Entity Core task (optional)
              <select value={selectedEntityTaskId}
                onChange={(event) => {
                  const taskId = event.target.value;
                  setSelectedEntityTaskId(taskId);
                  const selected = accountTasks.find((task) => task.taskId === taskId);
                  if (selected && !objective.trim()) setObjective(selected.objective);
                }}
                disabled={busy || runnerRunning || loadingAccountTasks}>
                <option value="">Create a separate Android task</option>
                {linkableAccountTasks.map((task) => (
                  <option key={task.taskId} value={task.taskId}>
                    {task.status.replace(/_/g, " ")} · {task.objective.slice(0, 100)}
                  </option>
                ))}
              </select>
            </label>
            <button type="button" className="btn btn-secondary" onClick={() => void refreshAccountTasks()}
              disabled={loadingAccountTasks || busy || runnerRunning}>
              {loadingAccountTasks ? "Refreshing…" : "Refresh account tasks"}
            </button>
            <small>{accountTaskNotice}</small>
            {selectedEntityTask ? (
              <small>
                Linked parent: {selectedEntityTask.taskId} · {selectedEntityTask.capabilityId}
                {selectedEntityTask.summary ? " · " + selectedEntityTask.summary.slice(0, 180) : ""}
              </small>
            ) : null}
            <small>Only the selected task identity, objective and brief metadata are attached. Conversation attachments, transcripts and evidence files are not copied.</small>
          </div>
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
      <DigitalWorkforceOutcomes />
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
