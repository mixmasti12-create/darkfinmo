# DarkFinMo Discovery Engine 0.4

An isolated, zero-LLM symbolic-discovery research prototype. It does not run inside the Node/TypeScript web application and has no connection to Render, external market APIs, brokers, or user data.

## Status snapshot

| Component | Status | Evidence / boundary |
|---|---|---|
| Stage 0 contracts and artifact validation | **Complete** | Typed AST, restricted evaluator, versioned JSON artifact |
| SQLite hypothesis archive | **Complete** | Evaluator-structure deduplication and accuracy/complexity Pareto retention |
| Separate simulator and frozen evaluator | **Complete** | Private oracle RPC subprocess; evaluator runs after solver exit |
| Stage 1A smooth symbolic recovery | **Complete (prototype)** | 40-query noisy nonlinear target with frozen OOD scoring |
| Stage 1B active disagreement | **Implemented (0.4)** | Archive committee is refitted after every returned active observation; fixed candidate pool; matched random control refits on the same schedule |
| Stage 1C regime boundary | **Complete (prototype)** | BIC comparison of global cubic vs continuous quadratic-left/linear-right model |
| Stage 1B SQLite committee provenance | **Implemented (0.4)** | Fixed generic candidate pool is refitted on all observations and reselected from a rebuilt SQLite Pareto front after every query |
| Chunked / resumable benchmark runner | **Implemented** | Per-slice JSONL checkpoint, fsync, atomic summary, manifest validation, failed-slice retry |
| Stage 1B closed-loop active-vs-random sweep | **Complete (4/4)** | Active and random each scored 0.000 OOD MSE on the in-grammar sine target; 4/4 ties, no active predictive gain; see `BENCHMARK_RESULTS_V0_4_STAGE1B.md` |
| Prototype 0.3 multi-seed / noise sweep | **Complete (20/20)** | Historical baseline: four seeds; 1A/1C at σ=0.05 and 0.15; 1B noiseless; see `BENCHMARK_RESULTS_V0_3.md` |
| Scientist Lab integration | **Deferred** | Closed-loop refitting is now implemented, but the fixed candidate pool and narrow synthetic task set do not establish broad discovery reliability |
| Local full pytest suite | **Passed (29/29)** | Exact 0.4 package/test snapshot at `31ec712`; exit code 0, 41.23 seconds; all 18 source/test/config files blob-verified |
| GitHub Actions | **Blocked / unverified** | Latest run failed before any steps; local pytest evidence is separate and does not repair the hosted Actions runner |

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

Stage 1A and Stage 1B write a sibling `*_hypotheses.sqlite` archive next to the run artifact. Stage 1B's committee is selected from the SQLite Pareto front and refitted after every new solver-visible observation. Its fixed candidate pool is generic grammar templates plus seeded mutations and random ASTs; constants are refitted on the complete observations available at each step. A frozen-evaluator matched-random trajectory follows the same refit schedule. The private evaluator remains outside the solver process.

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

See [`BENCHMARK_RESULTS_V0_3.md`](BENCHMARK_RESULTS_V0_3.md) for historical 0.3 results and [`BENCHMARK_RESULTS_V0_4_STAGE1B.md`](BENCHMARK_RESULTS_V0_4_STAGE1B.md) for the closed-loop 0.4 active-vs-random null result.

## Stage 1A — smooth symbolic recovery

The previous prototype 0.2 results on one synthetic target used 40 queries per seed and a common 80-point frozen OOD split:

| Seed | Discovery OOD MSE | Random-AST MSE | Degree-3 ridge MSE |
|---:|---:|---:|---:|
| 17 | 0.0005282 | 40.1031 | 407.4209 |
| 1 | 0.0007740 | 40.1519 | 418.5993 |
| 42 | 0.0011761 | 40.1031 | 409.7205 |
| 99 | 0.0013565 | 40.1519 | 413.2488 |

These are prior documented results, not a fresh prototype 0.3 sweep. All four beat the two baselines on this one synthetic target; this is not a broad generalisation claim.

## Stage 1B — iterative archive-backed active disagreement

The first 8 queries are clustered across [-1, 1]. A target-agnostic candidate pool is generated once from the existing AST grammar, seeded mutations, and random ASTs. Each candidate is fitted and scored using only observations already returned by the simulator, inserted into a fresh SQLite archive, and deduplicated with evaluator-safe structural AST keys. Commutative operand order is normalized for addition and multiplication; no broad algebraic cancellation or identities are applied in the repeated refit hot path. Protected division and clipped exponential nodes are explicitly rejected because their evaluator semantics are not covered by the active grammar.

The Stage 1B 0.4 loop now performs a complete observation-to-refit cycle:
1. Fit the fixed candidate pool to the current observations and build a SQLite accuracy/complexity Pareto front.
2. Select a diverse committee from that front and choose one new query by predictive disagreement.
3. Ask the private simulator for that observation, append it to the training set, and refit the entire candidate pool.
4. Rebuild the archive and committee before choosing the next query.
5. Persist the final refitted archive and all per-query refit provenance in the solver artifact.

The active query grid is restricted to [-3, 3], leaving a 0.1-unit gap before the frozen OOD split at [-5, -3.1] and [3.1, 5]. Neither active nor random training queries can enter the OOD scoring intervals. The frozen evaluator reconstructs a matched random trajectory from the same initial observations, candidate pool, query count, candidate grid and minimum-separation rule. It refits the pool after every random observation too. Both final models are selected by their training MSE before the frozen OOD set is scored; the OOD values are not used to select the winner. Active-vs-random OOD improvement is reported directly. The evaluator also retains acquisition disagreement as a separate diagnostic, not as a proxy for predictive improvement. The comparison is query-budget/refit matched, not compute matched: active selection scores all 1,201 admissible points per step, whereas random selection samples one admissible point.

The official v0.4 four-seed sine-target comparison completed with 0.000 OOD MSE for both active and matched-random policies in every seed. The sine function is already in the grammar, so this validates the refit/evaluation path but demonstrates no active predictive gain. See the v0.4 report before interpreting the result. The candidate pool remains fixed during a run; later observations refit constants but do not evolve new structural candidates. The archive is still per-run, not persistent across runs. The committee remains small and disagreement is not a calibrated epistemic uncertainty estimate. This remains a synthetic experiment, not a general active-learning or discovery system.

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
- **Stage 1B 0.3 (historical):** the pre-refit archive committee started with eight observations entirely to the left of the threshold, then spent 15 active queries. Its best frozen step MSE was **0.49337**. This result predates iterative refitting and must not be presented as the 0.4 score.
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


## Stage 1C — pre-registered out-of-grammar benchmark

The new out-of-grammar suite is separate from the existing continuous regime-boundary detector (`1C`) and step-function diagnostic (`1C-step`). Its four task IDs are `OG-HARMONIC-MIXTURE`, `OG-MODULATED-TRIG`, `OG-PRODUCT-OSCILLATION` and `OG-POLY-TRIG-MIXTURE`. Each frozen function requires `tanh` or `atan`, operators not supported by the solver AST grammar. The exact formulae and evaluation rules are locked in [STAGE1C_OUT_OF_GRAMMAR_PROTOCOL.md](STAGE1C_OUT_OF_GRAMMAR_PROTOCOL.md).

The active run reuses the v0.4 observation-to-refit loop with the registered private oracle target. Its runner receives task IDs plus training/query configuration only; target formulas, family labels, OOD interval coordinates and statistical decision settings remain in the oracle/evaluator-only registry. The frozen evaluator validates active observations against the private target and seeded noise stream, then reconstructs a paired random control from the same eight initial observations, candidate pool and noise stream. The control computes committee disagreement across the complete 1,201-point candidate grid before drawing uniformly from admissible locations; it does not use the disagreement values for selection. Both policies have 23 total observations and 15 refit/query steps. Committee prediction counts and wall-clock are also reported because committee size can differ between trajectories even though full-grid location scoring is matched.

The protocol fixes two independent noise tracks (`0.00`, `0.05`), seeds 1–30 initially, and seeds 31–60 only for a target/noise track whose 95% paired bootstrap interval includes zero. A paired result is a tie when `abs(random_mse-active_mse) <= max(1e-8, 0.01*max(active_mse, random_mse))`. Each track uses 10,000 paired percentile-bootstrap resamples with RNG seed 20261128. Neither the targets nor thresholds may be tuned after results are observed.

Run one isolated slice:

```bash
PYTHONPATH=src python benchmark_private/run_stage1c_suite.py --target OG-HARMONIC-MIXTURE --seed 1 --noise 0.00 --output /tmp/og_harmonic_seed1.json
PYTHONPATH=src python benchmark_private/evaluate_stage1c_suite.py /tmp/og_harmonic_seed1.json
```

Run the single preregistered smoke slice through the sweep harness. Seed 1/noiseless is also the first official slice, so the hash-verified result is reused rather than duplicated when the full sweep starts:

```bash
PYTHONPATH=src python benchmark_private/run_stage1c_sweep.py --chunk-size 1 --output-dir artifacts/stage1c-og-v1
PYTHONPATH=src python benchmark_private/run_stage1c_sweep.py --chunk-size 1 --output-dir artifacts/stage1c-og-v1 --resume --verify-only
```

The second command validates the manifest, strict execution-source pins and the first slice's artifact/evaluator SHA-256 checkpoints without running seed 2. When starting the full sweep, omit `--verify-only`; the verified seed-1 artifact is reused and execution continues with the next incomplete case.

The manifest strictly pins executable/protocol sources (registry, oracle, solver, evaluator, sweep harness, core algorithm, schema and dependency files). A functional or protocol change invalidates resume. The pytest file is recorded separately as validation provenance, so a test-only assertion edit does not invalidate benchmark artifacts; however, rerun pytest before claiming the changed suite passes. The sweep also records runtime versions and checkpoints solver/evaluator outputs before marking a case complete. It first finishes all 30-seed initial tracks, records a per-track expansion decision, then runs only the registered 31–60 expansions required by that decision.

The suite has been implemented but **no Stage 1C out-of-grammar benchmark slices have been run**. Run the full pytest suite and inspect its results before launching the smoke slice.
