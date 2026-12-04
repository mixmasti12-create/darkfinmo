import assert from "node:assert/strict";
import { chromium } from "playwright";

const baseUrl = (process.env.DARKFINMO_BASE_URL || "http://127.0.0.1:4173/").replace(/\/+$/, "");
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

async function assertNoHorizontalOverflow() {
  const metrics = await page.evaluate(() => ({
    viewport: document.documentElement.clientWidth,
    document: document.documentElement.scrollWidth,
  }));
  assert.ok(
    metrics.document - metrics.viewport <= 2,
    "Entity Core chat must not overflow horizontally: " + JSON.stringify(metrics),
  );
}

try {
  const response = await page.goto(baseUrl, { waitUntil: "domcontentloaded" });
  assert.equal(response?.status(), 200, "Entity Core test target must return HTTP 200.");
  await page.locator(".entity-chat").waitFor({ state: "visible" });
  await page.getByRole("textbox", { name: "Message Entity Core" }).waitFor({ state: "visible" });
  await page.getByText("What are we working on?", { exact: true }).waitFor({ state: "visible" });

  const modelStatus = await page.locator(".entity-chat-model").innerText();
  assert.match(modelStatus, /No model loaded/i, "A fresh browser profile should not silently start a local model.");

  await page.getByRole("textbox", { name: "Message Entity Core" })
    .fill("Explain what a mutex is in programming.");
  await page.getByRole("button", { name: "Send ↑", exact: true }).click();

  const trace = page.locator('[aria-label="Task execution trace"]');
  await trace.waitFor({ state: "visible" });
  await trace.getByText(/This request is waiting for an explicitly loaded local model/i).waitFor({ state: "visible" });

  const eventTypes = await trace.locator("li .entity-chat-execution-trace-meta span").allTextContents();
  assert.ok(eventTypes.some((value) => value.includes("task planned")), "Trace records the original plan event.");
  assert.ok(eventTypes.some((value) => value.includes("task started")), "Trace records task start.");
  assert.ok(eventTypes.some((value) => value.includes("step started")), "Trace records executor start.");
  assert.ok(eventTypes.some((value) => value.includes("task waiting")), "Trace records the real waiting state.");
  assert.ok(eventTypes.some((value) => value.includes("capability progress")), "Trace records in-handler checkpoints.");

  const recentActivity = page.locator(".entity-chat-recent-tasks");
  await recentActivity.waitFor({ state: "visible" });
  assert.match(await recentActivity.innerText(), /waiting-for-input/i, "The task ledger preserves the waiting status.");

  await assertNoHorizontalOverflow();

  // The conversation and task trace must survive a same-profile page reload.
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.locator(".entity-chat").waitFor({ state: "visible" });
  const userRequestMessage = page.locator(".entity-chat-message.is-user").filter({
    hasText: "Explain what a mutex is in programming.",
  });
  await userRequestMessage.waitFor({ state: "visible" });
  assert.equal(await userRequestMessage.count(), 1, "The originating user request is present exactly once in the transcript.");
  await page.locator('[aria-label="Task execution trace"]').waitFor({ state: "visible" });
  const restoredEvents = await page.locator('[aria-label="Task execution trace"] li .entity-chat-execution-trace-meta span').allTextContents();
  assert.ok(restoredEvents.some((value) => value.includes("task waiting")), "The saved task trace survives reload.");

  // A new conversation must not display another conversation's execution events.
  await page.getByRole("button", { name: "+ New chat", exact: true }).click();
  await page.getByText("What are we working on?", { exact: true }).waitFor({ state: "visible" });
  assert.equal(await page.locator('[aria-label="Task execution trace"]').count(), 0,
    "A new conversation must not inherit another conversation's trace.");

  await assertNoHorizontalOverflow();
  assert.deepEqual(pageErrors, [], "Entity Core chat must not produce uncaught browser errors.");
  console.log("PASS: Entity Core chat request, universal task lifecycle, waiting state, visible trace, reload persistence, conversation scoping and mobile overflow.");
} finally {
  await context.close();
  await browser.close();
}
