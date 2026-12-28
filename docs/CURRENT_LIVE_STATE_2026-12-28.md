# DarkFinMo verified live state — 28 December 2026

**Snapshot:** 28 December 2026, approximately 12:04 UTC. This is a point-in-time check. Re-query GitHub and Render before any later merge, release, or production-commissioning decision. Earlier dated sections in the linked project records remain historical evidence, not current state.

## Mainline and merged work

GitHub `main` is `78460fe21287dbbd09c2d77720edf7f853152317`, the merge of [PR #835](https://github.com/mixmasti12-create/darkfinmo/pull/835), which enforces the requested publication-date window for public research.

Eight code/release PRs were merged during the 28 December continuation:

| PR | Merge commit | Result |
|---|---|---|
| [#827](https://github.com/mixmasti12-create/darkfinmo/pull/827) | `ad612a3d1f48459b7ff31ec027dbb0edfe34b4a4` | Preserves evidence boundaries in bounded research reports. |
| [#828](https://github.com/mixmasti12-create/darkfinmo/pull/828) | `c3a611164485607c5c4ca91718c496ae3549d12e` | Refreshes the manual-only, exact-SHA production and live-research verification workflow. |
| [#830](https://github.com/mixmasti12-create/darkfinmo/pull/830) | `47c8e14d6c3da293f4e405fdf2c8fec0161af369` | Verifies safe report publication when public search returns no usable sources. |
| [#831](https://github.com/mixmasti12-create/darkfinmo/pull/831) | `da0cd44cab95e3f7775d2a17684ceda37d5ed7a4` | Requires successful durable transcript/result persistence before treating a chat result or task as saved/completed; task-result retries remain idempotent. |
| [#832](https://github.com/mixmasti12-create/darkfinmo/pull/832) | `966152f33cef01e25dc33400cf93b489bf8131f1` | Adds privacy-safe, metadata-only public-search telemetry; excludes raw queries, URLs, titles, snippets and page content. |
| [#833](https://github.com/mixmasti12-create/darkfinmo/pull/833) | `772a3a20c16bf1c8873c278244d79dc59e388872` | Coalesces identical in-flight public searches while preserving caller cancellation isolation. |
| [#834](https://github.com/mixmasti12-create/darkfinmo/pull/834) | `97d648320e181317e10e930e59a244d623ef4817` | Bounds distinct concurrent public searches to six per server process; equivalent in-flight searches share work. |
| [#835](https://github.com/mixmasti12-create/darkfinmo/pull/835) | `78460fe21287dbbd09c2d77720edf7f853152317` | Filters known publication dates to the requested day/month/year window before relevance ranking; reports excluded out-of-range and unverified dates. |

The exact-main DarkFinMo Actions push run [52288321263](https://github.com/mixmasti12-create/darkfinmo/actions/runs/52288321263) completed successfully. The observed job included typecheck, repository tests, SQLite recovery, production build, built-server/API smoke checks, full browser regression, isolated Agent OS Function bundle validation and main-only package publication. GitLab backup mirror [52288321241](https://github.com/mixmasti12-create/darkfinmo/actions/runs/52288321241) succeeded. CircleCI `ci/circleci: verify` reported success for this exact main SHA.

## Render production

- Service: `darkfinmo-production`, ID `srv-dc4l60e1egvs738s0r2g`, [production website](https://darkfinmo-production.onrender.com).
- Deployment [`dep-dcp4qb7b9u1s73fq8t70`](https://dashboard.render.com/web/srv-dc4l60e1egvs738s0r2g) completed with status `live` on `78460fe21287dbbd09c2d77720edf7f853152317`.
- Render recorded `deploy_ended: succeeded`. A fresh GET to `/api/health` reported `status: ok`, `branch: main`, matching build/runtime commit `78460fe21287dbbd09c2d77720edf7f853152317`, and `runtimeMatchesBuild: true`.
- Production remains on the existing checks-pass, main-branch auto-deploy configuration. No service-setting or credential change was made.

## Production research verification and remaining defect

The live research API reports free anonymous public HTML search plus a news-only RSS fallback; no paid provider or API key is required. The configured sources are five SearXNG instances, DuckDuckGo HTML, and Google News RSS (news only). The process-local concurrency ceiling is six. Search excerpts remain unverified leads and are not market prices or trading signals.

Read-only production probes on 28 December showed:

| Query (`time_range=month`) | Observed result |
|---|---|
| `Reserve Bank of India repo rate policy` | Six HTML adapters reported no parsed results. Google News RSS returned 10 items; eight were excluded as outside the 30-day window and two were withheld by relevance screening. No lead was passed onward. |
| `Reserve Bank of India` | All six HTML adapters and Google News RSS returned no usable result. |
| `RBI monetary policy December 2026` | Six HTML adapters reported no parsed results. Google News RSS returned 10 items; three date-qualified relevant leads were retained and seven weaker leads were withheld. This was news-only fallback, not general-web aggregation. |
| `artificial intelligence news` | Two RSS items were withheld because their publication dates were outside the requested month window. |

A separate public fetch of BareSearch for the specific RBI query displayed matching material through its upstream Naver engine. That external fetch did not originate from the Render process and does not prove that Render received the same HTML response. It is evidence to investigate, not proof of the production provider's response or of reliable search availability.

### Parser/adapter correction in progress

The current `web-search.mjs` path treated every successful HTML page with no recognized result links as `no_results`. That merged a genuine empty-result page with an access/interstitial page or a changed result markup that the parser could not understand. Consequently, provider health could look healthy when DarkFinMo had not actually parsed a search result page.

- Investigation: [issue #836](https://github.com/mixmasti12-create/darkfinmo/issues/836).
- Fix: [draft PR #837](https://github.com/mixmasti12-create/darkfinmo/pull/837), exact head `ca922e7138e8454d611019b7ff818c4daa03e95b`.
- Scope: explicit no-result messages remain `no_results`; unrecognized/unparseable HTML becomes `unavailable`; narrowly scoped result-title link classes are recognized; deterministic fixtures cover empty pages, unrecognized/access pages and result-title links.
- Exact-head GitHub Actions run [52290192902](https://github.com/mixmasti12-create/darkfinmo/actions/runs/52290192902) passed typecheck, the full repository test suite, SQLite SIGKILL/recovery, production build, built-server/API smoke and full browser regression. CircleCI `ci/circleci: verify` also passed on the same head. Main-only lockfile and Agent OS publication jobs were correctly skipped for this feature branch. PR #837 is ready for review; no independent review has been submitted, and it remains unmerged and undeployed.
- This change improves provider-state accuracy and parsing coverage. It does **not** establish that the configured anonymous public providers will reliably return useful results from Render. Repeat the same production probes after any eventual merge/deployment; do not equate a corrected `unavailable` status with restored general web search.

## Open work and sequencing

- [PR #837](https://github.com/mixmasti12-create/darkfinmo/pull/837): current public-search HTML classification/parser correction; exact-head GitHub Actions and CircleCI passed, ready for independent review, not merged or deployed.
- [PR #829](https://github.com/mixmasti12-create/darkfinmo/pull/829): Model Centre registration/active-kernel attestation security work; later P11 scope, separate from the immediate P0–P10 work and not ready for merge without independent security review.
- [PR #825](https://github.com/mixmasti12-create/darkfinmo/pull/825): earlier documentation refresh references the prior `c3a6111` main state. Its branch compares as diverged from current main (5 commits ahead, 6 behind); do not merge that stale snapshot.
- [PR #826](https://github.com/mixmasti12-create/darkfinmo/pull/826), [#817](https://github.com/mixmasti12-create/darkfinmo/pull/817), and [#808](https://github.com/mixmasti12-create/darkfinmo/pull/808): overlapping/older documentation and master-plan work; rebase and reconcile against this snapshot rather than merging stale copies in parallel.

Keep the current sequence: finish and independently review P0–P10 before the P11/P12 backend-first Model Centre/provider transition. Preserve one existing DarkFinMo website with Entity Core as the owner command surface and the six canonical employees: Commander, Data Scout, Quant Strategist, Risk Auditor, UX Intelligence and Evolution Agent. No separate product, chat-persona suite or detached Entity Core application is intended.

## Capability, governance and production boundaries

The live health response still reports:

- `liveTrading: false`;
- market data blocked pending provider permission;
- equities data API-key-gated and realtime equities disabled;
- validated forecasts not configured;
- Neon Data API and Neon Auth configured but marked `configured_not_e2e_verified`.

No production Neon migration, data-store binding, credential/permission change, worker or recurring schedule activation, model-host transition, broker integration, trading permission, recovery execution or autonomy-level increase was performed in this continuation. Owner authority and production commissioning gates remain in force. Green CI alone is not independent review or production acceptance.
