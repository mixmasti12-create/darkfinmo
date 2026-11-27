from __future__ import annotations

import json
import math
import os
import random
import sqlite3
import subprocess
import sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / "src"
sys.path.insert(0, str(SRC))

from darkfinmo_discovery.active import seeded_disagreement_committee, select_max_disagreement
from darkfinmo_discovery.runner import _archive_path_for_output, _prepare_archive_path, discover_stage1b, discover_stage1c


class SyntheticSimulator:
    def __init__(self, task: str, seed: int = 17, noise: float = 0.05, budget: int = 100):
        self.task, self.rng, self.noise, self.budget, self.count = task, random.Random(seed), noise, budget, 0

    def query(self, x: float):
        if self.count >= self.budget:
            raise RuntimeError("Simulator query budget exhausted")
        self.count += 1
        if self.task == "1B":
            value, sigma = math.sin(x), 0.0
        elif self.task == "1C":
            value, sigma = (x * x if x <= 2.0 else 4.0 + 3.0 * (x - 2.0)), self.noise
        else:
            raise ValueError(self.task)
        return value + self.rng.gauss(0.0, sigma), self.count


def test_1b_disagreement_selects_distant_inputs_across_seeds(tmp_path):
    committee = seeded_disagreement_committee()
    first_x, first_score, predictions = select_max_disagreement(
        committee, np.linspace(-4.0, 4.0, 1601), list(np.linspace(-1.0, 1.0, 8)),
    )
    assert abs(first_x) > 2.0 and first_score > 1.0 and len(predictions) == 3

    # Keep each seed in a fresh interpreter so SymPy caches from earlier seeds
    # cannot make this multi-seed regression test pathologically slow.
    for seed in (1, 17, 42, 99):
        artifact = tmp_path / f"stage1b_seed{seed}.json"
        env = dict(os.environ)
        env["PYTHONPATH"] = str(SRC)
        run = subprocess.run(
            [sys.executable, "-m", "darkfinmo_discovery.runner", "--task", "1B",
             "--seed", str(seed), "--budget", "23", "--output", str(artifact)],
            cwd=ROOT, env=env, capture_output=True, text=True, timeout=180,
        )
        assert run.returncode == 0, run.stderr
        report = json.loads(artifact.read_text())
        assert report["run"]["queries_used"] == 23
        assert report["query_policy"]["initial_queries"] == 8
        assert report["query_policy"]["active_queries"] == 15
        refits = report["committee_refit"]
        assert refits["refit_count_after_initial_design"] == 15
        assert refits["final_observation_count"] == 23
        assert [row["observation_count"] for row in refits["history"]] == list(range(8, 24))
        assert [row["refit_observation_count_before_query"] for row in report["active_query_log"]] == list(range(8, 23))
        assert all(-3.0 <= row["x"] <= 3.0 for row in report["active_query_log"])
        observed = [row["x"] for row in report["observations"][:8]]
        for row in report["active_query_log"]:
            assert all(abs(row["x"] - prior) >= 0.12 for prior in observed)
            observed.append(row["x"])

def test_1b_committee_is_retrieved_from_sqlite_pareto_archive(tmp_path):
    artifact = tmp_path / "committee.json"
    env = dict(os.environ)
    env["PYTHONPATH"] = str(SRC)
    run = subprocess.run(
        [sys.executable, "-m", "darkfinmo_discovery.runner", "--task", "1B",
         "--seed", "17", "--budget", "23", "--output", str(artifact)],
        cwd=ROOT, env=env, capture_output=True, text=True, timeout=180,
    )
    assert run.returncode == 0, run.stderr
    report = json.loads(artifact.read_text())
    archive_path = artifact.with_name("committee_hypotheses.sqlite")
    metadata = report["committee_archive"]
    assert metadata["backend"] == "sqlite"
    assert metadata["source"] == "sqlite_pareto_front_after_iterative_refit"
    assert metadata["candidate_pool_size"] == 96
    assert metadata["unique_hypotheses_archived"] >= 2
    assert metadata["selected_committee_size"] >= 2
    assert archive_path.exists()
    with sqlite3.connect(archive_path) as connection:
        archived = {row[0] for row in connection.execute("SELECT canonical FROM hypotheses")}
        archived_count = connection.execute("SELECT COUNT(*) FROM hypotheses").fetchone()[0]
    assert archived_count == metadata["unique_hypotheses_archived"]
    committee = {row["canonical_expr"] for row in report["committee_hypotheses"]}
    assert committee <= archived
    assert "sin(x)" in committee
    assert report["committee_archive"]["final_training_observation_count"] == 23
    assert report["committee_refit"]["refit_count_after_initial_design"] == 15
    assert report["query_policy"]["name"] == "archive_pareto_iterative_refit_disagreement"
    assert len(report["committee_refit"]["history"]) == 16

def test_1b_cli_and_frozen_evaluator_use_matched_random_query_constraints(tmp_path):
    env = dict(os.environ)
    env["PYTHONPATH"] = str(SRC)
    artifact = tmp_path / "1b.json"
    run = subprocess.run(
        [sys.executable, "-m", "darkfinmo_discovery.runner", "--task", "1B", "--seed", "17",
         "--budget", "23", "--output", str(artifact)],
        cwd=ROOT, env=env, capture_output=True, text=True, timeout=180,
    )
    assert run.returncode == 0, run.stderr
    assert artifact.with_name("1b_hypotheses.sqlite").exists()
    evaluation = tmp_path / "1b_evaluation.json"
    scored = subprocess.run(
        [sys.executable, str(ROOT / "benchmark_private" / "evaluate_frozen.py"),
         str(artifact), "--task", "1B", "--output", str(evaluation)],
        cwd=ROOT, env=env, capture_output=True, text=True, timeout=180,
    )
    assert scored.returncode == 0, scored.stderr
    result = json.loads(evaluation.read_text())
    ablation = result["query_selection_ablation"]
    assert ablation["random_query_count"] == ablation["active_query_count"] == 15
    assert result["best_discovery_hypothesis"]["expression"] == "sin(x)"
    assert result["best_discovery_hypothesis"]["mse"] == 0.0
    comparison = result["post_refit_predictive_comparison"]
    assert comparison["active"]["refit_count_after_initial_design"] == 15
    assert comparison["matched_random"]["refit_count_after_initial_design"] == 15
    assert comparison["active"]["final_observation_count"] == 23
    assert comparison["matched_random"]["final_observation_count"] == 23
    assert math.isfinite(comparison["active"]["selected_model"]["mse"])
    assert math.isfinite(comparison["matched_random"]["selected_model"]["mse"])
    assert "lowest training MSE" in comparison["selection_rule"]
    assert result["evaluation_protocol"]["query_domain_disjoint_from_ood"] is True
    assert result["evaluation_protocol"]["compute_matched"] is False
    assert comparison["matched_random"]["query_observations"] and len(comparison["matched_random"]["query_observations"]) == 15

    artifact_report = json.loads(artifact.read_text())
    initial_xs = [row["x"] for row in artifact_report["observations"][:8]]
    random_xs = ablation["random_query_inputs"]
    assert len(random_xs) == 15
    assert all(-3.0 <= x <= 3.0 for x in random_xs)
    selected = list(initial_xs)
    for x in random_xs:
        assert all(abs(x - prior) >= 0.12 for prior in selected)
        selected.append(x)
    assert ablation["random_design_constraints"]["same_initial_observations_excluded"] is True
    assert ablation["random_design_constraints"]["same_minimum_separation"] == 0.12


def test_1c_boundary_is_stable_across_four_seeds_at_sigma_005():
    boundaries = []
    for seed in (1, 17, 42, 99):
        report = discover_stage1c(
            SyntheticSimulator("1C", seed=seed, noise=0.05, budget=40),
            seed=seed, budget=40, noise=0.05,
        )
        model = report["regime_analysis"]
        boundaries.append(model["estimated_boundary"])
        assert model["selected_model"] == "piecewise" and model["bic_advantage_for_piecewise"] > 6.0
    assert max(abs(value - 2.0) for value in boundaries) <= 0.12


def test_1c_high_noise_failure_is_retained():
    misses = 0
    for seed in (1, 17, 42, 99):
        report = discover_stage1c(
            SyntheticSimulator("1C", seed=seed, noise=0.15, budget=40),
            seed=seed, budget=40, noise=0.15,
        )
        misses += abs(report["regime_analysis"]["estimated_boundary"] - 2.0) > 0.12
    assert misses >= 1


def test_1c_cli_and_frozen_evaluator_score_boundary(tmp_path):
    env = dict(os.environ)
    env["PYTHONPATH"] = str(SRC)
    artifact = tmp_path / "1c.json"
    run = subprocess.run(
        [sys.executable, "-m", "darkfinmo_discovery.runner", "--task", "1C", "--seed", "17",
         "--budget", "40", "--noise", "0.05", "--output", str(artifact)],
        cwd=ROOT, env=env, capture_output=True, text=True, timeout=180,
    )
    assert run.returncode == 0, run.stderr
    evaluation = tmp_path / "1c_evaluation.json"
    scored = subprocess.run(
        [sys.executable, str(ROOT / "benchmark_private" / "evaluate_frozen.py"),
         str(artifact), "--task", "1C", "--output", str(evaluation)],
        cwd=ROOT, env=env, capture_output=True, text=True, timeout=180,
    )
    assert scored.returncode == 0, scored.stderr
    result = json.loads(evaluation.read_text())
    assert result["boundary_within_two_percent_target"] is True
    assert result["holdout_scores"]["piecewise_regime_model"]["mse"] < result["holdout_scores"]["global_cubic_baseline"]["mse"]


def test_archive_paths_are_isolated_per_artifact(tmp_path):
    first = _archive_path_for_output(tmp_path / "first.json")
    second = _archive_path_for_output(tmp_path / "second.json")
    assert first != second and first.name == "first_hypotheses.sqlite" and second.name == "second_hypotheses.sqlite"


def test_reused_artifact_path_starts_with_fresh_archive(tmp_path):
    artifact = tmp_path / "repeat.json"
    ledger = _archive_path_for_output(artifact)
    ledger.write_text("old ledger")
    Path(str(ledger) + "-wal").write_text("old wal")
    prepared = _prepare_archive_path(artifact)
    assert prepared == ledger and not ledger.exists() and not Path(str(ledger) + "-wal").exists()
