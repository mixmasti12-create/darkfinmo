from __future__ import annotations

import math
import sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))
sys.path.insert(0, str(ROOT / "benchmark_private"))

import evaluate_stage1c_suite as frozen
import run_stage1c_sweep as stage1c_sweep
from oracle_sim import truth as oracle_truth
from stage1c_registry import (
    EXPANSION_SEEDS,
    INITIAL_SEEDS,
    NOISE_TRACKS,
    OOD_INTERVALS,
    TARGETS,
    TRAIN_DOMAIN,
    target_ids,
    target_value,
    validate_registry,
)


def test_registered_target_ids_are_distinct_from_legacy_1c_tasks():
    legacy = {"1A", "1B", "1C", "1C-step"}
    assert len(target_ids()) == 4
    assert not (set(target_ids()) & legacy)
    assert set(target_ids()) == {
        "OG-HARMONIC-MIXTURE",
        "OG-MODULATED-TRIG",
        "OG-PRODUCT-OSCILLATION",
        "OG-POLY-TRIG-MIXTURE",
    }


def test_registry_forms_are_finite_and_frozen():
    validate_registry()
    assert TARGETS["OG-HARMONIC-MIXTURE"]["formula"] == "sin(x) + 0.25*sin(3*x) + 0.03*tanh(2.5*x)"
    assert TARGETS["OG-MODULATED-TRIG"]["formula"] == "(1 + 0.20*tanh(0.7*x))*sin(1.40*x)"
    assert TARGETS["OG-PRODUCT-OSCILLATION"]["formula"] == "sin(x)*atan(1.70*x) + 0.10*cos(0.30*x)"
    assert TARGETS["OG-POLY-TRIG-MIXTURE"]["formula"] == "0.15*x**2 + sin(1.30*x) + 0.04*tanh(2*x)"
    assert math.isclose(
        target_value("OG-HARMONIC-MIXTURE", math.pi / 2),
        0.75 + 0.03 * math.tanh(2.5 * math.pi / 2),
        abs_tol=1e-12,
    )
    assert target_value("OG-MODULATED-TRIG", 0.0) == 0.0
    assert math.isclose(target_value("OG-PRODUCT-OSCILLATION", 0.0), 0.10, abs_tol=1e-12)
    assert math.isclose(target_value("OG-POLY-TRIG-MIXTURE", 0.0), 0.0, abs_tol=1e-12)
    for target_id in target_ids():
        values = [target_value(target_id, x) for x in np.linspace(-5, 5, 101)]
        assert all(math.isfinite(value) for value in values)


def test_frozen_ood_intervals_are_outside_training_domain():
    for left, right in OOD_INTERVALS:
        assert left < right
        assert right < TRAIN_DOMAIN[0] or left > TRAIN_DOMAIN[1]


def test_seed_and_noise_schedules_are_pre_registered():
    assert INITIAL_SEEDS == tuple(range(1, 31))
    assert EXPANSION_SEEDS == tuple(range(31, 61))
    assert NOISE_TRACKS == (0.0, 0.05)


def test_compute_budgeted_random_control_scores_full_grid_before_random_choice(monkeypatch):
    calls = []

    def fake_disagreement(committee, xs):
        calls.append(len(xs))
        return np.arange(len(xs), dtype=float), np.zeros((len(committee), len(xs)))

    monkeypatch.setattr(frozen, "committee_disagreement", fake_disagreement)
    grid = np.linspace(-3.0, 3.0, 1201)
    committee = [object(), object(), object()]
    query, score, evaluations = frozen._uniform_query_after_full_grid(
        committee, grid, [-1.0, 0.0, 1.0], np.random.default_rng(17),
    )
    assert calls == [1201]
    assert -3.0 <= query <= 3.0
    assert all(abs(query - previous) >= 0.12 for previous in (-1.0, 0.0, 1.0))
    assert score == float(np.argmin(np.abs(grid - query)))
    assert evaluations == 1201 * 3


def test_pairwise_tie_win_and_loss_rules_are_fixed():
    assert frozen.paired_outcome(1.0, 1.005)["outcome"] == "tie"
    assert frozen.paired_outcome(1.0, 1.02)["outcome"] == "active_win"
    assert frozen.paired_outcome(1.02, 1.0)["outcome"] == "random_win"
    assert frozen.paired_outcome(0.0, 0.0)["outcome"] == "tie"
    assert frozen.paired_outcome(0.0, 1e-9)["outcome"] == "tie"


def test_bootstrap_interval_is_deterministic_and_paired():
    values = [0.1, -0.05, 0.0, 0.2, -0.1]
    first = frozen.bootstrap_mean_ci(values, n_resamples=1000, seed=1234)
    second = frozen.bootstrap_mean_ci(values, n_resamples=1000, seed=1234)
    assert first == second
    assert len(first) == 2 and first[0] <= first[1]


def test_seed_expansion_occurs_only_when_30_seed_ci_contains_zero():
    assert frozen.expansion_seeds(30, [-0.01, 0.02]) == list(EXPANSION_SEEDS)
    assert frozen.expansion_seeds(30, [0.0, 0.02]) == list(EXPANSION_SEEDS)
    assert frozen.expansion_seeds(30, [-0.02, 0.0]) == list(EXPANSION_SEEDS)
    assert frozen.expansion_seeds(30, [0.001, 0.02]) == []
    assert frozen.expansion_seeds(60, [-0.01, 0.02]) == []
    assert frozen.expansion_seeds(29, [-0.01, 0.02]) == []


def test_track_summary_uses_declared_ties_and_expansion_rule():
    rows = [
        {"seed": 1, "noise_sigma": 0.05, "active_ood": {"mse": 0.10, "nmse": 0.20}, "random_ood": {"mse": 0.11, "nmse": 0.22}},
        {"seed": 2, "noise_sigma": 0.05, "active_ood": {"mse": 0.20, "nmse": 0.30}, "random_ood": {"mse": 0.20, "nmse": 0.30}},
        {"seed": 3, "noise_sigma": 0.05, "active_ood": {"mse": 0.30, "nmse": 0.40}, "random_ood": {"mse": 0.28, "nmse": 0.36}},
    ]
    summary = frozen.summarize_track(rows)
    assert summary["active_wins"] == 1
    assert summary["random_wins"] == 1
    assert summary["ties"] == 1
    assert summary["seed_count"] == 3
    assert len(summary["per_seed_results"]) == 3
    assert summary["per_seed_results"][0]["outcome"] == "active_win"
    assert math.isclose(summary["mean_active_ood_nmse"], 0.30, abs_tol=1e-12)
    assert math.isclose(summary["mean_random_ood_nmse"], (0.22 + 0.30 + 0.36) / 3, abs_tol=1e-12)
    assert len(summary["paired_nmse_improvement_bootstrap_95_ci"]) == 2
    assert summary["expansion_seeds"] == []



def test_private_oracle_routes_new_targets_without_reusing_legacy_ids():
    for target_id in target_ids():
        x = -2.35
        assert math.isclose(oracle_truth(target_id, x), target_value(target_id, x), abs_tol=1e-12)
    assert oracle_truth("1C", 1.5) == 1.5 ** 2
    assert oracle_truth("1C-step", 2.5) == 1.0



def test_solver_runner_imports_only_public_protocol_config():
    runner_path = ROOT / "benchmark_private" / "run_stage1c_suite.py"
    config_path = ROOT / "benchmark_private" / "stage1c_config.py"
    runner_source = runner_path.read_text(encoding="utf-8")
    config_source = config_path.read_text(encoding="utf-8")
    assert "stage1c_registry" not in runner_source
    assert "target_value" not in runner_source
    assert "FORMULAS" not in config_source
    assert "def target_value" not in config_source
    assert "description" not in config_source
    assert "family" not in config_source
    assert "OOD_INTERVALS" not in config_source
    assert "OOD_POINTS_PER_INTERVAL" not in config_source
    assert "BOOTSTRAP" not in config_source
    assert "INITIAL_SEEDS" not in config_source
    assert "stage1c_config" in runner_source



def test_sweep_manifest_pins_all_protocol_and_algorithm_sources():
    hashes = stage1c_sweep.pinned_source_hashes()
    assert set(stage1c_sweep.SOURCE_PATHS) == set(hashes)
    assert "tests/test_stage1c_suite.py" not in stage1c_sweep.SOURCE_PATHS
    assert "tests/test_stage1c_suite.py" in stage1c_sweep.VALIDATION_SOURCE_PATHS
    assert len(hashes) >= 15
    assert all(len(value) == 64 for value in hashes.values())
    assert all(set(value) <= set("0123456789abcdef") for value in hashes.values())


def test_sweep_registry_creates_exact_initial_case_count():
    cases = stage1c_sweep.build_cases(INITIAL_SEEDS)
    assert len(cases) == 4 * 2 * 30
    assert len({stage1c_sweep.case_key(row) for row in cases}) == len(cases)
    assert {row["noise"] for row in cases} == {0.0, 0.05}
    assert {row["target_id"] for row in cases} == set(TARGETS)



def test_test_hashes_are_recorded_separately_from_resume_blocking_sources():
    execution_hashes = stage1c_sweep.pinned_source_hashes()
    validation_hashes = stage1c_sweep.validation_source_hashes()
    assert "tests/test_stage1c_suite.py" not in execution_hashes
    assert set(validation_hashes) == set(stage1c_sweep.VALIDATION_SOURCE_PATHS)
    assert all(len(value) == 64 for value in validation_hashes.values())
