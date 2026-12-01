# DarkFinMo Agent OS — Phase 7 (Manual Evidence-linked Learning & Doctrine)

Status: implemented, tested and deployed to the isolated preview. Doctrine remains inactive until independent Risk Auditor review and explicit Commander approval.

Status: implemented as a user-triggered browser workflow. It does not run nightly and does not train model weights.

## Review window

Commander can start a post-mortem for one selected finance mission. The bounded input includes completed task outcomes, run summaries, trace events, source evidence freshness, deterministic calculation hashes, Risk Auditor verifications, artifacts and open critical vetoes. It does not read another mission's private memory or unrelated browser storage.

Commander may propose zero to three reusable process rules. Each candidate must target one or more specialist agents and cite one to eight source records belonging to the selected mission. Allowed source types are evidence, calculation, completed task, completed run and trace event.

## Independent review

Risk Auditor reviews each candidate separately and can mark it as passed or requiring review. The browser core rechecks source identity, mission membership, evidence freshness, calculation hashes and deterministic recalculation before storing the candidate. Unsupported, stale or invalid references fail closed.

A Risk Auditor-passed candidate remains inactive in the doctrine ledger. Commander must explicitly approve or reject it. Approval recomputes the rule hash, refreshes evidence, rechecks calculations and checks for open critical vetoes. Only then is the rule copied into the selected specialists' private memory namespaces.

## Learning boundary

Doctrine approval changes a private written rule/memory record only. It does not update neural-network weights, change model assignments, elevate permissions, install tools, schedule work or activate background execution. The model can suggest patterns; source references and deterministic checks constrain them, and a human decision remains required.

No accuracy, investment performance or profitability claim follows from a saved doctrine rule.
