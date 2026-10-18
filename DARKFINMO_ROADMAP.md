# DarkFinmo product roadmap

Last updated: 2026-10-18
Product: DarkFinmo — independent from FinPilot AI and DarkLight.
Current preview: https://darkfinmo-preview.onrender.com
Current Render service: `darkfinmo-preview`
Isolated repository: https://gitlab.com/darkfinmo/darkfinmo (private)
Active branch: `main`
Established preview source (verified in Render settings): `https://gitlab.com/darkfinmo/darkfinmo`, branch `main`. Source Health & Freshness panel code and later documentation updates are deployed on both Render services. Latest Render settings for both `darkfinmo-preview` and `darkfinmo-isolated-validation` show `healthCheckPath: /api/health` (validation setting update returned to live status at 2026-10-17T13:49:58Z). Public health JSON remains unobserved from this checking environment.
Historical market-data code/test baseline: `2bbd3dfeb4706842fe8d34b4521f720102859c51`; the current Phase 0 recovery/checksum hardening is tracked by the Phase 0 audit section below.

This roadmap is the project execution source of truth. A phase is not complete because the UI exists; its acceptance checks must pass against the running deployment and the actual supported data sources. Preserve accurate status labels; never claim forecasts, AI learning, live quotes, or security are proven without evidence.

## Active priority — Phase 1 functional website foundation

The user's current priority is to make DarkFinmo genuinely usable as a website before resuming Phase 0 backup/history work or advancing later backend/AI phases. Phase 0 remains open and paused. The detailed Phase 1 scope, research, acceptance criteria and implementation sequence are tracked in [PHASE1_WEBSITE_PLAN.md](PHASE1_WEBSITE_PLAN.md). This supersedes the prior ordering of work but does not erase the existing market-data workstream, now labelled Phase 1B.

Current Phase 1 usability slices are live on both Render services: accessible mobile navigation (`900c9c60`), fail-closed unknown-symbol handling (`85183dde`), watchlist removal (`c7e70663`), Research Desk shortcut for unmapped watchlist symbols (`13ce5d8b`), and narrow-screen watchlist action reflow (latest mobile CSS commit recorded in history). Both Render builds pass 98 tests with 0 failures and smoke success. The latest watchlist follow-up also normalizes legacy mixed-case symbols on removal and restores keyboard focus after the row disappears. New additions now reject duplicates regardless of stored symbol casing. Manual browser/device verification, GitLab CI identity verification, and the React build-pipeline gate remain open.


## Phase 1 React navigation migration — 2026-10-18

A review-only migration slice is prepared on GitHub branch `feat/phase1-react-vite-nav-shell` and draft PR [#2](https://github.com/mixmasti12-create/darkfinmo/pull/2). It is not merged or deployed. The live Render services continue to use this repository's `main` branch and the current `npm test` / `npm start` commands.

- React owns only the navigation shell in the existing `#sidebar` mount point. The prior page is preserved in `legacy-index.html`; the other page workflows and Node API routes remain unchanged.
- The existing router and React navigation coordinate with `darkfinmo:navigate` and `darkfinmo:page-changed` events.
- The Node server prefers `dist/index.html` when available, safely serves flat compiled assets from `dist/assets`, and falls back to the legacy page if no compiled output exists. The mobile drawer enhancer is injected only once in development or production.
- The feature branch includes pinned React/TypeScript/Vite dependencies, a lockfile, TypeScript validation, production compilation, existing tests, and a smoke test against a server serving built assets.
- GitHub Actions run `39113143036` passed dependency installation, typecheck, existing tests/smoke checks, production build, and built-server smoke checks for the navigation implementation. Documentation updates after that run are still subject to rerun validation.
- Render build-command mutation is not available in the connected service tools. Do not activate the compiled client until an existing-service build command can be changed and verified on `darkfinmo-isolated-validation` first; never sync a new Blueprint blindly.
- Open gates: copy this reviewed slice into a GitLab feature branch without altering GitLab `main`, inspect the latest PR checks, verify GitHub-to-GitLab source consistency, manually verify browser/device behavior, and later validate the Render build before deployment.

This is a migration foundation only. It does not prove browser-device acceptance, licensed market-data availability, forecast validity, authentication, durable persistence, or live trading. Preserve all demo disclosures and fail-closed data behavior.

## Required phase execution protocol

For every phase, in order: (1) audit repository code, tests, roadmap, live service configuration, latest commit, and deploy logs; label every acceptance gate passed, partial, blocked, or unverified; (2) research current official documentation, terms/licensing, quotas/costs, and safe alternatives before implementation; (3) write the phase's detailed plan and acceptance criteria into this roadmap; (4) implement the phase in one coherent batch where feasible while preserving the known-good live revision; (5) run automated, edge-case, and smoke tests, then confirm both Render services' actual build logs and final live commit; (6) update this roadmap with evidence and blockers. Do not advance to the next phase until the current phase's acceptance criteria pass. When an external permission, endpoint, credential, or service setting cannot be verified/changed with available tools, keep the gate open and document the safest alternative rather than claiming completion.


**Current app/config change:** `render.yaml` is committed at `e1abb82b`. The earlier health-check summary was committed at `d9f0f907`; the later recovery research and documentation corrections are recorded in the follow-up commits listed in the audit section below. Current Render settings now report `/api/health` on both services, including validation (service update returned live at 2026-10-17T13:49:58Z). The most recent full code-build logs for both show 97 tests, 0 failures, and smoke checks passed; the settings update itself did not emit a new test-log run. Phase 0 is now 6/10 major gates passed (60%). Off-host restore, filtered Git history, independent public JSON inspection, and manual provider/browser verification remain open.

## Phase 0 audit and execution plan — 2026-10-17

**Progress estimate: 6/10 major gates passed (60%).** This is a count of distinct acceptance outcomes, not repeated checklist entries. Passed: dedicated private application repository; preview cutover to that repository; both Render services deployed from current `main`; the latest full Render code-build logs report 97 tests passed, zero failures, and smoke checks successful; protected recovery archive/checksum implementation has automated regression coverage; `/api/health` is now configured in Render settings on both services. The verifier strengthens repeatable restoration but does not itself count as an off-host restore.

**Research:** Render documents HTTP health checks via service settings or Blueprint `healthCheckPath`; current settings now show `/api/health` on both existing services. A committed Blueprint does not by itself prove it was synced; in this case the live setting is independently confirmed from the Render service records. GitLab documents mirroring as the way to preserve commits, branches and tags; the dedicated repository's initial import is a fresh history, so filtered-history preservation remains outstanding. Public health/API URLs could not be fetched through the available web inspection tool, so no HTTP response body is claimed as observed.

**Implementation plan:** (1) retain the known-good Render baseline; (2) add a no-dependency recovery verifier that checks the SHA-256 sidecar, parses and validates the gzip/TAR structure, rejects path traversal, links, secret/dependency paths and missing application files, extracts into a temporary directory, and runs the recovered app's test command; (3) add automated fixtures for valid archives, the legacy nested layout, bad checksums, malformed TAR headers, excluded files, unsafe paths and lifecycle hooks; (4) document the exact recovery command and keep unproven operational gates open.

**Remaining external acceptance gates:** save a fresh protected archive outside GitLab/Render and execute the verifier against it; preserve a filtered DarkFinmo-only history mirror without FinPilot AI or DarkLight content; independently observe the public JSON endpoints and click through the provider panel in a browser. The Render connection confirms the health-check setting, but public endpoint payloads remain inaccessible to this checking environment and the recovery token value is not readable. These constraints are not represented as successful checks.

Official references: https://render.com/docs/health-checks ; https://render.com/docs/blueprint-spec ; https://docs.gitlab.com/user/project/repository/mirror/ ; https://render.com/docs/deploys.


## Current verified baseline

- [x] Established Render preview is connected to the dedicated private repository `darkfinmo/darkfinmo`, branch `main`, repository root; build `npm test`, start `npm start`. Current Render deployment records confirm the latest `main` revision is live on both services. The `/api/health` response now includes the actual Render Git branch and commit when supplied by the runtime, so the public endpoint can identify its deployed revision when directly reachable.
- [x] Set `/api/health` on the separate `darkfinmo-isolated-validation` service. Latest Render settings now confirm the path, and its settings-update deployment returned `live` on 2026-10-17.
- [x] Created a separate private repository and imported only DarkFinmo application/source files and tests to its `main` branch (initial import commit `9cada2b81e50147efc84dc8e4f3cc9bb968cb043`).
- [x] Isolated repository validated on Render service `darkfinmo-isolated-validation` at https://darkfinmo-isolated-validation.onrender.com. Commit `c5ef2af3ab2b3a7e9639fb7f2afbcc0bed34ede9` passed all 66 automated tests and the DarkFinmo smoke checks, and Render reports the service live. The recovery archive now supports both the old nested layout and the isolated root layout.
- [x] Switch the established `darkfinmo-preview` service to the isolated repository; Render settings verify the source/branch and its latest deployment is live. Render now has `/api/health` configured for that service, and the settings-only deployment completed successfully. [ ] Independently fetch and inspect the public JSON response; direct access from this checking environment is unavailable, so the payload is not independently observed here. [x] Configure `/api/health` on the separate validation service; the current Render settings readback confirms it and its settings update reached live on 2026-10-17.
- [ ] Preserve filtered DarkFinmo-only Git history; the initial import is a fresh commit and does not preserve the old mixed repository history.
- [x] Latest code validation: both Render build logs for commit `e05d2bc6` report 97 tests passed, zero failures, and successful DarkFinmo smoke checks.
- [x] Market Explorer now contains the Source Health & Freshness panel. It makes a live health request and BTC-USD quote request, shows provider status/reason plus exchange-trade, retrieval, validation and age timestamps, and marks equity/search metadata as configuration rather than proof of live availability. It also displays the branch/commit returned by `/api/health` when Render supplies them, for comparison with deployment records.
- [ ] Manually run the new panel in a browser and confirm actual public provider outcomes; Render deploy success alone does not prove all third-party feeds are reachable.
- [x] Research Desk displays UTC retrieval time separately from source publication date and exposes day/month/year time-window requests.
- [x] Crypto quote adapters check public Coinbase Exchange and Kraken last-trade snapshots for BTC-USD and ETH-USD; the UI distinguishes exchange trade time (`quotedAt`), source retrieval time (`retrievedAt`), and validation time (`checkedAt`). These are exchange-specific snapshots, not a consolidated quote.
- [x] Equity adapter validates daily OHLCV bars and labels historical data separately from a live quote; it requires a configured Alpha Vantage key.
- [x] Forecast API intentionally abstains/unavailable until a validated forecast engine is actually configured.
- [x] Protected source-archive endpoint exists; `DARKFINMO_SOURCE_BACKUP_TOKEN` is configured as a Render secret on both the legacy preview and isolated service. The token itself is not committed. A same-project recovery branch exists at commit `2bbd3df`.
- [x] Automated archive regression test decompresses the protected recovery response, checks that application/test/documentation files are included, and verifies `.git`, `node_modules` and `.env*` paths are excluded. This tests archive generation only; it is not an off-host backup or clean restore.
- [x] Browser recovery download computes a SHA-256 checksum when Web Crypto is available and saves a sibling `.sha256` file; the screen explicitly warns that a checksum is not a restore test.

- [ ] Download a fresh archive from https://darkfinmo-isolated-validation.onrender.com and store it outside GitLab/Render; restore-test it in a clean directory.
- [x] Create a dedicated private DarkFinmo repository independent from the mixed-name project and copy only DarkFinmo app/source files and tests.
- [ ] Transfer filtered DarkFinmo-only Git history separately without exposing or importing FinPilot AI or DarkLight history.
- [x] Cut over the established `darkfinmo-preview` service to the isolated repository. Current Render settings confirm both services use `darkfinmo/darkfinmo`, branch `main`, root directory blank, build `npm test`, start `npm start`, and health-check path `/api/health`.
- [x] Verified no-cost automated test/build gate: both Render services watch `main`, run `npm test` before deploy, and have recorded 66/66 tests plus smoke-check success on the latest previous code release. Render preserves the prior successful deployment if a build fails. [ ] A GitLab-native CI job is configured in `.gitlab-ci.yml`, but execution is blocked by GitLab's explicit identity-verification requirement (pipeline-creation API returned HTTP 400); no GitLab job ran. The Render-native build/test gate remains the release fallback, and merge-request/branch-protection enforcement is unverified.
- [ ] Independently exercise the running API and provider calls. Automated mocks alone do not verify provider availability or production market coverage.

## Phase 0 — Validation health-check configuration (verified in Render settings, 2026-10-17)

**Audit:** Latest Render readback now shows `healthCheckPath: /api/health` on both existing service records. Validation's latest service settings were updated at 2026-10-17T13:49:58Z and the corresponding deployment record is `live`. The latest app/config revision remains on both services.

**Research:** Render's official Health Checks docs say HTTP checks GET the configured path and consider 2xx/3xx within five seconds healthy. Render supports Dashboard Settings or Blueprint `healthCheckPath`. Its Blueprint spec allows an existing resource to be adopted by exact service name, but changes apply on Blueprint sync; a file commit alone does not update service settings. Do not manage a service from multiple Blueprints. References: https://render.com/docs/health-checks ; https://render.com/docs/blueprint-spec ; https://render.com/docs/infrastructure-as-code.

**Implementation:** Commit `6d183206ae528fc24b3bcb7cd971e01695909ae5` recorded the researched plan; commit `e1abb82b0748aad0f05b4c8b7ef7c58be85b3ee4` added `render.yaml` with the two matching service names, private repo, `main` branch, Node runtime, Singapore region, Free plan, `npm test` / `npm start`, one instance and `healthCheckPath: /api/health` for both. Secrets, environment variables, IP allow-lists, domains and unrelated resources are not declared. Repository readback exactly matched the committed YAML.

**Deployment and acceptance status:** Render's available connector did not expose a service-settings mutation or Blueprint-sync action, so the YAML itself was not assumed to apply settings. The live Render service records now show `/api/health` on validation and a `live` service-update deployment; this closes the health-check configuration gate. The latest independent public URL open was inaccessible, so the HTTP response body and provider panel remain unverified. Dashboard: https://dashboard.render.com/web/srv-db97348473hc73b0n890.

## Phase 0 — GitLab-native CI recovery (configured, execution blocked; 2026-10-17)

**Audit:** The dedicated repository's main tree did not have `.gitlab-ci.yml`. Project metadata shows shared runners are enabled. The repo's `package.json` has no dependencies and `npm test` runs the complete Node test suite plus `smoke-test.mjs`.

**Research and cost decision:** GitLab's official documentation states Free namespaces receive 400 instance-runner compute minutes per month, and jobs stop when the quota is exhausted. To minimize cost, exactly one Linux job is configured, with no dependency install, cache, artifacts, secrets, API calls, or second provider. We will not purchase additional minutes. References: https://docs.gitlab.com/ci/pipelines/compute_minutes/ ; https://docs.gitlab.com/ci/quick_start/tutorial/.

**Implementation:** Commit `4b5a213d529c7fd6237281ccef58941c990a98ee` added root `.gitlab-ci.yml`, which runs `node --version`, `npm --version`, and `npm test` on merge-request pipelines and pushes to the default branch only. This makes the intended test job configuration available for later execution without adding runtime dependencies.

**Verified blocker:** GitLab push pipeline `2958504765` for commit `4b5a213d` was marked failed immediately and contains zero jobs. An explicit pipeline creation request returned HTTP 400 with: `Identity verification is required in order to run CI jobs`. This is an account-level prerequisite, not a test failure. No job ran, so GitLab CI acceptance is **blocked/unverified**, not passed. Do not attempt to bypass GitLab's identity verification.

**Alternative release gate:** Both Render services have a Render-native build command `npm test`; the last fully verified app release `e05d2bc6` recorded 97/97 tests and smoke checks passing on both. Continue using Render's test-before-deploy gate as the available no-new-provider fallback; independently verify the newest deployment after commits. A green GitLab merge-request status and branch-protection enforcement remain unavailable until GitLab permits jobs to run.

**Acceptance criteria:** After the account-level requirement is completed in GitLab, a new pipeline must create a real test job, execute the full `npm test`, and pass before this gate can be marked complete. A failed empty pipeline, a config file alone, or Render tests alone do not satisfy GitLab-CI acceptance.

## Phase 0 — Source isolation, recovery and CI (in progress)

1. Preserve the current successful Render preview and its source revision.
2. Save a current source archive outside the hosting provider and Git host; test extraction and `npm test`.
3. A separate private repository now contains only the DarkFinmo application and tests. Its initial source-import commit does not yet preserve filtered history from the legacy mixed repo. Do not move FinPilot AI production or DarkLight code into it. Keep secrets out of archives and commits.
4. A separate free Render validation service and the established `darkfinmo-preview` are both configured from the isolated repository. Latest full code-build logs report 97 tests, 0 failures, and successful smoke checks on both. Both Render settings now have `/api/health`; direct public URL inspection from this checking environment remains unavailable, which does not prove an outage.
5. Use the current Render-native build/test gate for every commit to `main`: both services run `npm test` before deploying. This path requires no external CI account authorization and has recorded 66 passing tests plus smoke checks. Do not describe it as a pull-request check; independent branch/PR status checks remain a future optional enhancement.
6. Update repository/service names and documentation so the two products cannot be mistaken for one another.

Exit criteria: an independently restorable source copy and history exist; the separate repository can run tests; the Render main-branch build/test gate has a real completed result; the isolated preview is verified from the intended source. A standalone PR status check is not part of the current no-cost gate.

## Phase 1B — Timestamped, licensed market data (implementation validated; external acceptance open)

### Research and source decision — 2026-10-17

Do not replace licensed stock feeds with unofficial exchange scraping. NSE's official policy governs data use and redistribution. Alpha Vantage grants personal, non-commercial use unless agreed otherwise in writing. Coinbase's Market Data Terms (last updated August 7, 2026) limit use to personal/research and prohibit public display/redistribution to third parties without prior express written consent; they also restrict using its data to train or improve AI/ML systems. Kraken says prior permission is required for some uses, including non-personal commercial use of public-endpoint data. DarkFinmo therefore fails closed by default for these three providers. Public API access and test fixtures do not prove public-display rights.

References: https://www.nseindia.com/static/market-data/nse-data-policy ; https://www.alphavantage.co/terms_of_service/ ; https://support.twelvedata.com/en/articles/5332349-commercial-and-personal-usage ; https://www.coinbase.com/legal/market_data ; https://docs-legacy.kraken.com/api/docs/guides/global-intro/ .

### Detailed phase plan and implementation record

1. [x] Define a versioned, shared provenance contract for instrument, asset class, exchange, currency, interval, provider, source time, retrieval/receipt time, validation time, freshness, cache age, quality flags, verification status, and data-use rights status.
2. [x] Attach schema version 1 provenance to both supported public crypto source records. Preserve trade, retrieval, validation, freshness and cache metadata; never call these consolidated quotes. [x] Public API calls are blocked unless both provider approval flags are explicitly set after rights review.
3. [x] Attach provenance to historical equity bars while keeping the latest bar date date-only. Unknown exchange and listing currency remain null. [x] Public retrieval is blocked until Alpha Vantage application-use rights are confirmed and the explicit approval setting is enabled.
4. [x] Add provenance to API-submitted historical series and browser-local CSV data. User-supplied series show their actual receipt/validation time, no invented provider retrieval time, and unverified source status.
5. [x] Add automated schema and integration regressions, including malformed timestamps, impossible dates, placeholder currency, cache age, failed/unverified sources, and rights status.
6. [x] Render build verification: the provenance integration release (`e37636dc`) passed 93 tests; the newer fail-closed provider-permission release (`cb65d906`) passed 97/97 tests, zero failures, and smoke checks on both preview and validation services. No real market provider was enabled by these test flags.
7. [ ] Independently observe live responses from the public deployed endpoints and manually click through the Source Health & Freshness, equity-history and CSV-import screens. The current checking environment cannot resolve/fetch the public Render URLs, so no public provider result is claimed as observed.
8. [x] Implement fail-closed default gates for Coinbase, Kraken, and Alpha Vantage. [ ] A human must still confirm applicable permissions/terms before setting any approval variable; the production flags are deliberately not enabled.
9. [ ] Independently inspect deployed health/market-source JSON responses and manually verify the browser panels; the public Render URLs remain inaccessible from this check environment.
9. [ ] Add more providers only after documented permitted use, quotas, timestamps, currencies, cache behavior, and fallback behavior are verified. Do not scrape NSE or other exchange web pages without permission.

10. [x] Add permission-gated default behavior: unapproved Coinbase/Kraken quote requests and Alpha Vantage history requests stop before an upstream call; the APIs expose a clear permission-pending state. Only test fixtures set explicit approvals; production permission variables remain unset.
**Acceptance boundary:** the data contract and code regressions are implemented and build-tested; Phase 1 is not fully accepted until public provider reachability and applicable data-use rights have independent evidence. Forecast generation remains disabled; provenance is not a trading signal.

## Phase 1B follow-up — Google-first, zero-cost research (implemented and build-verified)

### Research findings — 2026-10-17

- Google Search documents that automated queries/scraping without express permission violate its search spam policy and Terms of Service. DarkFinmo will use user-initiated Google pages in a normal browser tab; it will not proxy-scrape Google or bypass access controls.
- Google's Finance disclaimer says market information may be delayed/unverified and restricts copying, modifying, downloading, storing, reprocessing, transmitting or redistributing that data, including commercial use, without prior written consent. Google Finance may be opened for the user to inspect, but its quotes will not be automatically ingested, cached, or republished by DarkFinmo.
- Existing public SearXNG instances are free/keyless but are third-party services subject to uptime and rate limits. They must become an explicitly optional fallback, not the default or a critical dependency. The default research route should work even if the DarkFinmo search endpoint and every metasearch node are unavailable.

Official references: https://developers.google.com/search/docs/essentials/spam-policies ; https://policies.google.com/terms ; https://www.google.com/intl/en_uk/googlefinance/disclaimer/ ; https://support.google.com/websearch/answer/2466433?hl=en.

### Detailed implementation plan and acceptance criteria

1. [x] Make the Research Desk default action open a Google Search results tab directly from the user's click. Reuse the query and provide a Google time-window filter where supported. Do not fetch Google Search pages from DarkFinmo.
2. [x] Put direct Google Search, Google News and Google Finance links first. Keep Bing, DuckDuckGo, Brave and Wikipedia as visible alternatives; no single search service is required to launch a research session.
3. [x] Move the current SearXNG proxy flow behind a separate opt-in control named as an optional community metasearch. Its failure does not block Google Search, source-note capture, or export.
4. [x] Add local-only evidence capture for a user-supplied original source URL, title, optional publication date, and the user's own notes. Record capture time separately from publication date. Reject malformed/non-HTTPS URLs and overlong inputs. User-entered sources, dates, and notes remain unverified.
5. [x] Users can remove source notes and export the local source-note collection as JSON. Notes are not sent to a server or external provider by default.
6. [x] The UI warns against copying/storing Google Finance quote data without permission. Google Finance is a user-directed research destination, not a quote backend. User-supplied CSV remains the no-key path for numeric historical-series analysis.
7. [x] Smoke/regression checks cover Google-first navigation, no required search API call on the default action, the optional metasearch control, local evidence storage/export, and non-verification disclosures.
8. [x] Final release `e05d2bc6` is live on both Render services. Both build logs report 97 tests passed, zero failures, and successful DarkFinmo smoke checks.

**Verified result:** the default Research Desk action opens Google directly and does not call `/api/v1/research/search`. The optional SearXNG feature remains available only after a separate user click. Locally stored notes can be removed and exported. The default workflow still needs a browser/network connection to Google itself, and the result contents are not automatically imported.

**Zero-cost acceptance rule:** no API key, paid plan, server-side Google scraping, or public metasearch uptime is required to open Google research, record source notes locally, or use CSV historical analysis. This does not make Google Finance's displayed market prices legally available for automated ingestion; provider/data licensing remains a separate gate.



1. Establish a shared data record contract with instrument, exchange, currency, interval, provider, source quote/bar time, source retrieval time, validation time, freshness, cache age and quality flags.
2. [x] Implement a visible Source Health & Freshness panel in Market Explorer. It runs an actual `/api/health` check and a BTC-USD source request, displays provider statuses/errors/timestamps and source coverage, and labels equity/search configuration separately from live-tested feeds. [ ] Browser click-through and real-provider availability still need verification.
3. Keep crypto and equities separate; do not label exchange last trades as consolidated quotes. Never fabricate a retrieval timestamp when a request failed.
4. Expand source coverage only after official docs, current quotas, intended-use/display/redistribution terms and timestamp semantics are reviewed.
5. Keep equity data unavailable when the data key or rights are absent. Do not scrape NSE or other exchanges without permission.
6. Test timeouts, stale data, source disagreement, rate limits, malformed records, provider outage and cache behaviour.
7. Validate current API outputs in the deployed service, not just mock tests.

Exit criteria: every displayed live datum has traceable provenance, correct UTC timestamps, currency and interval; stale/failed sources cannot trigger analysis as if valid; all limitations remain visible.

## Phase 2 — Durable storage and authentication

- User authentication, secure sessions, logout and account recovery.
- Database-backed, user-scoped watchlists, portfolios, forecasts and paper-trading records.
- Migrations, validation, least-privilege access, backup/export and restore tests.
- Do not use ephemeral service disk for durable user records.

Exit criteria: data survives restart/redeploy; cross-user access tests pass; backup restoration is demonstrated.

## Phase 3 — Real research, charts and One-Click Analysis

- Replace illustrative price paths with traceable supported market data or clearly labelled user-supplied history.
- Show source, as-of timestamps, data frequency, currency, missing periods and stale state.
- Calculate descriptive indicators (returns, moving averages, volatility, drawdown) without presenting them as forecasts.
- Improve mobile navigation, prominent search, result citations and source-quality checks.

Exit criteria: each graph and calculation can be reproduced from visible input records; no fictional price is shown as live.

## Phase 4 — Reproducible paper trading

- Correct order lifecycle, validation, fills, cancellations, positions, cash and append-only trade ledger.
- Model fees, applicable taxes and slippage using documented dated assumptions.
- Enforce chronological fills; do not use unavailable future prices. Daily bars support daily simulation, not purported tick/intraday execution.
- Test a ₹1,000 account, invalid orders, insufficient funds, restarts and reproducible P&L.

Exit criteria: independent replay reproduces order events and account balances; there is no real-broker execution in this phase.

## Phase 5 — Forecast engine and strategy evaluation

- Start with simple baselines; define the prediction target and horizon.
- Use chronological train/validation/test splits and walk-forward evaluation, avoiding leakage and repeated tuning on the final test set.
- Freeze forecast-time inputs, model version and issue time; settle against later timestamped observations.
- Report sample size, test window, uncertainty/calibration, error metrics, drawdown, turnover and performance after costs.
- Abstain when evidence or data coverage is insufficient.

Exit criteria: a third party can reproduce out-of-sample results; no accuracy/profitability claim without evidence.

## Phase 6 — Agent Council

- Quant researcher: evidence-based signals and features.
- CFO: costs, expected outcomes, assumptions and budget constraints.
- Risk officer: stale data, exposure, downside and loss limits.
- Judge: contradictions, evidence references and abstention rules.
- CEO: final traceable decision brief with uncertainty.

Exit criteria: each agent actually executes its defined module/model/tools and records provenance. Static demo text must not be called live AI.

## Phase 7 — Measurable learning

- Record immutable forecasts, source cutoffs, outcomes, strategy version and net simulated results.
- Compare candidates against the same baselines, periods and costs.
- Keep untouched evaluation data separate from tuning; require controlled, reversible promotion.
- Never treat self-reported scores or a short winning streak as proof of learning.

Exit criteria: every claimed improvement has out-of-sample evidence, sample size, risk context and reproducible comparison.

## Phase 8 — Security, compliance and limited beta

- Run authentication/session, authorization, input, rate-limit, secret and audit checks.
- Verify database and source recovery, deployment rollback, monitoring and mobile journeys.
- Review data licensing and India-specific financial regulatory obligations before offering personalised recommendations or performance claims.
- Start as a paper-only beta; real broker execution requires a separate review and approval.

Exit criteria: security and restore tests pass, data terms are documented, supported functionality is honestly described, and no unvalidated forecasting or trading feature is marketed as live.

## Non-negotiable constraints

- Aim for ₹0 additional spend where practical; verify current free limits and restrictions before depending on a service.
- Never scrape exchange websites in violation of published terms.
- Never mix DarkFinmo with FinPilot AI or DarkLight.
- Never claim 80–90% forecast accuracy, profitability, live market coverage, autonomous learning or production security without measured evidence.
- Every online record gets a real retrieval timestamp; source publication/trade/bar timestamps stay distinct.


## Phase 0 follow-up — off-host backup research and access limits (2026-10-17)

**Audit starting point:** before this recovery follow-up, `main` was at `ccb5a04ddb817cc633fbcb0c71647a88e691625c`. The research note was committed as `7817d6321c0cd5ad3c50b64cfd0208790a431fda`, then its pipeline reference was corrected in `63d8781f231f7e37571e6965a084ba381178be41`. Both `darkfinmo-preview` and `darkfinmo-isolated-validation` are live on this revision, and current Render service records show `/api/health` on both. Each service's latest build log contains the existing recovery-verifier regression tests; the deployment remains healthy at the service/deploy metadata level. GitLab pipeline [#17](https://gitlab.com/darkfinmo/darkfinmo/-/pipelines/2958644765) for the research-note commit `7817d632` failed before any job ran (the job list is empty) because account identity verification is required; Render's build-and-test-before-deploy remains the working validation path.

**Research findings:**
- GitLab's repository archive API can export the source tree at a ref, but a source archive is not Git history. Access to this private project requires authenticated access. GitLab's project export API supports a broader project export, and GitLab push mirroring can preserve commits, branches, and tags, but setting up a mirror requires destination credentials and repository/mirroring settings that are not available through the connected GitLab actions in this environment.
- The protected runtime archive route is `GET /api/v1/recovery/source.tar.gz` with a bearer token. The token is intentionally stored as a Render secret and is not readable through the current connector. The browser inspection tool cannot fetch the two Render JSON endpoints; this is an inspection-tool limitation, not evidence that the services are down. Do not remove authorization, expose the token in a URL, or claim a backup was downloaded.
- Codeberg's current FAQ says it does not offer general private hosting as its primary purpose and discourages private/proprietary use. Do not move DarkFinmo's private source there as a supposedly dependable free backup. Keep the project private and use a destination with explicitly suitable private-repository terms.
- Zero-cost safe path remains: use authenticated owner access to download the protected archive and its SHA-256 sidecar (or use GitLab's authenticated source archive for code-only recovery), save both locally/off-host, then run `node scripts/verify-source-backup.mjs <archive.tar.gz>` in a clean Node.js/npm environment. A genuine verifier run against a newly downloaded archive is still required.

**Gate decision:** No off-host archive or external history mirror was produced in this run, and no clean restore was executed. Keep those gates open; do not raise the Phase 0 count above 6/10. The available connection cannot safely provide the owner's recovery token or upload an authenticated backup to a destination without user-controlled credentials/access. The next executable owner-controlled operation is to download the protected archive and checksum in the authenticated recovery panel, then run the documented verifier; after that, continue with filtered Git-history preservation and direct public endpoint/browser checks.

Official sources:
- GitLab repository archive API: https://docs.gitlab.com/api/repositories/
- GitLab project import/export API: https://docs.gitlab.com/api/project_import_export/
- GitLab repository mirroring: https://docs.gitlab.com/user/project/repository/mirror/
- Codeberg FAQ/private repositories: https://docs.codeberg.org/getting-started/faq/

## Phase 1 — GitHub Actions fallback (workflow prepared; activation blocked; 2026-10-17)

**Why this route:** GitLab main pipeline `2958708351` for revision `543606ec5d1d01fef3bb139b218a490c64e7da9c` failed before starting a job; the job list is empty, and direct pipeline creation returned HTTP 400: `Identity verification is required in order to run CI jobs`. The Render build/test gate remains the actually executed release check.

**Prepared workflow:** `.github/workflows/ci.yml` pins the official `actions/checkout` v7.0.1 and `actions/setup-node` v7.1.0 release commits, grants `contents: read` only, sets Node.js 22, uses a 10-minute job timeout, and runs `npm test` on all branch pushes, pull requests, or manual dispatch. The project uses Node built-ins and has no external package dependencies or lockfile, so the workflow deliberately does not install dependencies or rely on package caching. Official release references: https://github.com/actions/checkout/releases and https://github.com/actions/setup-node/releases.

**Verified repository/access status:** the connected GitHub identity is `mixmasti12-create`. The user has confirmed via screenshot that the private repository `mixmasti12-create/darkfinmo` exists. However, the current ChatGPT GitHub connector reports zero accessible repositories and zero installed GitHub App accounts/installations; its requests for this private repo return 404. Treat this as an access/installation blocker, not as evidence that the repository does not exist. The workflow is prepared in the GitLab source but has not yet executed in GitHub Actions.

**Activation steps (never put secrets in chat or source):** do not create another repository; `mixmasti12-create/darkfinmo` already exists. First open ChatGPT Settings → Apps (or Plugins) → GitHub → repository management and grant the GitHub connection access to `darkfinmo`, then verify that its contents can be read. Next open GitLab Settings → Repository → Mirroring repositories and add a **push** mirror to `https://github.com/mixmasti12-create/darkfinmo.git`. Authenticate using a GitHub fine-grained token restricted to that repository with Contents read/write and Workflows read/write. Enter the token only in GitLab's mirror authentication fields—not in the URL, repository, workflow, or chat. Mirror unprotected and protected branches so feature-branch pushes are tested. GitLab documents this feature on its Free tier: https://docs.gitlab.com/user/project/repository/mirror/push/.

**Cost:** GitHub Free currently lists 2,000 hosted Actions minutes per month for private repositories; standard hosted-runner minutes are free for public repositories. Keep DarkFinmo private rather than exposing its source simply to avoid minute usage. Official billing reference: https://docs.github.com/en/billing/concepts/product-billing/github-actions.

**Acceptance status:** workflow file prepared — done; GitHub repository — blocked; authenticated push mirror — blocked; first real GitHub Actions run — not yet verifiable. A mirror-triggered push run will be independent CI but will not automatically become a required status on GitLab merge requests. Keep Render's build/test-before-deploy check as the release gate until actual GitHub runs and any merge-gating integration are verified. Do not report GitHub CI as active until a real run completes successfully.
