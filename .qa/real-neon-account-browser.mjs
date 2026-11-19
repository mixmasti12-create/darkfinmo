import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { chromium } from "playwright";

const appUrl = process.env.DARKFINMO_VALIDATION_URL;
const expectedAuthHost = process.env.NEON_VALIDATION_AUTH_HOST;
const expectedDataHost = process.env.NEON_VALIDATION_DATA_API_HOST;
const mainAuthHost = process.env.NEON_MAIN_AUTH_HOST;
const mainDataHost = process.env.NEON_MAIN_DATA_API_HOST;
const expectedRenderBranch = process.env.DARKFINMO_EXPECTED_RENDER_BRANCH;
const expectedRenderCommit = process.env.DARKFINMO_EXPECTED_RENDER_COMMIT;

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
  assert.equal(base.origin, "https://darkfinmo-preview.onrender.com", "The test must run only against the known Render preview domain.");

  const healthText = await fetchText(new URL("/api/health", base).toString(), "Preview health endpoint");
  const health = JSON.parse(healthText);
  assert.equal(health.status, "ok", "Preview health status must be ok.");
  assert.equal(health.mode, "demo", "This validation target must remain in demo mode.");
  assert.equal(health.authentication, "neon_auth_configured_not_e2e_verified", "Neon Auth must be configured before testing.");
  assert.equal(health.persistence, "neon_data_api_configured_not_e2e_verified", "Neon Data API must be configured before testing.");
  if (expectedRenderBranch) {
    assert.equal(health.release?.branch, expectedRenderBranch, "The running deployment branch does not match the expected preview branch.");
  }
  if (expectedRenderCommit && health.release?.commit) {
    assert.equal(health.release.commit, expectedRenderCommit, "The running preview is not the deployment prepared for this test.");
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

  await page.locator("#accountForm button[type=submit]").click();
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
    await page.getByRole("button", { name: "Portfolio Studio", exact: true }).click();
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

async function runBrowserTest() {
  browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    viewport: { width: 1280, height: 900 },
  });
  const page = await context.newPage();
  page.setDefaultTimeout(20_000);
  page.on("pageerror", (error) => pageErrors.push(error.message));
  page.on("request", (request) => {
    const url = request.url();
    if (url.includes(expectedAuthHost)) requestCounts.auth += 1;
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

  // Account A: real Neon sign-up, profile insert, account watchlist write.
  await createAccount(page, users[0]);
  await ensurePortfolio(page);
  await loadWatchlist(page);
  await waitForEmptyWatchlist(page);
  await addSymbol(page, "NIFTY 50");

  // Verify the browser session survives a real page reload.
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForFunction((name) => {
    const button = document.querySelector("#accountButton");
    return Boolean(button && button.textContent.includes("Account · " + name));
  }, users[0].name, { timeout: 30_000 });
  await page.locator("#accountButton").click();
  await page.getByText("Private profile: " + users[0].name, { exact: true }).waitFor({ timeout: 20_000 });
  await ensurePortfolio(page);
  await loadWatchlist(page);
  await page.locator(".account-watchlist-list").getByText("NIFTY 50", { exact: true }).waitFor({ timeout: 20_000 });

  // Account B must receive a separate profile and an empty RLS-scoped watchlist.
  await signOut(page);
  await createAccount(page, users[1]);
  await ensurePortfolio(page);
  await loadWatchlist(page);
  await waitForEmptyWatchlist(page);
  await addSymbol(page, "SENSEX");

  // Switch back to A; A must see only A's row, not B's SENSEX row.
  await signOut(page);
  await signIn(page, users[0]);
  await ensurePortfolio(page);
  await loadWatchlist(page);
  const aRows = page.locator(".account-watchlist-list");
  await aRows.getByText("NIFTY 50", { exact: true }).waitFor({ timeout: 20_000 });
  assert.equal(await aRows.getByText("SENSEX", { exact: true }).count(), 0, "Account A must not see Account B's watchlist item.");

  await signOut(page);

  assert.ok(requestCounts.auth >= 6, "Real Neon Auth endpoints were not exercised as expected.");
  assert.ok(requestCounts.dataApi >= 6, "Real Neon Data API endpoints were not exercised as expected.");
  assert.deepEqual(pageErrors, [], "The real browser flow must not produce uncaught page errors.");

  console.log("PASS: real Neon sign-up/sign-in, profile persistence, reload, sign-out, watchlist CRUD and two-user RLS isolation.");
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
