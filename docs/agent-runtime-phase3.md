# DarkFinMo Independent Agent Runtime — Phase 3

Status: source implementation and local companion API are implemented on the feature branch. Preview build and runtime tests are the next verification gate. The runtime is an explicit-run service at this stage; it is not a 24/7 autonomous worker.

## What is runnable

The Commander and each specialist can be run independently through the authenticated local Agent OS companion:

- `POST /runtime/run-next` with `{"agentId":"data-scout"}`
- `POST /agents/:agentId/run-next`
- `GET /runtime/status`
- `GET /runtime/tools?agentId=data-scout`

The Commander has its own model assignment, private memory and bounded reasoning cycle. Its tools inspect mission state, create finance-only missions and assign tasks to one of the four specialists. Specialists retain separate model assignments, role permissions, private memory and task histories. The runtime calls the selected agent's assigned local model using that agent's role, current task, bounded private memory, mission evidence, enabled tools and checkpointed work history.

## Execution contract

1. The agent must be registered, not paused, have an installed local model assignment and have at least one enabled tool.
2. The agent receives one bounded task and a compact context payload.
3. The local model returns a structured JSON next-action object. It does not receive executable tool functions or shell access.
4. The runtime validates the selected tool against that agent's own tool bindings and permission records.
5. Only a trusted adapter implemented in this repository can execute the selected operation.
6. Each successful tool result is checkpointed and appended to the task's inspectable execution record.
7. The model may request a Commander review; in that case the task and mission are set to `blocked`, a structured review message is created and no success artifact is emitted.
8. The model may complete only after at least one trusted tool has succeeded. The result artifact stores evidence IDs and a hash.
9. A hard maximum step budget prevents infinite loops. Failed and abandoned runs remain visible in the trace ledger.

The trace stores inputs by reference, action summaries, tool IDs, output artifacts, hashes, checkpoints, timestamps, error codes and model usage. It does not persist private raw chain-of-thought or prompts in the model usage ledger.

## Trusted tools currently implemented

| Tool | Agent | Operation |
|---|---|---|
| `commander.mission.inspect` | Commander | Inspect mission progress, specialist tasks, evidence freshness and critical veto state |
| `commander.mission.create` | Commander | Create a new finance-only mission |
| `commander.assign.specialist` | Commander | Assign one bounded task to Data Scout, Quant Strategist, Risk Auditor or UX Intelligence |
| `finance.public_search` | Data Scout | Free public HTML/RSS search; only official finance-domain results are retained as unverified leads |
| `finance.source_fetch` | Data Scout | Fetches readable HTTPS pages from a strict official finance-domain allowlist; no cross-host redirects |
| `finance.evidence.record` | Data Scout | Adds an internal note linked to an existing mission fact; notes are not facts |
| `quant.decimal.calculate` | Quant Strategist | Deterministic percentage-change, compound-growth, loan-payment and risk/reward calculations |
| `quant.scenario.create` | Quant Strategist | Bull/Base/Stress sensitivity table using explicitly supplied assumptions |
| `risk.artifact.verify` | Risk Auditor | Verifies task/artifact hashes and whether evidence IDs exist in the mission ledger; issues a veto on integrity failure |

The calculator is deterministic application code, not LLM mental arithmetic. It currently uses bounded JavaScript number operations and explicit rounding; it is not a Python NumPy/Pandas service or arbitrary-precision Decimal engine. Financial outputs must retain their inputs, formula, units and precision limitations. A later quant phase should introduce exact-decimal money handling and independent recalculation before any financial result is promoted.

UX Intelligence has working adapter interfaces for first-party privacy-safe telemetry and feedback readers. When no reader is configured, the tools return an explicit `not_configured` result and never invent performance values or user counts. When a reader is supplied, only its structured aggregate result is returned; no raw customer messages are placed in the agent prompt.

## Safety boundaries

- Finance-only mission scope.
- No live or paper trading.
- No account access, secrets access or secret changes.
- No shell, arbitrary code execution, package installation or model-generated code execution.
- No automatic model download.
- No cloud model fallback or paid API.
- No automated production deployment.
- Public search results are unverified leads; official-page retrieval is not the same as verification of a claim.
- Model benchmark success is not proof of factual accuracy, forecast quality or profitability.
- The local companion binds only to loopback and requires its generated bearer token for operational routes.

## Operating limitations

This runtime executes only when a user or a local process calls its run endpoint. It is not yet an autonomous scheduled poller, and it does not continue while the computer is off or Ollama is unavailable. The existing persisted scheduler can enqueue tasks, but the always-on mission runner and wake/event policy are later phases. The Render preview validates the website build and tests; it does not start this companion or access the user's local Ollama.

## Verification required before calling Phase 3 live

- Unit tests prove task ownership, tool authorization, blocked review handoff, step cap and checkpoint recovery.
- Tool adapter tests prove official-domain filtering, restricted source fetch, provenance recording, deterministic calculations and Risk Auditor veto behavior.
- Companion integration test runs one Data Scout task from the HTTP endpoint to the result artifact.
- Commander adapter tests verify it can inspect missions, create finance-only missions and assign bounded specialist tasks.
- UX adapter tests verify both the not-configured state and privacy-safe injected reader path.
- The full Render preview build must pass typecheck, complete tests, Vite build and built-server smoke.
- A real local Ollama run on the user's device is still required before claiming that any agent has actually reasoned or executed against a real installed model.
