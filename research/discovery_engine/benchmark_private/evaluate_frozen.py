from __future__ import annotations

import argparse
import json
import math
import random
from pathlib import Path

import numpy as np

from oracle_sim import truth
from darkfinmo_discovery.active import committee_disagreement
from darkfinmo_discovery.ast_ops import ASTNode, canonical, evaluate, fit_constants, random_tree
from darkfinmo_discovery.regime import predict_regime
from darkfinmo_discovery.runner import _refit_stage1b_archive, _stage1b_candidates


def metrics(pred: np.ndarray, actual: np.ndarray) -> dict:
    mse = float(np.mean((pred - actual) ** 2))
    denom = float(np.mean((actual - np.mean(actual)) ** 2))
    return {"mse": mse, "nmse": mse / max(denom, 1e-12)}


def random_separated_inputs(
    candidates: np.ndarray, observed_x: list[float], count: int, *,
    min_distance: float, seed: int,
) -> np.ndarray:
    """Uniform random query design under the same spacing constraint as active selection."""
    grid = np.asarray(candidates, dtype=float)
    blocked = [float(value) for value in observed_x]
    rng = np.random.default_rng(seed)
    selected: list[float] = []
    for _ in range(count):
        eligible = np.ones(grid.shape, dtype=bool)
        for previous in blocked:
            eligible &= np.abs(grid - previous) >= min_distance
        indices = np.flatnonzero(eligible)
        if len(indices) == 0:
            raise ValueError("Random baseline cannot satisfy the query count under the spacing constraint")
        x = float(grid[int(rng.choice(indices))])
        selected.append(x)
        blocked.append(x)
    return np.asarray(selected, dtype=float)


def _stage1b_model_score(rows: list[dict], xs: np.ndarray, actual: np.ndarray) -> dict:
    """Score the model chosen by training loss; do not select a model on frozen OOD data."""
    scored = []
    for raw in rows:
        tree = ASTNode.from_dict(raw["ast"])
        scored.append({
            "expression": raw["canonical_expr"],
            "complexity": raw["complexity"],
            "train_mse": raw["train_mse"],
            **metrics(evaluate(tree, xs), actual),
        })
    if not scored:
        raise ValueError("Stage 1B evaluation requires a non-empty final committee")
    scored.sort(key=lambda row: (row["train_mse"], row["complexity"], row["expression"]))
    return {"selected_by_training_loss": scored[0], "committee_scores": scored}


def evaluate_1b(artifact: dict) -> dict:
    xs = np.asarray(
        np.linspace(-5.0, -3.1, 40).tolist() + np.linspace(3.1, 5.0, 40).tolist(),
        dtype=float,
    )
    actual = np.asarray([truth("1B", float(x)) for x in xs], dtype=float)
    active_log = artifact.get("active_query_log", [])
    policy = artifact.get("query_policy", {})
    provenance = artifact.get("committee_archive", {})
    refit_info = artifact.get("committee_refit", {})
    if refit_info.get("strategy") != "refit_fixed_candidate_pool_after_every_observation":
        raise ValueError("Stage 1B artifact does not record the iterative observation-to-refit strategy")
    initial_count = int(policy.get("initial_queries", 8))
    expected_history = list(range(initial_count, initial_count + len(active_log) + 1))
    recorded_history = [
        int(row.get("observation_count", -1))
        for row in refit_info.get("history", [])
    ]
    if recorded_history != expected_history:
        raise ValueError("Stage 1B refit history does not cover every active observation")
    if refit_info.get("refit_count_after_initial_design") != len(active_log):
        raise ValueError("Stage 1B refit count does not match the active query count")
    if len(artifact.get("observations", [])) != initial_count + len(active_log):
        raise ValueError("Stage 1B observation count does not match its query budget")
    if len(artifact.get("committee_hypotheses", [])) < 2:
        raise ValueError("Stage 1B final refitted committee must contain at least two hypotheses")
    seed = int(artifact["run"]["seed"])
    min_distance = float(policy.get("minimum_separation", 0.12))
    candidate_domain = policy.get("candidate_domain", [-3.0, 3.0])
    candidate_grid = np.linspace(float(candidate_domain[0]), float(candidate_domain[1]), 1201)
    initial_rows = artifact["observations"][:initial_count]
    initial_xs = [float(row["x"]) for row in initial_rows]
    random_xs = random_separated_inputs(
        candidate_grid, initial_xs, len(active_log),
        min_distance=min_distance, seed=seed,
    )
    active_xs = [float(row["x"]) for row in active_log]
    lower, upper = float(candidate_domain[0]), float(candidate_domain[1])
    if any(lower <= right and upper >= left for left, right in [(-5.0, -3.1), (3.1, 5.0)]):
        raise ValueError("Registered Stage 1B candidate domain overlaps a frozen OOD evaluation interval")
    ood_intervals = [(-5.0, -3.1), (3.1, 5.0)]
    if any(not lower <= x <= upper for x in active_xs + random_xs.tolist()):
        raise ValueError("Active or random Stage 1B training query escaped the registered candidate domain")
    if any(any(left <= x <= right for left, right in ood_intervals) for x in active_xs + random_xs.tolist()):
        raise ValueError("Stage 1B training queries overlap the frozen OOD evaluation intervals")

    active_model = _stage1b_model_score(
        artifact.get("committee_hypotheses", []), xs, actual,
    )
    candidate_count = int(provenance.get("candidate_pool_size", 96))
    candidates = _stage1b_candidates(seed, candidate_count)
    random_observations = [
        (float(row["x"]), float(row["y"]), int(row["query_index"]))
        for row in initial_rows
    ]
    train_x = np.asarray([row[0] for row in random_observations], dtype=float)
    train_y = np.asarray([row[1] for row in random_observations], dtype=float)
    _, random_candidates, random_committee, _, _, _, _ = _refit_stage1b_archive(
        candidates, train_x, train_y, fit_rounds=8,
    )

    random_disagreement = []
    random_refit_history = []
    for offset, query_x in enumerate(random_xs):
        scores, _ = committee_disagreement(random_committee, np.asarray([query_x], dtype=float))
        random_disagreement.append(float(scores[0]))
        random_observations.append((
            float(query_x),
            float(truth("1B", float(query_x))),
            initial_count + offset + 1,
        ))
        train_x = np.asarray([row[0] for row in random_observations], dtype=float)
        train_y = np.asarray([row[1] for row in random_observations], dtype=float)
        _, random_candidates, random_committee, _, _, random_tolerance, random_source = _refit_stage1b_archive(
            candidates, train_x, train_y, fit_rounds=3,
        )
        selected_canonical = {canonical(tree) for tree in random_committee}
        selected_random = sorted(
            (row for row in random_candidates if row["canonical_expr"] in selected_canonical),
            key=lambda row: (row["train_mse"], row["complexity"]),
        )
        random_refit_history.append({
            "observation_count": len(random_observations),
            "selected_committee_size": len(random_committee),
            "selection_loss_tolerance": random_tolerance,
            "best_training_mse": selected_random[0]["train_mse"] if selected_random else None,
            "committee_selection_source": random_source,
        })

    random_canonical = {canonical(tree) for tree in random_committee}
    random_final_rows = [
        row for row in random_candidates if row["canonical_expr"] in random_canonical
    ]
    random_model = _stage1b_model_score(random_final_rows, xs, actual)
    active_disagreement = [float(row["committee_variance"]) for row in active_log]
    active_mean = float(np.mean(active_disagreement)) if active_disagreement else 0.0
    random_mean = float(np.mean(random_disagreement)) if random_disagreement else 0.0
    active_mse = active_model["selected_by_training_loss"]["mse"]
    random_mse = random_model["selected_by_training_loss"]["mse"]
    delta = random_mse - active_mse

    return {
        "schema_version": "1.0.0",
        "task": "1B",
        "evaluation_split": "frozen OOD extrapolation",
        "frozen_ood_count": len(xs),
        "best_discovery_hypothesis": active_model["selected_by_training_loss"],
        "selected_by_training_loss": active_model["selected_by_training_loss"],
        "committee_scores": active_model["committee_scores"],
        "committee_provenance": provenance,
        "post_refit_predictive_comparison": {
            "selection_rule": "lowest training MSE in each final refitted committee; OOD used only for scoring",
            "active": {
                "selected_model": active_model["selected_by_training_loss"],
                "refit_count_after_initial_design": len(active_log),
                "final_observation_count": len(artifact["observations"]),
            },
            "matched_random": {
                "selected_model": random_model["selected_by_training_loss"],
                "query_observations": [
                    {"x": float(x), "y": float(truth("1B", float(x))), "query_index": initial_count + i + 1}
                    for i, x in enumerate(random_xs)
                ],
                "refit_count_after_initial_design": len(random_xs),
                "final_observation_count": len(random_observations),
                "refit_history": random_refit_history,
            },
            "active_minus_random_ood_mse_improvement": delta,
            "active_beats_random": active_mse < random_mse,
            "active_to_random_ood_mse_ratio": (
                active_mse / random_mse if random_mse > 1e-15 else None
            ),
        },
        "query_selection_ablation": {
            "active_query_count": len(active_log),
            "active_query_inputs": [float(row["x"]) for row in active_log],
            "mean_active_disagreement": active_mean,
            "random_query_inputs": random_xs.tolist(),
            "random_query_count": len(random_xs),
            "random_disagreement_mean": random_mean,
            "active_to_random_disagreement_ratio": active_mean / max(random_mean, 1e-12),
            "random_design_constraints": {
                "same_candidate_domain": candidate_domain,
                "same_initial_observations_excluded": True,
                "same_minimum_separation": min_distance,
            },
        },
        "evaluation_protocol": {
            "initial_observations_shared": True,
            "oracle_query_count_matched": len(active_log) == len(random_xs),
            "candidate_pool_size_matched": True,
            "refit_count_matched": len(active_log) == len(random_xs),
            "query_domain_matched": True,
            "query_domain_disjoint_from_ood": True,
            "active_candidate_scores_per_query": len(candidate_grid),
            "random_candidate_scores_per_query": 1,
            "compute_matched": False,
            "compute_note": "Active selection scores the full candidate grid; random selection samples one admissible grid point. Query budget, pool and refit cadence match, but acquisition compute does not.",
        },
        "warning": (
            "The active and matched-random policies both refit the same fixed generic candidate pool "
            "after every new observation. The random trajectory is reconstructed only in this frozen "
            "evaluator using private synthetic truth. Final models are selected by training MSE before "
            "OOD scoring; disagreement is an acquisition score, not calibrated epistemic uncertainty."
        ),
    }


def evaluate_1c(artifact: dict, task: str) -> dict:
    model = artifact["regime_analysis"]
    boundary = float(model["estimated_boundary"])
    xs = np.concatenate([np.linspace(-3.0, -1.1, 40), np.linspace(5.1, 7.0, 40)])
    actual = np.asarray([truth(task, float(x)) for x in xs], dtype=float)
    piecewise_pred = predict_regime(model, xs)
    global_coeff = np.asarray(model["global_cubic_coefficients"], dtype=float)
    global_pred = np.polynomial.polynomial.polyval(xs, global_coeff)
    train_domain = model["training_domain"]
    tolerance = 0.02 * (float(train_domain[1]) - float(train_domain[0]))
    error = abs(boundary - 2.0)
    return {
        "schema_version": "1.0.0",
        "task": task,
        "evaluation_split": "frozen holdout outside the solver training domain",
        "frozen_ood_count": len(xs),
        "selected_model": model["selected_model"],
        "estimated_boundary": boundary,
        "private_true_boundary": 2.0,
        "absolute_boundary_error": error,
        "two_percent_training_span_tolerance": tolerance,
        "boundary_within_two_percent_target": error <= tolerance,
        "bic": {
            "global_cubic": model["global_cubic_bic"],
            "piecewise": model["piecewise_bic"],
            "piecewise_advantage": model["bic_advantage_for_piecewise"],
        },
        "holdout_scores": {
            "piecewise_regime_model": metrics(piecewise_pred, actual),
            "global_cubic_baseline": metrics(global_pred, actual),
        },
        "warning": "Boundary truth is accessed only by this private evaluator after solver exit. Synthetic benchmark evidence only.",
    }


def evaluate_artifact(path: Path, task: str) -> dict:
    artifact = json.loads(path.read_text(encoding="utf-8"))
    if task == "1B":
        return evaluate_1b(artifact)
    if task in {"1C", "1C-step"}:
        return evaluate_1c(artifact, task)
    xs = np.linspace(-5.0, -3.1, 40).tolist() + np.linspace(3.1, 5.0, 40).tolist()
    ys = np.asarray([truth(task, x) for x in xs], dtype=float)
    rows = []
    for raw in artifact.get("pareto_hypotheses", []):
        tree = ASTNode.from_dict(raw["ast"])
        rows.append({
            "expression": raw["canonical_expr"],
            "complexity": raw["complexity"],
            **metrics(evaluate(tree, np.asarray(xs)), ys),
        })
    rows.sort(key=lambda r: (r["mse"], r["complexity"]))
    train_x = np.asarray([row["x"] for row in artifact["observations"]])
    train_y = np.asarray([row["y"] for row in artifact["observations"]])
    rng = random.Random(17)
    random_candidates = []
    for _ in range(120):
        candidate = fit_constants(random_tree(rng, 3), train_x, train_y, rounds=8)
        try:
            score = float(np.mean((evaluate(candidate, train_x) - train_y) ** 2))
            if math.isfinite(score):
                random_candidates.append((score, candidate))
        except (ValueError, FloatingPointError):
            pass
    random_candidates.sort(key=lambda item: item[0])
    random_ast_pred = evaluate(random_candidates[0][1], np.asarray(xs)) if random_candidates else np.zeros_like(ys)
    train_design = np.vander(train_x, 4, increasing=True)
    test_design = np.vander(np.asarray(xs), 4, increasing=True)
    penalty = np.diag([0.0, 1e-3, 1e-3, 1e-3])
    ridge_coeff = np.linalg.solve(train_design.T @ train_design + penalty, train_design.T @ train_y)
    ridge_pred = test_design @ ridge_coeff
    return {
        "schema_version": "1.0.0",
        "task": task,
        "frozen_ood_count": len(xs),
        "best_discovery_hypothesis": rows[0] if rows else None,
        "discovery_pareto_scores": rows,
        "baselines": {
            "random_ast_search": metrics(random_ast_pred, ys),
            "degree3_polynomial_ridge": metrics(ridge_pred, ys),
        },
        "warning": "This private evaluator uses synthetic ground truth. Results are benchmark evidence only, not real-world scientific discovery.",
    }


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("artifact", type=Path)
    parser.add_argument("--task", choices=["1A", "1B", "1C", "1C-step"], default="1A")
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    result = evaluate_artifact(args.artifact, args.task)
    output = args.output or args.artifact.with_name(args.artifact.stem + "_evaluation.json")
    output.write_text(json.dumps(result, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    print(json.dumps({"output": str(output), "task": args.task}))


if __name__ == "__main__":
    main()
