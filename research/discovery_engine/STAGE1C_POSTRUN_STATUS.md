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

## Validation and remaining release gate

The historical grouped execution record contains 47 observed passing tests across separate groups. No clean monolithic pytest pass is claimed. The additional legacy-adapter regression was added after those grouped runs and remains pending execution on a controlled Python runner.

The automatic GitHub Actions run on the PR head failed before recording executable steps or logs. The repository's current workflow runs Node/TypeScript checks, not the Python Stage 1C test suite. No manual retry was initiated.

PR #95 remains open and unmerged. No changes were made to `main`, PR #93, draft PR #94 or Render production as part of this work.
