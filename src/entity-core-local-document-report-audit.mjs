/**
 * Deterministic manifest and report-integrity checks for browser-local
 * document analysis. Extracted text remains ephemeral; only metadata and
 * SHA-256 digests are carried into the task execution receipts.
 */

export const LOCAL_DOCUMENT_REPORT_LIMITATIONS =
  "Integrity boundary: the report is checked against the exact browser-local extracted-text manifest. Hashes prove consistency, not document authenticity, factual accuracy, malware safety, or executable correctness. Selected files are treated as untrusted text and are not executed, imported, or run as macros.";

const MAX_FILES = 3;
const MAX_REPORT_CHARS = 10_000;
const MAX_DRAFT_CHARS = 7_000;
const MAX_FILE_NAME = 120;
const ALLOWED_KINDS = new Set([
  "text", "markdown", "csv", "jsonl", "source-code", "word", "spreadsheet", "pdf",
]);

function stableJson(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return "[" + value.map(stableJson).join(",") + "]";
  return "{" + Object.keys(value).sort().map((key) =>
    JSON.stringify(key) + ":" + stableJson(value[key])).join(",") + "}";
}

async function sha256(value, field) {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle || typeof subtle.digest !== "function") {
    throw new Error("Web Crypto is required to bind the local-document " + field + " digest.");
  }
  const digest = await subtle.digest("SHA-256", new TextEncoder().encode(value));
  return "sha256:" + Array.from(new Uint8Array(digest),
    (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function requiredText(value, field, max) {
  if (typeof value !== "string" || !value.trim() || value.trim().length > max) {
    throw new TypeError(field + " must contain 1 to " + max + " characters.");
  }
  return value.trim();
}

function validateManifest(manifest) {
  if (!Array.isArray(manifest) || manifest.length < 1 || manifest.length > MAX_FILES) {
    throw new RangeError("A local-document report requires one to " + MAX_FILES + " selected file manifests.");
  }
  return manifest.map((item) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      throw new TypeError("Local-document manifest entry is malformed.");
    }
    const fileName = requiredText(item.fileName, "Local file name", MAX_FILE_NAME);
    if (names.has(fileName)) throw new TypeError("Local-document manifest file names must be unique.");
    names.add(fileName);
    const kind = requiredText(item.kind, "Local file kind", 32);
    if (!ALLOWED_KINDS.has(kind)) throw new TypeError("Local-document manifest kind is unsupported.");
    if (!Number.isSafeInteger(item.fileSize) || item.fileSize < 1 || item.fileSize > 5 * 1024 * 1024) {
      throw new RangeError("Local-document manifest file size is outside the supported bounds.");
    }
    if (!Number.isSafeInteger(item.extractedCharacters) || item.extractedCharacters < 1
      || item.extractedCharacters > 7_200 + 8 * 150) {
      throw new RangeError("Local-document extracted-text character count is outside the supported bounds.");
    }
    if (!Number.isSafeInteger(item.chunkCount) || item.chunkCount < 1 || item.chunkCount > 8) {
      throw new RangeError("Local-document chunk count is outside the supported bounds.");
    }
    if (!Number.isSafeInteger(item.parserWarningCount) || item.parserWarningCount < 0 || item.parserWarningCount > 20) {
      throw new RangeError("Local-document parser warning count is outside the supported bounds.");
    }
    if (typeof item.extractedTextSha256 !== "string" || !/^sha256:[a-f0-9]{64}$/.test(item.extractedTextSha256)) {
      throw new TypeError("Local-document extracted-text digest is invalid.");
    }
    return Object.freeze({
      fileName,
      kind,
      fileSize: item.fileSize,
      extractedCharacters: item.extractedCharacters,
      chunkCount: item.chunkCount,
      parserWarningCount: item.parserWarningCount,
      extractedTextSha256: item.extractedTextSha256,
    });
  });
}

/**
 * Build a content-bound manifest from the exact chunk titles/text passed to
 * Commander. The original File bytes and extracted text are never persisted.
 */
export async function createEntityCoreLocalDocumentManifest(files) {
  if (!Array.isArray(files) || files.length < 1 || files.length > MAX_FILES) {
    throw new RangeError("Local document intake supports one to " + MAX_FILES + " files.");
  }
  const manifest = [];
  for (const file of files) {
    const fileName = requiredText(file?.fileName, "Local file name", MAX_FILE_NAME);
    const kind = requiredText(file?.kind, "Local file kind", 32);
    if (!ALLOWED_KINDS.has(kind)) throw new TypeError("Local file kind is not supported.");
    if (!Number.isSafeInteger(file?.fileSize) || file.fileSize < 1 || file.fileSize > 5 * 1024 * 1024) {
      throw new RangeError("Local file size is outside the supported bounds.");
    }
    if (!Array.isArray(file?.chunks) || file.chunks.length < 1 || file.chunks.length > 8) {
      throw new RangeError("Local file chunk count is outside the supported bounds.");
    }
    const chunks = file.chunks.map((chunk) => ({
      title: requiredText(chunk?.title, "Local document chunk title", 240),
      content: requiredText(chunk?.content, "Local document chunk content", 1_200),
    }));
    const extractedCharacters = chunks.reduce((sum, chunk) => sum + chunk.content.length, 0);
    const parserWarningCount = Array.isArray(file.warnings) ? file.warnings.length : 0;
    const extractedTextSha256 = await sha256(chunks.map((chunk) => chunk.content).join("\n"), "extracted text");
    manifest.push({
      fileName,
      kind,
      fileSize: file.fileSize,
      extractedCharacters,
      chunkCount: chunks.length,
      parserWarningCount,
      extractedTextSha256,
    });
  }
  return Object.freeze(validateManifest(manifest));
}

/** Rebuild the published report solely from the Commander draft and intake manifest. */
export function buildEntityCoreLocalDocumentReportText(answer, manifest) {
  const draftAnswer = requiredText(answer, "Commander draft answer", MAX_DRAFT_CHARS);
  const normalized = validateManifest(manifest);
  const fileLines = normalized.map((item, index) => [
    "[" + (index + 1) + "] " + item.fileName + " (" + item.kind + ")",
    "File size: " + item.fileSize + " bytes",
    "Extracted text: " + item.extractedCharacters + " characters in " + item.chunkCount + " chunk(s)",
    "Parser warnings: " + item.parserWarningCount,
    "Extracted-text SHA-256: " + item.extractedTextSha256,
  ].join("\n"));
  const report = [
    draftAnswer,
    "Browser-local document manifest (metadata and extracted-text hashes; no original file bytes):\n" + fileLines.join("\n\n"),
    LOCAL_DOCUMENT_REPORT_LIMITATIONS,
  ].join("\n\n");
  if (report.length > MAX_REPORT_CHARS) throw new RangeError("Local-document report exceeds the persisted report size limit.");
  return report;
}

/**
 * Check the Commander report against the exact manifest captured by Data Scout.
 * This validates report integrity and file-context identity, not document truth.
 */
export function verifyEntityCoreLocalDocumentReport(input = {}) {
  const report = input.commanderReport && typeof input.commanderReport === "object"
    && !Array.isArray(input.commanderReport) ? input.commanderReport : null;
  const draftAnswer = typeof report?.draftAnswer === "string" ? report.draftAnswer : "";
  const expectedManifest = Array.isArray(input.expectedManifest) ? input.expectedManifest : [];
  let expectedReportText = "";
  let validManifest = [];
  try {
    validManifest = validateManifest(expectedManifest);
    expectedReportText = buildEntityCoreLocalDocumentReportText(draftAnswer, validManifest);
  } catch {
    expectedReportText = "";
  }
  const reportText = typeof report?.reportText === "string" ? report.reportText : "";
  let commanderManifest = [];
  try {
    commanderManifest = validateManifest(report?.localDocumentManifest);
  } catch {
    commanderManifest = [];
  }
  const manifestMatches = validManifest.length > 0
    && stableJson(commanderManifest) === stableJson(validManifest);
  const evidenceRefs = Array.isArray(report?.evidenceRefs) ? report.evidenceRefs : [];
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
      checkId: "local_document_manifest_matches_intake",
      status: manifestMatches ? "passed" : "failed",
    },
    {
      checkId: "local_document_content_digests_valid",
      status: validManifest.length > 0 && validManifest.every((item) =>
        /^sha256:[a-f0-9]{64}$/.test(item.extractedTextSha256)) ? "passed" : "failed",
    },
    {
      checkId: "evidence_references_match_local_manifest",
      status: Array.isArray(evidenceRefs) && evidenceRefs.length === 0 ? "passed" : "failed",
    },
    {
      checkId: "privacy_and_untrusted_input_limits_preserved",
      status: reportText.includes(LOCAL_DOCUMENT_REPORT_LIMITATIONS) ? "passed" : "failed",
    },
  ];
  const verificationStatus = checks.every((item) => item.status === "passed") ? "passed" : "failed";
  return Object.freeze({
    verificationStatus,
    checks: Object.freeze(checks.map((item) => Object.freeze(item))),
    summary: verificationStatus === "passed"
      ? "Local-document Commander report integrity passed: its exact draft, file manifest, extracted-text digests and privacy limitations match the Data Scout intake. Document claims and safety remain unverified."
      : "Local-document Commander report integrity failed: the draft, local file manifest, content digests, evidence references or privacy limitations did not match the Data Scout intake.",
  });
}
