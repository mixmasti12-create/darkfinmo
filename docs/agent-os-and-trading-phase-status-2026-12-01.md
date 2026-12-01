# DarkFinMo production and dual-system status — 1 December 2026

This report distinguishes implementation in source, browser-runtime behaviour, production release state, and capabilities that still require real-device or provider verification.

## Verified production release

- GitHub repository: `mixmasti12-create/darkfinmo`, branch `main`.
- Latest verified GitHub main commit: `9941740772ac27d170432e53469d9f5ee17357ac`, merge commit for PR #103 (defer the shared WebLLM model kernel until requested).
- Agent OS / Entity Core foundation PR #97, paper-trading removal PR #99, browser acceptance PR #100, release documentation PR #101, legacy paper-ledger read-only PR #102, and lazy model-loading PR #103 are merged.
- Paper-trading removal source commit: `105d775cc14a603c65f529676bd60b2b9d69b3f0`.
- Production website: https://darkfinmo-production.onrender.com
- Render service: `darkfinmo-production`, service `srv-dc4l60e1egvs738s0r2g`.
- Latest application-code deployment (PR #103): `dep-dc7g0r8n74is739h5cug`, status `live`, completed `2026-12-01T17:15:28.737Z`. Subsequent PRs #104 and #105 are documentation/test-only refreshes; they do not change the app runtime.
- Existing Render source remains GitLab branch `deploy/github-main-snapshot-2026-11-11`; auto-deploy is disabled and was not changed.
- Current GitLab deployment-branch head: mirror commit `9e3e07057f435059598caeed404d996d7069d16e`, whose commit message identifies the December 1 PR #103 sync. This is a GitLab mirror SHA, not a GitHub commit SHA.
- GitHub Actions passed on PR #103 head `94e1fd127f1e473c8b1c10ca80c2fb4c854aa303`: CI `46700133714` and browser acceptance `46700133632`. Browser acceptance passed local research, responsive mobile navigation/accessibility, Forecast Intelligence, Stock Intelligence SEC, Mission Control, Entity Core, and mock-auth account isolation.
- Snapshot restore drill completed at `2026-12-01T17:20Z`: manual snapshot `snap-raspy-king-biyurs16` was restored with `finalize=false` to branch `darkfinmo-restore-drill-2026-12-01` (`br-rough-frost-bifeaxaj`). Production and restore branches both had 13 public tables and matching aggregate counts of zero auth users/sessions, profiles, watchlist items, workspace records, forecast snapshots/outcomes, and all four legacy paper tables. Authenticated SELECT was true and INSERT false on all four legacy paper tables in both branches. No production branch swap or row deletion occurred. Snapshot expires `2026-12-01T19:30:00Z`; test branch auto-expires `2026-12-02T17:30:00Z`. Because the production database is empty, populated-user recovery is still unverified.
- The production build emits `browser-model-kernel` as a separate 5.96 MB on-demand chunk (about 2.15 MB gzip); the ineffective dynamic-import warning is gone. The generic large-chunk-size warning remains, and the underlying model worker is still a separate 6.12 MB asset.
- No open GitHub pull requests or issues were returned at the time of the audit after PR #103 was merged.
- Render's deployment record is live and the process startup log confirms the server is listening on port 10000. The public `/api/health` URL could not be retrieved through the available external browser; endpoint-level HTTP health is therefore unverified.

## System A — Independent Entity Core

Entity Core has its own objectives, goal queue, hypotheses, private memory, learning records, usage metrics and execution history in a separate browser-local IndexedDB namespace.

Its permitted actions are bounded and read-only: platform audit, local-model availability checks, public research through the server research route, and reflection on its own memory. It cannot run shell commands, edit source, access private account records, trade, change permissions, or deploy itself.

The operating loop is browser-local and runs approximately every five minutes only while the DarkFinMo page is open and visible. It is not a server-side always-on service. The browser may suspend work in background tabs, and closing the page stops the loop.

Entity Core uses the shared browser WebLLM inference kernel also used by the five-agent OS. It does not have an independent private Ollama process or a separate neural model. The user must load a compatible model in the browser before model-assisted inference is available. Physical Android WebGPU, model download and actual inference remain unverified on a real device.

## System B — Five-agent operating system

The five registered role identities are Commander, Data Scout, Quant Strategist, Risk Auditor and UX Intelligence. Each has its own role instructions, workspace, private memory namespace, skills, task state and execution history.

The five identities use one shared local WebLLM kernel. Inference is serialized to limit device load; the agents are not five separate neural networks and they do not run concurrent model decodes.

Specialist execution, manual dispatch, Round Table and Learning & Doctrine are implemented as bounded, user-triggered browser workflows. The user must keep the page open. No scheduled dispatcher, server worker, cron job or automatic background execution is enabled.

- Specialist tasks use role-bound deterministic tool adapters and source/evidence checks.
- Manual dispatch can attempt up to four specialists sequentially after one explicit click.
- Round Table uses four specialist reviewers for at most two rounds, allows a bounded Quant revision, then records a Commander decision for staging only. It cannot execute trades, tasks, shell commands or deployments.
- Learning & Doctrine is a manual post-mortem workflow. Proposed doctrine is evidence-linked, separately reviewed by Risk Auditor, and requires Commander approval before entering private memory. It does not train model weights.
- Model commissioning checks browser model output contracts and safe refusal behaviour; it does not prove factual truth, financial forecasting quality or profitability.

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
- Neon Auth is provisioned on production `main`; email/password sign-up and sign-in are enabled, OTP verification is required, and localhost redirects are disabled. The configured email provider is Neon's shared SMTP sender (`auth@mail.myneon.app`); no custom SMTP credentials or secrets were changed. A no-cost option identified is Brevo Free (300 daily sends with transactional SMTP); it requires a sender domain the owner controls and authenticates, plus an SMTP key (not an API key). No Brevo account/domain/key is configured. See [Brevo free plan](https://help.brevo.com/hc/en-us/articles/208589409-About-Brevo-s-pricing-plans), [SMTP setup](https://help.brevo.com/hc/en-us/articles/7924908994450-Send-transactional-emails-using-Brevo-SMTP), and [domain authentication](https://help.brevo.com/hc/en-us/articles/12163873383186-Authenticate-your-domain-with-Brevo-Brevo-code-DKIM-DFDMARC). The prior isolated two-user E2E run passed sign-in, RLS isolation and application-process restart persistence on a child branch. A 1 December read-only aggregate check found zero auth users/sessions and zero profile, watchlist, workspace and forecast records on both production `main` and the existing E2E child branch. This verifies an empty starting state, not a real production-user journey. Production OTP email delivery and populated-user recovery across a Render redeploy remain unverified.

## Remaining verification and release gates

1. Complete physical Android acceptance for WebGPU support, model download, inference, memory persistence, thermal behaviour and responsive Mission Control/Entity Core operation.
2. Complete production-user acceptance after a custom SMTP provider is approved/configured: use an explicitly designated test inbox to verify actual OTP delivery, sign-up/sign-in and session restoration, two-account isolation, populated-user recovery across a Render redeploy, and a restore from a populated synthetic dataset. The empty-production snapshot restore drill passed, but the production `main` branch currently has no user rows, so populated-user continuity has not been demonstrated. Brevo Free is a potential zero-cost SMTP option only if a sender domain the owner controls can be authenticated; an SMTP key must be configured in Neon, not shared in chat.
3. Obtain and verify provider permissions, coverage, timestamps, quotas and data rights before enabling external market-data capabilities.
4. Configure and validate financial forecasts against time-ordered baselines and promotion thresholds before describing them as validated.
5. Complete independent security review and a populated-data recovery test. The snapshot-to-child-branch schema/permissions restore drill has passed, but restoring populated user records remains outstanding.

No background worker, automatic execution schedule, secret change, paper order, live trade or destructive database migration was enabled by this release.
