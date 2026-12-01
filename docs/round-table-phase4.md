# DarkFinMo Round Table — Phase 4

Status: bounded two-round adversarial review engine and local companion API implementation candidate on the isolated feature branch. It is not a production release authority.

## Participants

The Commander is the coordinator and final decision judge. Four independently assigned specialist models review each proposal:

- Data Scout — source eligibility, provenance, publication/retrieval time and freshness.
- Quant Strategist — formulas, assumptions, units and deterministic calculation references; also revises the proposal after Round 1.
- Risk Auditor — independent mathematical, data, compliance, source-rights and release-risk challenge.
- UX Intelligence — user clarity, accessibility, privacy and performance. It must not invent telemetry or customer counts.

All five roles must be active and have an installed local Ollama model assignment before a debate begins. No cloud fallback is available.

## Bounded flow

1. Validate the finance-only mission, proposal size, evidence IDs, calculation IDs, source freshness and calculation input/result hashes.
2. Round 1: all four specialists independently review the same proposal version.
3. Quant Strategist receives the valid Round 1 objections and the bounded source/calculation context, then produces a revised proposal and an explicit list of attempted resolutions.
4. Round 2: all four specialists independently review the revised version.
5. Commander evaluates the transcript and recommends approve for staging, reject or human review.
6. The engine applies deterministic gates and records the proposal hash, two-round transcript, objections, revisions and final decision in SQLite.

There is no Round 3. The maximum is two debate rounds and one Quant revision between them.

## Evidence and objection rules

- Data, math, risk, compliance, performance and general factual objections require a recorded fact ID or calculation ID. A proposal quote alone does not support a factual claim.
- UX wording/design objections may quote an exact excerpt from the proposal. Performance or user-behaviour metrics still require recorded evidence.
- Unknown IDs, stale evidence and calculation records with invalid input/result hashes are unsupported.
- Public search leads are not treated as verified facts merely because they have a fact ID. Their evidence status remains visible to reviewers.
- Unsupported objections remain in the transcript but do not independently become evidence-backed vetoes.
- A proposal without at least one valid source fact or deterministic calculation cannot be approved for staging.
- A high/critical Round 1 objection must be explicitly addressed by Quant; otherwise the result is human review.
- Every specialist response contains a structured `vetoFlags` array; only Risk Auditor may populate it, and all other specialists must return an empty array.
- A supported critical Risk Auditor `vetoFlag` is non-overridable in either round, even if Quant claims it is resolved and Commander requests approval.
- Any high/critical Round 2 objection blocks staging approval.
- An existing open critical veto in the mission blocks approval.
- Commander references to objection IDs absent from the transcript block approval.

## API

All routes are local companion routes. They require loopback access and the local bearer token.

| Method | Path | Purpose |
|---|---|---|
| GET | `/round-table/status` | Participant list, hard round limit and staging-only scope |
| POST | `/round-table/debate` | Run a bounded debate for a mission and proposal |
| GET | `/round-table?missionId=...` | Retrieve recorded debate transcript and decision history |

Example request body:

```json
{
  "missionId": "mis_example",
  "proposal": {
    "title": "Loan calculator improvement",
    "content": "Explain the assumptions used in the monthly payment scenario.",
    "factIds": ["fin_example"],
    "calcIds": ["calc_example"]
  }
}
```

## Decision semantics

- `approved_for_staging`: the proposal passed the encoded two-round gates. This does not merge a PR, change a website, publish content or deploy production.
- `rejected`: Commander rejects the proposal.
- `needs_human_review`: a hard gate, critical veto, high-severity unresolved objection, missing provenance or invalid decision reference blocks approval.

The decision is stored with `approvalScope: staging_only` only when all gates pass.

## Limitations and verification

- Reviews are model-generated structured outputs; schema validation does not make the model factually correct.
- Review references are validated against the mission ledger, but the engine does not itself decide whether a linked official publication proves every interpretation of the claim.
- The Risk Auditor independently recomputes supported deterministic operations stored in the quant ledger; it does not prove future market performance or profitability.
- The current deterministic calculator is bounded JavaScript number arithmetic with rounding, not Python Decimal/NumPy/Pandas. This is an explicit technical debt item for the exact-money calculation phase.
- The engine is invoked explicitly through the local companion. It is not an always-on scheduled debate worker.
- Passing the Round Table is staging authorization only; a separate tested staging package and human release gate are still required.
