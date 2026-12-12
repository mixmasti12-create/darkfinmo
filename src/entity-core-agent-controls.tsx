import { useCallback, useEffect, useRef, useState } from "react";
import {
  getEntityAgentOperationalStatus,
  type EntityAgentOperationalState,
  type EntityCoreAgentId,
} from "./autonomous-entity-core";
import {
  ENTITY_AGENT_OPERATIONAL_STATE_CHANGED_EVENT,
  ENTITY_STATE_CHANGED_EVENT,
  loadEntityAgentOperationalState,
  loadEntityState,
  updateEntityAgentOperationalStatus,
} from "./autonomous-entity-store";
import { createEntityCoreEmployeeActivityReport } from "./entity-core-employee-activity.mjs";
import { authConfigured, neonClient } from "./auth-client";
import { normalizeEntityCoreAccountScope } from "./entity-core-account-scope.mjs";
import { ENTITY_CORE_AGENT_PROFILES } from "./entity-core-agent-runtime.mjs";
import "./entity-core-agent-controls.css";

const ENTITY_CORE_EMPLOYEE_IDS: readonly EntityCoreAgentId[] = [
  "commander",
  "data-scout",
  "quant-strategist",
  "risk-auditor",
  "ux-intelligence",
  "evolution-agent",
];

const EMPLOYEE_PROFILES = ENTITY_CORE_AGENT_PROFILES as Record<
  EntityCoreAgentId,
  { displayName: string; objective: string }
>;

type EmployeeActivity = {
  assignedTaskCount: number;
  completedTaskCount: number;
  activeTaskCount: number;
  waitingTaskCount: number;
  failedTaskCount: number;
  interruptedTaskCount: number;
  cancelledTaskCount: number;
  checkpointCounts: { started: number; completed: number; failed: number };
  toolReceiptCounts: { started: number; succeeded: number; failed: number; interrupted: number };
  riskReviewCounts: { performed?: number; reviewed?: number; passed: number; failed: number };
  latestActivity: { kind: string; recordedAt: string } | null;
  latestCheckpoint: {
    taskId: string;
    stepId: string;
    phase: "started" | "completed" | "failed";
    attempt: number;
    recordedAt: string;
    taskStatus: string | null;
  } | null;
};

async function readEmployeeActivityAccountScope(): Promise<string | null> {
  if (!authConfigured || !neonClient) return null;
  try {
    const session = await neonClient.auth.getSession();
    if (session.error) return "";
    return normalizeEntityCoreAccountScope(session.data?.user?.id ?? null) ?? null;
  } catch {
    return "";
  }
}

export function EntityCoreAgentControls() {
  const activityAccountIdRef = useRef<string | null | undefined>(undefined);
  const [state, setState] = useState<EntityAgentOperationalState | null>(null);
  const [activities, setActivities] = useState<Record<EntityCoreAgentId, EmployeeActivity>>(
    () => createEntityCoreEmployeeActivityReport(null) as Record<EntityCoreAgentId, EmployeeActivity>,
  );
  const [loading, setLoading] = useState(true);
  const [busyAgentId, setBusyAgentId] = useState<EntityCoreAgentId | null>(null);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  const refreshState = useCallback(async () => {
    const [next, entityState, accountId] = await Promise.all([
      loadEntityAgentOperationalState(),
      loadEntityState(),
      readEmployeeActivityAccountScope(),
    ]);
    activityAccountIdRef.current = accountId;
    setState(next);
    setActivities(createEntityCoreEmployeeActivityReport(entityState, accountId) as Record<EntityCoreAgentId, EmployeeActivity>);
    setError("");
  }, []);

  useEffect(() => {
    let mounted = true;
    const applyState = (next: EntityAgentOperationalState) => {
      if (mounted) {
        setState(next);
        setError("");
      }
    };
    const onStateChanged = (event: Event) => {
      const next = (event as CustomEvent<EntityAgentOperationalState>).detail;
      if (next?.schemaVersion === 1) applyState(next);
    };
    const onEntityStateChanged = (event: Event) => {
      const next = (event as CustomEvent<{ schemaVersion?: number }>).detail;
      if (next?.schemaVersion === 1) {
        setActivities(createEntityCoreEmployeeActivityReport(
          next, activityAccountIdRef.current === undefined ? "" : activityAccountIdRef.current,
        ) as Record<EntityCoreAgentId, EmployeeActivity>);
      }
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        void refreshState().catch((cause) => {
          if (mounted) setError(cause instanceof Error ? cause.message : "Employee activity could not be refreshed.");
        });
      }
    };
    let authSubscription: { unsubscribe: () => void } | null = null;
    if (authConfigured && neonClient) {
      try {
        const authChanges = neonClient.auth.onAuthStateChange((_event, session) => {
          activityAccountIdRef.current = normalizeEntityCoreAccountScope(session?.user?.id ?? null);
          void refreshState().catch((cause) => {
            if (mounted) setError(cause instanceof Error ? cause.message : "Employee activity could not be refreshed for this account.");
          });
        });
        authSubscription = authChanges.data?.subscription ?? null;
      } catch {
        activityAccountIdRef.current = "";
      }
    } else {
      activityAccountIdRef.current = null;
    }
    window.addEventListener(ENTITY_AGENT_OPERATIONAL_STATE_CHANGED_EVENT, onStateChanged);
    window.addEventListener(ENTITY_STATE_CHANGED_EVENT, onEntityStateChanged);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("focus", onVisibility);
    void refreshState()
      .catch((cause) => {
        if (mounted) {
          setState(null);
          setError(cause instanceof Error ? cause.message : "Could not read Entity Core employee state.");
        }
      })
      .finally(() => { if (mounted) setLoading(false); });
    return () => {
      mounted = false;
      authSubscription?.unsubscribe();
      window.removeEventListener(ENTITY_AGENT_OPERATIONAL_STATE_CHANGED_EVENT, onStateChanged);
      window.removeEventListener(ENTITY_STATE_CHANGED_EVENT, onEntityStateChanged);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("focus", onVisibility);
    };
  }, []);

  const changeStatus = async (agentId: EntityCoreAgentId) => {
    if (busyAgentId || !state) return;
    const current = getEntityAgentOperationalStatus(state, agentId);
    const desired = current === "paused" ? "active" : "paused";
    setBusyAgentId(agentId);
    setError("");
    setNotice("");
    try {
      const result = await updateEntityAgentOperationalStatus(agentId, desired);
      if (!result.supported) throw new Error(result.message);
      const profile = EMPLOYEE_PROFILES[agentId];
      setNotice(profile.displayName + (desired === "paused" ? " paused." : " resumed.")
        + " The status is saved in this browser profile.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Entity Core could not change this employee's status.");
      try { await refreshState(); } catch { /* Keep the original actionable error visible. */ }
    } finally {
      setBusyAgentId(null);
    }
  };

  return (
    <section className="entity-core-agent-controls" aria-labelledby="entity-core-agent-controls-title" aria-busy={loading}>
      <div className="entity-core-agent-controls-heading">
        <div>
          <span className="entity-core-agent-controls-eyebrow">Local runtime · owner controls</span>
          <h3 id="entity-core-agent-controls-title">Entity Core employees</h3>
          <p>Control whether each Entity Core role may start new task steps or model calls.</p>
        </div>
        <span className="entity-core-agent-controls-count">6 roles</span>
      </div>

      {loading ? <p className="entity-core-agent-controls-footnote" role="status">Reading employee-control state…</p> : null}
      <div className="entity-core-agent-controls-grid">
        {ENTITY_CORE_EMPLOYEE_IDS.map((agentId) => {
          const profile = EMPLOYEE_PROFILES[agentId];
          const status = state ? getEntityAgentOperationalStatus(state, agentId) : null;
          const activity = activities[agentId];
          const isBusy = busyAgentId === agentId;
          return (
            <article className="entity-core-agent-control-card" key={agentId} data-status={status ?? "unknown"}>
              <div className="entity-core-agent-control-card-heading">
                <strong>{profile.displayName}</strong>
                <span className="entity-core-agent-status" aria-label={profile.displayName + " status: " + (status ?? "unknown")}>
                  {status === null ? "Unknown" : status === "active" ? "Active" : "Paused"}
                </span>
              </div>
              <p>{profile.objective}</p>
              <div className="entity-core-agent-activity" aria-label={profile.displayName + " persisted execution evidence"}>
                <span className="entity-core-agent-activity-label">Persisted Entity Core activity</span>
                <div className="entity-core-agent-activity-metrics">
                  <span><strong>{activity.assignedTaskCount}</strong> assigned</span>
                  <span><strong>{activity.completedTaskCount}</strong> completed</span>
                  <span><strong>{activity.activeTaskCount}</strong> open</span>
                  <span><strong>{activity.waitingTaskCount}</strong> waiting</span>
                  <span><strong>{activity.failedTaskCount}</strong> failed</span>
                  <span><strong>{activity.interruptedTaskCount}</strong> interrupted</span>
                  <span><strong>{activity.cancelledTaskCount}</strong> cancelled</span>
                  <span><strong>{activity.checkpointCounts.completed}</strong> steps done</span>
                  <span><strong>{activity.checkpointCounts.failed}</strong> steps failed</span>
                </div>
                <p>
                  Tool receipts: {activity.toolReceiptCounts.succeeded} succeeded · {activity.toolReceiptCounts.failed} failed · {activity.toolReceiptCounts.started} still started
                </p>
                {agentId === "risk-auditor" ? (
                  <p>Independent reviews: {activity.riskReviewCounts.performed ?? 0} total · {activity.riskReviewCounts.passed} passed · {activity.riskReviewCounts.failed} failed</p>
                ) : (
                  <p>Risk review of this role's outputs: {activity.riskReviewCounts.reviewed ?? 0} total · {activity.riskReviewCounts.passed} passed · {activity.riskReviewCounts.failed} failed</p>
                )}
                {activity.latestCheckpoint ? (
                  <div className="entity-core-agent-activity-latest">
                    <strong>Latest step: {activity.latestCheckpoint.stepId}</strong>
                    <small>
                      {activity.latestCheckpoint.phase} · task {activity.latestCheckpoint.taskStatus ?? "status unavailable"} · attempt {activity.latestCheckpoint.attempt}
                    </small>
                    <small>{new Date(activity.latestCheckpoint.recordedAt).toLocaleString()}</small>
                  </div>
                ) : activity.latestActivity ? (
                  <div className="entity-core-agent-activity-latest">
                    <strong>Latest activity: {activity.latestActivity.kind}</strong>
                    <small>{new Date(activity.latestActivity.recordedAt).toLocaleString()}</small>
                  </div>
                ) : (
                  <p className="entity-core-agent-activity-empty">No persisted Entity Core task-step checkpoint in this browser profile.</p>
                )}
              </div>
              <button
                type="button"
                className="btn btn-secondary entity-core-agent-control-button"
                aria-pressed={status === "paused"}
                disabled={loading || !state || busyAgentId !== null}
                onClick={() => void changeStatus(agentId)}
              >
                {isBusy ? "Saving…" : status === "paused" ? "Resume employee" : "Pause employee"}
              </button>
            </article>
          );
        })}
      </div>

      {notice ? <p className="entity-core-agent-control-notice" role="status">{notice}</p> : null}
      {error ? <p className="entity-core-agent-control-error" role="alert">{error} Employee controls are disabled until the durable control record can be read.</p> : null}
      <p className="entity-core-agent-controls-footnote">
        Active means the role may start its next authorised step; it does not mean the employee is running in the background. Pausing blocks new authorized steps and inference at the next execution boundary; it does not forcibly terminate a tool call already in progress. These controls and activity evidence apply only to Entity Core in this browser profile. Node Agent OS and Browser Agent OS retain their independent status and evidence stores.
      </p>
    </section>
  );
}
