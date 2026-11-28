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


## PR #95 post-run compatibility adapter regression

The review follow-up adds a test for the separate `evaluate_legacy_stage1c.py` adapter. It converts a deterministic completed strict-front artifact to the original pre-fallback metadata shape, confirms the pinned frozen evaluator rejects that shape directly, verifies that the adapter can replay it without modifying the source artifact, and checks that partial/mixed provenance is rejected. The test source is validation-only and is not part of the pinned benchmark execution-source list. This test was added after the grouped runs above; **it is not included in the 47 previously observed passes and has not yet been executed**. A fresh controlled Python-runner execution is required before merge.
