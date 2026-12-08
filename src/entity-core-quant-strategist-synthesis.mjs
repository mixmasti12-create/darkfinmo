const MAX_SOURCES = 6;
const MAX_QUERY_CHARS = 500;
const MAX_MATERIAL_BYTES = 20_000;
const REF_PATTERN = /^(?:Q1|S[1-6])$/;
const DISALLOWED_ADVICE = /\b(?:buy|sell|hold|bullish|bearish|outperform|underperform|price target|target price|trade|trading|order|entry point|exit point|upside|downside|price prediction|price forecast)\b/i;
const NUMERIC_OUTPUT = /[0-9%$₹€£]/;

function cleanText(value, field, max) {
  if (typeof value !== "string") throw new TypeError(field + " must be text.");
  const result = value.replace(/[\u0000-\u001f\u007f]/g, " ").trim();
  if (!result || result.length > max) throw new Error(field + " must contain 1 to " + max + " characters.");
  return result;
}
function optionalText(value, max) {
  return typeof value === "string"
    ? value.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, max)
    : "";
}
function normalizeTimestamp(value) {
  if (typeof value !== "string" || !Number.isFinite(Date.parse(value))) return null;
  return new Date(value).toISOString();
}
function normalizeSources(value) {
  if (!Array.isArray(value) || value.length > MAX_SOURCES) {
    throw new Error("Quant Strategist evidence context is limited to six retrieved source records.");
  }
  return value.map((source, index) => {
    if (!source || typeof source !== "object" || Array.isArray(source)) {
      throw new TypeError("Quant Strategist source " + (index + 1) + " is invalid.");
    }
    let url;
    try { url = new URL(source.url); } catch { throw new Error("Quant Strategist source URL is malformed."); }
    if (url.protocol !== "https:" || url.username || url.password) {
      throw new Error("Quant Strategist accepts HTTPS public source URLs only.");
    }
    const retrievedAt = normalizeTimestamp(source.retrievedAt);
    if (!retrievedAt) throw new Error("Quant Strategist source requires an explicit retrieval timestamp.");
    return {
      sourceRef: "S" + (index + 1),
      title: cleanText(source.title, "Quant Strategist source title", 220),
      url: url.toString(),
      snippet: optionalText(source.snippet, 500),
      pageExcerpt: optionalText(source.pageExcerpt, 800),
      publishedAt: normalizeTimestamp(source.publishedAt),
      retrievedAt,
      pageStatus: ["retrieved-unverified", "search-snippet-only"].includes(source.pageStatus)
        ? source.pageStatus : "unknown",
    };
  });
}
function safeEvidenceText(value, field, max) {
  const text = cleanText(value, field, max);
  if (NUMERIC_OUTPUT.test(text) || DISALLOWED_ADVICE.test(text)) {
    throw new Error(field + " contains a number, directional call or investment instruction outside this commentary contract.");
  }
  return text;
}

/**
 * Build a non-directional evidence-coverage commentary request from the
 * deterministic Quant material and already-retrieved source leads.
 * This module does not fetch sources or calculate financial metrics.
 */
export function createQuantStrategistSynthesisRequest(input = {}) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new TypeError("Quant Strategist synthesis input must be an object.");
  }
  const query = cleanText(input.query, "Quant Strategist research request", MAX_QUERY_CHARS);
  const material = input.quantitativeReviewMaterial;
  if (!material || typeof material !== "object" || Array.isArray(material)
    || material.materialVersion !== 1) {
    throw new Error("Quant Strategist synthesis requires versioned deterministic quantitative review material.");
  }
  const encodedMaterial = JSON.stringify(material);
  if (typeof encodedMaterial !== "string" || new TextEncoder().encode(encodedMaterial).byteLength > MAX_MATERIAL_BYTES) {
    throw new Error("Quant Strategist deterministic review material exceeds its bounded context limit.");
  }
  const sources = normalizeSources(input.sources ?? []);
  const allowedRefs = ["Q1", ...sources.map((source) => source.sourceRef)];
  const responseSchema = {
    type: "object",
    properties: {
      summary: { type: "string" },
      summaryRefs: {
        type: "array",
        minItems: 1,
        maxItems: 3,
        items: { type: "string", enum: allowedRefs },
      },
      observations: {
        type: "array",
        maxItems: 4,
        items: {
          type: "object",
          properties: {
            text: { type: "string" },
            refs: {
              type: "array",
              minItems: 1,
              maxItems: 3,
              items: { type: "string", enum: allowedRefs },
            },
          },
          required: ["text", "refs"],
          additionalProperties: false,
        },
      },
      gaps: { type: "array", maxItems: 5, items: { type: "string" } },
    },
    required: ["summary", "summaryRefs", "observations", "gaps"],
    additionalProperties: false,
  };
  const messages = [
    {
      role: "system",
      content: [
        "You are Quant Strategist, a quantitative research employee inside DarkFinMo.",
        "Your task is only to explain data coverage, provenance metadata, validation state and explicit limitations in the supplied deterministic material.",
        "Q1 refers to the deterministic quantitative review material. S1–S6 refer only to the supplied retrieved source records.",
        "Use no outside knowledge, do not browse or fetch URLs, do not calculate or restate numeric values, percentages, prices, returns, ratios or dates.",
        "Do not give a direction, market outlook, forecast, valuation, buy/sell/hold view, price target, trade or transaction instruction.",
        "Do not infer that a publisher claim, issuer disclosure or market observation is true just because it appears in the supplied records.",
        "Every summary must cite Q1 and may also cite relevant S1–S6 records. Every observation must cite its exact supplied refs. Describe missing evidence as a gap rather than filling it in.",
        "Keep the commentary non-directional and suitable for independent Risk Auditor review. Return only the requested JSON object.",
      ].join("\n"),
    },
    {
      role: "user",
      content: JSON.stringify({ request: query, quantitativeReviewMaterial: material, sources }),
    },
  ];
  return Object.freeze({ messages, responseSchema, sourceRefs: allowedRefs });
}

/** Reject unsupported citations, numbers and investment instructions in model commentary. */
export function normalizeQuantStrategistSynthesis(value, allowedSourceRefs) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("Quant Strategist model output must be a structured object.");
  }
  const allowed = new Set(Array.isArray(allowedSourceRefs)
    ? allowedSourceRefs.filter((ref) => typeof ref === "string" && REF_PATTERN.test(ref))
    : []);
  if (!allowed.has("Q1")) throw new Error("Quant Strategist output validation requires deterministic review material reference Q1.");
  if (Object.keys(value).some((key) => !["summary", "summaryRefs", "observations", "gaps"].includes(key))) {
    throw new Error("Quant Strategist model output contains unsupported fields.");
  }
  const summary = safeEvidenceText(value.summary, "Quant Strategist summary", 700);
  if (!Array.isArray(value.summaryRefs) || value.summaryRefs.length < 1 || value.summaryRefs.length > 3) {
    throw new Error("Quant Strategist summary must cite one to three supplied references.");
  }
  const summaryRefs = [...new Set(value.summaryRefs.map((ref) => {
    if (typeof ref !== "string" || !allowed.has(ref)) {
      throw new Error("Quant Strategist summary cites evidence outside the supplied context.");
    }
    return ref;
  }))];
  if (!summaryRefs.includes("Q1")) {
    throw new Error("Quant Strategist summary must cite deterministic quantitative review reference Q1.");
  }
  if (!Array.isArray(value.observations) || value.observations.length > 4
    || !Array.isArray(value.gaps) || value.gaps.length > 5) {
    throw new Error("Quant Strategist observations or gaps exceed their bounded limits.");
  }
  const observations = value.observations.map((item, index) => {
    if (!item || typeof item !== "object" || Array.isArray(item)
      || Object.keys(item).some((key) => !["text", "refs"].includes(key))) {
      throw new Error("Quant Strategist observation " + (index + 1) + " is malformed.");
    }
    const text = safeEvidenceText(item.text, "Quant Strategist observation", 260);
    if (!Array.isArray(item.refs) || item.refs.length < 1 || item.refs.length > 3) {
      throw new Error("Every Quant Strategist observation must cite one to three supplied references.");
    }
    const refs = [...new Set(item.refs.map((ref) => {
      if (typeof ref !== "string" || !allowed.has(ref)) {
        throw new Error("Quant Strategist observation cites evidence outside the supplied context.");
      }
      return ref;
    }))];
    return { text, refs };
  });
  const gaps = value.gaps.map((gap) => safeEvidenceText(gap, "Quant Strategist evidence gap", 180));
  const reportText = [
    "Quant Strategist local-model evidence commentary — non-directional and not investment advice",
    "",
    summary + " [" + summaryRefs.join(", ") + "]",
    ...(observations.length ? ["", "Evidence-coverage observations", ...observations.map((item) =>
      "- " + item.text + " [" + item.refs.join(", ") + "]")] : []),
    ...(gaps.length ? ["", "Evidence gaps", ...gaps.map((gap) => "- " + gap)] : []),
    "",
    "The deterministic Risk Auditor checks remain authoritative. This commentary does not verify source claims or establish an investment decision.",
  ].join("\n");
  return Object.freeze({
    summary,
    summaryRefs: Object.freeze(summaryRefs),
    observations: observations.map((item) => Object.freeze({ text: item.text, refs: Object.freeze(item.refs) })),
    gaps: Object.freeze(gaps),
    reportText: reportText.slice(0, 2_600),
  });
}
