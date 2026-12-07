import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { getBrowserCoordinationBusClient } from "./client";
import { getBrowserAgentOSClient } from "../browser-agent-os/client";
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
  status: "pending" | "read" | "accepted" | "completed" | "rejected" | "expired";
  expiresAtUtc?: string | null;
  decisionRecordedAtUtc?: string | null;
  createdAt: string;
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
  { id: "ux-intelligence", name: "News Intelligence" },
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
  return system === "entity-core" ? "Entity Core" : AGENTS.find((agent) => agent.id === id)?.name ?? id;
}
function readableDate(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Date not recorded" : date.toLocaleString();
}
function errorText(error: unknown): string {
  return error instanceof Error ? error.message : "Coordination bus request failed.";
}

export function CoordinationPanel({ system }: { system: CoordinationSystem }) {
  const client = useMemo(() => getBrowserCoordinationBusClient(), []);
  const [activeView, setActiveView] = useState<"messages" | "knowledge">("messages");
  const [messages, setMessages] = useState<CoordinationMessage[]>([]);
  const [entries, setEntries] = useState<KnowledgeEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [health, setHealth] = useState("Checking local coordination storage…");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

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
      const [messageData, knowledgeData] = await Promise.all([
        client.request<{ messages: CoordinationMessage[] }>("/messages?system=" + system + "&limit=150"),
        client.request<{ entries: KnowledgeEntry[] }>("/knowledge?limit=150"),
      ]);
      setMessages(Array.isArray(messageData.messages) ? messageData.messages : []);
      setEntries(Array.isArray(knowledgeData.entries) ? knowledgeData.entries : []);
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

  const acceptFinanceHandoff = useCallback(async (message: CoordinationMessage) => {
    if (system !== "agent-os" || agentIdentity !== "commander"
      || message.senderSystem !== "entity-core" || message.recipientSystem !== "agent-os"
      || message.recipientId !== "commander" || message.messageType !== "handoff"
      || !message.entityTaskRef
      || !["pending", "read", "accepted"].includes(message.status)) return;

    setBusy(true); setError(""); setNotice("");
    try {
      // Refresh the authoritative Coordination Bus record first. A stale inbox
      // view must never create a target mission after the approval window expires.
      const freshInbox = await client.request<{ messages: CoordinationMessage[] }>(
        "/messages?system=agent-os&limit=250",
      );
      const current = freshInbox.messages.find((item) => item.messageId === message.messageId);
      if (!current) throw new Error("The original Entity Core handoff is no longer in the Commander inbox.");
      if (current.status === "expired" || current.status === "rejected") {
        setNotice(current.status === "expired"
          ? "This Finance & News handoff expired before Commander approval. No mission was created."
          : "This Finance & News handoff was already rejected. No mission was created.");
        await refresh();
        return;
      }
      if (current.status === "completed" && current.missionRef) {
        setNotice("This handoff is already linked to Finance & News mission " + current.missionRef + ".");
        await refresh();
        return;
      }
      if (current.status !== "accepted") {
        if (current.status !== "pending" && current.status !== "read") {
          throw new Error("The handoff is no longer awaiting Commander approval.");
        }
        await client.request("/messages/status", "POST", {
          messageId: current.messageId,
          status: "accepted",
          actorSystem: "agent-os",
          actorId: "commander",
        });
      }

      const agentClient = getBrowserAgentOSClient();
      await agentClient.health();
      const existing = await agentClient.request<{ missions: Array<{
        missionId: string;
        sourceCoordinationMessageId?: string | null;
      }> }>("/missions?limit=200");
      let mission = existing.missions.find((item) => item.sourceCoordinationMessageId === message.messageId);
      if (!mission) {
        const firstLine = message.body.split(/\r?\n/, 1)[0] ?? "";
        const fromBody = firstLine.replace(/^User request:\s*/i, "").trim();
        const fromSubject = message.subject.replace(/^Finance & News request:\s*/i, "").trim();
        const objective = (fromBody || fromSubject || "Finance & News investigation from Entity Core").slice(0, 500);
        mission = await agentClient.request<{ missionId: string }>("/missions", "POST", {
          objective,
          priority: 3,
          scope: "finance_only",
          sourceEntityTaskId: message.entityTaskRef,
          sourceCoordinationMessageId: message.messageId,
        });
      }
      await client.request("/messages/status", "POST", {
        messageId: message.messageId,
        status: "completed",
        missionRef: mission.missionId,
        actorSystem: "agent-os",
        actorId: "commander",
      });
      setNotice("Accepted as Finance & News mission " + mission.missionId + ". No specialist has run yet; plan and assign its tasks in Mission Control.");
      await refresh();
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setBusy(false);
    }
  }, [agentIdentity, client, refresh, system]);

  const rejectFinanceHandoff = useCallback(async (message: CoordinationMessage) => {
    if (system !== "agent-os" || agentIdentity !== "commander"
      || message.senderSystem !== "entity-core" || message.recipientSystem !== "agent-os"
      || message.recipientId !== "commander" || message.messageType !== "handoff"
      || !message.entityTaskRef || (message.status !== "pending" && message.status !== "read")) return;

    setBusy(true); setError(""); setNotice("");
    try {
      const freshInbox = await client.request<{ messages: CoordinationMessage[] }>(
        "/messages?system=agent-os&limit=250",
      );
      const current = freshInbox.messages.find((item) => item.messageId === message.messageId);
      if (!current) throw new Error("The original Entity Core handoff is no longer in the Commander inbox.");
      if (current.status === "expired") {
        setNotice("The approval window expired before this handoff was rejected. No mission was created.");
        await refresh();
        return;
      }
      if (current.status === "accepted" || current.status === "completed") {
        throw new Error("This handoff has already been accepted. Resume its mission setup instead of rejecting it.");
      }
      if (current.status !== "pending" && current.status !== "read") {
        throw new Error("The handoff is no longer awaiting a Commander decision.");
      }
      await client.request("/messages/status", "POST", {
        messageId: current.messageId,
        status: "rejected",
        actorSystem: "agent-os",
        actorId: "commander",
      });
      setNotice("Handoff rejected. No Agent OS mission was created and no specialist task was started.");
      await refresh();
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setBusy(false);
    }
  }, [agentIdentity, client, refresh, system]);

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
                    <small>
                      {item.entityTaskRef ? "Entity task: " + item.entityTaskRef + " · " : ""}
                      {item.missionRef ? "Mission: " + item.missionRef + " · " : ""}
                      {item.expiresAtUtc ? "Approval deadline: " + readableDate(item.expiresAtUtc) + " · " : ""}
                      {item.decisionRecordedAtUtc ? "Decision recorded: " + readableDate(item.decisionRecordedAtUtc) + " · " : ""}
                      {readableDate(item.createdAt)}
                    </small>
                    {system === "agent-os" && agentIdentity === "commander" && incoming
                      && item.senderSystem === "entity-core" && item.recipientId === "commander"
                      && item.messageType === "handoff" && item.entityTaskRef
                      && (item.status === "pending" || item.status === "read" || item.status === "accepted")
                      ? (
                        <div className="coordination-decision-actions">
                          <button type="button" className="coordination-primary" onClick={() => void acceptFinanceHandoff(item)} disabled={busy}>
                            {busy ? "Saving…" : item.status === "accepted" ? "Resume accepted mission setup" : "Accept & create Finance mission"}
                          </button>
                          {item.status === "pending" || item.status === "read" ? (
                            <button type="button" className="coordination-secondary"
                              onClick={() => void rejectFinanceHandoff(item)} disabled={busy}>
                              Reject handoff
                            </button>
                          ) : null}
                        </div>
                      ) : null}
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
