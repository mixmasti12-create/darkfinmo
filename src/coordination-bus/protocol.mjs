export const COORDINATION_BUS_DB_NAME = "darkfinmo-coordination-bus";
export const COORDINATION_BUS_SCHEMA_VERSION = 2;
export const COORDINATION_BUS_CHANNEL = "darkfinmo-coordination-events";
export const COORDINATION_AGENT_IDS = Object.freeze([
  "commander",
  "data-scout",
  "quant-strategist",
  "risk-auditor",
  "ux-intelligence",
]);

const AGENT_ID_SET = new Set(COORDINATION_AGENT_IDS);
const LEGACY_AGENT_ID_ALIASES = Object.freeze({
  "news-intelligence": "ux-intelligence",
});
const MESSAGE_TYPES = new Set(["question", "handoff", "status", "review-request"]);
const KNOWLEDGE_KINDS = new Set([
  "unverified-lead",
  "observation",
  "calculation",
  "review-note",
  "operational-note",
]);
const PROHIBITED_ACTION = /\b(?:place|submit|execute|route)\s+(?:a\s+)?(?:live\s+)?(?:trade|order)\b|\b(?:change|reveal|export)\s+(?:the\s+)?(?:secret|credential|api[\s-]?key)\b|\b(?:run|execute)\s+(?:a\s+)?shell\b|\bdeploy\s+(?:to\s+)?production\b/i;

function text(value, label, maxLength, required = true) {
  if (typeof value !== "string") {
    if (!required && (value === undefined || value === null)) return "";
    throw new Error(label + " must be text.");
  }
  const normalized = value.trim();
  if (required && !normalized) throw new Error(label + " is required.");
  if (normalized.length > maxLength) throw new Error(label + " exceeds the " + maxLength + " character limit.");
  return normalized;
}

export function normalizeActor(systemInput, idInput) {
  const system = systemInput;
  const requestedId = text(idInput, "Actor identity", 40);
  const id = system === "agent-os" ? (LEGACY_AGENT_ID_ALIASES[requestedId] ?? requestedId) : requestedId;
  if (system === "entity-core" && id === "entity-core") return { system, id };
  if (system === "agent-os" && AGENT_ID_SET.has(id)) return { system, id };
  throw new Error("The sender must be Entity Core or one registered Agent OS identity.");
}

export function normalizeMessageDraft(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new Error("Message must be a structured object.");
  }
  const sender = normalizeActor(input.senderSystem, input.senderId);
  const recipient = normalizeActor(input.recipientSystem, input.recipientId);
  if (sender.system === recipient.system) {
    throw new Error("The coordination bus is for Entity Core ↔ Agent OS handoffs. Use the private internal bus for same-system messages.");
  }
  const messageType = input.messageType ?? "status";
  if (!MESSAGE_TYPES.has(messageType)) throw new Error("Unsupported cross-system message type.");
  const subject = text(input.subject, "Message subject", 160);
  const body = text(input.body, "Message body", 2400);
  if (PROHIBITED_ACTION.test(subject + "\n" + body)) {
    throw new Error("The coordination bus cannot request trading, credential changes, shell access or production deployment.");
  }
  const missionRef = text(input.missionRef, "Mission reference", 120, false) || null;
  const entityTaskRef = text(input.entityTaskRef, "Entity task reference", 120, false) || null;
  const expiresAtInput = text(input.expiresAtUtc, "Handoff expiry timestamp", 80, false);
  let expiresAtUtc = null;
  if (expiresAtInput) {
    if (sender.system !== "entity-core" || recipient.system !== "agent-os"
      || recipient.id !== "commander" || messageType !== "handoff") {
      throw new Error("Only an Entity Core to Commander handoff can have an approval expiry.");
    }
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/.test(expiresAtInput)
      || !Number.isFinite(Date.parse(expiresAtInput))) {
      throw new Error("Handoff expiry must be a timezone-qualified ISO 8601 timestamp.");
    }
    expiresAtUtc = new Date(expiresAtInput).toISOString();
  }
  const suppliedIdempotencyKey = text(input.idempotencyKey, "Idempotency key", 180, false);
  const idempotencyKey = suppliedIdempotencyKey || (
    sender.system === "entity-core"
    && recipient.system === "agent-os"
    && messageType === "handoff"
    && entityTaskRef
      ? JSON.stringify([
          "coordination-handoff-v1",
          sender.system,
          sender.id,
          entityTaskRef,
          recipient.system,
          recipient.id,
        ])
      : ""
  );
  return {
    senderSystem: sender.system,
    senderId: sender.id,
    recipientSystem: recipient.system,
    recipientId: recipient.id,
    messageType,
    subject,
    body,
    missionRef,
    entityTaskRef,
    ...(expiresAtUtc ? { expiresAtUtc } : {}),
    ...(idempotencyKey ? { idempotencyKey } : {}),
  };
}

export function normalizeKnowledgeDraft(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new Error("Knowledge entry must be a structured object.");
  }
  const author = normalizeActor(input.authorSystem, input.authorId);
  const kind = input.kind ?? "operational-note";
  if (!KNOWLEDGE_KINDS.has(kind)) throw new Error("Unsupported shared knowledge category.");
  const title = text(input.title, "Knowledge title", 160);
  const summary = text(input.summary, "Knowledge summary", 4000);
  if (PROHIBITED_ACTION.test(title + "\n" + summary)) {
    throw new Error("Shared knowledge cannot request trading, credential changes, shell access or production deployment.");
  }
  const evidenceRefs = Array.isArray(input.evidenceRefs)
    ? [...new Set(input.evidenceRefs.filter((item) => typeof item === "string").map((item) => item.trim()).filter(Boolean))].slice(0, 20).map((item) => item.slice(0, 140))
    : [];
  const tags = Array.isArray(input.tags)
    ? [...new Set(input.tags.filter((item) => typeof item === "string").map((item) => item.trim().toLowerCase()).filter(Boolean))].slice(0, 8).map((item) => item.slice(0, 32))
    : [];
  const sourceUrlText = text(input.sourceUrl, "Source URL", 1000, false);
  let sourceUrl = null;
  if (sourceUrlText) {
    let parsed;
    try { parsed = new URL(sourceUrlText); }
    catch { throw new Error("Source URL must be a valid HTTPS URL."); }
    if (parsed.protocol !== "https:" || parsed.username || parsed.password) {
      throw new Error("Shared knowledge source URLs must use HTTPS and cannot contain embedded credentials.");
    }
    sourceUrl = parsed.toString();
  }
  const missionRef = text(input.missionRef, "Mission reference", 120, false) || null;
  return {
    authorSystem: author.system,
    authorId: author.id,
    kind,
    title,
    summary,
    evidenceRefs,
    tags,
    sourceUrl,
    missionRef,
    verificationStatus: "unverified",
  };
}

export function canRecipientUpdateMessage(message, actorSystem, actorId) {
  try {
    const actor = normalizeActor(actorSystem, actorId);
    return Boolean(message && message.recipientSystem === actor.system && message.recipientId === actor.id);
  } catch {
    return false;
  }
}

export function canAuthorWithdrawKnowledge(entry, actorSystem, actorId) {
  try {
    const actor = normalizeActor(actorSystem, actorId);
    return Boolean(entry && entry.authorSystem === actor.system && entry.authorId === actor.id && entry.status === "active");
  } catch {
    return false;
  }
}
