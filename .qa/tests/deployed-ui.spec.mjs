import { test, expect } from "@playwright/test";

const expectedCommit = process.env.DARKFINMO_EXPECTED_COMMIT || "62942dbec4c50ec1a78b31eb8794c7380fa6736a";

async function openDashboard(page) {
  const pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));

  const response = await page.goto("/", { waitUntil: "load", timeout: 120_000 });
  expect(response, "The deployed homepage must return a document response").not.toBeNull();
  expect(response.status()).toBe(200);
  await expect(page.locator("#globalSearch")).toBeVisible();
  await expect(page.locator("#sidebar .nav button[data-page='analysis']")).toBeVisible();
  await expect(page.locator("#page-overview")).toHaveClass(/active/);
  expect(await page.title()).toMatch(/DarkFinmo/i);

  return pageErrors;
}

test("deployed health endpoint reports the expected demo revision", async ({ request }) => {
  const response = await request.get("/api/health", { timeout: 120_000 });
  expect(response.status()).toBe(200);

  const health = await response.json();
  expect(health.service).toBe("darkfinmo-web");
  expect(health.status).toBe("ok");
  expect(health.mode).toBe("demo");
  expect(health.liveTrading).toBe(false);
  expect(health.release?.branch).toBe("feat/phase1-react-vite-nav-shell");
  expect(health.release?.commit).toBe(expectedCommit);
});

test("navigation and core layout work at this project's viewport", async ({ page }, testInfo) => {
  const pageErrors = await openDashboard(page);
  const viewportWidth = testInfo.project.use.viewport?.width ?? 1440;

  const hasNoHorizontalOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth <= window.innerWidth
  );
  expect(hasNoHorizontalOverflow, `Unexpected horizontal overflow at ${viewportWidth}px`).toBe(true);

  if (testInfo.project.name === "mobile-chromium") {
    await expect(page.locator("#menuBtn")).toBeVisible();
  } else {
    await page.locator("#sidebar .nav button[data-page='analysis']").click();
    await expect(page.locator("#page-analysis")).toHaveClass(/active/);
    await expect(page.locator("#crumbTitle")).toContainText("One-Click Analysis");
  }

  expect(pageErrors, "The page should not raise uncaught JavaScript exceptions").toEqual([]);
});

test("mobile navigation opens, closes accessibly, and navigates", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "mobile-chromium", "This interaction is specific to the mobile viewport.");

  const pageErrors = await openDashboard(page);
  const menuButton = page.locator("#menuBtn");
  const sidebar = page.locator("#sidebar");
  const backdrop = page.locator(".mobile-nav-backdrop");

  await expect(menuButton).toBeVisible();
  await expect(menuButton).toHaveAttribute("aria-expanded", "false");

  await menuButton.click();
  await expect(sidebar).toHaveClass(/open/);
  await expect(menuButton).toHaveAttribute("aria-expanded", "true");
  await expect(backdrop).toBeVisible();
  await expect(page.locator("[data-mobile-nav-close]")).toBeFocused();

  await page.keyboard.press("Escape");
  await expect(sidebar).not.toHaveClass(/open/);
  await expect(menuButton).toHaveAttribute("aria-expanded", "false");
  await expect(menuButton).toBeFocused();

  await menuButton.click();
  await page.locator("#sidebar .nav button[data-page='analysis']").click();
  await expect(page.locator("#page-analysis")).toHaveClass(/active/);
  await expect(sidebar).not.toHaveClass(/open/);
  await expect(menuButton).toHaveAttribute("aria-expanded", "false");

  expect(pageErrors, "The page should not raise uncaught JavaScript exceptions").toEqual([]);
});
