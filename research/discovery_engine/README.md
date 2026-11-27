# DarkFinMo Discovery Engine 0.3

An isolated, zero-LLM symbolic-discovery research prototype. It does not run inside the Node/TypeScript web application and has no connection to Render, external market APIs, brokers, or user data.

## Status snapshot

| Component | Status | Evidence / boundary |
|---|---|---|
| Stage 0 contracts and artifact validation | **Complete** | Typed AST, restricted evaluator, versioned JSON artifact |
| SQLite hypothesis archive | **Complete** | Evaluator-structure deduplication and accuracy/complexity Pareto retention |
| Separate simulator and frozen evaluator | **Complete** | Private oracle RPC subprocess; evaluator runs after solver exit |
| Stage 1A smooth symbolic recovery | **Complete (prototype)** | 40-query noisy nonlinear target with frozen OOD scoring |
| Stage 1B active disagreement | **Complete (prototype)** | Initial observations, archive-derived diverse committee, active query selection |
| Stage 1C regime boundary | **Complete (prototype)** | BIC comparison of global cubic vs continuous quadratic-left/linear-right model |
| Stage 1B SQLite committee provenance | **Implemented (prototype)** | Generic grammar candidates are scored on the first 8 observations, stored in SQLite, and selected from its Pareto front |
| Chunked / resumable benchmark runner | **Implemented** | Per-slice JSONL checkpoint, fsync, atomic summary, manifest validation, failed-slice retry |
| Fresh combined multi-seed / noise sweep | **Complete (20/20)** | Four seeds; 1A/1C at σ=0.05 and 0.15; 1B noiseless; zero failed or unverified slices; see `BENCHMARK_RESULTS_V0_3.md` |
| Scientist Lab integration | **Deferred** | Synthetic evidence is promising but narrow; Stage 1B does not refit after active queries and Stage 1C misses high-noise boundary tolerance in 3/4 seeds |
| Local full pytest suite | **Passed (snapshot-verified)** | 29/29 passed on code revision `e2a9123`; all 18 suite/harness file Git blob hashes matched |\n| GitHub Actions | **Blocked / unverified** | Latest run failed before any steps; local pytest evidence is separate and does not repair the hosted Actions runner |

## Reproduce locally

Requires Python 3.11 or later. Runtime and test dependencies are pinned.

```bash
cd research/discovery_engine
python -m venv .venv
. .venv/bin/activate
python -m pip install -e '.[test]'
PYTHONPATH=src pytest -q
```

Run one task and its frozen evaluator:

```bash
PYTHONPATH=src python -m darkfinmo_discovery.runner --task 1A --seed 17 --budget 40 --noise 0.05 --output artifacts/run_1A.json
PYTHONPATH=src python benchmark_private/evaluate_frozen.py artifacts/run_1A.json --task 1A
PYTHONPATH=src python -m darkfinmo_discovery.runner --task 1B --seed 17 --budget 23 --output artifacts/run_1B.json
PYTHONPATH=src python benchmark_private/evaluate_frozen.py artifacts/run_1B.json --task 1B
PYTHONPATH=src python -m darkfinmo_discovery.runner --task 1C --seed 17 --budget 40 --noise 0.05 --output artifacts/run_1C.json
PYTHONPATH=src python benchmark_private/evaluate_frozen.py artifacts/run_1C.json --task 1C
```

Stage 1A and Stage 1B write a sibling `*_hypotheses.sqlite` archive next to the run artifact. Stage 1B's committee is selected from the SQLite Pareto front; it no longer reads a manually specified sin/linear/Taylor committee. Its candidate pool is generic grammar templates plus seeded mutations and random ASTs. Candidates are fitted only to the first 8 solver-visible observations. The private evaluator remains outside the solver process.

## Bounded multi-seed / noise sweep

Each task/seed/noise combination is one independent slice. Stage 1A and Stage 1C use each requested noise level; Stage 1B is deliberately noiseless in the current synthetic oracle.

Start a sweep in small chunks:

```bash
PYTHONPATH=src python benchmark_private/run_sweep.py \
  --tasks 1A 1B 1C --seeds 1 17 42 99 --noises 0.05 0.15 \
  --chunk-size 2 --output-dir artifacts/discovery-v03
```

Resume it by repeating the same arguments and adding `--resume`:

```bash
PYTHONPATH=src python benchmark_private/run_sweep.py \
  --tasks 1A 1B 1C --seeds 1 17 42 99 --noises 0.05 0.15 \
  --chunk-size 2 --output-dir artifacts/discovery-v03 --resume
```

The same `--output-dir` and sweep configuration are required. `checkpoint.jsonl` records each completed or failed slice and is flushed to disk before the next slice. Each completed record stores SHA-256 digests for both the solver artifact and frozen evaluation output, after both files are synced. Resume skips a completed key only when both files exist inside the sweep directory and match their recorded digests; legacy records without hashes and missing or modified outputs are rerun. `sweep_summary.json` is atomically refreshed after every attempt. The manifest rejects accidental changes to task, seed, noise, or query-budget settings. Increase `--chunk-size` only when local runtime allows it; the default is one slice per invocation. The per-process timeout can be adjusted with `--timeout-seconds`.

See [`BENCHMARK_RESULTS_V0_3.md`](BENCHMARK_RESULTS_V0_3.md) for the fresh 20-slice results and the Scientist Lab integration decision.\n\n## Stage 1A — smooth symbolic recovery

The previous prototype 0.2 results on one synthetic target used 40 queries per seed and a common 80-point frozen OOD split:

| Seed | Discovery OOD MSE | Random-AST MSE | Degree-3 ridge MSE |
|---:|---:|---:|---:|
| 17 | 0.0005282 | 40.1031 | 407.4209 |
| 1 | 0.0007740 | 40.1519 | 418.5993 |
| 42 | 0.0011761 | 40.1031 | 409.7205 |
| 99 | 0.0013565 | 40.1519 | 413.2488 |

These are prior documented results, not a fresh prototype 0.3 sweep. All four beat the two baselines on this one synthetic target; this is not a broad generalisation claim.

## Stage 1B — archive-backed active disagreement

The first 8 queries are clustered across [-1, 1]. A target-agnostic candidate pool is generated from the existing AST grammar, seeded mutations, and random ASTs. Each candidate is fitted and scored using only those initial observations, inserted into SQLite, and deduplicated with guarded SymPy canonicalization for the active grammar. Archive canonicalization explicitly rejects protected division and clipped exponential nodes because their evaluator semantics differ from ordinary symbolic operations. Those operators remain unavailable to the search path until evaluator-aware canonicalization is designed and tested. The committee is selected from the retrieved accuracy/complexity Pareto front using a training-loss tolerance and predictive diversity over [-4, 4]. The next 15 queries maximize variance across the selected archive members while excluding inputs near prior queries.

The frozen evaluator's random baseline now uses the same candidate grid, excludes the same initial observations, and enforces the same minimum query separation as the active policy. The artifact records the random inputs and constraints alongside the disagreement ratio, so the comparison does not benefit from random samples clustering near already-queried points.

This closes the manual-committee data path, but it does not create a persistent cross-run knowledge base or transfer Stage 1A archive contents into Stage 1B. It remains a small synthetic experiment, not a calibrated uncertainty estimator. The frozen evaluator compares active queries with a random design that uses the same candidate grid, excludes the same initial observations, and applies the same minimum separation; both random inputs and design constraints are stored in the evaluation artifact.

## Stage 1C — regime-boundary discovery

The solver queries evenly spaced points over [-1, 5]. It compares a global cubic with a continuous piecewise model (quadratic left, linear right). The split location is counted as a model parameter; piecewise selection requires a BIC advantage greater than 6.

In prototype 0.2 at noise σ=0.05, seeds 1, 17, 42 and 99 selected boundary 2.0 at the query grid's resolution. For seed 17, piecewise BIC was better by 69.03; frozen holdout MSE was 0.001796 versus 5.94099 for the global cubic. At σ=0.15, three of four seeds missed the 2%-of-training-span tolerance (0.12). These are prior results; the new chunked sweep must rerun them before making a current robustness claim.


## Out-of-family step-function stress test

The discontinuous target is 0 for x ≤ 2 and 1 for x > 2. It is deliberately outside the smooth Stage 1A grammar and the continuous Stage 1C model class. The frozen check uses 80 points split across [-5, -3.1] and [3.1, 5], after the solver exits.

Reproduce the explicit Stage 1C boundary miss:

```bash
PYTHONPATH=src python -m darkfinmo_discovery.runner --task 1C-step --seed 17 --budget 40 --noise 0.05 --output artifacts/step_probe.json
PYTHONPATH=src python benchmark_private/evaluate_frozen.py artifacts/step_probe.json --task 1C-step
PYTHONPATH=src pytest -q tests/test_step_generalization.py
```


- **Stage 1A:** with 40 noisy observations (seed 17, σ=0.05), the best retained smooth-expression hypothesis scores **0.12285 OOD MSE**. It partially approximates the target but does not recover the step.
- **Stage 1B:** the archive-backed committee starts with eight observations entirely to the left of the threshold, then spends 15 active queries. The selected three hypotheses are near-constant fits; their best frozen step MSE is **0.49337**. High disagreement is not useful when the candidate archive does not represent the target structure.
- **Stage 1C:** the continuous-kink detector estimates boundary **2.61538**, an error of **0.61538** against the **0.12** tolerance. BIC still favors its piecewise model by **11.08**; frozen holdout MSE is **0.49609** versus **2.07776** for the global cubic. The fit improves prediction relative to the cubic, but its boundary estimate fails.

These are deterministic seed-17 stress measurements, not broad performance estimates. They make the model-class limitation explicit: none of the three tracks is currently a reliable discontinuity or generic threshold detector.

## Isolation and limitations

- The solver package does not import the private oracle or frozen evaluator. The private oracle is queried through newline-delimited JSON RPC, and frozen scoring begins after solver exit.
- Query budgets are enforced by the private simulator and checked in the artifact contract.
- The expression evaluator is restricted; arbitrary Python execution is not available.
- The process boundary is logical isolation for a trusted prototype, not a hardened OS sandbox.
- Stage 1B's archive is currently populated from a fixed grammar and deterministic per-seed mutations, not from prior Stage 1A runs or a durable cross-run research memory.
- Stage 1C covers one continuous quadratic-to-linear kink. It is not a general threshold, discontinuity, or multi-regime detector.
- No MAP-Elites, CMA-ES, theorem proving, causal inference, cross-domain transfer, automatic specialist creation, or real-world forecasting validation is implemented.
- These synthetic experiments do not establish scientific discovery, general intelligence, or financial predictive capability.

Do not connect this package to live market routes, Render production, user data, trading, or Scientist Lab until broader benchmarks and stronger process isolation have been separately reviewed.
