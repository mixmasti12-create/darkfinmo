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
- Existing sidebar becomes a drawer below 820px. The hamburger currently only toggles a class; it lacks a backdrop, Escape handling, synchronized aria-expanded, and reliable focus return.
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

**CI fallback (verified 2026-10-17):** GitLab CI pipeline creation is blocked before jobs start because GitLab requires account identity verification (`HTTP 400: Identity verification is required in order to run CI jobs`). To avoid depending on that account-level gate, DarkFinmo now has a prepared `.github/workflows/ci.yml` pinned to verified official action releases. It runs the existing Node.js 22 `npm test` suite and smoke check with read-only repository permissions for branch pushes, pull requests, and manual dispatch. This file is committed and served by both Render deployments, but no GitHub Actions run has occurred yet.

**Verified repository/access status:** the user has confirmed through a screenshot that private repository `mixmasti12-create/darkfinmo` already exists; do not ask the user to create it again. Current ChatGPT GitHub connector requests for it return 404 and list no accessible repositories or GitHub App installations, so the remaining blocker is app access/authorization, not repository creation. In ChatGPT, open Settings → Apps (or Plugins) → GitHub → repository management and grant access to `darkfinmo`, following the official guide: https://help.openai.com/en/articles/11145903-connecting-github-to-chatgpt-deep-research. Then configure a GitLab push mirror at `https://github.com/mixmasti12-create/darkfinmo.git` using a repository-scoped GitHub fine-grained token with Contents read/write and Workflows read/write. Enter that token only in GitLab mirror settings, never in chat or source. GitLab's official steps: https://docs.gitlab.com/user/project/repository/mirror/push/. Do not use the FinPilot AI repository.

**Release gate while blocked:** keep using Render's existing `npm test` build-before-deploy checks; both services have passed 98 tests and smoke checks on the latest deployed revision. These are not GitHub Actions or GitLab merge-request status checks. Do not report independent CI as active until a real GitHub Actions run completes successfully.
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
- Still open: mirror/copy the reviewed changes to a GitLab feature branch, verify the initial lockfile commit, inspect the latest PR run against the current head, manual mobile/desktop browser checks, independently inspect live public JSON, and safely test the future build command on validation before touching preview.

Do not mark Phase 1 complete from this slice. It proves only that a React navigation shell can be built beside the existing app and served by the Node backend under CI.
