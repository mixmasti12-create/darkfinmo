from __future__ import annotations

import argparse
import json
import math
import random
import time
from pathlib import Path
import sys

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))

from darkfinmo_discovery.active import committee_disagreement
from darkfinmo_discovery.ast_ops import ASTNode, canonical, evaluate
from darkfinmo_discovery.runner import _refit_stage1b_archive, _stage1b_candidates
from stage1c_registry import (
    BOOTSTRAP_CONFIDENCE,
    BOOTSTRAP_RESAMPLES,
    BOOTSTRAP_SEED,
    CANDIDATE_GRID_POINTS,
    CANDIDATE_POOL_SIZE,
    EXPANSION_SEEDS,
    EXPAND_WHEN_CI_INCLUDES_ZERO,
    INITIAL_DOMAIN,
    INITIAL_OBSERVATIONS,
    MIN_QUERY_SEPARATION,
    OOD_INTERVALS,
    OOD_POINTS_PER_INTERVAL,
    PROTOCOL_ID,
    QUERY_BUDGET,
    TARGETS,
    TIE_ABSOLUTE_TOLERANCE,
    TIE_RELATIVE_TOLERANCE,
    TRAIN_DOMAIN,
    target_value,
)


def _eligible_indices(grid: np.ndarray, blocked: list[float]) -> np.ndarray:
    mask = np.ones(grid.shape, dtype=bool)
    for prior in blocked:
        mask &= np.abs(grid - float(prior)) >= MIN_QUERY_SEPARATION
    indices = np.flatnonzero(mask)
    if len(indices) == 0:
        raise ValueError("No admissible query locations remain under the registered spacing rule")
    return indices


def _uniform_query_after_full_grid(committee, grid: np.ndarray, blocked: list[float], rng) -> tuple[float, float, int]:
    """Score the full candidate grid, then ignore scores when choosing uniformly."""
    scores, _ = committee_disagreement(committee, grid)
    eligible = _eligible_indices(grid, blocked)
    index = int(rng.choice(eligible))
    return float(grid[index]), float(scores[index]), int(len(grid) * len(committee))


def _metrics(prediction: np.ndarray, actual: np.ndarray) -> dict:
    mse = float(np.mean((prediction - actual) ** 2))
    variance = float(np.mean((actual - float(np.mean(actual))) ** 2))
    return {"mse": mse, "nmse": mse / max(variance, 1e-12)}


def _score_committee(rows: list[dict], train_x: np.ndarray, train_y: np.ndarray,
                     ood_x: np.ndarray, actual: np.ndarray) -> dict:
    scored = []
    for raw in rows:
        tree = ASTNode.from_dict(raw["ast"])
        train_prediction = evaluate(tree, train_x)
        if not np.all(np.isfinite(train_prediction)):
            raise ValueError("A retained Stage 1C hypothesis produced non-finite training predictions")
        scored.append({
            "expression": raw["canonical_expr"],
            "complexity": int(raw["complexity"]),
            "train_mse": float(np.mean((train_prediction - train_y) ** 2)),
            "tree": tree,
        })
    if not scored:
        raise ValueError("The final committee is empty")
    scored.sort(key=lambda row: (row["train_mse"], row["complexity"], row["expression"]))
    # Freeze model selection on training data before touching any OOD values.
    selected = scored[0]
    ood_prediction = evaluate(selected["tree"], ood_x)
    if not np.all(np.isfinite(ood_prediction)):
        raise ValueError("The training-selected Stage 1C model produced non-finite OOD predictions")
    selected_model = {
        "expression": selected["expression"],
        "complexity": selected["complexity"],
        "train_mse": selected["train_mse"],
        **_metrics(ood_prediction, actual),
    }
    training_scores = [
        {key: value for key, value in row.items() if key != "tree"}
        for row in scored
    ]
    return {
        "selection_rule": "lowest training MSE, then complexity, then canonical expression",
        "selected_model": selected_model,
        "committee_training_scores": training_scores,
    }


def paired_outcome(active_mse: float, random_mse: float) -> dict:
    """Positive improvement favours active; threshold is fixed before any sweep."""
    active_mse, random_mse = float(active_mse), float(random_mse)
    if not (math.isfinite(active_mse) and math.isfinite(random_mse)):
        raise ValueError("Paired MSE values must be finite")
    improvement = random_mse - active_mse
    tie_tolerance = max(
        TIE_ABSOLUTE_TOLERANCE,
        TIE_RELATIVE_TOLERANCE * max(abs(active_mse), abs(random_mse)),
    )
    if improvement > tie_tolerance:
        outcome = "active_win"
    elif improvement < -tie_tolerance:
        outcome = "random_win"
    else:
        outcome = "tie"
    return {
        "random_minus_active_mse": improvement,
        "tie_tolerance": tie_tolerance,
        "outcome": outcome,
    }


def bootstrap_mean_ci(values: list[float], *, n_resamples: int = BOOTSTRAP_RESAMPLES,
                      seed: int = BOOTSTRAP_SEED,
                      confidence: float = BOOTSTRAP_CONFIDENCE) -> list[float]:
    if not values:
        raise ValueError("At least one paired result is required for bootstrap")
    if n_resamples < 100 or not 0.0 < confidence < 1.0:
        raise ValueError("Invalid bootstrap configuration")
    array = np.asarray(values, dtype=float)
    if not np.all(np.isfinite(array)):
        raise ValueError("Bootstrap values must be finite")
    rng = np.random.default_rng(seed)
    samples = rng.choice(array, size=(n_resamples, len(array)), replace=True).mean(axis=1)
    alpha = (1.0 - confidence) / 2.0
    low, high = np.quantile(samples, [alpha, 1.0 - alpha])
    return [float(low), float(high)]


def expansion_seeds(seed_count: int, confidence_interval: list[float]) -> list[int]:
    """Expand only from the pre-registered 30-seed stage when its CI contains zero."""
    if seed_count != len(range(1, 31)):
        return []
    low, high = (float(confidence_interval[0]), float(confidence_interval[1]))
    if low > high:
        raise ValueError("Bootstrap confidence interval is reversed")
    includes_zero = low <= 0.0 <= high
    if EXPAND_WHEN_CI_INCLUDES_ZERO and includes_zero:
        return list(EXPANSION_SEEDS)
    return []


def summarize_track(rows: list[dict]) -> dict:
    if not rows:
        raise ValueError("Cannot summarize an empty Stage 1C track")
    paired = [
        paired_outcome(row["active_ood"]["mse"], row["random_ood"]["mse"])
        for row in rows
    ]
    deltas = [item["random_minus_active_mse"] for item in paired]
    nmse_deltas = [
        float(row["random_ood"]["nmse"]) - float(row["active_ood"]["nmse"])
        for row in rows
    ]
    ci = bootstrap_mean_ci(deltas)
    nmse_ci = bootstrap_mean_ci(nmse_deltas, seed=BOOTSTRAP_SEED + 1)
    counts = {
        "active_wins": sum(item["outcome"] == "active_win" for item in paired),
        "random_wins": sum(item["outcome"] == "random_win" for item in paired),
        "ties": sum(item["outcome"] == "tie" for item in paired),
    }
    per_seed = []
    for row, result in zip(rows, paired):
        per_seed.append({
            "seed": int(row["seed"]),
            "noise_sigma": float(row["noise_sigma"]),
            "active_ood_mse": float(row["active_ood"]["mse"]),
            "random_ood_mse": float(row["random_ood"]["mse"]),
            "active_ood_nmse": float(row["active_ood"]["nmse"]),
            "random_ood_nmse": float(row["random_ood"]["nmse"]),
            **result,
        })
    return {
        "seed_count": len(rows),
        "per_seed_results": per_seed,
        **counts,
        "mean_active_ood_mse": float(np.mean([row["active_ood"]["mse"] for row in rows])),
        "mean_random_ood_mse": float(np.mean([row["random_ood"]["mse"] for row in rows])),
        "mean_random_minus_active_mse": float(np.mean(deltas)),
        "paired_improvement_bootstrap_95_ci": ci,
        "mean_active_ood_nmse": float(np.mean([row["active_ood"]["nmse"] for row in rows])),
        "mean_random_ood_nmse": float(np.mean([row["random_ood"]["nmse"] for row in rows])),
        "mean_random_minus_active_nmse": float(np.mean(nmse_deltas)),
        "paired_nmse_improvement_bootstrap_95_ci": nmse_ci,
        "expansion_required": bool(expansion_seeds(len(rows), ci)),
        "expansion_seeds": expansion_seeds(len(rows), ci),
        "tie_rule": {
            "absolute_tolerance": TIE_ABSOLUTE_TOLERANCE,
            "relative_tolerance": TIE_RELATIVE_TOLERANCE,
            "formula": "tie when |random_mse-active_mse| <= max(1e-8, 0.01*max(active_mse, random_mse))",
        },
        "bootstrap": {
            "method": "paired percentile bootstrap over per-seed random-minus-active MSE",
            "resamples": BOOTSTRAP_RESAMPLES,
            "confidence": BOOTSTRAP_CONFIDENCE,
            "seed": BOOTSTRAP_SEED,
        },
    }


def evaluate_artifact(path: Path) -> dict:
    evaluation_started = time.perf_counter()
    artifact = json.loads(path.read_text(encoding="utf-8"))
    meta = artifact.get("benchmark", {})
    target_id = meta.get("target_id")
    if meta.get("protocol_id") != PROTOCOL_ID or target_id not in TARGETS:
        raise ValueError("Artifact is not a registered Stage 1C out-of-grammar run")
    seed = int(artifact["run"]["seed"])
    noise = float(meta["noise_sigma"])
    if not 1 <= seed <= 60:
        raise ValueError("Seed is outside the pre-registered 1–60 schedule")
    if noise not in (0.0, 0.05):
        raise ValueError("Artifact noise track is not pre-registered")
    if artifact.get("run", {}).get("task") != target_id:
        raise ValueError("Run task and registered target ID do not match")
    if artifact.get("run", {}).get("engine_task") != "1B-closed-loop-refit":
        raise ValueError("Artifact was not generated by the registered closed-loop refit engine")
    expected_meta = {
        "training_domain": list(TRAIN_DOMAIN),
        "initial_observations": INITIAL_OBSERVATIONS,
        "total_observation_budget": QUERY_BUDGET,
        "active_queries": QUERY_BUDGET - INITIAL_OBSERVATIONS,
        "candidate_grid_points": CANDIDATE_GRID_POINTS,
        "candidate_pool_size": CANDIDATE_POOL_SIZE,
        "minimum_query_separation": MIN_QUERY_SEPARATION,
    }
    for key, expected in expected_meta.items():
        if meta.get(key) != expected:
            raise ValueError(f"Stage 1C artifact protocol field {key!r} does not match registration")
    observations = artifact.get("observations", [])
    if len(observations) != QUERY_BUDGET:
        raise ValueError("Stage 1C artifact does not contain the fixed 23 observations")
    if [int(row.get("query_index", -1)) for row in observations] != list(range(1, QUERY_BUDGET + 1)):
        raise ValueError("Observation query indices are missing, duplicated or out of order")
    active_log = artifact.get("active_query_log", [])
    if len(active_log) != QUERY_BUDGET - INITIAL_OBSERVATIONS:
        raise ValueError("Stage 1C artifact has an unexpected active-query count")
    history = artifact.get("committee_refit", {}).get("history", [])
    if [row.get("observation_count") for row in history] != list(range(INITIAL_OBSERVATIONS, QUERY_BUDGET + 1)):
        raise ValueError("Active refit history does not cover every registered observation")
    refit_info = artifact.get("committee_refit", {})
    if refit_info.get("strategy") != "refit_fixed_candidate_pool_after_every_observation":
        raise ValueError("Artifact does not declare the registered iterative refit strategy")
    if (
        refit_info.get("initial_fit_rounds") != 8
        or refit_info.get("subsequent_fit_rounds") != 3
        or refit_info.get("refit_count_after_initial_design") != QUERY_BUDGET - INITIAL_OBSERVATIONS
        or refit_info.get("final_observation_count") != QUERY_BUDGET
    ):
        raise ValueError("Artifact refit schedule differs from the pre-registered Stage 1C schedule")
    policy = artifact.get("query_policy", {})
    if (
        policy.get("name") != "archive_pareto_iterative_refit_disagreement"
        or policy.get("initial_queries") != INITIAL_OBSERVATIONS
        or policy.get("active_queries") != QUERY_BUDGET - INITIAL_OBSERVATIONS
        or policy.get("candidate_domain") != list(TRAIN_DOMAIN)
        or policy.get("minimum_separation") != MIN_QUERY_SEPARATION
    ):
        raise ValueError("Artifact query policy differs from the pre-registered Stage 1C policy")
    archive_meta = artifact.get("committee_archive", {})
    if (
        archive_meta.get("backend") != "sqlite"
        or archive_meta.get("candidate_pool_size") != CANDIDATE_POOL_SIZE
        or archive_meta.get("final_training_observation_count") != QUERY_BUDGET
        or archive_meta.get("selected_committee_size", 0) < 2
    ):
        raise ValueError("Artifact final committee archive does not meet registered criteria")

    provenance_fields = ("committee_selection_source", "committee_candidate_pool_size")
    has_new_archive_provenance = any(field in archive_meta for field in provenance_fields)
    has_new_history_provenance = any(
        any(field in row for field in provenance_fields) for row in history
    )
    legacy_strict_pareto_artifact = (
        archive_meta.get("source") == "sqlite_pareto_front_after_iterative_refit"
        and not has_new_archive_provenance
        and not has_new_history_provenance
    )

    if legacy_strict_pareto_artifact:
        # The 229 initial slices produced before the committee-fallback patch
        # predate explicit source/pool fields. Accept that schema only when
        # every recorded active refit demonstrably used a >=2-member strict
        # Pareto front and the final archive still reports the legacy source.
        legacy_front_size = int(archive_meta.get("pareto_front_size", 0))
        archived_front = artifact.get("pareto_hypotheses", [])
        if legacy_front_size < 2 or len(archived_front) != legacy_front_size:
            raise ValueError("Legacy committee provenance does not prove a complete strict Pareto front")
        if any(
            row.get("candidate_pool_size") != CANDIDATE_POOL_SIZE
            or int(row.get("pareto_front_size", 0)) < 2
            or int(row.get("selected_committee_size", 0)) < 2
            for row in history
        ):
            raise ValueError("Legacy refit history does not prove strict Pareto committee selection")
        active_committee_provenance_validation = "legacy_strict_pareto_front"
    else:
        def valid_committee_provenance(row: dict) -> bool:
            front_size = int(row.get("pareto_front_size", -1))
            pool_size = int(row.get("committee_candidate_pool_size", -1))
            source = row.get("committee_selection_source")
            if int(row.get("selected_committee_size", 0)) < 2 or pool_size < 2 or front_size < 1:
                return False
            if source == "sqlite_pareto_front":
                return front_size >= 2 and pool_size == front_size
            if source == "sqlite_full_archive_fallback_single_point_pareto_front":
                return front_size == 1 and pool_size >= 2
            return False

        if not valid_committee_provenance(archive_meta):
            raise ValueError("Final committee selection source or Pareto/archive size provenance is invalid")
        if archive_meta.get("source") != (
            "sqlite_pareto_front_after_iterative_refit"
            if archive_meta.get("committee_selection_source") == "sqlite_pareto_front"
            else "sqlite_pareto_front_with_sqlite_archive_diversity_fallback"
        ):
            raise ValueError("Final committee archive source label disagrees with selection provenance")
        if any(
            row.get("candidate_pool_size") != CANDIDATE_POOL_SIZE
            or not valid_committee_provenance(row)
            for row in history
        ):
            raise ValueError("A refit history entry has invalid candidate or committee provenance")
        active_committee_provenance_validation = "explicit_sqlite_committee_provenance"

    ood_x = np.asarray(
        np.concatenate([
            np.linspace(left, right, OOD_POINTS_PER_INTERVAL)
            for left, right in OOD_INTERVALS
        ]),
        dtype=float,
    )
    actual = np.asarray([target_value(target_id, float(x)) for x in ood_x], dtype=float)
    train_x = np.asarray([float(row["x"]) for row in observations], dtype=float)
    train_y = np.asarray([float(row["y"]) for row in observations], dtype=float)
    if not np.all(np.isfinite(train_x)) or not np.all(np.isfinite(train_y)):
        raise ValueError("Training observations contain non-finite values")
    grid = np.linspace(TRAIN_DOMAIN[0], TRAIN_DOMAIN[1], CANDIDATE_GRID_POINTS)
    initial_rows = observations[:INITIAL_OBSERVATIONS]
    initial_x = [float(row["x"]) for row in initial_rows]
    expected_initial_x = np.linspace(INITIAL_DOMAIN[0], INITIAL_DOMAIN[1], INITIAL_OBSERVATIONS)
    if not np.allclose(initial_x, expected_initial_x, rtol=0.0, atol=1e-12):
        raise ValueError("Initial design differs from the registered eight-point design")
    active_x = [float(row["x"]) for row in active_log]
    if not np.allclose(train_x[INITIAL_OBSERVATIONS:], active_x, rtol=0.0, atol=1e-12):
        raise ValueError("Active query log and solver observation trajectory disagree")
    for offset, row in enumerate(active_log):
        query_x = active_x[offset]
        if not TRAIN_DOMAIN[0] <= query_x <= TRAIN_DOMAIN[1]:
            raise ValueError("Active query escaped the registered training domain")
        if float(row.get("observed_y", math.nan)) != train_y[INITIAL_OBSERVATIONS + offset]:
            raise ValueError("Active query log response differs from the solver observation")
        if int(row.get("query_index", -1)) != INITIAL_OBSERVATIONS + offset + 1:
            raise ValueError("Active query log indices are not sequential")
        if int(row.get("refit_observation_count_before_query", -1)) != INITIAL_OBSERVATIONS + offset:
            raise ValueError("Active query did not use the expected pre-query refit")
        if int(row.get("post_refit_observation_count", -1)) != INITIAL_OBSERVATIONS + offset + 1:
            raise ValueError("Active query did not record its post-observation refit")
        if int(row.get("post_refit_committee_size", -1)) != int(history[offset + 1].get("selected_committee_size", -2)):
            raise ValueError("Active query committee provenance does not match refit history")
        if len(row.get("committee_predictions", [])) != int(history[offset].get("selected_committee_size", -1)):
            raise ValueError("Active query disagreement predictions do not match the pre-query committee")
        if int(row.get("committee_generation", -1)) != offset:
            raise ValueError("Active query committee generation is not sequential")
        nearest = int(np.argmin(np.abs(grid - query_x)))
        if abs(float(grid[nearest]) - query_x) > 1e-12:
            raise ValueError("Active query is not a point on the registered candidate grid")
        if any(abs(query_x - previous) < MIN_QUERY_SEPARATION - 1e-12 for previous in initial_x + active_x[:offset]):
            raise ValueError("Active query violates the registered minimum separation")
    oracle_rng = random.Random(seed)
    for row in observations:
        expected_y = target_value(target_id, float(row["x"])) + oracle_rng.gauss(0.0, noise)
        if not math.isclose(float(row["y"]), expected_y, rel_tol=1e-10, abs_tol=1e-10):
            raise ValueError("Solver observation does not match the registered target/oracle noise stream")
    for left, right in OOD_INTERVALS:
        if any(left <= x <= right for x in active_x + initial_x):
            raise ValueError("A training observation overlaps the frozen OOD region")

    active_model = _score_committee(
        artifact.get("committee_hypotheses", []), train_x, train_y, ood_x, actual,
    )

    candidate_count = int(meta.get("candidate_pool_size", CANDIDATE_POOL_SIZE))
    if candidate_count != CANDIDATE_POOL_SIZE:
        raise ValueError("Candidate pool size differs from the pre-registered value")
    random_replay_started = time.perf_counter()
    candidates = _stage1b_candidates(seed, candidate_count)
    random_observations = [
        (float(row["x"]), float(row["y"]), int(row["query_index"]))
        for row in initial_rows
    ]
    random_train_x = np.asarray([row[0] for row in random_observations], dtype=float)
    random_train_y = np.asarray([row[1] for row in random_observations], dtype=float)
    random_front, random_candidates, random_committee, _, _, random_initial_tolerance, random_initial_source = _refit_stage1b_archive(
        candidates, random_train_x, random_train_y, fit_rounds=8,
    )
    random_initial_refit = {
        "observation_count": INITIAL_OBSERVATIONS,
        "selected_committee_size": len(random_committee),
        "selection_loss_tolerance": random_initial_tolerance,
        "pareto_front_size": len(random_front),
        "committee_candidate_pool_size": len(random_candidates),
        "committee_selection_source": random_initial_source,
    }
    query_rng = np.random.default_rng(seed + 161803)
    noise_rng = random.Random(seed)
    for _ in range(INITIAL_OBSERVATIONS):
        noise_rng.gauss(0.0, noise)

    random_query_log = []
    random_refit_history = []
    random_score_evaluations = []
    active_score_evaluations = [
        int(row["selected_committee_size"]) * CANDIDATE_GRID_POINTS
        for row in history[:-1]
    ]
    blocked = list(initial_x)
    for offset in range(QUERY_BUDGET - INITIAL_OBSERVATIONS):
        # Deliberately score every admissible location before drawing uniformly.
        query_x, score_at_random_point, score_evaluations = _uniform_query_after_full_grid(
            random_committee, grid, blocked, query_rng,
        )
        random_score_evaluations.append(score_evaluations)
        observed_y = target_value(target_id, query_x) + noise_rng.gauss(0.0, noise)
        random_observations.append((query_x, observed_y, INITIAL_OBSERVATIONS + offset + 1))
        blocked.append(query_x)
        random_query_log.append({
            "x": query_x,
            "committee_variance_at_random_point": score_at_random_point,
            "query_index": INITIAL_OBSERVATIONS + offset + 1,
            "candidate_locations_scored_before_random_choice": int(len(grid)),
            "committee_size": len(random_committee),
        })
        random_train_x = np.asarray([row[0] for row in random_observations], dtype=float)
        random_train_y = np.asarray([row[1] for row in random_observations], dtype=float)
        random_front, random_candidates, random_committee, _, _, tolerance, random_source = _refit_stage1b_archive(
            candidates, random_train_x, random_train_y, fit_rounds=3,
        )
        selected = {canonical(tree) for tree in random_committee}
        selected_rows = [
            row for row in random_candidates if row["canonical_expr"] in selected
        ]
        selected_rows.sort(key=lambda row: (row["train_mse"], row["complexity"], row["canonical_expr"]))
        random_refit_history.append({
            "observation_count": len(random_observations),
            "selected_committee_size": len(random_committee),
            "best_training_mse": selected_rows[0]["train_mse"] if selected_rows else None,
            "selection_loss_tolerance": tolerance,
            "pareto_front_size": len(random_front),
            "committee_candidate_pool_size": len(random_candidates),
            "committee_selection_source": random_source,
        })

    random_selected = {canonical(tree) for tree in random_committee}
    random_rows = [row for row in random_candidates if row["canonical_expr"] in random_selected]
    random_train_x = np.asarray([row[0] for row in random_observations], dtype=float)
    random_train_y = np.asarray([row[1] for row in random_observations], dtype=float)
    random_model = _score_committee(random_rows, random_train_x, random_train_y, ood_x, actual)
    random_replay_seconds = time.perf_counter() - random_replay_started

    if len(active_score_evaluations) != len(random_score_evaluations):
        raise ValueError("Active/control acquisition scoring did not run for the same query count")
    # Both policies score the exact same 1,201 admissible x locations on every step.
    active_locations = [CANDIDATE_GRID_POINTS] * len(active_score_evaluations)
    random_locations = [CANDIDATE_GRID_POINTS] * len(random_score_evaluations)
    active_prediction_evals = sum(active_score_evaluations)
    random_prediction_evals = sum(random_score_evaluations)

    outcome = paired_outcome(
        active_model["selected_model"]["mse"],
        random_model["selected_model"]["mse"],
    )
    return {
        "schema_version": "1.0.0",
        "protocol_id": PROTOCOL_ID,
        "target_id": target_id,
        "family": TARGETS[target_id]["family"],
        "target_formula": TARGETS[target_id]["formula"],
        "seed": seed,
        "noise_sigma": noise,
        "training_observation_count": QUERY_BUDGET,
        "frozen_ood_count": int(len(ood_x)),
        "training_domain": list(TRAIN_DOMAIN),
        "frozen_ood_intervals": [list(interval) for interval in OOD_INTERVALS],
        "source_commit": artifact.get("run", {}).get("git_commit", "unknown"),
        "active_committee_provenance_validation": active_committee_provenance_validation,
        "active_ood": active_model["selected_model"],
        "random_ood": random_model["selected_model"],
        "random_initial_refit": random_initial_refit,
        "active_committee_training_scores": active_model["committee_training_scores"],
        "random_committee_training_scores": random_model["committee_training_scores"],
        "paired_result": outcome,
        "runtime_metrics": {
            "active_solver_wall_clock_seconds": float(artifact["run"]["wall_clock_seconds"]),
            "random_control_replay_wall_clock_seconds": float(random_replay_seconds),
            "evaluator_total_wall_clock_seconds": float(time.perf_counter() - evaluation_started),
            "timing_note": "Active timing covers the active query/refit solve. Random timing covers evaluator-side reconstruction, refits and final model scoring; it excludes re-querying the eight shared initial observations and runs in a separate process. Treat the two wall-clock values as contextual timings, not a strict runtime comparison.",
        },
        "active_query_log": active_log,
        "random_query_log": random_query_log,
        "random_refit_history": random_refit_history,
        "acquisition_compute": {
            "candidate_grid_points_per_query": CANDIDATE_GRID_POINTS,
            "active_candidate_locations_scored": active_locations,
            "random_candidate_locations_scored": random_locations,
            "active_committee_sizes": [row["selected_committee_size"] for row in history[:-1]],
            "random_committee_sizes": [row["committee_size"] for row in random_query_log],
            "active_prediction_evaluations_per_query": active_score_evaluations,
            "random_prediction_evaluations_per_query": random_score_evaluations,
            "active_committee_prediction_evaluations": active_prediction_evals,
            "random_committee_prediction_evaluations": random_prediction_evals,
            "candidate_grid_location_budget_matched": active_locations == random_locations,
            "aggregate_prediction_evaluation_count_equal": active_prediction_evals == random_prediction_evals,
            "interpretation": (
                "Both policies score the complete registered 1,201-point query grid at every acquisition step. "
                "The exact number of committee-member predictions is reported separately because committee size "
                "can differ after the two policies observe different trajectories."
            ),
        },
        "evaluation_protocol": {
            "solver_visible_target_truth": False,
            "initial_observations_shared": True,
            "query_budget_matched": True,
            "candidate_pool_size_matched": True,
            "refit_after_every_observation": True,
            "frozen_ood_disjoint_from_training_domain": True,
            "model_selection_uses_training_mse_only": True,
            "control_computes_full_grid_disagreement_before_uniform_random_choice": True,
            "noise_stream_paired_by_query_ordinal": True,
            "tie_absolute_tolerance": TIE_ABSOLUTE_TOLERANCE,
            "tie_relative_tolerance": TIE_RELATIVE_TOLERANCE,
        },
        "warning": (
            "Synthetic out-of-grammar benchmark only. Committee disagreement is not calibrated uncertainty. "
            "A compute-grid match does not imply identical wall-clock or hardware-level cost; committee prediction "
            "counts are separately reported. No financial predictive capability is established."
        ),
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Frozen Stage 1C out-of-grammar evaluator")
    parser.add_argument("artifact", type=Path)
    parser.add_argument("--output", type=Path, default=None)
    args = parser.parse_args()
    result = evaluate_artifact(args.artifact)
    output = args.output or args.artifact.with_name(args.artifact.stem + "_evaluation.json")
    output.write_text(json.dumps(result, indent=2, sort_keys=True, allow_nan=False) + "\n", encoding="utf-8")
    print(json.dumps({
        "output": str(output),
        "target_id": result["target_id"],
        "seed": result["seed"],
        "noise_sigma": result["noise_sigma"],
        "active_mse": result["active_ood"]["mse"],
        "random_mse": result["random_ood"]["mse"],
        "outcome": result["paired_result"]["outcome"],
    }))


if __name__ == "__main__":
    main()
