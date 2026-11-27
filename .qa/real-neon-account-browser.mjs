import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { closeSync, openSync, readFileSync, writeFileSync } from "node:fs";
import { randomBytes, randomUUID } from "node:crypto";
import { chromium } from "playwright";

const appUrl = process.env.DARKFINMO_VALIDATION_URL;
const expectedAuthHost = process.env.NEON_VALIDATION_AUTH_HOST;
const expectedDataHost = process.env.NEON_VALIDATION_DATA_API_HOST;
const mainAuthHost = process.env.NEON_MAIN_AUTH_HOST;
const mainDataHost = process.env.NEON_MAIN_DATA_API_HOST;
const expectedRenderBranch = process.env.DARKFINMO_EXPECTED_RENDER_BRANCH;
const expectedRenderCommit = process.env.DARKFINMO_EXPECTED_RENDER_COMMIT;
const allowedAppOrigin = process.env.DARKFINMO_ALLOWED_APP_ORIGIN || "https://darkfinmo-preview.onrender.com";

assert.ok(appUrl && expectedAuthHost && expectedDataHost && mainAuthHost && mainDataHost, "Missing test configuration.");

const createdUserIds = [];
const requestCounts = { auth: 0, dataApi: 0 };
const pageErrors = [];
let browser;

async function fetchText(url, label) {
  const response = await fetch(url, {
    headers: {
      "cache-control": "no-cache, no-store",
      pragma: "no-cache",
      "user-agent": "DarkFinMo-Neon-Validation/1.0",
    },
    signal: AbortSignal.timeout(30_000),
  });
  assert.ok(response.ok, label + " returned HTTP " + response.status + ".");
  return response.text();
}

function findScriptAssets(html, baseUrl) {
  const assets = new Set();
  const pattern = /(?:src|href)=["']([^"']+\.m?js(?:\?[^"']*)?)["']/gi;
  for (const match of html.matchAll(pattern)) {
    assets.add(new URL(match[1], baseUrl).toString());
  }
  return [...assets];
}

async function preflight() {
  const base = new URL(appUrl);
  assert.equal(base.origin, allowedAppOrigin, "The app origin must match the explicitly approved isolated validation target.");

  const healthText = await fetchText(new URL("/api/health", base).toString(), "Isolated test app health endpoint");
  const health = JSON.parse(healthText);
  assert.equal(health.status, "ok", "Preview health status must be ok.");
  assert.equal(health.mode, "local_first_research", "The isolated test app must run the built local-first research application.");
  assert.equal(health.forecastEngine, "not_configured", "Validated forecast engine must remain disabled.");
  assert.equal(health.realtimeEquities, false, "Realtime equity data must remain disabled.");
  assert.equal(health.liveTrading, false, "Live broker/exchange trading must remain disabled.");
  assert.equal(health.authentication, "neon_auth_configured_not_e2e_verified", "Neon Auth must be configured before testing.");
  assert.equal(health.persistence, "neon_data_api_configured_not_e2e_verified", "Neon Data API must be configured before testing.");
  if (expectedRenderBranch) {
    assert.equal(health.release?.branch, expectedRenderBranch, "The running deployment branch does not match the expected preview branch.");
  }
  if (expectedRenderCommit) {
    assert.equal(health.release?.commit, expectedRenderCommit, "The running preview commit is missing or does not match the deployment prepared for this test.");
  }

  const html = await fetchText(base.toString(), "Preview homepage");
  const assets = findScriptAssets(html, base);
  assert.ok(assets.length > 0, "The preview homepage did not reference a JavaScript bundle.");
  const bundles = await Promise.all(assets.map((asset) => fetchText(asset, "Preview JavaScript asset")));
  const bundleText = bundles.join("\n");

  assert.ok(bundleText.includes(expectedAuthHost), "The preview bundle is not configured for the isolated Neon Auth branch.");
  assert.ok(bundleText.includes(expectedDataHost), "The preview bundle is not configured for the isolated Neon Data API branch.");
  assert.ok(!bundleText.includes(mainAuthHost), "The preview bundle contains the default Neon Auth branch; no account test will run.");
  assert.ok(!bundleText.includes(mainDataHost), "The preview bundle contains the default Neon Data API branch; no account test will run.");

  console.log("Preflight passed: preview health, deployment branch, Neon Auth branch and Data API branch are all verified.");
}

function responseUserId(body) {
  if (Array.isArray(body)) {
    return body[0]?.user_id || body[0]?.user?.id || null;
  }
  return body?.user_id
    || body?.user?.id
    || body?.data?.user_id
    || body?.data?.user?.id
    || null;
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

async function createAccount(page, user) {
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

  console.log("SIGNUP_SUBMIT_BEGIN=" + JSON.stringify({
    pageClosed: page.isClosed(),
    accountFormVisible: await page.locator("#accountForm").isVisible().catch(() => false),
    submitVisible: await page.locator("#accountForm button[type=submit]").isVisible().catch(() => false),
  }));
  await page.locator("#accountForm button[type=submit]").click();
  console.log("SIGNUP_SUBMIT_CLICK_RETURNED=" + JSON.stringify({ pageClosed: page.isClosed() }));
  const signUpResponse = await signUpResponsePromise;
  assert.ok(signUpResponse.ok(), "Neon Auth rejected a synthetic sign-up (HTTP " + signUpResponse.status() + ").");

  // Capture the user UUID from the Auth response before any follow-up write can fail.
  const signUpBody = await signUpResponse.json().catch(() => null);
  const signUpUserId = responseUserId(signUpBody);
  if (signUpUserId && !createdUserIds.includes(signUpUserId)) {
    createdUserIds.push(signUpUserId);
  }

  const profileResponse = await profileResponsePromise;
  if (!profileResponse.ok()) {
    throw new Error("The authenticated profile insert was rejected (HTTP " + profileResponse.status() + ").");
  }
  const profileBody = await profileResponse.json();
  const profileUserId = responseUserId(profileBody);
  const userId = signUpUserId || profileUserId;
  if (!userId) {
    throw new Error("Could not capture the synthetic account ID from Auth or the profile insert response; manual cleanup may be required.");
  }
  if (!createdUserIds.includes(userId)) createdUserIds.push(userId);

  await page.getByText("Account created and private profile saved.", { exact: true }).waitFor({ timeout: 30_000 });
  await page.getByText("Private profile: " + user.name, { exact: true }).waitFor({ timeout: 15_000 });
}

async function ensurePortfolio(page) {
  if (!(await page.locator("#page-portfolio").isVisible().catch(() => false))) {
    await page.getByRole("button", { name: "Account Watchlist", exact: true }).click();
  }
  await page.locator("#page-portfolio").waitFor({ state: "visible" });
  await page.locator(".account-watchlist").waitFor({ state: "visible" });
}

async function loadWatchlist(page) {
  await page.locator(".account-watchlist .cardhead button").click();
}

async function waitForEmptyWatchlist(page) {
  await page.getByText("Your account watchlist is empty.", { exact: true }).waitFor({ timeout: 20_000 });
  assert.equal(await page.locator(".account-watchlist-list").count(), 0, "An empty account must have no visible private watchlist rows.");
}

async function addSymbol(page, symbol) {
  await page.locator(".account-watchlist-form input").fill(symbol);
  await page.getByRole("button", { name: "Add to account", exact: true }).click();
  await page.getByText(symbol + " added to your account watchlist.", { exact: true }).waitFor({ timeout: 20_000 });
  await page.locator(".account-watchlist-list").getByText(symbol, { exact: true }).waitFor();
}

async function signOut(page) {
  await ensurePopoverOpen(page);
  await page.locator("#accountPopover").getByRole("button", { name: "Sign out", exact: true }).click();
  await page.locator("#accountButton").getByText("Sign in", { exact: true }).waitFor({ timeout: 15_000 });
  await page.locator(".account-watchlist-status").filter({ hasText: "Signed out" }).waitFor({ timeout: 15_000 });
}

async function signIn(page, user) {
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
  assert.ok(response.ok(), "Neon Auth rejected the synthetic sign-in (HTTP " + response.status() + ").");
  await page.getByText("Signed in; private profile loaded.", { exact: true }).waitFor({ timeout: 30_000 });
  await page.getByText("Private profile: " + user.name, { exact: true }).waitFor({ timeout: 15_000 });
}


async function ensureWorkspacePage(page, pageId) {
  const section = page.locator("#page-" + pageId);
  if (!(await section.isVisible().catch(() => false))) {
    const navigationButton = page.locator('#sidebar button[data-page="' + pageId + '"]');
    await navigationButton.waitFor({ state: "visible" });
    await navigationButton.click();
  }
  await section.waitFor({ state: "visible" });
}

function responseRows(body) {
  return Array.isArray(body) ? body : body ? [body] : [];
}

async function saveValidationDataset(page, runTag) {
  const fileName = "darkfinmo-workspace-" + runTag + ".csv";
  const rows = ["target,feature"];
  for (let index = 0; index < 60; index += 1) {
    const feature = 1 + ((index * 7) % 19);
    const target = (2 + 1.75 * feature + 0.15 * index).toFixed(3);
    rows.push(target + "," + feature);
  }
  await ensureWorkspacePage(page, "data-studio");
  await page.locator("#ds-file").setInputFiles({
    name: fileName,
    mimeType: "text/csv",
    buffer: Buffer.from(rows.join("\n"), "utf8"),
  });
  await page.getByRole("button", { name: "Analyze dataset", exact: true }).click();
  await page.getByText(
    "Analysis complete. Your file was processed locally and was not uploaded.",
    { exact: true },
  ).waitFor({ timeout: 45_000 });

  const writePromise = page.waitForResponse((response) => (
    response.request().method() === "POST" && response.url().includes("/workspace_records")
  ), { timeout: 30_000 });
  await page.getByRole("button", { name: "Save current dataset to account", exact: true }).click();
  const response = await writePromise;
  assert.ok(response.ok(), "Dataset workspace insert rejected (HTTP " + response.status() + ").");
  const records = responseRows(await response.json());
  const saved = records[0];
  assert.ok(saved, "The dataset insert returned no saved record.");
  assert.equal(saved.record_type, "dataset");
  assert.equal(saved.title, fileName);
  assert.equal(saved.payload?.dataset?.rows?.length, 60, "The saved dataset must contain all 60 test rows.");
  await page.getByText(
    "Dataset saved to your account. Parsed rows are now stored in the private workspace.",
    { exact: true },
  ).waitFor({ timeout: 20_000 });
  return fileName;
}

async function loadValidationDataset(page, fileName) {
  await ensureWorkspacePage(page, "data-studio");
  await page.getByRole("button", { name: "Load saved datasets", exact: true }).click();
  const savedItem = page.locator(".ds-saved-item").filter({ hasText: fileName });
  await savedItem.waitFor({ state: "visible", timeout: 30_000 });
  await savedItem.getByRole("button", { name: "Open", exact: true }).click();
  await page.getByText(
    "Saved dataset loaded. It is ready for charts and model experiments.",
    { exact: true },
  ).waitFor({ timeout: 20_000 });
  await page.locator("#ds-preview-title").waitFor({ state: "visible" });
}

async function saveValidationExperiment(page, fileName) {
  await ensureWorkspacePage(page, "ml-workbench");
  await page.getByRole("button", { name: "Run model", exact: true }).click();
  await page.getByText(
    "Model evaluation completed locally. Review the baseline and warnings before interpreting the result.",
    { exact: true },
  ).waitFor({ timeout: 60_000 });

  const writePromise = page.waitForResponse((response) => {
    if (response.request().method() !== "POST" || !response.url().includes("/workspace_records")) return false;
    try {
      return response.request().postDataJSON()?.record_type === "experiment";
    } catch {
      return false;
    }
  }, { timeout: 30_000 });
  await page.getByRole("button", { name: "Save summary to account", exact: true }).click();
  const response = await writePromise;
  assert.ok(response.ok(), "Experiment workspace insert rejected (HTTP " + response.status() + ").");
  const records = responseRows(await response.json());
  const saved = records[0];
  assert.ok(saved, "The experiment insert returned no saved record.");
  assert.equal(saved.record_type, "experiment");
  assert.equal(saved.title, fileName + " · regression");
  assert.ok(saved.payload?.resultSummary, "The saved experiment must contain aggregate result metrics.");
  assert.ok(!Object.hasOwn(saved.payload.resultSummary, "predictions"), "The saved experiment must omit per-row predictions.");
  assert.ok(!Object.hasOwn(saved.payload.resultSummary, "intervalPredictions"), "The saved experiment must omit interval prediction traces.");
  await page.getByText(
    "Experiment summary saved. Raw CSV rows and per-row predictions were not uploaded.",
    { exact: true },
  ).waitFor({ timeout: 20_000 });
}

async function loadValidationExperiments(page, fileName) {
  await ensureWorkspacePage(page, "ml-workbench");
  await page.getByRole("button", { name: "Load account history", exact: true }).click();
  await page.locator(".ml-saved-item").filter({ hasText: fileName }).waitFor({
    state: "visible",
    timeout: 30_000,
  });
}

async function assertWorkspaceEmptyForCurrentUser(page) {
  await ensureWorkspacePage(page, "data-studio");
  const datasetRead = page.waitForResponse((response) => (
    response.request().method() === "GET" && response.url().includes("/workspace_records")
  ), { timeout: 30_000 });
  await page.getByRole("button", { name: "Load saved datasets", exact: true }).click();
  const datasetResponse = await datasetRead;
  assert.ok(datasetResponse.ok(), "The second account's dataset query failed (HTTP " + datasetResponse.status() + ").");
  assert.deepEqual(await datasetResponse.json(), [], "Account B must not read Account A's saved dataset.");
  await page.getByText("No account-saved datasets were found.", { exact: true }).waitFor();

  await ensureWorkspacePage(page, "ml-workbench");
  const experimentRead = page.waitForResponse((response) => (
    response.request().method() === "GET" && response.url().includes("/workspace_records")
  ), { timeout: 30_000 });
  await page.getByRole("button", { name: "Load account history", exact: true }).click();
  const experimentResponse = await experimentRead;
  assert.ok(experimentResponse.ok(), "The second account's experiment query failed (HTTP " + experimentResponse.status() + ").");
  assert.deepEqual(await experimentResponse.json(), [], "Account B must not read Account A's saved experiment.");
  await page.getByText("No saved experiments were found for this account.", { exact: true }).waitFor();
  assert.equal(await page.locator(".ml-saved-item").count(), 0, "Account B must have no saved experiment items.");
}

async function restartLocalServer() {
  const pidFile = process.env.DARKFINMO_SERVER_PID_FILE || "/tmp/darkfinmo-production-neon-e2e.pid";
  const logFile = process.env.DARKFINMO_SERVER_LOG_FILE || "/tmp/darkfinmo-production-neon-e2e.log";

  const oldPid = Number(readFileSync(pidFile, "utf8").trim());
  assert.ok(Number.isInteger(oldPid) && oldPid > 1, "The isolated application PID file is invalid.");
  try {
    // The workflow starts the server in its own process group so descendants cannot outlive it.
    process.kill(-oldPid, "SIGTERM");
  } catch {
    process.kill(oldPid, "SIGTERM");
  }

  let stopped = false;
  for (let attempt = 0; attempt < 40; attempt += 1) {
    try {
      process.kill(oldPid, 0);
    } catch {
      stopped = true;
      break;
    }
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  assert.ok(stopped, "The prior isolated application process did not exit.");

  let portReleased = false;
  for (let attempt = 0; attempt < 40; attempt += 1) {
    try {
      const response = await fetch(new URL("/api/health", appUrl), {
        cache: "no-store",
        signal: AbortSignal.timeout(750),
      });
      if (!response.ok) {
        portReleased = true;
        break;
      }
    } catch {
      portReleased = true;
      break;
    }
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  assert.ok(portReleased, "The prior app listener did not release its port.");

  const logFd = openSync(logFile, "a");
  const restartEnv = {
    ...process.env,
    PORT: process.env.PORT || "4173",
    RENDER_GIT_BRANCH: process.env.RENDER_GIT_BRANCH || expectedRenderBranch,
    RENDER_GIT_COMMIT: process.env.RENDER_GIT_COMMIT || expectedRenderCommit,
    VITE_NEON_AUTH_URL: process.env.VITE_NEON_AUTH_URL || "https://" + expectedAuthHost + "/neondb/auth",
    VITE_NEON_DATA_API_URL: process.env.VITE_NEON_DATA_API_URL || "https://" + expectedDataHost + "/neondb/rest/v1",
  };
  const child = spawn(process.execPath, ["server.mjs"], {
    cwd: process.cwd(),
    env: restartEnv,
    detached: true,
    stdio: ["ignore", logFd, logFd],
  });
  closeSync(logFd);
  await new Promise((resolve, reject) => {
    child.once("spawn", resolve);
    child.once("error", reject);
  });
  assert.ok(child.pid, "The restarted application did not return a PID.");
  child.unref();
  writeFileSync(pidFile, String(child.pid), "utf8");

  let ready = false;
  for (let attempt = 0; attempt < 60; attempt += 1) {
    try {
      const response = await fetch(new URL("/api/health", appUrl), {
        cache: "no-store",
        signal: AbortSignal.timeout(2_000),
      });
      if (response.ok) {
        const health = await response.json();
        if (
          health.status === "ok"
          && health.release?.branch === expectedRenderBranch
          && health.release?.commit === expectedRenderCommit
          && String(health.authentication || "").startsWith("neon_auth_configured")
          && String(health.persistence || "").startsWith("neon_data_api_configured")
        ) {
          ready = true;
          break;
        }
      }
    } catch {
      // The new process may need a moment to bind its listener.
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  assert.ok(ready, "The isolated application did not return healthy after its process restart.");
  console.log("PASS: the application process restarted and reconnected to the isolated Neon branch.");
}

async function runBrowserTest() {
  browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    viewport: { width: 1280, height: 900 },
  });
  const page = await context.newPage();
  page.setDefaultTimeout(20_000);
  page.on("pageerror", (error) => {
    pageErrors.push(error.message);
    console.log("BROWSER_PAGE_ERROR=" + error.message);
  });
  page.on("close", () => console.log("BROWSER_PAGE_CLOSED"));
  page.on("crash", () => console.log("BROWSER_PAGE_CRASHED"));
  browser.on("disconnected", () => console.log("BROWSER_DISCONNECTED"));
  context.on("page", (openedPage) => {
    if (openedPage !== page) console.log("BROWSER_POPUP_OPENED=" + openedPage.url());
  });
  page.on("console", (message) => {
    if (message.type() === "error") console.log("BROWSER_CONSOLE_ERROR=" + message.text());
  });
  page.on("requestfailed", (request) => {
    const url = request.url();
    if (url.includes(expectedAuthHost) || url.includes(expectedDataHost)) {
      console.log("NEON_REQUEST_FAILED=" + request.method() + " " + url.split("?")[0] + " :: " + (request.failure()?.errorText || "unknown"));
    }
  });
  page.on("response", (response) => {
    const url = response.url();
    if (url.includes(expectedAuthHost) || url.includes(expectedDataHost)) {
      console.log("NEON_RESPONSE=" + response.status() + " " + response.request().method() + " " + url.split("?")[0]);
    }
  });
  page.on("request", (request) => {
    const url = request.url();
    if (url.includes(expectedAuthHost)) {
      requestCounts.auth += 1;
    }
    if (url.includes(expectedDataHost)) requestCounts.dataApi += 1;
  });

  await page.goto(appUrl, { waitUntil: "domcontentloaded", timeout: 60_000 });
  await page.locator("#accountButton").waitFor({ state: "visible" });

  const runTag = randomUUID().replaceAll("-", "").slice(0, 16);
  const users = [
    {
      name: "DarkFinMo Validation A",
      email: "darkfinmo-validation-" + runTag + "-a@example.test",
      password: "Dfm-" + randomBytes(24).toString("base64url") + "-Aa1!",
    },
    {
      name: "DarkFinMo Validation B",
      email: "darkfinmo-validation-" + runTag + "-b@example.test",
      password: "Dfm-" + randomBytes(24).toString("base64url") + "-Bb2!",
    },
  ];

  // Account A: real Neon sign-up, dataset/experiment saves and account watchlist write.
  await createAccount(page, users[0]);
  const datasetTitle = await saveValidationDataset(page, runTag);
  await loadValidationDataset(page, datasetTitle);
  await saveValidationExperiment(page, datasetTitle);
  await ensurePortfolio(page);
  await loadWatchlist(page);
  await waitForEmptyWatchlist(page);
  await addSymbol(page, "NIFTY 50");

  // Restart the local application process while keeping the isolated Neon child branch intact.
  // The following reload/load checks prove that account data survives an app-process restart.
  await restartLocalServer();

  // Verify the browser session survives a real page reload and app-process restart.
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForFunction((name) => {
    const button = document.querySelector("#accountButton");
    return Boolean(button && button.textContent.includes("Account · " + name));
  }, users[0].name, { timeout: 30_000 });
  await page.locator("#accountButton").click();
  await page.getByText("Private profile: " + users[0].name, { exact: true }).waitFor({ timeout: 20_000 });
  await loadValidationDataset(page, datasetTitle);
  await loadValidationExperiments(page, datasetTitle);
  await ensurePortfolio(page);
  await loadWatchlist(page);
  await page.locator(".account-watchlist-list").getByText("NIFTY 50", { exact: true }).waitFor({ timeout: 20_000 });

  // Account B must receive a separate profile and an empty RLS-scoped watchlist.
  await signOut(page);
  await createAccount(page, users[1]);
  await assertWorkspaceEmptyForCurrentUser(page);
  await ensurePortfolio(page);
  await loadWatchlist(page);
  await waitForEmptyWatchlist(page);
  await addSymbol(page, "SENSEX");

  // Switch back to A; A must see only A's row, not B's SENSEX row.
  await signOut(page);
  await signIn(page, users[0]);
  await loadValidationDataset(page, datasetTitle);
  await loadValidationExperiments(page, datasetTitle);
  await ensurePortfolio(page);
  await loadWatchlist(page);
  const aRows = page.locator(".account-watchlist-list");
  await aRows.getByText("NIFTY 50", { exact: true }).waitFor({ timeout: 20_000 });
  assert.equal(await aRows.getByText("SENSEX", { exact: true }).count(), 0, "Account A must not see Account B's watchlist item.");

  // Simulate loss of the disposable browser's Neon Auth session credentials.
  // Clear the persisted browser credentials and cold-reload so the Auth client
  // starts without its previous in-memory session cache.
  const sessionDebug = await page.evaluate(() => ({
    visibilityState: document.visibilityState,
    localStorageKeys: Object.keys(localStorage),
    sessionStorageKeys: Object.keys(sessionStorage),
  }));
  const cookieNamesBefore = (await context.cookies()).map((cookie) => cookie.name);
  console.log("SESSION_LOSS_BEFORE=" + JSON.stringify({
    ...sessionDebug,
    cookieNames: cookieNamesBefore,
  }));

  await context.clearCookies();
  await page.evaluate(() => {
    localStorage.clear();
    sessionStorage.clear();
  });
  await page.reload({ waitUntil: "domcontentloaded", timeout: 60_000 });
  await page.locator("#accountButton").waitFor({ state: "visible", timeout: 30_000 });
  await page.waitForFunction(() => {
    const button = document.querySelector("#accountButton");
    return Boolean(button && button.textContent.trim() === "Sign in");
  }, undefined, { timeout: 20_000 });
  await ensurePopoverOpen(page);
  await page.locator("#accountForm").waitFor({ state: "visible", timeout: 20_000 });
  assert.equal(await page.locator(".accountSignedIn").count(), 0, "The account panel must not restore a session after browser credentials are cleared.");
  const remainingCookieCount = (await context.cookies()).length;
  assert.equal(remainingCookieCount, 0, "The disposable browser must have no remaining Auth cookies after credentials are cleared.");
  await ensurePortfolio(page);
  await page.getByRole("button", { name: "Load account list", exact: true }).click();
  await page.getByText("Sign in to save or load private account data.", { exact: true }).waitFor({ timeout: 20_000 });
  console.log("SESSION_LOSS_RECHECK=" + JSON.stringify({
    accountButtonText: (await page.locator("#accountButton").textContent())?.trim(),
    remainingCookieCount,
    privateWatchlistRequiresSignIn: true,
  }));

  assert.ok(requestCounts.auth >= 7, "Real Neon Auth endpoints, including session reconciliation, were not exercised as expected.");
  assert.ok(requestCounts.dataApi >= 14, "Real Neon Data API endpoints were not exercised as expected.");
  assert.deepEqual(pageErrors, [], "The real browser flow must not produce uncaught page errors.");

  console.log("PASS: real Neon sign-up/sign-in, dataset/experiment persistence across reload and app-process restart, two-user RLS isolation, and lost-session reconciliation.");
  console.log("Synthetic accounts created: 2. No real email addresses or passwords were used or printed.");
  await context.close();
}

try {
  await preflight();
  await runBrowserTest();
} finally {
  console.log("DISPOSABLE_VALIDATION_USER_IDS=" + JSON.stringify(createdUserIds));
  if (browser) await browser.close();
}
