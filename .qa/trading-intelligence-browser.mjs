import assert from "node:assert/strict";
import { chromium } from "playwright";
import AxeBuilder from "@axe-core/playwright";

const baseURL = process.env.DARKFINMO_BASE_URL || "http://127.0.0.1:4173";
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
const page = await context.newPage();
const pageErrors = [];
const postRequests = [];
const scriptRequests = new Set();

page.on("pageerror", (error) => pageErrors.push(error.message));
page.on("request", (request) => {
  if (request.method() === "POST") postRequests.push(request.url());
  if (request.method() === "GET" && request.resourceType() === "script") scriptRequests.add(request.url());
});

function buildSyntheticOhlcvCsv(count = 180) {
  const rows = ["timestamp,symbol,exchange,open,high,low,close,volume"];
  for (let index = 0; index < count; index += 1) {
    const date = new Date(Date.UTC(2025, 0, index + 1)).toISOString().slice(0, 10);
    const close = 100 + index * 1.2 + Math.sin(index / 3) * 0.4;
    const open = close - 0.2;
    const high = close + 1;
    const low = close - 1;
    rows.push([
      date,
      "TREND",
      "NSE",
      open.toFixed(4),
      high.toFixed(4),
      low.toFixed(4),
      close.toFixed(4),
      10000 + index * 10,
    ].join(","));
  }
  return rows.join("\n");
}

try {
  await page.goto(baseURL, { waitUntil: "networkidle" });
  const initialScriptRequests = new Set(scriptRequests);
  assert.ok(initialScriptRequests.size >= 1, "the initial application scripts should load");
  assert.match(
    await page.locator("#tradingIntelligenceMount").textContent(),
    /Open Forecast Intelligence to load this workspace/,
    "the trading workspace should remain a lightweight placeholder before navigation",
  );

  await page.getByRole("button", { name: "More tools", exact: true }).click();
  await page.getByRole("button", { name: "Forecast Intelligence", exact: true }).click();
  await page.locator("#page-trading").waitFor({ state: "visible" });
  await page.getByRole("heading", { name: "Forecast Intelligence", exact: true }).waitFor();
  const deferredScripts = [...scriptRequests].filter((url) => !initialScriptRequests.has(url));
  assert.ok(deferredScripts.length >= 1, "Forecast Intelligence should load a deferred script chunk only after its page is opened");

  await page.locator(".ti-file-button input[type=file]").setInputFiles({
    name: "synthetic-nse-ohlcv.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(buildSyntheticOhlcvCsv(), "utf8"),
  });
  await page.waitForFunction(() =>
    document.querySelector(".ti-source-meta") || document.querySelector(".ti-error"),
    null,
    { timeout: 15000 },
  );
  assert.ok(
    await page.locator(".ti-source-meta").count(),
    "Standard OHLCV import failed: " + await page.locator(".ti-import-status").innerText() +
      " " + await page.locator(".ti-error").allInnerTexts().then((items) => items.join(" ")),
  );
  assert.match(await page.locator(".ti-source-meta").innerText(), /180 bars/);
  assert.match(await page.locator(".ti-source-meta").innerText(), /User-supplied \/ unverified/);
  const exactChart = page.locator(".ti-price-chart");
  await exactChart.waitFor();
  await exactChart.locator(".ti-price-chart-canvas canvas").first().waitFor();
  assert.match(await exactChart.innerText(), /TREND.*price chart/);
  assert.match(await exactChart.locator(".ti-price-chart-values").innerText(), /O\s+\d[\s\S]*H\s+\d[\s\S]*L\s+\d[\s\S]*C\s+\d/);
  assert.match(await exactChart.locator(".ti-price-chart-attribution").innerText(), /TradingView Lightweight Charts/);
  assert.ok(await exactChart.locator(".ti-price-chart-canvas canvas").count() >= 1,
    "TradingView Lightweight Charts should render a canvas from the imported OHLCV rows");
  const expectedClose = Number((100 + 179 * 1.2 + Math.sin(179 / 3) * 0.4).toFixed(4));
  const expectedCloseLabel = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 6 }).format(expectedClose);
  assert.ok(
    (await exactChart.locator(".ti-price-chart-values").innerText()).includes(expectedCloseLabel),
    "the chart's latest close should match the last source CSV observation exactly",
  );

  await page.getByLabel("Historical file format").selectOption("google-sheets");
  await page.getByLabel("Google Finance ticker").fill("MSFT");
  await page.getByLabel("Google Finance exchange prefix").fill("NASDAQ");
  await page.getByText(/GOOGLEFINANCE\("NASDAQ:MSFT"/).waitFor();
  const googleFinanceCsv = [
    "Date,Open,High,Low,Close,Volume",
    "2026-11-25,100,102,99,101,1000",
    "2026-11-26,101,103,100,102,1200",
  ].join("\n");
  await page.locator(".ti-file-button input[type=file]").setInputFiles({
    name: "google-finance-msft.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(googleFinanceCsv, "utf8"),
  });
  await page.waitForFunction(() =>
    document.querySelector(".ti-source-meta")?.textContent?.includes("Google Sheets · NASDAQ:MSFT") === true ||
      document.querySelector(".ti-error") !== null,
    null,
    { timeout: 15000 },
  );
  assert.ok(
    await page.locator(".ti-source-meta").textContent().then((value) => value?.includes("Google Sheets · NASDAQ:MSFT")),
    "Google Sheets CSV import failed: " + await page.locator(".ti-import-status").innerText() +
      " " + await page.locator(".ti-error").allInnerTexts().then((items) => items.join(" ")),
  );
  assert.match(await page.locator(".ti-source-meta").innerText(), /2 bars/);
  assert.equal(await page.getByRole("combobox", { name: "Active instrument" }).inputValue(), JSON.stringify(["MSFT", "NASDAQ"]));
  assert.equal(await page.getByLabel("Bar interval (self-declared)").inputValue(), "1d");
  assert.match(await page.locator(".ti-import-status").innerText(), /manually exported Google Sheets CSV/i);

  await page.getByLabel("Historical file format").selectOption("nse-udiff");
  const udiffHeader = "TradDt,Sgmt,FinInstrmTp,TckrSymb,SctySrs,OpnPric,HghPric,LwPric,ClsPric,TtlTradgVol,ISIN,FinInstrmNm";
  const udiffRow1 = "2026-11-25,CM,STK,TCS,EQ,3199,3202,3198,3200,1000,INE467B01029,Tata Consultancy Services Limited";
  const udiffRow2 = "2026-11-26,CM,STK,TCS,EQ,3204,3212,3201,3210,1100,INE467B01029,Tata Consultancy Services Limited";
  await page.locator(".ti-file-button input[type=file]").setInputFiles([
    { name: "nse-bhavcopy-2026-11-25.csv", mimeType: "text/csv", buffer: Buffer.from(udiffHeader + "\n" + udiffRow1 + "\n") },
    { name: "nse-bhavcopy-2026-11-26.csv", mimeType: "text/csv", buffer: Buffer.from(udiffHeader + "\n" + udiffRow2 + "\n") },
  ]);
  await page.waitForFunction(() =>
    document.querySelector(".ti-source-meta")?.textContent?.includes("2 bars") === true ||
      document.querySelector(".ti-error") !== null,
    null,
    { timeout: 15000 },
  );
  assert.ok(
    await page.locator(".ti-source-meta").count(),
    "NSE UDiFF import failed: " + await page.locator(".ti-import-status").innerText() +
      " " + await page.locator(".ti-error").allInnerTexts().then((items) => items.join(" ")),
  );
  assert.match(await page.locator(".ti-source-meta").innerText(), /2 bars/);
  assert.equal(await page.getByRole("combobox", { name: "Active instrument" }).inputValue(), JSON.stringify(["TCS", "NSE"]));
  assert.equal(await page.getByLabel("Bar interval (self-declared)").inputValue(), "1d");
  assert.match(await page.locator(".ti-source-declaration").innerText(), /user assertions only/i);
  assert.match(await page.locator(".ti-source-meta").innerText(), /user-supplied \/ unverified/i);

  // Previous imports disable the file input until React has committed the completed state.
  await page.waitForFunction(() => {
    const input = document.querySelector(".ti-file-button input[type=file]");
    return input instanceof HTMLInputElement && !input.disabled;
  }, null, { timeout: 10000 });
  await page.getByLabel("Historical file format").selectOption("bse-udiff");
  await page.waitForFunction(() => {
    const format = document.querySelector('select[aria-label="Historical file format"]');
    const input = document.querySelector(".ti-file-button input[type=file]");
    return format?.value === "bse-udiff" &&
      input instanceof HTMLInputElement && input.multiple && !input.disabled;
  }, null, { timeout: 10000 });

  const bseRow1 = "2026-11-25,CM,STK,RELIANCE,A,1300,1310,1295,1305,220000,INE002A01018,RELIANCE INDUSTRIES LTD.";
  const bseRow2 = "2026-11-26,CM,STK,RELIANCE,A,1305,1320,1300,1315,240000,INE002A01018,RELIANCE INDUSTRIES LTD.";
  await page.locator(".ti-file-button input[type=file]").setInputFiles([
    { name: "bse-bhavcopy-2026-11-25.csv", mimeType: "text/csv", buffer: Buffer.from(udiffHeader + "\n" + bseRow1 + "\n") },
    { name: "bse-bhavcopy-2026-11-26.csv", mimeType: "text/csv", buffer: Buffer.from(udiffHeader + "\n" + bseRow2 + "\n") },
  ]);
  await page.waitForFunction(() => {
    const input = document.querySelector(".ti-file-button input[type=file]");
    const status = document.querySelector(".ti-import-status");
    const error = document.querySelector(".ti-error");
    const completed = input instanceof HTMLInputElement && input.value === "" &&
      status instanceof HTMLElement && /2 daily bar\(s\).*BSE UDiFF file\(s\)/i.test(status.textContent ?? "");
    return completed || (error instanceof HTMLElement && Boolean(error.textContent?.trim()));
  }, null, { timeout: 15000 });
  const bseError = await page.locator(".ti-error").allInnerTexts().then((items) => items.join(" "));
  const bseStatus = await page.locator(".ti-import-status").innerText();
  assert.match(
    bseStatus,
    /2 daily bar\(s\).*BSE UDiFF file\(s\)/i,
    "BSE UDiFF import did not complete. Status: " + bseStatus + " Error: " + bseError,
  );
  assert.equal(
    await page.getByRole("combobox", { name: "Active instrument" }).inputValue(),
    JSON.stringify(["RELIANCE", "BSE"]),
    "BSE UDiFF import did not select the BSE instrument. Status: " + bseStatus + " Error: " + bseError,
  );
  assert.match(await page.locator(".ti-source-meta").innerText(), /2 bars/);
  assert.equal(await page.getByRole("combobox", { name: "Active instrument" }).inputValue(), JSON.stringify(["RELIANCE", "BSE"]));
  assert.equal(await page.getByLabel("Bar interval (self-declared)").inputValue(), "1d");
  assert.match(await page.locator(".ti-import-status").innerText(), /0 unsupported series\/group row\(s\)/);
  assert.match(await page.locator(".ti-source-declaration").innerText(), /user assertions only/i);

  await page.getByLabel("Historical file format").selectOption("standard");
  await page.locator(".ti-file-button input[type=file]").setInputFiles({
    name: "synthetic-nse-ohlcv.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(buildSyntheticOhlcvCsv(), "utf8"),
  });
  await page.waitForFunction(
    () => document.querySelector(".ti-source-meta")?.textContent?.includes("180 bars") === true,
    null,
    { timeout: 15000 },
  );
  assert.match(await page.locator(".ti-source-meta").innerText(), /180 bars/);
  const intervalInput = page.getByLabel("Bar interval (self-declared)");
  assert.equal(await intervalInput.inputValue(), "");
  assert.match(await page.locator(".ti-source-meta").innerText(), /Interval: not declared/);
  await intervalInput.fill("5m");
  assert.match(await page.locator(".ti-source-meta").innerText(), /Interval: 5m/);
  assert.match(
    await page.locator("label.ti-adjustment-field").filter({ hasText: "Bar interval (self-declared)" }).innerText(),
    /not inferred from timestamps/i,
  );
  assert.equal(
    await page.getByRole("combobox", { name: "Active instrument" }).inputValue(),
    JSON.stringify(["TREND", "NSE"]),
    "the selected instrument is keyed by both ticker and exchange",
  );
  await page.getByLabel("Data source / publisher").fill("Browser fixture provider");
  await page.getByLabel("Source URL or document reference").fill("https://provider.example.test/download/market-data");
  assert.equal(await page.locator(".ti-price-chart-meta a").getAttribute("href"),
    "https://provider.example.test/download/market-data");
  await page.getByLabel("Source URL or document reference").fill("javascript:alert(1)");
  assert.equal(await page.locator(".ti-price-chart-meta a").count(), 0,
    "non-HTTPS source references must not become clickable chart links");
  await page.getByLabel("Source URL or document reference").fill("https://provider.example.test/download/market-data");
  await page.getByLabel("Your declared usage basis").selectOption("public_display_permission_claimed");
  await page.getByLabel("Agreement or rights-evidence reference").fill("Licence schedule section 3.1");
  assert.equal(await page.getByLabel("Your declared usage basis").inputValue(), "public_display_permission_claimed");
  assert.match(await page.locator(".ti-source-declaration").innerText(), /user assertions only/i);
  assert.match(await page.locator(".ti-source-declaration").innerText(), /does not authenticate the publisher/i);
  const adjustmentSelector = page.getByRole("combobox", { name: "Corporate-action treatment (self-declared)" });
  assert.equal(await adjustmentSelector.inputValue(), "unknown_unverified");
  await adjustmentSelector.selectOption("split_adjusted");
  assert.equal(await adjustmentSelector.inputValue(), "split_adjusted");

  const corporateActionEditor = page.getByRole("textbox", { name: "Corporate-action event JSON" });
  await corporateActionEditor.fill(JSON.stringify([{
    type: "split",
    symbol: "TREND",
    exchange: "NSE",
    exDate: "2025-02-15",
    newShares: 2,
    oldShares: 1,
    sourceName: "Browser fixture issuer notice",
    sourceReference: "QA fixture only"
  }]));
  await page.getByRole("button", { name: "Apply events from original CSV", exact: true }).click();
  const corporateActionResult = page.locator(".ti-corporate-action-result");
  await corporateActionResult.waitFor();
  assert.match(await corporateActionResult.innerText(), /User-supplied \/ unverified/);
  assert.match(await corporateActionResult.innerText(), /1 event\(s\) applied/);
  assert.match(await corporateActionResult.innerText(), /0\.50000000/);
  assert.match(await corporateActionResult.innerText(), /45 pre-ex-date bar\(s\)/);
  await page.getByRole("button", { name: "Reset to raw CSV", exact: true }).click();
  await corporateActionResult.waitFor({ state: "detached" });
  assert.equal(await adjustmentSelector.inputValue(), "unknown_unverified");
  assert.match(await page.locator(".ti-import-status").innerText(), /Restored all imported OHLCV bars to their original CSV values/);

  assert.equal(await page.locator(".ti-table-wrap").count(), 1, "scanner should show a real table when the synthetic trend triggers rules");
  assert.ok(await page.locator(".ti-table-wrap tbody tr").count() >= 1, "synthetic uptrend should trigger the 20-bar breakout rule");

  const tradingAccessibility = await new AxeBuilder({ page })
    .include(".trading-intelligence")
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  assert.deepEqual(
    tradingAccessibility.violations.map((violation) => ({
      id: violation.id,
      impact: violation.impact,
      description: violation.description,
      nodes: violation.nodes.map((node) => node.target),
    })),
    [],
    "Forecast Intelligence should have no WCAG 2.1 AA axe violations",
  );

  await page.getByRole("button", { name: "Strategy Lab", exact: true }).click();
  await page.getByRole("button", { name: "Run chronological backtest", exact: true }).click();
  await page.getByText("Completed trades", { exact: true }).waitFor({ timeout: 15000 });
  const backtestRows = await page.locator(".ti-panel .ti-table tbody tr").count();
  assert.ok(backtestRows >= 1, "strategy backtest should produce historical trades on the deterministic synthetic series");
  await page.getByRole("heading", { name: "Market regime analysis", exact: true }).waitFor();

  await page.getByRole("button", { name: "Run walk-forward evaluation", exact: true }).first().click();
  await page.getByText("Forward folds", { exact: true }).waitFor({ timeout: 15000 });
  assert.ok(await page.getByText("Out-of-sample trades", { exact: true }).count() === 1);
  assert.ok(await page.locator(".ti-simulation-box .ti-table tbody tr").count() >= 1);

  await page.getByRole("button", { name: "Run Time Machine", exact: true }).click();
  await page.getByText("Median outcome", { exact: true }).waitFor({ timeout: 15000 });
  assert.ok(await page.getByText("95th percentile drawdown", { exact: true }).count() === 1);

  await page.locator(".ti-tabs").getByRole("button", { name: "Decision Research", exact: true }).click();
  await page.getByLabel("Comparable strategy trial-return matrix JSON").fill("{invalid json");
  await page.getByRole("button", { name: "Validate trial matrix", exact: true }).click();
  assert.match(await page.getByLabel("Comparable strategy trial-return matrix JSON").inputValue(), /invalid json/);
  assert.match(await page.locator(".ti-holdout-audit").innerText(), /JSON|Unexpected|position/i, "invalid trial matrix input must be rejected before it can count as complete evidence");
  await page.getByRole("button", { name: "Run decision research", exact: true }).click();
  await page.locator(".ti-panel .ti-table tbody tr").first().waitFor({ timeout: 15000 });
  assert.equal(await page.locator(".ti-panel .ti-table tbody tr").count(), 3, "decision research should show separate 1-, 5- and 20-bar assessments");
  assert.match(await page.locator(".ti-panel").innerText(), /Validation UP\/DOWN\/HOLD/, "the decision report should show per-class walk-forward counts");
  assert.match(await page.locator(".ti-panel").innerText(), /Final holdout UP\/DOWN\/HOLD/, "the report should show separate final-holdout class counts");
  assert.match(await page.locator(".ti-panel").innerText(), /UP, DOWN and HOLD each need at least 20 settled outcomes in the training set, validation set and separate 20% final holdout/i, "the UI should disclose the hard per-class evidence floor");
  assert.equal(await page.locator(".ti-panel .ti-table tbody tr").getByText("ABSTAIN", { exact: true }).count(), 3, "one-directional synthetic data must not bypass the UP/DOWN/HOLD evidence gate");
  await page.locator(".ti-details summary").filter({ hasText: "Method, validation windows and limitations" }).click();
  const decisionDetails = await page.locator(".ti-details").innerText();
  assert.match(decisionDetails, /Non-overlapping validation stride/, "the report should explain the horizon-spaced validation protocol");
  assert.match(decisionDetails, /final holdout/i, "the report should disclose the separate final holdout");
  assert.match(decisionDetails, /Frozen training outcomes end at bar index/, "the report should disclose the holdout training cutoff");
  assert.match(decisionDetails, /missing trial count/i, "the report should block an unvalidated or missing strategy trial matrix");
  assert.match(decisionDetails, /do not calculate a Deflated Sharpe Ratio or Probability of Backtest Overfitting/i, "the report must not claim uncalculated multiple-testing corrections");
  assert.match(decisionDetails, /class calibration gaps/, "the report should expose class-wise calibration diagnostics");
  assert.match(decisionDetails, /insufficient holdout training history/i, "one-directional synthetic data must fail the final holdout class-coverage gate");
  assert.match(await page.locator(".ti-council-status").innerText(), /Last imported bar:/, "decision research should expose the source cutoff timestamp");
  assert.ok(await page.getByRole("button", { name: "Export report", exact: true }).isEnabled(), "the computed decision research should be exportable");

  await page.locator(".ti-tabs").getByRole("button", { name: "Research Library", exact: true }).click();
  await page.getByRole("button", { name: "Load saved reports", exact: true }).click();
  await page.getByText("Account storage is not configured on this deployment.", { exact: true }).waitFor({ timeout: 10000 });
  assert.equal(await page.locator(".ti-panel .ti-table tbody tr").count(), 0, "the cloud library must not invent or expose saved records when account storage is unavailable");

  await page.getByRole("button", { name: "Planner & Risk", exact: true }).click();
  await page.getByRole("heading", { name: "Completed-bar entry confirmation", exact: true }).waitFor();
  await page.getByLabel("Entry setup").selectOption("level");
  const latestSyntheticClose = 100 + 179 * 1.2 + Math.sin(179 / 3) * 0.4;
  await page.getByLabel("Trigger level").fill((latestSyntheticClose - 0.25).toFixed(4));
  await page.getByLabel("Stop calculation").selectOption("atr");
  await page.getByRole("button", { name: "Use confirmed bar and calculate exits", exact: true }).click();
  await page.getByText("PASS · checks", { exact: true }).waitFor({ timeout: 10000 });
  await page.getByLabel("Other losses booked today (manual)").fill("3000");
  await page.getByLabel("Maximum daily loss").fill("3000");
  await page.getByText("BLOCK · review required", { exact: true }).waitFor({ timeout: 10000 });
  await page.getByLabel("Other losses booked today (manual)").fill("0");
  await page.getByText("PASS · checks", { exact: true }).waitFor({ timeout: 10000 });

  await page.locator(".ti-tabs").getByRole("button", { name: "Forecast Learning", exact: true }).click();
  await page.getByRole("heading", { name: "Prospective Forecast Scorecard", exact: true }).waitFor();
  await page.getByRole("button", { name: "Record current research probabilities", exact: true }).waitFor();
  await page.getByRole("button", { name: "Reconcile against imported candles", exact: true }).waitFor();
  await page.getByRole("button", { name: "Export forecast history", exact: true }).waitFor();
  await page.getByRole("button", { name: "Sync private account", exact: true }).click();
  await page.getByText("Private forecast storage is not configured on this deployment.", { exact: true }).waitFor();

  await page.getByText("No prospective outcomes have been scored yet.", { exact: true }).waitFor();
  assert.equal(await page.getByRole("button", { name: "Paper Trading", exact: true }).count(), 0, "paper trading must not be a user-facing tab");
  assert.equal(await page.getByRole("button", { name: "Place simulated order", exact: true }).count(), 0, "simulated order entry must be removed from the public workspace");
  assert.equal(await page.getByRole("heading", { name: "Simulated order ledger", exact: true }).count(), 0, "the simulated order ledger must not be presented as model learning");
  assert.equal(await page.getByText("Browser-local simulated account", { exact: true }).count(), 0, "legacy paper account UI must not remain visible");
  assert.equal(await page.getByText("Paper capital (₹)", { exact: true }).count(), 0, "paper capital labels must be removed");
  assert.equal(await page.getByText("Paper is not live trading", { exact: true }).count(), 0, "paper-order labels must not remain in the active app");

  await page.getByRole("button", { name: "Scientist Council", exact: true }).click();
  await page.getByRole("button", { name: "Run research council", exact: true }).click();
  await page.getByRole("heading", { name: "Trading Scientist Council", exact: true }).waitFor();
  await page.getByText("Data Quality Auditor", { exact: true }).waitFor();
  await page.getByText("Independent Evidence Reviewer", { exact: true }).waitFor();
  assert.equal(await page.getByText("Rule-based · not an LLM", { exact: true }).count(), 1);

  await page.setViewportSize({ width: 390, height: 844 });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  assert.ok(overflow <= 2, "Forecast Intelligence should not cause document-level horizontal overflow at 390px");
  assert.deepEqual(pageErrors, [], "Forecast Intelligence browser session should not raise uncaught JavaScript errors");
  assert.equal(postRequests.length, 0, "Local research and scenario analysis must not issue order or execution POST requests");
  console.log("Forecast Intelligence synthetic-data browser, prospective learning, mobile and accessibility checks passed.");
} finally {
  await context.close();
  await browser.close();
}
