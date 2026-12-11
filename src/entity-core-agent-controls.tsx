import { useEffect, useState } from "react";
import {
  createInitialEntityState,
  getEntityAgentOperationalStatus,
  type EntityCoreAgentId,
  type EntityState,
} from "./autonomous-entity-core";
import {
  ENTITY_STATE_CHANGED_EVENT,
  loadEntityState,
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
  const [state, setState] = useState<EntityState | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyAgentId, setBusyAgentId] = useState<EntityCoreAgentId | null>(null);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    let mounted = true;
    const applyState = (next: EntityState | null) => {
      if (mounted) setState(next ?? createInitialEntityState());
    };
    const onStateChanged = (event: Event) => {
      const next = (event as CustomEvent<EntityState>).detail;
      if (next?.schemaVersion === 1) applyState(next);
    };
    window.addEventListener(ENTITY_STATE_CHANGED_EVENT, onStateChanged);
    void loadEntityState()
      .then((loaded) => applyState(loaded))
      .catch((cause) => {
        if (mounted) {
          setError(cause instanceof Error ? cause.message : "Could not read Entity Core employee status.");
          applyState(createInitialEntityState());
        }
      })
      .finally(() => { if (mounted) setLoading(false); });
    return () => {
      mounted = false;
      window.removeEventListener(ENTITY_STATE_CHANGED_EVENT, onStateChanged);
    };
  }, []);

  const changeStatus = async (agentId: EntityCoreAgentId) => {
    if (busyAgentId) return;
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

      <div className="entity-core-agent-controls-grid">
        {ENTITY_CORE_EMPLOYEE_IDS.map((agentId) => {
          const profile = EMPLOYEE_PROFILES[agentId];
          const status = getEntityAgentOperationalStatus(state, agentId);
          const isBusy = busyAgentId === agentId;
          return (
            <article className="entity-core-agent-control-card" key={agentId} data-status={status}>
              <div className="entity-core-agent-control-card-heading">
                <strong>{profile.displayName}</strong>
                <span className="entity-core-agent-status" aria-label={profile.displayName + " status: " + status}>
                  {status === "active" ? "Active" : "Paused"}
                </span>
              </div>
              <p>{profile.objective}</p>
              <button
                type="button"
                className="btn btn-secondary entity-core-agent-control-button"
                aria-pressed={status === "paused"}
                disabled={loading || busyAgentId !== null}
                onClick={() => void changeStatus(agentId)}
              >
                {isBusy ? "Saving…" : status === "paused" ? "Resume employee" : "Pause employee"}
              </button>
            </article>
          );
        })}
      </div>

      {notice ? <p className="entity-core-agent-control-notice" role="status">{notice}</p> : null}
      {error ? <p className="entity-core-agent-control-error" role="alert">{error}</p> : null}
      <p className="entity-core-agent-controls-footnote">
        Pausing blocks new authorized steps and inference at the next execution boundary; it does not forcibly terminate a tool call already in progress. These controls apply only to Entity Core in this browser profile. Node Agent OS and Browser Agent OS retain their independent status and evidence stores.
      </p>
    </section>
  );
}
