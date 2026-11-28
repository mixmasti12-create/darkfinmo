"""Private frozen target functions for the Stage 1C oracle/evaluator only.

The active solver must import stage1c_config, never this module.
"""
from __future__ import annotations

import math

from stage1c_config import (
    CANDIDATE_GRID_POINTS,
    CANDIDATE_POOL_SIZE,
    INITIAL_OBSERVATIONS,
    MIN_QUERY_SEPARATION,
    NOISE_TRACKS,
    PROTOCOL_ID,
    QUERY_BUDGET,
    TARGET_IDS,
    TRAIN_DOMAIN,
    is_target_id,
    target_ids,
)


# Evaluator-only scoring and preregistered statistical decisions.
INITIAL_DOMAIN = (-1.0, 1.0)
OOD_INTERVALS = ((-5.0, -3.2), (3.2, 5.0))
OOD_POINTS_PER_INTERVAL = 40
INITIAL_SEEDS = tuple(range(1, 31))
EXPANSION_SEEDS = tuple(range(31, 61))
TIE_ABSOLUTE_TOLERANCE = 1e-8
TIE_RELATIVE_TOLERANCE = 0.01
BOOTSTRAP_RESAMPLES = 10_000
BOOTSTRAP_CONFIDENCE = 0.95
BOOTSTRAP_SEED = 20261128
EXPAND_WHEN_CI_INCLUDES_ZERO = True

FORMULAS = {
    "OG-HARMONIC-MIXTURE": "sin(x) + 0.25*sin(3*x) + 0.03*tanh(2.5*x)",
    "OG-MODULATED-TRIG": "(1 + 0.20*tanh(0.7*x))*sin(1.40*x)",
    "OG-PRODUCT-OSCILLATION": "sin(x)*atan(1.70*x) + 0.10*cos(0.30*x)",
    "OG-POLY-TRIG-MIXTURE": "0.15*x**2 + sin(1.30*x) + 0.04*tanh(2*x)",
}
TARGETS = {
    "OG-HARMONIC-MIXTURE": {
        "family": "harmonic-mixture",
        "description": "Two harmonics plus a small unsupported tanh component",
        "formula": FORMULAS["OG-HARMONIC-MIXTURE"],
    },
    "OG-MODULATED-TRIG": {
        "family": "amplitude-modulation",
        "description": "Tanh-shaped amplitude modulation of a non-unit-frequency sine",
        "formula": FORMULAS["OG-MODULATED-TRIG"],
    },
    "OG-PRODUCT-OSCILLATION": {
        "family": "product-oscillation",
        "description": "Sine times an arctangent envelope plus a low-frequency cosine",
        "formula": FORMULAS["OG-PRODUCT-OSCILLATION"],
    },
    "OG-POLY-TRIG-MIXTURE": {
        "family": "polynomial-trigonometric-mixture",
        "description": "Quadratic trend plus a non-unit-frequency sinusoid and tanh perturbation",
        "formula": FORMULAS["OG-POLY-TRIG-MIXTURE"],
    },
}


def target_value(target_id: str, x: float) -> float:
    """Evaluate a registered synthetic target; no eval/exec or dynamic code."""
    x = float(x)
    if target_id == "OG-HARMONIC-MIXTURE":
        return math.sin(x) + 0.25 * math.sin(3.0 * x) + 0.03 * math.tanh(2.5 * x)
    if target_id == "OG-MODULATED-TRIG":
        return (1.0 + 0.20 * math.tanh(0.7 * x)) * math.sin(1.40 * x)
    if target_id == "OG-PRODUCT-OSCILLATION":
        return math.sin(x) * math.atan(1.70 * x) + 0.10 * math.cos(0.30 * x)
    if target_id == "OG-POLY-TRIG-MIXTURE":
        return 0.15 * x * x + math.sin(1.30 * x) + 0.04 * math.tanh(2.0 * x)
    raise KeyError(f"Unregistered Stage 1C target: {target_id}")


def validate_registry() -> None:
    if tuple(TARGETS) != TARGET_IDS:
        raise ValueError("Stage 1C v1 must contain exactly four pre-registered targets")
    if len(INITIAL_SEEDS) != 30 or EXPANSION_SEEDS != tuple(range(31, 61)):
        raise ValueError("Stage 1C seed schedule changed from its pre-registration")
    if NOISE_TRACKS != (0.0, 0.05):
        raise ValueError("Stage 1C noise tracks changed from their pre-registration")
    if TRAIN_DOMAIN[0] >= TRAIN_DOMAIN[1]:
        raise ValueError("Invalid Stage 1C training domain")
    for left, right in OOD_INTERVALS:
        if left >= right or not (right < TRAIN_DOMAIN[0] or left > TRAIN_DOMAIN[1]):
            raise ValueError("Frozen OOD intervals must be disjoint from the training domain")
    for target_id in target_ids():
        if "tanh" not in FORMULAS[target_id] and "atan" not in FORMULAS[target_id]:
            raise ValueError(f"Target is not outside the solver grammar: {target_id}")
        for x in (-5.0, -3.2, -1.0, 0.0, 1.0, 3.2, 5.0):
            value = target_value(target_id, x)
            if not math.isfinite(value):
                raise ValueError(f"Non-finite registered target value: {target_id} at {x}")


validate_registry()
