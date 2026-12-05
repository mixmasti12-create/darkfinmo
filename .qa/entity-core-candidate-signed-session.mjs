import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { chromium } from "playwright";

const appUrl = process.env.DARKFINMO_VALIDATION_URL;
const expectedRenderBranch = process.env.DARKFINMO_EXPECTED_RENDER_BRANCH;
const expectedRenderCommit = process.env.DARKFINMO_EXPECTED_RENDER_COMMIT;
const authHost = process.env.NEON_VALIDATION_AUTH_HOST;
const dataApiHost = process.env.NEON_VALIDATION_DATA_API_HOST;
const productionAuthHost = process.env.NEON_PRODUCTION_AUTH_HOST;
const productionDataApiHost = process.env.NEON_PRODUCTION_DATA_API_HOST;
const expectedOrigin = "https://darkfinmo-entity-core-release-candidate.onrender.com";
const dataApiBase = dataApiHost
  ? "https://" + dataApiHost + "/neondb/rest/v1"
  : null;

assert.ok(appUrl && expectedRenderBranch && expectedRenderCommit, "Missing candidate Render configuration.");
assert.ok(authHost && dataApiHost && productionAuthHost && productionDataApiHost,
  "Missing candidate/production Neon endpoint configuration.");

const base = new URL(appUrl);
assert.equal(base.origin, expectedOrigin, "Refusing to run outside the isolated Render candidate.");
assert.notEqual(authHost, productionAuthHost, "Candidate Auth host must not be production.");
assert.notEqual(dataApiHost, productionDataApiHost, "Candidate Data API host must not be production.");

const createdAuthUserIds = [];
const pageErrors = [];
let browser;

function responseUserId(body) {
  if (Array.isArray(body)) {
    return body[0]?.user_id || body[0]?.user?.id || body[0]?.id || null;
  }
  return body?.user_id
    || body?.user?.id
    || body?.data?.user_id
    || body?.data?.user?.id
    || body?.id
    || null;
}

function firstObject(value) {
  return Array.isArray(value) ? value[0] : value;
}

async function fetchText(url, label, timeoutMs = 30_000) {
  const response = await fetch(url, {
    headers: { "cache-control": "no-cache, no-store", pragma: "no-cache" },
    signal: AbortSignal.timeout(timeoutMs),
  });
  assert.ok(response.ok, label + " returned HTTP " + response.status + ".");
  return response.text();
}

function findScriptAssets(html, baseUrl) {
  const assets = new Set();
  const pattern = /(?:src|href)=["']([^"']+\\.m?js(?:\\?[^"']*)?)["']/gi;
  for (const match of html.matchAll(pattern)) {
    assets.add(new URL(match[1], baseUrl).toString());
  }
  return [...assets];
}

async function preflight() {
  console.log("Preflight: waiting for the isolated Render candidate to wake and report health.");
  const health = JSON.parse(await fetchText(
    new URL("/api/health", base).toString(),
    "Candidate health",
    120_000,
  ));
  assert.equal(health.status, "ok");
  assert.equal(health.mode, "local_first_research");
  assert.equal(health.forecastEngine, "not_configured");
  assert.equal(health.realtimeEquities, false);
  assert.equal(health.liveTrading, false);
  assert.equal(health.release?.branch, expectedRenderBranch);
  assert.equal(health.release?.commit, expectedRenderCommit);

  const html = await fetchText(base.toString(), "Candidate homepage", 45_000);
  const assets = findScriptAssets(html, base);
  assert.ok(assets.length > 0, "Candidate homepage did not reference a JavaScript bundle.");
  const bundles = await Promise.all(assets.map((asset) => fetchText(asset, "Candidate JavaScript asset")));
  const bundleText = bundles.join("\\n");
  assert.ok(bundleText.includes(authHost), "Candidate bundle does not target the isolated Neon Auth host.");
  assert.ok(bundleText.includes(dataApiHost), "Candidate bundle does not target the isolated Neon Data API host.");
  assert.ok(!bundleText.includes(productionAuthHost), "Candidate bundle contains the production Neon Auth host.");
  assert.ok(!bundleText.includes(productionDataApiHost), "Candidate bundle contains the production Data API host.");
  console.log("PASS: candidate Render identity and isolated Neon Auth/Data API bundle hosts verified.");
}

function captureRequests(page) {
  const capture = { token: null, rpcNames: new Set(), requests: [] };
  page.on("request", (request) => {
    let url;
    try { url = new URL(request.url()); } catch { return; }
    if (url.hostname !== dataApiHost || !url.pathname.includes("/rest/v1/")) return;
    const authorization = request.headers().authorization ?? "";
    if (authorization.startsWith("Bearer ")) {
      capture.token = authorization.slice("Bearer ".length);
    }
    const match = url.pathname.match(/\\/rpc\\/([^/]+)$/);
    if (match) {
      capture.rpcNames.add(match[1]);
      capture.requests.push({ name: match[1], hasBearer: authorization.startsWith("Bearer ") });
    }
  });
  return capture;
}

async function waitUntil(predicate, label, timeoutMs = 20_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error("Timed out waiting for " + label + ".");
}

async function waitForBearer(capture, label) {
  await waitUntil(() => Boolean(capture.token), label + " authenticated Data API request");
  assert.ok(capture.token.split(".").length === 3, label + " did not use a JWT bearer token.");
  return capture.token;
}

async function ensurePopoverOpen(page) {
  if (!(await page.locator("#accountPopover").isVisible().catch(() => false))) {
    await page.locator("#accountButton").click();
  }
  await page.locator("#accountPopover").waitFor({ state: "visible" });
}

async function ensureSignupMode(page) {
  await ensurePopoverOpen(page);
  if (await page.locator("#accountName").count() === 0) {
    await page.locator("#accountPopover .accountTextButton").click();
  }
  await page.locator("#accountName").waitFor({ state: "visible" });
}

async function createAccount(page, user, capture) {
  await ensureSignupMode(page);
  await page.locator("#accountName").fill(user.name);
  await page.locator("#accountEmail").fill(user.email);
  await page.locator("#accountPassword").fill(user.password);

  const signUpResponsePromise = page.waitForResponse((response) => (
    response.request().method() === "POST" && response.url().includes("/sign-up/email")
  ), { timeout: 30_000 });
  const profileResponsePromise = page.waitForResponse((response) => (
    response.request().method() === "POST" && response.url().includes("/user_profiles")
  ), { timeout: 30_000 });

  await page.locator("#accountForm button[type=submit]").click();
  const signUpResponse = await signUpResponsePromise;
  assert.ok(signUpResponse.ok(), "Neon Auth rejected a synthetic sign-up (HTTP " + signUpResponse.status() + ").");
  const signUpBody = await signUpResponse.json().catch(() => null);
  const signUpUserId = responseUserId(signUpBody);
  if (signUpUserId && !createdAuthUserIds.includes(signUpUserId)) createdAuthUserIds.push(signUpUserId);

  const profileResponse = await profileResponsePromise;
  assert.ok(profileResponse.ok(), "Authenticated private-profile creation failed (HTTP " + profileResponse.status() + ").");
  const profileUserId = responseUserId(await profileResponse.json().catch(() => null));
  const userId = signUpUserId || profileUserId;
  assert.ok(userId, "Could not capture the synthetic Auth user ID for cleanup.");
  if (!createdAuthUserIds.includes(userId)) createdAuthUserIds.push(userId);

  await page.getByText("Account created and private profile saved.", { exact: true }).waitFor({ timeout: 30_000 });
  await page.getByText("Private profile: " + user.name, { exact: true }).waitFor({ timeout: 15_000 });
  await waitForBearer(capture, user.name);
  return userId;
}

async function signIn(page, user, capture) {
  await ensurePopoverOpen(page);
  if (await page.locator("#accountName").count() > 0) {
    await page.locator("#accountPopover .accountTextButton").click();
  }
  await page.locator("#accountName").waitFor({ state: "detached" });
  await page.locator("#accountEmail").fill(user.email);
  await page.locator("#accountPassword").fill(user.password);

  const signInResponsePromise = page.waitForResponse((response) => (
    response.request().method() === "POST" && response.url().includes("/sign-in/email")
  ), { timeout: 30_000 });
  await page.locator("#accountForm button[type=submit]").click();
  const response = await signInResponsePromise;
  assert.ok(response.ok(), "Neon Auth rejected a synthetic sign-in (HTTP " + response.status() + ").");
  await page.getByText("Signed in; private profile loaded.", { exact: true }).waitFor({ timeout: 30_000 });
  await page.getByText("Private profile: " + user.name, { exact: true }).waitFor({ timeout: 15_000 });
  return waitForBearer(capture, user.name + " re-authentication");
}

async function callRpc(page, token, name, args) {
  return page.evaluate(async ({ endpoint, bearer, functionName, payload }) => {
    const response = await fetch(endpoint + "/rpc/" + functionName, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: "Bearer " + bearer,
      },
      cache: "no-store",
      body: JSON.stringify(payload),
    });
    const text = await response.text();
    let body;
    try { body = text ? JSON.parse(text) : null; } catch { body = { raw: text.slice(0, 500) }; }
    return { ok: response.ok, status: response.status, body };
  }, { endpoint: dataApiBase, bearer: token, functionName: name, payload: args });
}

function assertRpcSuccess(result, label) {
  assert.ok(result.ok, label + " failed with HTTP " + result.status + ": " + JSON.stringify(result.body));
}

function assertOwnershipDenied(result, label) {
  assert.ok(!result.ok, label + " unexpectedly succeeded.");
  assert.equal(result.body?.code, "42501", label + " must fail with PostgreSQL insufficient_privilege (42501).");
}

async function readTaskBundle(page, token, taskId, label) {
  const tasksResult = await callRpc(page, token, "list_entity_core_tasks", {
    p_limit: 30,
    p_before_created_at: null,
    p_before_task_id: null,
  });
  assertRpcSuccess(tasksResult, label + " task history");
  assert.ok(Array.isArray(tasksResult.body), label + " task history must be an array.");

  const eventsResult = await callRpc(page, token, "list_entity_core_task_events", {
    p_task_id: taskId,
    p_after_sequence: 0,
    p_limit: 200,
  });
  assertRpcSuccess(eventsResult, label + " task events");
  assert.ok(Array.isArray(eventsResult.body), label + " task events must be an array.");

  const checkpointsResult = await callRpc(page, token, "list_entity_core_task_checkpoints", {
    p_task_id: taskId,
    p_after_sequence: 0,
    p_limit: 200,
  });
  assertRpcSuccess(checkpointsResult, label + " task checkpoints");
  assert.ok(Array.isArray(checkpointsResult.body), label + " task checkpoints must be an array.");
  return { tasks: tasksResult.body, events: eventsResult.body, checkpoints: checkpointsResult.body };
}

async function main() {
  await preflight();
  browser = await chromium.launch({ headless: true });
  const tag = randomUUID().replace(/-/g, "").slice(0, 16);
  const userA = {
    name: "DarkFinMo Candidate A " + tag,
    email: "darkfinmo-candidate-" + tag + "-a@example.test",
    password: randomBytes(24).toString("base64url") + "A9!",
  };
  const userB = {
    name: "DarkFinMo Candidate B " + tag,
    email: "darkfinmo-candidate-" + tag + "-b@example.test",
    password: randomBytes(24).toString("base64url") + "B8!",
  };

  const contextA = await browser.newContext();
  const pageA = await contextA.newPage();
  pageA.setDefaultTimeout(20_000);
  pageA.on("pageerror", (error) => pageErrors.push("A: " + error.message));
  const captureA = captureRequests(pageA);
  await pageA.goto(base.toString(), { waitUntil: "domcontentloaded" });
  await pageA.locator(".entity-chat").waitFor({ state: "visible" });
  await createAccount(pageA, userA, captureA);

  const documentBytes = Buffer.from(
    "Candidate-only acceptance fixture. API migration is in progress. Rollback ownership is unassigned. Customer communication has no named owner. Release approval must remain blocked until both issues have owners.",
    "utf8",
  );
  await pageA.locator("input.entity-chat-file-input").setInputFiles({
    name: "candidate-task-notes.txt",
    mimeType: "text/plain",
    buffer: documentBytes,
  });
  await pageA.locator(".entity-chat-pending-files").getByText("candidate-task-notes.txt")
    .waitFor({ state: "visible" });
  await pageA.getByRole("textbox", { name: "Message Entity Core" })
    .fill("Summarize the attached candidate acceptance notes and list the unresolved risks.");

  const createTaskResponsePromise = pageA.waitForResponse((response) => (
    response.request().method() === "POST" && response.url().includes("/rpc/create_entity_core_task")
  ), { timeout: 30_000 });
  await pageA.getByRole("button", { name: "Send ↑", exact: true }).click();
  const taskResponse = await createTaskResponsePromise;
  assert.ok(taskResponse.ok(), "Entity Core task creation RPC failed (HTTP " + taskResponse.status() + ").");
  const taskRecord = firstObject(await taskResponse.json());
  const taskId = taskRecord?.taskId ?? taskRecord?.task_id;
  assert.ok(typeof taskId === "string" && /^[0-9a-f-]{36}$/i.test(taskId),
    "The authenticated create RPC did not return a canonical task UUID.");

  const taskTrace = pageA.locator('[aria-label="Task execution trace"]');
  await taskTrace.getByText(/This request is waiting for an explicitly loaded local model/i)
    .waitFor({ state: "visible", timeout: 30_000 });
  await waitUntil(
    () => captureA.rpcNames.has("record_entity_core_task_event")
      && captureA.rpcNames.has("save_entity_core_task_checkpoint"),
    "authenticated task event and checkpoint writes",
    30_000,
  );
  const tokenA = await waitForBearer(captureA, userA.name);
  assert.ok(captureA.requests.some((request) => request.name === "create_entity_core_task" && request.hasBearer),
    "Task creation must carry a signed JWT bearer.");
  assert.ok(captureA.requests.some((request) => request.name === "record_entity_core_task_event" && request.hasBearer),
    "Task event writes must carry a signed JWT bearer.");
  assert.ok(captureA.requests.some((request) => request.name === "save_entity_core_task_checkpoint" && request.hasBearer),
    "Checkpoint writes must carry a signed JWT bearer.");

  let taskBundle = await readTaskBundle(pageA, tokenA, taskId, "Account A");
  const ownTask = taskBundle.tasks.find((task) => task.task_id === taskId);
  assert.ok(ownTask, "Account A must read its canonical task after the browser write.");
  assert.ok(taskBundle.events.length > 0, "Account A must read the task's event history.");
  assert.ok(taskBundle.checkpoints.length > 0, "Account A must read the task's checkpoint history.");
  assert.ok(taskBundle.events.some((event) => event.event_type === "task_created"),
    "The canonical event ledger must include task creation.");
  assert.doesNotMatch(JSON.stringify(taskBundle.checkpoints),
    /Candidate-only acceptance fixture|Rollback ownership is unassigned/,
    "Cloud checkpoints must not contain the local file's raw text.");
  console.log("PASS: Account A created a task through Entity Core and read its signed-session event/checkpoint history.");

  await contextA.close();
  const contextA2 = await browser.newContext();
  const pageA2 = await contextA2.newPage();
  pageA2.setDefaultTimeout(20_000);
  pageA2.on("pageerror", (error) => pageErrors.push("A2: " + error.message));
  const captureA2 = captureRequests(pageA2);
  await pageA2.goto(base.toString(), { waitUntil: "domcontentloaded" });
  await pageA2.locator(".entity-chat").waitFor({ state: "visible" });
  const tokenA2 = await signIn(pageA2, userA, captureA2);
  taskBundle = await readTaskBundle(pageA2, tokenA2, taskId, "Account A after a new browser session");
  assert.ok(taskBundle.tasks.some((task) => task.task_id === taskId),
    "Account A must recover the original task after a new authenticated browser session.");
  assert.ok(taskBundle.events.length > 0, "Account A's event history must survive re-authentication.");
  assert.ok(taskBundle.checkpoints.length > 0, "Account A's checkpoints must survive re-authentication.");
  console.log("PASS: Account A recovered the same task, events and checkpoints after a fresh browser session.");

  const contextB = await browser.newContext();
  const pageB = await contextB.newPage();
  pageB.setDefaultTimeout(20_000);
  pageB.on("pageerror", (error) => pageErrors.push("B: " + error.message));
  const captureB = captureRequests(pageB);
  await pageB.goto(base.toString(), { waitUntil: "domcontentloaded" });
  await pageB.locator(".entity-chat").waitFor({ state: "visible" });
  await createAccount(pageB, userB, captureB);
  const tokenB = await waitForBearer(captureB, userB.name);

  const accountBTasks = await callRpc(pageB, tokenB, "list_entity_core_tasks", {
    p_limit: 30,
    p_before_created_at: null,
    p_before_task_id: null,
  });
  assertRpcSuccess(accountBTasks, "Account B task history");
  assert.deepEqual(accountBTasks.body, [], "Account B must not see Account A's task list.");

  assertOwnershipDenied(await callRpc(pageB, tokenB, "list_entity_core_task_events", {
    p_task_id: taskId, p_after_sequence: 0, p_limit: 200,
  }), "Account B cross-account event history");
  assertOwnershipDenied(await callRpc(pageB, tokenB, "list_entity_core_task_checkpoints", {
    p_task_id: taskId, p_after_sequence: 0, p_limit: 200,
  }), "Account B cross-account checkpoint history");
  assertOwnershipDenied(await callRpc(pageB, tokenB, "record_entity_core_task_event", {
    p_task_id: taskId,
    p_expected_version: 1,
    p_idempotency_key: randomUUID(),
    p_event_type: "task_progress",
    p_status: null,
    p_summary: "Cross-account write must be denied.",
    p_details_json: {},
    p_source_surface: "entity_core_web",
    p_actor_type: "system",
    p_actor_id: null,
  }), "Account B cross-account event mutation");
  assertOwnershipDenied(await callRpc(pageB, tokenB, "save_entity_core_task_checkpoint", {
    p_task_id: taskId,
    p_expected_version: 1,
    p_idempotency_key: randomUUID(),
    p_agent_id: "commander",
    p_step_id: "cross-account-denial-check",
    p_phase: "progress",
    p_progress: 1,
    p_state_json: { purpose: "negative ownership test" },
    p_source_surface: "entity_core_web",
    p_actor_type: "system",
    p_source_sequence: null,
  }), "Account B cross-account checkpoint mutation");

  const accountAAfterB = await callRpc(pageA2, tokenA2, "list_entity_core_tasks", {
    p_limit: 30,
    p_before_created_at: null,
    p_before_task_id: null,
  });
  assertRpcSuccess(accountAAfterB, "Account A task history after Account B checks");
  assert.ok(accountAAfterB.body.some((task) => task.task_id === taskId),
    "Account B's requests must not change or hide Account A's canonical task.");
  console.log("PASS: Account B saw no Account A records and all cross-account history/mutation requests were denied (42501).");

  assert.deepEqual(pageErrors, [], "The browser reported unexpected JavaScript errors: " + pageErrors.join(" | "));
  console.log("PASS: signed-session task ledger acceptance completed with no browser page errors.");
  await contextA2.close();
  await contextB.close();
}

try {
  await main();
} finally {
  console.log("CLEANUP_AUTH_USER_IDS=" + JSON.stringify(createdAuthUserIds));
  if (browser) await browser.close().catch(() => {});
}
