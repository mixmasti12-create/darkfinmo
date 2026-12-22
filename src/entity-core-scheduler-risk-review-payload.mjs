import { createHash } from "node:crypto";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const DIGEST = /^sha256:[a-f0-9]{64}$/;
const MAX_EVIDENCE_REFS = 40;
const MAX_EVIDENCE_REF_LENGTH = 180;

function normalizeReviewPayloadInput(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)
    || Object.getPrototypeOf(value) !== Object.prototype) {
    throw new TypeError("Risk review payload input must be a plain object.");
  }
  const allowedKeys = new Set([
    "schema", "reviewedTaskId", "reviewedDeliverableDigest", "evidenceRefs",
  ]);
  if (Object.keys(value).some((key) => !allowedKeys.has(key))
    || (value.schema !== undefined && value.schema !== "entity-core.scheduler-risk-review-payload.v1")) {
    throw new TypeError("Risk review payload contains unsupported fields or schema.");
  }
  if (typeof value.reviewedTaskId !== "string" || !UUID.test(value.reviewedTaskId)) {
    throw new TypeError("Risk review payload requires a canonical reviewed task UUID.");
  }
  if (typeof value.reviewedDeliverableDigest !== "string" || !DIGEST.test(value.reviewedDeliverableDigest)) {
    throw new TypeError("Risk review payload requires a SHA-256 deliverable digest.");
  }
  if (!Array.isArray(value.evidenceRefs) || value.evidenceRefs.length < 1
    || value.evidenceRefs.length > MAX_EVIDENCE_REFS) {
    throw new TypeError("Risk review payload requires one to forty evidence references.");
  }
  const evidenceRefs = [];
  const seen = new Set();
  for (const valueRef of value.evidenceRefs) {
    if (typeof valueRef !== "string" || !valueRef.trim() || valueRef.length > MAX_EVIDENCE_REF_LENGTH
      || valueRef !== valueRef.trim()) {
      throw new TypeError("Risk review evidence references must be trimmed non-empty strings of at most 180 characters.");
    }
    if (seen.has(valueRef)) throw new TypeError("Risk review evidence references must be unique.");
    seen.add(valueRef);
    evidenceRefs.push(valueRef);
  }
  return Object.freeze({
    schema: "entity-core.scheduler-risk-review-payload.v1",
    reviewedTaskId: value.reviewedTaskId.toLowerCase(),
    reviewedDeliverableDigest: value.reviewedDeliverableDigest,
    evidenceRefs: Object.freeze(evidenceRefs),
  });
}

export function createEntityCoreSchedulerRiskReviewPayload(value) {
  return normalizeReviewPayloadInput(value);
}

export function hashEntityCoreSchedulerRiskReviewPayload(value) {
  const normalized = normalizeReviewPayloadInput(value);
  const canonicalJson = JSON.stringify(normalized);
  return "sha256:" + createHash("sha256").update(canonicalJson, "utf8").digest("hex");
}
