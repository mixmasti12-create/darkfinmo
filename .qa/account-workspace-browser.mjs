import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright";

const appUrl = process.env.DARKFINMO_AUTH_E2E_URL || "http://127.0.0.1:4174";
const appOrigin = new URL(appUrl).origin;
const authPath = "/mock-auth";
const dataApiPath = "/mock-rest/v1";

const users = new Map();
const profiles = new Map();
const watchlists = new Map();
const canonicalTasksByUser = new Map();
const canonicalTaskIdempotency = new Map();
const canonicalTaskClaimsByUser = new Map();
const privateExportRows = new Map();
const privateExportTables = new Set([
  "agent_os_cloud_snapshots", "agent_os_job_events", "agent_os_job_queue",
  "forecast_outcomes", "forecast_snapshots", "research_evidence", "trading_alerts",
  "trading_research_evidence", "trading_strategy_runs", "user_connector_audit_events",
  "user_connector_links", "user_entity_chat_conversations", "workspace_records",
]);
const retiredOrderLedgerTables = [
  "paper_accounts", "paper_orders", "trading_paper_accounts", "trading_paper_orders",
];
let currentUser = null;
let nextUserNumber = 1;

function testUserId(number) {
  return "00000000-0000-4000-8000-" + String(number).padStart(12, "0");
}

const authRequests = [];
const dataRequests = [];
const unexpectedAuthRequests = [];
const unexpectedDataRequests = [];
const tokenProblems = [];
const pageErrors = [];
const authDebugMessages = [];
const unexpectedExternalRequests = [];
const localFileUploadRequests = [];

function corsHeaders(request) {
  const requestHeaders = request.headers();
  return {
    "access-control-allow-origin": requestHeaders.origin || appOrigin,
    "access-control-allow-credentials": "true",
    "access-control-allow-methods": "GET,POST,DELETE,OPTIONS",
    "access-control-allow-headers": requestHeaders["access-control-request-headers"] || "authorization,content-type,prefer",
    "access-control-expose-headers": "content-range,preference-applied",
    "vary": "Origin",
  };
}

async function jsonReply(route, status, payload, extraHeaders = {}) {
  const headers = {
    ...corsHeaders(route.request()),
    "content-type": "application/json; charset=utf-8",
    ...extraHeaders,
  };
  await route.fulfill({
    status,
    headers,
    body: payload === null ? "null" : JSON.stringify(payload),
  });
}

function requestJson(request) {
  try {
    return request.postDataJSON() || {};
  } catch {
    return {};
  }
}

function publicUser(user) {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    emailVerified: true,
    image: null,
    createdAt: user.createdAt,
    updatedAt: user.createdAt,
  };
}

function sessionFor(user) {
  const now = new Date();
  return {
    id: "session-" + user.id,
    token: "mock-jwt-" + user.id,
    userId: user.id,
    expiresAt: new Date(now.getTime() + 60 * 60 * 1000).toISOString(),
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
  };
}

async function handleAuth(route) {
  const request = route.request();
  const url = new URL(request.url());
  const method = request.method();
  const path = url.pathname;
  authRequests.push(method + " " + path);

  if (method === "OPTIONS") {
    await route.fulfill({
      status: 204,
      headers: corsHeaders(request),
      body: "",
    });
    return;
  }

  if (path.endsWith("/get-session") && method === "GET") {
    if (!currentUser) {
      await jsonReply(route, 200, null);
      return;
    }
    await jsonReply(route, 200, {
      session: sessionFor(currentUser),
      user: publicUser(currentUser),
    });
    return;
  }

  if (path.endsWith("/token")) {
    if (!currentUser) {
      await jsonReply(route, 401, { message: "No active test session", code: "UNAUTHORIZED" });
      return;
    }
    await jsonReply(route, 200, {
      token: "mock-jwt-" + currentUser.id,
      expiresAt: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
    });
    return;
  }

  if (path.endsWith("/sign-up/email") && method === "POST") {
    const body = requestJson(request);
    const email = String(body.email || "").trim().toLowerCase();
    const password = String(body.password || "");
    const name = String(body.name || "").trim();
    if (!email || !password || !name) {
      await jsonReply(route, 400, { message: "Missing required fields", code: "BAD_REQUEST" });
      return;
    }
    if (users.has(email)) {
      await jsonReply(route, 409, { message: "User already exists", code: "USER_ALREADY_EXISTS" });
      return;
    }
    const user = {
      id: testUserId(nextUserNumber++),
      email,
      name,
      password,
      createdAt: new Date().toISOString(),
    };
    assert.match(user.id, /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
      "mock-auth account IDs must follow the production canonical UUID contract");
    users.set(email, user);
    currentUser = user;
    await jsonReply(route, 200, {
      token: "mock-jwt-" + user.id,
      user: publicUser(user),
    }, {
      "set-cookie": "better-auth.session_token=mock-" + user.id + "; Path=/; Secure; HttpOnly; SameSite=None",
    });
    return;
  }

  if (path.endsWith("/sign-in/email") && method === "POST") {
    const body = requestJson(request);
    const email = String(body.email || "").trim().toLowerCase();
    const password = String(body.password || "");
    const user = users.get(email);
    if (!user || user.password !== password) {
      await jsonReply(route, 401, {
        message: "Invalid email or password",
        code: "INVALID_EMAIL_OR_PASSWORD",
      });
      return;
    }
    currentUser = user;
    await jsonReply(route, 200, {
      token: "mock-jwt-" + user.id,
      user: publicUser(user),
    }, {
      "set-cookie": "better-auth.session_token=mock-" + user.id + "; Path=/; Secure; HttpOnly; SameSite=None",
    });
    return;
  }

  if (path.endsWith("/sign-out") && method === "POST") {
    currentUser = null;
    await jsonReply(route, 200, { success: true }, {
      "set-cookie": "better-auth.session_token=; Path=/; Max-Age=0; Secure; HttpOnly; SameSite=None",
    });
    return;
  }

  unexpectedAuthRequests.push(method + " " + path);
  await jsonReply(route, 404, { message: "Unexpected mock Auth endpoint", code: "NOT_FOUND" });
}

function rowsForUser(map) {
  if (!currentUser) return [];
  return map.get(currentUser.id) || [];
}

async function handleDataApi(route) {
  const request = route.request();
  const url = new URL(request.url());
  const method = request.method();
  const table = url.pathname.split("/").filter(Boolean).at(-1) || "";
  dataRequests.push(method + " " + table);

  if (method === "OPTIONS") {
    await route.fulfill({
      status: 204,
      headers: corsHeaders(request),
      body: "",
    });
    return;
  }

  const authorization = request.headers().authorization || "";
  const expectedToken = currentUser ? "mock-jwt-" + currentUser.id : "";
  const actualToken = authorization.replace(/^Bearer\s+/i, "");
  if (!currentUser || !expectedToken || actualToken !== expectedToken) {
    tokenProblems.push({
      method,
      table,
      hasAuthorization: Boolean(authorization),
      expectedUser: currentUser?.id || null,
      actualTokenPresent: Boolean(actualToken),
    });
    await jsonReply(route, 401, {
      code: "PGRST301",
      message: "The mock Data API rejected an absent or mismatched user token.",
      details: null,
      hint: null,
    });
    return;
  }

  if (url.pathname.includes("/rpc/") && method === "POST") {
    const body = requestJson(request);
    const userTasks = canonicalTasksByUser.get(currentUser.id) || [];
    const userClaims = canonicalTaskClaimsByUser.get(currentUser.id) || new Map();
    const ownedTask = (taskId) => userTasks.find((item) => item.task_id === taskId) ?? null;
    const persistTask = (task) => {
      canonicalTasksByUser.set(currentUser.id, userTasks.map((item) => item.task_id === task.task_id ? task : item));
      return task;
    };
    const claimMatches = (taskId, claimantId, generation) => {
      const claim = userClaims.get(taskId);
      return Boolean(claim && claim.claimantId === claimantId && claim.generation === generation);
    };

    if (table === "list_entity_core_tasks") {
      await jsonReply(route, 200, userTasks.slice(0, Math.max(1, Math.min(100, Number(body.p_limit) || 30))));
      return;
    }
    if (table === "create_entity_core_task") {
      const idempotencyKey = String(body.p_idempotency_key || "");
      if (!idempotencyKey) {
        await jsonReply(route, 400, { message: "An idempotency key is required.", code: "BAD_REQUEST" });
        return;
      }
      const scopedKey = currentUser.id + ":" + idempotencyKey;
      let task = canonicalTaskIdempotency.get(scopedKey);
      const duplicate = Boolean(task);
      if (!task) {
        const createdAt = new Date().toISOString();
        task = {
          task_id: randomUUID(),
          client_task_id: String(body.p_client_task_id || ""),
          trace_id: String(body.p_trace_id || ""),
          conversation_id: body.p_conversation_id == null ? null : String(body.p_conversation_id),
          source_surface: String(body.p_source_surface || "entity_core_web"),
          capability_id: String(body.p_capability_id || ""),
          objective: String(body.p_objective || ""),
          status: "planned",
          version: 1,
          event_sequence: 1,
          checkpoint_sequence: 0,
          execution_policy: String(body.p_execution_policy || "foreground_user_initiated"),
          complexity: String(body.p_complexity || "unclassified"),
          assigned_agent_ids: Array.isArray(body.p_assigned_agent_ids) ? body.p_assigned_agent_ids : [],
          summary: null,
          created_at: createdAt,
          updated_at: createdAt,
        };
        canonicalTaskIdempotency.set(scopedKey, task);
        canonicalTasksByUser.set(currentUser.id, [...userTasks, task]);
      }
      await jsonReply(route, 200, {
        taskId: task.task_id,
        version: task.version,
        eventSequence: task.event_sequence,
        status: task.status,
        createdAt: task.created_at,
        duplicate,
      });
      return;
    }
    if (table === "get_entity_core_task") {
      const task = ownedTask(body.p_task_id);
      await jsonReply(route, task ? 200 : 404, task ? [task] : {
        message: "Canonical task not found for this account.",
        code: "NOT_FOUND",
      });
      return;
    }
    if (table === "claim_entity_core_task_execution") {
      const task = ownedTask(body.p_task_id);
      if (!task) {
        await jsonReply(route, 200, { acquired: false, reason: "not_runnable", taskId: body.p_task_id, status: "missing", version: 0 });
        return;
      }
      const claimantId = String(body.p_claimant_id || "");
      const existing = userClaims.get(task.task_id);
      if (existing && existing.claimantId !== claimantId) {
        await jsonReply(route, 200, { acquired: false, reason: "already_claimed", taskId: task.task_id, status: task.status, version: task.version });
        return;
      }
      const generation = existing?.generation ?? 1;
      const leaseExpiresAt = new Date(Date.now() + Math.max(30, Math.min(180, Number(body.p_lease_seconds) || 90)) * 1000).toISOString();
      userClaims.set(task.task_id, { claimantId, generation, leaseExpiresAt });
      canonicalTaskClaimsByUser.set(currentUser.id, userClaims);
      const claimedTask = persistTask({ ...task, status: "running", version: task.version + 1, updated_at: new Date().toISOString() });
      await jsonReply(route, 200, {
        acquired: true,
        taskId: claimedTask.task_id,
        claimantId,
        generation,
        leaseExpiresAt,
        status: claimedTask.status,
        version: claimedTask.version,
      });
      return;
    }
    if (table === "record_entity_core_task_event") {
      const task = ownedTask(body.p_task_id);
      if (!task || !claimMatches(body.p_task_id, body.p_claimant_id, body.p_claim_generation)) {
        await jsonReply(route, 409, { message: "Canonical task event claim mismatch.", code: "CLAIM_MISMATCH" });
        return;
      }
      const updated = persistTask({
        ...task,
        status: body.p_status || task.status,
        version: task.version + 1,
        event_sequence: task.event_sequence + 1,
        summary: body.p_summary == null ? task.summary : String(body.p_summary).slice(0, 500),
        updated_at: new Date().toISOString(),
      });
      await jsonReply(route, 200, {
        taskId: updated.task_id,
        version: updated.version,
        sequence: updated.event_sequence,
        status: updated.status,
        duplicate: false,
      });
      return;
    }
    if (table === "save_entity_core_task_checkpoint") {
      const task = ownedTask(body.p_task_id);
      if (!task || !claimMatches(body.p_task_id, body.p_claimant_id, body.p_claim_generation)) {
        await jsonReply(route, 409, { message: "Canonical task checkpoint claim mismatch.", code: "CLAIM_MISMATCH" });
        return;
      }
      const updated = persistTask({
        ...task,
        version: task.version + 1,
        checkpoint_sequence: (task.checkpoint_sequence || 0) + 1,
        updated_at: new Date().toISOString(),
      });
      await jsonReply(route, 200, {
        taskId: updated.task_id,
        version: updated.version,
        sequence: updated.checkpoint_sequence,
        eventSequence: updated.event_sequence,
        duplicate: false,
      });
      return;
    }
    if (table === "renew_entity_core_task_execution_claim") {
      const task = ownedTask(body.p_task_id);
      const claim = userClaims.get(body.p_task_id);
      const renewed = Boolean(task && claimMatches(body.p_task_id, body.p_claimant_id, body.p_generation));
      const leaseExpiresAt = renewed
        ? new Date(Date.now() + Math.max(30, Math.min(180, Number(body.p_lease_seconds) || 90)) * 1000).toISOString()
        : null;
      if (renewed) userClaims.set(body.p_task_id, { ...claim, leaseExpiresAt });
      canonicalTaskClaimsByUser.set(currentUser.id, userClaims);
      await jsonReply(route, 200, {
        taskId: body.p_task_id,
        generation: body.p_generation,
        renewed,
        leaseExpiresAt,
      });
      return;
    }
    if (table === "release_entity_core_task_execution_claim") {
      const task = ownedTask(body.p_task_id);
      const released = Boolean(task && claimMatches(body.p_task_id, body.p_claimant_id, body.p_generation));
      if (released) userClaims.delete(body.p_task_id);
      canonicalTaskClaimsByUser.set(currentUser.id, userClaims);
      await jsonReply(route, 200, {
        taskId: body.p_task_id,
        generation: body.p_generation,
        released,
      });
      return;
    }
  }

  if (table === "user_profiles" && method === "GET") {
    const profile = profiles.get(currentUser.id);
    await jsonReply(route, 200, profile ? [profile] : [], { "content-range": profile ? "0-0/1" : "*/0" });
    return;
  }

  if (table === "user_profiles" && method === "POST") {
    const body = requestJson(request);
    const profile = {
      user_id: currentUser.id,
      display_name: String(body.display_name || currentUser.name).slice(0, 80),
    };
    profiles.set(currentUser.id, profile);
    await jsonReply(route, 201, [profile], {
      "content-range": "0-0/1",
      "preference-applied": "return=representation",
    });
    return;
  }

  if (table === "user_watchlist_items" && method === "GET") {
    const rows = rowsForUser(watchlists);
    await jsonReply(route, 200, rows, {
      "content-range": rows.length ? "0-" + (rows.length - 1) + "/" + rows.length : "*/0",
    });
    return;
  }

  if (table === "user_watchlist_items" && method === "POST") {
    const body = requestJson(request);
    const rows = rowsForUser(watchlists);
    const symbol = String(body.symbol || "").toUpperCase();
    if (!symbol) {
      await jsonReply(route, 400, { message: "A symbol is required", code: "BAD_REQUEST" });
      return;
    }
    if (rows.some((row) => row.symbol === symbol)) {
      await jsonReply(route, 409, { message: "Duplicate watchlist symbol", code: "23505" });
      return;
    }
    const record = { id: randomUUID(), user_id: currentUser.id, symbol, added_at: new Date().toISOString() };
    watchlists.set(currentUser.id, [...rows, record]);
    await jsonReply(route, 201, [record], {
      "content-range": "0-0/1",
      "preference-applied": "return=representation",
    });
    return;
  }

  if (table === "user_watchlist_items" && method === "DELETE") {
    const requestedId = (url.searchParams.get("id") || "").replace(/^eq\./, "");
    const rows = rowsForUser(watchlists);
    const remaining = rows.filter((row) => row.id !== requestedId);
    watchlists.set(currentUser.id, remaining);
    const removed = rows.find((row) => row.id === requestedId);
    await jsonReply(route, 200, removed ? [{ id: removed.id }] : [], {
      "content-range": removed ? "0-0/1" : "*/0",
      "preference-applied": "return=representation",
    });
    return;
  }

  if (privateExportTables.has(table) && method === "GET") {
    const key = currentUser.id + ":" + table;
    if (!privateExportRows.has(key)) {
      privateExportRows.set(key, [{
        id: randomUUID(),
        user_id: currentUser.id,
        table_name: table,
        owner_marker: currentUser.id,
      }]);
    }
    const rows = privateExportRows.get(key) || [];
    const rangeHeader = request.headers().range || "";
    const rangeMatch = rangeHeader.match(/(\\d+)-(\\d+)/);
    const start = rangeMatch ? Number(rangeMatch[1]) : 0;
    const end = rangeMatch ? Number(rangeMatch[2]) : Math.max(0, rows.length - 1);
    const selected = rows.slice(start, end + 1);
    const contentRange = rows.length
      ? start + "-" + (start + selected.length - 1) + "/" + rows.length
      : "*/0";
    await jsonReply(route, rangeMatch ? 206 : 200, selected, { "content-range": contentRange });
    return;
  }

  unexpectedDataRequests.push(method + " " + table + " " + url.pathname + url.search);
  await jsonReply(route, 404, { message: "Unexpected mock Data API table", code: "NOT_FOUND" });
}


// All connector responses in this browser test are disposable fixtures. No
// GitHub or Render provider API is contacted by this test.
let connectorScenario = null;
const connectorRequests = [];
const financeRequests = [];
const connectorPrivateMarker = "PRIVATE_PROVIDER_RESPONSE_MUST_NOT_REACH_CHAT";

async function handleFinanceResearch(route) {
  const request = route.request();
  const url = new URL(request.url());
  financeRequests.push({ method: request.method(), path: url.pathname, queryInUrl: url.searchParams.has("q") });
  if (url.pathname === "/api/v1/research/search" && (request.method() === "GET" || request.method() === "POST")) {
    const body = request.method() === "POST" ? requestJson(request) : null;
    const query = (typeof body?.query === "string" ? body.query : url.searchParams.get("q") ?? "").toLowerCase();
    const macroFixture = /gdp|inflation|macroeconomic/.test(query);
    await jsonReply(route, 200, {
      retrievedAt: "2026-12-05T10:45:00.000Z",
      warning: null,
      results: [{
        title: macroFixture ? "Fixture macroeconomic briefing" : "Fixture public research source",
        url: macroFixture
          ? "https://research.example.test/fixture-macro-brief"
          : "https://research.example.test/fixture-public-source",
        snippet: macroFixture
          ? "Fixture public-source lead for the macroeconomic question."
          : "Fixture public-source lead for the explicit current research request.",
        publishedDate: "2026-12-04T00:00:00.000Z",
      }],
    });
    return;
  }
  if (url.pathname === "/api/v1/research/page" && request.method() === "POST") {
    const body = requestJson(request);
    const macroFixture = typeof body.url === "string" && body.url.includes("fixture-macro-brief");
    await jsonReply(route, 200, {
      title: macroFixture ? "Fixture macroeconomic briefing" : "Fixture public research source",
      publishedAt: "2026-12-04T00:00:00.000Z",
      retrievedAt: "2026-12-05T10:46:00.000Z",
      text: macroFixture
        ? "Fixture macroeconomic page excerpt. These are discovery leads and must be independently verified."
        : "Fixture current public research excerpt. These are discovery leads and must be independently verified.",
    });
    return;
  }
  if (url.pathname === "/api/v1/research/world-bank" && (request.method() === "GET" || request.method() === "POST")) {
    await jsonReply(route, 200, {
      retrievedAt: "2026-12-05T10:47:00.000Z",
      note: null,
      warnings: [],
      series: [
        {
          country: { name: "India" },
          indicator: { name: "GDP growth (annual %)" },
          sourceUrl: "https://api.worldbank.org/v2/country/IND/indicator/NY.GDP.MKTP.KD.ZG",
          observations: [{ year: "2024", value: 6.5, unit: "%" }, { year: "2023", value: 9.2, unit: "%" }],
        },
        {
          country: { name: "United States" },
          indicator: { name: "GDP growth (annual %)" },
          sourceUrl: "https://api.worldbank.org/v2/country/USA/indicator/NY.GDP.MKTP.KD.ZG",
          observations: [{ year: "2024", value: 2.8, unit: "%" }, { year: "2023", value: 2.9, unit: "%" }],
        },
      ],
    });
    return;
  }
  if (url.pathname === "/api/v1/intelligence/search" && request.method() === "GET") {
    await jsonReply(route, 200, {
      resolution: { status: "resolved", instrument: { symbol: "AAPL", name: "Fixture Incorporated", exchange: "NASDAQ", market: "US" } },
      marketData: { status: "unavailable", provider: "fixture", message: "No current quote returned." },
      research: {
        retrievedAt: "2026-12-05T10:45:00.000Z",
        results: [{
          title: "Fixture issuer filing",
          url: "https://filings.example.test/fixture-issuer",
          snippet: "Fixture filing lead for instrument research.",
          publishedDate: "2026-12-04",
          engine: "fixture",
        }],
      },
      fundamentals: { status: "unavailable" },
      forecast: { status: "not-generated", generated: false, reason: "Fixture has no validated forecast." },
    });
    return;
  }
  await jsonReply(route, 405, { message: "Unexpected finance research method or route." });
}

async function handleConnector(route) {
  const request = route.request();
  const url = new URL(request.url());
  const path = url.pathname;
  const authorization = request.headers().authorization ?? "";
  connectorRequests.push({ method: request.method(), path, authorization });

  if (request.method() !== "GET") {
    await jsonReply(route, 405, { error: "read_only_only" });
    return;
  }
  if (!currentUser || authorization !== "Bearer mock-jwt-" + currentUser.id) {
    await jsonReply(route, 401, { error: "unauthenticated" });
    return;
  }

  const scenario = connectorScenario;
  const provider = scenario?.provider;
  const githubConnected = provider === "github";
  const renderConnected = provider === "render";
  if (path === "/api/v1/connectors/status") {
    await jsonReply(route, 200, {
      authentication: "verified",
      connectors: {
        github: githubConnected
          ? { state: "connected_read_only", access: "read_only" }
          : { state: "not_connected", access: "none" },
        render: renderConnected
          ? { state: "connected_read_only", access: "read_only" }
          : { state: "not_connected", access: "none" },
      },
    });
    return;
  }

  if (path === "/api/v1/connectors/github/repositories" && githubConnected) {
    await jsonReply(route, 200, {
      repositories: scenario.repositories ?? [],
      selected: scenario.selectedRepositories ?? [],
    });
    return;
  }
  const githubMetadata = path.match(/^\/api\/v1\/connectors\/github\/repositories\/(\d+)\/metadata$/);
  if (githubMetadata && githubConnected) {
    if (scenario.metadataStatus) {
      await jsonReply(route, scenario.metadataStatus, {
        error: scenario.metadataStatus === 403 ? "forbidden" : "not_found",
        diagnostic: connectorPrivateMarker,
      });
      return;
    }
    await jsonReply(route, 200, {
      id: Number(githubMetadata[1]),
      fullName: scenario.selectedRepositories?.[0]?.fullName ?? "fixture/repository",
      private: true,
      defaultBranch: "main",
      url: "https://github.com/fixture/repository",
      updatedAt: "2026-12-05T00:00:00.000Z",
    });
    return;
  }
  const githubBranches = path.match(/^\/api\/v1\/connectors\/github\/repositories\/(\d+)\/branches$/);
  if (githubBranches && githubConnected) {
    await jsonReply(route, 200, {
      branches: [{
        name: "main",
        sha: "0123456789abcdef0123456789abcdef01234567",
        protected: true,
      }],
    });
    return;
  }
  const githubPulls = path.match(/^\/api\/v1\/connectors\/github\/repositories\/(\d+)\/pulls$/);
  if (githubPulls && githubConnected) {
    await jsonReply(route, 200, {
      pullRequests: [{
        number: 7,
        title: "Fixture selected repository review",
        state: "open",
        draft: false,
        updatedAt: "2026-12-05T00:00:00.000Z",
        url: "https://github.com/fixture/success/pull/7",
      }],
    });
    return;
  }

  if (path === "/api/v1/connectors/render/services" && renderConnected) {
    await jsonReply(route, 200, {
      services: scenario.services ?? [],
      selected: scenario.selectedServiceIds ?? [],
    });
    return;
  }
  const renderMetadata = path.match(/^\/api\/v1\/connectors\/render\/services\/([A-Za-z0-9_-]+)\/metadata$/);
  if (renderMetadata && renderConnected) {
    if (scenario.metadataStatus) {
      await jsonReply(route, scenario.metadataStatus, {
        error: scenario.metadataStatus === 403 ? "forbidden" : "not_found",
        diagnostic: connectorPrivateMarker,
      });
      return;
    }
    const service = (scenario.services ?? []).find((item) => item.id === renderMetadata[1]);
    await jsonReply(route, 200, {
      id: renderMetadata[1],
      name: service?.name ?? "fixture-service",
      type: "web_service",
      region: "singapore",
      branch: "main",
      serviceUrl: "https://fixture.onrender.com",
      dashboardUrl: "https://dashboard.render.com/web/fixture",
      suspended: "not_suspended",
      updatedAt: "2026-12-05T00:00:00.000Z",
    });
    return;
  }
  if (/^\/api\/v1\/connectors\/render\/services\/[A-Za-z0-9_-]+\/logs$/.test(path) && renderConnected) {
    await jsonReply(route, 200, {
      logs: [{
        id: "fixture-log",
        timestamp: "2026-12-05T10:30:00.000Z",
        message: "Fixture boot completed.",
      }],
      hasMore: false,
      retrievedAt: "2026-12-05T11:00:00.000Z",
    });
    return;
  }

  await jsonReply(route, 404, { error: "fixture_route_not_found" });
}

async function latestConnectorTask(page, capabilityId, requestText, expectedForbiddenText = null) {
  const task = await page.evaluate(async ({ expectedCapabilityId, expectedText, forbiddenText }) => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open("darkfinmo-entity-memory", 4);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const state = await new Promise((resolve, reject) => {
      const request = db.transaction("entity-state", "readonly").objectStore("entity-state").get("primary");
      request.onsuccess = () => resolve(request.result?.state ?? null);
      request.onerror = () => reject(request.error);
    });
    db.close();
    const matchingTasks = (state?.tasks ?? []).filter((item) =>
      item.capabilityId === expectedCapabilityId && String(item.query ?? "").includes(expectedText));
    // Finance & News is one canonical Commander task with bounded specialist
    // children. Select the root rather than treating a child as another request.
    const matchingRoots = matchingTasks.filter((item) => !item.parentTaskId);
    const task = matchingRoots.at(-1) ?? matchingTasks.at(-1);
    if (!task) return null;
    const conversationRoots = matchingRoots.filter((item) => item.conversationId === task.conversationId);
    const childTasks = matchingTasks.filter((item) =>
      item.parentTaskId === task.taskId && item.conversationId === task.conversationId);
    const relatedTasks = [task, ...childTasks];
    const relatedTaskIds = new Set(relatedTasks.map((item) => item.taskId));
    const taskEvents = (state?.taskTrace ?? [])
      .filter((event) => relatedTaskIds.has(event.taskId));
    const traceSummaries = taskEvents.map((event) => String(event.summary ?? ""));
    const evidenceIds = new Set(relatedTasks.flatMap((item) => item.evidenceMemoryIds ?? []));
    const evidenceItems = (state?.memories ?? []).filter((memory) => evidenceIds.has(memory.id))
      .map((memory) => ({ title: memory.title, sourceUrl: memory.sourceUrl, content: memory.content }));
    return {
      taskId: task.taskId,
      traceId: task.traceId,
      executionRunId: task.executionRunId ?? null,
      canonicalAccountId: task.canonicalAccountId ?? null,
      verificationRecords: (state?.executionVerifications ?? [])
        .filter((item) => relatedTaskIds.has(item.taskId))
        .map((item) => ({
          executionRunId: item.executionRunId,
          accountId: item.accountId ?? null,
          reviewerAgentId: item.reviewerAgentId,
          reviewedAgentId: item.reviewedAgentId,
          reviewedStepId: item.reviewedStepId,
          reviewerStepId: item.reviewerStepId ?? null,
          reviewScope: item.reviewScope,
          verificationStatus: item.verificationStatus,
          reviewSummary: item.reviewSummary ?? null,
          reviewedOutputHash: item.reviewedOutputHash ?? null,
          reviewOutputHash: item.reviewOutputHash ?? null,
          reviewedToolInvocationId: item.reviewedToolInvocationId ?? null,
          reviewedToolOutputHash: item.reviewedToolOutputHash ?? null,
          reviewerToolInvocationId: item.reviewerToolInvocationId ?? null,
          reviewerToolOutputHash: item.reviewerToolOutputHash ?? null,
          claimsIndependentlyVerified: item.claimsIndependentlyVerified,
          reviewChecks: item.reviewChecks ?? [],
        })),
      conversationId: task.conversationId,
      matchingTaskCount: conversationRoots.length,
      childTasks: childTasks.map((item) => ({
        taskId: item.taskId,
        traceId: item.traceId,
        executionRunId: item.executionRunId ?? null,
        parentTaskId: item.parentTaskId ?? null,
        status: item.status,
        agentId: item.executionPlan?.steps?.length === 1 ? item.executionPlan.steps[0].agentId : null,
      })),
      capabilityId: task.capabilityId,
      status: task.status,
      summary: task.summary,
      evidenceMemoryIds: [...evidenceIds],
      evidenceItems,
      traceSummaries,
      entityStateContainsForbiddenText: typeof forbiddenText === "string"
        ? JSON.stringify(state ?? {}).includes(forbiddenText)
        : false,
      traceEvents: taskEvents.map((event) => ({
        eventType: event.orchestrationEventType ?? event.eventType,
        agentId: event.agentId,
        stepId: event.stepId,
        toolId: event.toolId,
        summary: event.summary,
      })),
    };
  }, { expectedCapabilityId: capabilityId, expectedText: requestText, forbiddenText: expectedForbiddenText });
  if (task) {
    assert.equal(typeof task.taskId, "string", "Every main-chat route must create a task ID.");
    assert.ok(task.taskId.length > 0, "The canonical task ID must not be empty.");
    assert.equal(typeof task.traceId, "string", "Every main-chat route must create a stable trace ID.");
    assert.ok(task.traceId.length > 0, "The canonical trace ID must not be empty.");
    assert.equal(typeof task.conversationId, "string", "Every main-chat route must retain its originating conversation ID.");
    assert.ok(task.conversationId.length > 0, "The originating conversation ID must not be empty.");
    assert.equal(task.matchingTaskCount, 1, "Each tested request must map to exactly one canonical task in its conversation.");
  }
  return task;
}


async function waitForConnectorTaskTerminal(page, capabilityId, requestText, timeoutMs = 30_000) {
  const deadline = Date.now() + timeoutMs;
  let latest = null;
  while (Date.now() < deadline) {
    latest = await latestConnectorTask(page, capabilityId, requestText);
    if (latest && !["created", "planned", "running"].includes(latest.status)) return latest;
    await page.waitForTimeout(250);
  }
  throw new Error("Entity Core task did not reach a terminal or waiting disposition within " + timeoutMs
    + "ms: " + JSON.stringify(latest && { taskId: latest.taskId, status: latest.status, summary: latest.summary }));
}

async function submitCodingConversation(page, prompt, { expectResearch = false } = {}) {
  const priorFinanceRequests = financeRequests.length;
  const priorConnectorRequests = connectorRequests.length;
  await page.getByRole("button", { name: "+ New chat", exact: true }).click();
  const composer = page.getByRole("textbox", { name: "Message Entity Core" });
  await composer.waitFor({ state: "visible" });
  await composer.fill(prompt);
  await page.getByRole("button", { name: "Send ↑", exact: true }).click();

  const answer = page.locator(".entity-chat-message.is-assistant")
    .filter({ hasText: "I have your coding request, but a generative model is not loaded." }).last();
  await answer.waitFor({ state: "visible" });
  const responseText = await answer.innerText();
  assert.match(responseText, /I have not generated code, executed code or changed files/);
  assert.match(responseText, /Load the shared local model above/);

  const task = await latestConnectorTask(page, "general.coding-assistance", prompt);
  assert.ok(task, "Coding assistance must remain linked to the originating Entity Core task.");
  assert.equal(task.status, "waiting-for-input",
    "Without an explicitly loaded local model, code generation waits rather than inventing or executing code.");
  assert.match(String(task.summary ?? ""), /Waiting for the user to load the shared local model before generating or reviewing code/);
  assert.ok(task.traceEvents.some((event) =>
    event.eventType === "step_started"
      && event.agentId === "commander"
      && event.toolId === "entity-core-coding-assistance"),
  "The task trace must identify the dedicated Commander coding executor.");
  assert.ok(task.traceEvents.some((event) =>
    event.stepId === "model-synthesis" && event.toolId === "model-centre"),
  "The model-synthesis stage must be recorded in the task trace.");
  assert.match(String(task.summary ?? ""), /Waiting for the user to load the shared local model/);

  const calls = financeRequests.slice(priorFinanceRequests);
  assert.equal(connectorRequests.length, priorConnectorRequests,
    "Coding assistance must not invoke GitHub or Render connector reads.");
  if (expectResearch) {
    assert.ok(task.evidenceMemoryIds.length > 0,
      "An explicitly requested current-documentation search must persist source evidence.");
    assert.ok(task.evidenceItems.length > 0);
    assert.ok(task.evidenceItems.every((item) =>
      typeof item.sourceUrl === "string" && item.sourceUrl.startsWith("https://")
        && /Search retrieved: \d{4}-\d{2}-\d{2}T/.test(item.content)),
    "Technical source memories must retain HTTPS URLs and retrieval timestamps.");
    assert.ok(calls.some((item) => item.path === "/api/v1/research/search" && item.method === "POST"));
    assert.equal(calls.some((item) => item.path === "/api/v1/research/search" && item.queryInUrl), false);
    assert.ok(calls.some((item) => item.path === "/api/v1/research/page" && item.method === "POST"));
    assert.equal(calls.some((item) => item.path.includes("/world-bank")), false);
    assert.ok(task.traceEvents.some((event) =>
      event.stepId === "public-search" && event.agentId === "data-scout"),
    "Explicit technical research must remain a separate Data Scout stage in the same task.");
  } else {
    assert.deepEqual(calls, [],
      "Ordinary code-generation requests must not trigger public research automatically.");
    assert.deepEqual(task.evidenceMemoryIds, [],
      "A local code-generation request must not create unsupported source evidence.");
  }
  return { responseText, task, calls };
}

async function submitGeneralConversation(page, prompt) {
  const priorFinanceRequests = financeRequests.length;
  const priorConnectorRequests = connectorRequests.length;
  await page.getByRole("button", { name: "+ New chat", exact: true }).click();
  const composer = page.getByRole("textbox", { name: "Message Entity Core" });
  await composer.waitFor({ state: "visible" });
  await composer.fill(prompt);
  await page.getByRole("button", { name: "Send ↑", exact: true }).click();

  const answer = page.locator(".entity-chat-message.is-assistant")
    .filter({ hasText: "I have your request, but a generative model is not loaded." }).last();
  await answer.waitFor({ state: "visible" });
  const responseText = await answer.innerText();
  assert.match(responseText, /I have not invented an answer/);
  assert.match(responseText, /Use the local model control above/);

  const task = await latestConnectorTask(page, "general.conversation-assistance", prompt);
  assert.ok(task, "The general conversation must remain linked to its originating Entity Core task.");
  assert.equal(task.status, "waiting-for-input",
    "Without an explicitly loaded local model, general conversation waits instead of fabricating a response.");
  assert.match(String(task.summary ?? ""), /Waiting for the user to load the shared local model/);
  assert.deepEqual(task.evidenceMemoryIds, [],
    "An ordinary conversational prompt must not invent retrieved-source evidence.");
  assert.ok(task.traceEvents.some((event) =>
    event.eventType === "step_started"
      && event.agentId === "commander"
      && event.toolId === "entity-core-general-assistance"),
  "The originating task trace must identify the dedicated Commander executor.");
  assert.ok(task.traceEvents.some((event) =>
    event.stepId === "model-synthesis" && event.toolId === "model-centre"),
  "The model-synthesis stage must be recorded in the task trace.");
  assert.match(String(task.summary ?? ""), /Waiting for the user to load the shared local model/);
  assert.equal(financeRequests.length, priorFinanceRequests,
    "General conversation must not call public research, World Bank or instrument endpoints.");
  assert.equal(connectorRequests.length, priorConnectorRequests,
    "General conversation must not call GitHub or Render connectors.");
  return { responseText, task };
}

async function submitFinanceChat(page, prompt) {
  const priorRequestCount = financeRequests.length;
  await page.getByRole("button", { name: "+ New chat", exact: true }).click();
  const composer = page.getByRole("textbox", { name: "Message Entity Core" });
  await composer.waitFor({ state: "visible" });
  await composer.fill(prompt);
  await page.getByRole("button", { name: "Send ↑", exact: true }).click();

  const answer = page.locator(".entity-chat-message.is-assistant")
    .filter({ hasText: "Finance & News research report" }).last();
  await answer.waitFor({ state: "visible" });
  const responseText = await answer.innerText();
  assert.match(responseText, /Finance & News research report/);
  assert.match(responseText, /No trade, broker order or external financial transaction was performed/);
  assert.match(responseText, /2024/);
  assert.doesNotMatch(responseText, /load a local model|generative model is not loaded/i,
    "Finance & News deterministic reporting must not be blocked by local model readiness.");

  const task = await waitForConnectorTaskTerminal(page, "finance-news.direct-research", prompt);
  assert.ok(task, "Finance & News must retain the original Entity Core task.");
  assert.equal(task.status, "completed", "The dedicated Finance & News handler must complete its deterministic report.");
  assert.equal(task.childTasks.length, 2,
    "The Finance & News Commander task must own two distinct specialist child tasks.");
  assert.deepEqual(task.childTasks.map((item) => item.agentId).sort(), ["data-scout", "risk-auditor"]);
  assert.ok(task.childTasks.every((item) => item.parentTaskId === task.taskId && item.status === "completed"),
    "Both specialist child tasks must complete under the one Commander parent.");
  assert.notEqual(task.childTasks[0].taskId, task.childTasks[1].taskId);
  assert.ok(task.evidenceMemoryIds.length >= 2, "Public and structured macro sources must be linked to the mission task tree.");
  assert.ok(task.evidenceItems.some((item) => item.sourceUrl.includes("api.worldbank.org/v2/country/IND/")),
    "The task evidence ledger must retain the India World Bank source URL.");
  assert.ok(task.evidenceItems.some((item) => item.sourceUrl.includes("api.worldbank.org/v2/country/USA/")),
    "The task evidence ledger must retain the United States World Bank source URL.");
  assert.ok(task.evidenceItems.every((item) => /Search retrieved: \d{4}-\d{2}-\d{2}T/.test(item.content)),
    "Every persisted source must retain a retrieval timestamp.");
  assert.ok(task.traceEvents.some((event) =>
    event.eventType === "step_started" && event.agentId === "data-scout"
      && event.toolId === "entity-core-finance-news"),
  "The originating task trace must identify the dedicated Finance & News Data Scout executor.");
  const riskReviewEventIndex = task.traceEvents.findIndex((event) =>
    event.stepId === "commander-report-risk-review"
      && event.agentId === "risk-auditor");
  const publishEventIndex = task.traceEvents.findIndex((event) =>
    event.stepId === "finance-report-published"
      && event.agentId === "commander"
      && event.toolId === "finance-report-publisher"
      && event.summary.includes("after the exact Risk Auditor verification was persisted"));
  assert.ok(riskReviewEventIndex >= 0,
    "The originating task trace must record the post-synthesis Risk Auditor review.");
  assert.ok(publishEventIndex > riskReviewEventIndex,
    "Commander must publish the Finance & News report only after the exact Risk Auditor review.");

  const commanderReview = task.verificationRecords.find((item) =>
    item.reviewScope === "commander-output-integrity");
  assert.ok(commanderReview, "The task must persist an independent Risk Auditor review of the exact Commander report.");
  assert.equal(commanderReview.executionRunId, task.executionRunId);
  assert.equal(commanderReview.accountId, task.canonicalAccountId);
  assert.equal(commanderReview.reviewerAgentId, "risk-auditor");
  assert.equal(commanderReview.reviewedAgentId, "commander");
  assert.equal(commanderReview.reviewedStepId, "synthesize-finance-report");
  assert.equal(commanderReview.reviewerStepId, "audit-finance-report");
  assert.equal(commanderReview.verificationStatus, "passed");
  assert.equal(commanderReview.claimsIndependentlyVerified, false);
  assert.equal(commanderReview.reviewChecks.length, 6);
  assert.ok(commanderReview.reviewChecks.every((check) => check.status === "passed"));
  assert.ok(commanderReview.reviewChecks.some((check) =>
    check.checkId === "ux_review_bound_to_exact_report" && check.status === "passed"),
  "The final Risk Auditor review must verify UX Intelligence checked the exact Commander report hash.");
  for (const receipt of [
    commanderReview.reviewedToolInvocationId,
    commanderReview.reviewedToolOutputHash,
    commanderReview.reviewerToolInvocationId,
    commanderReview.reviewerToolOutputHash,
    commanderReview.reviewedOutputHash,
    commanderReview.reviewOutputHash,
  ]) assert.equal(typeof receipt, "string", "The persisted Risk review must retain exact invocation and output receipts.");
  assert.match(commanderReview.reviewedToolOutputHash, /^sha256:[a-f0-9]{64}$/);
  assert.match(commanderReview.reviewerToolOutputHash, /^sha256:[a-f0-9]{64}$/);
  assert.match(commanderReview.reviewedOutputHash, /^sha256:[a-f0-9]{64}$/);
  assert.match(commanderReview.reviewOutputHash, /^sha256:[a-f0-9]{64}$/);

  const calls = financeRequests.slice(priorRequestCount);
  assert.ok(calls.some((item) => item.path === "/api/v1/research/search" && item.method === "POST"));
    assert.equal(calls.some((item) => item.path === "/api/v1/research/search" && item.queryInUrl), false);
  assert.ok(calls.some((item) => item.path === "/api/v1/research/page" && item.method === "POST"));
  assert.ok(calls.some((item) => item.path === "/api/v1/research/world-bank" && item.method === "POST"));
  assert.equal(calls.some((item) => item.path === "/api/v1/research/world-bank" && item.queryInUrl), false);
  assert.equal(calls.some((item) => item.path === "/api/v1/intelligence/search"), false,
    "A macro-only task must not be misrouted to instrument lookup.");
  return { responseText, task, calls };
}

async function submitPublicResearchChat(page, prompt) {
  const priorResearchCalls = financeRequests.length;
  const priorConnectorCalls = connectorRequests.length;
  await page.getByRole("button", { name: "+ New chat", exact: true }).click();
  const composer = page.getByRole("textbox", { name: "Message Entity Core" });
  await composer.fill(prompt);
  await page.getByRole("button", { name: "Send ↑", exact: true }).click();

  const answer = page.locator(".entity-chat-message.is-assistant")
    .filter({ hasText: /Retrieval-only summary/ }).last();
  try {
    await answer.waitFor({ state: "visible", timeout: 30000 });
  } catch (error) {
    const assistantMessages = await page.locator(".entity-chat-message.is-assistant").allInnerTexts().catch(() => []);
    const userMessages = await page.locator(".entity-chat-message.is-user").allInnerTexts().catch(() => []);
    console.error("Public research chat did not publish its retrieval-only answer in the originating transcript.", JSON.stringify({
      assistantMessages,
      userMessages,
      unexpectedDataRequests: [...unexpectedDataRequests],
      recentDataRequests: dataRequests.slice(-40),
      unexpectedAuthRequests: [...unexpectedAuthRequests],
    }));
    throw error;
  }
  const responseText = await answer.innerText();
  assert.match(responseText, /not a model-generated factual synthesis/);
  assert.match(responseText, /Source claims remain unverified/);
  assert.match(responseText, /Fixture public research source/);
  assert.match(responseText, /Search results retrieved: 2026-12-05T10:45:00.000Z/);
  assert.match(responseText, /Original page retrieved: 2026-12-05T10:46:00.000Z/);

  const task = await latestConnectorTask(page, "general.public-web-research", prompt);
  assert.ok(task, "Public research must preserve the original Entity Core task.");
  assert.equal(task.status, "completed",
    "Public research must publish its Risk-reviewed retrieval-only report without waiting for the local model.");
  assert.ok(task.evidenceMemoryIds.length >= 1);
  assert.ok(task.evidenceItems.some((item) =>
    item.sourceUrl === "https://research.example.test/fixture-public-source"
      && /Search retrieved: 2026-12-05T10:45:00.000Z/.test(item.content)),
  "The original public URL and retrieval timestamp must be linked to the task evidence ledger.");
  assert.ok(task.traceEvents.some((event) =>
    event.eventType === "step_started"
      && event.agentId === "data-scout"
      && event.toolId === "entity-core-public-research"),
  "The original task must identify the dedicated public-research Data Scout executor.");
  assert.ok(task.traceEvents.some((event) => event.stepId === "public-search" && event.toolId === "public-search"));
  assert.ok(task.traceEvents.some((event) => event.stepId === "evidence-ledger" && event.toolId === "entity-evidence-ledger"));
  assert.ok(task.traceEvents.some((event) =>
    event.stepId === "retrieval-summary"
      && event.agentId === "commander"
      && /public-research-synthesis/.test(String(event.toolId))),
  "Commander must record the deterministic retrieval summary rather than a model invocation.");
  const calls = financeRequests.slice(priorResearchCalls);
  assert.ok(calls.some((item) => item.path === "/api/v1/research/search" && item.method === "POST"));
    assert.equal(calls.some((item) => item.path === "/api/v1/research/search" && item.queryInUrl), false);
  assert.ok(calls.some((item) => item.path === "/api/v1/research/page" && item.method === "POST"));
  assert.equal(calls.some((item) => item.path.includes("/world-bank")), false);
  assert.equal(connectorRequests.length, priorConnectorCalls,
    "Public research must not call account connectors.");
  return { responseText, task, calls };
}

async function submitLocalDocumentChat(page, prompt) {
  const privateMarker = "PRIVATE_LOCAL_DOCUMENT_CONTENT_SHOULD_NOT_BE_PERSISTED_165";
  const priorResearchCalls = financeRequests.length;
  const priorConnectorCalls = connectorRequests.length;
  const priorFileUploads = localFileUploadRequests.length;
  await page.getByRole("button", { name: "+ New chat", exact: true }).click();
  const fileInput = page.locator(".entity-chat-file-input");
  await fileInput.setInputFiles({
    name: "local-research-notes.txt",
    mimeType: "text/plain",
    buffer: Buffer.from(
      privateMarker + "\nThe project notes describe a primary action, a loading state, retry instructions and a privacy retention notice.",
      "utf8",
    ),
  });
  await page.getByText("local-research-notes.txt", { exact: true }).waitFor({ state: "visible" });
  assert.match(await page.locator(".entity-chat-pending-files").innerText(), /read in this browser/i);
  const composer = page.getByRole("textbox", { name: "Message Entity Core" });
  await composer.fill(prompt);
  await page.getByRole("button", { name: "Send ↑", exact: true }).click();

  const answer = page.locator(".entity-chat-message.is-assistant")
    .filter({ hasText: "I have your request, but a generative model is not loaded." }).last();
  await answer.waitFor({ state: "visible" });
  const responseText = await answer.innerText();
  assert.match(responseText, /I have not invented an answer/);
  assert.match(responseText, /Data Scout validated 1 supplied file\(s\) locally/);
  assert.match(responseText, /contents remain in this browser session/);
  assert.doesNotMatch(responseText, new RegExp(privateMarker));

  const task = await latestConnectorTask(page, "general.local-document-analysis", prompt, privateMarker);
  assert.ok(task, "Local document analysis must remain linked to the originating Entity Core task.");
  assert.equal(task.status, "waiting-for-input");
  assert.match(String(task.summary ?? ""), /Waiting for the user to load the shared local model/);
  assert.equal(task.evidenceMemoryIds.length, 0,
    "Local document text must not be copied into the public-source evidence ledger.");
  assert.equal(task.entityStateContainsForbiddenText, false,
    "Durable Entity Core state must not contain the private text extracted from a local attachment.");
  assert.ok(task.traceEvents.some((event) =>
    event.eventType === "step_started"
      && event.agentId === "data-scout"
      && event.toolId === "entity-core-local-documents"),
  "The original task must identify the dedicated local-document Data Scout executor.");
  assert.ok(task.traceEvents.some((event) => event.stepId === "local-document-analysis"
    && event.toolId === "entity-core-local-documents"),
  "The completed browser-local file validation must be present in the originating task trace.");
  assert.ok(task.traceEvents.some((event) => event.stepId === "model-synthesis" && event.toolId === "model-centre"));
  assert.equal(financeRequests.length, priorResearchCalls,
    "Local-document analysis must not silently initiate public research.");
  assert.equal(connectorRequests.length, priorConnectorCalls,
    "Local-document analysis must not call GitHub or Render.");
  assert.equal(localFileUploadRequests.length, priorFileUploads,
    "Selected local files must not be sent to an upload, file or attachment endpoint.");
  return { responseText, task };
}

async function submitUxReviewConversation(page, initialPrompt, observations) {
  const priorResearchCalls = financeRequests.length;
  const priorConnectorCalls = connectorRequests.length;
  await page.getByRole("button", { name: "+ New chat", exact: true }).click();
  const composer = page.getByRole("textbox", { name: "Message Entity Core" });
  await composer.fill(initialPrompt);
  await page.getByRole("button", { name: "Send ↑", exact: true }).click();

  const waiting = page.locator(".entity-chat-message.is-assistant")
    .filter({ hasText: "Please provide at least 60 characters of first-party product-flow or interface observations" }).last();
  await waiting.waitFor({ state: "visible" });
  const firstTask = await latestConnectorTask(page, "general.first-party-experience-review", initialPrompt);
  assert.ok(firstTask);
  assert.equal(firstTask.status, "waiting-for-input");
  assert.ok(firstTask.traceEvents.some((event) => event.stepId === "ux-review"
    && event.toolId === "first-party-experience-review"),
  "The short-observation UX wait state must be saved before asking for more evidence.");

  // A second user turn in the same conversation must resume the existing UX task,
  // not create a duplicate task or switch to ordinary conversation.
  await composer.fill(observations);
  await page.getByRole("button", { name: "Send ↑", exact: true }).click();
  const report = page.locator(".entity-chat-message.is-assistant")
    .filter({ hasText: "First-party experience review" }).last();
  try {
    await report.waitFor({ state: "visible" });
  } catch (error) {
    const diagnosticTask = await latestConnectorTask(page, "general.first-party-experience-review", initialPrompt);
    const assistantMessages = await page.locator(".entity-chat-message.is-assistant").allInnerTexts();
    const executionTrace = await page.locator('[aria-label="Task execution trace"]').allInnerTexts();
    console.error("UX follow-up diagnostic:", JSON.stringify({
      task: diagnosticTask,
      assistantMessages: assistantMessages.slice(-8),
      executionTrace: executionTrace.slice(-8),
    }, null, 2));
    throw error;
  }
  const reportText = await report.innerText();
  assert.match(reportText, /Task clarity and next action: mentioned/);
  assert.match(reportText, /Accessibility and input support: mentioned/);
  assert.match(reportText, /Mobile and responsive layout: mentioned/);
  assert.match(reportText, /Errors, loading and empty states: mentioned/);
  assert.match(reportText, /Privacy, permission and consent: mentioned/);
  assert.match(reportText, /Evidence, uncertainty and risk disclosure: mentioned/);
  assert.match(reportText, /did not inspect the live website/);

  const completed = await latestConnectorTask(page, "general.first-party-experience-review", initialPrompt);
  assert.ok(completed);
  assert.equal(completed.taskId, firstTask.taskId,
    "UX follow-up input must resume the same task identity in the same conversation.");
  assert.equal(completed.status, "completed");
  assert.ok(completed.traceEvents.some((event) =>
    event.eventType === "step_started"
      && event.agentId === "ux-intelligence"
      && event.toolId === "entity-core-ux-review"),
  "The task trace must identify UX Intelligence as the executing agent.");
  assert.ok(completed.traceEvents.some((event) => event.stepId === "ux-review"
    && event.agentId === "ux-intelligence"
    && event.toolId === "first-party-experience-review"));
  assert.ok(completed.traceSummaries.some((summary) =>
    summary.includes("UX Intelligence prepared the six-dimension observation index")
    && summary.includes("Risk Auditor verification is required before task completion")));
  assert.equal(financeRequests.length, priorResearchCalls,
    "The deterministic UX review must not trigger public research.");
  assert.equal(connectorRequests.length, priorConnectorCalls,
    "The UX review must not access GitHub or Render.");
  return { reportText, task: completed };
}

async function submitTaskHistoryChat(page, prompt, expectedPriorText) {
  const priorResearchCalls = financeRequests.length;
  const priorConnectorCalls = connectorRequests.length;
  await page.getByRole("button", { name: "+ New chat", exact: true }).click();
  const composer = page.getByRole("textbox", { name: "Message Entity Core" });
  await composer.fill(prompt);
  await page.getByRole("button", { name: "Send ↑", exact: true }).click();

  const report = page.locator(".entity-chat-message.is-assistant")
    .filter({ hasText: "Recent Entity Core activity" }).last();
  await report.waitFor({ state: "visible" });
  const reportText = await report.innerText();
  assert.match(reportText, /This view uses local task records only/);
  assert.ok(reportText.includes(expectedPriorText),
    "Task history should include the earlier task in this browser profile.");

  const task = await latestConnectorTask(page, "general.local-evidence-memory", prompt);
  assert.ok(task);
  assert.equal(task.status, "completed");
  assert.ok(task.traceEvents.some((event) =>
    event.eventType === "step_started"
      && event.agentId === "commander"
      && event.toolId === "entity-core-task-history"),
  "The task-history task must identify the dedicated Commander executor.");
  assert.ok(task.traceEvents.some((event) => event.stepId === "task-history"
    && event.toolId === "entity-task-ledger"));
  assert.ok(task.traceSummaries.includes("Task history report is ready for the originating conversation."));
  assert.equal(financeRequests.length, priorResearchCalls);
  assert.equal(connectorRequests.length, priorConnectorCalls);
  return { reportText, task };
}

async function submitCombinedProviderClarification(page, prompt) {
  const priorConnectorCalls = connectorRequests.length;
  const priorResearchCalls = financeRequests.length;
  await page.getByRole("button", { name: "+ New chat", exact: true }).click();
  const composer = page.getByRole("textbox", { name: "Message Entity Core" });
  await composer.fill(prompt);
  await page.getByRole("button", { name: "Send ↑", exact: true }).click();

  const answer = page.locator(".entity-chat-message.is-assistant")
    .filter({ hasText: "Please inspect GitHub or Render in separate messages" }).last();
  await answer.waitFor({ state: "visible" });
  const responseText = await answer.innerText();
  const task = await latestConnectorTask(page, "general.connected-app-review", prompt);
  assert.ok(task);
  assert.equal(task.status, "waiting-for-input");
  assert.match(String(task.summary ?? ""), /Please inspect GitHub or Render in separate messages/);
  assert.ok(task.traceEvents.some((event) => event.stepId === "selected-connector-read"
    && event.toolId === "entity-core-connected-app-review"),
  "The combined-provider branch must remain a clarification, not claim a completed cross-provider read.");
  assert.equal(connectorRequests.length, priorConnectorCalls,
    "Combined-provider clarification must not issue partial connector requests.");
  assert.equal(financeRequests.length, priorResearchCalls);
  return { responseText, task };
}

async function submitConnectorChat(page, {
  prompt,
  expectedText,
  capabilityId,
  scenario = null,
  authenticated = true,
  expectEvidenceSuccess = false,
}) {
  connectorScenario = scenario;
  const priorRequestCount = connectorRequests.length;
  await page.getByRole("button", { name: "+ New chat", exact: true }).click();
  const composer = page.getByRole("textbox", { name: "Message Entity Core" });
  await composer.waitFor({ state: "visible" });
  await composer.fill(prompt);
  await page.getByRole("button", { name: "Send ↑", exact: true }).click();

  const answer = page.locator(".entity-chat-message.is-assistant").filter({ hasText: expectedText }).last();
  await answer.waitFor({ state: "visible" });
  const responseText = await answer.innerText();
  assert.doesNotMatch(responseText, new RegExp(connectorPrivateMarker),
    "Provider error response bodies must never be disclosed in the chat.");

  const task = await latestConnectorTask(page, capabilityId, prompt);
  assert.ok(task, "The connector request must remain linked to the originating task.");
  assert.equal(task.status, "waiting-for-input",
    "Connector chat stays waiting while no local generative model is loaded.");
  if (expectEvidenceSuccess) {
    assert.match(String(task.summary ?? ""), /Waiting for the user to load the shared local model/,
      "Successful evidence retrieval must remain distinct from the later model-unavailable disposition.");
    assert.ok(task.evidenceMemoryIds.length > 0,
      "Selected GitHub/Render sources must be linked to the original task evidence ledger.");
    assert.ok(task.evidenceItems.length > 0,
      "Task evidence IDs must resolve to persisted source-memory records.");
    assert.ok(task.evidenceItems.every((item) =>
      typeof item.sourceUrl === "string" && item.sourceUrl.startsWith("https://")
        && /Search retrieved: \d{4}-\d{2}-\d{2}T/.test(item.content)),
    "Persisted connector evidence must retain its HTTPS source URL and retrieval timestamp.");
    assert.ok(task.traceEvents.some((event) =>
      event.summary === "Data Scout returned the selected GitHub repository read-only context and recorded only its bounded digest and safe source links."
        || event.summary === "Data Scout returned the selected Render service read-only context and recorded only its bounded digest and safe source links."),
    "A completed provider read must be visible as successful in the task trace.");
    assert.ok(task.traceEvents.some((event) =>
      event.eventType === "step_started"
        && event.agentId === "data-scout"
        && event.toolId === (capabilityId === "general.github-readonly"
          ? "entity-core-github-readonly" : "entity-core-render-readonly")),
    "The original task trace must identify the provider-specific Data Scout executor.");
  } else {
    assert.ok(String(task.summary ?? "").includes(expectedText),
      "The task ledger must retain the same connector blocker shown in the chat.");
    assert.equal(task.traceSummaries.includes("Data Scout returned the selected GitHub repository read-only context and recorded only its bounded digest and safe source links."), false,
      "A denied or unselected connector read must never be logged as successful evidence retrieval.");
    assert.equal(task.traceSummaries.includes("Data Scout returned the selected Render service read-only context and recorded only its bounded digest and safe source links."), false,
      "A denied or unselected connector read must never be logged as successful evidence retrieval.");
    assert.ok(task.traceSummaries.some((summary) =>
      summary === "The connector read did not complete; it is waiting for the account, permission, selected resource or provider recovery described in the chat."),
    "The task trace must preserve the actual connector blocker as a waiting event.");
  }

  const calls = connectorRequests.slice(priorRequestCount);
  if (!authenticated) {
    assert.deepEqual(calls, [], "Unauthenticated chat requests must not call connector endpoints.");
  } else {
    assert.ok(calls.length >= 2, "Authenticated connector requests must check status and the selected-resource listing.");
    assert.ok(calls.every((item) => item.method === "GET"), "Every connector request must remain GET-only.");
    assert.ok(calls.every((item) => item.authorization === "Bearer mock-jwt-" + currentUser.id),
      "Every connector request must carry the active account's token.");
    assert.ok(calls.every((item) => !/secrets|environment|deploy|restart|rollback|config/i.test(item.path)),
      "Connector chat must not access secrets, deployments or configuration endpoints.");
  }
  return { responseText, calls, task };
}

const browser = await chromium.launch({ headless: true });
try {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 900 },
  });
  await context.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (url.origin === appOrigin && (url.pathname === authPath || url.pathname.startsWith(authPath + "/"))) {
      await handleAuth(route);
      return;
    }
    if (url.origin === appOrigin && url.pathname.startsWith(dataApiPath + "/")) {
      await handleDataApi(route);
      return;
    }
    if (url.origin === appOrigin && (
      url.pathname === "/api/v1/research/search"
      || url.pathname === "/api/v1/research/page"
      || url.pathname === "/api/v1/research/world-bank"
      || url.pathname === "/api/v1/intelligence/search"
    )) {
      await handleFinanceResearch(route);
      return;
    }
    if (url.origin === appOrigin && url.pathname.startsWith("/api/v1/connectors/")) {
      await handleConnector(route);
      return;
    }
    if (url.origin === appOrigin) {
      await route.continue();
      return;
    }
    unexpectedExternalRequests.push(url.origin + url.pathname);
    await route.abort("blockedbyclient");
  });

  const page = await context.newPage();
  page.on("pageerror", (error) => pageErrors.push(error.message));
  page.on("console", (message) => {
    if (message.text().includes("[darkfinmo-auth-e2e-debug]")) authDebugMessages.push(message.text());
  });
  const browserTraffic = [];
  page.on("request", (request) => {
    const requestUrl = new URL(request.url());
    if (requestUrl.origin === appOrigin
      && /^\/api\/v1\/(?:uploads?|attachments|files)(?:\/|$)/i.test(requestUrl.pathname)) {
      localFileUploadRequests.push({ method: request.method(), path: requestUrl.pathname });
    }
    if (requestUrl.origin !== appOrigin) {
      browserTraffic.push({ kind: "request", method: request.method(), url: request.url() });
    }
  });
  page.on("response", (response) => {
    if (new URL(response.url()).origin !== appOrigin) {
      browserTraffic.push({ kind: "response", status: response.status(), url: response.url() });
    }
  });
  page.on("requestfailed", (request) => {
    if (new URL(request.url()).origin !== appOrigin) {
      browserTraffic.push({ kind: "requestfailed", error: request.failure()?.errorText, url: request.url() });
    }
  });
  await page.goto(appUrl, { waitUntil: "domcontentloaded" });
  await page.waitForLoadState("networkidle");
  await page.locator("#accountButton").waitFor();
  await page.locator(".entity-chat").waitFor({ state: "visible" });
  await submitConnectorChat(page, {
    prompt: "Inspect my GitHub repository",
    expectedText: "Sign in to DarkFinMo before using a private GitHub or Render connection.",
    capabilityId: "general.github-readonly",
    authenticated: false,
  });

  await submitGeneralConversation(page, "Explain how photosynthesis works in simple terms.");

  await submitCodingConversation(
    page,
    "Generate a Python function that validates an email address and include focused unit tests.",
  );
  await submitCodingConversation(
    page,
    "Fix this TypeScript function using the latest official TypeScript documentation.",
    { expectResearch: true },
  );

  // Account A: sign-up, profile creation, and account-owned watchlist save.
  await page.locator("#accountButton").click();
  await page.locator("#accountPopover .accountTextButton").click();
  await page.locator("#accountName").fill("Researcher One");
  await page.locator("#accountEmail").fill("researcher-one@example.test");
  await page.locator("#accountPassword").fill("Researcher-One-123!");
  await page.locator("#accountForm button[type=submit]").click();
  try {
    await Promise.race([
      page.getByText("Account created and private profile saved.", { exact: true }).waitFor({ timeout: 10000 }),
      page.locator(".accountError").waitFor({ timeout: 10000 }),
    ]);
  } catch {
    // The detailed diagnostic below captures request paths, response status and UI state.
  }
  if (!(await page.getByText("Account created and private profile saved.", { exact: true }).count())) {
    const diagnostic = {
      accountError: await page.locator(".accountError").allTextContents(),
      accountStatus: await page.locator(".accountStatus").allTextContents(),
      authRequests,
      dataRequests,
      unexpectedAuthRequests,
      unexpectedDataRequests,
      tokenProblems,
      browserTraffic,
      unexpectedExternalRequests,
      authDebugMessages,
      pageErrors,
    };
    throw new Error("Mocked sign-up did not reach a confirmed account/profile state: " + JSON.stringify(diagnostic));
  }
  await page.getByText("Private profile: Researcher One", { exact: true }).waitFor();

  // Sign-up above provides a disposable mocked account session. Close the
  // account popover before testing selected-resource connector prompts.
  await page.locator("#accountButton").click();

  await submitPublicResearchChat(
    page,
    "Research current guidance for accessible keyboard navigation and cite the source URLs.",
  );

  await submitLocalDocumentChat(
    page,
    "Analyze the attached local document and summarize its key points.",
  );

  await submitUxReviewConversation(
    page,
    "Review the UX",
    "The primary action button has a clear label and visible keyboard focus with sufficient contrast. On mobile the viewport fits without horizontal scrolling. During loading a progress message appears, and errors provide a retry button. The account consent panel explains privacy and retention. The risk view displays source timestamps and uncertainty warnings.",
  );

  await submitTaskHistoryChat(
    page,
    "Show my recent task activity",
    "Analyze the attached local document and summarize its key points.",
  );

  await submitCombinedProviderClarification(
    page,
    "Compare my GitHub repository and Render service diagnostics.",
  );

  const githubNoSelection = await submitConnectorChat(page, {
    prompt: "Inspect my GitHub repository",
    expectedText: "No GitHub repositories are selected",
    capabilityId: "general.github-readonly",
    scenario: {
      provider: "github",
      repositories: [{ id: 11, fullName: "fixture/available" }],
      selectedRepositories: [],
    },
  });
  assert.equal(githubNoSelection.calls.some((item) => item.path.includes("/metadata")), false,
    "An unselected GitHub connection must not resolve repository metadata.");

  const githubUnselected = await submitConnectorChat(page, {
    prompt: "Inspect GitHub repository fixture/private-target",
    expectedText: "not selected for DarkFinMo",
    capabilityId: "general.github-readonly",
    scenario: {
      provider: "github",
      repositories: [
        { id: 11, fullName: "fixture/selected" },
        { id: 12, fullName: "fixture/private-target" },
      ],
      selectedRepositories: [{ id: 11, fullName: "fixture/selected" }],
    },
  });
  assert.equal(githubUnselected.calls.some((item) => item.path.endsWith("/12/metadata")), false,
    "A named but unselected GitHub repository must never be substituted or opened.");

  const githubUnknownTarget = await submitConnectorChat(page, {
    prompt: "Inspect GitHub repository fixture/not-connected",
    expectedText: "not available in the connected account",
    capabilityId: "general.github-readonly",
    scenario: {
      provider: "github",
      repositories: [{ id: 11, fullName: "fixture/selected" }],
      selectedRepositories: [{ id: 11, fullName: "fixture/selected" }],
    },
  });
  assert.equal(githubUnknownTarget.calls.some((item) => item.path.endsWith("/11/metadata")), false,
    "An unavailable explicit GitHub repository must not fall back to the sole selected repository.");

  for (const [label, statusCode, expectedText] of [
    ["forbidden", 403, "not authorized for this account"],
    ["missing", 404, "not found or is no longer shared"],
  ]) {
    const outcome = await submitConnectorChat(page, {
      prompt: "Inspect GitHub repository fixture/" + label,
      expectedText,
      capabilityId: "general.github-readonly",
      scenario: {
        provider: "github",
        repositories: [{ id: statusCode, fullName: "fixture/" + label }],
        selectedRepositories: [{ id: statusCode, fullName: "fixture/" + label }],
        metadataStatus: statusCode,
      },
    });
    assert.ok(outcome.calls.some((item) => item.path.endsWith("/" + statusCode + "/metadata")),
      "The selected GitHub resource must be checked and the provider's permission/not-found result surfaced.");
  }

  const renderNoSelection = await submitConnectorChat(page, {
    prompt: "Inspect my Render service",
    expectedText: "No Render services are selected",
    capabilityId: "general.render-readonly",
    scenario: {
      provider: "render",
      services: [{ id: "srv-available", name: "available-service" }],
      selectedServiceIds: [],
    },
  });
  assert.equal(renderNoSelection.calls.some((item) => item.path.includes("/metadata")), false,
    "An unselected Render connection must not resolve service metadata.");

  const renderUnselected = await submitConnectorChat(page, {
    prompt: "Inspect Render private-worker logs",
    expectedText: "not selected for DarkFinMo",
    capabilityId: "general.render-readonly",
    scenario: {
      provider: "render",
      services: [
        { id: "srv-selected", name: "selected-web" },
        { id: "srv-private", name: "private-worker" },
      ],
      selectedServiceIds: ["srv-selected"],
    },
  });
  assert.equal(renderUnselected.calls.some((item) => item.path.includes("/srv-private/metadata")), false,
    "A named but unselected Render service must never be substituted or opened.");

  const renderUnknownTarget = await submitConnectorChat(page, {
    prompt: "Inspect Render logs for service missing-worker",
    expectedText: "not available in the connected workspace",
    capabilityId: "general.render-readonly",
    scenario: {
      provider: "render",
      services: [{ id: "srv-selected", name: "selected-web" }],
      selectedServiceIds: ["srv-selected"],
    },
  });
  assert.equal(renderUnknownTarget.calls.some((item) => item.path.includes("/metadata")), false,
    "An unavailable explicit Render service must not fall back to the sole selected service.");

  for (const [label, statusCode, expectedText] of [
    ["forbidden-service", 403, "not authorized for this account"],
    ["missing-service", 404, "not found or is no longer shared"],
  ]) {
    const outcome = await submitConnectorChat(page, {
      prompt: "Inspect Render " + label + " logs",
      expectedText,
      capabilityId: "general.render-readonly",
      scenario: {
        provider: "render",
        services: [{ id: "srv-" + label, name: label }],
        selectedServiceIds: ["srv-" + label],
        metadataStatus: statusCode,
      },
    });
    assert.ok(outcome.calls.some((item) => item.path.endsWith("/metadata")),
      "The selected Render service must be checked and permission/not-found errors surfaced.");
  }
  const githubSuccess = await submitConnectorChat(page, {
    prompt: "Inspect GitHub repository fixture/success",
    expectedText: "I have your request, but a generative model is not loaded.",
    capabilityId: "general.github-readonly",
    scenario: {
      provider: "github",
      repositories: [{ id: 31, fullName: "fixture/success" }],
      selectedRepositories: [{ id: 31, fullName: "fixture/success" }],
    },
    expectEvidenceSuccess: true,
  });
  assert.ok(githubSuccess.calls.some((item) => item.path.endsWith("/31/branches")),
    "The dedicated GitHub handler must read the selected repository's branches.");
  assert.ok(githubSuccess.calls.some((item) => item.path.endsWith("/31/pulls")),
    "The dedicated GitHub handler must read the selected repository's open pull requests.");

  const renderSuccess = await submitConnectorChat(page, {
    prompt: "Inspect Render fixture-web logs",
    expectedText: "I have your request, but a generative model is not loaded.",
    capabilityId: "general.render-readonly",
    scenario: {
      provider: "render",
      services: [{ id: "srv-fixture-web", name: "fixture-web" }],
      selectedServiceIds: ["srv-fixture-web"],
    },
    expectEvidenceSuccess: true,
  });
  assert.ok(renderSuccess.calls.some((item) => item.path.endsWith("/srv-fixture-web/metadata")),
    "The dedicated Render handler must read selected service metadata.");
  assert.ok(renderSuccess.calls.some((item) => item.path.endsWith("/srv-fixture-web/logs")),
    "The dedicated Render handler must read selected service logs.");

  const financeMacro = await submitFinanceChat(
    page,
    "Compare GDP growth and inflation across India and the United States",
  );
  assert.match(financeMacro.responseText, /World Bank/);
  assert.match(financeMacro.responseText, /Fixture macroeconomic briefing/);
  assert.ok(financeMacro.responseText.includes("https://api.worldbank.org/v2/country/IND/indicator/NY.GDP.MKTP.KD.ZG"));
  assert.ok(financeMacro.responseText.includes("https://api.worldbank.org/v2/country/USA/indicator/NY.GDP.MKTP.KD.ZG"));

  assert.ok(connectorRequests.length > 0, "The authenticated connector scenarios must exercise the chat connector adapter.");
  assert.deepEqual(connectorRequests.filter((item) => item.method !== "GET"), [],
    "The chat connector browser suite must never issue writes.");
  assert.deepEqual(tokenProblems, [], "Connector requests must use the active mock account's JWT.");
  assert.deepEqual(unexpectedExternalRequests, [], "No real GitHub, Render or other external provider may be contacted.");

  // Restore the account popover expected by the existing private-export flow.
  await page.locator("#accountButton").click();
  await page.getByRole("button", { name: "More tools", exact: true }).click();
  await page.getByRole("button", { name: "Account Watchlist", exact: true }).click();
  await page.locator("#page-portfolio").waitFor({ state: "visible" });
  await page.getByRole("button", { name: "Load account list", exact: true }).click();
  await page.getByText("Your account watchlist is empty.", { exact: true }).waitFor();
  await page.locator(".account-watchlist-form input").fill("nifty 50");
  await page.getByRole("button", { name: "Add to account", exact: true }).click();
  await page.getByText("NIFTY 50 added to your account watchlist.", { exact: true }).waitFor();
  await page.getByLabel("Private account watchlist").getByText("NIFTY 50", { exact: true }).waitFor();

  // The account export must read every owner-scoped public table with A's JWT and never expose internal owner IDs.
  const [accountADownload] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Download private account data", exact: true }).click(),
  ]);
  assert.match(accountADownload.suggestedFilename(), /^darkfinmo-account-data-\d{4}-\d{2}-\d{2}\.json$/);
  const accountAPath = await accountADownload.path();
  assert.ok(accountAPath, "Account A export must produce a downloadable file.");
  const accountAArchive = JSON.parse(await readFile(accountAPath, "utf8"));
  assert.equal(accountAArchive.format, "darkfinmo-account-data-export");
  assert.equal(accountAArchive.formatVersion, 1);
  assert.equal(Object.keys(accountAArchive.data).length, 15);
  assert.equal(accountAArchive.recordCounts.agent_os_cloud_snapshots, 1);
  assert.equal(accountAArchive.recordCounts.agent_os_job_events, 1);
  assert.equal(accountAArchive.recordCounts.agent_os_job_queue, 1);
  assert.equal(accountAArchive.recordCounts.workspace_records, 1);
  assert.equal(accountAArchive.data.agent_os_cloud_snapshots[0].owner_marker, testUserId(1));
  for (const table of retiredOrderLedgerTables) {
    assert.equal(Object.hasOwn(accountAArchive.data, table), false, table + " must not be included in account exports");
    assert.equal(dataRequests.includes("GET " + table), false, table + " must never be requested by the export");
  }
  assert.equal(accountAArchive.data.agent_os_job_events[0].owner_marker, testUserId(1));
  assert.equal(accountAArchive.data.agent_os_job_queue[0].owner_marker, testUserId(1));
  for (const rows of Object.values(accountAArchive.data)) {
    for (const row of rows) assert.equal(row.user_id, undefined, "Exported rows must omit the internal owner ID.");
  }
  assert.match(accountAArchive.restoreNotice, /imported back/i);
  await page.getByText(/Account data export prepared:/).waitFor();

  // Sign-out must clear the client view and invalidate the mock session.
  await page.locator("#accountPopover").getByRole("button", { name: "Sign out", exact: true }).click();
  await page.getByText("Signed out. Sign in again to load your account watchlist.", { exact: true }).waitFor();
  await page.locator("#accountPopover .accountTextButton").click();

  // A wrong password must be reported clearly; a correct password must sign in.
  await page.locator("#accountEmail").fill("researcher-one@example.test");
  await page.locator("#accountPassword").fill("wrong-password");
  const dataRequestsBeforeBadPassword = dataRequests.length;
  await page.locator("#accountForm button[type=submit]").click();
  await page.locator(".accountError").waitFor({ timeout: 10000 });
  const invalidPasswordMessage = (await page.locator(".accountError").allTextContents()).join(" ");
  assert.match(
    invalidPasswordMessage,
    /Invalid email or password|authentication service could not be reached/i,
    "a rejected password must produce a visible authentication error",
  );
  assert.equal(currentUser, null, "a rejected password must not authenticate account A");
  assert.equal((await page.locator("#accountButton").textContent())?.trim(), "Sign in", "the rejected login must leave the UI signed out");
  assert.equal(dataRequests.length, dataRequestsBeforeBadPassword, "a rejected password must not load or mutate private profile data");
  assert.ok(authRequests.some((request) => request.endsWith("/sign-in/email")), "the sign-in endpoint must be exercised");

  await page.locator("#accountPassword").fill("Researcher-One-123!");
  await page.locator("#accountForm button[type=submit]").click();
  await page.getByText("Signed in; private profile loaded.", { exact: true }).waitFor({ timeout: 10000 });

  // The active mock session and profile must be restored after a full page reload.
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => {
    const button = document.querySelector("#accountButton");
    return Boolean(button && button.textContent.includes("Account · Researcher One"));
  }, { timeout: 10000 });
  await page.locator("#accountButton").click();
  await page.getByText("Private profile: Researcher One", { exact: true }).waitFor();

  // The watchlist remains attached to account A after reload.
  await page.getByRole("button", { name: "More tools", exact: true }).click();
  await page.getByRole("button", { name: "Account Watchlist", exact: true }).click();
  await page.locator("#page-portfolio").waitFor({ state: "visible" });
  await page.getByRole("button", { name: "Load account list", exact: true }).click();
  await page.getByLabel("Private account watchlist").getByText("NIFTY 50", { exact: true }).waitFor();
  await page.locator(".account-watchlist-list").getByRole("button", { name: "Remove NIFTY 50", exact: true }).click();
  await page.getByText("NIFTY 50 removed from your account watchlist.", { exact: true }).waitFor();
  assert.equal((watchlists.get(testUserId(1)) || []).length, 0, "the remove action should update account A's saved list");
  await page.locator(".account-watchlist-form input").fill("NIFTY 50");
  await page.getByRole("button", { name: "Add to account", exact: true }).click();
  await page.getByText("NIFTY 50 added to your account watchlist.", { exact: true }).waitFor();

  // Account B must not see account A's records.
  await page.locator("#accountPopover").getByRole("button", { name: "Sign out", exact: true }).click();
  await page.getByText("Signed out. Sign in again to load your account watchlist.", { exact: true }).waitFor();
  await page.locator("#accountPopover .accountTextButton").click();
  await page.locator("#accountName").fill("Researcher Two");
  await page.locator("#accountEmail").fill("researcher-two@example.test");
  await page.locator("#accountPassword").fill("Researcher-Two-123!");
  await page.locator("#accountForm button[type=submit]").click();
  await page.getByText("Account created and private profile saved.", { exact: true }).waitFor({ timeout: 10000 });
  await page.getByText("Private profile: Researcher Two", { exact: true }).waitFor();

  const [accountBDownload] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Download private account data", exact: true }).click(),
  ]);
  const accountBPath = await accountBDownload.path();
  assert.ok(accountBPath, "Account B export must produce a downloadable file.");
  const accountBArchive = JSON.parse(await readFile(accountBPath, "utf8"));
  assert.equal(Object.keys(accountBArchive.data).length, 15);
  for (const table of retiredOrderLedgerTables) {
    assert.equal(Object.hasOwn(accountBArchive.data, table), false, table + " must not be included in account B exports");
  }

  await page.getByRole("button", { name: "Load account list", exact: true }).click();
  await page.getByText("Your account watchlist is empty.", { exact: true }).waitFor();
  assert.equal((watchlists.get(testUserId(1)) || []).length, 1, "account A should retain its own watchlist item");
  assert.equal((watchlists.get(testUserId(2)) || []).length, 0, "account B should have no access to account A's watchlist");

  await page.locator("#accountPopover").getByRole("button", { name: "Sign out", exact: true }).click();
  await page.getByText("Signed out. Sign in again to load your account watchlist.", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Load account list", exact: true }).click();
  await page.getByText("Sign in to save or load private account data.", { exact: true }).waitFor();

  assert.ok(authRequests.some((item) => item.endsWith("/sign-up/email")), "the mock sign-up endpoint must be exercised");
  assert.ok(authRequests.some((item) => item.endsWith("/sign-in/email")), "the mock sign-in endpoint must be exercised");
  assert.ok(authRequests.some((item) => item.endsWith("/get-session")), "session restoration must be exercised");
  assert.ok(authRequests.some((item) => item.endsWith("/sign-out")), "the mock sign-out endpoint must be exercised");
  assert.ok(dataRequests.some((item) => item === "POST user_profiles"), "profile creation must be exercised");
  assert.ok(dataRequests.some((item) => item === "GET user_watchlist_items"), "watchlist reads must be exercised");
  assert.ok(dataRequests.some((item) => item === "POST user_watchlist_items"), "watchlist writes must be exercised");
  assert.ok(dataRequests.some((item) => item === "DELETE user_watchlist_items"), "watchlist removal must be exercised");
  assert.deepEqual(unexpectedAuthRequests, [], "no unexpected Auth endpoints should be called");
  assert.deepEqual(unexpectedDataRequests, [], "no unexpected Data API tables should be called");
  assert.deepEqual(tokenProblems, [], "every private Data API request must carry the active account's mock JWT");
  assert.deepEqual(pageErrors, [], "the browser should not report uncaught page errors");

  console.log("Mocked account browser flow passed: sign-up, invalid password, sign-in, reload, sign-out, profile, watchlist CRUD, two-account isolation and private exports excluding retired order ledgers.");
  console.log("No real Neon endpoint, database, identity or credential was used.");
  await context.close();
} finally {
  await browser.close();
}
