import assert from "node:assert/strict";
import { chromium } from "playwright";
import AxeBuilder from "@axe-core/playwright";

const baseUrl = (process.env.DARKFINMO_MOBILE_URL || "http://127.0.0.1:4173/").replace(/\/+$/, "");
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({
  viewport: { width: 390, height: 844 },
  isMobile: true,
  hasTouch: true,
  deviceScaleFactor: 2,
});
const page = await context.newPage();
page.setDefaultTimeout(15_000);
const pageErrors = [];
page.on("pageerror", (error) => pageErrors.push(error.message));

async function assertNoHorizontalOverflow(width) {
  await page.setViewportSize({ width, height: 844 });
  await page.waitForTimeout(150);
  const metrics = await page.evaluate(() => ({
    viewport: document.documentElement.clientWidth,
    document: document.documentElement.scrollWidth,
    body: document.body.scrollWidth,
  }));
  assert.ok(
    metrics.document - metrics.viewport <= 2,
    "Unexpected document horizontal overflow at " + width + "px: " + JSON.stringify(metrics),
  );
}

try {
  const response = await page.goto(baseUrl, { waitUntil: "domcontentloaded" });
  assert.equal(response?.status(), 200, "Mobile test target must return HTTP 200.");

  const menu = page.locator("#menuBtn");
  const sidebar = page.locator("#sidebar");
  const workspace = page.locator(".workspace");
  const backdrop = page.locator(".mobile-nav-backdrop");
  const closeButton = page.locator("#sidebar [data-mobile-nav-close]");
  const activePage = page.locator(".page.active");

  await menu.waitFor({ state: "visible" });
  await page.locator("#page-data-studio").waitFor({ state: "visible" });
  assert.equal(await page.locator("#page-data-studio").getAttribute("class"), "page active");
  assert.equal(await page.locator("#page-overview").getAttribute("class"), "page");
  assert.equal(await menu.getAttribute("aria-expanded"), "false");
  assert.equal(await sidebar.getAttribute("aria-hidden"), "true");
  assert.equal(await sidebar.evaluate((node) => node.inert), true);
  assert.equal(await workspace.evaluate((node) => node.inert), false);
  assert.equal(await backdrop.isVisible(), false);

  await assertNoHorizontalOverflow(390);
  await assertNoHorizontalOverflow(320);

  // Open the drawer and verify focus, background inertness, and ARIA state.
  await menu.click();
  await closeButton.waitFor({ state: "visible" });
  assert.equal(await menu.getAttribute("aria-expanded"), "true");
  assert.equal(await sidebar.getAttribute("aria-hidden"), "false");
  assert.equal(await sidebar.evaluate((node) => node.inert), false);
  assert.equal(await workspace.evaluate((node) => node.inert), true);
  assert.equal(await backdrop.isVisible(), true);
  assert.equal(await page.locator("body").evaluate((node) => node.classList.contains("mobile-nav-open")), true);
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("data-mobile-nav-close")), "true");

  // The focus trap wraps in both directions while the drawer is open.
  await page.keyboard.press("Shift+Tab");
  assert.equal(
    await page.evaluate(() => document.activeElement?.getAttribute("data-page")),
    "settings",
    "Shift+Tab from the first drawer control must wrap to the last control.",
  );
  await page.keyboard.press("Tab");
  assert.equal(
    await page.evaluate(() => document.activeElement?.getAttribute("data-mobile-nav-close")),
    "true",
    "Tab from the final drawer control must wrap to the close control.",
  );

  // Escape closes the drawer and restores focus to the menu control.
  await page.keyboard.press("Escape");
  assert.equal(await menu.getAttribute("aria-expanded"), "false");
  assert.equal(await sidebar.getAttribute("aria-hidden"), "true");
  assert.equal(await workspace.evaluate((node) => node.inert), false);
  assert.equal(await backdrop.isVisible(), false);
  assert.equal(await page.evaluate(() => document.activeElement?.id), "menuBtn");

  // Backdrop tap also closes the drawer and restores focus.
  await menu.click();
  await backdrop.waitFor({ state: "visible" });
  const backdropBox = await backdrop.boundingBox();
  const drawerBox = await sidebar.boundingBox();
  assert.ok(backdropBox && drawerBox, "Mobile backdrop and drawer must have measurable bounds.");
  assert.ok(
    drawerBox.right < backdropBox.width - 8,
    "The mobile drawer must leave a tappable backdrop area beside it.",
  );
  const backdropTapX = Math.min(
    backdropBox.width - 4,
    Math.ceil(drawerBox.right + 4),
  );
  assert.ok(backdropTapX > drawerBox.right, "Backdrop tap must land outside the open drawer.");
  await backdrop.click({
    position: { x: backdropTapX, y: Math.floor(backdropBox.height / 2) },
  });
  assert.equal(await menu.getAttribute("aria-expanded"), "false");
  assert.equal(await page.evaluate(() => document.activeElement?.id), "menuBtn");

  // Selecting a workspace closes the drawer and changes the active workspace.
  await menu.click();
  await page.locator('#sidebar .nav button[data-page="trading"]').click();
  await page.locator("#page-trading.page.active").waitFor({ state: "visible" });
  assert.equal(await menu.getAttribute("aria-expanded"), "false");
  assert.equal(await page.locator('#sidebar .nav button[data-page="trading"]').getAttribute("aria-current"), "page");
  await page.locator("#tradingIntelligenceMount").waitFor({ state: "visible" });

  await assertNoHorizontalOverflow(390);
  await assertNoHorizontalOverflow(320);

  // Basic accessibility checks on the mobile first screen, the navigation drawer and Trading Intelligence.
  await page.locator("#page-data-studio").evaluate((node) => {
    document.querySelectorAll(".page").forEach((pageNode) => pageNode.classList.toggle("active", pageNode === node));
  });
  const firstScreenAxe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  assert.equal(firstScreenAxe.violations.length, 0, "Mobile Data Studio accessibility violations: " + JSON.stringify(firstScreenAxe.violations.map(v => ({ id: v.id, impact: v.impact, nodes: v.nodes.length }))));

  await menu.click();
  const drawerAxe = await new AxeBuilder({ page }).include("#sidebar").withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  assert.equal(drawerAxe.violations.length, 0, "Mobile navigation accessibility violations: " + JSON.stringify(drawerAxe.violations.map(v => ({ id: v.id, impact: v.impact, nodes: v.nodes.length }))));
  await page.keyboard.press("Escape");

  assert.deepEqual(pageErrors, [], "Mobile navigation must not produce uncaught browser errors.");
  console.log("PASS: 390px/320px mobile layout, drawer open/close, backdrop, Escape, focus trap, workspace navigation, default Data Studio, and axe accessibility checks.");
} finally {
  await context.close();
  await browser.close();
}
