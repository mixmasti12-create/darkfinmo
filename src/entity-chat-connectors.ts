import type { EntityChatSource } from "./entity-chat-store";

type JsonObject = Record<string, unknown>;
type ConnectorKind = "github" | "render" | "both";

export interface EntityConnectorReadResult {
  handled: boolean;
  context: string;
  sources: EntityChatSource[];
  needsInput?: string[];
}
export interface EntityConnectorReadOptions {
  accessToken: string | null;
  fetchImpl?: typeof fetch;
  now?: () => Date;
}

const MAX_RESPONSE_CHARS = 350_000;
const MAX_CONTEXT_CHARS = 12_000;
const MAX_SOURCE_COUNT = 6;
const MAX_SOURCE_SNIPPET = 850;

function object(value: unknown): JsonObject | null {
  return value && typeof value === "object" && !Array.isArray(value) ? value as JsonObject : null;
}
function text(value: unknown, max = 500): string {
  return typeof value === "string" ? value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, " ").trim().slice(0, max) : "";
}
function safeHttpsUrl(value: unknown, allowedHosts: readonly string[]): string | null {
  if (typeof value !== "string" || value.length > 2048) return null;
  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase();
    const allowed = allowedHosts.some((item) => host === item || (item.startsWith(".") && host.endsWith(item)));
    return url.protocol === "https:" && !url.username && !url.password && allowed ? url.toString() : null;
  } catch { return null; }
}
function dateText(value: unknown): string {
  const raw = text(value, 80);
  if (!raw) return "not reported";
  const date = new Date(raw);
  return Number.isFinite(date.getTime()) ? date.toISOString() : raw;
}
function makeSource(title: string, url: string | null, snippet: string, retrievedAt: string, publishedAt: string | null = null): EntityChatSource | null {
  return url ? { title: title.slice(0, 220), url, snippet: snippet.slice(0, MAX_SOURCE_SNIPPET), publishedAt, retrievedAt } : null;
}
export function detectEntityConnectorIntent(query: string): ConnectorKind | null {
  const github = /\b(?:github|git\s*hub|repository|repositories|repo|pull requests?|branches|commit checks|actions checks|workflow runs)\b/i.test(query);
  const render = /\b(?:render(?:\.com)?|render service|render deploy(?:ment)?s?|render logs?)\b/i.test(query);
  if (github && render) return "both";
  return github ? "github" : render ? "render" : null;
}
function githubPath(repositoryId: number, view: string, query: Record<string, string> = {}): string {
  const params = new URLSearchParams(query);
  const suffix = params.toString();
  return "/api/v1/connectors/github/repositories/" + repositoryId + "/" + view + (suffix ? "?" + suffix : "");
}
async function getJson(fetchImpl: typeof fetch, accessToken: string, path: string): Promise<JsonObject> {
  const response = await fetchImpl(path, {
    method: "GET",
    headers: { authorization: "Bearer " + accessToken, accept: "application/json" },
    cache: "no-store",
    credentials: "same-origin",
  });
  if (!response.ok) {
    const label = response.status === 401 ? "Your account session has expired. Sign in again."
      : response.status === 403 ? "The selected resource is not authorized for this account."
      : response.status === 404 ? "The selected resource was not found or is no longer shared."
      : response.status === 429 ? "The provider rate limit was reached. Try again later."
      : response.status === 503 ? "The read-only connector is not configured or is temporarily unavailable."
      : "The read-only connector request failed (HTTP " + response.status + ").";
    throw new Error(label);
  }
  let payload: unknown;
  try { payload = await response.json(); }
  catch { throw new Error("The read-only connector returned invalid JSON."); }
  const encodedPayload = JSON.stringify(payload) ?? "";
  if (encodedPayload.length > MAX_RESPONSE_CHARS) throw new Error("The selected resource response exceeded the safe chat context limit.");
  const parsed = object(payload);
  if (!parsed) throw new Error("The read-only connector returned an unexpected response.");
  return parsed;
}
function needsInput(message: string): EntityConnectorReadResult {
  return { handled: true, context: "", sources: [], needsInput: [message] };
}
function explicitGithubRepositoryName(query: string): string | null {
  const named = query.match(/\b(?:github\s+)?(?:repository|repo)\s+([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)\b/i);
  if (named?.[1]) return named[1];
  const afterProvider = query.match(/\bgithub\s+([A-Za-z0-9_-]{1,39}\/[A-Za-z0-9_.-]{1,100})\b/i);
  return afterProvider?.[1] ?? null;
}

function selectedRepoMatch(query: string, all: Array<{ id: number; fullName: string }>, selected: Array<{ id: number; fullName: string }>) {
  const lowered = query.toLowerCase();
  const explicitName = explicitGithubRepositoryName(query);
  if (explicitName && !all.some((item) => item.fullName.toLowerCase() === explicitName.toLowerCase())
    && !selected.some((item) => item.fullName.toLowerCase() === explicitName.toLowerCase())) {
    return { repo: null, reason: "The explicitly named GitHub repository " + explicitName
      + " is not available in the connected account. Select that repository in Connections; I will not substitute another repository." };
  }
  const explicitFull = all.filter((item) => lowered.includes(item.fullName.toLowerCase()));
  if (explicitFull.length === 1 && !selected.some((item) => item.id === explicitFull[0].id)) {
    return { repo: null, reason: "The repository " + explicitFull[0].fullName + " is connected to GitHub but is not selected for DarkFinMo. Open Connections and select it with read-only access." };
  }
  if (explicitFull.length > 1) return { repo: null, reason: "More than one repository matches. Specify the full owner/repository name." };
  if (explicitFull.length === 1) return { repo: selected.find((item) => item.id === explicitFull[0].id) ?? null, reason: "" };
  const shortAll = all.filter((item) => {
    const shortName = item.fullName.split("/").at(-1)?.toLowerCase() ?? "";
    return shortName.length >= 2 && lowered.includes(shortName);
  });
  if (shortAll.length === 1 && !selected.some((item) => item.id === shortAll[0].id)) {
    return { repo: null, reason: "The repository " + shortAll[0].fullName + " is not selected for DarkFinMo. Open Connections and select it with read-only access." };
  }
  if (shortAll.length > 1) return { repo: null, reason: "Several repositories share that name. Specify the full owner/repository name." };
  if (shortAll.length === 1) return { repo: selected.find((item) => item.id === shortAll[0].id) ?? null, reason: "" };
  if (selected.length === 1) return { repo: selected[0], reason: "" };
  return { repo: null, reason: "More than one GitHub repository is selected. Specify which one to inspect: " + selected.slice(0, 8).map((item) => item.fullName).join(", ") + "." };
}
function explicitFilePath(query: string): string | null {
  const named = query.match(/(?:file|path)\s+(?:at|is|=|:)?\s*["'“‘]([^"'”’]{1,500})["'”’]/i);
  if (named?.[1]) return named[1].trim();
  return query.match(/\b((?:src|app|lib|server|scripts|agent-os|functions|db|public)\/[A-Za-z0-9_./-]+\.[A-Za-z0-9_-]{1,20})\b/i)?.[1] ?? null;
}
function explicitRef(query: string): string | null {
  return query.match(/\b(?:branch|ref)\s+(?:is|=|:)?\s*["']?([A-Za-z0-9._/-]{1,250})["']?/i)?.[1] ?? null;
}

async function readGitHub(query: string, token: string, fetcher: typeof fetch, retrievedAt: string): Promise<EntityConnectorReadResult> {
  const status = await getJson(fetcher, token, "/api/v1/connectors/status");
  const connectors = object(status.connectors);
  const github = object(connectors?.github);
  if (status.authentication !== "verified" || github?.access !== "read_only" || github.state !== "connected_read_only") {
    return needsInput("GitHub read-only access is not connected for this account. Open Connections, connect GitHub and select a repository first.");
  }
  const listing = await getJson(fetcher, token, "/api/v1/connectors/github/repositories");
  const parseRepos = (value: unknown) => Array.isArray(value) ? value.flatMap((raw) => {
    const item = object(raw);
    const id = Number(item?.id);
    const fullName = text(item?.fullName, 220);
    return Number.isSafeInteger(id) && id > 0 && fullName.includes("/") ? [{ id, fullName }] : [];
  }) : [];
  const all = parseRepos(listing.repositories);
  const selected = parseRepos(listing.selected);
  if (!selected.length) return needsInput("No GitHub repositories are selected for DarkFinMo. Open Connections and select a repository with read-only access.");
  const match = selectedRepoMatch(query, all, selected);
  if (!match.repo) return needsInput(match.reason);
  const repo = match.repo;
  const metadata = await getJson(fetcher, token, githubPath(repo.id, "metadata"));
  const fullName = text(metadata.fullName, 220) || repo.fullName;
  const defaultBranch = text(metadata.defaultBranch, 250) || "main";
  const repoUrl = safeHttpsUrl(metadata.url, ["github.com"]);
  const lines = [
    "GitHub repository: " + fullName,
    "Visibility: " + (metadata.private === true ? "private" : "public"),
    "Default branch: " + defaultBranch,
    "Description: " + (text(metadata.description, 700) || "not supplied"),
    "Primary language: " + (text(metadata.language, 80) || "not reported"),
    "Updated: " + dateText(metadata.updatedAt),
    "Access: explicitly selected repository, authenticated GitHub App user session, read-only only.",
    "No repository write, commit, PR creation, merge, workflow dispatch or secret access was performed.",
  ];
  const sources: EntityChatSource[] = [];
  const filePath = explicitFilePath(query);
  if (filePath) {
    if (filePath.startsWith("/") || filePath.includes("..") || filePath.includes("\\") || filePath.length > 500) {
      return needsInput("The repository file path is invalid. Provide a relative path such as src/main.ts.");
    }
    const ref = explicitRef(query) ?? defaultBranch;
    const file = await getJson(fetcher, token, githubPath(repo.id, "content", { path: filePath, ref }));
    const actualPath = text(file.path, 500) || filePath;
    const fileContent = text(file.content, 12_000);
    lines.push("", "Selected file: " + actualPath, "Git ref: " + ref, "File size: " + String(file.size ?? "not reported") + " bytes",
      "File content (bounded read-only excerpt):", fileContent);
    const citation = makeSource(fullName + " · " + actualPath,
      safeHttpsUrl(file.url, ["github.com"]) ?? repoUrl,
      "Read-only repository file " + actualPath + " at " + ref + ". " + fileContent.slice(0, 650), retrievedAt);
    if (citation) sources.push(citation);
  } else if (/\b(?:check(?:s| run)?|ci|workflow|action(?:s)? status)\b/i.test(query)) {
    const branches = await getJson(fetcher, token, githubPath(repo.id, "branches", { perPage: "100" }));
    const rows = Array.isArray(branches.branches) ? branches.branches : [];
    const branch = rows.map(object).find((item) => text(item?.name, 250) === defaultBranch);
    const sha = text(branch?.sha, 64);
    if (!/^[a-f0-9]{40,64}$/i.test(sha)) return needsInput("I found the repository but could not resolve its default branch to a full commit SHA.");
    const checks = await getJson(fetcher, token, githubPath(repo.id, "checks", { ref: sha, perPage: "50" }));
    const rowsChecks = Array.isArray(checks.checks) ? checks.checks : [];
    lines.push("", "Default branch commit: " + sha, "Latest available check runs:");
    for (const raw of rowsChecks.slice(0, 20)) {
      const item = object(raw);
      if (!item) continue;
      lines.push("- " + text(item.name, 160) + " · " + text(item.status, 40) + " · " +
        (text(item.conclusion, 60) || "no conclusion") + " · completed " + dateText(item.completedAt));
      const citation = makeSource(fullName + " · " + text(item.name, 160), safeHttpsUrl(item.url, ["github.com"]),
        "Check state: " + text(item.status, 40) + "; conclusion: " + (text(item.conclusion, 60) || "not reported"),
        retrievedAt, typeof item.completedAt === "string" ? item.completedAt : null);
      if (citation) sources.push(citation);
    }
    const citation = makeSource(fullName + " · CI checks", repoUrl, "Commit " + sha + " on default branch " + defaultBranch +
      ". " + rowsChecks.length + " check runs returned.", retrievedAt);
    if (citation) sources.push(citation);
  } else if (/\b(?:pull requests?|prs?)\b/i.test(query)) {
    const response = await getJson(fetcher, token, githubPath(repo.id, "pulls", { state: "open", perPage: "30" }));
    const rows = Array.isArray(response.pullRequests) ? response.pullRequests : [];
    lines.push("", "Open pull requests:");
    for (const raw of rows.slice(0, 20)) {
      const item = object(raw);
      if (!item) continue;
      lines.push("- #" + String(item.number ?? "") + " " + text(item.title, 240) + " · " +
        text(item.state, 30) + (item.draft === true ? " · draft" : "") + " · updated " + dateText(item.updatedAt));
      const citation = makeSource(fullName + " · PR #" + String(item.number ?? ""), safeHttpsUrl(item.url, ["github.com"]),
        text(item.title, 240) + " · " + text(item.state, 30) + " · updated " + dateText(item.updatedAt),
        retrievedAt, typeof item.updatedAt === "string" ? item.updatedAt : null);
      if (citation) sources.push(citation);
    }
    const citation = makeSource(fullName + " · open pull requests", repoUrl,
      rows.length + " open pull request(s) returned from the selected repository.", retrievedAt);
    if (citation) sources.push(citation);
  } else {
    const [branches, pulls] = await Promise.all([
      getJson(fetcher, token, githubPath(repo.id, "branches", { perPage: "30" })),
      getJson(fetcher, token, githubPath(repo.id, "pulls", { state: "open", perPage: "20" })),
    ]);
    const branchRows = Array.isArray(branches.branches) ? branches.branches : [];
    const pullRows = Array.isArray(pulls.pullRequests) ? pulls.pullRequests : [];
    lines.push("", "Branches:");
    for (const raw of branchRows.slice(0, 20)) {
      const item = object(raw);
      if (item) lines.push("- " + text(item.name, 250) + " · " + text(item.sha, 64) + (item.protected === true ? " · protected" : ""));
    }
    lines.push("", "Open pull requests:");
    for (const raw of pullRows.slice(0, 12)) {
      const item = object(raw);
      if (item) lines.push("- #" + String(item.number ?? "") + " " + text(item.title, 240) + " · " + text(item.state, 30));
    }
    const citation = makeSource(fullName + " · repository overview", repoUrl,
      "Default branch " + defaultBranch + ". " + branchRows.length + " branches and " + pullRows.length + " open pull requests returned.", retrievedAt);
    if (citation) sources.push(citation);
  }
  return { handled: true, context: lines.join("\n").slice(0, MAX_CONTEXT_CHARS), sources: sources.slice(0, MAX_SOURCE_COUNT) };
}

async function readRender(query: string, token: string, fetcher: typeof fetch, retrievedAt: string): Promise<EntityConnectorReadResult> {
  const status = await getJson(fetcher, token, "/api/v1/connectors/status");
  const connectors = object(status.connectors);
  const render = object(connectors?.render);
  if (status.authentication !== "verified" || render?.access !== "read_only" || render.state !== "connected_read_only") {
    return needsInput("Render read-only access is not connected for this account. Open Connections, connect the workspace and select a service first.");
  }
  const listing = await getJson(fetcher, token, "/api/v1/connectors/render/services");
  const services = Array.isArray(listing.services) ? listing.services.map(object).filter((item): item is JsonObject => Boolean(item)) : [];
  const selectedIds = new Set(Array.isArray(listing.selected) ? listing.selected.filter((id): id is string => typeof id === "string") : []);
  const selected = services.filter((item) => typeof item.id === "string" && selectedIds.has(item.id));
  if (!selected.length) return needsInput("No Render services are selected for DarkFinMo. Open Connections and select a service with read-only access.");
  const lowered = query.toLowerCase();
  const explicitServiceName = (() => {
    const afterRender = query.match(/\brender(?:\.com)?\s+(?:service\s+)?([A-Za-z0-9][A-Za-z0-9_-]{1,159})\b/i)?.[1];
    const afterService = query.match(/\bservice\s+([A-Za-z0-9][A-Za-z0-9_-]{1,159})\b/i)?.[1];
    const genericRenderTerms = new Set([
      "service", "services", "log", "logs", "deploy", "deploys", "deployment", "deployments",
      "release", "releases", "status", "health", "diagnose", "diagnostics", "error", "errors",
      "and", "with", "from", "for", "in", "on", "my", "the", "a", "an", "this", "that",
    ]);
    return [afterRender, afterService].find((name) => name && !genericRenderTerms.has(name.toLowerCase())) ?? null;
  })();
  const requestedServiceName = explicitServiceName;
  if (requestedServiceName && !services.some((item) =>
    text(item.name, 160).toLowerCase() === requestedServiceName.toLowerCase())) {
    return needsInput("The explicitly named Render service " + requestedServiceName
      + " is not available in the connected workspace. Select that service in Connections; I will not substitute another service.");
  }
  const namedAvailable = services.filter((item) => {
    const name = text(item.name, 160).toLowerCase();
    return name && lowered.includes(name);
  });
  const namedSelected = selected.filter((item) => {
    const name = text(item.name, 160).toLowerCase();
    return name && lowered.includes(name);
  });
  if (namedAvailable.length === 1 && !selectedIds.has(String(namedAvailable[0].id))) {
    return needsInput("The Render service " + text(namedAvailable[0].name, 160) + " is not selected for DarkFinMo. Open Connections and select it with read-only access.");
  }
  const service = namedSelected.length === 1 ? namedSelected[0] : selected.length === 1 && namedAvailable.length === 0 ? selected[0] : null;
  if (!service) return needsInput("More than one Render service is selected. Specify which one to inspect: " +
    selected.slice(0, 8).map((item) => text(item.name, 160) || text(item.id, 80)).join(", ") + ".");
  const serviceId = text(service.id, 80);
  const name = text(service.name, 160) || serviceId;
  const wantsLogs = /\b(?:logs?|errors?|crash|exception|failed boot|stack trace)\b/i.test(query);
  const includeDeploys = /\b(?:deploy(?:ment)?s?|release|build history|recent changes|health|status|diagnos)\b/i.test(query) || !wantsLogs;
  const base = "/api/v1/connectors/render/services/" + encodeURIComponent(serviceId);
  const [metadata, deployData, logData] = await Promise.all([
    getJson(fetcher, token, base + "/metadata"),
    includeDeploys ? getJson(fetcher, token, base + "/deploys?limit=10") : Promise.resolve(null),
    wantsLogs ? getJson(fetcher, token, base + "/logs?limit=25") : Promise.resolve(null),
  ]);
  const serviceUrl = safeHttpsUrl(metadata.serviceUrl, [".onrender.com"]);
  const dashboardUrl = safeHttpsUrl(metadata.dashboardUrl, ["dashboard.render.com"]);
  const link = serviceUrl ?? dashboardUrl;
  const lines = [
    "Selected Render service: " + name, "Service ID: " + serviceId,
    "Type: " + (text(metadata.type, 80) || "not reported"),
    "Region: " + (text(metadata.region, 80) || "not reported"),
    "Git branch: " + (text(metadata.branch, 250) || "not reported"),
    "Repository: " + (text(metadata.repo, 500) || "not reported"),
    "Suspended: " + (text(metadata.suspended, 80) || "not reported"),
    "Last updated: " + dateText(metadata.updatedAt),
    "Access: explicitly selected Render service, authenticated account, read-only only.",
    "No environment variables, secrets, deploys, restarts, rollbacks or configuration writes were accessed.",
  ];
  const sources: EntityChatSource[] = [];
  if (deployData) {
    const rows = Array.isArray(deployData.deploys) ? deployData.deploys : [];
    lines.push("", "Recent deploy history:");
    for (const raw of rows.slice(0, 10)) {
      const item = object(raw);
      const commit = object(item?.commit);
      if (item) lines.push("- " + text(item.status, 80) + " · trigger " + (text(item.trigger, 80) || "not reported") +
        " · commit " + (text(commit?.id, 40) || "not reported") + " · started " + dateText(item.startedAt) + " · finished " + dateText(item.finishedAt));
    }
    const citation = makeSource(name + " · Render deploy history", link, rows.length + " recent deploy record(s) returned from the selected service.", retrievedAt);
    if (citation) sources.push(citation);
  }
  if (logData) {
    const rows = Array.isArray(logData.logs) ? logData.logs : [];
    lines.push("", "Recent logs (bounded and redacted by the server):");
    for (const raw of rows.slice(0, 25)) {
      const item = object(raw);
      if (item) lines.push("- " + dateText(item.timestamp) + " · " + text(item.message, 700));
    }
    const excerpt = rows.slice(0, 4).map((raw) => {
      const item = object(raw);
      return item ? dateText(item.timestamp) + " " + text(item.message, 150) : "";
    }).filter(Boolean).join(" | ");
    const citation = makeSource(name + " · bounded service logs", link, excerpt, retrievedAt);
    if (citation) sources.push(citation);
  }
  const metadataCitation = makeSource(name + " · Render service metadata", link,
    "Service type " + (text(metadata.type, 80) || "not reported") + "; branch " +
    (text(metadata.branch, 250) || "not reported") + "; region " + (text(metadata.region, 80) || "not reported"),
    retrievedAt, typeof metadata.updatedAt === "string" ? metadata.updatedAt : null);
  if (metadataCitation) sources.unshift(metadataCitation);
  return { handled: true, context: lines.join("\n").slice(0, MAX_CONTEXT_CHARS), sources: sources.slice(0, MAX_SOURCE_COUNT) };
}

async function runSelectedConnectorRead(
  kind: Exclude<ConnectorKind, "both">,
  query: string,
  options: EntityConnectorReadOptions,
): Promise<EntityConnectorReadResult> {
  if (!options || typeof options.accessToken !== "string" || !options.accessToken.trim()) {
    return needsInput("Sign in to DarkFinMo before using a private GitHub or Render connection.");
  }
  const fetcher = options.fetchImpl ?? globalThis.fetch;
  const now = options.now ?? (() => new Date());
  if (typeof fetcher !== "function") return needsInput("This browser does not support authenticated connector requests.");
  const retrievedAt = now().toISOString();
  try {
    return kind === "github"
      ? await readGitHub(query, options.accessToken, fetcher, retrievedAt)
      : await readRender(query, options.accessToken, fetcher, retrievedAt);
  } catch (error) {
    return needsInput(error instanceof Error ? error.message : "The selected read-only connector is unavailable.");
  }
}

/**
 * Resolve whether the authenticated account has at least one explicitly selected
 * resource for each read-only connector. This is capability discovery only:
 * it does not read repository/service content or grant access.
 */
export interface EntityConnectorAvailability {
  githubReadOnlyAvailable: boolean;
  renderReadOnlyAvailable: boolean;
}

export async function getEntityConnectorAvailability(
  options: EntityConnectorReadOptions,
): Promise<EntityConnectorAvailability> {
  const unavailable = { githubReadOnlyAvailable: false, renderReadOnlyAvailable: false };
  if (!options || typeof options.accessToken !== "string" || !options.accessToken.trim()) return unavailable;
  const fetcher = options.fetchImpl ?? globalThis.fetch;
  if (typeof fetcher !== "function") return unavailable;

  try {
    const status = await getJson(fetcher, options.accessToken, "/api/v1/connectors/status");
    const connectors = object(status.connectors);
    if (status.authentication !== "verified") return unavailable;

    const github = object(connectors?.github);
    const render = object(connectors?.render);
    const githubConnected = github?.access === "read_only" && github.state === "connected_read_only";
    const renderConnected = render?.access === "read_only" && render.state === "connected_read_only";

    const [githubReadOnlyAvailable, renderReadOnlyAvailable] = await Promise.all([
      (async () => {
        if (!githubConnected) return false;
        try {
          const listing = await getJson(fetcher, options.accessToken!, "/api/v1/connectors/github/repositories");
          return Array.isArray(listing.selected) && listing.selected.some((raw) => {
            const item = object(raw);
            const id = Number(item?.id);
            const fullName = text(item?.fullName, 220);
            return Number.isSafeInteger(id) && id > 0 && fullName.includes("/");
          });
        } catch {
          return false;
        }
      })(),
      (async () => {
        if (!renderConnected) return false;
        try {
          const listing = await getJson(fetcher, options.accessToken!, "/api/v1/connectors/render/services");
          const selectedIds = new Set(
            Array.isArray(listing.selected)
              ? listing.selected.filter((id): id is string => typeof id === "string" && Boolean(id.trim()))
              : [],
          );
          const services = Array.isArray(listing.services)
            ? listing.services.map(object).filter((item): item is JsonObject => Boolean(item))
            : [];
          return services.some((service) => {
            const id = text(service.id, 80);
            return Boolean(id && selectedIds.has(id));
          });
        } catch {
          return false;
        }
      })(),
    ]);

    return { githubReadOnlyAvailable, renderReadOnlyAvailable };
  } catch {
    return unavailable;
  }
}

/**
 * Provider-specific entry points for the registered Data Scout executors.
 * The orchestrator chooses the provider; these methods never infer or switch
 * the provider based on untrusted repository/service names in the request.
 */
export async function runEntityGithubReadOnly(
  query: string,
  options: EntityConnectorReadOptions,
): Promise<EntityConnectorReadResult> {
  return runSelectedConnectorRead("github", query, options);
}

export async function runEntityRenderReadOnly(
  query: string,
  options: EntityConnectorReadOptions,
): Promise<EntityConnectorReadResult> {
  return runSelectedConnectorRead("render", query, options);
}

export async function runEntityConnectorRead(query: string, options: EntityConnectorReadOptions): Promise<EntityConnectorReadResult> {
  const kind = detectEntityConnectorIntent(query);
  if (!kind) return { handled: false, context: "", sources: [] };
  if (kind === "both") return needsInput("Please inspect GitHub or Render in separate messages so I can keep each provider permission scope and evidence clearly separated.");
  return kind === "github"
    ? runEntityGithubReadOnly(query, options)
    : runEntityRenderReadOnly(query, options);
}
