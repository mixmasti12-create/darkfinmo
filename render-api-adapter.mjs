const API_BASE = "https://api.render.com/v1";
const MAX_RESPONSE_BYTES = 2 * 1024 * 1024;
const MAX_SERVICES = 100;
const MAX_DEPLOYS = 50;
const MAX_LOGS = 100;
const SERVICE_ID = /^srv-[A-Za-z0-9_-]{3,80}$/;
const WORKSPACE_ID = /^tea-[A-Za-z0-9_-]{3,80}$/;

function fail(message, statusCode = 400, code = "render_connector_invalid_request") {
  const error = new Error(message);
  error.statusCode = statusCode;
  error.code = code;
  throw error;
}

function requiredId(value, pattern, label) {
  if (typeof value !== "string" || !pattern.test(value)) fail(label + " is invalid.");
  return value;
}

function boundedInteger(value, fallback, min, max, label) {
  const number = value == null ? fallback : Number(value);
  if (!Number.isSafeInteger(number) || number < min || number > max) fail(label + " is outside the allowed range.");
  return number;
}

function redactSensitiveText(value, maxLength) {
  if (typeof value !== "string") return "";
  return value.slice(0, maxLength)
    .replace(/\b(authorization)\s*([:=])\s*(Bearer\s+[A-Za-z0-9._~+\/-]+=*|Basic\s+[A-Za-z0-9+/=]+|[^\s,"';]+)/gi,
      (_match, key, separator, credential) => key + separator + (/^Bearer\s/i.test(credential) ? "Bearer [REDACTED]" : /^Basic\s/i.test(credential) ? "Basic [REDACTED]" : "[REDACTED]"))
    .replace(/\bBearer\s+[A-Za-z0-9._~+\/-]+=*/gi, "Bearer [REDACTED]")
    .replace(/\b(api[_-]?key|access[_-]?token|refresh[_-]?token|password|passwd|secret)\s*([:=])\s*["']?[^\s,"';]+["']?/gi, "$1$2[REDACTED]");
}

function safeService(service, expectedWorkspaceId) {
  if (!service || typeof service !== "object" || Array.isArray(service)
    || !SERVICE_ID.test(service.id || "") || service.ownerId !== expectedWorkspaceId) {
    fail("Render returned a service outside the selected workspace.", 502, "render_connector_scope_mismatch");
  }
  return {
    id: service.id,
    name: typeof service.name === "string" ? service.name.slice(0, 160) : "",
    type: typeof service.type === "string" ? service.type : null,
    region: typeof service.region === "string" ? service.region : null,
    branch: typeof service.branch === "string" ? service.branch.slice(0, 200) : null,
    repo: typeof service.repo === "string" ? service.repo.slice(0, 500) : null,
    suspended: typeof service.suspended === "string" ? service.suspended : null,
    createdAt: service.createdAt ?? null,
    updatedAt: service.updatedAt ?? null,
    dashboardUrl: typeof service.dashboardUrl === "string" && service.dashboardUrl.startsWith("https://dashboard.render.com/")
      ? service.dashboardUrl : null,
    serviceUrl: typeof service.serviceDetails?.url === "string" && /^https:\/\/[A-Za-z0-9.-]+$/.test(service.serviceDetails.url)
      ? service.serviceDetails.url : null,
  };
}

async function readJsonBounded(response) {
  const declared = Number(response.headers?.get?.("content-length") || 0);
  if (declared > MAX_RESPONSE_BYTES) fail("Render response exceeded the configured size limit.", 502, "render_connector_response_too_large");
  const text = await response.text();
  if (Buffer.byteLength(text, "utf8") > MAX_RESPONSE_BYTES) fail("Render response exceeded the configured size limit.", 502, "render_connector_response_too_large");
  try { return JSON.parse(text); }
  catch { fail("Render returned an invalid response.", 502, "render_connector_invalid_response"); }
}

/**
 * Read-only Render adapter. The caller must resolve the workspace-owned API
 * key from the encrypted server-side vault and enforce the user's persisted
 * workspace/service grants before each operation. No write method is exposed.
 */
export function createRenderReadOnlyAdapter({
  fetchImpl = globalThis.fetch,
  apiBase = API_BASE,
  now = () => new Date(),
} = {}) {
  if (typeof fetchImpl !== "function" || typeof now !== "function") throw new Error("A fetch implementation and clock are required.");
  const base = new URL(apiBase);
  if (base.protocol !== "https:" || base.origin !== "https://api.render.com" || base.pathname !== "/v1") {
    throw new Error("Render API base must be the fixed official HTTPS endpoint.");
  }

  async function request({ apiKey, path, query = {} }) {
    if (typeof apiKey !== "string" || apiKey.length < 16 || apiKey.length > 4096 || /[\r\n]/.test(apiKey)) {
      fail("Render API credential is unavailable.", 503, "render_connector_not_configured");
    }
    if (typeof path !== "string" || !path.startsWith("/") || path.includes("..") || path.includes("?") || path.includes("#")) {
      fail("Render API path is invalid.");
    }
    const url = new URL(API_BASE + path);
    for (const [key, value] of Object.entries(query)) {
      if (value != null) url.searchParams.set(key, String(value));
    }
    let response;
    try {
      response = await fetchImpl(url.toString(), {
        method: "GET",
        headers: {
          accept: "application/json",
          authorization: "Bearer " + apiKey,
        },
        signal: AbortSignal.timeout(12_000),
      });
    } catch {
      fail("Render API could not be reached.", 502, "render_connector_upstream_unavailable");
    }
    if (!response.ok) {
      const status = response.status === 401 || response.status === 403 ? 403
        : response.status === 404 ? 404
        : response.status === 429 ? 429
        : response.status >= 500 ? 502 : 400;
      const code = response.status === 401 || response.status === 403 ? "render_connector_access_denied"
        : response.status === 404 ? "render_connector_resource_not_found"
        : response.status === 429 ? "render_connector_rate_limited"
        : "render_connector_upstream_error";
      // Never include provider response bodies or request headers in errors.
      fail("Render API request was rejected (HTTP " + response.status + ").", status, code);
    }
    return readJsonBounded(response);
  }

  return Object.freeze({
    async verifyWorkspace({ apiKey, workspaceId }) {
      const ownerId = requiredId(workspaceId, WORKSPACE_ID, "Workspace ID");
      const payload = await request({ apiKey, path: "/services", query: { ownerId, limit: 1, includePreviews: false } });
      if (!Array.isArray(payload)) fail("Render service-list response is invalid.", 502, "render_connector_invalid_response");
      for (const item of payload) safeService(item?.service, ownerId);
      return { workspaceId: ownerId, verifiedAt: now().toISOString(), access: "read_only" };
    },

    async listServices({ apiKey, workspaceId }) {
      const ownerId = requiredId(workspaceId, WORKSPACE_ID, "Workspace ID");
      const payload = await request({ apiKey, path: "/services", query: { ownerId, limit: MAX_SERVICES, includePreviews: false } });
      if (!Array.isArray(payload)) fail("Render service-list response is invalid.", 502, "render_connector_invalid_response");
      const services = payload.map((item) => safeService(item?.service, ownerId));
      return { workspaceId: ownerId, services, truncated: payload.length >= MAX_SERVICES, retrievedAt: now().toISOString() };
    },

    async getService({ apiKey, workspaceId, serviceId }) {
      const ownerId = requiredId(workspaceId, WORKSPACE_ID, "Workspace ID");
      const id = requiredId(serviceId, SERVICE_ID, "Service ID");
      const payload = await request({ apiKey, path: "/services/" + encodeURIComponent(id) });
      return safeService(payload?.service ?? payload, ownerId);
    },

    async listDeploys({ apiKey, workspaceId, serviceId, limit = 20 }) {
      const ownerId = requiredId(workspaceId, WORKSPACE_ID, "Workspace ID");
      const id = requiredId(serviceId, SERVICE_ID, "Service ID");
      const count = boundedInteger(limit, 20, 1, MAX_DEPLOYS, "Deploy limit");
      const service = await request({ apiKey, path: "/services/" + encodeURIComponent(id) });
      safeService(service?.service ?? service, ownerId);
      const payload = await request({ apiKey, path: "/services/" + encodeURIComponent(id) + "/deploys", query: { limit: count } });
      if (!Array.isArray(payload)) fail("Render deploy response is invalid.", 502, "render_connector_invalid_response");
      return {
        deploys: payload.slice(0, count).map((item) => {
          const deploy = item?.deploy ?? item;
          return {
            id: typeof deploy?.id === "string" ? deploy.id : null,
            status: typeof deploy?.status === "string" ? deploy.status : null,
            trigger: typeof deploy?.trigger === "string" ? deploy.trigger : null,
            commit: deploy?.commit && typeof deploy.commit === "object" ? {
              id: typeof deploy.commit.id === "string" ? deploy.commit.id : null,
              message: typeof deploy.commit.message === "string" ? deploy.commit.message.slice(0, 500) : null,
              createdAt: deploy.commit.createdAt ?? null,
            } : null,
            createdAt: deploy?.createdAt ?? null,
            startedAt: deploy?.startedAt ?? null,
            finishedAt: deploy?.finishedAt ?? null,
            updatedAt: deploy?.updatedAt ?? null,
          };
        }),
        retrievedAt: now().toISOString(),
      };
    },

    async listLogs({ apiKey, workspaceId, serviceId, startTime, endTime, limit = 50 }) {
      const ownerId = requiredId(workspaceId, WORKSPACE_ID, "Workspace ID");
      const id = requiredId(serviceId, SERVICE_ID, "Service ID");
      const count = boundedInteger(limit, 50, 1, MAX_LOGS, "Log limit");
      const service = await request({ apiKey, path: "/services/" + encodeURIComponent(id) });
      safeService(service?.service ?? service, ownerId);
      const end = endTime == null ? now() : new Date(endTime);
      const start = startTime == null ? new Date(end.getTime() - 60 * 60 * 1000) : new Date(startTime);
      if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || start >= end
        || end.getTime() - start.getTime() > 24 * 60 * 60 * 1000) {
        fail("Log time range must be valid and no longer than 24 hours.");
      }
      const payload = await request({
        apiKey,
        path: "/logs",
        query: { ownerId, resource: id, startTime: start.toISOString(), endTime: end.toISOString(), direction: "backward", limit: count },
      });
      if (!payload || typeof payload !== "object" || !Array.isArray(payload.logs)) fail("Render log response is invalid.", 502, "render_connector_invalid_response");
      return {
        logs: payload.logs.slice(0, count).map((entry) => ({
          id: typeof entry.id === "string" ? entry.id : null,
          timestamp: entry.timestamp ?? null,
          message: redactSensitiveText(entry.message, 4000),
          labels: Array.isArray(entry.labels) ? entry.labels.slice(0, 20).map((label) => ({
            name: typeof label?.name === "string" ? label.name : "",
            value: redactSensitiveText(label?.value, 300),
          })) : [],
        })),
        hasMore: payload.hasMore === true,
        nextStartTime: payload.nextStartTime ?? null,
        nextEndTime: payload.nextEndTime ?? null,
        retrievedAt: now().toISOString(),
      };
    },
  });
}
