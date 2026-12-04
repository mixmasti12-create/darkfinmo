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

const authRequests = [];
const dataRequests = [];
const unexpectedAuthRequests = [];
const unexpectedDataRequests = [];
const tokenProblems = [];
const pageErrors = [];
const authDebugMessages = [];
const unexpectedExternalRequests = [];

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
      id: "test-user-" + nextUserNumber++,
      email,
      name,
      password,
      createdAt: new Date().toISOString(),
    };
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

  unexpectedDataRequests.push(method + " " + table);
  await jsonReply(route, 404, { message: "Unexpected mock Data API table", code: "NOT_FOUND" });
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
    if (new URL(request.url()).origin !== appOrigin) {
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
  assert.equal(accountAArchive.data.agent_os_cloud_snapshots[0].owner_marker, "test-user-1");
  for (const table of retiredOrderLedgerTables) {
    assert.equal(Object.hasOwn(accountAArchive.data, table), false, table + " must not be included in account exports");
    assert.equal(dataRequests.includes("GET " + table), false, table + " must never be requested by the export");
  }
  assert.equal(accountAArchive.data.agent_os_job_events[0].owner_marker, "test-user-1");
  assert.equal(accountAArchive.data.agent_os_job_queue[0].owner_marker, "test-user-1");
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
  assert.equal((watchlists.get("test-user-1") || []).length, 0, "the remove action should update account A's saved list");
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
  assert.equal((watchlists.get("test-user-1") || []).length, 1, "account A should retain its own watchlist item");
  assert.equal((watchlists.get("test-user-2") || []).length, 0, "account B should have no access to account A's watchlist");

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
