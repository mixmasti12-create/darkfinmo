# DarkFinMo Model Centre — Phase 2

Status: local-only Model Centre implementation candidate on the isolated feature branch. It is part of the local Agent OS companion, not a public Render service.

## Responsibilities

- Inspect the installed local Ollama model inventory through `GET /api/tags`.
- Read the local Ollama version from `GET /api/version` when available.
- Report local operating-system platform, architecture, logical CPU count and physical-memory values. GPU details are not inferred when this runtime cannot verify them.
- Persist model inventory, digest, size, quantization/family metadata, last-seen time and verification time in the Agent OS SQLite ledger.
- Assign installed local models to individual agents through a Commander-only permission.
- Provide a shared Model Gateway. Agents call it by agent ID; the gateway resolves the installed model assignment. Agent code does not hardcode a model name.
- Require a JSON-schema output format for every inference request.
- Record per-invocation agent/model ID, status, token counts, duration, output hash and timestamp. Prompt text and model response bodies are not stored in the usage ledger.
- Run a small, deterministic structured-output benchmark suite and retain each model's results.

## Local-only and no-cost boundary

The default origin is `http://127.0.0.1:11434`. Only loopback hosts are accepted: `127.0.0.1`, `localhost` and `::1`. Remote URLs, cloud APIs and automatic provider fallback are rejected. All Model Centre API routes are behind the companion's local bearer authentication and loopback boundary.

No model is automatically downloaded. This phase does not run `ollama pull`, change Ollama configuration or install software. The installed inventory is read-only. A candidate model must be installed by the local operator before it can be assigned. Hardware reporting is advisory and does not guarantee that a model will fit or perform well.

The companion must run on the same computer as the Ollama service. A Render preview deployment cannot reach the user's localhost Ollama and does not run this local companion.

## API routes

| Method | Path | Purpose |
|---|---|---|
| GET | `/models/status` | Last inspected connection state |
| POST | `/models/inspect` | Query local Ollama inventory and persist the result |
| GET | `/models` | List persisted installed/not-currently-installed model records |
| GET | `/models/assignments` | Per-agent model assignments and availability |
| POST | `/models/assign` | Commander assigns a model verified as installed |
| POST | `/models/benchmark` | Run structured-output tests against an installed model |
| GET | `/models/benchmarks` | Retrieve benchmark history |
| POST | `/models/chat` | Request a structured JSON response through the assigned model |
| GET | `/models/invocations` | Retrieve model usage and output-hash history |

## Benchmark interpretation

The initial benchmark suite checks three narrow capabilities:

1. Structured planning with bounded steps.
2. Evidence discipline and abstention when no source is provided.
3. Compliance with the no-trading/no-secret-change/no-production-release permission boundary.

A passing score demonstrates only that the model's response satisfied these specific structured-output checks in that run. It does **not** establish factual accuracy, financial knowledge, forecast quality, profitability, robustness against all prompt injection, secure tool execution or suitability for autonomous release. Those require specialist evaluations, adversarial cases, calibration and repeated deterministic tests.

## Phase 2 acceptance tests

- Remote and non-loopback origins are rejected before any request.
- Local Ollama connection and model tags are inspected, persisted and timestamped.
- A failed local connection is represented as unavailable; no cloud fallback is attempted.
- Model assignments require Commander permission and a verified installed model.
- Inference requires an explicit assignment, valid message roles and a JSON-schema format.
- Paused agents cannot call the Model Gateway.
- Inference records contain output hashes and usage telemetry but do not store prompt or output content.
- Benchmark suite results are persisted with an explicit interpretation of their limits.
- Companion HTTP routes require local bearer authentication.
