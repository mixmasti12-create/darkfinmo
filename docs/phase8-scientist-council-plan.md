# Phase 8 — Scientist Council and Evidence Audit (Data Science Council)

> This document describes the deterministic Scientist Lab council for general data-science reports. It is distinct from the five-role finance-only Agent OS Round Table and from Agent OS Phase 8 model commissioning. See [Agent OS Phase 5](./mission-control-phase5.md) and [Agent OS Phase 8](./local-model-commissioning-phase8.md).

Date: 2026-11-11  
Branch: feat/phase8-scientist-council  
Base: feat/phase7b-model-registry @ a6e70dd6

## Research basis

- NIST AI RMF Generative AI Profile (AI 600-1) recommends context-sensitive governance, documentation, risk management and human oversight for generative systems: https://doi.org/10.6028/NIST.AI.600-1
- OWASP's current 2025 LLM Top 10 identifies prompt injection, improper output handling, misinformation, supply-chain weaknesses and excessive agency as key application risks: https://genai.owasp.org/llm-top-10/
- OWASP describes excessive agency as the combination of excessive functionality, permissions and autonomy; model-generated actions must therefore be constrained by application code, not merely by a system prompt: https://genai.owasp.org/download/43299/
- The National Academies' reproducibility guidance asks authors to disclose methods, analytical decisions, exploratory/confirmatory status, constraints on generality and uncertainty: https://www.ncbi.nlm.nih.gov/books/NBK547525/

## Design decision

A small on-device language model must not be treated as an autonomous scientist or an evidence verifier. Phase 8 implements a deterministic local council around DarkFinMo's measured Data Studio and ML Workbench results. All agents are bounded application functions, not independent LLM instances.

## Council roles

1. Research Planner — turns the stated question into a bounded review scope and ordered checklist.
2. Data Quality Auditor — reviews missing cells, duplicates, mixed/constant columns and IQR flags without changing rows.
3. Statistician — reviews finite correlations, pair counts and multiple-comparison limitations; does not invent p-values or causal claims.
4. ML Evaluator — reviews recorded holdout metrics against baselines and checks forecast split design.
5. Reproducibility Auditor — separates available file/run metadata from the additional provenance required for full reproduction.
6. Skeptical Evidence Reviewer — checks that all observation/hypothesis evidence IDs resolve and blocks broken references.

## Trust and privacy boundaries

- Runs locally from aggregate analysis/profile and experiment-session records only; raw CSV rows are not exported into agent inputs.
- No network, browser automation, file system, shell, credential, database write or trading tools are available to council roles.
- Agent output is typed data produced by deterministic code, not free-form model output.
- Evidence-reference integrity means traceability only; it is not proof that a source or measurement is true.
- A review-ready state is not scientific validation, independent replication, medical advice or investment advice.
- The optional local model remains separately gated and may later draft non-authoritative text, but it cannot override evidence checks or call tools.

## Audit status rules

- blocked: a critical review gate failed, such as a non-chronological forecasting split or a broken evidence reference.
- insufficient-evidence: no usable evidence entries and no experiment runs exist.
- needs-review: warnings exist, including missing research scope, quality flags, small samples or missing experiments.
- review-ready: references pass and no review warnings remain. This label is not a certification.

## Test strategy

- Unit-test every role with small deterministic fixtures.
- Exercise low-sample correlation, multiple comparisons, baseline comparisons, short holdouts and non-chronological forecast splits.
- Ensure report evidence references are checked against a real evidence register.
- Browser-test the trace and JSON audit export, plus responsive/accessibility checks.
- Keep all previous local data/ML/report/browser checks passing.

## Next gates

- Compare each deterministic council role to expert-curated test cases and evaluate false positives/false negatives.
- Add versioned experiment bundles with data fingerprints and code/runtime provenance.
- Only after model artifact manifests are independently verified should an optional local model be permitted to draft structured research plans. Model drafts must remain untrusted and never create evidence.
- Do not merge to main or deploy Render until Phase 6, Phase 7 and Phase 7B are reviewed in sequence.
