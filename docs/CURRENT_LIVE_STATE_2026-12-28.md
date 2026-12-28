# DarkFinMo verified live state — 28 December 2026

**Snapshot:** 28 December 2026, approximately 11:42 UTC. This is a point-in-time repository and production check. Re-query GitHub and Render before any later merge, release, or commissioning decision. Earlier dated records below remain historical evidence; they are not current release state.

## Mainline and merged work

GitHub `main` is `c3a611164485607c5c4ca91718c496ae3549d12e`, the merge of [PR #828](https://github.com/mixmasti12-create/darkfinmo/pull/828). Seven PRs have been merged during this continuation:

| PR | Merge commit | Result |
|---|---|---|
| [#831](https://github.com/mixmasti12-create/darkfinmo/pull/831) | `da0cd44cab95e3f7775d2a17684ceda37d5ed7a4` | Durable Entity Core transcript writes; do not expose an answer as saved before persistence succeeds; idempotent task-result publication. |
| [#833](https://github.com/mixmasti12-create/darkfinmo/pull/833) | `772a3a20c16bf1c8873c278244d79dc59e388872` | Coalesce equivalent in-flight public searches while preserving requester cancellation behavior. |
| [#832](https://github.com/mixmasti12-create/darkfinmo/pull/832) | `966152f33cef01e25dc33400cf93b489bf8131f1` | Privacy-safe, metadata-only public-search telemetry. |
| [#827](https://github.com/mixmasti12-create/darkfinmo/pull/827) | `ad612a3d1f48459b7ff31ec027dbb0edfe34b4a4` | Preserve evidence and safety boundaries in bounded research reports. |
| [#830](https://github.com/mixmasti12-create/darkfinmo/pull/830) | `47c8e14d6c3da293f4e405fdf2c8fec0161af369` | Regression coverage for safe report publication when public search returns no sources. |
| [#834](https://github.com/mixmasti12-create/darkfinmo/pull/834) | `97d648320e181317e10e930e59a244d623ef4817` | Bound distinct concurrent searches at six per server process; equivalent in-flight queries reuse one slot. |
| [#828](https://github.com/mixmasti12-create/darkfinmo/pull/828) | `c3a611164485607c5c4ca91718c496ae3549d12e` | Refresh the manual-only, exact-SHA production verification workflow and add its contract tests. |

The exact current-main DarkFinMo CI [run 52286504833](https://github.com/mixmasti12-create/darkfinmo/actions/runs/52286504833) completed successfully. It includes typecheck, the full repository test suite, SQLite recovery, production build, built-server/API smoke, browser regression, isolated Agent OS Function bundle validation, and verified package publication. The GitLab mirror [52286504817](https://github.com/mixmasti12-create/darkfinmo/actions/runs/52286504817), PostgreSQL scheduler conformance [52286504775](https://github.com/mixmasti12-create/darkfinmo/actions/runs/52286504775), scheduler OS sandbox qualification [52286504773](https://github.com/mixmasti12-create/darkfinmo/actions/runs/52286504773), Android Companion [52286504737](https://github.com/mixmasti12-create/darkfinmo/actions/runs/52286504737), and CircleCI `ci/circleci: verify` also passed on this mainline.

## Render production

- Service: `darkfinmo-production`, service ID `srv-dc4l60e1egvs738s0r2g`, [production website](https://darkfinmo-production.onrender.com).
- Render deployment `dep-dcp4koq9lscs73dm6crg` for `c3a611164485607c5c4ca91718c496ae3549d12e` completed successfully and is `live`.
- A fresh GET to `/api/health` reports `status: ok`, `branch: main`, matching build/runtime SHA `c3a611164485607c5c4ca91718c496ae3549d12e`, and `runtimeMatchesBuild: true`. The service remains on the existing Free Singapore single-instance configuration with checks-pass auto-deploy.
- The live research status endpoint reports anonymous public HTML/RSS search, no API key or paid provider required, five SearXNG nodes, DuckDuckGo HTML, Google News RSS fallback, and a process-local concurrency ceiling of six. This confirms that the API is reachable; it does not prove result quality.

### Production research defect found and queued for correction

A read-only RBI repo-rate query with `time_range=month` on 28 December returned only the Google News RSS fallback. The five configured SearXNG nodes produced no results (one was unavailable); DuckDuckGo HTML also produced no results. The two displayed RSS stories were dated **27 October 2026** and **10 April 2026**, outside the requested rolling 30-day window. The endpoint returned `status: ok`, but its date relevance and source diversity were not acceptable.

[PR #835](https://github.com/mixmasti12-create/darkfinmo/pull/835), exact head `18ab9a142ee3270d07ce7c20d2727f9648b780a1` against this main SHA, is open and undergoing fresh exact-head validation. It adds server-side date-window enforcement before relevance ranking, explicit counts/flags for unverified publication dates, deterministic tests for fresh/stale/future/undated results and Google News RSS fallback, and replaces the production-unavailable `search.sapti.me` node with `baresearch.org`. The latter was checked against the public SearXNG instance catalogue and an RBI query returned December 2026 material, including official RBI documents. The replacement has not yet been deployed or proven from the Render runtime. Do not treat PR #835 as merged or production-verified until its own push/PR CI, CircleCI, and post-deploy API check pass.

The public-search API is currently operational but should not be treated as a verified general-purpose research source until the above correction is released and a fresh query confirms date filtering and source diversity. Search excerpts remain unverified claims; the primary publisher or official document must be opened before relying on a statement.

## Open pull requests at snapshot time

| PR | Scope | Current disposition |
|---|---|---|
| [#835](https://github.com/mixmasti12-create/darkfinmo/pull/835) | Search publication-date filtering and one healthy free SearXNG replacement | In full push/PR validation on exact head `18ab9a1`; not merged. |
| [#825](https://github.com/mixmasti12-create/darkfinmo/pull/825) | This roadmap/recovery/current-state documentation refresh | Being rebased onto `c3a6111`; re-check the exact PR head and checks. |
| [#826](https://github.com/mixmasti12-create/darkfinmo/pull/826) | P0–P12 Entity Core master execution plan and acceptance-matrix reconciliation | Large documentation-only change on an old base; rebase and review after the current-live-state page is merged. |
| [#817](https://github.com/mixmasti12-create/darkfinmo/pull/817) | Earlier one-file operating-model checkpoint | Stale-base documentation overlap with #825; retain for audit until reconciled, do not merge in parallel with #825. |
| [#808](https://github.com/mixmasti12-create/darkfinmo/pull/808) | Older backend-first master-plan documentation | Draft, large and stale-base; reconcile against #826 rather than merging overlapping historical material. |
| [#829](https://github.com/mixmasti12-create/darkfinmo/pull/829) | Model Centre registration bound to active-kernel attestation provenance | Later P11 security work; keep separate from the current P0–P10 release sequence and do not merge before independent security review. |

Re-query the open queue and each exact PR head before making a merge decision. The list above is a snapshot, not a live status guarantee.

## Governance, capability and production boundaries

Continue the existing DarkFinMo P0–P10 work in dependency order. Backend Model Centre implementation and provider cutover remain later P11/P12 work. They must not displace unresolved originating-chat, research-quality, evidence, UX, runtime and release gates.

Preserve one DarkFinMo website with Entity Core as the owner command surface and the six canonical employees. Keep the free-first/local-first direction, kindness and fairness principles, provenance/timestamps/uncertainty for external research, independent verification, owner authority, and separation between task execution and production commissioning.

The live health response continues to report `liveTrading: false`, market data blocked pending provider permission, equities data API-key-gated, and real-time equities disabled. Neon Data API and Neon Auth are configured but still labelled `configured_not_e2e_verified`; this snapshot does not claim end-to-end persistence/auth acceptance.

No production Neon migration, secret or credential change, Render service-setting change, worker activation, recurring schedule, model-host change, broker integration, trading permission, or autonomy-level increase was performed by this continuation.
