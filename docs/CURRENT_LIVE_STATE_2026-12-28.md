# DarkFinMo verified live state — 28 December 2026

**Snapshot time:** 28 December 2026, approximately 12:06 UTC. This is a point-in-time repository, CI, Render and public-search check. Re-query GitHub and Render before a later release or commissioning decision. Older dated checkpoints are historical evidence, not current runtime state.

## Current mainline

GitHub `main` is `78460fe21287dbbd09c2d77720edf7f853152317`, merged from PR #835. Eight PRs have been merged in this continuation:

| PR | Merge commit | Change |
|---|---|---|
| [#831](https://github.com/mixmasti12-create/darkfinmo/pull/831) | `da0cd44cab95e3f7775d2a17684ceda37d5ed7a4` | Durable Entity Core transcript writes; don't expose an answer as saved before persistence succeeds; idempotent task-result publication. |
| [#833](https://github.com/mixmasti12-create/darkfinmo/pull/833) | `772a3a20c16bf1c8873c278244d79dc59e388872` | Coalesce equivalent in-flight public searches while preserving per-caller cancellation. |
| [#832](https://github.com/mixmasti12-create/darkfinmo/pull/832) | `966152f33cef01e25dc33400cf93b489bf8131f1` | Privacy-safe, metadata-only public-search telemetry. |
| [#827](https://github.com/mixmasti12-create/darkfinmo/pull/827) | `ad612a3d1f48459b7ff31ec027dbb0edfe34b4a4` | Preserve evidence and safety boundaries in bounded research reports. |
| [#830](https://github.com/mixmasti12-create/darkfinmo/pull/830) | `47c8e14d6c3da293f4e405fdf2c8fec0161af369` | Regression coverage for safe report publication when public search returns no sources. |
| [#834](https://github.com/mixmasti12-create/darkfinmo/pull/834) | `97d648320e181317e10e930e59a244d623ef4817` | Six concurrent distinct searches per process; identical in-flight searches share work. |
| [#828](https://github.com/mixmasti12-create/darkfinmo/pull/828) | `c3a611164485607c5c4ca91718c496ae3549d12e` | Manual-only, exact-SHA production verification workflow and read-only live-search contract tests. |
| [#835](https://github.com/mixmasti12-create/darkfinmo/pull/835) | `78460fe21287dbbd09c2d77720edf7f853152317` | Enforce requested publication-date windows before relevance ranking; mark undated leads as unverified; replace one unavailable SearXNG node with BareSearch. |

Post-merge DarkFinMo CI [run 52288321263](https://github.com/mixmasti12-create/darkfinmo/actions/runs/52288321263) completed successfully, including typecheck, repository tests, SQLite recovery, build, built-server/API smoke, full browser regression and isolated Agent OS Function bundle validation/publication. GitLab backup mirror [52288321241](https://github.com/mixmasti12-create/darkfinmo/actions/runs/52288321241) and CircleCI `ci/circleci: verify` also passed on this mainline.

## Render production

- Service: `darkfinmo-production`, ID `srv-dc4l60e1egvs738s0r2g`, [production site](https://darkfinmo-production.onrender.com).
- Render deployment `dep-dcp4qb7b9u1s73fq8t70` for `78460fe21287dbbd09c2d77720edf7f853152317` completed and is `live`.
- Fresh `GET /api/health` returned `status: ok`, branch `main`, and matching build/runtime SHA `78460fe21287dbbd09c2d77720edf7f853152317` with `runtimeMatchesBuild: true`.
- Production remains on the existing Free Singapore, single-instance, checks-pass auto-deploy configuration.

### Current production research result

The search status GET confirms free anonymous HTML/RSS search, no required API key or paid provider, five SearXNG nodes, DuckDuckGo HTML, Google News RSS fallback, six active searches maximum per process, and the five-node public metasearch cap. The BareSearch replacement is present in the live registry.

A read-only RBI repo-rate query with `time_range=month` returned:
- SearXNG nodes: all five reported `no_results`, including BareSearch.
- DuckDuckGo HTML: `no_results`.
- Google News RSS: ten returned items, but every dated item fell outside the requested rolling 30-day window.
- Published result count: **0**; eight out-of-range stories withheld; two additional low-relevance leads withheld; no undated publication dates were accepted as verified.

This is a deliberate safety improvement over returning stale October/April stories, but it means general public search is **still degraded and not yet fit to be called healthy**. The endpoint's HTTP/service `status: ok` means the API handled the request; it does not mean useful research results were found.

[PR #838](https://github.com/mixmasti12-create/darkfinmo/pull/838), corrected head `4b40d04276224338b1e63d4386dfe9b8309cc9aa` on this main commit, is open and under fresh push/PR CI. Its first CI attempt exposed only an ordering-dependent test assertion; the regression now locates the official RBI result by URL, independent of relevance ranking. The corrected exact-head validation has started and is not yet green. It registers a no-key Brave HTML adapter in the production entrypoint and tests current `result-header`, `div.search-snippet-title` and legacy `span.snippet-title` markup, plus Brave's `pd/pm/py` time-filter flags. A separate public Brave RBI page lookup returned official RBI and December 2026 material, but the new DarkFinMo adapter has not yet been deployed or validated from Render. Do not treat #838 as merged or production-ready until exact-head CI passes and the deployed API returns usable, date-safe results.

No stale result from the above RBI month-window test was passed to Entity Core. Search excerpts remain unverified; open the original official/public source and check its publication date before relying on a claim.

## Open PR queue at snapshot time

| PR | Scope | Disposition |
|---|---|---|
| [#825](https://github.com/mixmasti12-create/darkfinmo/pull/825) | Roadmap, recovery and current live-state checkpoint refresh | This documentation update; rebased on `78460fe`, awaiting its own exact-head checks. |
| [#826](https://github.com/mixmasti12-create/darkfinmo/pull/826) | P0–P12 Entity Core master plan and acceptance matrix | Large overlapping documentation change on an old base; reconcile after #825. |
| [#817](https://github.com/mixmasti12-create/darkfinmo/pull/817) | Earlier autonomous operating-model checkpoint | Stale duplicate of part of #825; do not merge in parallel. |
| [#808](https://github.com/mixmasti12-create/darkfinmo/pull/808) | Backend-first master-plan draft | Large stale draft overlapping #826; reconcile instead of merging independently. |
| [#829](https://github.com/mixmasti12-create/darkfinmo/pull/829) | Model Centre registration bound to active-kernel attestation | P11 security work; retain for independent security review, outside current P0–P10 release focus. |
| [#838](https://github.com/mixmasti12-create/darkfinmo/pull/838) | Free Brave HTML adapter for search retrieval | Fresh push/PR validation in progress; not merged. |

Re-query live PR heads and checks before making any later merge decision.

## Governance and release boundaries

Continue the existing one-site DarkFinMo roadmap in dependency order. Prioritise originating-chat result delivery, durable persistence, research retrieval/evidence quality, verification, UX and runtime reliability before P11 Model Centre or P12 provider cutover work.

Preserve the six canonical employees and the owner-governed Entity Core model. Maintain the free-first/local-first direction, provenance/timestamps/uncertainty, independent review and kindness/fairness principles. No claim of autonomous organisation readiness is made by these search/persistence PRs.

The production health endpoint still reports:
- `liveTrading: false`;
- market data blocked pending provider permission;
- equities market data API-key-gated and real-time equities disabled;
- Neon Data API persistence and Neon Auth configured but `configured_not_e2e_verified`.

PR #828's manual-only production verification workflow has been merged but was not dispatched in this session. The direct health, search-status and RBI-search checks described above were separate read-only GET requests.

No production Neon migration/schema change, secret or credential change, Render service-setting change, worker activation, recurring schedule, model-host change, broker integration, trading permission, or autonomy-level increase was performed in this continuation.
