# DarkFinmo Phase 1 — Functional Website Foundation

Status: active priority, October 17, 2026.
Product: DarkFinmo only. Do not mix with FinPilot AI or DarkLight.
Phase 0 backup/history work is paused, not accepted; do not alter its count.

## Audit baseline

- Source starting revision: 44ac21115b8af09e7034ad1e184b362c8c43b9e7.
- UI: 110 KB single index.html with inline CSS/JavaScript plus same-origin .mjs modules.
- Backend: dependency-free Node.js ES modules in server.mjs.
- Both Render services: free plan, same private GitLab main branch, build command npm test, start command npm start, /api/health configured.
- An incremental React + TypeScript + Vite foundation is now prepared on the isolated GitHub feature branch; exact dependencies and a lockfile are present there. The GitLab main branch and Render services have not been switched to that build.
- The mobile drawer enhancements (backdrop, click-outside/Escape closing, `aria-expanded`, inert background, scroll containment, focus trapping and focus return) are implemented in `mobile-nav.mjs`. Automated smoke checks cover their wiring; real browser/device behavior still needs manual verification.
- Existing market permission gates, demo labels, and forecast abstention are correct safety behaviors; preserve them.

## Research and architecture decisions

- React's official guidance supports adding React to existing HTML and migrating incrementally instead of rewriting the entire page in one risky cutover: https://react.dev/learn/add-react-to-an-existing-project
- Use TypeScript for checked source, Vite for a reproducible production bundle, and same-origin compiled assets. References: https://www.typescriptlang.org/docs/handbook/migrating-from-javascript.html ; https://vite.dev/guide/ ; https://vite.dev/guide/backend-integration
- Render says its build command is responsible for dependency installation and compilation: https://render.com/docs/deploys . The connected Render tool can inspect services, list deploys and update environment variables, but it does not expose a service build-command update action. Updating render.yaml alone does not prove the two existing services were synced. Do not make the running site depend on packages or external CDN scripts that the deployment cannot reliably build or serve.
- Defer PWA installation/offline behavior until core journeys and the build pipeline pass: https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Making_PWAs_installable

## Execution plan

1. [x] Repair mobile drawer accessibility without changing the app's current backend, navigation model, or dependency-free runtime: backdrop, click-outside, Escape-to-close, aria-expanded/controls, and predictable focus on open/close (commit f2df6146).
2. [x] Extend smoke tests to prove those behaviors are wired; both Render builds report 98 tests, 0 failures and passing smoke checks, and both services are live on f2df61460d3e6af54c2b0c0484eaee07189ad787. This is automated verification, not independent visual/browser confirmation.
3. Prepare the React + TypeScript + Vite pipeline incrementally. Do not replace the whole 110 KB page at once. First migrated component is navigation/application shell; retain all current app modules until a migrated workflow has feature parity.
4. Gate any compiled-client activation on both existing Render services actually running dependency installation + test suite + client build. A committed Blueprint file alone is not evidence that Render's service configuration has changed.
5. Move one workflow at a time; preserve same-origin API endpoints, auth/data safety, all permission gates, and truthful demo/unavailable labels. Add error/loading/empty states and keyboard/mobile checks.
6. Later add PWA manifest/install/offline capabilities only with compatibility tests; browser support varies.

## Build-pipeline blocker and safe next action

Research verified that Render changes an existing service's build command through the service Settings page or a linked Blueprint sync. The connected Render tools here expose service inspection, deploy/log inspection and environment-variable updates, but not build-command updates; the local execution environment also has no Render API credential or authenticated CLI session. A new Blueprint can accidentally create duplicate resources if service matching is not reviewed, so do not create/sync one blindly.

**CI fallback (verified 2026-10-17):** GitLab CI pipeline creation is blocked before jobs start because GitLab requires account identity verification (`HTTP 400: Identity verification is required in order to run CI jobs`). To avoid depending on that account-level gate, DarkFinmo now has a prepared `.github/workflows/ci.yml` pinned to verified official action releases. It runs the existing Node.js 22 `npm test` suite and smoke check with read-only repository permissions for branch pushes, pull requests, and manual dispatch. This described the initial setup state. Since then, GitHub Actions has completed successfully on the migration branch (verified run `39113751499`), covering locked dependency installation, typecheck, the existing test suite, Vite build, and built-server smoke checks. This does not mean GitLab CI has been unblocked or the migration is deployed.

**Verified repository/access status:** private repo `mixmasti12-create/darkfinmo` is now accessible through the connected GitHub integration and has completed GitHub Actions runs. The earlier connector 404 note is historical and superseded by successful branch reads and CI. The migration slice has been copied into GitLab feature branch `feat/phase1-react-vite-nav-shell` and is under draft GitLab MR !1; the corresponding draft GitHub PR is #2. Subsequent documentation-only commits keep those branches in sync without changing application code. This is a manual branch copy, not an automatic mirror. GitLab-native job execution is still blocked by the separate identity-verification requirement. Automatic push mirroring, if desired later, must be configured in GitLab Repository → Mirroring repositories with a repo-scoped GitHub token entered only into GitLab settings; never put a token in chat or source. Do not use the FinPilot AI repository.

**Release gate while blocked:** the GitHub Actions migration-branch workflow is active and has passed its expanded gates, but this does not satisfy the currently blocked GitLab merge-request CI gate and does not prove deployment. Keep using Render's existing `npm test` build-before-deploy checks on GitLab `main`; both services remain configured to use `npm test` and `npm start`. Do not change that build command from the connector or activate the compiled client until validation has a verifiable build-command update and successful deployed check.
**Do not change the current build command yet.** First prepare React/Vite source, exact/pinned dependencies, a committed lockfile, production build output configuration, and passing tests. Once that code exists, update the validation service first to install dependencies, run the existing tests, and build the client; verify its live behavior, then apply the same command to preview. The legacy UI remains the fallback until that gate passes.

Official references: https://render.com/docs/deploys and https://render.com/docs/infrastructure-as-code.

## Acceptance criteria

- Mobile drawer works with mouse, touch, and keyboard; backdrop and Escape close it; ARIA open state is accurate; focus returns from a closed drawer; desktop navigation remains unchanged.
- Current automated tests and smoke checks pass; both Render services deploy and report the same intended source commit.
- React + TypeScript sources build deterministically into same-origin files; dependencies are locked, with no runtime CDN dependency; build errors block release.
- Existing search, market source status, CSV import/chart, research notes, portfolio/watchlist, risk calculator, paper-trading disclosures, learning and settings journeys remain operational during migration. Unsupported providers and forecasts stay clearly unavailable rather than inventing values.
- Manual verification targets 360, 390, 768, 1280 and 1440 CSS-pixel widths plus Android Chrome, iOS Safari and desktop browsers; check horizontal overflow, loading/error states, touch targets, and keyboard navigation.
- No added paid service or provider. Preserve a rollback path to the working legacy application until replacement workflows pass.
- Phase 1 is not complete until both deployments, automated smoke tests and direct browser behavior satisfy these criteria.

### Current implementation status — verified usability slices

**Mobile navigation:** implemented initially in `f2df6146`, then hardened for syntax validation, drawer scroll containment, `inert`/aria-hidden handling when closed, keyboard focus, Escape/backdrop closing, and background workspace inertness in `900c9c60`. The Node server injects same-origin `/mobile-nav.mjs`; automated server/smoke tests cover injection, same-origin serving, syntax and accessibility wiring.

**Real-first instrument lookup:** commit `85183dde12c7e43c280e399f0daf738bb79cdb94` removes the fallback that assigned unknown symbols a fabricated 100 price and 0% move. Known local symbols remain explicitly DEMO; unresolved inputs show no price, no synthetic analysis chart, and no forecast, with actions to open Research Desk or import historical prices. Unknown watchlist/legacy position items show “no price/unavailable” instead of invented values. Smoke checks assert this fail-closed behavior.

**Watchlist management and unknown-symbol research:** commit `a75541d88846f577a7526eb91128686d2ed20cce` adds a per-item Remove control in Command Center and Portfolio Studio. Responsive CSS was cleaned up in `c7e706634293b0745a9d96fa6044396c2959525f`. Commit `13ce5d8b3f697e13ee854c12c6269773472fa717` adds a Research action for unresolved watchlist entries; it pre-fills Research Desk with the selected symbol and does not fabricate quotes. Both Render services reached live status on `13ce5d8b`; builds report 98 tests, zero failures and successful DarkFinmo smoke checks. The next follow-up normalizes mixed-case legacy symbols during removal and returns keyboard focus to the next available watchlist action or the add-symbol field. Duplicate detection now treats symbol case consistently when adding entries.

**Still unverified:** direct manual interaction in mobile/desktop browsers, touch behavior on real devices, horizontal overflow at target viewports, and visual regressions. React/TypeScript/Vite has not been activated; both current Render build commands remain `npm test`. See the build-pipeline blocker and safe next action below. Do not treat the whole Phase 1 as complete.

## First implementation slice

Mobile drawer source changes and automated release checks are live on both services. The next major task is React + TypeScript + Vite build preparation; it is not activated until a pinned dependency lockfile/build exists and the validation-service build command can be updated and verified. This initial slice is not evidence that all of Phase 1 is complete.


## Implementation checkpoint — 2026-10-18

The first React migration slice is implemented on GitHub branch `feat/phase1-react-vite-nav-shell` and kept in draft PR [#2](https://github.com/mixmasti12-create/darkfinmo/pull/2). This is review-only: it is not merged, does not auto-deploy from GitHub, and has not changed Render settings.

- React renders the existing navigation shell (Workspace and Manage groups) inside the current `#sidebar` element. Page switching remains owned by the legacy application through `darkfinmo:navigate` and `darkfinmo:page-changed` events; no other page workflow has been ported yet.
- The former page is retained as `legacy-index.html`. The Node server prefers `dist/index.html` when present, restricts compiled asset requests to safe flat filenames under `dist/assets`, provides explicit MIME types, and falls back to the legacy page when no build output exists.
- Vite development injects the existing mobile drawer module only in development. Production gets that module from the Node server, avoiding duplicate initialization.
- New gates: exact dependency versions + `package-lock.json`, strict TypeScript check, Vite build, existing tests, and a built-server smoke test that checks compiled assets, retained API modules, and `/api/health`.
- GitHub Actions run **39113143036** completed successfully for the navigation-shell implementation: dependency install, TypeScript check, existing tests/smoke checks, Vite build, and built-server smoke checks all passed. This is CI evidence for the feature branch, not evidence of a running production deployment.
- Production stays on GitLab `main` with Render's current `npm test` build command and `npm start` start command. The Render integration exposed no safe update action for existing service build commands, so do not activate the compiled client until the validation service can be changed and verified first.
- Source parity has now been checked byte-for-byte for all 18 changed files across GitHub and GitLab feature branches; the lockfile is present in both. GitHub PR #2 and GitLab MR !1 remain drafts, not merged. Still open: verify the next PR check after documentation sync, manual mobile/desktop browser and device checks, independently inspect live public JSON, and safely test the future build command on validation before touching preview.

Do not mark Phase 1 complete from this slice. It proves only that a React navigation shell can be built beside the existing app and served by the Node backend under CI.


## Verification checkpoint — 2026-10-18

The isolated compiled preview is now browser-tested, not merely build-tested. Dedicated Render service `darkfinmo-react-validation` is live on feature branch `feat/phase1-react-vite-nav-shell`, revision `2440c3eb67c05482149c2fb21bb2eba5ad5be28a`, with autodeploy disabled. Its command performs locked install, typecheck, all tests, Vite build, and a built-server smoke test. The latest Render build reported 98 passed, 0 failed, smoke success, and compiled-server success.

GitHub Actions passed the migration CI and the deployed Playwright suite: 30 cases; 29 passed, 0 failed, and one intentional skip for mobile-only drawer interaction in the desktop project. Coverage includes core navigation, global search, known and unknown symbols, Market Explorer, local paper order/no order API call, watchlist add/remove, risk sizing, direct search links, Agent Council/Learning Lab, valid and invalid CSV history flows, chart rendering, theme toggle, and horizontal overflow at 360/390/768/1280/1440 CSS-pixel widths. Links: https://github.com/mixmasti12-create/darkfinmo/actions/runs/39116478289 and https://github.com/mixmasti12-create/darkfinmo/actions/runs/39116478219.

A real Portfolio Studio defect found by this suite (`renderPortfolio is not defined`) was corrected to use the existing watchlist renderer and is guarded by a source regression test. A test order was corrected to use the fictional ₹100 demo instrument so a simulated order fits the default ₹1,000 browser-local balance; the application’s insufficient-cash rule remains intact.

**Outstanding acceptance gates:** real-device Android Chrome/iOS Safari checks; direct public endpoint/provider observations; migrating the global search header (next workflow slice) with behavior parity tests; activating the compiled client on an existing Render service only after safe build-command change and verification; and completing broader feature, accessibility and security gates. The two existing Render services remain unchanged on `main`; PR #2 remains a draft and is not merged. This checkpoint does not complete Phase 1 or prove production readiness.


## Follow-up verification — global search and breadcrumb (2026-10-18)

Global search and breadcrumb are now mounted React islands inside stable existing DOM hosts. Search stays inside the original HTML `form`, so the previously tested form-submit handler still receives the React-rendered input. Breadcrumb labels are derived from page IDs and update from the router's existing `darkfinmo:page-changed` event; the inline router no longer mutates the React-owned title node.

Source CI: https://github.com/mixmasti12-create/darkfinmo/actions/runs/39117342378. Deployed browser run against the isolated Render preview: https://github.com/mixmasti12-create/darkfinmo/actions/runs/39117441752 — 29 passed, 0 failed, 1 intentional skip across desktop and mobile-sized Chromium. The latest tested app revision is `c6445c2a48bc88e3cce7e436ab8691e7fa5364f6`.

Next: migrate the topbar theme toggle while preserving its settings-page control and browser-local persistence. No change is authorized to either existing `main` Render service; PR #2 remains draft, and overall Phase 1 is still in progress.


## Theme-toggle verification — 2026-10-18

The theme icon is rendered by React and synchronized through `darkfinmo:theme-changed`, while the existing toggle handler still owns the light/dark body class and localStorage persistence. Source smoke assertions prevent direct legacy text mutation. Source CI passed: https://github.com/mixmasti12-create/darkfinmo/actions/runs/39117949236. Deployed browser check passed 29 tests, zero failures and one intentional skip, including topbar and Settings toggle behavior plus persistence after reload: https://github.com/mixmasti12-create/darkfinmo/actions/runs/39118005606.

The live test-only revision is `198678e5c54889ffa45ef937d0e32698d80df41a`; no existing Render service was switched. Next: incrementally migrate the mobile navigation trigger/controller, preserving open/close, focus restoration, backdrop dismissal, Escape key and responsive behavior. Overall Phase 1 remains incomplete and draft PR #2 remains unmerged.


## Phase 1 React migration — cross-browser validation passed (2026-11-08)

**Status: isolated compiled-client build and automated desktop/mobile Chromium + WebKit acceptance passed.** This is not yet a public-preview cutover or a claim that every Phase 1 requirement is complete.

- Latest feature-branch source commit: `1bfa4cf2bf64be2f1289743fb4bd8f3cf6bffdcb` (GitLab feature branch); GitHub feature branch also contains the same `index.html` and `smoke-test.mjs` content.
- Dedicated free Render service `darkfinmo-react-validation` is live at `https://darkfinmo-react-validation.onrender.com`, deploy `dep-dboc5qmc6qcc73d87l0g`, revision `1bfa4cf2bf64be2f1289743fb4bd8f3cf6bffdcb`. Autodeploy remains off; its build command is the locked install + typecheck + test + Vite build + built-server smoke sequence.
- Render reported **111 tests passed, 0 failed**, app smoke checks passed, Vite production build succeeded, and built-server smoke checks passed.
- GitHub Actions source CI [42511579199](https://github.com/mixmasti12-create/darkfinmo/actions/runs/42511579199) passed typecheck, 111 tests/smoke checks, production client build, and built-server smoke.
- Deployed cross-browser run [42511579277](https://github.com/mixmasti12-create/darkfinmo/actions/runs/42511579277) passed **62 browser tests, 0 failed, 2 intentional skips** across desktop Chromium, mobile Chromium, desktop WebKit, and mobile WebKit profiles.
- The same browser run completed **80 Axe accessibility scans** (10 primary screens × 2 themes × 4 browser profiles) with **zero violations**. The scan requests reduced motion and waits for each page transition to reach full opacity before measuring contrast. The application also honors `prefers-reduced-motion: reduce`.
- The 2 skipped cases are intentional per-profile skips; the separate Neon Auth sign-up/profile-write flow was excluded from this browser run to avoid creating persisted test accounts. Neon Auth and database/RLS are **not** claimed as configured or verified.
- Physical Android Chrome and physical iOS Safari testing has not been performed; mobile Chromium/WebKit profiles are automated emulations, not physical devices.
- The public `darkfinmo-preview` and existing `darkfinmo-isolated-validation` remain on GitLab `main`; neither was modified by this validation.

**Release decision:** the React migration's isolated build and automated browser/accessibility gates now pass. Review and refresh the existing one-service Render Blueprint plan for `darkfinmo-preview` before a controlled preview cutover. Keep PR #2 draft/unmerged until the deployment plan and remaining device/auth gates are explicitly reviewed.


## Public preview cutover plan refreshed — 2026-11-08 (awaiting approval)

The isolated React build and automated browser gates passed. A Render Blueprint plan has been refreshed against GitLab feature-branch head `af87339fbd06c1a20772ec49e3e243d4db77691c`:

- Blueprint: `darkfinmo-preview-react-cutover` (`exs-dbobpoff3r2c73anhfn0`).
- Planned sync: `exe-dboca4rrjlhs73b18nmg` — https://dashboard.render.com/blueprint/exs-dbobpoff3r2c73anhfn0/sync/exe-dboca4rrjlhs73b18nmg.
- Exactly one existing resource is captured/adopted: `darkfinmo-preview`. No new resource is proposed.
- Proposed changes: GitLab branch `main` → `feat/phase1-react-vite-nav-shell`; build command `npm test` → `npm ci --include=dev --no-audit --no-fund && npm run typecheck && npm test && npm run build && npm run test:built`; automatic deploy trigger `push` → off; legacy `staticPublishPath: public` → unset.
- Preserved in the plan: free plan, Singapore region, public URL, `npm start`, `/api/health`, existing environment values/secrets. Render reports zero required manual environment variables.
- The static publish path change is a legacy setting cleanup on this Node web service; it does not replace the Node `startCommand` or convert the service to a static site.
- **Plan state: created/planned, not approved and not applied.** Existing `darkfinmo-isolated-validation` remains on GitLab `main` as a rollback path. The public preview has not been cut over.

The user must review and authorize this exact one-service plan before Render applies it. Physical-device Android/iOS checks and Neon Auth/database ownership remain unverified and are not implied by the automated browser pass.


## Current Phase 1 release checkpoint — 2026-11-27

This section supersedes the older November 8 statement that the public preview cutover had not yet happened. It does **not** mark Phase 1 complete.

### Verified source and build state

- GitHub repository: private `mixmasti12-create/darkfinmo`; development source of truth: `main`.
- Application source currently deployed to preview at this checkpoint: `46043ca6bdd1ede3a495c1da04dc5932defeced2`.
- GitHub Actions passed on that source: [CI run 45969178747](https://github.com/mixmasti12-create/darkfinmo/actions/runs/45969178747) — typecheck, tests, production Vite build and built-server smoke checks; [browser run 45969178787](https://github.com/mixmasti12-create/darkfinmo/actions/runs/45969178787) — local data science, Trading Intelligence and authenticated workspace browser checks.
- The source includes the React + TypeScript + Vite production entry, Data Studio, ML Workbench, Scientist Lab, Research Desk, Market Research and Trading Intelligence. Data Studio is the initial page. The current Phase 1 instrument importer parses user-selected NSE/BSE/Nasdaq/NYSE/NYSE Arca reference files in the browser, with explicit unverified source and rights status.

### Verified Render preview deployment

- Service: `darkfinmo-preview` (`srv-db95quuk1f9s73fn31h0`), public URL: https://darkfinmo-preview.onrender.com.
- Latest deployment: `dep-dc4kaplg1s2s73eousvg`, Render status `live`; build-ended and deploy-ended events both report success at 2026-11-27 08:56:10 UTC.
- Render's deployed mirror commit: `3903baddb4a1af1337ea294b0395f13f6ad1f57b`; its commit message identifies GitHub source `46043ca6bdd1ede3a495c1da04dc5932defeced2`.
- Render configuration: GitLab mirror repository `https://gitlab.com/darkfinmo/darkfinmo`, branch `deploy/github-main-snapshot-2026-11-11`, automatic deploys off, free plan in Singapore. Build command: `npm ci --include=dev --no-audit --no-fund && npm run typecheck && npm test && npm run build && npm run test:built`; start command: `npm start`; health check path: `/api/health`.
- This establishes a successful preview build and service deployment. A direct external read of the public homepage and health/API response bodies was not independently captured in this verification pass. Do not claim complete browser acceptance from Render's deployment state alone.

### Remaining release gates

1. The current Render service is a **preview**, not a dedicated production service. It still uses a manually synchronized GitLab mirror branch; automatic deployment from GitHub is not configured.
2. Complete a fresh public HTTP/page/API verification and verify the exact deployed release identity from the response. Reconcile the older browser/Neon workflow's pinned expected commit before running it again; its account workflow creates synthetic users and private workspace records, so cleanup must be defined and verified before another write run.
3. Finish physical-device Android Chrome and iOS Safari checks and any remaining manual responsive, keyboard and accessibility acceptance. Automated browser profiles are not physical-device evidence.
4. Prepare a separately reviewed production release and isolated production auth/database configuration. Do not point a production service at the preview Neon branch or apply the unapplied migration `0005` as part of this documentation checkpoint.
5. Keep live market data, forecast generation, autonomous model promotion and broker execution disabled until their separate provider-rights, chronological model-validation and operational release gates pass. User-supplied reference files remain unverified catalogue input, not proof of live listing or market-data permission.

### Product capability classification

- **Working in the preview:** local-first research workspaces and tests, browser-local reference import, source/build pipeline, private account/workspace features previously browser-tested on the isolated preview branch.
- **Partial or not independently verified in this pass:** direct public endpoint behaviour, full manual device acceptance, current Auth/data branch mapping after today's deployment.
- **Intentionally unavailable:** real-time NSE/BSE/US/crypto market feeds without approved provider rights; validated financial forecasts; autonomous model promotion; real broker/exchange order execution.
- **Not merged:** PR #3, the draft documentation-only AI Scientist platform roadmap.

The preview should continue to show truthful finance/data limitations. Removing the visible demo or offline labels without enabling the underlying permitted and validated capabilities would make the product less accurate, not more complete.
