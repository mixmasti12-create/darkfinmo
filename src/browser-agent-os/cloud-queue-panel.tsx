import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import {
  cancelAgentOSCloudJob,
  enqueueAgentOSCloudJob,
  listAgentOSCloudJobEvents,
  listAgentOSCloudJobs,
  type AgentOSCloudJobEvent,
  type AgentOSCloudJobRecord,
} from "../workspace-store";
import { AGENT_OS_CLOUD_JOB_TYPES } from "./cloud-queue-contract.mjs";

function displayTime(value: string): string {
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toLocaleString() : "Unknown time";
}

export function AgentOSCloudQueuePanel() {
  const [jobs, setJobs] = useState<AgentOSCloudJobRecord[]>([]);
  const [events, setEvents] = useState<AgentOSCloudJobEvent[]>([]);
  const [taskType, setTaskType] = useState("finance_research");
  const [objective, setObjective] = useState("");
  const [inputJson, setInputJson] = useState("{}");
  const [loading, setLoading] = useState(true);
  const [busyJobId, setBusyJobId] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState("Cloud queue is account-scoped and manual-only. Nothing is dispatched automatically.");
  const [error, setError] = useState("");
  const idempotencyKey = useRef<string | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [nextJobs, nextEvents] = await Promise.all([
        listAgentOSCloudJobs(20),
        listAgentOSCloudJobEvents(60),
      ]);
      setJobs(nextJobs);
      setEvents(nextEvents);
      setMessage(nextJobs.length
        ? "Loaded " + nextJobs.length + " recent cloud task(s) from the signed-in account."
        : "No cloud tasks are queued for this account.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Cloud task history could not be loaded.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const onSignedIn = () => { void refresh(); };
    const onSignedOut = () => {
      setJobs([]);
      setEvents([]);
      setMessage("Signed out. Sign in again to load this account's cloud tasks.");
      setError("");
      idempotencyKey.current = null;
    };
    document.addEventListener("darkfinmo:account-signed-in", onSignedIn);
    document.addEventListener("darkfinmo:account-signed-out", onSignedOut);
    void refresh();
    return () => {
      document.removeEventListener("darkfinmo:account-signed-in", onSignedIn);
      document.removeEventListener("darkfinmo:account-signed-out", onSignedOut);
    };
  }, [refresh]);

  const eventsByJob = useMemo(() => {
    const result = new Map<string, AgentOSCloudJobEvent[]>();
    for (const event of events) {
      const current = result.get(event.job_id) ?? [];
      current.push(event);
      result.set(event.job_id, current);
    }
    return result;
  }, [events]);

  const selectedDefinition = AGENT_OS_CLOUD_JOB_TYPES[taskType as keyof typeof AGENT_OS_CLOUD_JOB_TYPES];

  const submitTask = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSubmitting(true);
    setError("");
    try {
      let input: Record<string, unknown>;
      try {
        const parsed = JSON.parse(inputJson);
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
          throw new Error("Task input must be a JSON object.");
        }
        input = parsed as Record<string, unknown>;
      } catch (caught) {
        throw new Error(caught instanceof Error ? caught.message : "Task input must be valid JSON.");
      }
      idempotencyKey.current ??= crypto.randomUUID();
      const job = await enqueueAgentOSCloudJob({ taskType, objective, input }, idempotencyKey.current);
      idempotencyKey.current = null;
      setObjective("");
      setInputJson("{}");
      setMessage("Saved cloud task " + job.job_id.slice(0, 8) + ". It is queued for manual execution only.");
      await refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The cloud task could not be saved.");
    } finally {
      setSubmitting(false);
    }
  };

  const cancelTask = async (jobId: string) => {
    setBusyJobId(jobId);
    setError("");
    try {
      await cancelAgentOSCloudJob(jobId);
      setMessage("Cloud task " + jobId.slice(0, 8) + " was cancelled.");
      await refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The cloud task could not be cancelled.");
    } finally {
      setBusyJobId("");
    }
  };

  return (
    <section className="mc-cloud-queue card" aria-labelledby="mc-cloud-queue-title">
      <div className="cardhead">
        <div>
          <h2 id="mc-cloud-queue-title">Persistent cloud task queue</h2>
          <p className="tiny muted">Save a bounded finance research, calculation or review request to this signed-in account. The queue is durable; task execution is not enabled.</p>
          <p className="tiny muted">Queue limits: 12 new tasks per UTC day and 3 active tasks per account. Duplicate idempotent submissions do not count twice.</p>
        </div>
        <span className="badge">Manual only</span>
      </div>

      <div className="mc-cloud-queue-facts">
        <div><span>Storage</span><strong>Neon · account-scoped</strong></div>
        <div><span>Execution</span><strong>Disabled · manual only</strong></div>
        <div><span>Agents</span><strong>Three task specialists</strong></div>
      </div>

      <form className="mc-form" onSubmit={event => void submitTask(event)}>
        <label>Task type
          <select value={taskType} onChange={event => setTaskType(event.target.value)}>
            {Object.entries(AGENT_OS_CLOUD_JOB_TYPES).map(([value, definition]) => (
              <option key={value} value={value}>{definition.label}</option>
            ))}
          </select>
        </label>
        <p className="tiny muted">Assigned identity: {selectedDefinition?.agentId ?? "Not available"}. Evolution Agent remains advisory-only and cannot receive executable tasks.</p>
        <label>Objective
          <textarea value={objective} onChange={event => setObjective(event.target.value)} rows={3} maxLength={500}
            placeholder="Describe one bounded finance research or review task." required />
        </label>
        <label>Structured input · JSON
          <textarea value={inputJson} onChange={event => setInputJson(event.target.value)} rows={4} maxLength={12000}
            spellCheck={false} placeholder="{}" />
          <small>Up to 12 KB. Credential fields and secret values are rejected.</small>
          <small>For Data Scout, a bounded 2–3 source bundle uses distinct official hosts. Example: <code>{'{"query":"RBI policy and SEBI regulation","sourceUrls":["https://rbi.org.in/","https://sebi.gov.in/"]}'}</code>. This collects source text only; it does not run AI analysis.</small>
        </label>
        <div className="mc-actions">
          <button className="btn primary" type="submit" disabled={submitting || !objective.trim()}>
            {submitting ? "Saving to cloud…" : "Save task to cloud queue"}
          </button>
          <button className="btn" type="button" onClick={() => void refresh()} disabled={loading || submitting || Boolean(busyJobId)}>
            {loading ? "Refreshing…" : "Refresh queue"}
          </button>
        </div>
      </form>

      {error && <p className="tiny" role="alert">{error}</p>}
      <p className="tiny muted" role="status" aria-live="polite">{message}</p>

      <div className="mc-cloud-queue-list" aria-label="Recent cloud tasks">
        {loading && jobs.length === 0 && <p className="tiny muted">Loading account queue…</p>}
        {!loading && jobs.length === 0 && <p className="tiny muted">No saved cloud tasks yet.</p>}
        {jobs.map(job => (
          <article className="mc-cloud-queue-row" key={job.job_id}>
            <div className="mc-cloud-queue-row-head">
              <div>
                <strong>{AGENT_OS_CLOUD_JOB_TYPES[job.task_type as keyof typeof AGENT_OS_CLOUD_JOB_TYPES]?.label ?? job.task_type}</strong>
                <small>{job.requested_agent_id} · {job.job_id.slice(0, 8)} · {displayTime(job.created_at)}</small>
              </div>
              <span className={"badge " + (job.status === "queued" ? "amber" : "success")}>{job.status}</span>
            </div>
            <p>{job.objective}</p>
            <small>Execution policy: {job.execution_policy}</small>
            <div className="mc-cloud-queue-events">
              {(eventsByJob.get(job.job_id) ?? []).map(item => (
                <small key={item.event_id}>{item.event_type} · {displayTime(item.created_at)}</small>
              ))}
            </div>
            {job.status === "queued" && (
              <button className="btn" type="button" disabled={busyJobId === job.job_id || submitting}
                onClick={() => void cancelTask(job.job_id)}>
                {busyJobId === job.job_id ? "Cancelling…" : "Cancel queued task"}
              </button>
            )}
          </article>
        ))}
      </div>

      <p className="tiny muted">No task is claimed, executed, retried or scheduled by this release. No hosted worker, model provider, trade tool or service credential is enabled. Queue writes and cancellation require the active Neon Auth session; PostgreSQL RLS remains the owner boundary.</p>
    </section>
  );
}
