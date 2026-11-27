from __future__ import annotations

import argparse
import json
import math
import random
from pathlib import Path

import numpy as np

from oracle_sim import truth
from darkfinmo_discovery.ast_ops import ASTNode, evaluate, fit_constants, random_tree


def metrics(pred: np.ndarray, actual: np.ndarray) -> dict:
    mse = float(np.mean((pred - actual) ** 2))
    denom = float(np.mean((actual - np.mean(actual)) ** 2))
    return {"mse": mse, "nmse": mse / max(denom, 1e-12)}


def evaluate_artifact(path: Path, task: str) -> dict:
    artifact = json.loads(path.read_text(encoding="utf-8"))
    # Frozen OOD points are generated only in this private evaluator, after solver exit.
    xs = np.linspace(-5.0, -3.1, 40).tolist() + np.linspace(3.1, 5.0, 40).tolist()
    ys = np.asarray([truth(task, x) for x in xs], dtype=float)
    rows = []
    for raw in artifact.get("pareto_hypotheses", []):
        tree = ASTNode.from_dict(raw["ast"])
        rows.append({"expression": raw["canonical_expr"], "complexity": raw["complexity"], **metrics(evaluate(tree, np.asarray(xs)), ys)})
    rows.sort(key=lambda r: (r["mse"], r["complexity"]))
    train_x = np.asarray([row["x"] for row in artifact["observations"]])
    train_y = np.asarray([row["y"] for row in artifact["observations"]])
    # Baseline 1: non-evolving random AST search, same training observations and candidate count.
    rng = random.Random(17)
    random_candidates = []
    for _ in range(120):
        candidate = fit_constants(random_tree(rng, 3), train_x, train_y, rounds=8)
        try:
            score = float(np.mean((evaluate(candidate, train_x) - train_y) ** 2))
            if math.isfinite(score): random_candidates.append((score, candidate))
        except (ValueError, FloatingPointError):
            pass
    random_candidates.sort(key=lambda item: item[0])
    random_ast_pred = evaluate(random_candidates[0][1], np.asarray(xs)) if random_candidates else np.zeros_like(ys)
    # Baseline 2: degree-3 polynomial ridge fit only to solver-visible observations.
    train_design = np.vander(train_x, 4, increasing=True)
    test_design = np.vander(np.asarray(xs), 4, increasing=True)
    penalty = np.diag([0.0, 1e-3, 1e-3, 1e-3])
    ridge_coeff = np.linalg.solve(train_design.T @ train_design + penalty, train_design.T @ train_y)
    ridge_pred = test_design @ ridge_coeff
    return {
        "schema_version": "1.0.0", "task": task, "frozen_ood_count": len(xs),
        "best_discovery_hypothesis": rows[0] if rows else None,
        "discovery_pareto_scores": rows,
        "baselines": {"random_ast_search": metrics(random_ast_pred, ys), "degree3_polynomial_ridge": metrics(ridge_pred, ys)},
        "warning": "This private evaluator uses synthetic ground truth. Results are benchmark evidence only, not real-world scientific discovery.",
    }


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("artifact", type=Path)
    parser.add_argument("--task", choices=["1A"], default="1A")
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    result = evaluate_artifact(args.artifact, args.task)
    output = args.output or args.artifact.with_name(args.artifact.stem + "_evaluation.json")
    output.write_text(json.dumps(result, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    print(json.dumps({"output": str(output), "best_mse": (result["best_discovery_hypothesis"] or {}).get("mse")}))

if __name__ == "__main__": main()
