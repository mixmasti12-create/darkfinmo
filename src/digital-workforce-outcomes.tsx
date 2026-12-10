import { useCallback, useEffect, useState } from "react";
import { authConfigured, neonClient } from "./auth-client";
import { loadEntityState } from "./autonomous-entity-store";
import { listCanonicalEntityCoreTasks } from "./entity-core-task-ledger";
import { createEntityCoreOutcomeReport } from "./entity-core-outcome-report.mjs";
import { getBrowserAgentOSClient } from "./browser-agent-os/client";
import {
  isNativeDeviceRunnerAvailable,
  requestNativeLocalAgentOS,
} from "./device-runner-native";
import "./digital-workforce-outcomes.css";

type AgentMetric = {
  agentId: string;
  displayName: string;
  completed: number;
  riskVerified: number;
  unverified: number;
  reviewsPassed: number;
  reviewsFailed: number;
  sampleMayBeTruncated: boolean;
};

type RuntimeOutcome = {
  runtime: "node-agent-os" | "browser-agent-os" | "entity-core";
  title: string;
  scope: string;
  unitLabel: string;
  generatedAt: string | null;
  sampled: number;
  completed: number;
  riskVerified: number;
  unverified: number;
  reviewsPassed: number;
  reviewsFailed: number;
  sampleMayBeTruncated: boolean;
  agents: AgentMetric[];
  interpretation: string;
};

type RuntimeLoad =
  | { status: "available"; outcome: RuntimeOutcome }
  | { status: "unavailable"; runtime: RuntimeOutcome["runtime"]; title: string; reason: string };

type JsonRecord = Record<string, unknown>;

const ROLE_NAMES: Record<string, string> = {
  commander: "Commander",
  "data-scout": "Data Scout",
  "quant-strategist": "Quant Strategist",
  "risk-auditor": "Risk Auditor",
  "ux-intelligence": "UX Intelligence",
  "evolution-agent": "Evolution Agent",
};

function isRecord(value: unknown): value is JsonRecord {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function numberValue(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0
    ? Math.floor(value)
    : 0;
}

function textValue(value: unknown, fallback: string): string {
  return typeof value === "string" && value.trim() ? value.trim() : fallback;
}

function metricRows(
  rows: unknown,
  fields: {
    completed: string;
    verified: string;
    unverified: string;
    reviewsPassed: string;
    reviewsFailed: string;
  },
): AgentMetric[] {
  if (!Array.isArray(rows)) return [];
  return rows.flatMap((value) => {
    if (!isRecord(value) || typeof value.agentId !== "string") return [];
    const agentId = value.agentId;
    return [{
      agentId,
      displayName: textValue(value.displayName, ROLE_NAMES[agentId] ?? agentId),
      completed: numberValue(value[fields.completed]),
      riskVerified: numberValue(value[fields.verified]),
      unverified: numberValue(value[fields.unverified]),
      reviewsPassed: numberValue(value[fields.reviewsPassed]),
      reviewsFailed: numberValue(value[fields.reviewsFailed]),
      sampleMayBeTruncated: value.sampleMayBeTruncated === true,
    }];
  });
}

function total(rows: AgentMetric[], key: keyof AgentMetric): number {
  return rows.reduce((sum, row) => sum + numberValue(row[key]), 0);
}

function nodeOutcome(value: unknown): RuntimeOutcome {
  if (!isRecord(value) || value.scope !== "finance_only" || !isRecord(value.operationalOutcomeSample)) {
    throw new Error("Node Agent OS did not return its finance-only outcome report.");
  }
  const sample = value.operationalOutcomeSample;
  const sampling = isRecord(sample.sampling) ? sample.sampling : {};
  const outerSampling = isRecord(value.sampling) ? value.sampling : {};
  const rows = metricRows(sample.agentMetrics, {
    completed: "completedDeliverableCount",
    verified: "invocationBoundRiskVerifiedDeliverableCount",
    unverified: "unverifiedCompletedDeliverableCount",
    reviewsPassed: "riskReviewPassedReceiptCount",
    reviewsFailed: "riskReviewFailedReceiptCount",
  });
  if (!rows.length) throw new Error("Node Agent OS returned no agent outcome rows.");
  return {
    runtime: "node-agent-os",
    title: "Node Agent OS · Termux",
    scope: "Finance-only · Node SQLite ledger",
    unitLabel: "completed deliverables",
    generatedAt: typeof value.generatedAt === "string" ? value.generatedAt : null,
    sampled: numberValue(sample.sampledMissionCount),
    completed: total(rows, "completed"),
    riskVerified: total(rows, "riskVerified"),
    unverified: total(rows, "unverified"),
    reviewsPassed: total(rows, "reviewsPassed"),
    reviewsFailed: total(rows, "reviewsFailed"),
    sampleMayBeTruncated: sampling.sampleMayBeTruncated === true
      || outerSampling.sampleMayBeTruncated === true,
    agents: rows,
    interpretation: textValue(value.interpretation, "Node Agent OS reports only its own bounded local ledger."),
  };
}

function browserOutcome(value: unknown): RuntimeOutcome {
  if (!isRecord(value) || value.runtime !== "browser-agent-os" || value.scope !== "finance_only") {
    throw new Error("Browser Agent OS did not return its finance-only outcome report.");
  }
  const sampling = isRecord(value.sampling) ? value.sampling : {};
  const rows = metricRows(value.agentMetrics, {
    completed: "completedDeliverableCount",
    verified: "invocationBoundRiskVerifiedDeliverableCount",
    unverified: "unverifiedCompletedDeliverableCount",
    reviewsPassed: "riskReviewPassedReceiptCount",
    reviewsFailed: "riskReviewFailedReceiptCount",
  });
  if (!rows.length) throw new Error("Browser Agent OS returned no agent outcome rows.");
  return {
    runtime: "browser-agent-os",
    title: "Browser Agent OS",
    scope: "Finance-only · this browser profile's IndexedDB",
    unitLabel: "completed deliverables",
    generatedAt: typeof value.generatedAt === "string" ? value.generatedAt : null,
    sampled: numberValue(value.sampledMissionCount),
    completed: total(rows, "completed"),
    riskVerified: total(rows, "riskVerified"),
    unverified: total(rows, "unverified"),
    reviewsPassed: total(rows, "reviewsPassed"),
    reviewsFailed: total(rows, "reviewsFailed"),
    sampleMayBeTruncated: sampling.sampleMayBeTruncated === true,
    agents: rows,
    interpretation: textValue(value.interpretation, "Browser Agent OS reports only its own IndexedDB ledger."),
  };
}

function entityOutcome(value: unknown): RuntimeOutcome {
  if (!isRecord(value) || value.status !== "available" || value.runtime !== "entity-core") {
    const reason = isRecord(value) && typeof value.reason === "string" ? value.reason : "report_unavailable";
    throw new Error("Entity Core outcome report unavailable: " + reason.replace(/_/g, " ") + ".");
  }
  const sampling = isRecord(value.sampling) ? value.sampling : {};
  const rows = metricRows(value.agentMetrics, {
    completed: "completedStepCount",
    verified: "riskVerifiedStepCount",
    unverified: "unverifiedCompletedStepCount",
    reviewsPassed: "passedReviewCount",
    reviewsFailed: "failedReviewCount",
  });
  if (!rows.length) throw new Error("Entity Core returned no agent outcome rows.");
  return {
    runtime: "entity-core",
    title: "Entity Core",
    scope: "Authenticated account · local browser state",
    unitLabel: "completed specialist steps",
    generatedAt: typeof value.generatedAt === "string" ? value.generatedAt : null,
    sampled: numberValue(value.sampledTaskCount),
    completed: numberValue(value.completedStepDeliverableCount),
    riskVerified: numberValue(value.riskVerifiedStepCount),
    unverified: numberValue(value.unverifiedCompletedStepCount),
    reviewsPassed: numberValue(value.riskReviewPassedCount),
    reviewsFailed: numberValue(value.riskReviewFailedCount),
    sampleMayBeTruncated: sampling.sampleMayBeTruncated === true,
    agents: rows,
    interpretation: textValue(value.interpretation, "Entity Core reports only account-linked records in this browser profile."),
  };
}

function formatDate(value: string | null): string {
  if (!value || !Number.isFinite(Date.parse(value))) return "Timestamp not reported";
  return new Date(value).toLocaleString();
}

async function loadNodeOutcome(): Promise<RuntimeLoad> {
  if (!isNativeDeviceRunnerAvailable()) {
    return {
      status: "unavailable",
      runtime: "node-agent-os",
      title: "Node Agent OS · Termux",
      reason: "Available only inside the Android companion when its paired Termux Node Agent OS is running.",
    };
  }
  try {
    const report = await requestNativeLocalAgentOS("/performance", "GET");
    return { status: "available", outcome: nodeOutcome(report) };
  } catch (error) {
    return {
      status: "unavailable",
      runtime: "node-agent-os",
      title: "Node Agent OS · Termux",
      reason: error instanceof Error ? error.message : "The paired Node Agent OS could not be read.",
    };
  }
}

async function loadBrowserOutcome(): Promise<RuntimeLoad> {
  try {
    const report = await getBrowserAgentOSClient().request<JsonRecord>("/performance/outcomes", "GET");
    return { status: "available", outcome: browserOutcome(report) };
  } catch (error) {
    return {
      status: "unavailable",
      runtime: "browser-agent-os",
      title: "Browser Agent OS",
      reason: error instanceof Error ? error.message : "Browser Agent OS could not be read.",
    };
  }
}

async function loadEntityOutcome(): Promise<RuntimeLoad> {
  if (!authConfigured || !neonClient) {
    return { status: "unavailable", runtime: "entity-core", title: "Entity Core", reason: "Sign in to read the account-linked Entity Core outcome report." };
  }
  try {
    const session = await neonClient.auth.getSession();
    const accountId = session.data?.user?.id;
    if (session.error || typeof accountId !== "string" || !accountId) {
      return { status: "unavailable", runtime: "entity-core", title: "Entity Core", reason: "Sign in to read the account-linked Entity Core outcome report." };
    }
    const [state, ledger] = await Promise.all([
      loadEntityState(),
      listCanonicalEntityCoreTasks(80),
    ]);
    if (ledger.status !== "listed" || !Array.isArray(ledger.tasks)) {
      return {
        status: "unavailable",
        runtime: "entity-core",
        title: "Entity Core",
        reason: "The authenticated account task ledger is unavailable; Entity Core metrics are not inferred from local-only tasks.",
      };
    }
    const report = createEntityCoreOutcomeReport({
      state,
      accountId,
      canonicalTasks: ledger.tasks,
    });
    return { status: "available", outcome: entityOutcome(report) };
  } catch (error) {
    return {
      status: "unavailable",
      runtime: "entity-core",
      title: "Entity Core",
      reason: error instanceof Error ? error.message : "Entity Core outcome reporting failed.",
    };
  }
}

function OutcomeCard({ result }: { result: RuntimeLoad }) {
  if (result.status !== "available") {
    return (
      <article className="dwo-card" data-runtime={result.runtime}>
        <div className="dwo-card-head">
          <div><h4>{result.title}</h4><p>{result.reason}</p></div>
          <span className="dwo-status is-unavailable">Unavailable</span>
        </div>
      </article>
    );
  }
  const outcome = result.outcome;
  return (
    <article className="dwo-card" data-runtime={outcome.runtime}>
      <div className="dwo-card-head">
        <div><h4>{outcome.title}</h4><p>{outcome.scope}</p></div>
        <span className="dwo-status is-available">Available</span>
      </div>
      <div className="dwo-metrics">
        <div><span>Sampled missions / tasks</span><strong>{outcome.sampled.toLocaleString()}</strong></div>
        <div><span>{outcome.unitLabel}</span><strong>{outcome.completed.toLocaleString()}</strong></div>
        <div><span>Risk-verified</span><strong>{outcome.riskVerified.toLocaleString()}</strong></div>
        <div><span>Unverified completed</span><strong>{outcome.unverified.toLocaleString()}</strong></div>
      </div>
      <div className="dwo-review-line">
        Risk review receipts: {outcome.reviewsPassed.toLocaleString()} passed · {outcome.reviewsFailed.toLocaleString()} rejected
      </div>
      <div className="dwo-agent-list" aria-label={outcome.title + " agent outcomes"}>
        {outcome.agents.map((agent) => (
          <div className="dwo-agent-row" key={agent.agentId}>
            <strong>{agent.displayName}</strong>
            <span>{agent.completed} completed · {agent.riskVerified} verified · {agent.unverified} unverified</span>
            {agent.agentId === "risk-auditor" ? (
              <small>{agent.reviewsPassed} reviews passed · {agent.reviewsFailed} rejected</small>
            ) : null}
            {agent.sampleMayBeTruncated ? <small>Agent sample may be truncated.</small> : null}
          </div>
        ))}
      </div>
      <div className="dwo-card-foot">
        <span>Generated {formatDate(outcome.generatedAt)}</span>
        <span>{outcome.sampleMayBeTruncated ? "Bounded sample may be truncated" : "Bounded recent sample"}</span>
      </div>
    </article>
  );
}

export function DigitalWorkforceOutcomes() {
  const [loading, setLoading] = useState(false);
  const [loadedAt, setLoadedAt] = useState<string | null>(null);
  const [results, setResults] = useState<RuntimeLoad[] | null>(null);
  const [error, setError] = useState("");

  const refresh = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const next = await Promise.all([
        loadNodeOutcome(),
        loadBrowserOutcome(),
        loadEntityOutcome(),
      ]);
      setResults(next);
      setLoadedAt(new Date().toISOString());
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Workforce outcome refresh failed.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);

  return (
    <section className="dwo-panel" aria-labelledby="dwo-title" aria-busy={loading}>
      <div className="dwo-heading">
        <div>
          <span className="dwo-eyebrow">Owner view · read-only</span>
          <h3 id="dwo-title">Digital Workforce outcomes</h3>
          <p>Each runtime reports from its own ledger. These reports are not merged and do not expose private memory or task content.</p>
        </div>
        <button type="button" className="btn btn-secondary" onClick={() => void refresh()} disabled={loading}>
          {loading ? "Refreshing…" : "Refresh outcomes"}
        </button>
      </div>
      {loading && !results ? <p className="dwo-message" role="status">Reading the three runtime-owned reports…</p> : null}
      {error ? <p className="dwo-error" role="alert">{error}</p> : null}
      {results ? <div className="dwo-grid">
        {results.map((result) => <OutcomeCard key={result.status === "available" ? result.outcome.runtime : result.runtime} result={result} />)}
      </div> : null}
      <div className="dwo-footnote">
        <p>These are bounded operational-integrity indicators, not human-equivalent employee ratings, factual-truth scores, investment-performance measures or proof of model quality. A passed Risk receipt verifies the recorded lineage and checks only; it does not establish publisher authenticity, source independence or the truth of the underlying claim.</p>
        {loadedAt ? <small>Owner view refreshed {formatDate(loadedAt)} · no cross-runtime totals calculated.</small> : null}
      </div>
    </section>
  );
}
