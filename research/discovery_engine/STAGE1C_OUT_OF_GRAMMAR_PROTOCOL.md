# Stage 1C — Pre-registered out-of-grammar benchmark protocol

**Protocol ID:** `stage1c-og-v1`  
**Status:** Complete: 240/240 initial slices and 210/210 conditional expansion slices verified (450/450 total), with zero remaining runs and zero artifact-integrity failures. This is an explicitly mixed-source result; see the engineering erratum and final-results report for provenance.  
**Scope:** isolated synthetic symbolic-discovery research. This suite does not change the legacy Stage 1C regime-boundary task (`1C`) or discontinuity diagnostic (`1C-step`).

## 1. Registered target IDs and exact functions

The private oracle/evaluator registry contains exactly four new target IDs:

| Target ID | Family | Frozen target function |
|---|---|---|
| `OG-HARMONIC-MIXTURE` | harmonic mixture | `sin(x) + 0.25*sin(3*x) + 0.03*tanh(2.5*x)` |
| `OG-MODULATED-TRIG` | amplitude modulation | `(1 + 0.20*tanh(0.7*x))*sin(1.40*x)` |
| `OG-PRODUCT-OSCILLATION` | product oscillation | `sin(x)*atan(1.70*x) + 0.10*cos(0.30*x)` |
| `OG-POLY-TRIG-MIXTURE` | polynomial/trigonometric mixture | `0.15*x**2 + sin(1.30*x) + 0.04*tanh(2*x)` |

Every target requires either `tanh` or `atan`, neither of which is an operator in the solver's AST grammar. This makes the targets genuinely out-of-grammar while keeping them smooth and numerically stable on the registered domain. Rational division and exponential terms remain excluded because protected division and clipped exponential are still outside evaluator-safe archive canonicalization. The exact functions are fixed test fixtures and may not be replaced after results are observed.

The harmonic-mixture target retains the previously explored two-frequency structure, with a small fixed `tanh` component to ensure that the full target is not exactly representable by the solver grammar. Earlier exploratory harmonic-mixture results are not official results for this new target.

## 2. Fixed query and evaluation domains

- Initial design: 8 evenly spaced observations on `[-1, 1]`.
- Total observations per policy: 23 (8 initial + 15 sequential queries).
- Candidate query domain: `[-3, 3]`, represented by exactly 1,201 equally spaced candidates.
- Minimum query separation: 0.12 from every previous observation.
- Frozen OOD scoring: 40 equally spaced points on each of `[-5, -3.2]` and `[3.2, 5]`, 80 total.
- The OOD intervals do not intersect the candidate or initial-observation domains. Frozen truth and OOD responses are available only to the evaluator after the active solver exits.
- Candidate pool: 96 run-seeded AST candidates, all refitted initially and after each observation. Initial and subsequent fit rounds remain 8 and 3, respectively, matching the v0.4 Stage 1B closed-loop procedure.

Legacy task IDs `1C` and `1C-step` remain unchanged. All new artifacts and reports use the four `OG-...` IDs. The active solver imports only `stage1c_config.py`, which contains target IDs and the training/query settings needed to run. It does not contain target formulae, family descriptions, frozen OOD interval coordinates, seed-expansion policy, tie thresholds or bootstrap settings. Those details live in `stage1c_registry.py`, imported only by the private oracle and frozen evaluator. The oracle runs in a separate subprocess, and the evaluator verifies every active observation against the registered target and deterministic seeded noise stream after the solver exits.

## 3. Noise tracks and fixed seed schedule

Each target is evaluated independently in two tracks: noiseless (`sigma=0.00`) and noisy (`sigma=0.05`). The initial run uses seeds 1–30 for every target/noise pair. The private oracle noise stream is seeded by the run seed; the evaluator replays the same query-ordinal Gaussian stream for the random control after reusing the exact eight initial observations from the active artifact.

**Pre-declared expansion rule:** after all 30 paired seeds for a target/noise track are complete, compute a two-sided 95% paired percentile-bootstrap interval for the mean `MSE_random - MSE_active`. If and only if that interval contains zero (lower <= 0 <= upper), expand that track with seeds 31–60. No target, noise level, formula, budget, fit-round, threshold, seed or OOD point may be changed in response to interim scores. Apply expansion independently per target/noise track, never based on a pooled interval.

## 4. Active policy and compute-budgeted random control

Both policies use the same eight initial observations, 96-candidate run-seeded pool, fitting/refitting procedure, 15-query budget, 1,201-location query grid, spacing constraint and frozen evaluator.

- **Active:** after each observation, refit the fixed pool and rebuild the SQLite Pareto archive/committee; choose the admissible grid point with maximum committee prediction variance.
- **Compute-budgeted random:** refit its own copy of the same fixed pool after each random observation; calculate committee disagreement over the complete same 1,201-location candidate grid; then choose uniformly from admissible locations without using the calculated scores.

Both policies therefore perform a full-grid acquisition pass at every query; the random control does not use a cheap one-point scoring shortcut. Report per-step committee sizes, committee-prediction evaluation counts and wall-clock. The 1,201 candidate-location budget is strictly matched. Because the different query trajectories can produce committees of different sizes, committee-member prediction counts and wall-clock are reported separately rather than described as identical.

The random control uses a deterministic query RNG derived from the run seed. Its Gaussian noise draws align by query ordinal with the active oracle stream, while its initial observations are shared exactly.

## 5. Model selection, outcomes and uncertainty

- Select the final active and random committee members by **training MSE only**, then complexity and canonical expression as deterministic tie-breaks. OOD values are used only after selection.
- Primary metric: paired OOD MSE. Also report normalized MSE, paired per-seed improvements, win/loss/tie counts, bootstrap interval and acquisition-compute accounting.
- Define improvement as `Delta = MSE_random - MSE_active`; positive values favour active.
- A pair is a **tie** when `abs(Delta) <= max(1e-8, 0.01*max(MSE_active, MSE_random))`. A value above the positive threshold is an active win; below the negative threshold is a random win. This is the only tie rule for every target and noise track.
- Use 10,000 paired percentile-bootstrap resamples over per-seed Delta, 95% two-sided confidence and bootstrap RNG seed 20261128.
- Report every target/noise track separately. Pooled values are secondary and must not conceal family-specific failures.

A confidence interval crossing zero triggers only the pre-declared seed expansion. It does not trigger target/formula or hyperparameter changes. Null and mixed results remain valid findings. Disagreement magnitude alone is not evidence of predictive superiority.

## 6. Execution and release gates

1. Run the package pytest suite, including the registry, control, tie and expansion tests.
2. Verify the exact source snapshot and tests before starting benchmark slices.
3. Run 30-seed tracks in small resumable chunks using the Stage 1C sweep harness and SHA-256 artifact/evaluation checkpoints. The sweep manifest strictly pins SHA-256 hashes for the protocol, public config, private registry, oracle, solver entrypoint, evaluator, sweep harness, core algorithm modules, artifact schema and dependency manifest. A resume is rejected if any of these execution-critical sources differs. The Stage 1C pytest file is recorded separately as validation provenance: a test-only assertion or documentation cleanup does not invalidate existing benchmark artifacts, but changed tests must be rerun before claiming the updated validation suite passed. Use `--verify-only --resume` to check the manifest, source pins and checkpoint hashes without launching another slice. The harness expands only tracks whose initial paired interval includes zero.
4. Publish per-seed solver artifacts, frozen-evaluator outputs, failed attempts, integrity results and final per-track summaries.
5. Keep the suite isolated. No Scientist Lab integration, merge to `main`, PR #93 changes, Render production changes, workers, secrets, live market feeds or trades are permitted in this experiment.

This synthetic benchmark establishes no real-world scientific, forecasting or financial predictive capability.


## 7. Engineering erratum — degenerate Pareto-front committee retention (2026-11-28)

The initial sweep exposed a solver/evaluator error condition, not an absence of fitted hypotheses. For some `OG-PRODUCT-OSCILLATION` refits, the strict two-objective SQLite Pareto front contained exactly one point: a low-complexity constant model dominated other hypotheses on training MSE and AST complexity. The archive nevertheless retained dozens of distinct, finite, fitted candidates. The original implementation incorrectly treated a one-point Pareto front as proof that a two-member committee could not be formed. The same refit helper is used for both the active trajectory and the evaluator's matched-random replay, so the condition could block either path.

The correction is narrowly scoped to committee selection when `len(strict_pareto_front) == 1`:

1. Keep the strict Pareto front unchanged and continue reporting it as `pareto_hypotheses` / `pareto_front_size`.
2. Use the complete, deterministically ranked, canonical-deduplicated, finite fitted hypotheses already retained in the same SQLite run archive as the committee diversity pool. No candidates are generated, seeded, or fabricated by this fallback.
3. Apply the existing diversity selector, loss-tolerance ladder (`0.02` through `1e30`) and maximum committee size (`6`) without changing them. The solver still fails closed if the SQLite archive itself contains fewer than two usable candidates.
4. Record `committee_selection_source`, strict Pareto-front size, and committee-candidate-pool size in every active refit history record and in the final archive metadata. The frozen random-control replay records the same provenance per refit.

This is an implementation correction for an invalid failure assumption; it does not change target formulas, target ordering, noise tracks, initial or expansion seeds, initial design, query domain, query spacing, observation budget, candidate-grid size, candidate-pool construction, fit rounds, OOD intervals, model-selection rule, outcome/tie rule, bootstrap procedure, or conditional expansion gate.

Final execution accounting is complete and mixed-source: 229 initial slices completed under original pinned solver commit `9232e8f089b895aa257616e89e4e75e49b9b5755`; the 11 initially unresolved product-oscillation keys were then rerun end-to-end using the corrected, separately hashed source; and all 210 conditional expansion slices were executed with that corrected worktree. The audit retains the original 23 failed-attempt records as historical attempts, while final verification reports 450 completed solver/evaluator pairs, zero remaining registered runs and zero artifact-integrity failures. The correction and its source provenance must remain explicit; the mixed-source completion must not be described as a 450-slice run from one commit.
