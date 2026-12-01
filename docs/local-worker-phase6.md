# DarkFinMo Agent OS — Phase 6 (Foreground Manual Dispatch)

Status: implemented, tested and deployed to the isolated preview. The dispatch is a foreground user action only; automatic execution remains disabled.

Status: implemented as a browser-local, explicitly user-triggered dispatch cycle. No background scheduler is enabled.

## Purpose

A single Mission Control action can attempt one through four queued specialist tasks for the selected finance mission. The dispatcher rotates its starting specialist across Data Scout, Quant Strategist, Risk Auditor and UX Intelligence. Each specialist can be attempted at most once per cycle. Commander remains the coordinator and is not a task executor.

## Execution boundary

The cycle runs sequentially in the currently open browser page and calls the Phase 4 task runtime for each specialist. The shared model kernel serializes inference, preventing separate agents from competing for the device GPU/RAM. Each attempt continues to use the specialist's own task queue, permissions, private memory, checkpoints and execution ledger.

The page records a bounded cycle summary and rotation cursor in the `workerTicks` IndexedDB store. If the page closes, the foreground cycle stops. A later user click may start a new cycle; there is no restart or continuation in the background.

## Disabled by design

- Automatic worker ticks remain disabled.
- Worker configuration rejects attempts to enable automatic execution.
- No cron, timer, service worker, background process, remote queue or companion daemon is started.
- The legacy local companion and Termux scripts are not part of the browser product workflow.
- No broker, live-trading or paper-trading action is available through this dispatcher.

A completed cycle reports completed, blocked, idle, busy or failed attempts without pretending that unclaimed tasks ran.
