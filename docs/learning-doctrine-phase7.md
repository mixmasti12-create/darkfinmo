# DarkFinMo Learning & Doctrine — Phase 7

Status: nightly post-mortem review and evidence-linked doctrine candidate workflow implementation candidate on the feature branch. This is operational memory refinement, not neural-network weight training.

## What the nightly review inspects

When the local companion's opt-in worker is enabled, the learning engine checks whether a 24-hour review is due. A review inspects a bounded recent window of:

- Mission/task completion, failure, blocked and verification states.
- Agent run attempts, expired/recovered leases and bounded execution traces.
- Finance evidence timestamps, TTL freshness and source provenance.
- Deterministic quant calculation IDs and input/result hashes.
- Model structured-output benchmark results.
- Already approved and still-pending doctrine rules, to avoid duplicates.

The engine does not read private customer messages or invent support counts, route performance, LCP/INP, market performance or forecast quality where records are absent.

## Review flow

1. Commander receives a bounded operations summary and may propose up to three narrow doctrine candidates.
2. Each candidate must reference 1–8 existing fact, calculation, task, run or trace records.
3. The local core validates every reference. Evidence facts must be fresh and calculation hashes must match. Unknown references are rejected before storage.
4. Risk Auditor independently reviews each candidate for source quality, factual support, scope, safety and permission boundaries.
5. Candidate rule, source references, risk review and rule hash are persisted as an inactive `candidate`.
6. Commander reviews the candidate list in Mission Control and explicitly approves or rejects each rule.
7. Before activation, the core rechecks source freshness and calculation hashes. A passing approved rule is written as a `validated_rule` in the selected agent(s)' private memory namespace.
8. The existing Agent Runtime includes recent private memory on subsequent tasks, so approved doctrine becomes operational context without changing model weights.

## Cadence and retry

- Normal cadence: once every 24 hours.
- A blocked or failed review is retried after a one-hour cooldown.
- At most three doctrine candidates are proposed per review.
- The learning pass can run as part of an enabled local worker tick, or be started manually from Mission Control.
- The local worker is disabled by default. The device and companion must remain running for automatic checks to occur.

## Governance

- Only Commander can create a learning review record and approve or reject a doctrine candidate.
- Only Risk Auditor model output can set a passing risk status in the learning engine workflow.
- Stale evidence, missing records or hash mismatches force `needs_review`.
- A rule cannot be activated unless the Risk Auditor passed it and all source records remain valid at approval time.
- Rejected or pending candidates do not enter agent memory.
- Doctrine cannot change tool permissions, install software, access accounts, alter secrets, place trades, modify model weights, create a third Round Table round or deploy production.
- Approved rules are private memory records for the specified specialist agents. They do not become global policies unless explicitly scoped and individually approved.

## API

All endpoints require the local bearer token and loopback/browser origin protections.

| Method | Path | Purpose |
|---|---|---|
| GET | `/learning/status` | 24-hour cadence, latest review, pending and approved counts |
| GET | `/learning/reviews` | Review history, including blocked/failed attempts |
| GET | `/learning/rules?status=candidate` | Candidate doctrine queue |
| POST | `/learning/run` | Run one manual Commander/Risk Auditor post-mortem |
| POST | `/learning/rules/:id/approve` | Commander approves after risk/source revalidation |
| POST | `/learning/rules/:id/reject` | Commander rejects a candidate |

## Learning claims and limitations

A successful review shows only that the two assigned local models produced structured outputs accepted by the current schema and source-reference gates. It does not prove the proposed lesson is universally true, increase model weights, improve financial forecasting accuracy, establish profitability or demonstrate customer-experience improvements. Those outcomes need separate repeatable evaluations.

The engine is a local scheduled review when the opt-in worker is enabled; it is not a cloud 24/7 process. It uses only the current SQLite evidence/run/benchmark ledger and locally assigned Ollama models.
