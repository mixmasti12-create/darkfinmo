const CHECK_IDS = Object.freeze([
  "public_research_report_present",
  "public_report_matches_deterministic_rebuild",
  "public_evidence_refs_match_accepted_ledger",
  "public_accepted_source_urls_present",
  "public_source_truth_limits_preserved",
]);

function text(value, max) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function normalizedSources(value) {
  if (!Array.isArray(value) || value.length === 0 || value.length > 6) return [];
  const sources = value.flatMap((source) => {
    if (!source || typeof source !== "object" || Array.isArray(source)) return [];
    let url;
    try { url = new URL(source.url); } catch { return []; }
    if (url.protocol !== "https:" || url.username || url.password || url.href.length > 500) return [];
    const title = text(source.title, 120).replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ");
    const retrievedAt = Number.isFinite(Date.parse(source.retrievedAt))
      ? new Date(source.retrievedAt).toISOString() : "";
    if (!title || !retrievedAt) return [];
    return [{
      title,
      url: url.href,
      publishedAt: text(source.publishedAt, 100),
      retrievedAt,
    }];
  });
  return sources.length === value.length ? sources : [];
}

function normalizedEvidenceRefs(value) {
  if (!Array.isArray(value) || value.length === 0 || value.length > 6) return [];
  const refs = value.filter((item) => typeof item === "string"
    && item.trim().length > 0 && item.trim().length <= 100)
    .map((item) => item.trim());
  if (refs.length !== value.length) return [];
  return [...new Set(refs)];
}

export function buildEntityCorePublicResearchReport(input = {}) {
  const draftAnswer = text(input.draftAnswer, 3_500);
  const sources = normalizedSources(input.sources);
  const evidenceRefs = normalizedEvidenceRefs(input.evidenceRefs);
  const sourceLines = sources.map((source, index) => [
    "[S" + (index + 1) + "] " + source.title,
    "URL: " + source.url,
    source.publishedAt ? "Published: " + source.publishedAt : "Publication date: unavailable",
    "Retrieved: " + source.retrievedAt,
  ].join("\n"));
  const reportText = [
    "Public research report",
    "",
    "Commander analysis",
    draftAnswer || "Commander did not provide an analysis.",
    "",
    "Accepted public sources",
    ...(sourceLines.length ? sourceLines : ["No eligible public source was accepted."]),
    "",
    "Evidence references",
    evidenceRefs.length ? evidenceRefs.join(", ") : "No accepted evidence reference is available.",
    "",
    "Evidence boundary",
    "Risk Auditor checked report reconstruction, evidence linkage and accepted source metadata only.",
    "Publisher, issuer and underlying factual claims have not been independently verified.",
  ].join("\n");
  return { reportText, draftAnswer, evidenceRefs, acceptedSourceUrls: sources.map((source) => source.url) };
}

export function verifyEntityCorePublicResearchReport(input = {}) {
  const expected = buildEntityCorePublicResearchReport({
    draftAnswer: input.draftAnswer,
    sources: input.acceptedSources,
    evidenceRefs: input.expectedEvidenceRefs,
  });
  const report = input.commanderReport && typeof input.commanderReport === "object"
    && !Array.isArray(input.commanderReport) ? input.commanderReport : null;
  const reportText = text(report?.reportText, 10_000);
  const reportRefs = normalizedEvidenceRefs(report?.evidenceRefs);
  const expectedRefs = expected.evidenceRefs;
  const sameRefs = reportRefs.length === expectedRefs.length
    && reportRefs.every((ref, index) => ref === expectedRefs[index]);
  const checks = [
    {
      checkId: CHECK_IDS[0],
      status: reportText.length > 0 && reportText.length <= 10_000 ? "passed" : "failed",
      summary: "Commander returned a bounded public-research report.",
    },
    {
      checkId: CHECK_IDS[1],
      status: reportText === expected.reportText ? "passed" : "failed",
      summary: "The report matches the deterministic rebuild from the reviewed answer and accepted sources.",
    },
    {
      checkId: CHECK_IDS[2],
      status: sameRefs && expectedRefs.length > 0 ? "passed" : "failed",
      summary: "The report references exactly the accepted evidence ledger.",
    },
    {
      checkId: CHECK_IDS[3],
      status: expected.acceptedSourceUrls.length > 0
        && expected.acceptedSourceUrls.every((url) => reportText.includes(url))
        ? "passed" : "failed",
      summary: "Every accepted HTTPS source URL is present in the report.",
    },
    {
      checkId: CHECK_IDS[4],
      status: reportText.includes("Publisher, issuer and underlying factual claims have not been independently verified.")
        ? "passed" : "failed",
      summary: "The report preserves the explicit source-truth limitation.",
    },
  ];
  const verificationStatus = checks.every((check) => check.status === "passed") ? "passed" : "failed";
  return {
    verificationStatus,
    checks,
    summary: verificationStatus === "passed"
      ? "Risk Auditor verified public-research report reconstruction, accepted evidence linkage and source limitations. Underlying factual claims remain unverified."
      : "Public-research report integrity verification failed; Commander publication is blocked.",
    reportText: expected.reportText,
    evidenceRefs: expectedRefs,
  };
}
