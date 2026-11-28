# Stage 1C — Final benchmark results and implementation provenance

**Protocol:** `stage1c-og-v1`  
**Status:** 450/450 registered slices verified; 0 remaining; 0 artifact-integrity failures.

## Final run accounting

| Stage | Slices | Verified | Remaining |
|---|---:|---:|---:|
| Initial registered runs (seeds 1–30) | 240 | 240 | 0 |
| Conditional expansion (seeds 31–60 for eligible tracks) | 210 | 210 | 0 |
| **Total** | **450** | **450** | **0** |

The original checkpoint retains 23 failed-attempt records. These historical attempts are not counted as completed slices. All 11 affected unique `OG-PRODUCT-OSCILLATION` initial keys were subsequently recovered and completed with the committee-selection correction; no new failure occurred in those 11 reruns or the 210 expansion slices. Final verification reports 450 completed solver/evaluator pairs and no integrity failures.

## Root cause and correction

The fixed 96-expression candidate pool yielded dozens of distinct, finite fitted hypotheses on the affected cases (typically 60–66 candidates). The strict two-objective Pareto front—training MSE and AST complexity—could legitimately collapse to one point, often a fitted constant of complexity 1. The original code incorrectly treated a one-member Pareto front as proof that the SQLite archive could not supply a two-member committee.

The correction preserves the strict Pareto front unchanged for reporting. Only when that front has one member, committee diversity selection uses the complete finite, canonical-deduplicated and deterministically ranked set of fitted candidates already retained in that same SQLite archive. It does not generate or fabricate candidates, alter the loss-tolerance ladder, increase the six-member cap, or relax the two-member committee requirement. The solver still fails closed if the full archive has fewer than two usable candidates. The same rule and explicit provenance are applied in the frozen matched-random control replay and checked by the evaluator.

Across the 11 recovered initial keys, the full-archive fallback was used 23 times in active refits and 20 times in random-control refits.

## Source provenance

This completion is explicitly mixed-source:

- **229 initial slices** were completed and SHA-256 verified under original solver commit `9232e8f089b895aa257616e89e4e75e49b9b5755`; those completed paths did not need the fallback.
- **11 recovered initial slices** were rerun in an isolated local fix worktree. At execution time, the source was uncommitted; the retry manifest SHA-256 is `0f58c5f961f324dbf24626609d6c5a2bd47c78d0cb50ce2a49c3394d5f9078cd`.
- **All 210 conditional expansion slices** were executed from that same isolated fix worktree. Exact executable-source SHA-256 values are recorded in `expansion_sweep/sweep_manifest.json` in the audit bundle.
- The corrected source files included in the review branch are byte-for-byte matched against the execution-critical SHA-256 values in the expansion manifest. Committing them afterwards preserves the execution provenance; it does not retroactively turn the mixed-source benchmark into a single-commit run.

The protocol document version used by the corrected reruns and expansion is retained byte-for-byte; its SHA-256 is part of the expansion manifest. The appended engineering erratum records the one-member-front correction without changing any preregistered target, seed, metric, tie, bootstrap, or expansion rule. This final-results document records the completed outcomes separately.

## Preregistered track results

The primary quantity is `MSE_random - MSE_active`; positive values favour active selection. Seven tracks had initial 30-seed intervals that included zero, so the preregistered rule expanded those tracks to seeds 31–60. `OG-HARMONIC-MIXTURE`, noise 0.00, had an initial interval excluding zero and remained at 30 seeds.

| Target / noise | Seeds | Active wins | Random wins | Ties | Mean Δ MSE | Paired 95% bootstrap CI |
|---|---:|---:|---:|---:|---:|---:|
| `OG-HARMONIC-MIXTURE` / 0.00 | 30 | 13 | 5 | 12 | 0.014008 | [0.000832, 0.027993] |
| `OG-HARMONIC-MIXTURE` / 0.05 | 60 | 30 | 13 | 17 | -0.028296 | [-0.092755, 0.012918] |
| `OG-MODULATED-TRIG` / 0.00 | 60 | 21 | 6 | 33 | 0.027466 | [-0.091744, 0.163148] |
| `OG-MODULATED-TRIG` / 0.05 | 60 | 16 | 11 | 33 | 0.040841 | [-0.103178, 0.210263] |
| `OG-POLY-TRIG-MIXTURE` / 0.00 | 60 | 12 | 8 | 40 | -0.091240 | [-0.249296, 0.027758] |
| `OG-POLY-TRIG-MIXTURE` / 0.05 | 60 | 12 | 9 | 39 | -0.073715 | [-0.215344, 0.016052] |
| `OG-PRODUCT-OSCILLATION` / 0.00 | 60 | 18 | 8 | 34 | 0.027585 | [-0.519061, 0.483751] |
| `OG-PRODUCT-OSCILLATION` / 0.05 | 60 | 16 | 10 | 34 | -0.117058 | [-0.705846, 0.392853] |

All seven expanded tracks' final 95% intervals include zero. The one result with an interval excluding zero is the noiseless harmonic-mixture track at 30 seeds, with a positive interval. Across all 450 paired outcomes there are 138 active wins, 70 random wins and 242 ties. This pooled count is descriptive only; inferential decisions are per target/noise track.

**Interpretation limit:** this is a synthetic symbolic-regression benchmark with frozen out-of-domain evaluation. It does not establish equity/crypto forecasting ability, trading performance, or a profitable strategy.

## Test evidence and limitation

**Current controlled verification — 2026-11-28:** the exact PR #95 source snapshot at `159d479bc772192f65d30b6b6c59448de943ad8d` was retrieved from GitHub. All 17 execution-critical source/configuration paths matched their Git blob hashes, and the executed source tree is identical to the tree at merge commit `0c4d9000f3e8f7d8ec3afea1b5ec715fd6819eba`.

| Current test group | Result | Duration |
|---|---:|---:|
| Pareto fallback regressions + Stage 1C suite | 19 passed | 6.74 s |
| AST operations, isolation, Stage 1 loop, step generalization and sweep checkpoint | 21 passed | 15.89 s |
| **Current controlled total** | **40 passed across 7 modules; 0 failures** | **22.63 s** |

The 19-test group includes the fifth post-run compatibility-adapter regression. It checks legacy strict-front artifact replay through a temporary normalized copy and rejection of partial/mixed provenance without changing the source artifact or frozen evaluator.

The current 40-test total **does not include** `tests/test_stage1_active_regime.py`. An earlier isolated eight-test pass for that module remains historical evidence only; a later sequential run stalled while executing it. A monolithic pytest invocation also did not complete. No clean all-tests-in-one-process result or full-suite pass is claimed.

Earlier grouped executions recorded 47 observed passes (18 + 6 + 3 + 12 + 8) across separate runs. Those historical counts are retained in `STAGE1C_TEST_VALIDATION.md` and are not a substitute for the current 40-test controlled result or for the excluded module.

Hosted CI is not green: the relevant GitHub Actions attempts failed before recording executable steps or logs, and the current repository CI workflow does not run the Python discovery-engine pytest suite. No successful hosted Python test run is claimed.

The current test verification did not rerun the 450 benchmark slices. The 450/450 benchmark accounting and mixed-source execution provenance above refer to the previously completed and audited sweep, not to this test follow-up.

## Reproducibility and audit bundle

The audit bundle contains the original 229-slice checkpoint and artifacts, the 11 recovered retry artifacts and SQLite archives, all 210 expansion solver/evaluator outputs, per-slice checkpoint records, manifests, source-hash verification, root-cause traces, and final track summaries. Its ZIP integrity check passed. The machine-readable final status recorded 450 verified pairs, 0 integrity failures, and 0 remaining registered runs.

## Post-run status and protocol hash preservation

The current completion status is recorded in [`STAGE1C_POSTRUN_STATUS.md`](STAGE1C_POSTRUN_STATUS.md): 450/450 verified pairs, zero remaining and zero artifact-integrity failures. The pre-registered protocol document and frozen evaluator remain byte-for-byte at their benchmark-pinned versions; their in-progress wording is a historical snapshot and has not been edited after execution, preserving the execution-source provenance.

The original strict-Pareto artifact schema is supported by the separate post-run utility `benchmark_private/evaluate_legacy_stage1c.py`. This adapter validates that every recorded active refit had a strict Pareto front of at least two members, normalizes only a temporary copy for replay, and rejects partial/new provenance. It is not part of the pinned benchmark execution path.
