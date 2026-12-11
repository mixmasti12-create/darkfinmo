import type {
  EntityCoreCapability,
  EntityCoreCapabilityId,
  EntityCoreCapabilityStatus,
} from "./entity-core-capabilities";

export type EntityCoreSkillId =
  | "general.conversation-assistance"
  | "general.coding-assistance"
  | "general.public-web-research"
  | "general.local-document-analysis"
  | "general.source-code-review"
  | "general.github-repository-review"
  | "general.render-service-diagnostics"
  | "general.connected-app-review"
  | "general.source-linked-synthesis"
  | "general.task-trace-review"
  | "general.first-party-experience-review"
  | "general.evolution-review"
  | "finance-news.direct-research"
  | "finance-news.commander-handoff";

export type EntityCoreSkillHandlerId =
  | "chatWithLocalModel"
  | "generateCodeWithLocalModel"
  | "submitEntityTask"
  | "analyzeLocalDocument"
  | "buildLocalResearchBrief"
  | "renderTaskLedger"
  | "reviewFirstPartyUX"
  | "reviewEvolution"
  | "readGithubRepository"
  | "inspectRenderService"
  | "readConnectedApps";

export interface EntityCoreSkill {
  skillId: EntityCoreSkillId;
  name: string;
  domain: "general" | "finance-news";
  description: string;
  capabilityId: EntityCoreCapabilityId;
  handlerId: EntityCoreSkillHandlerId;
  requiredExecutorIds: readonly string[];
  permission: string;
  executionMode: string;
  approvalGate: "user-action" | "model-opt-in" | "commander-human-review";
  dataBoundary: string;
  status: EntityCoreCapabilityStatus;
  statusLabel: string;
  registered: boolean;
}

interface SkillDefinition {
  skillId: EntityCoreSkillId;
  name: string;
  domain: "general" | "finance-news";
  description: string;
  capabilityId: EntityCoreCapabilityId;
  handlerId: EntityCoreSkillHandlerId;
  requiredExecutorIds: readonly string[];
  approvalGate: EntityCoreSkill["approvalGate"];
  dataBoundary: string;
}

const SKILL_DEFINITIONS: readonly SkillDefinition[] = Object.freeze([
  {
    skillId: "general.conversation-assistance",
    name: "Conversation assistance",
    domain: "general",
    description: "Answer questions and ask for the next required input through the shared browser-local model.",
    capabilityId: "general.conversation-assistance",
    handlerId: "chatWithLocalModel",
    requiredExecutorIds: ["entity-core-general-assistance"],
    approvalGate: "model-opt-in",
    dataBoundary: "Shared local model only; user loads it explicitly; no external account access or actions.",
  },
  {
    skillId: "general.coding-assistance",
    name: "Code generation and debugging",
    domain: "general",
    description: "Designs, generates, explains and debugs code in Entity Core chat; can review uploaded source as read-only text and propose patches and tests.",
    capabilityId: "general.coding-assistance",
    handlerId: "generateCodeWithLocalModel",
    requiredExecutorIds: ["entity-core-coding-assistance"],
    approvalGate: "model-opt-in",
    dataBoundary: "Uses the user-loaded local model and user-supplied text only. No shell, code execution, repository writes, pull-request creation, deployment or test execution.",
  },
  {
    skillId: "general.public-web-research",
    name: "Public research intake",
    domain: "general",
    description: "Submit a general research question through free public search and matching fixed World Bank annual macro indicators; preserve source links, observation years and retrieval timestamps.",
    capabilityId: "general.public-web-research",
    handlerId: "submitEntityTask",
    requiredExecutorIds: ["entity-core-public-research","entity-core-public-research-risk-audit","entity-core-public-research-synthesis","entity-core-public-research-commander-risk-audit","entity-core-public-research-publish"],
    approvalGate: "user-action",
    dataBoundary: "Public search leads only; HTTPS links are checked; no private account data.",
  },
  {
    skillId: "general.local-document-analysis",
    name: "Local document review",
    domain: "general",
    description: "Read a user-selected UTF-8 text/source file or CSV/TSV (256 KiB), or modern DOCX/XLSX Office file (5 MiB), in the browser and save bounded excerpts to local Entity Core memory.",
    capabilityId: "general.local-document-analysis",
    handlerId: "analyzeLocalDocument",
    requiredExecutorIds: ["entity-core-local-documents","entity-core-local-documents-synthesis","entity-core-local-documents-commander-risk-audit","entity-core-local-documents-publish"],
    approvalGate: "user-action",
    dataBoundary: "One selected file; text/source/CSV/TSV up to 256 KiB or DOCX/XLSX up to 5 MiB. No original upload; no PDF, legacy Office, OCR, macros or formula calculation.",
  },
  {
    skillId: "general.source-code-review",
    name: "Read-only source-code review",
    domain: "general",
    description: "Inspect user-selected source and configuration text, explain structure, identify likely defects and propose changes without executing code or modifying a repository.",
    capabilityId: "general.local-document-analysis",
    handlerId: "analyzeLocalDocument",
    requiredExecutorIds: ["entity-core-local-documents","entity-core-local-documents-synthesis","entity-core-local-documents-commander-risk-audit","entity-core-local-documents-publish"],
    approvalGate: "user-action",
    dataBoundary: "User-selected UTF-8 source/config text only, 256 KiB per file; no shell, code execution, repository write or deployment.",
  },
  {
    skillId: "general.github-repository-review",
    name: "GitHub repository review",
    domain: "general",
    description: "Inspect an explicitly selected GitHub repository, source files, pull requests and Actions checks through a least-privilege GitHub App connection.",
    capabilityId: "general.github-readonly",
    handlerId: "readGithubRepository",
    requiredExecutorIds: ["entity-core-github-readonly","entity-core-github-synthesis","entity-core-github-commander-risk-audit","entity-core-github-publish"],
    approvalGate: "user-action",
    dataBoundary: "Selected repositories only; read-only contents, PR and check access; no repository secrets, workflow writes, default-branch writes or merge.",
  },
  {
    skillId: "general.render-service-diagnostics",
    name: "Render service diagnostics",
    domain: "general",
    description: "Inspect services, deploy history, logs and health for a user-selected Render workspace using a scoped read-only API key.",
    capabilityId: "general.render-readonly",
    handlerId: "inspectRenderService",
    requiredExecutorIds: ["entity-core-render-readonly","entity-core-render-synthesis","entity-core-render-commander-risk-audit","entity-core-render-publish"],
    approvalGate: "user-action",
    dataBoundary: "Selected workspace resources, read-only API key; no environment-secret reads, deploys, restarts, rollbacks or service configuration writes.",
  },
  {
    skillId: "general.connected-app-review",
    name: "Connected app comparison",
    domain: "general",
    description: "Compare an explicitly selected GitHub repository with an explicitly selected Render service using both read-only connectors in one Entity Core task.",
    capabilityId: "general.connected-app-review",
    handlerId: "readConnectedApps",
    requiredExecutorIds: ["entity-core-connected-app-review"],
    approvalGate: "user-action",
    dataBoundary: "Both user-selected resources must be connected; metadata and diagnostics only; no secret reads, repository writes, deployments or service changes.",
  },
  {
    skillId: "general.source-linked-synthesis",
    name: "Evidence-linked synthesis",
    domain: "general",
    description: "Create a concise local-model brief from supplied source excerpts and attach every key point to task evidence IDs.",
    capabilityId: "general.browser-local-inference",
    handlerId: "buildLocalResearchBrief",
    requiredExecutorIds: ["entity-core-source-linked-synthesis"],
    approvalGate: "model-opt-in",
    dataBoundary: "Shared on-device model only; excerpts are untrusted; uncited key points are discarded.",
  },
  {
    skillId: "general.task-trace-review",
    name: "Task and trace review",
    domain: "general",
    description: "Inspect recent task states, bounded trace events, outcomes and linked local evidence.",
    capabilityId: "general.local-evidence-memory",
    handlerId: "renderTaskLedger",
    requiredExecutorIds: ["entity-core-task-history"],
    approvalGate: "user-action",
    dataBoundary: "Current browser profile only; no automatic cross-device sync.",
  },
  {
    skillId: "general.first-party-experience-review",
    name: "First-party experience review",
    domain: "general",
    description: "Index user-supplied product-flow observations against task clarity, accessibility, mobile layout, error states, privacy and evidence disclosure, then require Risk Auditor to verify the generated report's integrity before completion.",
    capabilityId: "general.first-party-experience-review",
    handlerId: "reviewFirstPartyUX",
    requiredExecutorIds: ["entity-core-ux-review", "entity-core-ux-review-risk-audit"],
    approvalGate: "user-action",
    dataBoundary: "User-entered text only, 20–5,000 characters; Risk Auditor recomputes report integrity from an ephemeral observation shared only for this task. No live-site inspection, telemetry, screenshots, WCAG conformance or usability testing.",
  },
  {
    skillId: "general.evolution-review",
    name: "Post-task Evolution review",
    domain: "general",
    description: "Run an owner-initiated post-mortem on an eligible terminal Entity Core task or fully completed delegated Finance mission. Evolution Agent proposes evidence-linked improvements; Commander diagnoses and Risk Auditor independently reviews each proposal. Every proposal remains advisory and requires explicit owner review.",
    capabilityId: "general.evolution-review",
    handlerId: "reviewEvolution",
    requiredExecutorIds: ["entity-core-evolution-review"],
    approvalGate: "commander-human-review",
    dataBoundary: "Owner action only; user-loaded browser-local Model Centre; one existing task and its linked evidence; no follow-up task creation, recurring scheduling, permission change, code/deployment change, trade or model-weight update.",
  },
  {
    skillId: "finance-news.direct-research",
    name: "Finance & News direct research",
    domain: "finance-news",
    description: "Resolve an instrument, search public sources, retrieve enabled permitted market data and return one source-linked report directly in Entity Core. Experimental scenario distributions are not represented as validated predictions.",
    capabilityId: "finance-news.direct-research",
    handlerId: "submitEntityTask",
    requiredExecutorIds: ["entity-core-finance-news","entity-core-finance-news-quant","entity-core-finance-news-risk-audit","entity-core-finance-news-synthesis","entity-core-finance-news-ux-review","entity-core-finance-news-ux-risk-audit","entity-core-finance-news-commander-risk-audit","entity-core-finance-news-publish"],
    approvalGate: "user-action",
    dataBoundary: "User-initiated read-only public evidence and enabled licensed market-data adapters; no trade execution, broker-order submission, raw-data redistribution or automatic specialist dispatch.",
  },
  {
    skillId: "finance-news.commander-handoff",
    name: "Finance & News handoff",
    domain: "finance-news",
    description: "Route a finance or news request to Commander for supervised mission review; do not dispatch the specialist team automatically.",
    capabilityId: "finance-news.commander-handoff",
    handlerId: "submitEntityTask",
    requiredExecutorIds: ["entity-core-finance-news","entity-core-finance-news-risk-audit","entity-core-finance-news-synthesis"],
    approvalGate: "commander-human-review",
    dataBoundary: "Finance & News Agent OS only; inbox request is not execution or completed research.",
  },
]);

/**
 * Dedicated executor IDs declared by the application-level Entity Core catalogue.
 * The chat runtime supplies its live handler map directly; the Autonomous Entity
 * Console uses this manifest to render the shared catalogue without boolean flags.
 */
export const ENTITY_CORE_APPLICATION_EXECUTOR_IDS: readonly string[] = Object.freeze([
  "entity-core-general-assistance",
  "entity-core-coding-assistance",
  "entity-core-public-research",
  "entity-core-public-research-risk-audit",
  "entity-core-public-research-synthesis",
  "entity-core-public-research-commander-risk-audit",
  "entity-core-public-research-publish",
  "entity-core-local-documents",
  "entity-core-local-documents-synthesis",
  "entity-core-local-documents-commander-risk-audit",
  "entity-core-local-documents-publish",
  "entity-core-github-readonly",
  "entity-core-github-synthesis",
  "entity-core-github-commander-risk-audit",
  "entity-core-github-publish",
  "entity-core-render-readonly",
  "entity-core-render-synthesis",
  "entity-core-render-commander-risk-audit",
  "entity-core-render-publish",
  "entity-core-task-history",
  "entity-core-ux-review",
  "entity-core-ux-review-risk-audit",
  "entity-core-evolution-review",
  "entity-core-finance-news",
  "entity-core-finance-news-quant",
  "entity-core-finance-news-risk-audit",
  "entity-core-finance-news-synthesis",
  "entity-core-finance-news-ux-review",
  "entity-core-finance-news-ux-risk-audit",
  "entity-core-finance-news-commander-risk-audit",
  "entity-core-finance-news-publish",
]);

/**
 * Resolve only skills whose complete set of dedicated executor IDs is present
 * in the live chat registry. Registration is descriptive; invocation still
 * passes through the task-specific permission and adapter checks.
 */
export function getEntityCoreSkills(
  capabilities: readonly EntityCoreCapability[],
  registeredExecutorIds: readonly string[],
): EntityCoreSkill[] {
  if (!Array.isArray(registeredExecutorIds)
    || registeredExecutorIds.some((executorId) => typeof executorId !== "string" || !executorId.trim())) {
    throw new Error("Entity Core skills require the actual registered executor IDs.");
  }
  const registeredExecutors = new Set(registeredExecutorIds);
  const byCapability = new Map(capabilities.map((capability) => [capability.id, capability]));
  return SKILL_DEFINITIONS.map((definition) => {
    const capability = byCapability.get(definition.capabilityId);
    const registered = definition.requiredExecutorIds.length > 0
      && definition.requiredExecutorIds.every((executorId) => registeredExecutors.has(executorId));
    const status: EntityCoreCapabilityStatus = !registered
      ? "unavailable"
      : capability?.status ?? "not-enabled";
    return {
      ...definition,
      permission: capability?.permission ?? "unregistered",
      executionMode: capability?.executionMode ?? "not-enabled",
      status,
      statusLabel: !registered
        ? "Executor unavailable"
        : capability?.statusLabel ?? "Capability not registered",
      registered,
    };
  });
}
