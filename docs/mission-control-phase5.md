# DarkFinMo Mission Control — Phase 5

Status: React dashboard and local companion browser integration implementation candidate on the feature branch. The preview build is the next validation gate. This page is not a demonstration dataset: it renders only records returned by the authenticated local Agent OS companion.

## Page and sections

Mission Control is a first-class Workspace navigation item with five live sections plus a local worker control panel:

- Mission Control — local companion connection, ledger summary, create finance-only missions, assign tasks and inspect mission tasks.
- Agents — Commander and four specialists, their current runtime status, model assignment, task counts, latest runs and explicit Run next task action.
- Model Centre — inspect local Ollama, view installed model metadata, assign a model to any agent and run the local structured-output benchmark.
- Round Table — select a mission, choose source facts and deterministic calculation IDs, submit a proposal and inspect the two-round decision/history.
- Execution Ledger — per-run history, trace summaries and stored result artifacts.
- Learning & Doctrine — 24-hour post-mortem cadence, evidence-linked inactive rule candidates, Risk Auditor findings and Commander approve/reject controls.
- Local scheduled worker — disabled by default; Commander can set a 1–60 minute interval and a 1–5 task budget, then explicitly enable or disable automatic local execution or request a one-off tick.

The page uses the existing DarkFinMo navigation and theme variables.

## Local companion connection

Default URL: `http://127.0.0.1:4317`.

The user must run the companion locally from the source folder:

```bash
npm ci
npm run agent-os:start
```

The companion prints a local bearer token once at startup. The user pastes the token into Mission Control. The frontend keeps the token in React memory only; it is not written to localStorage, sessionStorage, a URL or the database. Refreshing the page requires entering it again.

The page checks `GET /health` then loads authenticated snapshot, agent, mission, model, assignment, run and trace endpoints. Failure is shown as an offline/error state; the page does not display fabricated agent status.

## Browser-to-loopback security

The local companion still binds only to `127.0.0.1`, `localhost` or `::1` and rejects remote clients. Browser CORS origins are matched against an exact allowlist:

- `https://darkfinmo-preview.onrender.com`
- `https://darkfinmo-production.onrender.com`
- `http://localhost:5173`
- `http://127.0.0.1:5173`

The allowlist can be replaced with a comma-separated `DARKFINMO_AGENT_OS_ALLOWED_ORIGINS` value or an injected `allowedOrigins` array. The service answers authenticated GET/POST JSON preflights and the Private Network Access preflight header. It does not use wildcard CORS. A bearer token is still required for operational API calls.

## Runtime limitations

- The companion and Ollama must run on the same device as the browser that opens the site. A browser on a phone cannot use another computer's `127.0.0.1` address.
- The companion is a local process; it is not started by Render and does not become a cloud worker when the website is deployed. Its optional scheduled runner is disabled by default and must be explicitly enabled in Mission Control.
- A user-triggered Run next task executes one bounded task. Mission Control does not silently start runs, trade or deploy production.
- A recurring schedule can enqueue tasks, but the current dashboard does not make the companion an always-on agent runner.
- Market/financial facts, deterministic calculations and model assignments are displayed only from stored records.
- The Model Centre does not download models. The user installs Ollama models independently.
- The five agents may reuse one installed local model; identities, permissions, task memory and trace history remain separate.
- Round Table staging approval does not deploy website changes.

## Verification targets

- TypeScript typecheck and production Vite build pass.
- Mission Control mount exists in the page shell and navigation.
- Local companion CORS tests verify the exact allowlist, private-network preflight and unauthorized origin rejection.
- UI reads current snapshot/missions/models/tasks/traces and reports offline on failed connection.
- Agent run, model inspection/assignment/benchmark, mission creation/task assignment and Round Table endpoints are wired to the authenticated local API.
- Render preview is deployed separately; production remains untouched.
