import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { Script } from "node:vm";

const html = await readFile(new URL("./index.html", import.meta.url), "utf8");
const match = html.match(/<script>([\s\S]*?)<\/script>/i);
assert.ok(match, "Inline application script exists");
new Script(match[1], { filename: "darkfinmo-inline.js" });

const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]);
assert.equal(new Set(ids).size, ids.length, "HTML IDs are unique");
const navigationSource = await readFile(new URL("./src/navigation.tsx", import.meta.url), "utf8");
const navigationIds = [...navigationSource.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]);
const searchSource = await readFile(new URL("./src/global-search.tsx", import.meta.url), "utf8");
assert.ok(searchSource.includes("darkfinmo:market-search") && searchSource.includes("Search stocks, companies and financial topics"), "Global search routes stocks and money topics to Stock Intelligence");
const searchIds = [...searchSource.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]);
const idSet = new Set([...ids, ...navigationIds, ...searchIds]);
const selectors = [...match[1].matchAll(/\$\("#([A-Za-z][A-Za-z0-9_-]*)"\)/g)].map((m) => m[1]);
for (const id of new Set(selectors)) assert.ok(idSet.has(id), "Missing element referenced by selector: #" + id);

const requiredPages = ["overview", "data-studio", "ml-workbench", "scientist-lab", "markets", "trading", "portfolio", "research", "risk", "settings"];
assert.ok(html.includes('<aside class="side" id="sidebar"></aside>'), "React navigation has a stable mount point");
assert.ok(html.includes('src="/src/main.tsx"'), "Vite entry point is wired");
assert.ok(html.includes("Research before you decide.") && html.includes("Stock Intelligence"), "Public homepage leads with the real research workflow");
assert.ok(!html.includes('id="page-paper"') && !html.includes('id="paperForm"'), "The simulated Paper Trading Arena and order form are retired");
assert.ok(html.includes("One-Click Analysis has moved"), "The legacy demo analyzer redirects users into Stock Intelligence");
assert.ok(!match[1].includes("renderPaper") && !match[1].includes("paperForm"), "Legacy simulated order handlers are removed from the client script");
assert.ok(navigationSource.includes('data-page={item.page}'), "React navigation exposes the page contract used by the legacy router");
assert.ok(html.includes('<section class="page active" id="page-entity-core"><div id="entityCoreMount"></div></section>'), "Chat-first Entity Core is the default landing page");
assert.ok(!html.includes('<section class="page active" id="page-data-studio">'), "Data Studio is a secondary workspace, not the landing page");
assert.ok(match[1].includes('const state={page:"entity-core",'), "The application route state starts on Entity Core");
assert.ok(navigationSource.includes('useState<PageId>("entity-core")'), "React navigation starts on Entity Core");
assert.ok(navigationSource.indexOf('{ page: "entity-core"') < navigationSource.indexOf('{ page: "research"'), "Entity Core leads the primary workspace navigation");
assert.ok(navigationSource.indexOf('{ page: "overview"') < navigationSource.indexOf('{ page: "data-studio"') && navigationSource.indexOf('{ page: "data-studio"') < navigationSource.indexOf('{ page: "ml-workbench"'), "Legacy Overview, Data Studio and ML Workbench remain in the secondary tools sequence");
const breadcrumbSourceForLanding = await readFile(new URL("./src/breadcrumb-title.tsx", import.meta.url), "utf8");
for (const [page, label] of [["overview", "Overview"], ["data-studio", "Data Studio"], ["ml-workbench", "ML Workbench"], ["scientist-lab", "Scientist Lab"], ["trading", "Forecast Intelligence"]]) {
  const pageKey = page.includes("-") ? '"' + page + '"' : page;
  assert.ok(breadcrumbSourceForLanding.includes(pageKey + ': "' + label + '"'), "Breadcrumb is defined for " + label);
}
for (const page of requiredPages) {
  assert.ok(html.includes('id="page-' + page + '"'), "Missing page: " + page);
  assert.ok(navigationSource.includes('page: "' + page + '"'), "Missing React navigation item: " + page);
}
assert.ok(navigationSource.includes('darkfinmo:navigate'), "React navigation delegates page transitions to the existing application");
assert.ok(navigationSource.includes('id="marketApiStatus"'), "React navigation retains the instrument catalog status target used by the app");
for (const retired of ["analysis", "council", "paper", "learning"]) {
  assert.ok(!navigationSource.includes('page: "' + retired + '"'), "Legacy demo route is not offered in navigation: " + retired);
}
const mainSource = await readFile(new URL("./src/main.tsx", import.meta.url), "utf8");
const tradingSource = await readFile(new URL("./src/trading-intelligence.tsx", import.meta.url), "utf8");
const tradingEngineSource = await readFile(new URL("./src/trading-engine.js", import.meta.url), "utf8");
const tradingStoreSource = await readFile(new URL("./src/trading-store.ts", import.meta.url), "utf8");
const marketDatasetSource = await readFile(new URL("./market-dataset.mjs", import.meta.url), "utf8");
const instrumentReferenceSource = await readFile(new URL("./instrument-reference.mjs", import.meta.url), "utf8");
const marketPanelSource = await readFile(new URL("./src/market-history-panel.tsx", import.meta.url), "utf8");
const stockIntelligenceSource = await readFile(new URL("./stock-intelligence.mjs", import.meta.url), "utf8");
const issuerFilingParserSource = await readFile(new URL("./issuer-filing-import.mjs", import.meta.url), "utf8");
const issuerFilingUiSource = await readFile(new URL("./src/issuer-filing-importer.tsx", import.meta.url), "utf8");
assert.ok(instrumentReferenceSource.includes("parseInstrumentReferenceFile") && instrumentReferenceSource.includes("reference_hash_unavailable"), "Local instrument references require a strong SHA-256 fingerprint");
assert.ok(instrumentReferenceSource.includes("user_supplied_rights_unverified") && instrumentReferenceSource.includes("file_exchange_code_matched"), "Local references preserve unverified rights and explicit exchange-match provenance");
assert.ok(!instrumentReferenceSource.includes("fetch("), "Reference files are never fetched or uploaded by the local parser");
assert.ok(marketPanelSource.includes('aria-label="Instrument reference file"') && marketPanelSource.includes("parseInstrumentReferenceFile"), "Stock Intelligence retains browser-local reference file import");
assert.ok(marketPanelSource.includes("IssuerFilingImporter") && issuerFilingUiSource.includes("Validate filing locally"), "Resolved NSE/BSE stock research exposes the local issuer-filing importer");
assert.ok(issuerFilingParserSource.includes("parseIssuerFilingFile") && issuerFilingParserSource.includes("SHA-256") && issuerFilingParserSource.includes("not_eligible_for_forecasting"), "Issuer filing records preserve a file fingerprint and remain blocked from forecast use");
assert.ok(!issuerFilingParserSource.includes("fetch(") && !issuerFilingUiSource.includes("fetch("), "Issuer filing import never downloads or uploads a filing");
assert.ok(marketDatasetSource.includes("MARKET_DATASET_CANONICALIZATION") && marketDatasetSource.includes('hashAlgorithm: "SHA-256"'), "Canonical OHLCV dataset manifests use a versioned SHA-256 hash");
assert.ok(marketDatasetSource.includes("user_supplied_rights_unverified") && marketDatasetSource.includes("reference_match_unverified"), "Dataset manifests preserve unverified source and instrument-reference states");
assert.ok(tradingSource.includes("createMarketDatasetManifest(selectedBars, {") && tradingSource.includes("adjustmentEvents: instrumentAdjustmentEvents") && tradingSource.includes("sourceDeclaration:") && tradingSource.includes("datasetManifest"), "Saved backtests hash the selected OHLCV series, corporate actions, source and rights declarations");
assert.ok(tradingSource.includes("Data source and usage-rights declaration") && tradingSource.includes("public_display_permission_claimed") && tradingSource.includes("does not authenticate the publisher"), "OHLCV import captures explicit but unverified source and rights declarations");
assert.ok(tradingSource.includes("Bar interval (self-declared)") && tradingSource.includes("not inferred from timestamps"), "OHLCV import captures bar interval as user-declared, never inferred");
assert.ok(tradingSource.includes('setBarInterval("")'), "A new or failed OHLCV import resets interval provenance");
assert.equal(tradingSource.split("interval: barInterval.trim() || null").length - 1, 2, "Backtest and decision manifests both hash the user-declared interval");
assert.ok(marketDatasetSource.includes("sourceDeclaration,") && marketDatasetSource.includes("user_supplied_rights_unverified") && marketDatasetSource.includes("SOURCE_RIGHTS_CLAIM_SET"), "Canonical dataset v4 hashes provenance declarations while retaining unverified rights status");
assert.ok(tradingSource.includes("Corporate-action treatment (self-declared)") && tradingSource.includes("unknown_unverified"), "The UI discloses unknown adjustment state as the safe default");
assert.ok(tradingSource.includes("applyImportedCorporateActions") && tradingSource.includes("resetCorporateActionAdjustments"), "Forecast Intelligence applies user-supplied corporate actions and can restore raw CSV bars");
assert.ok(tradingSource.includes("sourceUrl is optional and must be HTTPS") && tradingSource.includes("Cash dividends are price-adjusted only"), "The UI discloses user-provided source references and the no-total-return limitation");
assert.ok(marketDatasetSource.includes("split_adjusted") && marketDatasetSource.includes("dividend_adjusted") && marketDatasetSource.includes("total_return_adjusted"), "Dataset manifests enumerate adjustment states without claiming verification");
assert.ok(!tradingSource.includes("fingerprintBars"), "The former compact first/last-bar fingerprint is not used");

assert.ok(tradingSource.includes("Forecast Intelligence") && tradingSource.includes("Prospective Forecast Scorecard"), "Forecast Intelligence workspace and prospective learning journal are present");
assert.ok(tradingSource.includes("No live quotes"), "Forecast Intelligence discloses that live quotes are unavailable");
assert.ok(tradingSource.includes("analysisOnly: true") && !tradingSource.includes("submitPaperOrder") && !tradingSource.includes("Place simulated order"), "The financial planner is analysis-only and simulated order entry is absent");
assert.ok(tradingEngineSource.includes("moving-block bootstrap"), "Time Machine uses reproducible moving-block resampling");
assert.ok(tradingEngineSource.includes("stop_first_same_bar"), "Backtester handles same-bar stop/target collisions conservatively");
assert.ok(tradingEngineSource.includes("user_supplied_unverified"), "Imported trading data is explicitly unverified");
assert.ok(tradingEngineSource.includes("export function evaluateEntry"), "Completed-bar entry confirmation exists");
assert.ok(tradingEngineSource.includes("export function planExitLevels"), "Stop and target planning exists");
assert.ok(tradingEngineSource.includes("export function runWalkForwardEvaluation"), "Sequential out-of-sample evaluation exists");
assert.ok(tradingEngineSource.includes("export function analyzeRegimePerformance"), "Entry-time market regime analysis exists");
assert.ok(!tradingStoreSource.includes("trading_paper_orders") && !tradingStoreSource.includes("trading_paper_accounts"), "Application persistence exposes no paper account or order ledger");
const tradingMigrationSource = await readFile(new URL("./db/migrations/0004_trading_intelligence.sql", import.meta.url), "utf8");
assert.ok(tradingMigrationSource.includes("CREATE TABLE IF NOT EXISTS public.trading_paper_accounts") && tradingMigrationSource.includes("CREATE TABLE IF NOT EXISTS public.trading_paper_orders"), "Historical ledger schema is preserved without runtime account/order access or record deletion");
assert.ok(mainSource.includes("function LazyWorkspaceGate(") && mainSource.includes('document.addEventListener("darkfinmo:page-changed", onPageChanged)'), "A shared navigation gate loads hidden workspaces on first use");
for (const [moduleName, pageId] of [
  ["data-studio", "data-studio"],
  ["ml-workbench", "ml-workbench"],
  ["scientist-lab", "scientist-lab"],
  ["research-desk", "research"],
  ["market-history-panel", "markets"],
  ["trading-intelligence", "trading"],
]) {
  assert.ok(mainSource.includes(`import("./${moduleName}")`) && mainSource.includes(`page="${pageId}"`), `${moduleName} is lazy-loaded when its navigation item is opened`);
}
assert.ok(mainSource.includes('createRoot(tradingHost)'), "Forecast Intelligence mounts into the existing app shell");
const themeSource = await readFile(new URL("./src/theme-toggle-label.tsx", import.meta.url), "utf8");
assert.ok(mainSource.includes('import { ThemeToggleLabel } from "./theme-toggle-label";'), "Theme label is part of the React build");
assert.ok(mainSource.includes('createRoot(themeHost)'), "React mounts the theme label into the existing theme button");
assert.ok(themeSource.includes('document.addEventListener("darkfinmo:theme-changed", onThemeChanged)'), "React theme label responds to the theme change event");
assert.ok(match[1].includes('document.dispatchEvent(new CustomEvent("darkfinmo:theme-changed",{detail:state.theme}))'), "Existing theme logic emits a React synchronization event");
assert.ok(!match[1].includes('$("#themeBtn").textContent'), "Legacy code never mutates React-managed theme label text");

assert.ok(html.includes('<form class="searchbox" id="globalSearch"></form>'), "Global search preserves its native form host and submit contract");
const accountSource = await readFile(new URL("./src/account-panel.tsx", import.meta.url), "utf8");
const authClientSource = await readFile(new URL("./src/auth-client.ts", import.meta.url), "utf8");
const packageJson = JSON.parse(await readFile(new URL("./package.json", import.meta.url), "utf8"));
assert.ok(html.includes('<div id="accountMount"></div>'), "Account panel has a stable topbar mount point");
assert.ok(html.includes("@media(max-width:380px){.topbar{gap:5px;padding:0 8px}"), "Topbar applies compact spacing at narrow phone widths");
assert.ok(mainSource.includes('import { AccountPanel } from "./account-panel";') && mainSource.includes('createRoot(accountHost)'), "Account panel mounts through React");
assert.equal(packageJson.dependencies["@neondatabase/neon-js"], "0.8.0-beta", "Neon Auth/Data API SDK version is pinned");
assert.ok(authClientSource.includes("VITE_NEON_AUTH_URL") && authClientSource.includes("VITE_NEON_DATA_API_URL"), "Only public auth and Data API endpoints configure the browser client");
assert.ok(!authClientSource.includes("DATABASE_URL") && !authClientSource.includes("NEON_API_KEY"), "Browser configuration contains no owner database URL or provider API key");
for (const contract of ['signUp.email', 'signIn.email', 'auth.signOut()', 'getSession()', 'from("user_profiles")', 'user_profiles', 'Private profile not loaded']) {
  assert.ok(accountSource.includes(contract), "Account panel is missing auth/profile contract: " + contract);
}
assert.ok(accountSource.includes('setError("Signed in, but the private profile could not be loaded.'), "Profile policy errors fail closed");
assert.ok(accountSource.includes('.insert({ display_name: preferredName || current.name || current.email.split("@")[0] })\n      .select("user_id,display_name");'), "Profile insert reads back its row without invalid write-query pagination");
assert.ok(accountSource.includes('No local demo login is provided.'), "Account panel never fakes a successful login");

assert.ok(searchSource.includes('id="symbolInput"'), "React global search renders the input referenced by the legacy analysis handler");
const breadcrumbSource = await readFile(new URL("./src/breadcrumb-title.tsx", import.meta.url), "utf8");
const breadcrumbIds = [...breadcrumbSource.matchAll(/\\bid="([^"]+)"/g)].map((m) => m[1]);
assert.ok(mainSource.includes('import { BreadcrumbTitle } from "./breadcrumb-title";'), "Breadcrumb title is part of the React build");
assert.ok(mainSource.includes('createRoot(breadcrumbHost)'), "React mounts into the existing breadcrumb title node");
assert.ok(breadcrumbSource.includes('document.addEventListener("darkfinmo:page-changed", onPageChanged)'), "React breadcrumb listens to the existing route-change event");
assert.ok(!match[1].includes('$("#crumbTitle").textContent'), "Legacy router does not write into React-managed breadcrumb DOM");
assert.ok(mainSource.includes('import { GlobalSearchFields } from "./global-search";'), "Global search component is included in the React build");
assert.ok(mainSource.includes('createRoot(searchHost)'), "React mounts into the existing global search form without replacing its submit listener");
assert.ok(!match[1].includes('$("#globalSearch").addEventListener("submit"'), "Legacy synthetic-analysis submit route is removed from global search");
assert.ok(!match[1].includes('if(page==="markets")renderMarkets();') && !match[1].includes("renderWatchlist();renderMarkets();renderPaper();renderLearning();"), "Legacy router and startup do not call the removed fictional Market Explorer renderer");

assert.ok(mainSource.includes('new CustomEvent("darkfinmo:navigation-mounted")'), "React navigation signals when sidebar status targets are mounted");
assert.ok(match[1].includes('document.addEventListener("darkfinmo:navigation-mounted"'), "Sidebar health checks wait until React has mounted status targets");
assert.ok(match[1].includes('darkfinmo:page-changed'), "The legacy router synchronizes the React navigation active state");
assert.ok(match[1].includes('if(page==="portfolio")renderWatchlist()'), "Portfolio Studio refreshes through the existing watchlist renderer");
assert.ok(!match[1].includes("renderPortfolio()"), "Navigation must not call an undefined Portfolio Studio renderer");
for (const phrase of ["LOCAL RESEARCH · MARKET DATA LIMITED", "Live market quotes", "No real orders or connected broker account", "No model trained", "localStorage", "Position size calculator"]) {
  assert.ok(html.includes(phrase), "Missing disclosure or interaction: " + phrase);
}
for (const id of ["connectionOverallStatus", "connectionAuthStatus", "connectionPersistenceStatus"]) {
  assert.ok(html.includes('id="' + id + '"'), "Settings must show dynamic connection status for " + id);
}
assert.ok(html.includes('startsWith("neon_auth_configured")'), "Authentication status is derived from the backend health response");
assert.ok(html.includes('startsWith("neon_data_api_configured")'), "Private workspace status is derived from the backend health response");
assert.ok(html.includes("Account and private workspace features require sign-in and the configured account backend."), "About text must describe the account-backend requirement accurately");
assert.ok(!html.includes("Neon Auth and the owner-scoped private workspace are connected"), "About text must not overstate account-backend readiness");
assert.ok(html.includes("Approved provider display is not enabled"), "Finance-data permission gate stays visible");
assert.ok(html.includes("No promoted finance forecasting model"), "Unvalidated finance forecasts remain explicitly disabled");
assert.ok(html.includes("A configured account backend does not imply live market prices"), "Backend readiness must not be mistaken for finance readiness");
assert.ok(html.includes("Math.pow(f.p-(f.direction===f.outcome?1:0),2)"), "Selected-class outcome score is used");
assert.ok([...html.matchAll(/<script\s+type="module"\s+src="([^"]+)"/gi)].every((m) => m[1].startsWith("/") && !m[1].startsWith("//")), "Module scripts must be same-origin");
assert.ok(html.includes('id="csvImportForm"'), "CSV import form exists");
assert.ok(html.includes('id="previewCsv"') && html.includes('id="analyzeCsv"'), "CSV preview and analyze actions exist");
assert.ok(html.includes('accept=".csv,text/csv"'), "CSV chooser allows CSV data only");
assert.ok(html.includes("timestamp,close"), "CSV schema is documented");
assert.ok(html.includes('src="/csv-import.mjs"'), "CSV UI module is wired");

assert.ok(match[1].includes('known:false'), "Unknown input is explicitly marked unresolved");
assert.ok(match[1].includes('No verified instrument mapping'), "Unknown input is not assigned an invented instrument name");
assert.ok(match[1].includes('price:null,move:null'), "Unknown input has no fabricated price or percentage move");
assert.ok(match[1].includes('function runAnalysis(raw){const symbol=String(raw??"").trim();if(symbol.length<2)return;navigate("markets");document.dispatchEvent(new CustomEvent("darkfinmo:market-search",{detail:symbol}))}'), "Legacy analysis entry point hands off to Stock Intelligence instead of generating a local demo report");
assert.ok(!match[1].includes('runAnalysis(b.dataset.analyze);navigate("analysis")'), "Legacy instrument clicks must not override the Stock Intelligence navigation handoff");
assert.ok(match[1].includes('No price') && match[1].includes('Needs mapping'), "Unknown watchlist symbols do not display invented quotes");
assert.ok(html.includes('grid-template-areas:"ticker price" "ticker change" "actions actions"'), "Watchlist actions reflow into a dedicated row on narrow screens");
assert.ok(html.includes(".watchlist-row .watch-actions{grid-area:actions;justify-content:flex-end}"), "Mobile watchlist actions remain reachable and right-aligned");
assert.ok(html.includes('data-research-watch="'), "Unmapped watchlist rows provide a Research action");
assert.ok(match[1].includes('event.target.closest("[data-research-watch]")'), "Research action is delegated from both watchlist views");
assert.ok(match[1].includes('$("#researchQuery").value=symbol'), "Research action pre-fills the selected symbol");
assert.ok(match[1].includes('navigate("research")'), "Research action opens Research Desk");
assert.ok(html.includes('data-remove-watch="'), "Watchlist rows provide a remove action");
assert.ok(match[1].includes('state.watchlist.some(item=>String(item||"").trim().toUpperCase()===s)'), "Adding a symbol prevents case-insensitive duplicates in saved watchlists");
assert.ok(match[1].includes('is already in your watchlist.'), "Duplicate entries receive a clear user message");
assert.ok(match[1].includes("function removeWatchlistItem"), "Removing a watchlist item is handled by application logic");
assert.ok(match[1].includes('String(item||"").trim().toUpperCase()!==symbol'), "Removing a watchlist item handles older mixed-case stored symbols");
assert.ok(match[1].includes("remainingButtons.find(button=>button.dataset.removeWatch===String(nextSymbol).trim().toUpperCase())"), "Removing an item selects the next available action for keyboard focus");
assert.ok(match[1].includes('(nextButton||$("#watchSymbol"))?.focus()'), "Removing an item restores keyboard focus to a remaining action or add-symbol input");
assert.ok(match[1].includes('state.watchlist=state.watchlist.filter(item=>String(item||"").trim().toUpperCase()!==symbol)'), "Removing a watchlist item updates the stored list case-insensitively");
assert.ok(match[1].includes('["#watchlist","#portfolioList"]'), "Remove action works from the dashboard and Portfolio Studio");
const serverSource = await readFile(new URL("./server.mjs", import.meta.url), "utf8");
const cspSource = await readFile(new URL("./content-security-policy.mjs", import.meta.url), "utf8");
assert.ok(serverSource.includes("buildContentSecurityPolicy(process.env, scriptNonce)"), "The served HTML CSP is bound to the per-response script nonce");
assert.ok(serverSource.includes("randomBytes(18).toString('base64')") && serverSource.includes("nonceHtml"), "The served HTML receives a cryptographically random script nonce");
assert.ok(!cspSource.includes("script-src 'self' 'unsafe-inline'"), "The page script policy never enables arbitrary inline scripts");
assert.ok(cspSource.includes("VITE_NEON_AUTH_URL") && cspSource.includes("VITE_NEON_DATA_API_URL"), "CSP permits only the configured Neon endpoints");
assert.ok(cspSource.includes("parsed.protocol !== \"https:\""), "CSP rejects insecure HTTP provider endpoints");

assert.ok(html.includes("@media (prefers-reduced-motion: reduce)"), "Reduced-motion preference disables long UI transitions");
const mobileNavSource = await readFile(new URL("./mobile-nav.mjs", import.meta.url), "utf8");
new Script(mobileNavSource, { filename: "darkfinmo-mobile-nav.mjs" });
assert.ok(serverSource.includes("/mobile-nav.mjs"), "Mobile navigation module is served and injected by the application server");
assert.ok(mobileNavSource.includes("aria-expanded"), "Mobile navigation communicates expanded state to assistive technology");
assert.ok(mobileNavSource.includes("aria-controls"), "Mobile navigation button identifies its controlled drawer");
assert.ok(mobileNavSource.includes('event.key === "Escape"'), "Escape closes the mobile navigation drawer");
assert.ok(mobileNavSource.includes("mobile-nav-backdrop"), "Mobile navigation provides a click-outside backdrop");
assert.ok(mobileNavSource.includes("focus()"), "Mobile navigation explicitly manages keyboard focus");
assert.ok(mobileNavSource.includes("sidebar.inert"), "Closed mobile drawer is removed from keyboard interaction");
assert.ok(mobileNavSource.includes("workspace.inert = drawerOpen"), "Background page is inert while the mobile drawer is open");
assert.ok(mobileNavSource.includes('sidebar.setAttribute("aria-hidden"'), "Closed mobile drawer is hidden from assistive technology");
assert.ok(serverSource.includes("'/csv-chart.mjs'"), "Server allowlists the chart module on the same origin");
const marketDataSource = await readFile(new URL("./market-data.mjs", import.meta.url), "utf8");
const marketHistorySource = await readFile(new URL("./market-history-preview.mjs", import.meta.url), "utf8");
assert.ok(marketDataSource.includes("DARKFINMO_COINBASE_PUBLIC_DISPLAY_APPROVED"), "Coinbase public display approval gate is explicit");
assert.ok(marketDataSource.includes("DARKFINMO_KRAKEN_PUBLIC_DISPLAY_APPROVED"), "Kraken public display approval gate is explicit");
assert.ok(marketDataSource.includes("market_data_rights_unverified"), "Unapproved public market-data requests fail closed");
const equityDataSourceForRights = await readFile(new URL("./equity-data.mjs", import.meta.url), "utf8");
assert.ok(equityDataSourceForRights.includes("DARKFINMO_ALPHA_VANTAGE_PUBLIC_DISPLAY_APPROVED"), "Alpha Vantage public display approval gate is explicit");
assert.ok(serverSource.includes("/api/v1/market/quote"), "Live public quote route exists");
assert.ok(serverSource.includes("/api/v1/market/sources"), "Market source registry route exists");
assert.ok(marketDataSource.includes("api.exchange.coinbase.com"), "Coinbase public source is registered");
assert.ok(marketDataSource.includes("api.kraken.com/0/public/Trades"), "Kraken public source is registered");
assert.ok(marketDataSource.includes("MAX_TRADE_AGE_MS"), "Market quote freshness validation exists");
assert.ok(marketDataSource.includes("sources_disagree"), "Conflicting sources are rejected");
assert.ok(marketDataSource.includes('equities: "not_configured"'), "Unconfigured equity coverage is disclosed");
assert.ok(html.includes('id="liveCryptoCard"') && html.includes('id="refreshCryptoQuote"'), "Public crypto source-check UI exists");
assert.ok(html.includes('id="sourceStatusCard"') && html.includes('id="refreshSourceStatus"'), "Source Health & Freshness panel is present");
assert.ok(html.includes("Permission-gated crypto data"), "Public crypto UI discloses permission gating");
assert.ok(html.includes('id="sourceStatusOutput"') && html.includes('id="sourceStatusBadge"'), "Source status results and badge are present");
assert.ok(match[1].includes("async function refreshSourceStatus()"), "Source panel has a live API-check handler");
assert.ok(match[1].includes("/api/v1/market/quote?symbol=BTC-USD"), "Source panel checks a real supported market quote");
assert.ok(match[1].includes("received by DarkFinmo (UTC)") && match[1].includes("not retrieved"), "Source panel distinguishes actual retrieval timestamps from failed retrievals");
assert.ok(html.includes("cryptoQuoteStatus"), "Crypto provider status is visible");
const equityDataSource = await readFile(new URL("./equity-data.mjs", import.meta.url), "utf8");
assert.ok(serverSource.includes("/api/v1/equities/daily"), "Equity daily history API route exists");
assert.ok(serverSource.includes("/api/v1/equities/sources"), "Equity source registry route exists");
assert.ok(equityDataSource.includes("api_key_required"), "Equities remain disabled without a key");
assert.ok(equityDataSource.includes("dailyRequestLimit"), "Equity provider requests are capped");
assert.ok(equityDataSource.includes("forecastGenerated: false"), "Equity history does not create a forecast");
assert.ok(html.includes('id="equityDailyForm"') && html.includes('id="equityDailySymbol"'), "Equity daily history UI exists");
const csvImport = await readFile(new URL("./csv-import.mjs", import.meta.url), "utf8");
const chartModule = await readFile(new URL("./csv-chart.mjs", import.meta.url), "utf8");
const marketRecordModule = await readFile(new URL("./market-record.mjs", import.meta.url), "utf8");
assert.ok(marketRecordModule.includes("MARKET_RECORD_SCHEMA_VERSION"), "Canonical market-record schema is present");
assert.ok(csvImport.includes("renderCloseChart(parsed.points, data.symbol)"), "CSV analysis renders the supplied price series");
assert.ok(csvImport.includes("document.createElementNS"), "CSV chart is built with SVG DOM elements");
assert.ok(!csvImport.includes(".innerHTML"), "CSV UI renders user data through safe DOM APIs");
assert.ok(chartModule.includes("buildCloseChartGeometry"), "Close-chart geometry module is present");
assert.ok(html.includes(".csv-chart-figure"), "Responsive CSV chart styling is present");


const googleDefaultHandler = match[1].split('$("#researchForm").addEventListener("submit"')[1]?.split('async function runOptionalMetasearch()')[0] || "";
assert.ok(googleDefaultHandler.includes('window.open(googleSearchUrlValue,"_blank","noopener,noreferrer")'), "Default research action opens Google directly in the browser");
assert.ok(!googleDefaultHandler.includes('fetch("/api/v1/research/search?'), "Default Google research does not call the metasearch endpoint");
assert.ok(match[1].includes('$("#optionalMetasearch").addEventListener("click",runOptionalMetasearch)'), "Public community metasearch requires a separate opt-in click");
assert.ok(match[1].includes('localStorage.setItem("darkfinmo-research-evidence"'), "Research notes stay in local browser storage");
assert.ok(match[1].includes('verificationStatus:"user_supplied_not_independently_verified"'), "User-collected evidence is not represented as verified");

const webSearchSource = await readFile(new URL("./web-search.mjs", import.meta.url), "utf8");
assert.ok(serverSource.includes("/api/v1/research/search"), "Live free web research route exists");
assert.ok(webSearchSource.includes("DEFAULT_INSTANCES"), "Multiple public metasearch nodes are configured");
assert.ok(webSearchSource.includes("Promise.allSettled"), "Search aggregates every available public node while retaining partial provider failures");
assert.ok(webSearchSource.includes("MAX_QUERY_LENGTH"), "Search query size is bounded");
assert.ok(webSearchSource.includes("time_range"), "Metasearch provider receives time-range filter");
assert.ok(webSearchSource.includes("invalid_time_range"), "Unsupported time-range filters are rejected");
assert.ok(serverSource.includes("typeof body.timeRange === 'string' ? body.timeRange : ''"), "HTTP POST route accepts time-range filtering in its JSON body");
assert.ok(html.includes('id="researchTimeRange"'), "Research Desk exposes a result time window");

assert.ok(webSearchSource.includes("publicationDateStatus"), "Search publication-date certainty is recorded");
assert.ok(webSearchSource.includes("retrievedAt"), "Every web result has a server-side retrieval timestamp");
assert.ok(marketDataSource.includes('const retrievedAt = new Date(now()).toISOString()'), "Public crypto adapters timestamp source-response receipt");
assert.ok(marketDataSource.includes("retrievedAt: null"), "Failed providers never receive a fabricated retrieval timestamp");
assert.ok(equityDataSource.includes("const retrievedAtMs = now()"), "Equity history timestamps provider-response receipt separately");
assert.ok(html.includes("Received by DarkFinmo (UTC):"), "Crypto UI distinguishes source retrieval time from trade time");
assert.ok(html.includes("received by DarkFinmo (UTC)"), "Equity UI displays its retrieval timestamp");

assert.ok(html.includes("Search metadata received by DarkFinmo (UTC):"), "Research Desk displays result retrieval timestamps");
assert.ok(html.includes("Cached response · cache age:"), "Cached research visibly reports cache age");
assert.ok(html.includes("Fresh search response"), "Uncached research is labelled separately");
assert.ok(match[1].includes("Array.isArray(data.searchSources)"), "Research Desk displays per-provider search status");
assert.ok(match[1].includes("searchProviders"), "Research Desk displays which providers returned each URL");
assert.ok(match[1].includes("discovery coverage only"), "Research Desk does not present provider overlap as independent corroboration");

assert.ok(html.includes("Publication date: not provided by search source"), "Missing publication dates are explicitly labelled");

assert.ok(html.includes('id="researchEngineLinks"'), "Direct public search engine links are rendered");
assert.ok(!html.includes('id="page-paper"') && !html.includes('id="paperForm"'), "Simulated paper trading page and order ticket are removed");
assert.ok(html.includes('id="forecastRows"'), "Outcome-evaluation journal remains available");
assert.ok((html.match(/class="tablewrap" tabindex="0" role="region" aria-label=/g)||[]).length >= 1, "Remaining scrollable forecast journal table has keyboard focus and an accessible region name");
assert.ok(html.includes('id="researchEngineLinks" role="navigation" aria-label="Direct search engine links"'), "Search-engine links expose a named navigation landmark");
assert.ok(html.includes('id="optionalMetasearch"'), "Community metasearch is opt-in rather than the default");
assert.ok(html.includes('id="researchEvidenceForm"') && html.includes('id="researchEvidenceList"'), "Local source-note capture and listing exist");
assert.ok(html.includes('id="exportResearchEvidence"'), "Local research notes can be exported without a server API");
assert.ok(html.includes("Google Finance quote data"), "Google Finance copying/storing caution is visible");
for (const host of ["https://www.google.com/search", "https://www.bing.com/search", "https://duckduckgo.com/", "search.brave.com/search?q="]) {
  assert.ok(html.includes(host), "Missing direct search-engine fallback: " + host);
}
const freeWebResearchSource = await readFile(new URL("./src/free-web-research.tsx", import.meta.url), "utf8");
assert.ok(freeWebResearchSource.includes("Search the public web") && html.includes("Google first · no API required"), "Research Desk exposes public-web search and a direct Google-first fallback without an API dependency");

assert.ok(serverSource.includes("/api/v1/recovery/source.tar.gz"), "Protected source backup endpoint exists");
assert.ok(serverSource.includes("RENDER_GIT_COMMIT") && serverSource.includes("RENDER_GIT_BRANCH"), "Health responses expose deployed revision metadata when running on Render");
assert.ok(serverSource.includes("release-manifest.json") && serverSource.includes("runtimeMatchesBuild"), "Health responses distinguish the immutable build commit from Render runtime metadata");
assert.ok(html.includes("Deployed revision") && match[1].includes("health.data?.release"), "Source panel displays the actual branch and commit metadata returned by health");
assert.ok(serverSource.includes("DARKFINMO_SOURCE_BACKUP_TOKEN"), "Source backup uses a server-side token");
assert.ok(html.includes('id="sourceRecoveryCard"') && html.includes('id="downloadSourceBackup"'), "Source recovery control is visible in Settings");
assert.ok(mainSource.includes('querySelector<HTMLElement>("#page-markets")') && mainSource.includes("<MarketHistoryPanel />"), "Stock Intelligence React panel is mounted into the existing page route");
assert.ok(marketPanelSource.includes("/api/v1/intelligence/search") && marketPanelSource.includes("darkfinmo:market-search"), "Stock Intelligence uses the coordinated one-click research endpoint");
assert.ok(searchSource.includes("Search stocks, companies and financial topics") && marketPanelSource.includes("Run intelligence search"), "Global search and the Markets workspace support stocks, companies and general financial questions");
assert.ok(marketPanelSource.includes("report.fiveYearHistory.message") && marketPanelSource.includes("report.fundamentals.message"), "The report explicitly displays five-year history and fundamental-data coverage");
assert.ok(marketPanelSource.includes("report.scenarios.message") && marketPanelSource.includes("report.investmentPlan.message"), "Future scenarios and investment plans are shown only when supported");
assert.ok(marketPanelSource.includes("report.forecast.generated") && marketPanelSource.includes("rawCandlesReturned: false"), "The report keeps validated forecasts and raw candles gated");
assert.ok(marketPanelSource.includes("si-probability-track") && marketPanelSource.includes("Historical scenarios"), "The report visualizes experimental historical scenario distributions");
assert.ok(marketPanelSource.includes("Weekly price trend") && marketPanelSource.includes("si-trend-chart-line"), "The report renders a derived weekly trend chart without raw price bars");
assert.ok(marketHistorySource.includes("buildWeeklyIndexedTrend") && marketHistorySource.includes("rawPricesReturned: false"), "The historical provider builds a weekly rebased chart while withholding exact prices");
assert.ok(marketPanelSource.includes("technicalIndicators") && marketPanelSource.includes("si-technical-view"), "The report shows derived SMA, RSI and MACD technical context");
assert.ok(marketPanelSource.includes("modelResearch") && marketPanelSource.includes("si-model-research"), "The report shows walk-forward and holdout model research diagnostics");
const forecastHandoffSource = await readFile(new URL("./src/forecast-import-handoff.ts", import.meta.url), "utf8");
const forecastHandoffTradingSource = await readFile(new URL("./src/trading-intelligence.tsx", import.meta.url), "utf8");
assert.ok(marketPanelSource.includes("queueForecastImportPrefill") && marketPanelSource.includes("openForecastIntelligenceForReport"), "The stock report hands its resolved instrument into Forecast Intelligence");
assert.ok(forecastHandoffSource.includes("consumeForecastImportPrefill") && forecastHandoffTradingSource.includes("consumeForecastImportPrefill"), "The lazily mounted Forecast Intelligence importer consumes the queued instrument hint");
assert.ok(forecastHandoffTradingSource.includes('setImportFormat(venue === "NSE" ? "nse-udiff" : venue === "BSE" ? "bse-udiff" : "standard")'), "The import handoff chooses NSE/BSE UDiFF for the matching exchange");
assert.ok(marketHistorySource.includes("buildMultiHorizonDecision") && marketHistorySource.includes("trialInventoryComplete: false"), "The historical provider evaluates multi-horizon research without bypassing trial-inventory gates");
assert.ok(marketPanelSource.includes("pageExcerpt") && marketPanelSource.includes("/api/v1/research/page"), "The report retrieves bounded original publisher-page text for source review");
assert.ok(marketPanelSource.includes("report.resolution.candidates") && marketPanelSource.includes("Research this instrument"), "Ambiguous stock symbols can be disambiguated by exchange");
assert.ok(marketPanelSource.includes("report.research.results.map") && marketPanelSource.includes("source.url"), "Research results link to original publishers");
assert.ok(marketPanelSource.includes("DIRECT_SEARCH_PROVIDERS") && marketPanelSource.includes("si-search-fallback-links"), "Stock Intelligence exposes direct search alternatives when metasearch has no results");
for (const searchHost of ["www.google.com/search", "www.bing.com/search", "html.duckduckgo.com/html", "search.brave.com/search"]) {
  assert.ok(marketPanelSource.includes(searchHost), "Missing direct search fallback provider: " + searchHost);
}
assert.ok(marketPanelSource.includes("report.marketData.summary.sample?.windowEnd") && marketPanelSource.includes("report.marketData.summary.retrievedAt"), "Derived historical summaries expose source event time and retrieval time");
assert.ok(marketPanelSource.includes("report.marketData.summary.metrics.dailyReturnStdDevPct") && marketPanelSource.includes("report.marketData.summary.metrics.maxDrawdownPct"), "Derived history metrics are displayed without implying raw candle access");
assert.ok(marketPanelSource.includes("personalised financial advice") && marketPanelSource.includes("report.research.warning") && stockIntelligenceSource.includes("Search titles and excerpts are unverified source-discovery material"), "Search output discloses source verification and advice limitations");
assert.ok(marketHistorySource.includes("DARKFINMO_MARKET_HISTORY_PREVIEW_ENABLED") && marketHistorySource.includes("disabled_by_deployment_config"), "Free historical provider requires explicit deployment opt-in");
assert.ok(match[1].includes('crypto.subtle.digest("SHA-256"'), "Source recovery downloader calculates archive SHA-256 when Web Crypto is available");
assert.ok(match[1].includes('const checksumBlob=new Blob([digest+"  "+archiveName+"\\n"],{type:"text/plain;charset=utf-8"});'), "Checksum sidecar uses sha256sum-compatible digest, two-space filename separator, and trailing newline");
assert.ok(match[1].includes('archiveName+".sha256"'), "Source recovery downloader exports a checksum sidecar");
assert.ok(match[1].includes("A checksum match verifies file integrity, not a successful restore"), "Source recovery discloses what checksum verification does and does not prove");

const stockPickerSource = await readFile(new URL("./src/stock-picker.tsx", import.meta.url), "utf8");
const stockPickerStyle = await readFile(new URL("./src/stock-picker.css", import.meta.url), "utf8");
assert.ok(stockPickerSource.includes("catalogLoading") && stockPickerSource.includes("Loading the starter instrument catalogue"), "Stock picker distinguishes catalogue loading from an empty result");
assert.ok(stockPickerSource.includes('role="group" aria-label="Filter instruments by market"'), "Market filters expose a named control group");
assert.ok(stockPickerSource.includes('role="status" aria-live="polite"') && stockPickerSource.includes("selected. Run intelligence search above"), "Instrument selection is announced with the next action");
assert.ok(stockPickerSource.includes("Use in search"), "Instrument selection wording matches its actual prefill behavior");
assert.ok(stockPickerStyle.includes(":focus-visible") && stockPickerStyle.includes("prefers-reduced-motion"), "Stock picker controls have visible keyboard focus and reduced-motion support");

const researchDeskStyle = await readFile(new URL("./src/research-desk.css", import.meta.url), "utf8");
assert.ok(researchDeskStyle.includes(".research-desk-v1 :is(input,button,a):focus-visible"), "Research Desk inputs, actions and source links expose visible keyboard focus");
assert.ok(researchDeskStyle.includes("@media(max-width:640px)") && researchDeskStyle.includes("research-desk-actions .research-desk-actions button{flex:1 1 auto}"), "Research Desk result actions reflow for narrow screens");
assert.ok(researchDeskStyle.includes("prefers-reduced-motion:reduce"), "Research Desk result transitions respect reduced-motion preferences");

console.log("DarkFinmo smoke checks passed: UI, search, market-source disclosures, canonical OHLCV provenance and deployment boundaries.");
