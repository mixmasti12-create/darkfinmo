# Stage 1C post-run status

**As of:** 2026-11-28  
**Protocol:** `stage1c-og-v1`  
**Status:** **450/450 verified solver/evaluator pairs; 0 remaining; 0 artifact-integrity failures.**

This is the authoritative post-run status note. It is separate from the pre-registered protocol source so the protocol bytes used by the benchmark remain unchanged.

## Completed run accounting

| Stage | Registered | Verified | Remaining |
|---|---:|---:|---:|
| Initial seeds 1–30 | 240 | 240 | 0 |
| Conditional seeds 31–60 | 210 | 210 | 0 |
| **Total** | **450** | **450** | **0** |

The seven target/noise tracks whose initial 30-seed confidence intervals included zero were expanded under the pre-registered rule. `OG-HARMONIC-MIXTURE` at noise 0.00 did not expand because its initial confidence interval excluded zero.

The checkpoint retains 23 failed-attempt records as historical attempts. They are not missing completed slices. All 11 previously unresolved `OG-PRODUCT-OSCILLATION` initial keys were recovered and verified; no new failures were recorded on those recoveries or the 210 conditional expansion runs.

## Mixed-source execution provenance

This is not a single-commit 450-slice run:

- **229 initial slices** completed under original pinned solver commit `9232e8f089b895aa257616e89e4e75e49b9b5755`.
- **11 recovered initial slices** were rerun end-to-end with the isolated Pareto-committee fallback correction.
- **All 210 expansion slices** ran with that corrected worktree.
- The original 23 failed attempts remain preserved in the audit history.

The corrected source snapshot in PR #95 was previously checked against the run-worktree execution sources (17/17 blob matches). The post-run compatibility adapter in `benchmark_private/evaluate_legacy_stage1c.py` is separate and is not part of the benchmark's pinned execution-source list.

## Results and interpretation

Across all 450 paired outcomes: **138 active wins, 70 random wins and 242 ties**.

Seven expanded tracks have final paired 95% bootstrap confidence intervals that include zero. The only interval excluding zero is the 30-seed noiseless `OG-HARMONIC-MIXTURE` track, with a positive interval `[0.000832, 0.027993]`.

This is a bounded finding on one synthetic out-of-grammar target. It does not establish broad active-learning superiority, financial forecasting skill, or trading capability.

## Protocol and hash preservation

`STAGE1C_OUT_OF_GRAMMAR_PROTOCOL.md` is an execution-pinned source. Its in-progress status banner and prospective wording in the engineering erratum are retained byte-for-byte as the historical protocol snapshot used for the run; changing that file after execution would change a pinned source hash. This post-run note supersedes those progress statements as the current completion status without modifying the pre-registration or its hash.

The frozen `benchmark_private/evaluate_stage1c_suite.py` is likewise retained byte-for-byte at the benchmark-pinned version. Original artifacts use the pre-fallback strict-Pareto metadata shape. They can be replayed using the separate post-run adapter `benchmark_private/evaluate_legacy_stage1c.py`, which accepts only artifacts whose archive and every active refit prove a strict Pareto front with at least two members. It rejects partial or mixed provenance. The adapter creates a temporary normalized copy and does not alter the input artifact or the pinned evaluator.

## Validation and release boundary (updated 2026-11-28)

A later controlled Python/container execution used the exact PR #95 source snapshot, with the 17 execution-critical source files matched to their Git blob hashes. The PR head tree is identical to the tree at the merge commit:

- Focused fallback regressions plus the adjacent Stage 1C suite: **19 passed**. This includes the fifth regression for legacy strict-front artifact replay and rejection of partial/mixed provenance.
- Adjacent AST, isolation, Stage 1 loop, step-generalization and sweep-checkpoint modules: **21 passed**.
- Current controlled total: **40 passed across 7 test modules, 0 failures**.

This is grouped local runner evidence, not a clean all-tests-in-one-process pass. The active-regime test module is not included in the current 40-test total; an earlier isolated 8-test pass was recorded historically, but a later sequential run stalled in that module. No full-suite success is claimed.

The automatic GitHub Actions run associated with the PR head failed before recording executable steps or logs. The current feature-branch head has no reported combined status checks or associated workflow runs. This is **not a green hosted CI result**. The current `.github/workflows/ci.yml` only sets up Node.js and runs npm typecheck, tests, build and built-server smoke checks; it has no Python discovery-engine test job. No manual Actions retry was initiated.

### Git repository state

- PR #95, `Fix degenerate Pareto-front committee fallback in Stage 1C`, is **closed and merged** into `feat/stage1c-preregistered-benchmark` at merge commit `0c4d9000f3e8f7d8ec3afea1b5ec715fd6819eba`.
- The Stage 1C branch has since advanced beyond the PR #95 merge commit through documentation-only audit commits. The branch pointer is authoritative for its current head; avoid treating the PR #95 merge commit as the branch tip. With this status-note commit included, the branch comparison is 171 commits ahead of `main` and 0 behind. Its 35-file delta from `main` remains confined to `research/discovery_engine/`.
- `main` remains at `cb96000126ac0ce238b3cbc3397a07d4d886974d`. PR #95 did **not** merge to `main`.
- The Stage 1C branch is stacked on the earlier `feat/discovery-engine-stage0-1` line (PR #94's branch). With this status-note commit included, the Stage 1C branch is 98 commits ahead of PR #94's head (`6a47911250c0e5c39f388f8278acd48d3b4af802`), with 17 changed files in that incremental comparison. PR #94 remains open and in draft. Therefore, merging the complete Stage 1C branch to `main` would also promote the PR #94 discovery-engine line; it must not be treated as a Stage 1C-only change. Either PR #94 must first pass its own review/release gate, or Stage 1C must be extracted onto a clean `main`-based branch before independent promotion. PR #93's Stock Picker / historical-data branch is independent, 69 commits ahead of `main` with 24 changed files; it is not included in the Stage 1C research-package delta.
- No production promotion or Render deployment was triggered by PR #95. No secrets, workers, market integrations, or trading behavior were changed.

The 450-slice benchmark accounting above is the previously completed and audited result. This documentation update does not rerun those 450 slices, change the pre-registration, or convert synthetic benchmark outcomes into evidence of financial forecasting or trading performance.
