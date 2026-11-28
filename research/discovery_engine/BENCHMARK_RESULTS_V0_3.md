# Discovery Engine 0.3 — benchmark results

**Code revision evaluated:** `e2a9123eecfe264c111167ad3d4d5fd49c24ec63`  
**Branch:** `feat/discovery-engine-stage0-1`  
**Scope:** isolated synthetic research package; no live market, user or trading data.

## Engineering verification

- All 18 package, test, configuration, schema, simulator, evaluator and sweep files matched their exact Git blob hashes at the evaluated commit.
- Full pytest suite: **29 collected, 29 passed, 0 failed; exit code 0**.
- Runtime: Python 3.13.5, NumPy 2.3.5, SymPy 1.14.0, jsonschema 4.26.0, pytest 9.0.2, setuptools 82.0.1.
- Tests were run against a file-hash-verified reconstruction of `research/discovery_engine`, not a complete Git clone. Runner artifacts therefore carry `git_commit: unknown`; the evaluated source revision is bound by the exact per-file Git blob checks.

## Multi-seed results

**20/20 slices completed; 0 failed attempts; 0 unverified completions.** All 40 solver/evaluation files passed independent SHA-256 verification. Seeds: 1, 17, 42, 99. Stage 1A/1C noise: 0.05 and 0.15. Stage 1B is noiseless.

| Task | Noise | Mean result | Baseline / diagnostic | Outcome |
|---|---:|---:|---:|---|
| 1A smooth recovery | 0.05 | OOD MSE 0.000959 | Random AST 40.1275; degree-3 ridge 412.2474 | Discovery wins 4/4 vs each |
| 1A smooth recovery | 0.15 | OOD MSE 0.009161 | Random AST 40.2447; degree-3 ridge 414.7007 | Discovery wins 4/4 vs each |
| 1B active disagreement | 0.00 | OOD MSE 0.000000; mean active/random disagreement ratio 2.735 | Ratios by seed: 2.562, 3.061, 2.596, 2.721 | 4/4 exact sine recovery; committee size 2 |
| 1C continuous boundary | 0.05 | Mean boundary error 0.000000; piecewise MSE 0.006078 | Global cubic MSE 6.532777 | Boundary hits 4/4; piecewise wins 4/4 |
| 1C continuous boundary | 0.15 | Mean boundary error 0.115385; piecewise MSE 0.116738 | Global cubic MSE 6.987706 | Boundary hits 1/4; piecewise wins 4/4 |

### Interpretation

**Stage 1A:** recovered expressions closely approximate the known generating form (0.4x^2 + 2.5\sin(1.5x)) across all four seeds. Promising for this in-grammar synthetic target only. The baselines are limited and need compute-matched, model-class-aware alternatives.

**Stage 1B:** all seeds achieved zero OOD MSE because the archive committee already contained the exact `sin(x)` form in the grammar. The disagreement ratio measures where the active policy queried, not whether it improved the final model. Source inspection confirms that the 15 later oracle responses are logged but do not update/refit the archive or committee. This is not yet a closed-loop active-learning system.

**Stage 1C:** all four seeds locate the clean-noise boundary at 2.0. At noise 0.15, only one of four meets the 0.12 boundary tolerance; the other three estimate 1.846154 (error 0.153846). The piecewise model still beats the cubic holdout baseline in all four runs, but boundary localization is not robust at this noise level.

The step-function control remains an expected model-class miss: the smooth search and continuous-kink detector are not general discontinuity detectors. Four seeds and a few synthetic task families do not establish broad scientific discovery, causal inference, real-world forecasting or financial predictive capability.

## Scientist Lab decision

**Defer integration.** The current Scientist Lab is a local-first, deterministic report/council system based on Data Studio profiles and bounded in-memory ML experiment history. The discovery engine is a separate Python package with a different evidence contract and has not demonstrated a complete active-learning loop.

A later integration may be a read-only evidence panel with a dedicated benchmark-evidence schema carrying source commit, seeds, noise, budgets, baseline definitions, OOD protocol and artifact hashes. Do not map solver hypotheses directly into Scientist Lab's current hypothesis list, treat these metrics as forecasts, or let the UI execute the solver. Reconsider only after Stage 1B consumes new observations, stronger baselines are included, and robustness is replicated across broader task families and more seeds.

## Safety state

PR #94 remains open/draft. No merge, production deployment, Render change, worker enablement, secret change, trade or GitHub Actions rerun was performed. GitHub Actions remains blocked before test steps; the local verified pytest run is separate evidence.
