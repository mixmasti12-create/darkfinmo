# Stage 1B v0.4 — closed-loop active-learning protocol

## Purpose

Stage 1B v0.3 measured disagreement-driven query placement but did not use the 15 newly returned observations to update its committee. Version 0.4 closes that feedback loop and introduces a predictive comparison against a matched random-query trajectory.

This is a synthetic-method benchmark, not a financial forecasting model or a claim of general scientific discovery.

## Active policy

- Use the same 96-member, run-seeded, target-agnostic AST candidate pool throughout a run.
- Query 8 initial points evenly spaced over [-1, 1].
- Fit candidate constants to all observations currently available, canonicalize within the supported grammar, rebuild a fresh SQLite archive, retrieve its accuracy/complexity Pareto front, and select a diverse committee.
- Select the next point by maximum committee prediction variance over 1,201 equally spaced candidates in [-3, 3], excluding points within 0.12 of any prior query.
- Query the private simulator, append the observation, then refit all 96 candidates and rebuild the archive/committee before selecting the next point.
- Repeat for 15 additional queries. The final archive and selected committee must be fitted on all 23 observations.
- Record one initial fit plus 15 post-observation refits in the artifact. Each active query row records the observation count and committee generation used to select it.

The initial candidate fit uses 8 constant-polishing rounds; subsequent full-pool refits use 3 rounds. The committee's training-loss tolerance expands only as needed to retain at least two Pareto-front members for disagreement; the final tolerance is recorded.

## Matched random control

The frozen evaluator reconstructs a separate random trajectory only after the solver has exited. It receives the exact same eight initial observations and uses the same run-seeded 96-member candidate pool, 15-query budget, [-3, 3] candidate grid, 0.12 minimum separation and refit schedule.

For each random point, the evaluator obtains the synthetic response from the private truth function, appends the observation, and refits the entire candidate pool before proceeding to the next random observation. The random selector does not use committee disagreement to choose points.

No private truth, holdout response, or random-policy observation is made visible to the solver process.

## Frozen predictive evaluation

The frozen OOD inputs are 40 points in [-5, -3.1] and 40 points in [3.1, 5]. The training query domain is restricted to [-3, 3], so neither active nor random training queries can enter the OOD scoring intervals.

For each final committee, choose the member with the lowest training MSE (complexity and expression provide deterministic tie breaks). Only after this selection is fixed does the evaluator score that model on the OOD set. OOD scores are never used to choose the reported model.

Report at least:
- active final-model OOD MSE;
- matched-random final-model OOD MSE;
- random-minus-active OOD MSE improvement (positive favours active);
- selected expressions, training MSE and complexity;
- both query trajectories and per-observation refit history;
- seed, query budget, candidate-pool size, query domain and spacing;
- artifact provenance and integrity hashes when the benchmark sweep records outputs.

## Fairness and limitations

The comparison matches initial observations, candidate pool, oracle-query count, query domain, spacing rule, fitting procedure and refit count. It is **not compute-matched**: active selection scores the full 1,201-point grid per step, while random selection samples one admissible point. This asymmetry is reported and must not be hidden in claims.

The candidate pool is fixed during each run. Refitting adjusts constants, but the engine does not yet create new structural candidates from later observations. Committee disagreement is an acquisition score, not calibrated epistemic uncertainty. The current Stage 1B oracle is noiseless and the target is exactly representable by the grammar, so the first four-seed result is a narrow synthetic diagnostic.

An active win is not guaranteed. Equal or worse OOD error is a valid and important result. No superiority claim should be made from the disagreement ratio alone.

## Execution gates

1. Verify the complete pytest suite against the exact updated feature-branch commit.
2. Only after pytest exits 0, run the bounded four-seed 1B sweep (seeds 1, 17, 42, 99) with SHA-256 checkpointing.
3. Inspect every seed's paired active/random OOD result, not just the mean.
4. If the result is promising, broaden target families and seed count before any Scientist Lab integration review.
5. Keep PR #94 draft; do not merge, deploy, enable workers, change secrets, connect live market data, or execute trades during this research phase.
