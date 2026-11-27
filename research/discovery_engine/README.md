# DarkFinMo Discovery Engine 0.2

An isolated, zero-LLM symbolic-discovery research prototype. It does not run inside the Node/TypeScript web application and has no connection to Render, external market APIs, brokers, or user data.

## Status snapshot

| Component | Status | Evidence / boundary |
|---|---|---|
| Stage 0 contracts and artifact validation | **Complete** | Typed AST, restricted evaluator, versioned JSON artifact |
| SQLite hypothesis archive | **Complete** | Canonical-expression deduplication and accuracy/complexity Pareto retention |
| Separate simulator and frozen evaluator | **Complete** | Private oracle RPC subprocess; evaluator runs after solver exit |
| Stage 1A smooth symbolic recovery | **Complete (prototype)** | 40-query noisy nonlinear target with frozen OOD scoring |
| Stage 1B active disagreement | **Complete (prototype)** | 8 initial + 15 active queries; seeded, diversity-filtered committee |
| Stage 1C regime boundary | **Complete (prototype)** | BIC comparison of global cubic vs continuous quadratic-left/linear-right model |
| Multi-seed / noise sensitivity | **Partial / bounded** | Four seeds; standard-noise pass and high-noise misses retained |
| Archive-derived adaptive committee | **Not implemented** | Stage 1B candidates are preregistered, not evolved from the archive |
| Scientist Lab integration | **Not started** | Remains isolated pending broader validation |
| GitHub Actions | **Blocked / unverified** | Prior jobs had runner_id 0 and no steps; local tests are the present evidence |

## Reproduce locally

Requires Python 3.11 or later. Runtime and test dependencies are pinned.

```bash
cd research/discovery_engine
python -m venv .venv
. .venv/bin/activate
python -m pip install -e '.[test]'
PYTHONPATH=src pytest -q
```

Run one task and its evaluator:

```bash
PYTHONPATH=src python -m darkfinmo_discovery.runner --task 1A --seed 17 --budget 40 --noise 0.05 --output artifacts/run_1A.json
PYTHONPATH=src python benchmark_private/evaluate_frozen.py artifacts/run_1A.json --task 1A
PYTHONPATH=src python -m darkfinmo_discovery.runner --task 1B --seed 17 --budget 23 --output artifacts/run_1B.json
PYTHONPATH=src python benchmark_private/evaluate_frozen.py artifacts/run_1B.json --task 1B
PYTHONPATH=src python -m darkfinmo_discovery.runner --task 1C --seed 17 --budget 40 --noise 0.05 --output artifacts/run_1C.json
PYTHONPATH=src python benchmark_private/evaluate_frozen.py artifacts/run_1C.json --task 1C
```

Run the multi-seed sweep:

```bash
PYTHONPATH=src python benchmark_private/run_sweep.py --tasks 1A 1B 1C --seeds 1 17 42 99 --noises 0.05 0.15
```

The solver communicates with the private simulator through newline-delimited JSON over stdin/stdout. The evaluator runs as a separate process after the solver exits. Saved artifacts contain solver-visible observations and hypotheses, not hidden labels.

## Stage 1A — smooth symbolic recovery

Four deterministic noise seeds were evaluated on the same 80-point frozen OOD split, with 40 simulator queries each:

| Seed | Discovery OOD MSE | Random-AST MSE | Degree-3 ridge MSE |
|---:|---:|---:|---:|
| 17 | 0.0005282 | 40.1031 | 407.4209 |
| 1 | 0.0007740 | 40.1519 | 418.5993 |
| 42 | 0.0011761 | 40.1031 | 409.7205 |
| 99 | 0.0013565 | 40.1519 | 413.2488 |

All four runs beat these two baselines on this one synthetic target. This is not a broad generalisation claim.

## Stage 1B — active disagreement

The first 8 queries are clustered across [-1, 1]. The next 15 are selected from [-4, 4] by maximizing prediction variance across a diversity-filtered committee seeded with sin(x), x, and the cubic Taylor approximation x - x^3/6. The oracle is noiseless for this task.

For seed 17, the active inputs had mean committee disagreement 10.9515 versus 3.1122 for 15 random candidates (**3.519×**). On 80 frozen OOD points, sin(x) scored MSE 0, the linear rival 23.0541, and the Taylor rival 63.7098. Across seeds 1, 17, 42 and 99, the active/random disagreement ratio ranged from 2.557× to 4.514× (mean 3.650×).

This is a controlled query-selection experiment, not an archive-evolved or calibrated ensemble.

## Stage 1C — regime-boundary discovery

The solver queries 40 evenly spaced points over [-1, 5]. It compares a global cubic with a continuous piecewise model (quadratic left, linear right). The split location is counted as a model parameter; piecewise selection requires a BIC advantage greater than 6.

At noise σ=0.05, seeds 1, 17, 42 and 99 all selected boundary 2.0 at the grid's resolution. For seed 17, piecewise BIC was better by 69.03; frozen holdout MSE was 0.001796 versus 5.94099 for the global cubic.

At σ=0.15, the four boundary estimates were 1.8462, 1.8462, 2.0 and 1.8462. Three of four missed the 2%-of-training-span tolerance (0.12). This sensitivity failure is intentionally preserved.

## Isolation and limitations

- The solver package does not import benchmark_private; the private oracle and frozen evaluator are separate processes.
- Query budgets are enforced by the private simulator and checked in the artifact contract.
- The expression evaluator is restricted; arbitrary Python execution is not available.
- The process boundary is logical isolation for a trusted prototype, not a hardened OS sandbox.
- Stage 1B's candidate pool is manually seeded; it is not evolved from the SQLite archive and uncertainty is not calibrated.
- Stage 1C covers one continuous quadratic-to-linear kink. It is not a general threshold, discontinuity, or multi-regime detector.
- No MAP-Elites, CMA-ES, theorem proving, causal inference, cross-domain transfer, automatic specialist creation, or real-world forecasting validation is implemented.
- These synthetic experiments do not establish scientific discovery, general intelligence, or financial predictive capability.

Do not connect this package to live market routes, Render production, user data, trading, or Scientist Lab until broader benchmarks and stronger process isolation have been separately reviewed.
