# Stage 1C test validation evidence

Environment: Python 3.13.5, pytest 9.0.2; tests executed from the isolated Stage 1C fix worktree with `PYTHONPATH=src`.

| Test group | Result | Duration |
|---|---:|---:|
| `tests/test_pareto_committee_fallback.py tests/test_stage1c_suite.py` | 18 passed | 4.77 s |
| `tests/test_ast_ops.py tests/test_isolation.py` | 6 passed | 0.27 s |
| `tests/test_stage1_loop.py` | 3 passed | 10.22 s |
| `tests/test_step_generalization.py tests/test_sweep_checkpoint.py` | 12 passed | 7.36 s |
| `tests/test_stage1_active_regime.py` (earlier isolated execution) | 8 passed | earlier run |

These results account for 47 passing tests across independently executed file/group runs. A later sequential rerun stalled in the active-regime module after five progress markers. A single monolithic pytest process also timed out in the container. Therefore no clean all-tests-in-one-process result is claimed. The four new committee-fallback regression tests are included in the 18-test fallback/Stage1C group.

## PR #95 review follow-up — compatibility regression added

The review follow-up adds a regression that converts a deterministic completed strict-front Stage 1C artifact to the original pre-fallback metadata shape, replays it through the current frozen evaluator, and verifies that partially populated new provenance fields are rejected rather than misclassified as legacy. This test was added after the grouped runs above; **it is not included in the 47 previously observed passes and has not yet been executed**. A fresh controlled-runner execution is required before merge.
