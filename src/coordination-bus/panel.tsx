import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { getBrowserCoordinationBusClient } from "./client";
import { getBrowserAgentOSClient } from "../browser-agent-os/client";
import {
  createNativeNodeAgentOSHandoffMission,
  dispatchNativeNodeAgentHandoffTask,
  isNativeDeviceRunnerAvailable,
  requestNativeLocalAgentOS,
} from "../device-runner-native";
import { reconcileEntityCoreMissionTerminalReceipt } from "../entity-core-mission-terminal-reconciliation.mjs";
import type { EntityCoreMissionTerminalReconciliationResult } from "../entity-core-mission-terminal-reconciliation.mjs";
import type { EntityTaskRecord } from "../autonomous-entity-core";
import type { CoordinationKnowledgeKind, CoordinationMessageType, CoordinationSystem } from "./protocol.mjs";
import "./panel.css";

type AgentId = "commander" | "data-scout" | "quant-strategist" | "risk-auditor" | "ux-intelligence";
type CoordinationMessage = {
  messageId: string;
  senderSystem: CoordinationSystem;
  senderId: string;
  recipientSystem: CoordinationSystem;
  recipientId: string;
  messageType: CoordinationMessageType;
  subject: string;
  body: string;
  missionRef: string | null;
  entityTaskRef?: string | null;
  status: "pending" | "read" | "completed" | "rejected" | "expired";
  createdAt: string;
  expiresAt?: string | null;
};
type DispatchOutcomeReceipt = {
  receiptId: string;
  sourceMessageId: string;
  sourceRuntime: "entity-core";
  sourceTaskRef: { runtime: "entity-core"; kind: "task"; id: string };
  sourceMessageRef: { runtime: "entity-core"; kind: "message"; id: string };
  targetRuntime: "browser-agent-os" | "node-agent-os";
  targetRecipientId: "commander";
  outcome: "accepted" | "rejected" | "expired";
  targetMissionRef: { runtime: "browser-agent-os" | "node-agent-os"; kind: "mission"; id: string } | null;
  decidedAt: string;
  expiresAt: string | null;
};
type DispatchCheckpoint = {
  sourceCoordinationMessageId: string;
  outcome: "awaiting_source_receipt" | "accepted" | "rejected" | "expired";
  sourceReceiptId: string | null;
  stage: string;
};
type NodeHandoffTaskSummary = {
  taskId: string;
  agentId: string;
  taskType: string;
  status: string;
  verificationStatus?: string;
  outputHash?: string | null;
  targetTaskId?: string | null;
  sourceCandidateId?: string | null;
  observationHash?: string | null;
};
type NodeQuantSourceCandidate = {
  sourceTaskId: string;
  candidateId: string;
  sourceFactId: string;
  entityKey: string;
  metricKey: string;
  metricPhrase: string;
  reportingPeriodKey: string;
  baseValue: number;
  unitKey: string;
  sourceDomain: string;
  sourceUrl: string;
  retrievedAtUtc: string;
  status: "candidate_unverified";
  claimTruthStatus: "not_assessed";
  sourceIndependenceStatus: "not_assessed";
  interpretation: "illustrative_sensitivity_not_forecast";
};
type NodeMissionCloseoutReadiness = {
  status: string;
  readyForCommanderReview: boolean;
  missionCompletionChanged: false;
  taskCount: number;
  deliverableCount: number;
  verifiedDeliverableCount: number;
  pendingTaskCount: number;
  failedTaskCount: number;
  pendingDeliverableCount: number;
  unverifiedCompletedDeliverableCount: number;
  riskReviewTaskCount: number;
  completedRiskReviewTaskCount: number;
  criticalVetoOpen: boolean;
  staleEvidenceCount: number;
};
type NodeHandoffMissionSnapshot = {
  missionId: string;
  sourceEntityTaskId: string;
  sourceCoordinationMessageId: string;
  sourceDispatchReceiptId: string;
  tasks: NodeHandoffTaskSummary[];
  quantSourceCandidates: NodeQuantSourceCandidate[];
  closeoutReadiness: NodeMissionCloseoutReadiness | null;
};
type KnowledgeEntry = {
  entryId: string;
  authorSystem: CoordinationSystem;
  authorId: string;
  kind: CoordinationKnowledgeKind;
  title: string;
  summary: string;
  evidenceRefs: string[];
  tags: string[];
  sourceUrl: string | null;
  missionRef: string | null;
  verificationStatus: "unverified";
  status: "active" | "withdrawn";
  createdAt: string;
};

const AGENTS: Array<{ id: AgentId; name: string }> = [
  { id: "commander", name: "Commander" },
  { id: "data-scout", name: "Data Scout" },
  { id: "quant-strategist", name: "Quant Strategist" },
  { id: "risk-auditor", name: "Risk Auditor" },
  { id: "ux-intelligence", name: "UX Intelligence" },
];
const MESSAGE_TYPES: Array<{ value: CoordinationMessageType; label: string }> = [
  { value: "handoff", label: "Work handoff" },
  { value: "question", label: "Question" },
  { value: "review-request", label: "Review request" },
  { value: "status", label: "Status update" },
];
const KNOWLEDGE_KINDS: Array<{ value: CoordinationKnowledgeKind; label: string }> = [
  { value: "unverified-lead", label: "Unverified source lead" },
  { value: "observation", label: "Observation" },
  { value: "calculation", label: "Calculation record" },
  { value: "review-note", label: "Review note" },
  { value: "operational-note", label: "Operational note" },
];

function actorName(system: CoordinationSystem, id: string): string {
  if (system === "entity-core") return "Entity Core";
  if (system === "node-agent-os") return id === "commander" ? "Node Agent OS Commander" : "Node Agent OS";
  return AGENTS.find((agent) => agent.id === id)?.name ?? id;
}
function readableDate(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Date not recorded" : date.toLocaleString();
}
function errorText(error: unknown): string {
  return error instanceof Error ? error.message : "Coordination bus request failed.";
}

type CoordinationPanelProps = {
  system: CoordinationSystem;
  entityTasks?: readonly EntityTaskRecord[];
  onTerminalReceiptReconciled?: (result: EntityCoreMissionTerminalReconciliationResult) => Promise<void>;
  onNodeMissionHandoffAccepted?: (input: {
    taskId: string;
    coordinationMessageId: string;
    missionId: string;
  }) => Promise<void>;
};

export function CoordinationPanel({
  system,
  entityTasks = [],
  onTerminalReceiptReconciled,
  onNodeMissionHandoffAccepted,
}: CoordinationPanelProps) {
  const client = useMemo(() => getBrowserCoordinationBusClient(), []);
  const [activeView, setActiveView] = useState<"messages" | "knowledge">("messages");
  const [messages, setMessages] = useState<CoordinationMessage[]>([]);
  const [entries, setEntries] = useState<KnowledgeEntry[]>([]);
  const [dispatchReceipts, setDispatchReceipts] = useState<DispatchOutcomeReceipt[]>([]);
  const [dispatchCheckpoints, setDispatchCheckpoints] = useState<DispatchCheckpoint[]>([]);
  const [nodeMissionSnapshots, setNodeMissionSnapshots] = useState<Record<string, NodeHandoffMissionSnapshot>>({});
  const [nodeQuantSourceCandidateSelections, setNodeQuantSourceCandidateSelections] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [health, setHealth] = useState("Checking local coordination storage…");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [nodeQuantInputJson, setNodeQuantInputJson] = useState(
    JSON.stringify({
      toolId: "quant.decimal.calculate",
      toolInput: { operation: "percent_change", fromValue: 100, toValue: 110 },
    }, null, 2),
  );
  const [nodeUxObservation, setNodeUxObservation] = useState("");

  const [agentIdentity, setAgentIdentity] = useState<AgentId>("commander");
  const [recipientAgent, setRecipientAgent] = useState<AgentId>("commander");
  const [messageType, setMessageType] = useState<CoordinationMessageType>("handoff");
  const [messageSubject, setMessageSubject] = useState("");
  const [messageBody, setMessageBody] = useState("");
  const [missionRef, setMissionRef] = useState("");

  const [knowledgeKind, setKnowledgeKind] = useState<CoordinationKnowledgeKind>("operational-note");
  const [knowledgeTitle, setKnowledgeTitle] = useState("");
  const [knowledgeSummary, setKnowledgeSummary] = useState("");
  const [knowledgeEvidenceRefs, setKnowledgeEvidenceRefs] = useState("");
  const [knowledgeTags, setKnowledgeTags] = useState("");
  const [knowledgeSourceUrl, setKnowledgeSourceUrl] = useState("");
  const [knowledgeMissionRef, setKnowledgeMissionRef] = useState("");

  const actorId = system === "entity-core" ? "entity-core" : agentIdentity;

  const refresh = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [messageData, knowledgeData, receiptData] = await Promise.all([
        client.request<{ messages: CoordinationMessage[] }>("/messages?system=" + system + "&limit=150"),
        client.request<{ entries: KnowledgeEntry[] }>("/knowledge?limit=150"),
        client.request<{ receipts: DispatchOutcomeReceipt[] }>("/dispatch-receipts?limit=150"),
      ]);
      setMessages(Array.isArray(messageData.messages) ? messageData.messages : []);
      setEntries(Array.isArray(knowledgeData.entries) ? knowledgeData.entries : []);
      setDispatchReceipts(Array.isArray(receiptData.receipts) ? receiptData.receipts : []);
      if (system === "agent-os") {
        try {
          const agentClient = getBrowserAgentOSClient();
          await agentClient.health();
          const checkpointData = await agentClient.request<{ checkpoints: DispatchCheckpoint[] }>("/dispatch-checkpoints?limit=150");
          setDispatchCheckpoints(Array.isArray(checkpointData.checkpoints) ? checkpointData.checkpoints : []);
        } catch {
          setDispatchCheckpoints([]);
        }
      } else {
        setDispatchCheckpoints([]);
      }
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setLoading(false);
    }
  }, [client, system]);

  useEffect(() => {
    let active = true;
    void client.request<Record<string, unknown>>("/health").then((result) => {
      if (!active) return;
      const mode = result.mode === "browser_local" ? "Browser-local IndexedDB" : "Local coordination storage";
      const notify = result.notifications === "broadcast_channel" ? "live cross-workspace notifications available" : "manual refresh mode";
      setHealth(mode + " · " + notify);
    }).catch((caught) => {
      if (active) setHealth(errorText(caught));
    });
    const unsubscribe = client.subscribe(() => { if (active) void refresh(); });
    void refresh();
    return () => {
      active = false;
      unsubscribe();
    };
  }, [client, refresh]);

  useEffect(() => {
    if (system !== "entity-core" || !isNativeDeviceRunnerAvailable()) {
      setNodeMissionSnapshots({});
      return;
    }
    const accepted = messages.flatMap((message) => {
      if (message.senderSystem !== "entity-core" || message.recipientSystem !== "node-agent-os"
        || message.recipientId !== "commander" || message.messageType !== "handoff"
        || message.status !== "completed" || !message.entityTaskRef || !message.missionRef) return [];
      const receipt = dispatchReceipts.find((item) => item.sourceMessageId === message.messageId);
      if (!receipt || receipt.outcome !== "accepted" || receipt.targetRuntime !== "node-agent-os"
        || receipt.targetMissionRef?.runtime !== "node-agent-os"
        || receipt.targetMissionRef.id !== message.missionRef) return [];
      return [{
        missionId: receipt.targetMissionRef.id,
        sourceEntityTaskId: message.entityTaskRef,
        sourceCoordinationMessageId: message.messageId,
        sourceDispatchReceiptId: receipt.receiptId,
      }];
    }).slice(-20);
    if (accepted.length === 0) {
      setNodeMissionSnapshots({});
      return;
    }
    let active = true;
    void Promise.all(accepted.map(async (origin) => {
      try {
        const response = await requestNativeLocalAgentOS(
          ("/missions/" + origin.missionId + "/handoff") as `/missions/${string}/handoff`,
          "GET",
        );
        const mission = response.mission as Record<string, unknown> | undefined;
        if (!mission || mission.missionId !== origin.missionId
          || mission.targetRuntime !== "node-agent-os"
          || mission.sourceEntityTaskId !== origin.sourceEntityTaskId
          || mission.sourceCoordinationMessageId !== origin.sourceCoordinationMessageId
          || mission.sourceDispatchReceiptId !== origin.sourceDispatchReceiptId
          || !Array.isArray(mission.tasks)) return null;
        const tasks = mission.tasks.flatMap((value): NodeHandoffTaskSummary[] => {
          if (!value || typeof value !== "object" || Array.isArray(value)) return [];
          const task = value as Record<string, unknown>;
          if (typeof task.taskId !== "string" || typeof task.agentId !== "string"
            || typeof task.taskType !== "string" || typeof task.status !== "string") return [];
          return [{
            taskId: task.taskId,
            agentId: task.agentId,
            taskType: task.taskType,
            status: task.status,
            ...(typeof task.verificationStatus === "string" ? { verificationStatus: task.verificationStatus } : {}),
            ...(typeof task.outputHash === "string" ? { outputHash: task.outputHash } : {}),
            ...(typeof task.targetTaskId === "string" ? { targetTaskId: task.targetTaskId } : {}),
            ...(typeof task.sourceCandidateId === "string" ? { sourceCandidateId: task.sourceCandidateId } : {}),
          }];
        });
        const quantSourceCandidates = Array.isArray(mission.quantSourceCandidates)
          ? mission.quantSourceCandidates.flatMap((value): NodeQuantSourceCandidate[] => {
            if (!value || typeof value !== "object" || Array.isArray(value)) return [];
            const candidate = value as Record<string, unknown>;
            if (typeof candidate.sourceTaskId !== "string"
              || typeof candidate.candidateId !== "string" || !/^claim_[a-f0-9]{20}$/.test(candidate.candidateId)
              || typeof candidate.sourceFactId !== "string" || !/^[A-Za-z0-9_-]{1,100}$/.test(candidate.sourceFactId)
              || typeof candidate.entityKey !== "string" || typeof candidate.metricKey !== "string"
              || typeof candidate.metricPhrase !== "string" || typeof candidate.reportingPeriodKey !== "string"
              || typeof candidate.baseValue !== "number" || !Number.isFinite(candidate.baseValue) || candidate.baseValue <= 0
              || typeof candidate.unitKey !== "string" || typeof candidate.sourceDomain !== "string"
              || typeof candidate.sourceUrl !== "string" || !candidate.sourceUrl.startsWith("https://")
              || typeof candidate.retrievedAtUtc !== "string"
              || candidate.status !== "candidate_unverified" || candidate.claimTruthStatus !== "not_assessed"
              || candidate.sourceIndependenceStatus !== "not_assessed"
              || candidate.interpretation !== "illustrative_sensitivity_not_forecast") return [];
            return [{
              sourceTaskId: candidate.sourceTaskId,
              candidateId: candidate.candidateId,
              sourceFactId: candidate.sourceFactId,
              entityKey: candidate.entityKey,
              metricKey: candidate.metricKey,
              metricPhrase: candidate.metricPhrase,
              reportingPeriodKey: candidate.reportingPeriodKey,
              baseValue: candidate.baseValue,
              unitKey: candidate.unitKey,
              sourceDomain: candidate.sourceDomain,
              sourceUrl: candidate.sourceUrl,
              retrievedAtUtc: candidate.retrievedAtUtc,
              status: "candidate_unverified",
              claimTruthStatus: "not_assessed",
              sourceIndependenceStatus: "not_assessed",
              interpretation: "illustrative_sensitivity_not_forecast",
            }];
          })
          : [];
        const readinessValue = mission.closeoutReadiness;
        const closeoutReadiness = readinessValue && typeof readinessValue === "object"
          && !Array.isArray(readinessValue) ? (() => {
            const value = readinessValue as Record<string, unknown>;
            const count = (key: string) => Number.isSafeInteger(value[key]) && (value[key] as number) >= 0
              ? value[key] as number : 0;
            if (typeof value.status !== "string" || typeof value.readyForCommanderReview !== "boolean"
              || value.missionCompletionChanged !== false || typeof value.criticalVetoOpen !== "boolean") return null;
            return {
              status: value.status,
              readyForCommanderReview: value.readyForCommanderReview,
              missionCompletionChanged: false as const,
              taskCount: count("taskCount"),
              deliverableCount: count("deliverableCount"),
              verifiedDeliverableCount: count("verifiedDeliverableCount"),
              pendingTaskCount: count("pendingTaskCount"),
              failedTaskCount: count("failedTaskCount"),
              pendingDeliverableCount: count("pendingDeliverableCount"),
              unverifiedCompletedDeliverableCount: count("unverifiedCompletedDeliverableCount"),
              riskReviewTaskCount: count("riskReviewTaskCount"),
              completedRiskReviewTaskCount: count("completedRiskReviewTaskCount"),
              criticalVetoOpen: value.criticalVetoOpen,
              staleEvidenceCount: count("staleEvidenceCount"),
            };
          })() : null;
        return {
          missionId: origin.missionId,
          sourceEntityTaskId: origin.sourceEntityTaskId,
          sourceCoordinationMessageId: origin.sourceCoordinationMessageId,
          sourceDispatchReceiptId: origin.sourceDispatchReceiptId,
          tasks,
          quantSourceCandidates,
          closeoutReadiness,
        } satisfies NodeHandoffMissionSnapshot;
      } catch {
        return null;
      }
    })).then((rows) => {
      if (!active) return;
      setNodeMissionSnapshots(Object.fromEntries(rows
        .filter((row): row is NodeHandoffMissionSnapshot => row !== null)
        .map((row) => [row.missionId, row])));
    });
    return () => { active = false; };
  }, [dispatchReceipts, messages, system]);

  const sendMessage = useCallback(async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!messageSubject.trim() || !messageBody.trim()) return;
    setBusy(true); setError(""); setNotice("");
    try {
      await client.request("/messages", "POST", {
        senderSystem: system,
        senderId: actorId,
        recipientSystem: system === "entity-core" ? "agent-os" : "entity-core",
        recipientId: system === "entity-core" ? recipientAgent : "entity-core",
        messageType,
        subject: messageSubject.trim(),
        body: messageBody.trim(),
        missionRef: missionRef.trim() || null,
      });
      setMessageSubject("");
      setMessageBody("");
      setNotice("Message saved to the local inbox. It has not been executed or answered by an agent.");
      await refresh();
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setBusy(false);
    }
  }, [actorId, client, messageBody, messageSubject, messageType, missionRef, recipientAgent, refresh, system]);

  const syncTargetDispatchCheckpoint = useCallback(async (
    message: CoordinationMessage,
    receipt: DispatchOutcomeReceipt,
  ) => {
    if (system !== "agent-os" || agentIdentity !== "commander") {
      throw new Error("Only the active Commander workspace can reconcile a Finance dispatch receipt.");
    }
    if (!message.entityTaskRef || receipt.sourceMessageId !== message.messageId) {
      throw new Error("The dispatch receipt does not match this exact Entity Core handoff.");
    }
    const agentClient = getBrowserAgentOSClient();
    await agentClient.health();
    return agentClient.request("/dispatch-checkpoints/reconcile", "POST", {
      sourceEntityTaskId: message.entityTaskRef,
      sourceCoordinationMessageId: message.messageId,
      receiptId: receipt.receiptId,
      outcome: receipt.outcome,
      targetMissionId: receipt.targetMissionRef?.id ?? null,
    });
  }, [agentIdentity, system]);

  const acceptFinanceHandoff = useCallback(async (message: CoordinationMessage) => {
    if (system !== "agent-os" || agentIdentity !== "commander"
      || message.senderSystem !== "entity-core" || message.recipientSystem !== "agent-os"
      || message.recipientId !== "commander" || message.messageType !== "handoff"
      || !message.entityTaskRef
      || !["pending", "read", "completed"].includes(message.status)) return;

    setBusy(true); setError(""); setNotice("");
    try {
      const agentClient = getBrowserAgentOSClient();
      await agentClient.health();
      const existing = await agentClient.request<{ missions: Array<{
        missionId: string;
        sourceCoordinationMessageId?: string | null;
        sourceEntityTaskId?: string | null;
      }> }>("/missions?limit=200");
      let mission = existing.missions.find((item) => item.sourceCoordinationMessageId === message.messageId);
      if (mission && mission.sourceEntityTaskId !== message.entityTaskRef) {
        throw new Error("The existing target mission is linked to a different Entity Core task.");
      }
      if (!mission) {
        if (message.status === "completed") {
          throw new Error("The accepted handoff has no committed target mission. It requires manual review rather than silent recreation.");
        }
        const firstLine = message.body.split(/\r?\n/, 1)[0] ?? "";
        const fromBody = firstLine.replace(/^User request:\s*/i, "").trim();
        const fromSubject = message.subject.replace(/^Finance & News request:\s*/i, "").trim();
        const objective = (fromBody || fromSubject || "Finance & News investigation from Entity Core").slice(0, 500);
        mission = await agentClient.request<{ missionId: string; sourceEntityTaskId?: string }>(
          "/missions", "POST", {
            objective,
            priority: 3,
            scope: "finance_only",
            sourceEntityTaskId: message.entityTaskRef,
            sourceCoordinationMessageId: message.messageId,
          },
        );
      }
      if (message.status === "completed" && message.missionRef !== mission.missionId) {
        throw new Error("The terminal source handoff points to a different target mission.");
      }
      const decision = await client.request<{ dispatchReceipt?: DispatchOutcomeReceipt }>(
        "/messages/status", "POST", {
          messageId: message.messageId,
          status: "completed",
          missionRef: mission.missionId,
          actorSystem: "agent-os",
          actorId: "commander",
        },
      );
      const receipt = decision.dispatchReceipt
        ?? (await client.request<{ receipts: DispatchOutcomeReceipt[] }>("/dispatch-receipts?limit=150"))
          .receipts.find((item) => item.sourceMessageId === message.messageId);
      if (!receipt || receipt.outcome !== "accepted") {
        throw new Error("The target mission exists, but its accepted source dispatch receipt could not be confirmed.");
      }
      await syncTargetDispatchCheckpoint(message, receipt);
      setNotice("Accepted as Finance & News mission " + mission.missionId
        + ". Source receipt and target recovery checkpoint are both persisted; no specialist has run yet.");
      await refresh();
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setBusy(false);
    }
  }, [agentIdentity, client, refresh, syncTargetDispatchCheckpoint, system]);

  const rejectFinanceHandoff = useCallback(async (message: CoordinationMessage) => {
    if (system !== "agent-os" || agentIdentity !== "commander"
      || message.senderSystem !== "entity-core" || message.recipientId !== "commander"
      || message.messageType !== "handoff" || !message.entityTaskRef
      || (message.status !== "pending" && message.status !== "read")) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const agentClient = getBrowserAgentOSClient();
      await agentClient.health();
      const existing = await agentClient.request<{ missions: Array<{ missionId: string; sourceCoordinationMessageId?: string | null }> }>("/missions?limit=200");
      if (existing.missions.some((item) => item.sourceCoordinationMessageId === message.messageId)) {
        throw new Error("A target mission already exists for this message. Resume acceptance recovery instead of rejecting it.");
      }
      const decision = await client.request<{ dispatchReceipt?: DispatchOutcomeReceipt }>("/messages/status", "POST", {
        messageId: message.messageId,
        status: "rejected",
        actorSystem: "agent-os",
        actorId: "commander",
      });
      const receipt = decision.dispatchReceipt;
      if (!receipt || receipt.outcome !== "rejected") throw new Error("The rejection was saved without a readable dispatch receipt.");
      await syncTargetDispatchCheckpoint(message, receipt);
      setNotice("Handoff rejected. The source receipt and target rejection checkpoint are persisted; no mission was created.");
      await refresh();
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setBusy(false);
    }
  }, [agentIdentity, client, refresh, syncTargetDispatchCheckpoint, system]);

  const expireFinanceHandoff = useCallback(async (message: CoordinationMessage) => {
    const expiresAt = typeof message.expiresAt === "string" ? Date.parse(message.expiresAt) : NaN;
    if (system !== "agent-os" || agentIdentity !== "commander"
      || message.senderSystem !== "entity-core" || message.recipientId !== "commander"
      || message.messageType !== "handoff" || !message.entityTaskRef
      || (message.status !== "pending" && message.status !== "read")
      || !Number.isFinite(expiresAt) || Date.now() < expiresAt) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const agentClient = getBrowserAgentOSClient();
      await agentClient.health();
      const existing = await agentClient.request<{ missions: Array<{ missionId: string; sourceCoordinationMessageId?: string | null }> }>("/missions?limit=200");
      if (existing.missions.some((item) => item.sourceCoordinationMessageId === message.messageId)) {
        throw new Error("A target mission already exists for this handoff. Resume acceptance recovery; it must not be expired out from under a committed mission.");
      }
      const decision = await client.request<{ dispatchReceipt?: DispatchOutcomeReceipt }>("/messages/status", "POST", {
        messageId: message.messageId,
        status: "expired",
        actorSystem: "agent-os",
        actorId: "commander",
      });
      const receipt = decision.dispatchReceipt;
      if (!receipt || receipt.outcome !== "expired") throw new Error("The expiry decision was saved without a readable dispatch receipt.");
      await syncTargetDispatchCheckpoint(message, receipt);
      setNotice("Expired handoff closed with a persisted source receipt and target checkpoint.");
      await refresh();
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setBusy(false);
    }
  }, [agentIdentity, client, refresh, syncTargetDispatchCheckpoint, system]);

  const syncDispatchReceipt = useCallback(async (message: CoordinationMessage) => {
    if (system !== "agent-os" || agentIdentity !== "commander") return;
    setBusy(true); setError(""); setNotice("");
    try {
      const receipt = dispatchReceipts.find((item) => item.sourceMessageId === message.messageId)
        ?? (await client.request<{ receipts: DispatchOutcomeReceipt[] }>("/dispatch-receipts?limit=150"))
          .receipts.find((item) => item.sourceMessageId === message.messageId);
      if (!receipt) throw new Error("No durable terminal dispatch receipt exists for this message.");
      await syncTargetDispatchCheckpoint(message, receipt);
      setNotice("Target checkpoint reconciled from receipt " + receipt.receiptId + ".");
      await refresh();
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setBusy(false);
    }
  }, [agentIdentity, client, dispatchReceipts, refresh, syncTargetDispatchCheckpoint, system]);

  const createNodeAgentHandoff = useCallback(async (message: CoordinationMessage, sourceTask: EntityTaskRecord) => {
    if (system !== "entity-core" || !onNodeMissionHandoffAccepted
      || message.senderSystem !== "entity-core"
      || message.recipientSystem !== "node-agent-os"
      || message.recipientId !== "commander"
      || message.messageType !== "handoff"
      || !message.entityTaskRef
      || sourceTask.taskId !== message.entityTaskRef
      || (sourceTask.status !== "waiting-for-approval" && sourceTask.status !== "delegated")
      || (message.status !== "pending" && message.status !== "read" && message.status !== "completed")) {
      throw new Error("This Node handoff is not eligible for native mission creation or recovery.");
    }

    setBusy(true); setError(""); setNotice("");
    try {
      const expectedReceiptId = "dispatch_receipt_" + message.messageId;
      let receipt = dispatchReceipts.find((candidate) => candidate.sourceMessageId === message.messageId) ?? null;
      let missionId: string;
      if (receipt) {
        if (receipt.outcome !== "accepted"
          || receipt.targetRuntime !== "node-agent-os"
          || receipt.targetMissionRef?.runtime !== "node-agent-os"
          || receipt.targetMissionRef.id !== message.missionRef
          || receipt.receiptId !== expectedReceiptId) {
          throw new Error("An existing dispatch receipt does not match this exact Node Agent OS handoff.");
        }
        missionId = receipt.targetMissionRef.id;
      } else {
        if (!isNativeDeviceRunnerAvailable()) {
          throw new Error("Open this handoff in the DarkFinMo Android companion to confirm Node mission creation.");
        }
        const objective = sourceTask.query.trim();
        const expiresAtEpochMs = typeof message.expiresAt === "string" ? Date.parse(message.expiresAt) : NaN;
        if (!objective || objective.length > 500) {
          throw new Error("The originating Entity Core request is outside the 500-character Node mission objective limit.");
        }
        if (!Number.isFinite(expiresAtEpochMs) || expiresAtEpochMs <= 0) {
          throw new Error("The Node handoff has no valid expiry timestamp; no mission can be created.");
        }
        const nativeResult = await createNativeNodeAgentOSHandoffMission({
          sourceEntityTaskId: sourceTask.taskId,
          sourceCoordinationMessageId: message.messageId,
          sourceDispatchReceiptId: expectedReceiptId,
          sourceMessageStatus: message.status as "pending" | "read" | "completed",
          expiresAtEpochMs,
          objective,
          subject: message.subject,
        });
        if (nativeResult.cancelled) {
          setNotice("Native confirmation cancelled. The Entity Core handoff remains pending and no Node mission was created.");
          return;
        }
        if (!nativeResult.approved || !nativeResult.missionId) {
          throw new Error("The Android companion did not confirm Node mission creation.");
        }
        missionId = nativeResult.missionId;
        const decision = await client.request<{ dispatchReceipt?: DispatchOutcomeReceipt }>(
          "/messages/status", "POST", {
            messageId: message.messageId,
            status: "completed",
            missionRef: missionId,
            actorSystem: "node-agent-os",
            actorId: "commander",
          },
        );
        receipt = decision.dispatchReceipt
          ?? (await client.request<{ receipts: DispatchOutcomeReceipt[] }>("/dispatch-receipts?limit=150"))
            .receipts.find((candidate) => candidate.sourceMessageId === message.messageId)
          ?? null;
        if (!receipt || receipt.receiptId !== expectedReceiptId
          || receipt.outcome !== "accepted"
          || receipt.targetRuntime !== "node-agent-os"
          || receipt.targetMissionRef?.runtime !== "node-agent-os"
          || receipt.targetMissionRef.id !== missionId) {
          throw new Error("The Node mission exists, but its exact source-owned accepted dispatch receipt could not be confirmed. Retry to recover the same mission.");
        }
      }

      await onNodeMissionHandoffAccepted({
        taskId: sourceTask.taskId,
        coordinationMessageId: message.messageId,
        missionId,
      });
      setNotice("Node Agent OS mission " + missionId
        + " is persisted and linked to Entity Core. No specialist tasks were created or started; execution remains a separate approval.");
      await refresh();
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setBusy(false);
    }
  }, [client, dispatchReceipts, onNodeMissionHandoffAccepted, refresh, system]);

  const dispatchNodeHandoffTask = useCallback(async (
    message: CoordinationMessage,
    sourceTask: EntityTaskRecord,
    agentId: "data-scout" | "quant-strategist" | "risk-auditor" | "ux-intelligence",
    targetTaskId?: string,
    calculation?: {
      toolId: "quant.decimal.calculate" | "quant.scenario.create";
      toolInput: Record<string, unknown>;
    },
    observation?: string,
    sourceCandidate?: NodeQuantSourceCandidate,
  ) => {
    const missionId = message.missionRef ?? "";
    const receipt = dispatchReceipts.find((item) => item.sourceMessageId === message.messageId);
    if (system !== "entity-core" || message.recipientSystem !== "node-agent-os"
      || message.recipientId !== "commander" || message.status !== "completed"
      || !message.entityTaskRef || sourceTask.taskId !== message.entityTaskRef
      || sourceTask.status !== "delegated" || sourceTask.linkedMissionId !== missionId
      || !receipt || receipt.outcome !== "accepted" || receipt.targetRuntime !== "node-agent-os"
      || receipt.targetMissionRef?.id !== missionId
      || receipt.receiptId !== "dispatch_receipt_" + message.messageId) {
      throw new Error("This specialist action is not linked to the exact accepted Node mission and delegated Entity Core task.");
    }
    if (!isNativeDeviceRunnerAvailable()) {
      throw new Error("Open this mission in the paired DarkFinMo Android companion to approve Node specialist work.");
    }
    const query = sourceTask.query.trim();
    if (agentId === "quant-strategist" && sourceCandidate) {
      const currentCandidate = nodeMissionSnapshots[missionId]?.quantSourceCandidates.find(item =>
        item.candidateId === sourceCandidate.candidateId && item.sourceFactId === sourceCandidate.sourceFactId
          && item.sourceTaskId === targetTaskId);
      if (!currentCandidate || calculation?.toolId !== "quant.scenario.create"
        || Object.keys(calculation.toolInput ?? {}).sort().join(",") !== "baseChangePercent,bullChangePercent,stressChangePercent") {
        throw new Error("A source-bound Quant sensitivity requires one current Risk-reviewed candidate and only bull/base/stress percentage changes.");
      }
    }
    if (agentId === "data-scout" && (!query || query.length > 240)) {
      throw new Error("The Data Scout query must contain 1–240 characters.");
    }
    if (agentId === "risk-auditor" && (!targetTaskId || !/^[A-Za-z0-9_-]{1,180}$/.test(targetTaskId))) {
      throw new Error("Risk Auditor requires the exact completed specialist task ID.");
    }
    if (agentId === "quant-strategist" && (!targetTaskId || !/^[A-Za-z0-9_-]{1,180}$/.test(targetTaskId)
      || !calculation || !["quant.decimal.calculate", "quant.scenario.create"].includes(calculation.toolId)
      || !calculation.toolInput || typeof calculation.toolInput !== "object" || Array.isArray(calculation.toolInput)
      || JSON.stringify(calculation).length > 4_096)) {
      throw new Error("Quant Strategist requires one exact Data Scout task and a bounded registered calculation input.");
    }
    const safeObservation = (observation ?? "").trim();
    const hasUnsafeControls = (value: string) => Array.from(value).some(character => {
      const code = character.charCodeAt(0);
      return code <= 8 || code === 11 || code === 12 || (code >= 14 && code <= 31) || code === 127;
    });
    if (agentId === "ux-intelligence" && (safeObservation.length < 20 || safeObservation.length > 5_000
      || hasUnsafeControls(safeObservation))) {
      throw new Error("UX Intelligence requires 20–5,000 characters of plain-text first-party observations without control characters.");
    }

    setBusy(true); setError(""); setNotice("");
    try {
      const result = await dispatchNativeNodeAgentHandoffTask({
        missionId,
        sourceEntityTaskId: sourceTask.taskId,
        sourceCoordinationMessageId: message.messageId,
        sourceDispatchReceiptId: receipt.receiptId,
        agentId,
        ...(agentId === "data-scout" ? { query }
          : agentId === "quant-strategist" ? {
            targetTaskId, calculation,
            ...(sourceCandidate ? { sourceCandidate: {
              candidateId: sourceCandidate.candidateId, sourceFactId: sourceCandidate.sourceFactId,
            } } : {}),
          }
            : agentId === "ux-intelligence" ? { observation: safeObservation }
              : { targetTaskId }),
        subject: message.subject,
      });
      if (result.cancelled) {
        setNotice("Native approval cancelled. No Node specialist task was executed.");
        return;
      }
      if (!result.approved || !result.taskId) {
        throw new Error("The Android companion did not confirm the exact Node specialist task.");
      }
      const output = result.outputHash ? " · output " + result.outputHash.slice(0, 19) + "…" : "";
      if (result.runStatus === "completed") {
        setNotice("Node " + (agentId === "data-scout" ? "Data Scout"
          : agentId === "quant-strategist" ? "Quant Strategist"
            : agentId === "ux-intelligence" ? "UX Intelligence" : "Risk Auditor")
          + " completed exact task " + result.taskId + "." + output
          + (agentId === "risk-auditor" ? " Check the target task's independent verification status."
            : " Evidence remains pending until a separate Risk Auditor review."));
        if (agentId === "ux-intelligence") setNodeUxObservation("");
      } else if (result.taskStatus === "queued" && result.runStatus === "blocked") {
        setNotice("Task " + result.taskId + " is safely queued but was not run (" + (result.errorCode ?? "prerequisite_missing")
          + "). Assign an installed local model, then explicitly approve the task again.");
      } else {
        setNotice("Node task " + result.taskId + " status: " + (result.taskStatus ?? "unknown")
          + " · run: " + (result.runStatus ?? "not_started")
          + (result.errorCode ? " · " + result.errorCode : "") + output);
      }
      await refresh();
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setBusy(false);
    }
  }, [dispatchReceipts, nodeMissionSnapshots, refresh, system]);

  const reconcileTerminalReceipt = useCallback(async (message: CoordinationMessage) => {
    const isNodeHandoff = message.recipientSystem === "node-agent-os";
    const expectedRuntime = isNodeHandoff ? "node-agent-os" : "browser-agent-os";
    if (system !== "entity-core" || !onTerminalReceiptReconciled
      || message.senderSystem !== "entity-core" || message.senderId !== "entity-core"
      || !["agent-os", "node-agent-os"].includes(message.recipientSystem) || message.recipientId !== "commander"
      || message.messageType !== "handoff" || message.status !== "completed"
      || !message.entityTaskRef || !message.missionRef) return;

    setBusy(true); setError(""); setNotice("");
    try {
      const sourceTask = entityTasks.find((task) => task.taskId === message.entityTaskRef);
      if (!sourceTask) throw new Error("The originating Entity Core task is not present in the current local task ledger.");
      const receiptData = await client.request<{ receipts: DispatchOutcomeReceipt[] }>("/dispatch-receipts?limit=150");
      const dispatchReceipt = receiptData.receipts.find((item) => item.sourceMessageId === message.messageId);
      if (!dispatchReceipt || dispatchReceipt.outcome !== "accepted"
        || dispatchReceipt.targetRuntime !== expectedRuntime
        || dispatchReceipt.targetMissionRef?.id !== message.missionRef) {
        throw new Error("The source-owned accepted dispatch receipt does not match this exact target runtime and mission.");
      }

      let mission: Record<string, unknown> & {
        missionId: string;
        sourceEntityTaskId?: string | null;
        sourceCoordinationMessageId?: string | null;
        sourceDispatchReceiptId?: string | null;
        targetRuntime?: string | null;
        tasks: Array<Record<string, unknown>>;
      };
      let handoffProjection: Record<string, unknown>;
      if (isNodeHandoff) {
        if (!isNativeDeviceRunnerAvailable()) {
          throw new Error("Open this handoff in the paired DarkFinMo Android companion to retrieve Node execution receipts. Browser storage never receives the Node bearer token.");
        }
        const missionId = dispatchReceipt.targetMissionRef.id;
        if (!/^[A-Za-z0-9_-]{1,180}$/.test(missionId)) {
          throw new Error("The accepted Node mission reference is invalid.");
        }
        const result = await requestNativeLocalAgentOS(
          ("/missions/" + missionId + "/handoff") as `/missions/${string}/handoff`,
          "GET",
        );
        if (!result.mission || typeof result.mission !== "object" || Array.isArray(result.mission)
          || !result.handoffProjection || typeof result.handoffProjection !== "object" || Array.isArray(result.handoffProjection)) {
          throw new Error("The native Node Agent OS did not return an exact read-only mission receipt projection.");
        }
        mission = result.mission as typeof mission;
        handoffProjection = result.handoffProjection as Record<string, unknown>;
      } else {
        const agentClient = getBrowserAgentOSClient();
        await agentClient.health();
        const missionData = await agentClient.request<{ missions: Array<Record<string, unknown> & {
          missionId: string; sourceEntityTaskId?: string | null;
          sourceCoordinationMessageId?: string | null; tasks: Array<Record<string, unknown>>;
        }> }>("/missions?limit=200");
        const found = missionData.missions.find((candidate) =>
          candidate.missionId === dispatchReceipt.targetMissionRef?.id
          && candidate.missionId === message.missionRef
          && candidate.sourceEntityTaskId === message.entityTaskRef
          && candidate.sourceCoordinationMessageId === message.messageId);
        if (!found) throw new Error("The exact accepted target mission could not be found in Browser Agent OS.");
        mission = found;
        handoffProjection = await agentClient.request<Record<string, unknown>>(
          "/handoffs?missionLimit=200&taskLimit=1000&executionReceiptLimit=200",
        );
      }
      if (mission.missionId !== message.missionRef
        || mission.sourceEntityTaskId !== message.entityTaskRef
        || mission.sourceCoordinationMessageId !== message.messageId
        || (isNodeHandoff && (mission.targetRuntime !== "node-agent-os"
          || mission.sourceDispatchReceiptId !== dispatchReceipt.receiptId))) {
        throw new Error("The returned mission origin does not match the accepted Entity Core task, message and dispatch receipt.");
      }
      const reconciliation = await reconcileEntityCoreMissionTerminalReceipt({
        sourceTask,
        message,
        dispatchReceipt,
        mission,
        handoffProjection,
        targetRuntime: expectedRuntime,
        existingTerminalReceipt: sourceTask.linkedMissionProgress?.terminalReceipt ?? null,
      });
      await onTerminalReceiptReconciled(reconciliation);
      setNotice(reconciliation.terminalReceipt
        ? "Terminal execution receipt persisted in Entity Core: " + reconciliation.terminalReceipt.receiptId
          + " · " + reconciliation.terminalReceipt.receiptCount + " verified target task receipt(s)."
        : reconciliation.latestSummary);
      await refresh();
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setBusy(false);
    }
  }, [client, entityTasks, onTerminalReceiptReconciled, refresh, system]);

  const markRead = useCallback(async (message: CoordinationMessage) => {
    if (message.recipientSystem !== system) return;
    if (system === "agent-os" && message.recipientId !== agentIdentity) {
      setError("Select " + actorName("agent-os", message.recipientId) + " as the active agent identity before acknowledging this message.");
      return;
    }
    setBusy(true); setError(""); setNotice("");
    try {
      await client.request("/messages/status", "POST", {
        messageId: message.messageId,
        status: "read",
        actorSystem: system,
        actorId: system === "entity-core" ? "entity-core" : agentIdentity,
      });
      setNotice("Message acknowledged by " + actorName(system, system === "entity-core" ? "entity-core" : agentIdentity) + ".");
      await refresh();
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setBusy(false);
    }
  }, [agentIdentity, client, refresh, system]);

  const publishKnowledge = useCallback(async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!knowledgeTitle.trim() || !knowledgeSummary.trim()) return;
    setBusy(true); setError(""); setNotice("");
    try {
      await client.request("/knowledge", "POST", {
        authorSystem: system,
        authorId: actorId,
        kind: knowledgeKind,
        title: knowledgeTitle.trim(),
        summary: knowledgeSummary.trim(),
        evidenceRefs: knowledgeEvidenceRefs.split(",").map((item) => item.trim()).filter(Boolean),
        tags: knowledgeTags.split(",").map((item) => item.trim()).filter(Boolean),
        sourceUrl: knowledgeSourceUrl.trim() || null,
        missionRef: knowledgeMissionRef.trim() || null,
      });
      setKnowledgeTitle("");
      setKnowledgeSummary("");
      setKnowledgeEvidenceRefs("");
      setKnowledgeTags("");
      setKnowledgeSourceUrl("");
      setKnowledgeMissionRef("");
      setNotice("Published to the shared board as unverified knowledge. No private memory was copied.");
      await refresh();
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setBusy(false);
    }
  }, [actorId, client, knowledgeEvidenceRefs, knowledgeKind, knowledgeMissionRef, knowledgeSourceUrl, knowledgeSummary, knowledgeTags, knowledgeTitle, refresh, system]);

  const withdrawKnowledge = useCallback(async (entry: KnowledgeEntry) => {
    setBusy(true); setError(""); setNotice("");
    try {
      await client.request("/knowledge/" + encodeURIComponent(entry.entryId) + "/withdraw", "POST", {
        actorSystem: system,
        actorId,
      });
      setNotice("Shared entry withdrawn. Its audit record remains in local storage.");
      await refresh();
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setBusy(false);
    }
  }, [actorId, client, refresh, system]);

  const incomingCount = messages.filter((item) => item.recipientSystem === system && item.status === "pending").length;
  const activeEntries = entries.filter((item) => item.status === "active");

  return (
    <section className="coordination-panel">
      <div className="coordination-head">
        <div>
          <span className="coordination-kicker">Local coordination kernel</span>
          <h2>Entity Core ↔ Agent OS bridge</h2>
          <p>Separate runtimes, separate private memories, deliberate handoffs only.</p>
        </div>
        <div className="coordination-head-status">
          <span>{health}</span>
          <span>{incomingCount} unread inbox item(s)</span>
        </div>
      </div>

      {error ? <p className="coordination-alert" role="alert">{error}</p> : null}
      {notice ? <p className="coordination-notice" role="status" aria-live="polite">{notice}</p> : null}

      <div className="coordination-tabs" role="group" aria-label="Coordination views">
        <button type="button" className={activeView === "messages" ? "active" : ""} aria-pressed={activeView === "messages"} onClick={() => setActiveView("messages")}>
          Cross-system messages
        </button>
        <button type="button" className={activeView === "knowledge" ? "active" : ""} aria-pressed={activeView === "knowledge"} onClick={() => setActiveView("knowledge")}>
          Shared knowledge board
        </button>
        <button type="button" className="coordination-refresh" onClick={() => void refresh()} disabled={loading || busy}>
          {loading ? "Refreshing…" : "Refresh"}
        </button>
      </div>

      {activeView === "messages" ? (
        <div className="coordination-layout">
          <form className="coordination-form" onSubmit={(event) => void sendMessage(event)}>
            <h3>Send a cross-system message</h3>
            {system === "agent-os" ? (
              <label>Sending agent
                <select value={agentIdentity} onChange={(event) => setAgentIdentity(event.target.value as AgentId)}>
                  {AGENTS.map((agent) => <option key={agent.id} value={agent.id}>{agent.name}</option>)}
                </select>
              </label>
            ) : (
              <label>Sending system
                <input value="Entity Core" readOnly />
              </label>
            )}
            {system === "entity-core" ? (
              <label>Recipient agent
                <select value={recipientAgent} onChange={(event) => setRecipientAgent(event.target.value as AgentId)}>
                  {AGENTS.map((agent) => <option key={agent.id} value={agent.id}>{agent.name}</option>)}
                </select>
              </label>
            ) : (
              <label>Recipient system
                <input value="Entity Core" readOnly />
              </label>
            )}
            <label>Message type
              <select value={messageType} onChange={(event) => setMessageType(event.target.value as CoordinationMessageType)}>
                {MESSAGE_TYPES.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
              </select>
            </label>
            <label>Subject
              <input value={messageSubject} onChange={(event) => setMessageSubject(event.target.value)} maxLength={160} required placeholder="What needs to be handed over?" />
            </label>
            <label>Message
              <textarea value={messageBody} onChange={(event) => setMessageBody(event.target.value)} maxLength={2400} rows={4} required placeholder="Share a bounded request, observation or review question. Do not include credentials or private account data." />
            </label>
            <label>Mission reference <span>(optional)</span>
              <input value={missionRef} onChange={(event) => setMissionRef(event.target.value)} maxLength={120} placeholder="Local mission ID or reference" />
            </label>
            <button className="coordination-primary" type="submit" disabled={busy || !messageSubject.trim() || !messageBody.trim()}>
              {busy ? "Saving…" : "Send local message"}
            </button>
            <small>Delivery means persisted in the recipient inbox. Automatic agent replies and task execution are commissioned in a later phase.</small>
          </form>

          <div className="coordination-records">
            <div className="coordination-records-head">
              <h3>Inbox and outbox</h3>
              <span>{messages.length} retained messages</span>
            </div>
            {loading && messages.length === 0 ? <p className="coordination-empty">Loading local messages…</p> :
              messages.length === 0 ? <p className="coordination-empty">No cross-system messages yet.</p> :
              messages.map((item) => {
                const incoming = item.recipientSystem === system;
                const canRead = incoming && item.status === "pending" && (system === "entity-core" || item.recipientId === agentIdentity);
                return (
                  <article className="coordination-record" key={item.messageId}>
                    <div className="coordination-record-meta">
                      <span className={"coordination-status status-" + item.status}>{item.status}</span>
                      <span>{incoming ? "Inbox" : "Outbox"} · {item.messageType.replace(/-/g, " ")}</span>
                    </div>
                    <strong>{actorName(item.senderSystem, item.senderId)} → {actorName(item.recipientSystem, item.recipientId)}</strong>
                    <h4>{item.subject}</h4>
                    <p>{item.body}</p>
                    <small>{item.entityTaskRef ? "Entity task: " + item.entityTaskRef + " · " : ""}{item.missionRef ? "Mission: " + item.missionRef + " · " : ""}{readableDate(item.createdAt)}</small>
                    {(() => {
                      const receipt = dispatchReceipts.find((candidate) => candidate.sourceMessageId === item.messageId);
                      const checkpoint = dispatchCheckpoints.find((candidate) => candidate.sourceCoordinationMessageId === item.messageId);
                      const checkpointSynced = Boolean(receipt && checkpoint
                        && checkpoint.sourceReceiptId === receipt.receiptId
                        && checkpoint.outcome === receipt.outcome);
                      const commanderHandoff = system === "agent-os" && agentIdentity === "commander" && incoming
                        && item.senderSystem === "entity-core" && item.recipientId === "commander"
                        && item.messageType === "handoff" && Boolean(item.entityTaskRef);
                      const entityCoreOutboxHandoff = system === "entity-core" && !incoming
                        && item.senderSystem === "entity-core" && item.recipientSystem === "agent-os"
                        && item.recipientId === "commander" && item.messageType === "handoff"
                        && Boolean(item.entityTaskRef);
                      const entityCoreNodeOutboxHandoff = system === "entity-core" && !incoming
                        && item.senderSystem === "entity-core" && item.recipientSystem === "node-agent-os"
                        && item.recipientId === "commander" && item.messageType === "handoff"
                        && Boolean(item.entityTaskRef);
                      const sourceTask = entityCoreOutboxHandoff || entityCoreNodeOutboxHandoff
                        ? entityTasks.find((task) => task.taskId === item.entityTaskRef)
                        : undefined;
                      const nodeMissionReceipt = entityCoreNodeOutboxHandoff
                        && receipt?.outcome === "accepted"
                        && receipt.targetRuntime === "node-agent-os"
                        && receipt.targetMissionRef?.runtime === "node-agent-os"
                        ? receipt : null;
                      const canCreateOrRecoverNodeMission = Boolean(entityCoreNodeOutboxHandoff
                        && sourceTask && sourceTask.coordinationMessageId === item.messageId
                        && (sourceTask.status === "waiting-for-approval" || sourceTask.status === "delegated")
                        && (item.status === "pending" || item.status === "read" || item.status === "completed")
                        && (!receipt || receipt.outcome === "accepted" && receipt.targetRuntime === "node-agent-os"));
                      const savedTerminalReceipt = sourceTask?.linkedMissionProgress?.terminalReceipt;
                      const canReconcileTerminal = Boolean(entityCoreOutboxHandoff && item.status === "completed"
                        && receipt?.outcome === "accepted" && sourceTask
                        && (sourceTask.status === "waiting-for-approval" || sourceTask.status === "delegated")
                        && !savedTerminalReceipt && onTerminalReceiptReconciled);
                      const canReconcileNodeTerminal = Boolean(entityCoreNodeOutboxHandoff && item.status === "completed"
                        && nodeMissionReceipt && sourceTask?.status === "delegated"
                        && sourceTask.linkedMissionId === nodeMissionReceipt.targetMissionRef?.id
                        && !savedTerminalReceipt && onTerminalReceiptReconciled && isNativeDeviceRunnerAvailable());
                      const nodeMissionId = nodeMissionReceipt?.targetMissionRef?.id ?? "";
                      const nodeSnapshot = nodeMissionId ? nodeMissionSnapshots[nodeMissionId] : undefined;
                      const nodeCloseoutReadiness = nodeSnapshot?.closeoutReadiness ?? null;
                      const nodeDataScoutTask = nodeSnapshot?.tasks.find(task =>
                        task.agentId === "data-scout" && task.taskType === "finance_research");
                      const nodeQuantSourceCandidates = nodeSnapshot?.quantSourceCandidates.filter(candidate =>
                        candidate.sourceTaskId === nodeDataScoutTask?.taskId) ?? [];
                      const selectedNodeQuantSourceCandidate = nodeQuantSourceCandidates.find(candidate =>
                        candidate.candidateId === nodeQuantSourceCandidateSelections[nodeMissionId]);
                      const nodeRiskTask = nodeDataScoutTask
                        ? nodeSnapshot?.tasks.find(task => task.agentId === "risk-auditor"
                          && task.taskType === "risk_review" && task.targetTaskId === nodeDataScoutTask.taskId)
                        : undefined;
                      const selectedQuantCandidateId = nodeQuantSourceCandidateSelections[nodeMissionId] ?? "";
                      const nodeQuantTask = nodeDataScoutTask
                        ? nodeSnapshot?.tasks.find(task => task.agentId === "quant-strategist"
                          && task.taskType === "quantitative_review" && task.targetTaskId === nodeDataScoutTask.taskId
                          && (task.sourceCandidateId ?? "") === selectedQuantCandidateId)
                        : undefined;
                                      const nodeQuantRiskTask = nodeQuantTask
                        ? nodeSnapshot?.tasks.find(task => task.agentId === "risk-auditor"
                          && task.taskType === "risk_review" && task.targetTaskId === nodeQuantTask.taskId)
                        : undefined;
                      const nodeUxTasks = nodeSnapshot?.tasks.filter(task =>
                        task.agentId === "ux-intelligence" && task.taskType === "first_party_experience_review") ?? [];
                      const nodeUxTask = nodeUxTasks.length > 0 ? nodeUxTasks[nodeUxTasks.length - 1] : undefined;
                      const nodeUxRiskTask = nodeUxTask
                        ? nodeSnapshot?.tasks.find(task => task.agentId === "risk-auditor"
                          && task.taskType === "risk_review" && task.targetTaskId === nodeUxTask.taskId)
                        : undefined;
                      const nodeSourceIsLinked = Boolean(sourceTask?.status === "delegated"
                        && sourceTask.linkedMissionId === nodeMissionId);
                      const canRunNodeDataScout = Boolean(nodeMissionReceipt && nodeSourceIsLinked
                        && isNativeDeviceRunnerAvailable()
                        && (!nodeDataScoutTask || nodeDataScoutTask.status === "queued"));
                      const canRunNodeRiskReview = Boolean(nodeMissionReceipt && nodeSourceIsLinked
                        && isNativeDeviceRunnerAvailable() && nodeDataScoutTask
                        && nodeDataScoutTask.status === "completed"
                        && nodeDataScoutTask.verificationStatus === "pending"
                        && nodeDataScoutTask.outputHash
                        && (!nodeRiskTask || nodeRiskTask.status === "queued"));
                      const canRunNodeQuant = Boolean(nodeMissionReceipt && nodeSourceIsLinked
                        && isNativeDeviceRunnerAvailable() && nodeDataScoutTask
                        && nodeDataScoutTask.status === "completed"
                        && nodeDataScoutTask.verificationStatus === "passed"
                        && nodeDataScoutTask.outputHash
                        && (!nodeQuantTask || nodeQuantTask.status === "queued"));
                      const canRunNodeQuantRiskReview = Boolean(nodeMissionReceipt && nodeSourceIsLinked
                        && isNativeDeviceRunnerAvailable() && nodeQuantTask
                        && nodeQuantTask.status === "completed"
                        && nodeQuantTask.verificationStatus === "pending"
                        && nodeQuantTask.outputHash
                        && (!nodeQuantRiskTask || nodeQuantRiskTask.status === "queued"));
                      const canRunNodeUxRiskReview = Boolean(nodeMissionReceipt && nodeSourceIsLinked
                        && isNativeDeviceRunnerAvailable() && nodeUxTask
                        && nodeUxTask.status === "completed"
                        && nodeUxTask.verificationStatus === "pending"
                        && nodeUxTask.outputHash
                        && (!nodeUxRiskTask || nodeUxRiskTask.status === "queued"));
                      const canExpire = typeof item.expiresAt === "string"
                        && Number.isFinite(Date.parse(item.expiresAt)) && Date.now() >= Date.parse(item.expiresAt);
                      return (
                        <>
                          {commanderHandoff ? (
                            <>
                              {receipt ? <small>Dispatch receipt: {receipt.outcome} · {readableDate(receipt.decidedAt)}</small> : null}
                              {item.expiresAt && (item.status === "pending" || item.status === "read")
                                ? <small>Expires: {readableDate(item.expiresAt)}</small> : null}
                              {(item.status === "pending" || item.status === "read" || item.status === "completed")
                                ? <button type="button" className="coordination-primary" onClick={() => void acceptFinanceHandoff(item)} disabled={busy}>
                                    {busy ? "Reconciling…" : item.status === "completed" ? "Resume acceptance recovery" : "Accept & create Finance mission"}
                                  </button> : null}
                              {(item.status === "pending" || item.status === "read")
                                ? <button type="button" className="coordination-secondary" onClick={() => void rejectFinanceHandoff(item)} disabled={busy}>Reject handoff</button> : null}
                              {(item.status === "pending" || item.status === "read") && canExpire
                                ? <button type="button" className="coordination-secondary" onClick={() => void expireFinanceHandoff(item)} disabled={busy}>Mark expired</button> : null}
                              {receipt && !checkpointSynced
                                ? <button type="button" className="coordination-secondary" onClick={() => void syncDispatchReceipt(item)} disabled={busy}>Sync target checkpoint</button> : null}
                              {checkpoint && !receipt
                                ? <small>Target checkpoint awaits a source receipt; accept again to resume the handoff.</small> : null}
                            </>
                          ) : null}
                          {entityCoreNodeOutboxHandoff ? (
                            <>
                              {nodeMissionReceipt ? (
                                <>
                                  <small>Node mission accepted · {nodeMissionReceipt.targetMissionRef?.id} · source receipt {nodeMissionReceipt.receiptId}. Specialist work requires a separate native owner approval for each task.</small>
                                  {nodeCloseoutReadiness ? (
                                    <small>
                                      Commander review readiness · {nodeCloseoutReadiness.status.replaceAll("_", " ")}
                                      {" · " + nodeCloseoutReadiness.verifiedDeliverableCount + "/" + nodeCloseoutReadiness.deliverableCount + " deliverables have exact invocation-bound Risk receipts"}
                                      {" · " + nodeCloseoutReadiness.pendingTaskCount + " pending tasks · " + nodeCloseoutReadiness.failedTaskCount + " failed tasks"}
                                      {nodeCloseoutReadiness.criticalVetoOpen ? " · critical veto open" : ""}
                                      {nodeCloseoutReadiness.staleEvidenceCount > 0 ? " · " + nodeCloseoutReadiness.staleEvidenceCount + " stale evidence items" : ""}
                                      {" · read-only; mission not completed"}
                                    </small>
                                  ) : null}
                                  {sourceTask && (sourceTask.status !== "delegated"
                                    || sourceTask.linkedMissionId !== nodeMissionReceipt.targetMissionRef?.id)
                                    && onNodeMissionHandoffAccepted ? (
                                      <button type="button" className="coordination-secondary"
                                        onClick={() => void createNodeAgentHandoff(item, sourceTask)} disabled={busy}>
                                        {busy ? "Linking Entity Core task…" : "Sync Node mission to Entity Core task"}
                                      </button>
                                    ) : null}
                                  {nodeMissionReceipt && nodeSourceIsLinked ? (
                                    <>
                                      {nodeDataScoutTask ? (
                                        <small>Data Scout · {nodeDataScoutTask.status} · verification {nodeDataScoutTask.verificationStatus ?? "pending"}
                                          {nodeDataScoutTask.outputHash ? " · " + nodeDataScoutTask.outputHash.slice(0, 19) + "…" : ""}</small>
                                      ) : null}
                                      {canRunNodeDataScout ? (
                                        <button type="button" className="coordination-primary"
                                          onClick={() => sourceTask && void dispatchNodeHandoffTask(item, sourceTask, "data-scout")} disabled={busy}>
                                          {busy ? "Waiting for native approval…" : nodeDataScoutTask ? "Approve & run queued Data Scout task" : "Approve & run Data Scout"}
                                        </button>
                                      ) : null}
                                      {canRunNodeRiskReview && nodeDataScoutTask ? (
                                        <button type="button" className="coordination-primary"
                                          onClick={() => sourceTask && void dispatchNodeHandoffTask(item, sourceTask, "risk-auditor", nodeDataScoutTask.taskId)} disabled={busy}>
                                          {busy ? "Waiting for native approval…" : nodeRiskTask ? "Approve & run queued Risk Auditor review" : "Approve & run Risk Auditor review"}
                                        </button>
                                      ) : null}
                                      {nodeDataScoutTask?.verificationStatus === "passed" ? (
                                        <small>Risk Auditor independently verified the Data Scout task. Publisher claims remain subject to factual source validation.</small>
                                      ) : null}
                                      {canRunNodeQuant ? (
                                        <>
                                          <label className="coordination-field">
                                            Risk-reviewed Data Scout claim candidate (optional)
                                            <select
                                              value={nodeQuantSourceCandidateSelections[nodeMissionId] ?? ""}
                                              onChange={(event) => {
                                                const candidateId = event.target.value;
                                                setNodeQuantSourceCandidateSelections(previous => ({ ...previous, [nodeMissionId]: candidateId }));
                                                setNodeQuantInputJson(JSON.stringify(candidateId ? {
                                                  toolId: "quant.scenario.create",
                                                  toolInput: { bullChangePercent: 20, baseChangePercent: 5, stressChangePercent: -30 },
                                                } : {
                                                  toolId: "quant.decimal.calculate",
                                                  toolInput: { operation: "percent_change", fromValue: 100, toValue: 110 },
                                                }, null, 2));
                                              }}
                                              aria-label="Quant Strategist Risk-reviewed source candidate"
                                              disabled={busy || nodeQuantSourceCandidates.length === 0}
                                            >
                                              <option value="">No source candidate — owner-supplied calculation</option>
                                              {nodeQuantSourceCandidates.map(candidate => (
                                                <option key={candidate.candidateId} value={candidate.candidateId}>
                                                  {candidate.entityKey} · {candidate.metricPhrase} · {candidate.reportingPeriodKey}
                                                  {" · " + candidate.baseValue + " " + candidate.unitKey + " · " + candidate.sourceDomain}
                                                </option>
                                              ))}
                                            </select>
                                          </label>
                                          {selectedNodeQuantSourceCandidate ? (
                                            <small>Selected: {selectedNodeQuantSourceCandidate.entityKey} · {selectedNodeQuantSourceCandidate.metricPhrase} · base {selectedNodeQuantSourceCandidate.baseValue} {selectedNodeQuantSourceCandidate.unitKey} · {selectedNodeQuantSourceCandidate.sourceDomain} · retrieved {selectedNodeQuantSourceCandidate.retrievedAtUtc}. Candidate ID {selectedNodeQuantSourceCandidate.candidateId}; source fact {selectedNodeQuantSourceCandidate.sourceFactId}.</small>
                                          ) : null}
                                          {nodeQuantSourceCandidates.length > 0 ? (
                                            <small>These options are limited to exact official-page claim candidates in this Data Scout task after Risk Auditor integrity review. Selecting one inserts a hypothetical sensitivity template; its base value is derived by Node Agent OS. Publisher truth and source independence remain unverified.</small>
                                          ) : (
                                            <small>No eligible source candidate is currently available. Complete Data Scout research and its independent Risk Auditor review first. The existing owner-supplied deterministic calculation remains available.</small>
                                          )}
                                          <label className="coordination-field">
                                            Quant Strategist calculation · JSON (example inputs — edit before approval)
                                            <textarea
                                              value={nodeQuantInputJson}
                                              onChange={(event) => setNodeQuantInputJson(event.target.value)}
                                              rows={5}
                                              maxLength={4096}
                                              aria-label="Quant Strategist deterministic calculation input"
                                            />
                                          </label>
                                          <small>With a source candidate selected, use only bull/base/stress percentage changes; do not include a baseValue. Without a candidate, the registered deterministic calculator or scenario tool accepts owner-supplied inputs. Scenarios are sensitivities, not forecasts, and no buy, sell or hold recommendation is generated.</small>
                                          <button type="button" className="coordination-primary"
                                            onClick={() => {
                                              try {
                                                const parsed = JSON.parse(nodeQuantInputJson) as {
                                                  toolId?: string; toolInput?: Record<string, unknown>;
                                                };
                                                if (!parsed || !["quant.decimal.calculate", "quant.scenario.create"].includes(parsed.toolId ?? "")
                                                  || !parsed.toolInput || typeof parsed.toolInput !== "object" || Array.isArray(parsed.toolInput)) {
                                                  throw new Error("Use a registered calculation toolId and a JSON toolInput object.");
                                                }
                                                const selectedCandidateId = nodeQuantSourceCandidateSelections[nodeMissionId] ?? "";
                                                const selectedCandidate = selectedCandidateId
                                                  ? nodeQuantSourceCandidates.find(candidate => candidate.candidateId === selectedCandidateId)
                                                  : undefined;
                                                if (selectedCandidateId && !selectedCandidate) {
                                                  throw new Error("The selected source candidate is no longer present in the current Risk-reviewed mission snapshot. Refresh the mission before approval.");
                                                }
                                                if (selectedCandidate && (parsed.toolId !== "quant.scenario.create"
                                                  || Object.keys(parsed.toolInput).sort().join(",") !== "baseChangePercent,bullChangePercent,stressChangePercent")) {
                                                  throw new Error("For a source-bound sensitivity, select quant.scenario.create and provide only bullChangePercent, baseChangePercent and stressChangePercent. Node Agent OS derives baseValue from the source candidate.");
                                                }
                                                if (sourceTask && nodeDataScoutTask) void dispatchNodeHandoffTask(item, sourceTask, "quant-strategist",
                                                  nodeDataScoutTask.taskId, {
                                                    toolId: parsed.toolId as "quant.decimal.calculate" | "quant.scenario.create",
                                                    toolInput: parsed.toolInput,
                                                  }, undefined, selectedCandidate);
                                              } catch (caught) {
                                                setError(errorText(caught));
                                              }
                                            }}
                                            disabled={busy || !nodeDataScoutTask}>
                                            {busy ? "Waiting for native approval…" : nodeQuantTask ? "Approve & run queued Quant task" : "Approve & run Quant Strategist"}
                                          </button>
                                        </>
                                      ) : null}
                                      {nodeQuantTask ? (
                                        <small>Quant Strategist · {nodeQuantTask.status} · verification {nodeQuantTask.verificationStatus ?? "pending"}
                                          {nodeQuantTask.outputHash ? " · " + nodeQuantTask.outputHash.slice(0, 19) + "…" : ""}</small>
                                      ) : null}
                                      {canRunNodeQuantRiskReview ? (
                                        <button type="button" className="coordination-primary"
                                          onClick={() => {
                                            if (sourceTask && nodeQuantTask) void dispatchNodeHandoffTask(item, sourceTask, "risk-auditor", nodeQuantTask.taskId);
                                          }} disabled={busy}>
                                          {busy ? "Waiting for native approval…" : nodeQuantRiskTask ? "Approve & run queued Quant Risk review" : "Approve & run Risk review of Quant result"}
                                        </button>
                                      ) : null}
                                      {nodeQuantTask?.verificationStatus === "passed" ? (
                                        <small>Risk Auditor independently verified the Quant task's stored calculation and artifact integrity. This does not validate market assumptions or guarantee outcomes.</small>
                                      ) : null}
                                      <label className="coordination-field">
                                        UX Intelligence first-party observation (20–5,000 characters)
                                        <textarea
                                          value={nodeUxObservation}
                                          onChange={(event) => setNodeUxObservation(event.target.value.slice(0, 5000))}
                                          rows={5}
                                          maxLength={5000}
                                          aria-label="UX Intelligence first-party product observation"
                                          placeholder="Describe one first-party product experience observation. Remove credentials, personal contact details and customer data."
                                        />
                                      </label>
                                      <small>The paired Android companion will show this exact text in a native approval dialog. The Node companion processes it in memory for up to 15 minutes; only the SHA-256 hash and six-dimension mention index are persisted. This is not a live-site, accessibility-conformance or usability audit.</small>
                                      <button type="button" className="coordination-primary"
                                        onClick={() => {
                                          if (sourceTask) void dispatchNodeHandoffTask(item, sourceTask, "ux-intelligence",
                                            undefined, undefined, nodeUxObservation);
                                        }}
                                        disabled={busy || nodeUxObservation.trim().length < 20 || nodeUxObservation.trim().length > 5000}>
                                        {busy ? "Waiting for native approval…" : "Approve & run UX Intelligence"}
                                      </button>
                                      {nodeUxTask ? (
                                        <small>UX Intelligence · {nodeUxTask.status} · verification {nodeUxTask.verificationStatus ?? "pending"}
                                          {nodeUxTask.outputHash ? " · output " + nodeUxTask.outputHash.slice(0, 19) + "…" : ""}
                                          {nodeUxTask.observationHash ? " · observation " + nodeUxTask.observationHash.slice(0, 19) + "…" : ""}
                                        </small>
                                      ) : null}
                                      {canRunNodeUxRiskReview && nodeUxTask ? (
                                        <button type="button" className="coordination-primary"
                                          onClick={() => {
                                            if (sourceTask) void dispatchNodeHandoffTask(item, sourceTask, "risk-auditor", nodeUxTask.taskId);
                                          }} disabled={busy}>
                                          {busy ? "Waiting for native approval…" : nodeUxRiskTask ? "Approve & run queued UX Risk review" : "Approve & run Risk review of UX result"}
                                        </button>
                                      ) : null}
                                      {nodeUxTask?.verificationStatus === "passed" ? (
                                        <small>Risk Auditor verified the UX artifact hash, observation-hash lineage and six-dimension schema. It did not re-evaluate the original text or certify accessibility/usability conformance.</small>
                                      ) : null}
                                      {nodeDataScoutTask && ["failed", "blocked"].includes(nodeDataScoutTask.status) ? (
                                        <small>Data Scout work did not complete successfully. A new owner-reviewed recovery task is required; no automatic retry was started.</small>
                                      ) : null}
                                      {!nodeSnapshot ? <small>Loading the exact Node mission task status from the paired local companion…</small> : null}
                                    </>
                                  ) : null}
                                </>
                              ) : canCreateOrRecoverNodeMission && sourceTask ? (
                                <>
                                  <small>Source Entity Core task: {sourceTask.taskId}. Native Android approval is required before a finance-only Node mission can be created.</small>
                                  {isNativeDeviceRunnerAvailable() ? (
                                    <button type="button" className="coordination-primary"
                                      onClick={() => void createNodeAgentHandoff(item, sourceTask)} disabled={busy}>
                                      {busy ? "Waiting for native confirmation…" : item.status === "completed" ? "Recover Node mission receipt" : "Review & create Node mission"}
                                    </button>
                                  ) : (
                                    <small>Open this handoff in the paired DarkFinMo Android companion to confirm Node mission creation. The browser cannot access the Node bearer token.</small>
                                  )}
                                </>
                              ) : (
                                <small>Node handoff is not eligible for dispatch. The originating Entity Core task and exact coordination message must remain linked and waiting for approval.</small>
                              )}
                            </>
                          ) : null}
                          {entityCoreNodeOutboxHandoff && nodeMissionReceipt ? (
                            <>
                              {savedTerminalReceipt?.targetMissionRef?.runtime === "node-agent-os" ? (
                                <small>Node terminal execution receipt persisted · {savedTerminalReceipt.receiptId} · {savedTerminalReceipt.receiptCount} verified task receipt(s).</small>
                              ) : canReconcileNodeTerminal ? (
                                <>
                                  {sourceTask?.linkedMissionProgress?.receiptSummary?.closeoutAssessment ? (
                                    <small>Last Node closeout check: {sourceTask.linkedMissionProgress.receiptSummary.closeoutAssessment.ready ? "ready" : "not ready"} · {sourceTask.linkedMissionProgress.receiptSummary.closeoutAssessment.reasons.join(", ") || "all required checks passed"}</small>
                                  ) : null}
                                  <button type="button" className="coordination-primary" onClick={() => void reconcileTerminalReceipt(item)} disabled={busy}>
                                    {busy ? "Checking Node receipts…" : "Reconcile Node terminal receipts"}
                                  </button>
                                </>
                              ) : (
                                <small>Node mission receipts can be reconciled only from the paired Android companion after the source task is linked and delegated.</small>
                              )}
                            </>
                          ) : null}
                          {entityCoreOutboxHandoff && receipt?.outcome === "accepted" ? (
                            <>
                              {savedTerminalReceipt ? (
                                <small>Terminal execution receipt persisted · {savedTerminalReceipt.receiptId} · {savedTerminalReceipt.receiptCount} target receipt(s) · {savedTerminalReceipt.resultHash.slice(0, 19)}…</small>
                              ) : canReconcileTerminal ? (
                                <>
                                  {sourceTask?.linkedMissionProgress?.receiptSummary?.closeoutAssessment ? (
                                    <small>Last closeout check: {sourceTask.linkedMissionProgress.receiptSummary.closeoutAssessment.ready ? "ready" : "not ready"} · {sourceTask.linkedMissionProgress.receiptSummary.closeoutAssessment.reasons.join(", ") || "all required checks passed"}</small>
                                  ) : null}
                                  <button type="button" className="coordination-primary" onClick={() => void reconcileTerminalReceipt(item)} disabled={busy}>
                                    {busy ? "Checking target receipts…" : "Reconcile terminal execution receipt"}
                                  </button>
                                </>
                              ) : (
                                <small>Accepted mission is linked to the source receipt. The originating Entity Core task must be available in local state before terminal reconciliation.</small>
                              )}
                            </>
                          ) : null}
                        </>
                      );
                    })()}
                    {canRead ? <button type="button" className="coordination-secondary" onClick={() => void markRead(item)} disabled={busy}>Mark as read</button> : null}
                    {incoming && item.status === "pending" && system === "agent-os" && item.recipientId !== agentIdentity
                      ? <small>Select {actorName("agent-os", item.recipientId)} above to acknowledge this message.</small> : null}
                  </article>
                );
              })}
          </div>
        </div>
      ) : (
        <div className="coordination-layout">
          <form className="coordination-form" onSubmit={(event) => void publishKnowledge(event)}>
            <h3>Publish a deliberate handoff</h3>
            {system === "agent-os" ? (
              <label>Publishing agent
                <select value={agentIdentity} onChange={(event) => setAgentIdentity(event.target.value as AgentId)}>
                  {AGENTS.map((agent) => <option key={agent.id} value={agent.id}>{agent.name}</option>)}
                </select>
              </label>
            ) : <label>Publishing system<input value="Entity Core" readOnly /></label>}
            <label>Category
              <select value={knowledgeKind} onChange={(event) => setKnowledgeKind(event.target.value as CoordinationKnowledgeKind)}>
                {KNOWLEDGE_KINDS.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
              </select>
            </label>
            <label>Title
              <input value={knowledgeTitle} onChange={(event) => setKnowledgeTitle(event.target.value)} maxLength={160} required placeholder="Short title for the shared finding" />
            </label>
            <label>Summary
              <textarea value={knowledgeSummary} onChange={(event) => setKnowledgeSummary(event.target.value)} maxLength={4000} rows={5} required placeholder="Write only what the other system should receive. Private memory is not copied automatically." />
            </label>
            <label>Evidence or memory references <span>(comma separated, optional)</span>
              <input value={knowledgeEvidenceRefs} onChange={(event) => setKnowledgeEvidenceRefs(event.target.value)} placeholder="IDs remain references; source content is not imported" />
            </label>
            <label>Tags <span>(comma separated, optional)</span>
              <input value={knowledgeTags} onChange={(event) => setKnowledgeTags(event.target.value)} placeholder="market-data, provenance, risk" />
            </label>
            <label>HTTPS source URL <span>(optional)</span>
              <input value={knowledgeSourceUrl} onChange={(event) => setKnowledgeSourceUrl(event.target.value)} maxLength={1000} type="url" placeholder="https://…" />
            </label>
            <label>Mission reference <span>(optional)</span>
              <input value={knowledgeMissionRef} onChange={(event) => setKnowledgeMissionRef(event.target.value)} maxLength={120} placeholder="Local mission ID or reference" />
            </label>
            <button className="coordination-primary" type="submit" disabled={busy || !knowledgeTitle.trim() || !knowledgeSummary.trim()}>
              {busy ? "Publishing…" : "Publish to shared board"}
            </button>
            <small>Every entry is marked unverified. Publishing does not promote a claim to fact or copy the author’s private memory.</small>
          </form>

          <div className="coordination-records">
            <div className="coordination-records-head">
              <h3>Shared board</h3>
              <span>{activeEntries.length} active entries</span>
            </div>
            {loading && entries.length === 0 ? <p className="coordination-empty">Loading shared entries…</p> :
              activeEntries.length === 0 ? <p className="coordination-empty">No knowledge has been deliberately published yet.</p> :
              activeEntries.map((entry) => {
                const canWithdraw = entry.authorSystem === system && entry.authorId === actorId;
                return (
                  <article className="coordination-record" key={entry.entryId}>
                    <div className="coordination-record-meta">
                      <span className="coordination-status status-unverified">unverified</span>
                      <span>{entry.kind.replace(/-/g, " ")} · {actorName(entry.authorSystem, entry.authorId)}</span>
                    </div>
                    <h4>{entry.title}</h4>
                    <p>{entry.summary}</p>
                    {entry.evidenceRefs.length ? <small>References: {entry.evidenceRefs.join(", ")}</small> : null}
                    {entry.tags.length ? <small>Tags: {entry.tags.join(", ")}</small> : null}
                    {entry.sourceUrl ? <a href={entry.sourceUrl} target="_blank" rel="noreferrer">Open source</a> : null}
                    <small>{entry.missionRef ? "Mission: " + entry.missionRef + " · " : ""}{readableDate(entry.createdAt)}</small>
                    {canWithdraw ? <button type="button" className="coordination-secondary" onClick={() => void withdrawKnowledge(entry)} disabled={busy}>Withdraw entry</button> : null}
                  </article>
                );
              })}
          </div>
        </div>
      )}

      <p className="coordination-footnote">
        This bridge uses only local browser storage. Entity Core memory, Agent OS agent memory, tasks and execution histories remain separate. Cross-system messages and board entries are visible only within this DarkFinMo origin and browser storage partition.
      </p>
    </section>
  );
}
