# DarkFinMo production and dual-system status — 1 December 2026

This report distinguishes implementation in source, browser-runtime behaviour, production release state, and capabilities that still require real-device or provider verification.

## Verified production release

- GitHub repository: `mixmasti12-create/darkfinmo`, branch `main`.
- Latest verified GitHub main commit: `2cd3a86a38f3b28a9f91c5f724471c69ba694fdd`, merge commit for PR #100 (Mission Control / Entity Core browser acceptance).
- Agent OS / Entity Core foundation PR #97, paper-trading removal PR #99, and browser acceptance PR #100 are merged.
- Paper-trading removal source commit: `105d775cc14a603c65f529676bd60b2b9d69b3f0`.
- Production website: https://darkfinmo-production.onrender.com
- Render service: `darkfinmo-production`, service `srv-dc4l60e1egvs738s0r2g`.
- Latest Render production deploy: `dep-dc7fdeetlv9c73ea02eg`, status `live`, completed `2026-12-01T16:34:36.289Z`.
- Existing Render source remains GitLab branch `deploy/github-main-snapshot-2026-11-11`; auto-deploy is disabled and was not changed.
- Current GitLab deployment-branch head: mirror commit `58645ccacc764fe2559152ef62fb1912ee977d69`, whose commit message identifies the December 1 sync from GitHub `main` for PR #100. This is a GitLab mirror SHA, not a GitHub commit SHA.
- GitHub Actions passed on the PR #99 head: CI `46683930255` and browser acceptance `46683930858`. They also passed on the PR #100 head: CI `46691910860` and browser acceptance `46691910917`.
- No open GitHub pull requests or issues were returned at the time of this audit.
- Render's deployment record is live. The public homepage and `/api/health` could not be retrieved through the available external browser during this audit; a fresh endpoint-level health response is therefore unverified.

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
- Neon Auth is provisioned on production `main`; email/password sign-up and sign-in are enabled, OTP verification is required, and localhost redirects are disabled. The configured email provider is Neon's shared SMTP sender (`auth@mail.myneon.app`). Neon documents shared SMTP as development/testing and recommends a custom email provider for production ([production checklist](https://neon.com/docs/auth/production-checklist)); no SMTP credentials or secrets were changed. The prior isolated two-user E2E run passed sign-in, RLS isolation and application-process restart persistence on a child branch. A 1 December read-only aggregate check found zero auth users/sessions and zero profile, watchlist, workspace and forecast records on both production `main` and the existing E2E child branch. This verifies the current empty state, not a real production-user journey. Production OTP email delivery, populated-user recovery across a Render redeploy and backup restore remain unverified.

## Remaining verification and release gates

1. Complete physical Android acceptance for WebGPU support, model download, inference, memory persistence, thermal behaviour and responsive Mission Control/Entity Core operation.
2. Complete production-user acceptance after a custom SMTP provider is approved/configured: verify actual OTP delivery with an explicitly designated test inbox, sign-up/sign-in and session restoration, two-account isolation, populated-user recovery across a Render redeploy, and a tested backup/restore path. The earlier isolated child-branch test passed its two-user/RLS/process-restart checks, but the production main branch currently has no user rows, so populated-user continuity has not been demonstrated. No SMTP secret or additional paid provider should be introduced without approval.
3. Obtain and verify provider permissions, coverage, timestamps, quotas and data rights before enabling external market-data capabilities.
4. Configure and validate financial forecasts against time-ordered baselines and promotion thresholds before describing them as validated.
5. Complete independent security review and a backup/restore drill.

No background worker, automatic execution schedule, secret change, paper order, live trade or destructive database migration was enabled by this release.
