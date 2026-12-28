# DarkFinMo verified live state — 28 December 2026

**Snapshot:** 28 December 2026, approximately 12:35 UTC. This refresh supersedes all earlier current-state statements in this file; retain older entries only as audit history. This is a point-in-time check. Re-query GitHub and Render before any later merge, release, or production-commissioning decision. Earlier dated sections in the linked project records remain historical evidence, not current state.

## Mainline and merged work

GitHub `main` is `6246b597f554e74b98cf7119a47d180479159810`, the merge of [PR #839](https://github.com/mixmasti12-create/darkfinmo/pull/839), a documentation-only refresh of the live-state and workforce governance records. The preceding code baseline is `78460fe21287dbbd09c2d77720edf7f853152317`, which includes PR #827–#835 and the publication-date window enforcement in #835.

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

The exact-main push workflow [52291901503](https://github.com/mixmasti12-create/darkfinmo/actions/runs/52291901503) passed typecheck, full repository tests, SQLite recovery, production build, built-server/API smoke checks and full browser regression. Isolated Agent OS Function bundle validation and main-only package publication succeeded. GitLab mirror run [52291901519](https://github.com/mixmasti12-create/darkfinmo/actions/runs/52291901519) succeeded. CircleCI `ci/circleci: verify` passed for this exact main SHA.

## Render production

- Service: `darkfinmo-production`, ID `srv-dc4l60e1egvs738s0r2g`, [production website](https://darkfinmo-production.onrender.com).
- Deployment [`dep-dcp54v142hec73e448j0`](https://dashboard.render.com/web/srv-dc4l60e1egvs738s0r2g) completed with status `live` on `6246b597f554e74b98cf7119a47d180479159810` at 12:15:42Z. Render's latest deploy list still reports this deployment live.
- Render recorded `deploy_ended: succeeded`. App logs show `npm start` / `node server.mjs` and the DarkFinMo API listening normally, with a second instance start at 12:34:22Z. A later external crawler attempt to fetch `/api/health` returned 503 and did not produce a corresponding Render request-log entry; this is an inconclusive crawler-path probe, not evidence of an application-originated 503. Do not claim a fresh health-endpoint GET was independently verified in this refresh.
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
- Fix: [PR #841](https://github.com/mixmasti12-create/darkfinmo/pull/841), current head `0aeebb8a239dc3bdda260e066ec17bc19b3a683f`, base `6246b597f554e74b98cf7119a47d180479159810`.
- Scope: explicit no-result messages remain `no_results`; unrecognized/unparseable HTML becomes `unavailable`; narrowly scoped result-title link classes are recognized; deterministic fixtures cover empty pages, unrecognized/access pages and result-title links.
- Exact-head GitHub Actions push run [52293766871](https://github.com/mixmasti12-create/darkfinmo/actions/runs/52293766871) passed typecheck, the full test suite, SQLite recovery, production build and built-server/API smoke. PR run [52293799329](https://github.com/mixmasti12-create/darkfinmo/actions/runs/52293799329) also passed isolated Agent OS Function package validation; main-only publisher/lockfile jobs were correctly skipped. CircleCI succeeded on the same head. GitHub reports the PR mergeable. There are no independent review submissions or inline review threads; it is not merged or deployed.
- This change improves provider-state accuracy and parsing coverage. It does **not** establish that the configured anonymous public providers will reliably return useful results from Render. Repeat the same production probes after any eventual merge/deployment; do not equate a corrected `unavailable` status with restored general web search.

## Open work and sequencing

- [PR #841](https://github.com/mixmasti12-create/darkfinmo/pull/841): current public-search HTML classification/parser correction; exact-head GitHub Actions and CircleCI passed; ready for independent review, not merged or deployed.
- [PR #829](https://github.com/mixmasti12-create/darkfinmo/pull/829): Model Centre registration/active-kernel attestation security work; later P11 scope, separate from the immediate P0–P10 work and not ready for merge without independent security review.
- [PR #825](https://github.com/mixmasti12-create/darkfinmo/pull/825) and [PR #817](https://github.com/mixmasti12-create/darkfinmo/pull/817): closed as superseded by the merged current-main documentation refresh #839.
- [PR #826](https://github.com/mixmasti12-create/darkfinmo/pull/826): master-plan documentation branch is based on old main `a5c8bf...`, 65 commits behind current main; do not merge as-is. [PR #808](https://github.com/mixmasti12-create/darkfinmo/pull/808) is based on old main and 292 commits behind; remains a draft and must be reconciled before any merge. Their useful plan content can be selectively recovered on a clean current-main branch.

Keep the current sequence: finish and independently review P0–P10 before the P11/P12 backend-first Model Centre/provider transition. Preserve one existing DarkFinMo website with Entity Core as the owner command surface and the six canonical employees: Commander, Data Scout, Quant Strategist, Risk Auditor, UX Intelligence and Evolution Agent. No separate product, chat-persona suite or detached Entity Core application is intended.

## Capability, governance and production boundaries

The live health response still reports:

- `liveTrading: false`;
- market data blocked pending provider permission;
- equities data API-key-gated and realtime equities disabled;
- validated forecasts not configured;
- Neon Data API and Neon Auth configured but marked `configured_not_e2e_verified`.

No production Neon migration, data-store binding, credential/permission change, worker or recurring schedule activation, model-host transition, broker integration, trading permission, recovery execution or autonomy-level increase was performed in this continuation. Owner authority and production commissioning gates remain in force. Green CI alone is not independent review or production acceptance.


## Latest verified continuation update — 28 December 2026, approximately 12:35 UTC

### Production research quality

A Render app-log record at 12:16:18Z for the specific RBI monetary-policy query reports a successful API response in 1,962 ms, but the provider was `Free public RSS search` only: 3 results from 1 search source, 6 public HTML attempts, and 7 low-relevance items withheld. This confirms general web search is still not operationally useful from the deployed service. It is not a regression in the same-chat result path; it is a source-availability/provider-policy gap. The API response returned 200 in the telemetry record, but the external crawler's later health-endpoint probes were inconclusive as described above.

### Current public-search correction

- [Issue #836](https://github.com/mixmasti12-create/darkfinmo/issues/836) tracks the distinction between true empty-result pages and successful but unparseable/access HTML.
- [PR #841](https://github.com/mixmasti12-create/darkfinmo/pull/841) is open and ready for independent review, head `0aeebb8a239dc3bdda260e066ec17bc19b3a683f`, base current main. It changes only `web-search.mjs` and `web-search.test.mjs`; explicit no-results stay `no_results`, unrecognized HTML becomes `unavailable`, and a narrow SearXNG result-title class allowlist is added with deterministic tests. It does not add a provider or claim general search restored.
- Exact-head push [52293766871](https://github.com/mixmasti12-create/darkfinmo/actions/runs/52293766871), PR [52293799329](https://github.com/mixmasti12-create/darkfinmo/actions/runs/52293799329), and CircleCI passed. No independent review or inline review thread is recorded. Do not merge until independent review is completed.
- Brave HTML scraping was withdrawn: the provider's own anti-scraping position makes that route inappropriate. Drafts #838 and #840 were closed without merge; #837 was closed as superseded. No Brave code, API key, or provider integration is on main or deployed.

### Provider and legal gates

- [Issue #842](https://github.com/mixmasti12-create/darkfinmo/issues/842) records the compliant free general-web provider investigation. Tavily is technically promising (free quota/no card) but its public Terms' internal-business-use wording conflicts with its newer customer-facing-app help text; obtain written provider clarification before use. You.com's no-key MCP profile advertises 100 queries/day, but its AUP requires end-user terms, monitoring/enforcement, safeguards, moderation and attribution, and restricts retention/re-distribution. Its quota/SLA and production use require written confirmation. Mwmbl and Marginalia have non-commercial restrictions; Google Custom Search is not an eligible new integration route. None of these candidate providers has been called by DarkFinMo or enabled in Render.
- [Issue #843](https://github.com/mixmasti12-create/darkfinmo/issues/843) records the user-facing legal-surface gap. Current repository UI has no Terms of Service, Privacy Policy, provider-specific consent or age/access gate. These are owner/legal decisions; do not create binding terms or enable a provider until the appropriate approval and AUP mapping exist.

### Merge governance

- [Issue #844](https://github.com/mixmasti12-create/darkfinmo/issues/844) records a verified GitHub configuration gap: `main.protected=false`, protection disabled, required status checks enforcement `off`, no required contexts, and no repository rulesets. The current GitHub connector can inspect but not administer branch-protection settings; the repository owner must apply and verify the rule.
- Until protection is enabled, preserve exact-head checks and independent review manually. Main-only package publisher and GitLab mirror jobs must remain isolated to successful main pushes and should not be required PR checks.

### Remaining open PRs

- #841 — search diagnostics/parser correction; exact-head CI and CircleCI green, independent review outstanding.
- #829 — Model Centre active-kernel attestation security work; later P11 scope, separately requires independent security review and current-base reconciliation.
- #826 — P0–P12 master execution plan, stale base 65 commits behind current main; do not merge as-is.
- #808 — backend-first execution plan, draft and stale base 292 commits behind current main; do not merge as-is.

No production configuration, credential, new provider, paid service, database migration, worker, recurring scheduler, model-host, trading or autonomy-level setting changed in this continuation. Keep P0–P10 ahead of P11/P12.
