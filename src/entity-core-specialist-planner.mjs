/**
 * Conservative selection policy for task-scoped Entity Core specialists.
 *
 * This is intent routing only. The reviewed template, live capability registry,
 * authenticated host adapters and Universal Agent Runtime remain authoritative.
 */
const PUBLIC_RESEARCH_CAPABILITY = "general.public-web-research";
const PUBLIC_RESEARCH_ROUTE = "public-web-research";
const PUBLIC_RESEARCH_TEMPLATE = "public-source-domain-researcher.v1";
const DEEP_RESEARCH_REQUEST = /\b(?:deep[ -]dive|deep research|comprehensive research|comprehensive investigation|multi[ -]source investigation|thorough investigation)\b/i;

function cleanText(value, field, maximum) {
  if (typeof value !== "string") throw new TypeError(field + " must be text.");
  const result = value.replace(/[\u0000-\u001f\u007f]/g, " ").trim();
  if (!result || result.length > maximum) {
    throw new Error(field + " must contain 1 to " + maximum + " characters.");
  }
  return result;
}

/**
 * Returns a reviewed template request only for explicit deep public-research
 * intents. Finance, connector and document capabilities never select this
 * public-source specialist.
 */
export function selectEntityCoreSpecialistRequirement(input = {}) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new TypeError("Specialist requirement input must be an object.");
  }
  if (input.capabilityId !== PUBLIC_RESEARCH_CAPABILITY
    || input.route !== PUBLIC_RESEARCH_ROUTE) return null;
  const query = cleanText(input.query, "Research request", 2_000);
  if (!DEEP_RESEARCH_REQUEST.test(query)) return null;
  return Object.freeze({
    templateId: PUBLIC_RESEARCH_TEMPLATE,
    objective: query.slice(0, 600),
    scope: "Supplement Data Scout with one bounded, read-only public-source search for official reports and primary sources. Return source metadata and short excerpts only. Do not claim that source statements are true, do not access private accounts, and do not write, deploy, trade, spawn another specialist or widen permissions.",
    reason: "The owner explicitly requested a deep or multi-source public investigation.",
    maxToolInvocations: 1,
    maxWallTimeMs: 120_000,
    maxOutputBytes: 8_000,
    maxLifetimeMs: 10 * 60 * 1000,
  });
}

/** Builds one deterministic expansion query; it never accepts tool IDs/permissions. */
export function buildEntityCorePublicResearchExpansionQuery(query) {
  const original = cleanText(query, "Research request", 2_000)
    .replace(/^(?:please\s+)?(?:run|perform|conduct)\s+(?:a\s+)?(?:deep[ -]dive|deep research|comprehensive research|comprehensive investigation|multi[ -]source investigation|thorough investigation)\s+(?:into|on|of)?\s*/i, "")
    .replace(/\b(?:deep[ -]dive|deep research|comprehensive research|comprehensive investigation|multi[ -]source investigation|thorough investigation)\b/ig, " ")
    .replace(/\s+/g, " ")
    .trim();
  const prefix = original.slice(0, 330).trim();
  const suffix = "official reports primary sources";
  const expanded = (prefix + " " + suffix).trim();
  return cleanText(expanded, "Public research expansion query", 400);
}
