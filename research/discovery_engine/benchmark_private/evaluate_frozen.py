from __future__ import annotations

import argparse
import json
import math
import random
from pathlib import Path

import numpy as np

from oracle_sim import truth
from darkfinmo_discovery.active import committee_disagreement
from darkfinmo_discovery.ast_ops import ASTNode, evaluate, fit_constants, random_tree
from darkfinmo_discovery.regime import predict_regime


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


def evaluate_1b(artifact: dict) -> dict:
    xs = np.linspace(-5.0, -3.1, 40).tolist() + np.linspace(3.1, 5.0, 40).tolist()
    actual = np.asarray([truth("1B", x) for x in xs], dtype=float)
    committee_rows = []
    trees = []
    for raw in artifact.get("committee_hypotheses", []):
        tree = ASTNode.from_dict(raw["ast"])
        trees.append(tree)
        committee_rows.append({
            "expression": raw["canonical_expr"],
            "complexity": raw["complexity"],
            **metrics(evaluate(tree, np.asarray(xs)), actual),
        })
    if len(trees) < 2:
        raise ValueError("Stage 1B evaluation requires the archive-selected committee in the run artifact")
    committee_rows.sort(key=lambda row: (row["mse"], row["complexity"]))
    active_log = artifact.get("active_query_log", [])
    active_disagreement = [float(row["committee_variance"]) for row in active_log]
    seed = int(artifact["run"]["seed"])
    policy = artifact.get("query_policy", {})
    candidate_domain = policy.get("candidate_domain", [-4.0, 4.0])
    candidate_grid = np.linspace(float(candidate_domain[0]), float(candidate_domain[1]), 1601)
    initial_count = int(policy.get("initial_queries", 8))
    initial_xs = [float(row["x"]) for row in artifact["observations"][:initial_count]]
    min_distance = float(policy.get("minimum_separation", 0.12))
    random_xs = random_separated_inputs(
        candidate_grid, initial_xs, len(active_log),
        min_distance=min_distance, seed=seed,
    )
    random_scores, _ = committee_disagreement(trees, random_xs)
    active_mean = float(np.mean(active_disagreement)) if active_disagreement else 0.0
    random_mean = float(np.mean(random_scores)) if len(random_scores) else 0.0
    return {
        "schema_version": "1.0.0",
        "task": "1B",
        "evaluation_split": "frozen OOD extrapolation",
        "frozen_ood_count": len(xs),
        "best_discovery_hypothesis": committee_rows[0] if committee_rows else None,
        "committee_scores": committee_rows,
        "committee_provenance": artifact.get("committee_archive"),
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
        "warning": (
            "The committee is selected from a SQLite Pareto archive of generic grammar candidates. "
            "Active and random query designs use the same initial exclusions and spacing constraint. "
            "Disagreement is an acquisition score, not calibrated epistemic uncertainty."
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
