import { useCallback, useEffect, useState } from "react";
import {
  getEntityAgentOperationalStatus,
  type EntityAgentOperationalState,
  type EntityCoreAgentId,
} from "./autonomous-entity-core";
import {
  ENTITY_AGENT_OPERATIONAL_STATE_CHANGED_EVENT,
  loadEntityAgentOperationalState,
  updateEntityAgentOperationalStatus,
} from "./autonomous-entity-store";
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

export function EntityCoreAgentControls() {
  const [state, setState] = useState<EntityAgentOperationalState | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyAgentId, setBusyAgentId] = useState<EntityCoreAgentId | null>(null);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  const refreshState = useCallback(async () => {
    const next = await loadEntityAgentOperationalState();
    setState(next);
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
    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        void loadEntityAgentOperationalState().then(applyState).catch((cause) => {
          if (mounted) setError(cause instanceof Error ? cause.message : "Employee-control state is unavailable.");
        });
      }
    };
    window.addEventListener(ENTITY_AGENT_OPERATIONAL_STATE_CHANGED_EVENT, onStateChanged);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("focus", onVisibility);
    void loadEntityAgentOperationalState()
      .then(applyState)
      .catch((cause) => {
        if (mounted) {
          setState(null);
          setError(cause instanceof Error ? cause.message : "Could not read Entity Core employee status.");
        }
      })
      .finally(() => { if (mounted) setLoading(false); });
    return () => {
      mounted = false;
      window.removeEventListener(ENTITY_AGENT_OPERATIONAL_STATE_CHANGED_EVENT, onStateChanged);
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
        Pausing blocks new authorized steps and inference at the next execution boundary; it does not forcibly terminate a tool call already in progress. These controls apply only to Entity Core in this browser profile. Node Agent OS and Browser Agent OS retain their independent status and evidence stores.
      </p>
    </section>
  );
}
