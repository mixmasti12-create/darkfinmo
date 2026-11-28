# Stage 1C test validation evidence

## Historical grouped execution record

Environment: Python 3.13.5, pytest 9.0.2; tests executed from the isolated Stage 1C fix worktree with `PYTHONPATH=src`.

| Test group | Historical result |
|---|---:|
| `tests/test_pareto_committee_fallback.py tests/test_stage1c_suite.py` | 18 passed |
| `tests/test_ast_ops.py tests/test_isolation.py` | 6 passed |
| `tests/test_stage1_loop.py` | 3 passed |
| `tests/test_step_generalization.py tests/test_sweep_checkpoint.py` | 12 passed |
| `tests/test_stage1_active_regime.py` (earlier isolated execution) | 8 passed |

Those separate historical groups account for 47 observed passing tests. A later sequential rerun stalled in the active-regime module after five progress markers. A monolithic pytest process also timed out in the available container. No clean all-tests-in-one-process result was claimed.

## Post-merge controlled verification — 2026-11-28

A follow-up run was performed against the exact PR #95 source snapshot at `159d479bc772192f65d30b6b6c59448de943ad8d`. The source snapshot was retrieved from GitHub and the 17 execution-critical source/configuration paths were checked with Git blob hashing: **17/17 matched**. The resulting source tree is identical to the tree at merge commit `0c4d9000f3e8f7d8ec3afea1b5ec715fd6819eba`.

| Test group | Result | Duration |
|---|---:|---:|
| `tests/test_pareto_committee_fallback.py tests/test_stage1c_suite.py` | 19 passed | 6.74 s |
| `tests/test_ast_ops.py tests/test_isolation.py tests/test_stage1_loop.py tests/test_step_generalization.py tests/test_sweep_checkpoint.py` | 21 passed | 15.89 s |
| **Current verified total** | **40 passed, 0 failed across 7 modules** | **22.63 s** |

The 19-test group includes the fifth post-run compatibility regression for `evaluate_legacy_stage1c.py`. It verifies that the pinned frozen evaluator rejects the legacy metadata shape, that the adapter replays a complete strict-front artifact using a temporary normalized copy, and that partial/mixed provenance is rejected. The adapter does not modify the source artifact or pinned evaluator.

The current 40-test total excludes `tests/test_stage1_active_regime.py`. Its earlier 8-pass result remains historical evidence only; the later module execution stalled. Therefore this is not a full-suite pass, and no full-suite claim is made.

## Hosted CI status and limitations

- The automatic GitHub Actions run associated with PR #95 failed before recording executable steps or logs. It did not report a Python test failure, but it is also not a passing CI result.
- The current workflow does not run the Python Stage 1C pytest suite.
- The merged feature-branch commit currently has no reported combined status checks or associated workflow runs in the connector view.
- No manual Actions retry was started.
- These local tests validate the selected code and test modules only; they do not independently rerun the 450-slice benchmark.

The preregistered protocol, frozen benchmark evaluator, 450-slice artifacts, and previously recorded source-provenance accounting were not changed by this follow-up verification.
