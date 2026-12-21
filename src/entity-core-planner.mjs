import { resolveEntityCoreIntent } from "./entity-core-intent-registry.mjs";
const C = {
  conversation: "general.conversation-assistance", research: "general.public-web-research",
  documents: "general.local-document-analysis", experience: "general.first-party-experience-review",
  activity: "general.local-evidence-memory", github: "general.github-readonly",
  render: "general.render-readonly", connected: "general.connected-app-review",
  finance: "finance-news.direct-research",
};
const searchIntent = q => /\b(research|look up|search(?:ing)?(?:\s+for)?|latest|current|today|recent|news|sources|find out|verify online)\b/i.test(q);
const TICKER_STOP_WORDS = new Set([
  "US","USA","USD","INR","EUR","GBP","GDP","CPI","PCE","RBI","SEBI","NSE","BSE","NYSE","NASDAQ","ETF","CEO","IPO","API","AI",
  // Common interface, browser and developer acronyms are not stock symbols.
  "UX","UI","URL","URI","HTTP","HTTPS","HTML","CSS","JS","TS","SQL","CSV","JSON","PDF","DOCX","XLSX","XML","YAML","YML","DOM",
  "CI","CD","DB","OS","ID","QA","PR","MR","CLI","IDE","CPU","GPU","RAM","SSD",
  // Common AI, cloud and platform terms must not be mistaken for issuer tickers.
  "GPT","LLM","RAG","MCP","AGI","ML","NLP","AWS","SDK","SAAS","IOT","OSS","SRE","MLOPS"
]);
const tickerOnly = q => /^[A-Z][A-Z0-9.^-]{1,11}$/.test(q.trim()) && !TICKER_STOP_WORDS.has(q.trim());
const hasTickerToken = q => tickerOnly(q) || (q.match(/\b[A-Z][A-Z0-9.^-]{1,11}\b/g) ?? []).some(token => !TICKER_STOP_WORDS.has(token));
const financeLookup = q => hasTickerToken(q) || (
  !/\b(my|mine|personal|salary|income|paycheck|budget|bank account|account number|repayment|borrowed|expenses)\b/i.test(q)
  && /\b(stock|stocks|share|shares|ticker|equity|market|company|issuer|earnings|results|filing|quarterly|NSE|BSE|NYSE|NASDAQ|ETF|index|indices|RBI|SEBI|central banks?|finance|financial|economy|economic|economics|GDP|inflation|CPI|PCE|macroeconomic|macroeconomics|macro|interest rates?|yields?|bonds?|forex|foreign exchange|currenc(?:y|ies)|commodit(?:y|ies)|gold prices?|silver prices?|crude oil|oil prices?|natural gas|copper prices?|energy markets?|crypto(?:currency)?|bitcoin|ethereum|monetary policy|fiscal policy|financial institutions?|regulators?|regulation|geopolitic(?:al)?)\b/i.test(q)
);
const experienceIntent = q => /\b(?:review|audit|assess|check)\s+(?:the\s+)?(?:UX|UI|user experience|interface|product flow|accessibility)\b/i.test(q) || /\b(?:UX|UI|user experience|interface|product flow)\s+(?:review|audit|assessment)\b/i.test(q);
const activityIntent = q => /\b(?:show|list|review|summarize)\s+(?:my\s+)?(?:recent\s+)?(?:tasks?|activity|task history|activity history)\b/i.test(q) || /\b(?:show|list|review|summarize)\s+(?:my\s+)?(?:recent\s+)?(?:\w+\s+){1,2}(?:task activity|task history|activity history)\b/i.test(q) || /\b(?:what have you been working on|what are you working on|show my recent activity)\b/i.test(q);
const codingIntent = q => /\b(?:code|coding|programming|debug|debugging|refactor|typescript|javascript|python|sql|react|node\.?js|html|css|stack trace|unit tests?|api endpoint|source code)\b/i.test(q);
const makeSteps = items => items.map(([stepId, instruction, expectedOutcome]) => ({ stepId, instruction, expectedOutcome }));
export function planEntityCoreRequest(input, now = new Date()) {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("Entity Core planner input must be an object.");
  const query = typeof input.query === "string" ? input.query.trim() : "";
  if (!query || query.length > 4000) throw new Error("Entity Core planner query must contain 1 to 4,000 characters.");
  const pendingCapabilityId = typeof input.pendingCapabilityId === "string" ? input.pendingCapabilityId : null;
  const pendingConnectorIntent = pendingCapabilityId === C.github ? "github"
    : pendingCapabilityId === C.render ? "render"
      : pendingCapabilityId === C.connected ? "both" : null;
  const explicitConnectorIntent = ["github", "render", "both"].includes(input.connectorIntent)
    ? input.connectorIntent : null;
  const connector = explicitConnectorIntent ?? pendingConnectorIntent;
  const connectorIntentSource = explicitConnectorIntent
    ? "explicit"
    : pendingConnectorIntent ? "pending-capability" : null;
  const pendingResearch = pendingCapabilityId === C.research;
  const pendingDocuments = pendingCapabilityId === C.documents;
  const pendingExperience = pendingCapabilityId === C.experience;
  const pendingActivity = pendingCapabilityId === C.activity;
  const pendingCoding = pendingCapabilityId === "general.coding-assistance";
  const pendingFinance = pendingCapabilityId === C.finance;
  const hasAttachments = input.hasAttachments === true || pendingDocuments;
  const quantComplexBenchmark = !connector && !hasAttachments
    && (/\b(?:run|start|execute)\b.{0,100}\bcomplex\b.{0,40}\bquant(?:itative)?\b.{0,60}\bbenchmark\b/i.test(query)
      || /\b(?:run|start|execute)\b.{0,100}\bquant(?:itative)?\b.{0,60}\bcomplex\b.{0,60}\bbenchmark\b/i.test(query));
  const quantStandardBenchmark = !connector && !hasAttachments && !quantComplexBenchmark
    && /\b(?:run|start|execute)\b.{0,100}\bquant(?:itative)?\b.{0,60}\bbenchmark\b/i.test(query);
  const quantBenchmark = quantStandardBenchmark || quantComplexBenchmark;
  const explicitExperienceIntent = experienceIntent(query) || pendingExperience;
  const codeIntent = codingIntent(query) || input.containsSourceCode === true || pendingCoding;
  const explicitResearchIntent = input.researchEnabled === true || searchIntent(query) || pendingResearch;
  const explicitCodeChangeIntent = /\b(?:write|create|generate|build|implement|debug|fix|refactor)\b/i.test(query) || pendingCoding;
  const experience = !connector && explicitExperienceIntent && !codingIntent(query);
  const activity = !connector && !experience && (activityIntent(query) || pendingActivity);
  // A technical topic is not a code-generation request. Explicit research
  // wording takes precedence unless code assistance is the saved pending capability.
  const coding = !connector && !experience && !activity && codeIntent
    && (!explicitResearchIntent || explicitCodeChangeIntent);
  const finance = !connector && !experience && !activity && !coding
    && (quantBenchmark || input.financeDomain === true || hasTickerToken(query) || pendingFinance);
  const research = !quantBenchmark && !connector && !experience && !activity
    && (explicitResearchIntent || (finance && financeLookup(query)) || pendingFinance);
  const intentResolution = resolveEntityCoreIntent({
    quantComplexBenchmark,
    quantStandardBenchmark,
    connectorIntent: connector,
    connectorIntentSource,
    experience,
    activity,
    coding,
    finance,
    hasAttachments,
    research,
    pendingCapabilityId,
    ownerResearchEnabled: input.researchEnabled === true,
    financeDomain: input.financeDomain === true,
    tickerDetected: hasTickerToken(query),
    sourceCodeAttached: input.containsSourceCode === true,
  });
  const domain = intentResolution.domain;
  let route = intentResolution.route;
  let capabilityId = intentResolution.capabilityId;
  let approvalGate = intentResolution.approvalGate;
  let planSteps;
  if (intentResolution.kind === "quant-benchmark") {
    const complexProfile = quantComplexBenchmark;
    const qualifier = complexProfile ? "complex" : "standard";
    const stepBase = "entity-core-quant-" + qualifier + "-benchmark";
    planSteps = [
      {
        stepId: "run-" + stepBase,
        instruction: "Quant Strategist executes the registered five-case " + qualifier + " synthetic finance-calculation suite against the already-loaded Entity Core local model. No live sources or finance tools are permitted.",
        expectedOutcome: "A model-identified, invocation-bound five-case calculation artifact with deterministic case results and explicit limitations.",
        agentId: "quant-strategist",
        executorId: "entity-core-finance-news-quant",
        dependsOn: [],
      },
      {
        stepId: "audit-" + stepBase,
        instruction: "Risk Auditor independently replays the exact Quant " + qualifier + " artifact, checks the attested model digest and five same-run model invocations, and records a separate account-bound verification.",
        expectedOutcome: "A passing or failed " + qualifier + "-profile quantitative-output-integrity receipt bound to the exact Quant task, run, step and tool invocation.",
        agentId: "risk-auditor",
        executorId: "entity-core-finance-news-risk-audit",
        dependsOn: ["run-" + stepBase],
      },
    ];
  } else if (intentResolution.kind === "connector-read") {
    planSteps = connector === "both"
      ? makeSteps([
          ["resolve-selected-resources", "Confirm one explicitly selected GitHub repository and one selected Render service.", "Both selections are explicit and authorized."],
          ["read-github-evidence", "Read selected repository metadata, files, pulls or checks relevant to the request.", "Bounded GitHub evidence and source links."],
          ["read-render-evidence", "Read selected service metadata, deploy history or bounded logs relevant to the request.", "Bounded Render evidence without secret-bearing fields."],
          ["synthesize-readonly-evidence", "Compare both read-only result sets and disclose gaps or contradictions.", "One answer linked to both evidence sets."],
        ])
      : makeSteps([
          ["resolve-selected-resource", "Resolve the explicitly selected resource and confirm its read-only grant.", "One authorized resource is identified."],
          ["read-selected-resource", "Retrieve only requested metadata, source, pull/check or service/deploy/log records.", "Bounded read-only evidence and source links."],
          ["synthesize-readonly-evidence", "Summarize supported findings and identify gaps.", "One answer with provenance and limitations."],
        ]);
  } else if (intentResolution.kind === "experience-review") {
    planSteps = makeSteps([
      ["collect-user-observations", "Use only product-flow or interface observations and files supplied by the user.", "Bounded observation set with sensitive details rejected."],
      ["index-experience-dimensions", "Index task clarity, accessibility, mobile layout, error/loading, privacy/consent and evidence/risk disclosure.", "Six dimension records with matching excerpts."],
      ["report-review-limitations", "Explain that mentioned topics are not conformance passes and no live site or telemetry was inspected.", "Transparent first-party observation review."],
    ]);
  } else if (intentResolution.kind === "task-history") {
    planSteps = makeSteps([
      ["read-local-task-ledger", "Read recent Entity Core tasks from the current browser profile.", "Bounded list of recent local tasks."],
      ["collect-local-traces", "Attach recent trace events and recorded outcomes.", "Task-level event history without external account access."],
      ["summarize-local-activity", "Disclose that hosted or other-device work is excluded.", "Local-only activity report."],
    ]);
  } else if (intentResolution.kind === "source-code-review") {
    planSteps = makeSteps([
      ["validate-source-files", "Validate selected UTF-8 source/config files and enforce size and parser limits.", "Bounded source text; unsupported or binary files remain excluded."],
      ["inspect-without-execution", "Review structure, control flow, error handling and security boundaries as untrusted text; do not execute or import it.", "Evidence-linked static observations only."],
      ["propose-patch-and-tests", "Suggest a minimal patch and regression tests, stating assumptions and uncovered cases.", "A proposed diff and test suggestions; nothing is written or run."],
      ...(research ? [["research-current-docs", "Search free public technical documentation when the request explicitly needs current references.", "Additional unverified technical source leads."]] : []),
    ]);
  } else if (intentResolution.kind === "coding-assistance") {
    planSteps = makeSteps([
      ["clarify-code-objective", "Identify the programming language, target behavior, inputs and constraints from the request.", "A bounded implementation objective or one essential follow-up."],
      ["design-and-generate-code", "Produce code with input validation, error handling and maintainable structure.", "A proposed implementation in the chat; no repository is modified."],
      ["propose-regression-tests", "Provide focused tests and explain the cases they cover.", "Test code and a verification checklist; tests are not claimed as run."],
      ...(research ? [["research-current-docs", "Search free public technical documentation when current version details are requested.", "Additional unverified technical source leads."]] : []),
    ]);
  } else if (intentResolution.kind === "finance-research") {
    planSteps = makeSteps([
      ...(hasAttachments ? [["keep-attachments-local", "Keep attached file contents inside Entity Core unless the user explicitly selects a separate sharing action.", "Original file contents remain within this chat."]] : []),
      ...(research ? [["search-public-sources", "Search public sources for relevant company, market and news evidence; preserve publisher, publication and retrieval timestamps.", "Unverified source leads with original URLs."]] : []),
      ["resolve-instrument", "Resolve a ticker or company name to an exact instrument and exchange; present candidates instead of guessing when ambiguous.", "A reference match or explicit ambiguity status."],
      ["retrieve-permitted-market-data", "Retrieve only an enabled, permitted market-data source and disclose freshness, exchange, currency and coverage limits.", "Timestamped source metrics or an explicit unavailable status."],
      ["produce-analysis-and-scenarios", "Return the available company/news evidence and quantitative scenario estimates, clearly separating experimental distributions from validated forecasts.", "One direct report with citations, uncertainty and evidence gaps."],
      ["preserve-evidence-and-task-state", "Attach retrieved evidence to the Entity Core task and record completion or a specific blocked reason.", "A completed task with source-linked output, or a truthful blocker."],
    ]);
  } else if (intentResolution.kind === "document-analysis") {
    planSteps = makeSteps([
      ["validate-selected-files", "Validate formats and apply per-format size and parser limits.", "Only supported bounded files enter analysis."],
      ["extract-local-content", "Read selected file content in this browser without uploading or executing it.", "Bounded excerpts and parser warnings."],
      ["analyze-document-content", "Explain findings and uncertainties supported by extracted content.", "Document analysis tied to supplied content."],
      ...(research ? [
        ["search-public-sources", "Search public sources requested alongside the file analysis.", "Additional unverified source leads."],
        ["preserve-source-provenance", "Keep document-derived findings separate from web-source leads and preserve source timestamps.", "A report that distinguishes supplied-file evidence from public research."],
      ] : []),
    ]);
  } else if (intentResolution.kind === "public-research") {
    planSteps = makeSteps([
      ["search-public-sources", "Use the available free public-search adapter for relevant source leads.", "Timestamped HTTPS source leads."],
      ["preserve-provenance", "Keep publisher links, publication dates when supplied and retrieval timestamps distinct.", "Task-linked unverified evidence records."],
      ["synthesize-with-caveats", "Use retrieved evidence for current claims and disclose missing corroboration.", "Cited explanation with uncertainty disclosed."],
    ]);
  } else {
    planSteps = makeSteps([
      ["understand-request", "Interpret the request and identify genuinely missing inputs.", "Bounded response objective."],
      ["respond-with-local-model", "Use the user-loaded local model; do not claim external research or tool actions.", "Conversational answer with limitations."],
    ]);
  }
  return {
    version: 1, route, domain, capabilityId, shouldResearch: research,
    intentResolution,
    experienceReviewRequested: experience, taskTraceReviewRequested: activity,
    codeRelated: coding || Boolean(connector && codeIntent), approvalGate,
    plan: { version: 1, route, capabilityId, approvalGate, createdAt: now.toISOString(), steps: planSteps },
  };
}
