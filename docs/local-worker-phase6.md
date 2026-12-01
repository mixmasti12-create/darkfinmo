# DarkFinMo Local Worker — Phase 6

Status: opt-in local background runner implementation candidate on the feature branch. The default worker setting is disabled. Preview build validation is required before this controller is considered verified.

## Purpose

The companion already persisted scheduled mission triggers and exposed explicit per-agent Run next task actions. The local worker adds an optional bounded dispatcher that can pick up due schedules and execute queued agent tasks while the local companion process remains alive.

## Defaults and controls

- Automatic execution is disabled by default in SQLite.
- The minimum automatic interval is 60 seconds; maximum is 3,600 seconds.
- The maximum task budget per tick is 1–5; default is 1.
- Commander alone can enable or disable the worker and change its limits.
- A manual one-tick action can be requested from Mission Control even when automatic execution is disabled.
- Each run still uses the agent's installed local model assignment, its role permissions and its enabled trusted tools.
- A blocked or paused agent is recorded as blocked and does not consume a task result slot.
- There is one worker tick at a time; overlapping ticks are rejected as busy.
- The agent cursor rotates across Commander and the four specialists between ticks.

## How to enable it

1. Start the local companion with `npm run agent-os:start`.
2. Connect Mission Control using its loopback URL and bearer token.
3. Inspect Ollama and assign installed local models.
4. Create or schedule finance-only tasks.
5. In Mission Control, choose an interval and maximum tasks per tick.
6. Explicitly click **Enable automatic execution**.

To stop automatic task execution, click **Disable automatic execution**. One in-flight bounded task may finish before the stop takes effect; new worker ticks will not start. No worker is enabled merely because the companion process starts.

## Execution boundaries

- The worker is a local computer process. It is not a Render worker or cloud function.
- It operates only while the local computer is powered on and the companion process is running.
- If the companion is stopped or the device is off, no task executes. Persisted schedules and task records remain in SQLite and can be picked up after restart.
- Local model calls use Ollama on loopback only. No cloud fallback or paid API call is made.
- The task executor uses only trusted adapters enabled for the assigned agent.
- No shell access, arbitrary generated-code execution, account access, secrets access, trades or production deploys are permitted.
- The worker can execute only already queued tasks in finance-only missions or first-party website operations.
- It does not create a third Round Table debate round; the Round Table remains bounded to two.

## API

| Method | Path | Purpose |
|---|---|---|
| GET | `/worker/status` | Read persisted config and last tick state |
| POST | `/worker/config` | Commander enables/disables and changes bounded limits |
| POST | `/worker/tick` | Explicitly execute one manual worker tick |

All routes are available only from loopback and require the local bearer token. Browser requests from the hosted DarkFinMo preview/production domains must pass the exact-origin allowlist preflight.

## Verification

The tests verify: default disabled state, Commander-only configuration, valid interval/task limits, manual tick while automatic mode is disabled, maximum tasks dispatched per tick, cursor rotation and persisted tick summaries.

A successful build does not mean the worker has been turned on or that a real local Ollama model is installed. Automatic execution remains off until the user explicitly enables it from Mission Control.
