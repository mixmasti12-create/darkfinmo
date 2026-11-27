from __future__ import annotations

import math
import numpy as np


def _fit_poly(x: np.ndarray, y: np.ndarray, degree: int) -> tuple[list[float], float]:
    design = np.vander(x, degree + 1, increasing=True)
    coefficients, *_ = np.linalg.lstsq(design, y, rcond=None)
    residual = y - design @ coefficients
    rss = max(float(residual @ residual), 1e-18)
    return [float(v) for v in coefficients], rss


def _bic(rss: float, n: int, parameter_count: int) -> float:
    return n * math.log(max(rss / n, 1e-18)) + parameter_count * math.log(n)


def fit_regime_models(xs: np.ndarray, ys: np.ndarray, *, min_points_per_regime: int = 6) -> dict:
    """Compare one global cubic with a continuous quadratic-left/linear-right kink model."""
    x = np.asarray(xs, dtype=float)
    y = np.asarray(ys, dtype=float)
    if x.ndim != 1 or y.ndim != 1 or len(x) != len(y):
        raise ValueError("xs and ys must be equal-length one-dimensional arrays")
    if len(x) < 2 * min_points_per_regime + 1 or not np.all(np.isfinite(x)) or not np.all(np.isfinite(y)):
        raise ValueError("Insufficient or non-finite observations for regime fitting")
    order = np.argsort(x)
    x, y = x[order], y[order]
    if np.any(np.diff(x) <= 0):
        raise ValueError("Regime fitting requires distinct x coordinates")
    global_coefficients, global_rss = _fit_poly(x, y, 3)
    global_bic = _bic(global_rss, len(x), 4)
    best = None
    for split in range(min_points_per_regime, len(x) - min_points_per_regime + 1):
        boundary = float((x[split - 1] + x[split]) / 2.0)
        left_mask = x <= boundary
        right_mask = ~left_mask
        if left_mask.sum() < min_points_per_regime or right_mask.sum() < min_points_per_regime:
            continue
        # Continuous hinge-style model: quadratic on the left, line on the right.
        design = np.zeros((len(x), 4), dtype=float)
        design[:, 0] = 1.0
        design[:, 1] = x
        design[:, 2] = np.where(left_mask, x * x, boundary * boundary)
        design[right_mask, 1] = boundary
        design[right_mask, 2] = boundary * boundary
        design[right_mask, 3] = x[right_mask] - boundary
        coefficients, *_ = np.linalg.lstsq(design, y, rcond=None)
        residual = y - design @ coefficients
        rss = max(float(residual @ residual), 1e-18)
        left_coefficients = [float(v) for v in coefficients[:3]]
        slope = float(coefficients[3])
        value_at_boundary = left_coefficients[0] + left_coefficients[1] * boundary + left_coefficients[2] * boundary * boundary
        right_coefficients = [float(value_at_boundary - slope * boundary), slope]
        # Correct parameter count: 3 left coefficients + 1 right slope + 1 searched boundary.
        bic = _bic(rss, len(x), 5)
        candidate = (bic, boundary, left_coefficients, right_coefficients, rss, split)
        if best is None or candidate[0] < best[0]:
            best = candidate
    if best is None:
        raise RuntimeError("No admissible regime split was found")
    piecewise_bic, boundary, left_coefficients, right_coefficients, piecewise_rss, split = best
    delta = global_bic - piecewise_bic
    selected = "piecewise" if delta > 6.0 else "global_cubic"
    return {
        "selected_model": selected,
        "estimated_boundary": boundary,
        "boundary_search_index": int(split),
        "candidate_boundaries_tested": int(len(x) - 2 * min_points_per_regime + 1),
        "global_cubic_coefficients": global_coefficients,
        "global_cubic_rss": global_rss,
        "global_cubic_bic": global_bic,
        "piecewise_left_coefficients": left_coefficients,
        "piecewise_right_coefficients": right_coefficients,
        "piecewise_rss": piecewise_rss,
        "piecewise_bic": piecewise_bic,
        "bic_advantage_for_piecewise": delta,
        "parameter_count_global": 4,
        "parameter_count_piecewise_including_boundary": 5,
        "training_domain": [float(x.min()), float(x.max())],
        "minimum_points_per_regime": int(min_points_per_regime),
        "selection_rule": "Choose piecewise only when global BIC minus piecewise BIC exceeds 6",
    }


def predict_regime(model: dict, xs: np.ndarray) -> np.ndarray:
    x = np.asarray(xs, dtype=float)
    left = np.polynomial.polynomial.polyval(x, model["piecewise_left_coefficients"])
    right = np.polynomial.polynomial.polyval(x, model["piecewise_right_coefficients"])
    return np.where(x <= float(model["estimated_boundary"]), left, right)
