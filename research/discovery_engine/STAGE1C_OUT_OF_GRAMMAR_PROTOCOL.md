# Stage 1C — Pre-registered out-of-grammar benchmark protocol

**Protocol ID:** `stage1c-og-v1`  
**Status:** Implemented protocol and harness; no benchmark slices have been run under this protocol.  
**Scope:** isolated synthetic symbolic-discovery research. This suite does not change the legacy Stage 1C regime-boundary task (`1C`) or discontinuity diagnostic (`1C-step`).

## 1. Registered target IDs and exact functions

The evaluator/Oracle registry has exactly these four target IDs:

| Target ID | Family | Frozen target function |
|---|---|---|
| `OG-HARMONIC-MIXTURE` | harmonic mixture | (f(x)=\sin(x)+0.25\sin(3x)) |
| `OG-MODULATED-TRIG` | amplitude modulation | (f(x)=(1+0.20x)\sin(1.40x)) |
| `OG-PRODUCT-OSCILLATION` | product oscillation | (f(x)=\sin(x)\cos(1.70x)) |
| `OG-POLY-TRIG-MIXTURE` | polynomial/trigonometric mixture | (f(x)=0.15x^2+\sin(1.30x)) |

The exact target functions include hyperbolic tangent or arctangent terms, which are not operators in the current solver AST grammar. Thus every registered target is genuinely outside the supported expression grammar while remaining smooth and numerically stable on the frozen domain. They avoid rational division and exponential operators because those AST operators are still excluded from evaluator-safe archive canonicalization. The functions are fixed synthetic test fixtures, not claims about naturally occurring systems.

## 2. Fixed query and evaluation domains

- Initial design: 8 evenly spaced observations on ([-1,1]).
- Total observations per policy: 23 (8 initial + 15 sequential queries).
- Candidate query domain: ([-3,3]), represented by exactly 1,201 equally spaced candidates.
- Minimum query separation: 0.12 from every previous observation.
- Frozen OOD scoring: 40 equally spaced points on each of ([-5,-3.2]) and ([3.2,5]), 80 total.
- The OOD intervals do not intersect the candidate or initial-observation domains. The frozen truth and OOD responses are available only to the evaluator after the active solver exits.
- Candidate pool: 96 run-seeded AST candidates; fit all candidates initially and after each returned observation. Initial and subsequent fit-round settings remain those of the v0.4 Stage 1B closed-loop refitter (8 initial rounds, 3 subsequent rounds).

Legacy task IDs `1C` and `1C-step` are retained unchanged. The new registry IDs must be used in every Stage 1C out-of-grammar artifact and report.

## 3. Noise tracks and fixed seed schedule

Each target is evaluated independently in two tracks: noiseless ((σ=0.00)) and noisy ((σ=0.05)). The initial run uses seeds 1–30 for every target/noise pair. The private oracle noise stream is seeded by the run seed; the evaluator replays the same query-ordinal Gaussian stream for the random control after reusing the exact eight initial observations from the active artifact.

**Pre-declared expansion rule:** after all 30 paired seeds for a target/noise track are complete, compute a two-sided 95% paired percentile-bootstrap interval for the mean ((MSE_{random}-MSE_{active})). If and only if that interval contains zero (lower (≤ 0 ≤) upper), expand that track with seeds 31–60. No target, noise level, seed, budget, formula, fit-round, threshold or OOD point may be changed in response to interim scores. The expansion rule is applied per target/noise track, not pooled across targets.

## 4. Active policy and compute-budgeted random control

Both policies use the same eight initial observations, 96-candidate run-seeded pool, fitting/refitting procedure, 15-query budget, 1,201-location query grid, spacing constraint and frozen evaluator.

- **Active:** refit the fixed pool after each observation, rebuild the SQLite Pareto archive/committee, then select the admissible grid point with maximum committee prediction variance.
- **Compute-budgeted random:** refit its own copy of the same fixed pool after each random observation, calculate committee disagreement over the complete same 1,201-location candidate grid, then select uniformly from the admissible locations without using the calculated scores.

Thus both policies perform a full-grid acquisition pass at every query; the random control does not receive a cheap one-point scoring shortcut. The evaluator reports, per step, committee size and committee-prediction evaluation counts for both policies. Since the two trajectories can yield different committee sizes, full-grid location counts are the strictly matched budget; committee-prediction counts and wall-clock are secondary workload measures and are disclosed rather than misrepresented as equal.

The random control uses a deterministic query RNG derived from the run seed. Its noise draws are aligned by query ordinal with the active run's seeded oracle stream, while the initial observations are shared exactly.

## 5. Model selection, outcomes and uncertainty

- Final active and random committee members are each selected by **training MSE only**, then complexity and canonical expression as deterministic tie-breaks. OOD values are only scored after this selection.
- Primary metric: paired OOD MSE. Also report normalized MSE, mean paired improvement, each seed's active/random errors, win/loss/tie counts and per-step compute accounting.
- Define improvement as (Delta=MSE_{random}-MSE_{active}); positive values favour active.
- A pair is a **tie** when (|Delta| ≤ \max(10^{-8}, 0.01\times\max(MSE_{active},MSE_{random}))). Values outside that tolerance are an active win ((Delta) above the threshold) or random win ((Delta) below the negative threshold). This rule is fixed for every family and both noise tracks.
- Use 10,000 paired percentile-bootstrap resamples of the per-seed (Delta) values, 95% two-sided confidence, bootstrap RNG seed 20261128. Bootstrap seed and method are part of the protocol, not tuned per target.
- No averaging across target families may hide a family-specific failure. Report each target/noise track separately and provide pooled values only as clearly secondary context.

A bootstrap interval crossing zero triggers the pre-declared seed expansion; it does not trigger target/formula or hyperparameter changes. A null or mixed result is reported as such. Do not claim active superiority from disagreement magnitude alone.

## 6. Execution and release gates

1. Run the full package pytest suite plus the new registry/control/statistics tests.
2. Verify the exact source snapshot and test output before any benchmark slice is launched.
3. Run the registered 30-seed tracks in small resumable chunks with SHA-256 checkpointing; expand only tracks whose initial interval contains zero.
4. Publish all per-seed artifacts, evaluator outputs, failed attempts, integrity checks and the final per-track summary.
5. Keep the new suite isolated. Do not integrate it into Scientist Lab, merge to `main`, touch PR #93 or Render production, enable workers, change secrets, connect market feeds, or execute trades as part of this experiment.

The suite is not a financial model evaluation and establishes no real-world scientific, forecasting or trading capability.
