/**
 * Deterministic evidence-manifest and report-integrity checks for selected
 * read-only GitHub and Render connector workflows.
 *
 * Raw provider context, repository excerpts and service logs remain ephemeral.
 * Durable state carries only this bounded manifest, never the provider payload.
 */

export const CONNECTOR_REPORT_LIMITATIONS =
  "Evidence boundary: this report is derived from one explicitly selected, authenticated, read-only provider resource and the exact bounded context digest recorded below. Risk Auditor verifies provider scope, context consistency, source links and report integrity only; repository, check, deployment and service-log claims remain unverified. No repository writes, workflow actions, deployments, restarts, rollbacks, configuration changes, environment-variable reads, secret reads or financial transactions were performed.";

const MAX_CONTEXT_CHARS = 12_000;
const MAX_REPORT_CHARS = 10_000;
const MAX_DRAFT_CHARS = 7_000;
const MAX_SOURCES = 6;

function cleanText(value, field, max) {
  if (typeof value !== "string" || !value.trim() || value.trim().length > max) {
    throw new TypeError(field + " must contain 1 to " + max + " characters.");
  }
  return value.trim();
}

function allowedSourceUrl(provider, value) {
  if (typeof value !== "string" || value.length > 2048) return null;
  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase();
    const allowed = provider === "github"
      ? host === "github.com"
      : host === "dashboard.render.com" || host.endsWith(".onrender.com");
    if (url.protocol !== "https:" || url.username || url.password || !allowed) return null;
    return url.href;
  } catch {
    return null;
  }
}

function stableJson(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return "[" + value.map(stableJson).join(",") + "]";
  return "{" + Object.keys(value).sort().map((key) =>
    JSON.stringify(key) + ":" + stableJson(value[key])).join(",") + "}";
}

async function sha256(value) {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle || typeof subtle.digest !== "function") {
    throw new Error("Web Crypto is required to bind the connector context digest.");
  }
  const digest = await subtle.digest("SHA-256", new TextEncoder().encode(value));
  return "sha256:" + Array.from(new Uint8Array(digest),
    (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function validateManifest(manifest) {
  if (!manifest || typeof manifest !== "object" || Array.isArray(manifest)) {
    throw new TypeError("Connector evidence manifest is malformed.");
  }
  const provider = manifest.provider;
  if (provider !== "github" && provider !== "render") {
    throw new TypeError("Connector manifest provider must be GitHub or Render.");
  }
  if (!Number.isSafeInteger(manifest.contextCharacters)
    || manifest.contextCharacters < 1 || manifest.contextCharacters > MAX_CONTEXT_CHARS) {
    throw new RangeError("Connector context character count is outside the supported bounds.");
  }
  if (typeof manifest.contextSha256 !== "string" || !/^sha256:[a-f0-9]{64}$/.test(manifest.contextSha256)) {
    throw new TypeError("Connector context digest is invalid.");
  }
  if (!Array.isArray(manifest.sources) || manifest.sources.length > MAX_SOURCES) {
    throw new RangeError("Connector source manifest exceeds the supported source count.");
  }
  const sources = manifest.sources.map((source) => {
    if (!source || typeof source !== "object" || Array.isArray(source)) {
      throw new TypeError("Connector source manifest entry is malformed.");
    }
    const title = cleanText(source.title, "Connector source title", 220);
    const url = allowedSourceUrl(provider, source.url);
    if (!url) throw new TypeError("Connector source URL is not an allowed HTTPS provider link.");
    const publishedAt = typeof source.publishedAt === "string" && source.publishedAt.trim()
      ? source.publishedAt.trim().slice(0, 80) : null;
    return Object.freeze({ title, url, publishedAt });
  });
  return Object.freeze({
    provider,
    contextCharacters: manifest.contextCharacters,
    contextSha256: manifest.contextSha256,
    sources: Object.freeze(sources),
  });
}

/**
 * Bind a fresh, successful connector result to its provider, bounded context
 * and source links. Does not retain context or snippets in the manifest.
 */
export async function createEntityCoreConnectorEvidenceManifest(provider, connectorRead) {
  if (provider !== "github" && provider !== "render") {
    throw new TypeError("Connector manifest provider must be GitHub or Render.");
  }
  if (!connectorRead || typeof connectorRead !== "object" || Array.isArray(connectorRead)
    || connectorRead.handled !== true || (Array.isArray(connectorRead.needsInput) && connectorRead.needsInput.length)) {
    throw new TypeError("A completed selected-resource read is required for the connector evidence manifest.");
  }
  const context = cleanText(connectorRead.context, "Connector context", MAX_CONTEXT_CHARS);
  if (!Array.isArray(connectorRead.sources) || connectorRead.sources.length > MAX_SOURCES) {
    throw new RangeError("Connector sources exceed the supported source count.");
  }
  const manifest = {
    provider,
    contextCharacters: context.length,
    contextSha256: await sha256(context),
    sources: connectorRead.sources.map((source) => ({
      title: cleanText(source?.title, "Connector source title", 220),
      url: source?.url,
      publishedAt: typeof source?.publishedAt === "string" ? source.publishedAt : null,
    })),
  };
  return validateManifest(manifest);
}

/** Rebuild the complete report from the exact Commander draft and safe manifest. */
export function buildEntityCoreConnectorReportText(answer, manifest) {
  const draftAnswer = cleanText(answer, "Commander draft answer", MAX_DRAFT_CHARS);
  const normalized = validateManifest(manifest);
  const providerLabel = normalized.provider === "github" ? "GitHub" : "Render";
  const sourceSection = normalized.sources.length
    ? "Accepted provider source links (source claims remain unverified):\n" + normalized.sources.map((source, index) => [
        "[" + (index + 1) + "] " + source.title,
        "URL: " + source.url,
        "Published or updated: " + (source.publishedAt || "not reported"),
      ].join("\n")).join("\n\n")
    : "Provider source status: no source links were returned by the selected " + providerLabel + " read.";
  const report = [
    draftAnswer,
    "Selected read-only resource manifest:",
    "Provider: " + providerLabel,
    "Bounded context: " + normalized.contextCharacters + " characters",
    "Context SHA-256: " + normalized.contextSha256,
    sourceSection,
    CONNECTOR_REPORT_LIMITATIONS,
  ].join("\n\n");
  if (report.length > MAX_REPORT_CHARS) throw new RangeError("Connector report exceeds the persisted report size limit.");
  return report;
}

/**
 * Compare the Commander draft with a freshly re-fetched provider context.
 * A changed provider context, source set or provider scope fails closed.
 */
export function verifyEntityCoreConnectorReport(input = {}) {
  const report = input.commanderReport && typeof input.commanderReport === "object"
    && !Array.isArray(input.commanderReport) ? input.commanderReport : null;
  const draftAnswer = typeof report?.draftAnswer === "string" ? report.draftAnswer : "";
  const expectedProvider = input.expectedProvider;
  let expectedManifest = null;
  let expectedReportText = "";
  try {
    if (expectedProvider !== "github" && expectedProvider !== "render") {
      throw new TypeError("Selected provider is invalid.");
    }
    expectedManifest = validateManifest(input.expectedManifest);
    if (expectedManifest.provider !== expectedProvider) throw new TypeError("Provider scope mismatch.");
    expectedReportText = buildEntityCoreConnectorReportText(draftAnswer, expectedManifest);
  } catch {
    expectedReportText = "";
  }
  let commanderManifest = null;
  try { commanderManifest = validateManifest(report?.connectorEvidenceManifest); }
  catch { commanderManifest = null; }
  let dataScoutManifest = null;
  try { dataScoutManifest = validateManifest(input.dataScoutManifest); }
  catch { dataScoutManifest = null; }
  const reportText = typeof report?.reportText === "string" ? report.reportText : "";
  const evidenceRefs = Array.isArray(report?.evidenceRefs) ? report.evidenceRefs : [];
  const acceptedUrls = expectedManifest?.sources.map((source) => source.url) ?? [];
  const checks = [
    {
      checkId: "commander_report_present",
      status: reportText.length > 0 && reportText.length <= MAX_REPORT_CHARS && draftAnswer.trim().length > 0
        ? "passed" : "failed",
    },
    {
      checkId: "report_matches_deterministic_rebuild",
      status: expectedReportText.length > 0 && reportText === expectedReportText ? "passed" : "failed",
    },
    {
      checkId: "connector_provider_matches_selected_scope",
      status: Boolean(expectedManifest && commanderManifest?.provider === expectedProvider) ? "passed" : "failed",
    },
    {
      checkId: "data_scout_manifest_matches_fresh_read",
      status: Boolean(expectedManifest && dataScoutManifest
        && stableJson(dataScoutManifest) === stableJson(expectedManifest)) ? "passed" : "failed",
    },
    {
      checkId: "connector_context_digest_matches_fresh_read",
      status: Boolean(expectedManifest && commanderManifest
        && commanderManifest.contextCharacters === expectedManifest.contextCharacters
        && commanderManifest.contextSha256 === expectedManifest.contextSha256) ? "passed" : "failed",
    },
    {
      checkId: "accepted_source_links_match_fresh_read",
      status: Boolean(expectedManifest && commanderManifest
        && stableJson(commanderManifest.sources) === stableJson(expectedManifest.sources)
        && acceptedUrls.every((url) => reportText.includes(url))) ? "passed" : "failed",
    },
    {
      checkId: "read_only_and_unverified_claims_boundary_preserved",
      status: reportText.includes(CONNECTOR_REPORT_LIMITATIONS)
        && Array.isArray(evidenceRefs) && evidenceRefs.length === 0 ? "passed" : "failed",
    },
  ];
  const verificationStatus = checks.every((item) => item.status === "passed") ? "passed" : "failed";
  return Object.freeze({
    verificationStatus,
    checks: Object.freeze(checks.map((item) => Object.freeze(item))),
    summary: verificationStatus === "passed"
      ? "Connector Commander report integrity passed: the selected provider, fresh bounded context digest, source links, report rebuild and read-only limitations match. Provider claims remain unverified."
      : "Connector Commander report integrity failed: the selected provider, fresh context digest, source links, deterministic report or read-only limitations did not match.",
  });
}
