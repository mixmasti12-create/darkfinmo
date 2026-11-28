from __future__ import annotations

import json
import math
import os
import random
import subprocess
import sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / "src"
sys.path.insert(0, str(SRC))

from darkfinmo_discovery.ast_ops import ASTNode, evaluate
from darkfinmo_discovery.runner import discover, discover_stage1b


class StepSimulator:
    """Synthetic discontinuous target; truth remains outside solver source."""

    def __init__(self, seed: int = 17, noise: float = 0.05, budget: int = 40):
        self.rng = random.Random(seed)
        self.noise = noise
        self.remaining = budget
        self.count = 0

    def query(self, x: float) -> tuple[float, int]:
        if self.remaining <= 0:
            raise RuntimeError("Step simulator query budget exhausted")
        self.remaining -= 1
        self.count += 1
        value = 0.0 if x <= 2.0 else 1.0
        return value + self.rng.gauss(0.0, self.noise), self.count


def frozen_step_split() -> tuple[np.ndarray, np.ndarray]:
    xs = np.concatenate([np.linspace(-5.0, -3.1, 40), np.linspace(3.1, 5.0, 40)])
    ys = np.asarray([0.0 if x <= 2.0 else 1.0 for x in xs], dtype=float)
    return xs, ys


def test_stage1a_smooth_search_does_not_recover_step():
    report = discover(
        StepSimulator(seed=17, noise=0.05, budget=40),
        seed=17, budget=40, archive_path=":memory:",
    )
    xs, actual = frozen_step_split()
    scores = []
    for hypothesis in report["pareto_hypotheses"]:
        tree = ASTNode.from_dict(hypothesis["ast"])
        scores.append(float(np.mean((evaluate(tree, xs) - actual) ** 2)))
    assert report["run"]["queries_used"] == 40
    assert scores
    assert min(scores) > 0.1


def test_stage1b_archive_committee_does_not_recover_step():
    report = discover_stage1b(
        StepSimulator(seed=17, noise=0.0, budget=23),
        seed=17, budget=23,
    )
    xs, actual = frozen_step_split()
    scores = []
    for hypothesis in report["committee_hypotheses"]:
        tree = ASTNode.from_dict(hypothesis["ast"])
        scores.append(float(np.mean((evaluate(tree, xs) - actual) ** 2)))
    assert report["run"]["queries_used"] == 23
    assert report["committee_archive"]["source"] == "sqlite_pareto_front_after_iterative_refit"
    assert 2 <= len(report["committee_hypotheses"]) <= 6
    assert 0.3 < min(scores) < 0.45
    assert report["committee_refit"]["refit_count_after_initial_design"] == 15
    observed = [row["x"] for row in report["observations"][:8]]
    for row in report["active_query_log"]:
        assert all(abs(row["x"] - prior) >= 0.12 for prior in observed)
        observed.append(row["x"])


def test_stage1c_step_cli_and_frozen_evaluator_record_boundary_miss(tmp_path):
    env = dict(os.environ)
    env["PYTHONPATH"] = str(SRC)
    artifact = tmp_path / "step.json"
    run = subprocess.run(
        [sys.executable, "-m", "darkfinmo_discovery.runner", "--task", "1C-step",
         "--seed", "17", "--budget", "40", "--noise", "0.05", "--output", str(artifact)],
        cwd=ROOT, env=env, capture_output=True, text=True, timeout=180,
    )
    assert run.returncode == 0, run.stderr
    evaluation_path = tmp_path / "step_evaluation.json"
    scored = subprocess.run(
        [sys.executable, str(ROOT / "benchmark_private" / "evaluate_frozen.py"),
         str(artifact), "--task", "1C-step", "--output", str(evaluation_path)],
        cwd=ROOT, env=env, capture_output=True, text=True, timeout=180,
    )
    assert scored.returncode == 0, scored.stderr
    evaluation = json.loads(evaluation_path.read_text())
    assert evaluation["boundary_within_two_percent_target"] is False
    assert evaluation["absolute_boundary_error"] > evaluation["two_percent_training_span_tolerance"]
    assert evaluation["holdout_scores"]["piecewise_regime_model"]["mse"] > 0.4
