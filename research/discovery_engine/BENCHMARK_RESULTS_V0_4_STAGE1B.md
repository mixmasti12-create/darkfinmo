# DarkFinMo Stage 1B v0.4 — closed-loop benchmark report

**Evaluated source revision:** `31ec71214f69f3fac8f0e8ed7adc1f638a097984`  
**Branch:** `feat/discovery-engine-stage0-1`  
**PR:** #94 (still draft)  
**Scope:** isolated synthetic research benchmark; no market data, user data, broker, Render or trading connection.

## Engineering verification

- Full pytest suite: **29 passed, 0 failed; exit code 0**.
- Runtime: 41.23 seconds.
- Python 3.13.5; NumPy 2.3.5; SymPy 1.14.0; jsonschema 4.26.0; pytest 9.0.2.
- All 18 package/source/test/configuration files used for the run matched their exact Git blob SHA values at the evaluated GitHub branch revision `31ec712`.
- The local snapshot had no `.git` directory, but the tracked source contents were individually verified by Git blob hash before execution. Runner artifacts therefore identify `git_commit` as unknown; the source revision is bound by the file-hash verification above.

## Official four-seed active-vs-random sweep

**Result: 4/4 completed; 0 failed attempts; 0 unverified completions; 0 artifact/evaluation hash failures.**

Configuration:
- Task: Stage 1B legacy sine target, `f(x) = sin(x)`.
- Seeds: 1, 17, 42, 99.
- Initial observations: 8 in `[-1, 1]`.
- Additional oracle queries per policy: 15 (23 total observations).
- Candidate pool: 96 fixed, run-seeded AST candidates.
- Both policies refit after each new observation and finish with 23 observations.
- Query domain: `[-3, 3]`; minimum point separation: 0.12.
- Frozen OOD points: 40 in `[-5, -3.1]` and 40 in `[3.1, 5]`. Training queries cannot overlap the OOD intervals.
- Final candidate selection uses training MSE; OOD data is used only for scoring.

| Seed | Active final expression | Random final expression | Active OOD MSE | Random OOD MSE | Active advantage (random − active) | Active/random disagreement ratio |
|---:|---|---|---:|---:|---:|---:|
| 1 | `sin(x)` | `sin(x)` | 0.000000 | 0.000000 | 0.000000 | 1.909× |
| 17 | `sin(x)` | `sin(x)` | 0.000000 | 0.000000 | 0.000000 | 2.676× |
| 42 | `sin(x)` | `sin(x)` | 0.000000 | 0.000000 | 0.000000 | 2.020× |
| 99 | `sin(x)` | `sin(x)` | 0.000000 | 0.000000 | 0.000000 | 2.464× |

Across these four seeds, mean active OOD MSE = **0.000000**, mean random OOD MSE = **0.000000**, mean paired improvement = **0.000000**, and active wins = **0/4**. The OOD MSE ratio is undefined because both errors are zero.

### Interpretation

This is a valid null result for the current Stage 1B target, not evidence that active selection is superior. The target is exactly `sin(x)`, which already exists as a grammar seed. Both policies recover it from the initial observations and finish at zero frozen OOD error. The active policy's higher committee-disagreement score measures acquisition disagreement; it did not translate into better prediction here.

The test therefore verifies the observation-to-refit loop and the paired evaluation pipeline, but it does **not** establish predictive value from active querying. A harder out-of-grammar target suite is required before making that claim.

## Supplemental exploratory diagnostic — not an official benchmark

A local, uncommitted diagnostic used `f(x) = sin(x) + 0.25 sin(3x)` with seeds 1–30, the same 23-observation budget, candidate-pool generation and active/random refit schedule. This function is not yet registered as a repository task, so the figures below are exploratory and are not included in the official sweep/checkpoint.

- Mean active OOD MSE: **0.03911**.
- Mean random OOD MSE: **0.05051**.
- Mean paired improvement (random − active): **0.01140**.
- Active wins: **11/30**; random wins: **10/30**; ties: **9/30**.
- Median paired improvement: **0.00000**.
- Bootstrap 95% interval for mean paired improvement: **[-0.00220, 0.03094]**.

The interval includes zero and the win count is close. This does not establish active-policy superiority. It is a useful candidate for a future pre-registered task family, with compute-matched controls and a broader set of target structures.

## Fairness and scientific limitations

The official active/random comparison matches initial observations, query count, candidate pool, query domain, minimum separation, constant-fitting routine and refit count. It is **not compute-matched**: active selection scores all 1,201 grid candidates at each step, whereas the random policy samples one admissible point. That asymmetry is disclosed in every evaluation artifact.

The candidate pool is fixed during a run. New observations refit its constants and rebuild the archive/committee, but do not generate new structural candidates. The current Stage 1B target is noiseless and directly represented in the grammar. Committee disagreement is not a calibrated uncertainty estimate. No general scientific discovery, financial prediction, causal inference or real-world forecasting claim is supported.

## Decision and next milestone

- Keep Stage 1B v0.4 implementation in the isolated research package.
- Do not integrate it into Scientist Lab yet.
- Do not claim that disagreement improves prediction based on the current sine result.
- Formalize an out-of-grammar multi-family task suite (including the harmonic-mixture diagnostic) with fixed seeds and target definitions before running another official comparison.
- Add a compute-matched or explicitly compute-budgeted acquisition baseline before making efficiency claims.
- Keep PR #94 draft. `main`, PR #93 and Render production remain untouched.

## Reproducibility artifacts

The accompanying evidence archive contains the sweep manifest, per-seed solver artifacts, frozen-evaluation reports, SQLite hypothesis archives, SHA-256 checkpoint ledger, sweep summary and full pytest log. Both solver/evaluation files per seed were independently SHA-256 checked before the sweep marked the slice complete.
