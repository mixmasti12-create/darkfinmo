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
  | "readGithubRepository"
  | "inspectRenderService"
  | "readConnectedApps";

export interface EntityCoreSkillHandlers {
  chatWithLocalModel: boolean;
  generateCodeWithLocalModel: boolean;
  submitEntityTask: boolean;
  analyzeLocalDocument: boolean;
  buildLocalResearchBrief: boolean;
  renderTaskLedger: boolean;
  reviewFirstPartyUX: boolean;
  readGithubRepository: boolean;
  inspectRenderService: boolean;
  readConnectedApps: boolean;
}

export interface EntityCoreSkill {
  skillId: EntityCoreSkillId;
  name: string;
  domain: "general" | "finance-news";
  description: string;
  capabilityId: EntityCoreCapabilityId;
  handlerId: EntityCoreSkillHandlerId;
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
    approvalGate: "user-action",
    dataBoundary: "Current browser profile only; no automatic cross-device sync.",
  },
  {
    skillId: "general.first-party-experience-review",
    name: "First-party experience review",
    domain: "general",
    description: "Index user-supplied product-flow observations against task clarity, accessibility, mobile layout, error states, privacy and evidence disclosure.",
    capabilityId: "general.first-party-experience-review",
    handlerId: "reviewFirstPartyUX",
    approvalGate: "user-action",
    dataBoundary: "User-entered text only, 20–5,000 characters; no live-site inspection, telemetry, screenshots or private account data.",
  },
  {
    skillId: "finance-news.direct-research",
    name: "Finance & News direct research",
    domain: "finance-news",
    description: "Resolve an instrument, search public sources, retrieve enabled permitted market data and return one source-linked report directly in Entity Core. Experimental scenario distributions are not represented as validated predictions.",
    capabilityId: "finance-news.direct-research",
    handlerId: "submitEntityTask",
    approvalGate: "user-action",
    dataBoundary: "User-initiated read-only public evidence and enabled licensed market-data adapters; no broker orders, paper trading, raw-data redistribution or automatic specialist dispatch.",
  },
  {
    skillId: "finance-news.commander-handoff",
    name: "Finance & News handoff",
    domain: "finance-news",
    description: "Route a finance or news request to Commander for supervised mission review; do not dispatch the specialist team automatically.",
    capabilityId: "finance-news.commander-handoff",
    handlerId: "submitEntityTask",
    approvalGate: "commander-human-review",
    dataBoundary: "Finance & News Agent OS only; inbox request is not execution or completed research.",
  },
]);

/**
 * Resolve only skills whose named UI handler is registered. The resulting
 * status is descriptive; handlers still validate user input, capabilities
 * and approvals before doing any work.
 */
export function getEntityCoreSkills(
  capabilities: readonly EntityCoreCapability[],
  handlers: EntityCoreSkillHandlers,
): EntityCoreSkill[] {
  const byCapability = new Map(capabilities.map((capability) => [capability.id, capability]));
  return SKILL_DEFINITIONS.map((definition) => {
    const capability = byCapability.get(definition.capabilityId);
    const registered = handlers[definition.handlerId];
    const status: EntityCoreCapabilityStatus = !registered
      ? "unavailable"
      : capability?.status ?? "not-enabled";
    return {
      ...definition,
      permission: capability?.permission ?? "unregistered",
      executionMode: capability?.executionMode ?? "not-enabled",
      status,
      statusLabel: !registered
        ? "Handler unavailable"
        : capability?.statusLabel ?? "Capability not registered",
      registered,
    };
  });
}
