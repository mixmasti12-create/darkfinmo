# DarkFinMo production and dual-system status — 1 December 2026

This report distinguishes implementation in source, browser-runtime behaviour, production release state, and capabilities that still require real-device or provider verification.

## Verified production release

- GitHub repository: `mixmasti12-create/darkfinmo`, branch `main`.
- Phase 0 GitHub main audit baseline: `331d8f87fb259834c07d353fa6515729de48741a`.
- Self-operating session runtime: PR #111 merged into GitHub `main` as `ddf96e9409ffe6751d113e2341d257cf26687c1f` on 1 December 2026. The Render production service is still on its separately synced GitLab mirror commit documented below.
- Merged implementation sequence: PR #97 Agent OS / Entity Core foundation; PR #99 paper-trading removal; PR #102 legacy paper-ledger read-only permissions; PR #103 lazy shared WebLLM loading; PR #106 account-session consistency for private profile reads and exports; PR #107 shared Agent OS / Entity Core local-model catalogue; PR #108 CSP script-nonce hardening; PR #113 governed sixth Evolution Agent; PR #114 automatic post-research learning review.
- Paper-trading removal source commit: `105d775cc14a603c65f529676bd60b2b9d69b3f0`.
- Production website: https://darkfinmo-production.onrender.com
- Render service: `darkfinmo-production`, service `srv-dc4l60e1egvs738s0r2g`.
- Latest combined application-code deployment: `dep-dc7glpbm8hqs73fua4k0`, status `live`, completed `2026-12-01T18:00:07.993Z`. It serves the PR #106, #107 and #108 changes from GitLab mirror commit `fcbf39ad311710574193729a128f0665bf8ac9c9`.
- Existing Render source remains GitLab branch `deploy/github-main-snapshot-2026-11-11`; auto-deploy is disabled. Deployment still requires an exact GitHub-`main`-to-GitLab mirror sync and a manual Render deploy.
- Mirror verification: the 12 files changed by PR #107 and the five files changed by PR #108 were checked against GitHub `main`; all 17 files match byte-for-byte. The final mirror commit `fcbf39ad311710574193729a128f0665bf8ac9c9` changes exactly the five PR #108 CSP/server/test files on top of the already verified PR #107 mirror.
- GitHub Actions passed for PR #107, including browser acceptance for Mission Control, Entity Core and the shared model selector. PR #108's push and pull-request CI runs `46708579815` and `46708592390` passed typecheck, the full test suite, production build and built-server smoke checks.
- The GitLab pipeline for intermediate PR #107 mirror commit `71213cd7a22d403d39e82bba1aa46768992004fe` (`3139246148`) failed before any CI jobs were created. This is not a test result and is consistent with the known GitLab identity-verification blocker. GitLab CI is not recorded as passing; GitHub CI and Render's production build are the verified release gates for this combined release.
- PR #106 pins private account exports and profile operations to the identity that initiated them, rechecks the authenticated session around each table read, and rejects returned rows whose owner ID does not match. Neon row-level security remains the primary authorization boundary; browser tests exercise two separate mock accounts and cross-session changes.
- PR #107 introduces one shared, explicit-download browser model catalogue used by both Entity Core and all five Agent OS identities: Llama 3.2 1B q4f16 (recommended, ~879 MB estimated VRAM), Llama 3.2 1B q4f32 (~1,129 MB), SmolLM2 360M q4f16 (~376 MB, shader-f16 required), and SmolLM2 360M q4f32 (~580 MB). VRAM values are estimates, not guaranteed device requirements. This remains one shared model/kernel, not five separate neural networks.
- PR #108 removes `'unsafe-inline'` from the page's `script-src` policy. The server generates a fresh cryptographic nonce for each HTML response and attaches it to the page's inline script; the same nonce is included in the CSP response header. The existing style policy and WebAssembly allowance remain unchanged.
- Snapshot restore drill completed at `2026-12-01T17:20Z`: manual snapshot `snap-raspy-king-biyurs16` was restored with `finalize=false` to branch `darkfinmo-restore-drill-2026-12-01` (`br-rough-frost-bifeaxaj`). Production and restore branches both had 13 public tables and matching aggregate counts of zero auth users/sessions, profiles, watchlist items, workspace records, forecast snapshots/outcomes, and all four legacy paper tables. Authenticated SELECT was true and INSERT false on all four legacy paper tables in both branches. No production branch swap or row deletion occurred. Snapshot expires `2026-12-01T19:30:00Z`; test branch auto-expires `2026-12-02T17:30:00Z`. Because the production database is empty, populated-user recovery is still unverified.
- The production build emits `browser-model-kernel` as a separate 5.96 MB on-demand chunk (about 2.15 MB gzip); the ineffective dynamic-import warning is gone. The generic large-chunk-size warning remains, and the underlying model worker is still a separate 6.12 MB asset.
- No open GitHub pull requests were returned after PR #108 was merged. No open issues were returned in the current repository search.
- Render's deployment record is `live`, and the process startup log confirms the server is listening on port 10000. The public homepage/API could not be retrieved through the available external browser; endpoint-level HTTP health and a separate browser-level production CSP observation therefore remain unverified.

## System A — Independent Entity Core

Entity Core has its own objectives, goal queue, hypotheses, private memory, learning records, usage metrics and execution history in a separate browser-local IndexedDB namespace.

Its permitted actions are bounded and read-only: platform audit, local-model availability checks, public research through the server research route, and reflection on its own memory. It cannot run shell commands, edit source, access private account records, trade, change permissions, or deploy itself.

The operating loop is browser-local and runs approximately every five minutes only while the DarkFinMo page is open and visible. It is not a server-side always-on service. The browser may suspend work in background tabs, and closing the page stops the loop.

Entity Core uses the shared browser WebLLM inference kernel also used by the five-agent OS. It does not have an independent private Ollama process or a separate neural model. Mission Control and Entity Core share one approved model catalogue: Llama 3.2 1B q4f16 is the recommended model, with Llama 3.2 1B q4f32 and two SmolLM2 360M variants as selectable alternatives. Model download and load require an explicit user action. Published VRAM figures are estimates, not guarantees. Physical Android WebGPU, model download and actual inference remain unverified on a real device.

## System B — Five-agent operating system

The five task-execution identities are Commander, Data Scout, Quant Strategist, Risk Auditor and UX Intelligence. A sixth, advisory-only Evolution Agent has its own private workspace, skill and memory, and participates only in governed post-mission learning reviews. It cannot queue or claim execution tasks or receive task execution context.

The five task-execution identities and advisory Evolution Agent use one shared local WebLLM kernel and the same user-selected model from the approved catalogue. Inference is serialized to limit device load; these role identities are not separate neural networks and they do not run concurrent model decodes.

Specialist execution, manual dispatch and Round Table remain bounded browser workflows. The visible-page coordinator also dispatches only explicitly tagged finance research tasks and can run one automatic learning review after an auto-dispatched Data Scout task and its linked Risk Auditor verification both complete and all mission tasks are terminal. The page must remain open and visible with the shared local model loaded and assigned. No server worker, cron job or hosted background execution is enabled.

- Specialist tasks use role-bound deterministic tool adapters and source/evidence checks.
- Manual dispatch can attempt up to four specialists sequentially after one explicit click.
- Round Table uses four specialist reviewers for at most two rounds, allows a bounded Quant revision, then records a Commander decision for staging only. It cannot execute trades, tasks, shell commands or deployments.
- Learning & Doctrine supports manual post-mortems and one bounded automatic review after an eligible auto-dispatched research mission completes. Commander diagnoses; Evolution Agent proposes at most three improvements; Risk Auditor reviews each; proposals remain inactive until Commander approval. Evolution Agent reuses prior private review memory but must revalidate citations against the current mission ledger. No model weights are trained or changed.
- Model commissioning checks browser model output contracts and safe refusal behaviour; it does not prove factual truth, financial forecasting quality or profitability. The shared kernel requests structured JSON responses for the agent workflows, but output formatting is not evidence of factual accuracy.

## Entity Core ↔ Agent OS coordination

A dedicated browser-local IndexedDB/Worker message bus stores messages and a user-published shared knowledge board. A message can remain pending in a recipient inbox until it is manually handled. Sending a message does not cause an automatic agent reply or execute the requested work. Private memories remain separate unless the user publishes selected knowledge.

## Trading and execution boundary

Paper trading has been removed from the application runtime and production UI:

- The legacy Paper Trading Arena page and its fallback serving path are removed.
- Paper simulated-fill and paper-portfolio runtime functions are removed.
- Paper-account and paper-order CRUD functions and public type declarations are removed.
- The current UI no longer maintains or saves simulated cash, positions or orders. Risk sizing is presented as analysis-only and cannot place or manage orders.
- Historical OHLCV backtesting, walk-forward evaluation, Monte Carlo resampling and hypothetical risk/position-sizing calculations remain available as offline research/scenario analysis.

Historical database migrations `0004_trading_intelligence.sql` and `0005_paper_ledger_exchange_identity.sql` remain unchanged to preserve existing database structure and records. This release does not delete old database rows or automatically erase legacy browser-local keys. The app runtime no longer exposes paper-account/order CRUD APIs. No live-broker execution path is enabled.

## Provider and finance capability gates

The last verified production health snapshot reported these boundaries; the paper-trading removal did not change provider configuration:

- Local data analysis, model evaluation and local scientist tools: available.
- Real-time equities: disabled; broad live quotes are not connected.
- Daily equity history: provider API key required.
- Market data: blocked pending provider permission/entitlements.
- Validated financial forecasts: not configured.
- Live broker execution and live trading: disabled.
- Background market monitoring and scheduled alert delivery: not enabled.
- Neon Auth is provisioned on production `main`; email/password sign-up and sign-in are enabled, OTP verification is required, and localhost redirects are disabled. The configured email provider is Neon's shared SMTP sender (`auth@mail.myneon.app`); no custom SMTP credentials or secrets were changed. A no-cost option identified is Brevo Free (300 daily sends with transactional SMTP); it requires a sender domain the owner controls and authenticates, plus an SMTP key (not an API key). No Brevo account/domain/key is configured. See [Brevo free plan](https://help.brevo.com/hc/en-us/articles/208589409-About-Brevo-s-pricing-plans), [SMTP setup](https://help.brevo.com/hc/en-us/articles/7924908994450-Send-transactional-emails-using-Brevo-SMTP), and [domain authentication](https://help.brevo.com/hc/en-us/articles/12163873383186-Authenticate-your-domain-with-Brevo-Brevo-code-DKIM/DMARC). The prior isolated two-user E2E run passed sign-in, RLS isolation and application-process restart persistence on a child branch. A 1 December read-only aggregate check found zero auth users/sessions and zero profile, watchlist, workspace and forecast records on both production `main` and the existing E2E child branch. This verifies an empty starting state, not a real production-user journey. Production OTP email delivery and populated-user recovery across a Render redeploy remain unverified.

## Remaining verification and release gates

1. Complete physical Android acceptance for WebGPU support, model download, inference, memory persistence, thermal behaviour and responsive Mission Control/Entity Core operation.
2. Complete production-user acceptance after a custom SMTP provider is approved/configured: use an explicitly designated test inbox to verify actual OTP delivery, sign-up/sign-in and session restoration, two-account isolation, populated-user recovery across a Render redeploy, and a restore from a populated synthetic dataset. The empty-production snapshot restore drill passed, but the production `main` branch currently has no user rows, so populated-user continuity has not been demonstrated. Brevo Free is a potential zero-cost SMTP option only if a sender domain the owner controls can be authenticated; an SMTP key must be configured in Neon, not shared in chat.
3. Obtain and verify provider permissions, coverage, timestamps, quotas and data rights before enabling external market-data capabilities.
4. Configure and validate financial forecasts against time-ordered baselines and promotion thresholds before describing them as validated.
5. Continue the independent security review and complete a populated-data recovery test. PR #106 added session-bound profile/export reads with owner-ID checks, and PR #108 replaced arbitrary inline-script permission with per-response CSP nonces. These are targeted hardening changes, not a complete security audit. The snapshot-to-child-branch schema/permissions restore drill has passed, but restoring populated user records remains outstanding.

The current Render production build remains without a server-side worker, cron job or hosted automatic execution schedule. PR #111 adds a bounded browser-session loop for explicitly tagged research work. PR #113 adds the sixth, advisory-only Evolution Agent; PR #114 adds a bounded automatic learning review after a completed and verified auto-dispatched research mission. Both are merged into GitHub `main`, with merge commits `415cdfd8b723669b97f7804781e468037471dedb` and `41dde1a5e43088ae00feea840825ace5443342e8` respectively. At this audit point, the GitLab mirror and Render production still end at mirror commit `b9f7d960138ee82ce3fdbfb1db2a69c5f327726a`, deployed as `dep-dc7hf0ek1f9s73abb270` (`live`). Production synchronization and redeployment are pending. No server worker, cron job, credential change, paper order, live trade or destructive database migration was enabled.


## Autonomous session-runtime build — merged to GitHub main, production sync pending

- Source branch: `feat/browser-self-operating-runtime`, merged by PR #111 into `main` as `ddf96e9409ffe6751d113e2341d257cf26687c1f`.
- Added `src/browser-agent-os/auto-runtime.ts` as a page-visible coordinator. The main website entry starts it globally, not only when Mission Control is opened.
- A successful Stock & Financial Intelligence search emits a validated-report event. The coordinator filters the results to the existing official finance-source allowlist, stores up to three unverified source leads in a Data Scout mission, and tags only that task for automatic dispatch.
- When the browser-local model is already loaded and assigned, the coordinator executes at most one tagged specialist task per 60-second interval. After Data Scout completes, it creates a single linked Risk Auditor verification task. Existing source freshness, evidence validation, deterministic calculations, task leases, and critical risk-veto checks remain in force.
- Automatic processing pauses when the tab is hidden, the network is offline, the execution lock is held by another tab, or the required model/assignment is unavailable. Closing the page ends the browser loop. Mission Control exposes a pause/resume control.
- The coordinator does not download or load model weights automatically, does not execute pre-existing manual tasks, does not create a market-price feed, and does not produce a validated buy/sell forecast from search snippets. Non-official search results remain in the normal research report but are not ingested as official-agent evidence.
- Current implementation limit: the page loop depends on the browser-local model already being loaded and assigned. Automatic model restoration, user-supplied external-model adapter commissioning, a hosted worker, watchlist polling and a persistent cross-device memory backend remain later phases. The Evolution Agent and bounded automatic learning review are implemented in GitHub `main`, but are not yet in the GitLab deployment mirror or Render production at this audit point.
- Verification: GitHub CI run `46718029935` passed typecheck, the complete test suite, production build and built-server/API smoke checks. Browser smoke run `46718029939` passed all local-analysis, mobile, forecast, Stock Intelligence, Mission Control, Entity Core, and isolated mock-auth/account-isolation checks. Production synchronization and Render deployment remain pending; the production database was not changed.


## Governed Evolution and automatic learning — merged to GitHub main, production sync pending

- PR #113 adds the sixth agent identity, Evolution Agent. The five task-execution roles remain unchanged. Evolution has a dedicated private workspace, skill and memory, but cannot enqueue tasks, claim tasks or receive task execution context.
- PR #114 changes the learning lifecycle to Commander diagnosis → Evolution Agent proposals → Risk Auditor review → Commander approval. The visible-page automatic runtime can start one review only after an explicitly auto-dispatched Data Scout task and its linked auto-dispatched Risk Auditor review are complete and all mission tasks are terminal.
- The runtime checks the persisted learning-review ledger to avoid duplicate reviews and requires the already-loaded model to be assigned to Commander and Risk Auditor. It does not download models, enable a server worker, alter model weights or automatically approve doctrine.
- CI and browser acceptance passed for both PRs. Their source is merged to GitHub `main`; GitLab mirror synchronization and Render deployment remained outstanding at the time of this report.
