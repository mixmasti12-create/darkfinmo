export type EntityCoreCapabilityId =
  | "general.conversation-assistance"
  | "general.coding-assistance"
  | "general.public-web-research"
  | "general.local-evidence-memory"
  | "finance-news.direct-research"
  | "finance-news.commander-handoff"
  | "general.browser-local-inference"
  | "general.local-document-analysis"
  | "general.first-party-experience-review"
  | "general.evolution-review"
  | "general.external-app-actions"
  | "general.github-readonly"
  | "general.render-readonly"
  | "general.connected-app-review";

export type EntityCoreCapabilityStatus =
  | "available"
  | "session-only"
  | "inbox-handoff"
  | "user-opt-in"
  | "not-enabled"
  | "unavailable";

export interface EntityCoreCapability {
  id: EntityCoreCapabilityId;
  name: string;
  domain: "general" | "finance-news";
  permission: string;
  executionMode: "read-only" | "local-memory" | "local-file-read" | "handoff-only" | "user-opt-in" | "not-enabled";
  description: string;
  status: EntityCoreCapabilityStatus;
  statusLabel: string;
}

export interface EntityCoreCapabilityRuntime {
  indexedDbSupported: boolean;
  localModelLoaded: boolean;
  browserWorkerSupported: boolean;
  fileApiSupported: boolean;
  githubReadOnlyAvailable?: boolean;
  renderReadOnlyAvailable?: boolean;
}

/**
 * This registry describes capabilities that Entity Core can actually expose.
 * It is deliberately separate from the finance_only Agent OS registry.
 * A registry entry never grants permission by itself; the calling code still
 * performs the action-specific validation and invokes the existing adapter.
 */
export function getEntityCoreCapabilities(runtime: EntityCoreCapabilityRuntime): EntityCoreCapability[] {
  return [
    {
      id: "general.conversation-assistance",
      name: "Conversation assistance",
      domain: "general",
      permission: "conversation.local.assist",
      executionMode: "user-opt-in",
      description: "Uses the shared browser-local model to respond to chat messages after the user loads it. No external account or repository access.",
      status: runtime.localModelLoaded ? "available" : "user-opt-in",
      statusLabel: runtime.localModelLoaded ? "Local model ready" : "Load local model",
    },
    {
      id: "general.coding-assistance",
      name: "Local coding assistance",
      domain: "general",
      permission: "code.assistance.local",
      executionMode: "user-opt-in",
      description: "Generates and reviews code in Entity Core chat using the user-loaded browser-local model. It cannot execute code, run shell commands, write repositories or claim tests have passed.",
      status: runtime.localModelLoaded ? "available" : "user-opt-in",
      statusLabel: runtime.localModelLoaded ? "Local model ready · no execution" : "Load local model",
    },
    {
      id: "general.public-web-research",
      name: "Public web research",
      domain: "general",
      permission: "public.research.readonly",
      executionMode: "read-only",
      description: "User-initiated free public web search plus fixed, read-only World Bank annual macro indicators when the query matches supported series. Search leads and raw provider observations remain unverified and source-linked.",
      status: "available",
      statusLabel: "Available",
    },
    {
      id: "general.local-evidence-memory",
      name: "Local evidence memory",
      domain: "general",
      permission: "memory.local.write",
      executionMode: "local-memory",
      description: "Stores task history and source leads in this browser profile; never syncs to another device automatically.",
      status: runtime.indexedDbSupported ? "available" : "session-only",
      statusLabel: runtime.indexedDbSupported ? "Browser-local storage" : "Session only",
    },
    {
      id: "finance-news.direct-research",
      name: "Finance & News direct research",
      domain: "finance-news",
      permission: "finance.research.readonly",
      executionMode: "read-only",
      description: "Runs user-initiated public-source discovery and instrument research in the current Entity Core task, returning a direct evidence-linked report. Market-data and forecast coverage remain provider- and licence-gated; experimental scenarios are labelled unvalidated. No broker execution or paper trading.",
      status: "available",
      statusLabel: "Direct research · read only",
    },
    {
      id: "finance-news.commander-handoff",
      name: "Finance & News specialist handoff",
      domain: "finance-news",
      permission: "agent-os.handoff.request",
      executionMode: "handoff-only",
      description: "Saves a request to the existing Commander inbox. It does not dispatch a specialist task or execute a mission.",
      status: runtime.browserWorkerSupported ? "inbox-handoff" : "unavailable",
      statusLabel: runtime.browserWorkerSupported ? "Inbox handoff only" : "Browser worker unavailable",
    },
    {
      id: "general.browser-local-inference",
      name: "Browser-local model inference",
      domain: "general",
      permission: "model.local.inference",
      executionMode: "user-opt-in",
      description: "Uses the shared local model only after the user downloads and loads it. Model output is not independent verification.",
      status: runtime.localModelLoaded ? "available" : "user-opt-in",
      statusLabel: runtime.localModelLoaded ? "Model loaded" : "User opt-in required",
    },
    {
      id: "general.local-document-analysis",
      name: "Local document analysis",
      domain: "general",
      permission: "documents.read.local",
      executionMode: runtime.fileApiSupported ? "local-file-read" : "not-enabled",
      description: "Reads user-selected UTF-8 text/source files and CSV/TSV up to 256 KiB, plus modern DOCX/XLSX up to 5 MiB, in this browser. Code is not executed; originals are not uploaded or stored. PDF, legacy Office, OCR, macros and formula calculation are not supported.",
      status: runtime.fileApiSupported ? "available" : "unavailable",
      statusLabel: runtime.fileApiSupported ? "Browser-local files" : "File API unavailable",
    },
    {
      id: "general.first-party-experience-review",
      name: "First-party experience review",
      domain: "general",
      permission: "ux.observations.readonly",
      executionMode: "read-only",
      description: "Indexes only user-supplied product-flow observations against a fixed UX coverage checklist. No live-site inspection or telemetry access.",
      status: "available",
      statusLabel: "User-supplied observations only",
    },
    {
      id: "general.github-readonly",
      name: "GitHub repository access",
      domain: "general",
      permission: "github.repositories.readonly",
      executionMode: runtime.githubReadOnlyAvailable ? "read-only" : "not-enabled",
      description: "User-requested chat inspection of explicitly selected repositories through the authenticated GitHub App reader. No repository writes, secrets, workflow dispatch or merges.",
      status: runtime.githubReadOnlyAvailable ? "available" : "not-enabled",
      statusLabel: runtime.githubReadOnlyAvailable ? "Selected repositories · read only" : "Connect and select a repository",
    },
    {
      id: "general.render-readonly",
      name: "Render service access",
      domain: "general",
      permission: "render.resources.readonly",
      executionMode: runtime.renderReadOnlyAvailable ? "read-only" : "not-enabled",
      description: "User-requested chat diagnostics for explicitly selected Render services through the encrypted server-side read-only API adapter. No environment-secret reads or service changes.",
      status: runtime.renderReadOnlyAvailable ? "available" : "not-enabled",
      statusLabel: runtime.renderReadOnlyAvailable ? "Selected services · read only" : "Connect and select a service",
    },
    {
      id: "general.connected-app-review",
      name: "Connected app comparison",
      domain: "general",
      permission: "github.render.resources.readonly",
      executionMode: runtime.githubReadOnlyAvailable && runtime.renderReadOnlyAvailable ? "read-only" : "not-enabled",
      description: "Compare evidence from explicitly selected GitHub repositories and Render services through their read-only adapters. Both connections and resource selections are required.",
      status: runtime.githubReadOnlyAvailable && runtime.renderReadOnlyAvailable ? "available" : "not-enabled",
      statusLabel: runtime.githubReadOnlyAvailable && runtime.renderReadOnlyAvailable ? "GitHub + Render · read only" : "Select both GitHub and Render resources",
    },
    {
      id: "general.evolution-review",
      name: "Evolution review",
      domain: "general",
      permission: "entity.improvement.propose",
      executionMode: "user-opt-in",
      description: "Owner-initiated review of an eligible completed task or completed delegated Finance mission. Evolution Agent proposes advisory improvements through the local Model Centre, with separate Commander and Risk Auditor invocations. It cannot create follow-up tasks, activate doctrine, change permissions, deploy or modify model weights.",
      status: "user-opt-in",
      statusLabel: "Owner action · review an eligible task",
    },
    {
      id: "general.external-app-actions",
      name: "External app actions and automation",
      domain: "general",
      permission: "external.actions.execute",
      executionMode: "not-enabled",
      description: "No external write action or recurring automation is enabled in Entity Core.",
      status: "not-enabled",
      statusLabel: "Not enabled",
    },
  ];
}
