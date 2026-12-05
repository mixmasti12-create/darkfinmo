# Mission Control six-identity alignment — 2 December 2026

## Release summary

Mission Control now consistently describes and displays six registered Agent OS identities: five task-execution roles and the advisory-only Evolution Agent.

The five task roles are Commander, Data Scout, Quant Strategist, Risk Auditor and UX Intelligence. Evolution Agent has a dedicated private workspace and private learning memory, and participates only in evidence-linked, governed learning reviews. It cannot receive a queued task, claim work, run executable tools or receive an independent model assignment. Only the five task-execution roles appear in task and model-assignment controls. Evolution Agent is available in workspace selection and is labelled **Advisory · governed review only**.

These identities share one browser-local WebLLM inference kernel; they are not six independent neural models. Model download/load remains a user action. Browser-local work is foreground-only and stops when the page is closed or suspended.

## Source and verification evidence

- Repository: `mixmasti12-create/darkfinmo`, GitHub branch `main`.
- PR #140: [Mission Control: expose advisory Evolution Agent](https://github.com/mixmasti12-create/darkfinmo/pull/140).
- Merge commit: `0eac6cfcbbd35c6083ba485c715200c876b05081`.
- Tested PR head: `3cbf2105439de7929fe77e2e4f0a9f1f372fcb45`.
- Corrected branch CI runs `46848933633` and `46848943075` completed successfully. They cover TypeScript, the full unit/integration/smoke suite, production build, built-server checks and the separate Node 24 Neon Function packaging job.
- Browser acceptance `46848942905` passed Mission Control/Entity Core, the six identity cards, Evolution Agent's advisory-only label, private workspace access, absence of a task-dispatch control, responsive/accessibility checks and mock-auth account-isolation.
- Post-merge main checks `46849335323` (full CI) and `46849335271` (browser workflow) both completed successfully on merge commit `0eac6cfcbbd35c6083ba485c715200c876b05081`.
- Render mirror branch: `deploy/github-main-snapshot-2026-11-11`, GitLab project `darkfinmo/darkfinmo`. Four changed application, test and README files were read back and compared byte-for-byte with GitHub `main`.
- Render service `darkfinmo-production` (`srv-dc4l60e1egvs738s0r2g`), free Singapore plan, automatic deploy disabled.
- Render deployment `dep-dc7u5cnlk1mc73fslvp0` reached `live` on mirror commit `72bd0e7ede6c97b9743ad1887ab4bd964d09c07c`. Build and deployment events succeeded; the built-server smoke checks passed; startup logs reported the application listening on port 10000.
- Public website: https://darkfinmo-production.onrender.com

## Runtime and safety boundary

This release is an Agent OS UI and documentation alignment. It does not enable a hosted worker, add a Neon trigger, provision a restricted worker login, change secrets, alter production database schemas, configure a model provider, or enable trading.

The account-scoped queue remains consent-bound and `manual_only` by default. The dependency-complete Neon Function is deployed only on isolated child branch `br-autumn-silence-bi9cfjdj`; it remains disabled without a dedicated worker database URL and trigger, and no authenticated database-backed lifecycle invocation has been verified. Production has no worker Function, trigger or worker LOGIN credential.

These checks do not prove financial forecasting accuracy, profitability, trained model weights, always-on execution or continuous background learning.

## Remaining work

1. **Isolated hosted execution commissioning:** perform one authenticated synthetic queue lifecycle on `br-autumn-silence-bi9cfjdj` (claim/start/renew/cancel-or-complete), then remove the temporary restricted login and test trigger. This requires separate, explicit approval for that exact child branch and for the temporary credential, Function database URL and trigger actions.
2. **Hosted reliability:** after commissioning, test duplicate delivery, lease expiry, interruption/restart, recovery, cancellation, idempotency and bounded retry. Then add live authenticated telemetry, operational metrics and dashboards.
3. **Provider-backed research:** complete official-source coverage, licensing/terms and rate-limit review, privacy controls, source freshness checks, model/API usage budgets and a provider-neutral AI analysis path. The current hosted Data Scout path is bounded source collection, not AI summarization or forecasting.
4. **Physical-device acceptance:** verify WebGPU model download/load/inference on a physical Android device and complete physical mobile-browser and accessibility checks. Automated mobile profiles are not physical-device acceptance.
5. **Finance validation:** complete licensed/verified market-data coverage and chronological forecast evaluation against required baselines before enabling validated predictions or model promotion. Broker connectivity and live-money execution remain out of scope.
6. **Account recovery:** test populated-user persistence across a Render redeploy, implement and test an account-data import/recovery path, and complete a populated-data backup/restore drill. The JSON account export and empty-schema restore drill are not populated-user database recovery.

Other Trading Intelligence v2 data, backtesting, portfolio-risk and compliance phases remain tracked in `docs/trading-intelligence-v2-plan.md`. A phase is complete only after its own implementation, verification and deployed acceptance gates pass.

Last updated: 2 December 2026.


## Entity Core post-task review integration

Entity Core now exposes a user-triggered post-task review action for a task in the terminal `completed`, `failed` or `interrupted` state. This is an advisory review linked to the existing Entity Core `taskId` and `traceId`; it does not make Evolution Agent a queued or executable task role.

The review requires the browser-local model to have already been loaded by the user in Model Centre. It does not load a model, use a hosted fallback, or run in the background. The review reads only the selected task's summary, matching trace events and its capability checkpoints. It does not read other agents' private workspaces or private memories.

The local model is prompted in three role stages: Commander diagnoses the task outcome, Evolution Agent may suggest up to three bounded process improvements, and the Risk Auditor role reviews each proposal. These are role-separated prompts on the same loaded browser inference kernel, not independent neural models. Any output must cite source IDs from the selected task; unknown or cross-task references are discarded.

The diagnosis, proposals and optional targeted re-research brief are saved only in the Evolution Agent's task-scoped browser-local workspace. Research briefs are suggestions for a future user-approved request; they do not create, enqueue or dispatch a Data Scout task. This Entity Core path does not write private agent memory or global doctrine, change permissions, edit code, update model weights, deploy, trade or enable background execution. Existing Agent OS Learning & Doctrine approval remains separately governed by its Commander and Risk Auditor evidence checks.

## Delegated Entity Core mission review

An accepted Entity Core Finance & News handoff stays in the delegated task state while its linked Browser Agent OS mission runs. The Evolution review action now becomes available after the linked mission has at least one specialist task and every specialist task is terminal (completed, failed, blocked, cancelled or needs_review). It does not treat a queued handoff or an active mission as completed.

Before inference, the browser verifies that the linked mission's sourceEntityTaskId and sourceCoordinationMessageId exactly match the originating Entity Core task and accepted coordination message. The review receives only records belonging to that mission: specialist task outcomes, runs, trace, evidence, calculations, output artifact summaries, Risk Auditor verifications and vetoes. Cross-mission records are discarded, source URLs with credentials or sensitive parameters are excluded, and secret-like text is redacted. The mission snapshot is read again after inference; if its content changes during review, no workspace write occurs.

The review remains user-triggered and foreground-only, requires the already-loaded browser-local model, and saves its bounded findings to the Evolution Agent's original task-scoped browser-local workspace. It does not copy workspace artifacts into the Agent OS cloud snapshot, create follow-up tasks, change doctrine or private memories, alter permissions, deploy, trade or modify model weights. Commander approval remains separate from the advisory review.

