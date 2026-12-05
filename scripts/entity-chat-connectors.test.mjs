import { getEntityCoreCapabilities } from "../src/entity-core-capabilities.ts";
import { ENTITY_CORE_APPLICATION_EXECUTOR_IDS, getEntityCoreSkills } from "../src/entity-core-skills.ts";
import assert from "node:assert/strict";
import test from "node:test";
import {
  getEntityConnectorAvailability,
  runEntityConnectorRead,
  runEntityGithubReadOnly,
  runEntityRenderReadOnly,
  detectEntityConnectorIntent,
} from "../src/entity-chat-connectors.ts";

const githubStatus = {
  authentication: "verified",
  connectors: { github: { state: "connected_read_only", access: "read_only" }, render: { state: "not_connected", access: "none" } },
};
const renderStatus = {
  authentication: "verified",
  connectors: { github: { state: "not_connected", access: "none" }, render: { state: "connected_read_only", access: "read_only" } },
};
function routesFetch(routes) {
  const calls = [];
  const fetchImpl = async (path, init = {}) => {
    calls.push({ path: String(path), method: init.method ?? "GET", headers: init.headers ?? {} });
    if ((init.method ?? "GET") !== "GET") throw new Error("Connector adapter attempted a non-GET request.");
    const payload = routes.get(String(path));
    return payload === undefined
      ? Response.json({ error: "not_found" }, { status: 404 })
      : Response.json(payload);
  };
  return { fetchImpl, calls };
}
function repoListing(selected, all = selected) {
  return {
    repositories: all.map((item) => ({ id: item.id, fullName: item.fullName, private: true })),
    selected: selected.map((item) => ({ id: item.id, fullName: item.fullName })),
  };
}

test("non-connector prompts do not call the connector endpoints", async () => {
  assert.equal(detectEntityConnectorIntent("Explain the differences between stocks and bonds."), null);
  const { fetchImpl, calls } = routesFetch(new Map());
  const result = await runEntityConnectorRead("Explain the differences between stocks and bonds.", {
    accessToken: "not-used", fetchImpl,
  });
  assert.equal(result.handled, false);
  assert.equal(calls.length, 0);
});

test("private connector requests require an authenticated account token", async () => {
  const result = await runEntityConnectorRead("Inspect my GitHub repository", { accessToken: null });
  assert.equal(result.handled, true);
  assert.match(result.needsInput?.[0] ?? "", /Sign in/);
});

test("explicitly named but unselected GitHub repository is never substituted with another selected repository", async () => {
  const routes = new Map([
    ["/api/v1/connectors/status", githubStatus],
    ["/api/v1/connectors/github/repositories", repoListing(
      [{ id: 1, fullName: "acme/selected" }],
      [{ id: 1, fullName: "acme/selected" }, { id: 2, fullName: "acme/private-target" }],
    )],
  ]);
  const { fetchImpl, calls } = routesFetch(routes);
  const result = await runEntityConnectorRead("Inspect the GitHub repository acme/private-target", {
    accessToken: "signed-in-token", fetchImpl,
  });
  assert.match(result.needsInput?.[0] ?? "", /not selected/);
  assert.equal(calls.some((call) => call.path.endsWith("/2/metadata")), false);
  assert.ok(calls.every((call) => call.method === "GET"));
});

test("GitHub code review reads only the selected repository and an explicitly identified source file", async () => {
  const routes = new Map([
    ["/api/v1/connectors/status", githubStatus],
    ["/api/v1/connectors/github/repositories", repoListing([{ id: 17, fullName: "acme/darkfinmo" }])],
    ["/api/v1/connectors/github/repositories/17/metadata", {
      id: 17, fullName: "acme/darkfinmo", private: true, defaultBranch: "main",
      description: "Finance research platform", language: "TypeScript",
      updatedAt: "2026-12-03T10:00:00Z", url: "https://github.com/acme/darkfinmo",
    }],
    ["/api/v1/connectors/github/repositories/17/content?path=src%2Fmain.ts&ref=main", {
      path: "src/main.ts", sha: "abc123", size: 240, content: "export const answer = 42;",
      url: "https://github.com/acme/darkfinmo/blob/main/src/main.ts",
    }],
  ]);
  const { fetchImpl, calls } = routesFetch(routes);
  const result = await runEntityConnectorRead(
    "Review GitHub acme/darkfinmo file src/main.ts",
    { accessToken: "signed-in-token", fetchImpl, now: () => new Date("2026-12-04T10:00:00Z") },
  );
  assert.equal(result.handled, true);
  assert.match(result.context, /export const answer = 42/);
  assert.match(result.context, /read-only only/);
  assert.equal(result.sources.length, 1);
  assert.equal(result.sources[0].url, "https://github.com/acme/darkfinmo/blob/main/src/main.ts");
  assert.ok(calls.every((call) => call.method === "GET"));
  assert.ok(calls.every((call) => call.headers.authorization === "Bearer signed-in-token"));
});

test("an explicitly named unavailable GitHub repository is never replaced by the sole selected repository", async () => {
  const routes = new Map([
    ["/api/v1/connectors/status", githubStatus],
    ["/api/v1/connectors/github/repositories", repoListing([{ id: 81, fullName: "acme/selected" }])],
  ]);
  const { fetchImpl, calls } = routesFetch(routes);
  const result = await runEntityGithubReadOnly("Inspect GitHub repository acme/not-connected", {
    accessToken: "signed-in-token",
    fetchImpl,
  });
  assert.match(result.needsInput?.[0] ?? "", /not available in the connected account/);
  assert.equal(calls.some((call) => call.path.includes("/metadata")), false);
  assert.ok(calls.every((call) => call.method === "GET"));
});

test("multiple selected GitHub repositories require explicit disambiguation", async () => {
  const routes = new Map([
    ["/api/v1/connectors/status", githubStatus],
    ["/api/v1/connectors/github/repositories", repoListing([
      { id: 1, fullName: "acme/alpha" }, { id: 2, fullName: "acme/beta" },
    ])],
  ]);
  const { fetchImpl, calls } = routesFetch(routes);
  const result = await runEntityConnectorRead("Inspect my GitHub repository", {
    accessToken: "signed-in-token", fetchImpl,
  });
  assert.match(result.needsInput?.[0] ?? "", /More than one GitHub repository/);
  assert.equal(calls.some((call) => call.path.includes("/metadata")), false);
});

test("Render logs are read from one explicitly selected service and no deploy/write endpoint is called", async () => {
  const routes = new Map([
    ["/api/v1/connectors/status", renderStatus],
    ["/api/v1/connectors/render/services", {
      services: [
        { id: "srv-web123", name: "darkfinmo-web", type: "web_service", region: "singapore", branch: "main" },
        { id: "srv-worker123", name: "darkfinmo-worker", type: "worker", region: "singapore", branch: "main" },
      ],
      selected: ["srv-web123"],
    }],
    ["/api/v1/connectors/render/services/srv-web123/metadata", {
      id: "srv-web123", name: "darkfinmo-web", type: "web_service", region: "singapore",
      branch: "main", repo: "https://github.com/acme/darkfinmo",
      serviceUrl: "https://darkfinmo.onrender.com", dashboardUrl: "https://dashboard.render.com/web/srv-web123",
      suspended: "not_suspended", updatedAt: "2026-12-03T10:00:00Z",
    }],
    ["/api/v1/connectors/render/services/srv-web123/logs?limit=25", {
      logs: [{ id: "log-1", timestamp: "2026-12-04T09:00:00Z", message: "Application boot completed." }],
      hasMore: false, retrievedAt: "2026-12-04T10:00:00Z",
    }],
  ]);
  const { fetchImpl, calls } = routesFetch(routes);
  const result = await runEntityConnectorRead("Inspect Render darkfinmo-web logs", {
    accessToken: "signed-in-token", fetchImpl, now: () => new Date("2026-12-04T10:00:00Z"),
  });
  assert.equal(result.handled, true);
  assert.match(result.context, /Application boot completed/);
  assert.match(result.context, /No environment variables, secrets/);
  assert.equal(result.sources.some((item) => item.url.startsWith("https://darkfinmo.onrender.com")), true);
  assert.ok(calls.every((call) => call.method === "GET"));
  assert.equal(calls.some((call) => call.path.includes("/deploys")), false);
  assert.equal(calls.some((call) => call.path.includes("/render/connect")), false);
});

test("explicitly named but unselected Render service requires selection instead of substitution", async () => {
  const routes = new Map([
    ["/api/v1/connectors/status", renderStatus],
    ["/api/v1/connectors/render/services", {
      services: [
        { id: "srv-one123", name: "selected-web", type: "web_service" },
        { id: "srv-two123", name: "private-worker", type: "worker" },
      ],
      selected: ["srv-one123"],
    }],
  ]);
  const { fetchImpl, calls } = routesFetch(routes);
  const result = await runEntityConnectorRead("Inspect Render private-worker logs", {
    accessToken: "signed-in-token", fetchImpl,
  });
  assert.match(result.needsInput?.[0] ?? "", /not selected/);
  assert.equal(calls.some((call) => call.path.includes("/metadata")), false);
});

test("provider-scoped GitHub handler reads only the selected repository without relying on query auto-detection", async () => {
  const routes = new Map([
    ["/api/v1/connectors/status", githubStatus],
    ["/api/v1/connectors/github/repositories", repoListing([{ id: 71, fullName: "acme/selected" }])],
    ["/api/v1/connectors/github/repositories/71/metadata", {
      id: 71, fullName: "acme/selected", private: true, defaultBranch: "main",
      url: "https://github.com/acme/selected", updatedAt: "2026-12-05T10:00:00Z",
    }],
    ["/api/v1/connectors/github/repositories/71/branches?perPage=30", {
      branches: [{ name: "main", sha: "0123456789abcdef0123456789abcdef01234567", protected: true }],
    }],
    ["/api/v1/connectors/github/repositories/71/pulls?state=open&perPage=20", {
      pullRequests: [{ number: 9, title: "Selected repo PR", state: "open", updatedAt: "2026-12-05T09:00:00Z" }],
    }],
  ]);
  const { fetchImpl, calls } = routesFetch(routes);
  const result = await runEntityGithubReadOnly("Inspect the selected project overview", {
    accessToken: "signed-in-token",
    fetchImpl,
    now: () => new Date("2026-12-05T11:00:00Z"),
  });
  assert.equal(result.handled, true);
  assert.match(result.context, /GitHub repository: acme\/selected/);
  assert.match(result.context, /Branches:/);
  assert.match(result.context, /Open pull requests:/);
  assert.ok(result.sources.some((source) => source.url === "https://github.com/acme/selected"));
  assert.ok(calls.every((call) => call.method === "GET"));
  assert.ok(calls.some((call) => call.path.includes("/connectors/github/")));
  assert.ok(calls.every((call) => !call.path.includes("/connectors/render/")),
    "The provider-scoped GitHub adapter must never switch to Render.");
});

test("provider-scoped Render handler reads only the selected service when the request omits provider naming", async () => {
  const routes = new Map([
    ["/api/v1/connectors/status", renderStatus],
    ["/api/v1/connectors/render/services", {
      services: [{ id: "srv-selected", name: "selected-web", type: "web_service" }],
      selected: ["srv-selected"],
    }],
    ["/api/v1/connectors/render/services/srv-selected/metadata", {
      id: "srv-selected", name: "selected-web", type: "web_service", region: "singapore",
      branch: "main", serviceUrl: "https://selected-web.onrender.com",
      dashboardUrl: "https://dashboard.render.com/web/srv-selected",
      suspended: "not_suspended", updatedAt: "2026-12-05T10:00:00Z",
    }],
    ["/api/v1/connectors/render/services/srv-selected/logs?limit=25", {
      logs: [{ id: "fixture-log", timestamp: "2026-12-05T10:30:00Z", message: "Fixture boot completed." }],
      hasMore: false, retrievedAt: "2026-12-05T11:00:00Z",
    }],
  ]);
  const { fetchImpl, calls } = routesFetch(routes);
  const result = await runEntityRenderReadOnly("Inspect the application logs", {
    accessToken: "signed-in-token",
    fetchImpl,
    now: () => new Date("2026-12-05T11:00:00Z"),
  });
  assert.equal(result.handled, true);
  assert.match(result.context, /Selected Render service: selected-web/);
  assert.match(result.context, /Fixture boot completed/);
  assert.match(result.context, /No environment variables, secrets/);
  assert.ok(result.sources.some((source) => source.url.startsWith("https://selected-web.onrender.com")));
  assert.ok(calls.every((call) => call.method === "GET"));
  assert.ok(calls.some((call) => call.path.includes("/connectors/render/")));
  assert.ok(calls.every((call) => !call.path.includes("/connectors/github/")),
    "The provider-scoped Render adapter must never switch to GitHub.");
});

test("an explicitly named unavailable Render service is never replaced by the sole selected service", async () => {
  const routes = new Map([
    ["/api/v1/connectors/status", renderStatus],
    ["/api/v1/connectors/render/services", {
      services: [{ id: "srv-selected", name: "selected-web", type: "web_service" }],
      selected: ["srv-selected"],
    }],
  ]);
  const { fetchImpl, calls } = routesFetch(routes);
  const result = await runEntityRenderReadOnly("Inspect Render logs for service missing-worker", {
    accessToken: "signed-in-token",
    fetchImpl,
  });
  assert.match(result.needsInput?.[0] ?? "", /not available in the connected workspace/);
  assert.equal(calls.some((call) => call.path.includes("/metadata")), false);
  assert.ok(calls.every((call) => call.method === "GET"));
});

test("requests mentioning both providers ask for one scoped provider at a time without partial reads", async () => {
  assert.equal(detectEntityConnectorIntent("Inspect my GitHub repository and Render service"), "both");
  const { fetchImpl, calls } = routesFetch(new Map());
  const result = await runEntityConnectorRead("Inspect GitHub and Render", {
    accessToken: "signed-in-token",
    fetchImpl,
  });
  assert.match(result.needsInput?.[0] ?? "", /separate messages/);
  assert.equal(calls.length, 0, "A combined-provider clarification must not make a partial GitHub or Render API request.");
});


test("Entity Core capability and skill status reflects selected read-only connectors only", () => {
  const base = {
    indexedDbSupported: true,
    localModelLoaded: true,
    browserWorkerSupported: true,
    fileApiSupported: true,
  };
  const disconnected = getEntityCoreCapabilities(base);
  const githubOff = disconnected.find((item) => item.id === "general.github-readonly");
  const renderOff = disconnected.find((item) => item.id === "general.render-readonly");
  assert.equal(githubOff?.status, "not-enabled");
  assert.equal(renderOff?.status, "not-enabled");

  const enabled = getEntityCoreCapabilities({
    ...base,
    githubReadOnlyAvailable: true,
    renderReadOnlyAvailable: true,
  });
  const githubOn = enabled.find((item) => item.id === "general.github-readonly");
  const renderOn = enabled.find((item) => item.id === "general.render-readonly");
  assert.equal(githubOn?.status, "available");
  assert.equal(renderOn?.status, "available");
  assert.equal(githubOn?.executionMode, "read-only");
  assert.equal(renderOn?.executionMode, "read-only");

  const skills = getEntityCoreSkills(enabled, ENTITY_CORE_APPLICATION_EXECUTOR_IDS);
  assert.equal(skills.find((item) => item.skillId === "general.github-repository-review")?.registered, true);
  assert.equal(skills.find((item) => item.skillId === "general.render-service-diagnostics")?.registered, true);
  assert.equal(skills.find((item) => item.skillId === "general.connected-app-review")?.registered, false,
    "Connector availability does not register a skill without its dedicated combined executor.");
});

test("Entity Core resumes a pending connector request when the user supplies a short clarification", async () => {
  const { readFile } = await import("node:fs/promises");
  const chat = await readFile(new URL("../src/entity-core-chat.tsx", import.meta.url), "utf8");
  assert.match(chat, /pendingConnectorIntent/);
  assert.match(chat, /priorRecord!\.query \+ "\\nUser clarification: "/);
  assert.match(chat, /runEntityGithubReadOnly\(connectorQuery, \{ accessToken \}\)/);
  assert.match(chat, /runEntityRenderReadOnly\(connectorQuery, \{ accessToken \}\)/);
  assert.match(chat, /runEntityConnectorRead\(connectorQuery, \{ accessToken: null \}\)/);
});


test("connector readiness is based on verified read-only access and selected resources", async () => {
  const status = {
    authentication: "verified",
    connectors: {
      github: { state: "connected_read_only", access: "read_only" },
      render: { state: "connected_read_only", access: "read_only" },
    },
  };
  const routes = new Map([
    ["/api/v1/connectors/status", status],
    ["/api/v1/connectors/github/repositories", repoListing([{ id: 17, fullName: "acme/darkfinmo" }])],
    ["/api/v1/connectors/render/services", {
      services: [{ id: "srv-darkfinmo", name: "darkfinmo-web" }],
      selected: ["srv-darkfinmo"],
    }],
  ]);
  const { fetchImpl, calls } = routesFetch(routes);
  const availability = await getEntityConnectorAvailability({
    accessToken: "signed-in-token",
    fetchImpl,
  });
  assert.deepEqual(availability, {
    githubReadOnlyAvailable: true,
    renderReadOnlyAvailable: true,
  });
  assert.deepEqual(calls.map((call) => call.path), [
    "/api/v1/connectors/status",
    "/api/v1/connectors/github/repositories",
    "/api/v1/connectors/render/services",
  ]);
  assert.ok(calls.every((call) => call.method === "GET"));
  assert.ok(calls.every((call) => call.headers.authorization === "Bearer signed-in-token"));
});

test("connector readiness stays unavailable when no resource is explicitly selected", async () => {
  const status = {
    authentication: "verified",
    connectors: {
      github: { state: "connected_read_only", access: "read_only" },
      render: { state: "connected_read_only", access: "read_only" },
    },
  };
  const routes = new Map([
    ["/api/v1/connectors/status", status],
    ["/api/v1/connectors/github/repositories", repoListing([], [{ id: 17, fullName: "acme/darkfinmo" }])],
    ["/api/v1/connectors/render/services", {
      services: [{ id: "srv-darkfinmo", name: "darkfinmo-web" }],
      selected: [],
    }],
  ]);
  const { fetchImpl } = routesFetch(routes);
  const availability = await getEntityConnectorAvailability({
    accessToken: "signed-in-token",
    fetchImpl,
  });
  assert.deepEqual(availability, {
    githubReadOnlyAvailable: false,
    renderReadOnlyAvailable: false,
  });
});

test("connector readiness fails closed for expired sessions, missing tokens and unavailable listings", async () => {
  const expired = routesFetch(new Map([
    ["/api/v1/connectors/status", {
      authentication: "expired",
      connectors: {
        github: { state: "connected_read_only", access: "read_only" },
        render: { state: "connected_read_only", access: "read_only" },
      },
    }],
  ]));
  const expiredAvailability = await getEntityConnectorAvailability({
    accessToken: "expired-token",
    fetchImpl: expired.fetchImpl,
  });
  assert.deepEqual(expiredAvailability, {
    githubReadOnlyAvailable: false,
    renderReadOnlyAvailable: false,
  });
  assert.equal(expired.calls.length, 1, "An unverified session must not trigger resource listing requests.");

  const missingToken = routesFetch(new Map());
  const missingAvailability = await getEntityConnectorAvailability({
    accessToken: null,
    fetchImpl: missingToken.fetchImpl,
  });
  assert.deepEqual(missingAvailability, {
    githubReadOnlyAvailable: false,
    renderReadOnlyAvailable: false,
  });
  assert.equal(missingToken.calls.length, 0);

  const brokenListings = routesFetch(new Map([
    ["/api/v1/connectors/status", {
      authentication: "verified",
      connectors: {
        github: { state: "connected_read_only", access: "read_only" },
        render: { state: "connected_read_only", access: "read_only" },
      },
    }],
  ]));
  const unavailable = await getEntityConnectorAvailability({
    accessToken: "signed-in-token",
    fetchImpl: brokenListings.fetchImpl,
  });
  assert.deepEqual(unavailable, {
    githubReadOnlyAvailable: false,
    renderReadOnlyAvailable: false,
  });
});


test("combined GitHub and Render intent defers connector capability discovery until the user chooses a provider", async () => {
  const { readFile } = await import("node:fs/promises");
  const chat = await readFile(new URL("../src/entity-core-chat.tsx", import.meta.url), "utf8");
  assert.match(chat, /if \(connectorIntent !== "both"[\s\S]*?capabilityId === "general\.connected-app-review"/);
});
