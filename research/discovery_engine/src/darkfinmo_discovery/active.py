from __future__ import annotations

import numpy as np

from .contracts import ASTNode
from .ast_ops import evaluate


def seeded_disagreement_committee() -> list[ASTNode]:
    """Two preregistered, structurally different hypotheses for Stage 1B."""
    x = ASTNode("var", "x")
    sine = ASTNode("sin", children=(x,))
    linear = x
    x2 = ASTNode("mul", children=(x, x))
    x3 = ASTNode("mul", children=(x, x2))
    taylor = ASTNode("sub", children=(x, ASTNode("mul", children=(ASTNode("const", 1.0 / 6.0), x3))))
    return [sine, linear, taylor]


def select_diverse_committee(candidates, train_x, train_y, diversity_grid, *, loss_tolerance=0.01, max_size=4):
    """Retain high-scoring candidates while rewarding predictive diversity."""
    scored = []
    grid = np.asarray(diversity_grid, dtype=float)
    for tree in candidates:
        train_prediction = evaluate(tree, np.asarray(train_x, dtype=float))
        grid_prediction = evaluate(tree, grid)
        if not np.all(np.isfinite(train_prediction)) or not np.all(np.isfinite(grid_prediction)):
            continue
        loss = float(np.mean((train_prediction - train_y) ** 2))
        scored.append((loss, tree, grid_prediction))
    if not scored:
        raise ValueError("No finite candidate hypotheses are available for the committee")
    scored.sort(key=lambda row: (row[0], str(row[1])))
    best_loss = scored[0][0]
    eligible = [row for row in scored if row[0] <= best_loss + loss_tolerance]
    selected = [eligible.pop(0)]
    details = [{"train_mse": selected[0][0], "diversity_score": 0.0}]
    while eligible and len(selected) < max_size:
        choices = []
        for row in eligible:
            distances = [float(np.mean((row[2] - prior[2]) ** 2)) for prior in selected]
            choices.append((min(distances), row))
        diversity, chosen = max(choices, key=lambda item: item[0])
        selected.append(chosen)
        details.append({"train_mse": chosen[0], "diversity_score": diversity})
        eligible.remove(chosen)
    return [row[1] for row in selected], details


def committee_disagreement(committee, xs):
    if len(committee) < 2:
        raise ValueError("A disagreement committee requires at least two hypotheses")
    predictions = np.vstack([evaluate(tree, xs) for tree in committee])
    if not np.all(np.isfinite(predictions)):
        raise ValueError("Committee produced non-finite predictions")
    return np.var(predictions, axis=0), predictions


def select_max_disagreement(committee, candidates, observed_x, *, min_distance=0.12):
    """Pick the unqueried candidate with maximum committee prediction variance."""
    grid = np.asarray(candidates, dtype=float)
    scores, predictions = committee_disagreement(committee, grid)
    eligible = np.ones(grid.shape, dtype=bool)
    for previous in observed_x:
        eligible &= np.abs(grid - float(previous)) >= min_distance
    if not np.any(eligible):
        raise ValueError("No candidate inputs remain outside the exclusion radius")
    masked = np.where(eligible, scores, -np.inf)
    index = int(np.argmax(masked))
    return float(grid[index]), float(scores[index]), [float(v) for v in predictions[:, index]]
