# DarkFinMo Agent OS — Phase 1 Foundation

Status: implementation candidate on the isolated feature branch. This is the operating-system foundation, not the completed five-agent reasoning runtime.

## What this phase provides

- Five fixed specialist identities: Commander, Data Scout, Quant Strategist, Risk Auditor and UX Intelligence.
- Role-specific permissions; a specialist cannot grant itself permissions.
- A persistent SQLite ledger configured for WAL, foreign keys and a busy timeout.
- Finance-only missions and a durable task queue with assignment checks and bounded leases.
- Structured agent-to-agent messages.
- Private per-agent memory namespaces.
- Evidence facts with a restricted finance/first-party-telemetry domain list, source location, UTC retrieval time, TTL and SHA-256 content fingerprint.
- Recurring interval schedules that create bounded missions and queued tasks.
- A trace ledger containing action summaries, tool/evidence IDs and state changes. It does not store raw private model reasoning.
- A loopback-only companion API protected by a bearer token.

## Important phase boundary

The five agents are registered operating identities in this phase. The LLM-powered independent reasoning loop, model assignments, specialist skills, execution runner, model benchmarks, Round Table debate and website UI are later phases. No agent is described as reasoning autonomously until its own runtime is implemented and tested.

The companion does not execute generated code, arbitrary shell commands, trades, production website changes or paid API calls. It does not scrape private or restricted sources. It supports first-party website telemetry only under a separately permitted data policy.

## Run the local companion

Requirements: Node.js 22.12 or later.

```bash
npm ci
npm run agent-os:start
```

On first start the companion creates `~/.darkfinmo/agent-os.sqlite` (override with `DARKFINMO_AGENT_OS_DB_PATH`), enables SQLite WAL, binds only to `127.0.0.1:4317`, and prints a generated local bearer token once to the terminal. Keep that token private. Do not paste it into tickets, browser-visible URLs or source control.

Optional environment variables:

- `DARKFINMO_AGENT_OS_PORT`: loopback service port; default `4317`.
- `DARKFINMO_AGENT_OS_DB_PATH`: SQLite file path.
- `DARKFINMO_AGENT_OS_TOKEN`: user-supplied local bearer token; must be at least 32 characters. When omitted, a random token is generated for that process.

The website has not yet been connected to this companion. That integration belongs to the Mission Control phase. The companion is not a Render background worker; it runs only while the local computer and process are running. Scheduled triggers are persisted and checked by the companion process; missed schedules are not promised to run while the machine is off.

## API

All operational endpoints require `Authorization: Bearer <local-token>` and accept JSON for writes. The health endpoint is local-only and does not require the token.

| Method | Path | Purpose |
|---|---|---|
| GET | `/health` | Companion health and SQLite mode |
| GET | `/snapshot` | Agent registry and ledger counts |
| GET | `/agents` | Five specialist profiles and permissions |
| GET / POST | `/missions` | List or create a finance-only mission |
| POST | `/missions/:missionId/tasks` | Queue bounded work for one specialist |
| POST | `/tasks/claim` | Assigned agent claims its next queued task |
| POST | `/tasks/:taskId/complete` | Store result artifact and hash |
| POST | `/tasks/:taskId/fail` | Record a failed task |
| POST | `/tasks/:taskId/verify` | Independent Risk Auditor verification or veto |
| GET / POST | `/evidence` | List or record finance-domain evidence |
| GET / POST | `/messages` | Read or send structured agent messages |
| POST | `/messages/status` | Recipient acknowledges a message |
| GET / POST | `/memory` | Read or write one agent's private memory |
| GET / POST | `/schedules` | Inspect or create recurring mission triggers |
| POST | `/schedules/tick` | Run a due-schedule check immediately |
| GET | `/trace` | Inspect timestamped action summaries |
| GET | `/artifacts?missionId=...` | Retrieve task output artifacts |

The companion rejects non-loopback hosts/clients and remote browser origins. CORS is not enabled. Mission scope cannot be widened beyond finance-only and first-party website operations. A critical Risk Auditor veto remains open in this phase; there is no API to dismiss it automatically.

## Completion semantics

- `COMPLETED`: the assigned agent has produced an output artifact.
- `VERIFIED`: the independent Risk Auditor has passed the completed output.
- `APPLIED`: reserved for a separately authorized downstream release. Phase 1 does not apply website or production changes.

## Verification

The Phase 1 test suite covers SQLite persistence, permissions, task ownership, output hashes, independent vetoes, evidence provenance/freshness, message recipient controls, private memory separation, recurring schedule triggers, trace records and loopback API authentication. The Render preview build is the deployment verification path; the companion itself is intended to run locally and is not started on Render.
