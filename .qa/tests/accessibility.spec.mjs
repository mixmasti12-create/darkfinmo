import AxeBuilder from "@axe-core/playwright";
import { test, expect } from "@playwright/test";

const pageIds = [
  "overview",
  "markets",
  "analysis",
  "council",
  "paper",
  "learning",
  "data-studio",
  "portfolio",
  "research",
  "risk",
  "settings",
];

test("primary screens meet WCAG A/AA contrast checks in dark and light themes", async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  const pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));

  await page.emulateMedia({ reducedMotion: "reduce" });
  const response = await page.goto("/", { waitUntil: "load", timeout: 45_000 });
  expect(response, "The preview homepage must return a response").not.toBeNull();
  expect(response.status()).toBe(200);
  await expect(page.locator("#globalSearch")).toBeVisible();

  const findings = [];
  for (const theme of ["dark", "light"]) {
    const shouldBeLight = theme === "light";
    const isLight = await page.locator("body").evaluate((element) => element.classList.contains("light"));
    if (isLight !== shouldBeLight) {
      await page.locator("#themeBtn").click();
    }
    await expect.poll(() => page.locator("body").evaluate((element) => element.classList.contains("light")))
      .toBe(shouldBeLight);

    for (const pageId of pageIds) {
      const navItem = page.locator('#sidebar .nav button[data-page="' + pageId + '"]');

      if (testInfo.project.name.startsWith("mobile-")) {
        const isOpen = await page.locator("#sidebar").evaluate((element) => element.classList.contains("open"));
        if (!isOpen) await page.locator("#menuBtn").click();
        await navItem.click();
        await expect(page.locator("#sidebar")).not.toHaveClass(/open/);
      } else {
        await navItem.click();
      }

      await expect(page.locator("#page-" + pageId)).toHaveClass(/active/);
      await expect.poll(() => page.locator("#page-" + pageId).evaluate((element) => getComputedStyle(element).opacity), { timeout: 5_000 }).toBe("1");
      const result = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
        .analyze();

      findings.push({
        theme,
        page: pageId,
        violations: result.violations.map((violation) => ({
          id: violation.id,
          impact: violation.impact,
          help: violation.help,
          nodes: violation.nodes.map((node) => ({
            target: node.target,
            summary: node.failureSummary,
          })),
        })),
      });
    }
  }

  const all = findings.flatMap((entry) =>
    entry.violations.map((violation) => ({ ...violation, page: entry.page, theme: entry.theme }))
  );
  const severe = all.filter((item) => item.impact === "critical" || item.impact === "serious");

  console.log("ACCESSIBILITY_AUDIT=" + JSON.stringify(findings));
  expect(severe, "Critical/serious WCAG A/AA violations by screen and theme").toEqual([]);
  expect(pageErrors, "Accessibility traversal should not cause JavaScript exceptions").toEqual([]);
});
