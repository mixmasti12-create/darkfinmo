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
  await page.locator("#page-entity-core").waitFor({ state: "visible" });
  assert.equal(await page.locator("#page-entity-core").getAttribute("class"), "page active");
  assert.equal(await page.locator("#page-overview").getAttribute("class"), "page");
  assert.equal(await page.locator("#page-data-studio").getAttribute("class"), "page");
  assert.equal(await page.locator('#sidebar .nav button[data-page="entity-core"]').first().getAttribute("aria-current"), "page");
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
  const geometry = await page.evaluate(() => {
    const overlay = document.querySelector(".mobile-nav-backdrop");
    const drawer = document.querySelector("#sidebar");
    const overlayRect = overlay?.getBoundingClientRect();
    const drawerRect = drawer?.getBoundingClientRect();
    const x = window.innerWidth - 4;
    const y = Math.floor(window.innerHeight / 2);
    const hit = document.elementFromPoint(x, y);
    return {
      innerWidth: window.innerWidth,
      clientWidth: document.documentElement.clientWidth,
      overlay: overlayRect && { left: overlayRect.left, right: overlayRect.right, width: overlayRect.width, top: overlayRect.top, bottom: overlayRect.bottom, height: overlayRect.height },
      drawer: drawerRect && { left: drawerRect.left, right: drawerRect.right, width: drawerRect.width, top: drawerRect.top, bottom: drawerRect.bottom, height: drawerRect.height },
      hit: hit && { tag: hit.tagName, id: hit.id, className: typeof hit.className === "string" ? hit.className : "" },
      x,
      y,
    };
  });
  console.log("Mobile backdrop geometry: " + JSON.stringify(geometry));
  assert.ok(
    geometry.overlay && geometry.overlay.width > 0 && geometry.innerWidth > 0,
    "Mobile backdrop must cover a measurable viewport.",
  );
  assert.ok(
    geometry.drawer && geometry.drawer.right < geometry.innerWidth - 1,
    "The mobile drawer must leave a tappable area outside it: " + JSON.stringify(geometry),
  );
  assert.equal(
    geometry.hit?.className,
    "mobile-nav-backdrop",
    "The backdrop must receive pointer input outside the drawer: " + JSON.stringify(geometry),
  );
  await page.mouse.click(geometry.x, geometry.y);
  assert.equal(await menu.getAttribute("aria-expanded"), "false");
  assert.equal(await page.evaluate(() => document.activeElement?.id), "menuBtn");

  // Selecting a workspace closes the drawer and changes the active workspace.
  await menu.click();
  await page.getByRole("button", { name: "More tools", exact: true }).click();
  await page.locator('#sidebar .nav button[data-page="trading"]').click();
  await page.locator("#page-trading.page.active").waitFor({ state: "visible" });
  assert.equal(await menu.getAttribute("aria-expanded"), "false");
  assert.equal(await page.locator('#sidebar .nav button[data-page="trading"]').getAttribute("aria-current"), "page");
  await page.locator("#tradingIntelligenceMount").waitFor({ state: "visible" });

  await assertNoHorizontalOverflow(390);
  await assertNoHorizontalOverflow(320);

  // Basic accessibility checks on the mobile first screen, the navigation drawer and Trading Intelligence.
  await page.locator("#page-entity-core").evaluate((node) => {
    document.querySelectorAll(".page").forEach((pageNode) => pageNode.classList.toggle("active", pageNode === node));
  });
  // The page's 180 ms fade-in composites its dark surfaces against the
  // underlying light canvas while opacity is below 1. Axe must inspect the
  // settled UI, not an intermediate animation frame that does not represent
  // the rendered resting state users interact with.
  await page.locator("#page-entity-core").evaluate(async (node) => {
    await Promise.all(node.getAnimations({ subtree: true }).map((animation) =>
      animation.finished.catch(() => undefined),
    ));
  });
  await page.waitForFunction(() => {
    const node = document.querySelector("#page-entity-core");
    return node instanceof HTMLElement && getComputedStyle(node).opacity === "1";
  });
  const firstScreenAxe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  assert.equal(firstScreenAxe.violations.length, 0, "Mobile Entity Core accessibility violations: " + JSON.stringify(firstScreenAxe.violations.map(v => ({ id: v.id, impact: v.impact, nodes: v.nodes.slice(0, 20).map(n => ({ target: n.target, html: n.html.slice(0, 180), summary: n.failureSummary })) }))));

  await menu.click();
  const drawerAxe = await new AxeBuilder({ page }).include("#sidebar").withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  assert.equal(drawerAxe.violations.length, 0, "Mobile navigation accessibility violations: " + JSON.stringify(drawerAxe.violations.map(v => ({ id: v.id, impact: v.impact, nodes: v.nodes.length }))));
  await page.keyboard.press("Escape");

  assert.deepEqual(pageErrors, [], "Mobile navigation must not produce uncaught browser errors.");
  console.log("PASS: 390px/320px mobile layout, drawer open/close, backdrop, Escape, focus trap, workspace navigation, default Entity Core, and axe accessibility checks.");
} finally {
  await context.close();
  await browser.close();
}
