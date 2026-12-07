# DarkFinMo Agent OS — Phase 6 (Foreground Dispatch and Site-Open Auto-Run)

**Status:** The manual foreground dispatch cycle and the separate opt-in Browser Agent OS auto runtime are implemented and covered by automated tests. Hosted/always-on worker execution remains uncommissioned.

## Two distinct foreground execution modes

### 1. Manual dispatch cycle

A single Mission Control action can attempt one through four queued specialist tasks for the selected finance mission. The dispatcher rotates its starting specialist across Data Scout, Quant Strategist, Risk Auditor and UX Intelligence. Each specialist is attempted at most once per cycle; Commander remains coordinator rather than a specialist task executor.

The cycle runs sequentially in the currently open browser page through the Phase 4 task runtime. All browser specialists share the same model kernel, which serializes inference and avoids competing local GPU/RAM allocations. Per-agent task queues, permissions, private memory, checkpoints and execution ledgers remain authoritative.

The page records a bounded cycle summary and rotation cursor in the `workerTicks` IndexedDB store. Closing or suspending the page stops this foreground cycle. A later owner action can start another cycle; this manual button is not an unattended worker.

### 2. Opt-in Browser Agent OS auto runtime

The app also starts a bounded browser coordinator when DarkFinMo opens. It begins in **Assist mode**; a fresh browser profile does not auto-run. The owner must explicitly select **Enable auto-run** in Mission Control. The preference is persisted in browser local storage, and enabling fails closed if the browser cannot save and read back that preference.

When explicitly enabled, the visible page checks the finance queue on a 60-second interval and on eligible visibility/online/model-status events. It acquires an exclusive cross-tab Web Lock before each tick. It attempts at most one queued specialist task per tick, and only accepts tasks explicitly marked `autoDispatch: true` for the four specialist identities. It does not execute arbitrary queued tasks.

A validated, enriched finance search report may be converted into a bounded finance-only mission:
- Up to three eligible HTTPS sources are accepted per report, from the configured official finance-source and named financial-news publisher allowlists.
- Official-source leads are queued for Data Scout; approved news-publisher leads are queued for UX Intelligence, with publication, event and retrieval timestamps kept distinct.
- After Data Scout or UX Intelligence completes an auto-dispatched research task, the coordinator queues a separate Risk Auditor review tied to that exact task.
- Evolution Agent may run one bounded learning review only after the research tasks have Risk reviews and all mission tasks are terminal. Improvement candidates remain inactive until Commander approval; the runtime does not change model weights, code, permissions or deployments.

Automatic execution requires the already-loaded browser-local model to match the specialist's explicit model assignment. The runtime never downloads or loads a model, changes assignments, uses a hosted fallback, or bypasses the specialist's permission/tool checks. If model, assignment, storage, lock or service prerequisites are unavailable, work remains queued/paused and the status surface reports the reason.

## Execution and persistence boundaries

The auto runtime is **site-open and foreground-only**. It pauses while the document is hidden or offline, when another tab owns the lock, and when no loaded/assigned browser-local model is available. Closing the tab terminates the timer and in-flight page execution. IndexedDB checkpoints and the mission/task ledger retain work records, but this is not a guarantee of uninterrupted or exactly-once execution across browser/device shutdown; retries remain subject to the runtime's task claims, idempotency and recovery rules.

This client-side coordinator uses the existing Browser Agent OS mission/task API. It is not the Node local-companion scheduler, a Neon-triggered persistent worker, a service worker, a cron job or a remote daemon. The separate hosted Neon worker prototype and durable hosted queue remain uncommissioned: there is no production worker login, trigger or authenticated lifecycle drill.

## Governance boundary

- Assist mode is the default; auto-run requires the owner's explicit, persisted opt-in and can be paused from Mission Control.
- Automatic intake is limited to validated finance-search reports and allowlisted public finance/news source leads.
- Only explicitly marked auto-dispatch tasks for Data Scout, UX Intelligence and the downstream Risk Auditor review flow are eligible. Quant Strategist is not auto-assigned to unsupported work.
- Model downloads/loads and model assignments remain owner-controlled.
- Risk review is a separate task; it does not prove publisher or issuer claims are true.
- Evolution proposals remain inactive until Commander approval.
- No broker, real-money trade, paper trade, external financial transaction, credential/permission change or production deployment is available through this runtime.

A successful dispatch/tick is evidence of task execution only when the underlying runtime records the task, tool calls, evidence, checkpoint and result. An idle/waiting tick is not a completed task.
