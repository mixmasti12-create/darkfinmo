from __future__ import annotations

import json
from pathlib import Path

import numpy as np
import pytest

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / "src"
import sys
sys.path.insert(0, str(SRC))
sys.path.insert(0, str(ROOT / "benchmark_private"))

from darkfinmo_discovery.archive import HypothesisArchive
from darkfinmo_discovery.ast_ops import canonical, node_count
from darkfinmo_discovery.contracts import ASTNode, Hypothesis, ValidityDomain
from darkfinmo_discovery.runner import _refit_stage1b_archive
from evaluate_stage1c_suite import evaluate_artifact
from evaluate_legacy_stage1c import evaluate_legacy_artifact
from run_stage1c_suite import run_target


def _hypothesis(tree: ASTNode, mse: float, bounds: tuple[float, float]) -> Hypothesis:
    expression = canonical(tree)
    return Hypothesis(
        hypothesis_id=f"hyp-{len(expression)}-{node_count(tree)}-{mse}",
        canonical_expr=expression,
        ast=tree,
        complexity=node_count(tree),
        train_mse=mse,
        epistemic_uncertainty=None,
        validity_domain=ValidityDomain({"x": bounds}),
    )


def test_archive_full_pool_is_ranked_and_supports_a_limit(tmp_path):
    archive = HypothesisArchive(tmp_path / "hypotheses.sqlite")
    try:
        x = ASTNode("var", "x")
        zero = ASTNode("const", 0.0)
        sum_zero = ASTNode("add", children=(ASTNode("const", 0.0), ASTNode("const", 0.0)))
        assert archive.add(_hypothesis(x, 2.0, (-1.0, 1.0)))
        assert archive.add(_hypothesis(sum_zero, 0.0, (-1.0, 1.0)))
        assert archive.add(_hypothesis(zero, 0.0, (-1.0, 1.0)))

        rows = archive.all_hypotheses()
        assert len(rows) == 3
        assert [row["train_mse"] for row in rows] == [0.0, 0.0, 2.0]
        assert archive.all_hypotheses(limit=1) == rows[:1]
        with pytest.raises(ValueError, match="limit must be positive"):
            archive.all_hypotheses(limit=0)
    finally:
        archive.close()


def test_single_point_pareto_front_uses_only_real_sqlite_candidates():
    x = np.asarray([-1.0, 0.0, 1.0], dtype=float)
    y = np.zeros_like(x)
    constant_zero = ASTNode("const", 0.0)
    redundant_zero = ASTNode(
        "add",
        children=(ASTNode("const", 0.0), ASTNode("const", 0.0)),
    )

    front, pool, committee, _selection, archived_count, tolerance, source = _refit_stage1b_archive(
        [constant_zero, redundant_zero], x, y, fit_rounds=0,
    )

    assert len(front) == 1
    assert len(pool) == archived_count == 2
    assert source == "sqlite_full_archive_fallback_single_point_pareto_front"
    assert len(committee) == 2
    assert tolerance == 0.02
    assert {canonical(tree) for tree in committee} <= {canonical(row_tree) for row_tree in (constant_zero, redundant_zero)}


@pytest.mark.parametrize(
    ("seed", "noise", "expected_active_fallback", "expected_random_fallback"),
    [
        # The active policy's strict Pareto front collapses before its final observation.
        (13, 0.0, True, False),
        # The active policy completes on its strict front, but evaluator-side random replay collapses.
        (9, 0.05, False, True),
    ],
)
def test_stage1c_solver_and_frozen_random_replay_handle_both_collapse_paths(
    tmp_path, seed, noise, expected_active_fallback, expected_random_fallback,
):
    artifact = tmp_path / f"product-oscillation-{seed}-{noise}.json"
    run_target("OG-PRODUCT-OSCILLATION", seed, noise, artifact, budget=23)
    evaluation = evaluate_artifact(artifact)

    active = json.loads(artifact.read_text(encoding="utf-8"))
    active_fallbacks = [
        row for row in active["committee_refit"]["history"]
        if row["committee_selection_source"] != "sqlite_pareto_front"
    ]
    random_fallbacks = [
        row for row in evaluation["random_refit_history"]
        if row["committee_selection_source"] != "sqlite_pareto_front"
    ]

    assert bool(active_fallbacks) is expected_active_fallback
    assert bool(random_fallbacks) is expected_random_fallback
    assert active["committee_archive"]["committee_selection_source"] in {
        "sqlite_pareto_front",
        "sqlite_full_archive_fallback_single_point_pareto_front",
    }
    assert evaluation["random_initial_refit"]["selected_committee_size"] >= 2
    assert evaluation["random_initial_refit"]["committee_selection_source"] in {
        "sqlite_pareto_front",
        "sqlite_full_archive_fallback_single_point_pareto_front",
    }
    assert len(active["observations"]) == 23
    assert len(active["active_query_log"]) == 15
    assert len(evaluation["random_query_log"]) == 15
    assert len(active["committee_hypotheses"]) >= 2
    assert evaluation["evaluation_protocol"]["query_budget_matched"] is True
    assert np.isfinite(evaluation["active_ood"]["mse"])
    assert np.isfinite(evaluation["random_ood"]["mse"])


def test_legacy_strict_pareto_artifact_schema_remains_replayable(tmp_path):
    artifact_path = tmp_path / "legacy-harmonic-seed1.json"
    run_target("OG-HARMONIC-MIXTURE", 1, 0.0, artifact_path, budget=23)
    artifact = json.loads(artifact_path.read_text(encoding="utf-8"))

    # Seed 1 is a previously completed strict-front smoke case. Recast its
    # metadata to the exact pre-fallback schema emitted by the original runner.
    archive = artifact["committee_archive"]
    assert archive["committee_selection_source"] == "sqlite_pareto_front"
    assert archive["source"] == "sqlite_pareto_front_after_iterative_refit"
    assert all(
        row["committee_selection_source"] == "sqlite_pareto_front"
        for row in artifact["committee_refit"]["history"]
    )
    assert len(artifact["pareto_hypotheses"]) == archive["pareto_front_size"]
    archive.pop("committee_selection_source")
    archive.pop("committee_candidate_pool_size")
    for row in artifact["committee_refit"]["history"]:
        row.pop("committee_selection_source")
        row.pop("committee_candidate_pool_size")
    artifact_path.write_text(json.dumps(artifact), encoding="utf-8")

    with pytest.raises(ValueError, match="provenance"):
        evaluate_artifact(artifact_path)
    evaluation = evaluate_legacy_artifact(artifact_path)
    assert evaluation["active_committee_provenance_validation"] == "legacy_strict_pareto_front_adapter"
    assert evaluation["compatibility_adapter"] == "evaluate_legacy_stage1c.py"
    assert len(evaluation["random_query_log"]) == 15
    assert len(evaluation["random_refit_history"]) == 15
    assert evaluation["random_initial_refit"]["committee_selection_source"] == "sqlite_pareto_front"
    assert all(
        row["committee_selection_source"] == "sqlite_pareto_front"
        for row in evaluation["random_refit_history"]
    )

    # Partial/mixed provenance must not be silently downgraded to legacy mode.
    artifact["committee_refit"]["history"][0]["committee_candidate_pool_size"] = 2
    artifact_path.write_text(json.dumps(artifact), encoding="utf-8")
    with pytest.raises(ValueError, match="provenance"):
        evaluate_legacy_artifact(artifact_path)
