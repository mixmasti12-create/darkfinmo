"""Pre-registered out-of-grammar Stage 1C target registry.

This module is imported only by the private oracle and frozen evaluator.
The solver receives observations through the oracle RPC boundary.
"""
from __future__ import annotations

import math
from typing import Final

PROTOCOL_ID: Final = "stage1c-og-v1"
TRAIN_DOMAIN: Final = (-3.0, 3.0)
INITIAL_DOMAIN: Final = (-1.0, 1.0)
OOD_INTERVALS: Final = ((-5.0, -3.2), (3.2, 5.0))
OOD_POINTS_PER_INTERVAL: Final = 40
INITIAL_OBSERVATIONS: Final = 8
QUERY_BUDGET: Final = 23
MIN_QUERY_SEPARATION: Final = 0.12
CANDIDATE_GRID_POINTS: Final = 1201
CANDIDATE_POOL_SIZE: Final = 96

INITIAL_SEEDS: Final = tuple(range(1, 31))
EXPANSION_SEEDS: Final = tuple(range(31, 61))
NOISE_TRACKS: Final = (0.0, 0.05)

TIE_ABSOLUTE_TOLERANCE: Final = 1e-8
TIE_RELATIVE_TOLERANCE: Final = 0.01
BOOTSTRAP_RESAMPLES: Final = 10_000
BOOTSTRAP_CONFIDENCE: Final = 0.95
BOOTSTRAP_SEED: Final = 20261128
EXPAND_WHEN_CI_INCLUDES_ZERO: Final = True

TARGETS: Final = {
    "OG-HARMONIC-MIXTURE": {
        "family": "harmonic-mixture",
        "formula": "sin(x) + 0.25*sin(3*x) + 0.03*tanh(2.5*x)",
        "description": "Two harmonics plus a small unsupported tanh component",
    },
    "OG-MODULATED-TRIG": {
        "family": "amplitude-modulation",
        "formula": "(1 + 0.20*tanh(0.7*x))*sin(1.40*x)",
        "description": "Tanh-shaped amplitude modulation of a non-unit-frequency sine",
    },
    "OG-PRODUCT-OSCILLATION": {
        "family": "product-oscillation",
        "formula": "sin(x)*atan(1.70*x) + 0.10*cos(0.30*x)",
        "description": "Sine times an arctangent envelope plus a low-frequency cosine",
    },
    "OG-POLY-TRIG-MIXTURE": {
        "family": "polynomial-trigonometric-mixture",
        "formula": "0.15*x**2 + sin(1.30*x) + 0.04*tanh(2*x)",
        "description": "Quadratic trend plus a non-unit-frequency sinusoid and tanh perturbation",
    },
}


def target_ids() -> tuple[str, ...]:
    return tuple(TARGETS)


def is_target_id(target_id: str) -> bool:
    return target_id in TARGETS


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
    if len(TARGETS) != 4:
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
    for target_id in TARGETS:
        for x in (-5.0, -3.2, -1.0, 0.0, 1.0, 3.2, 5.0):
            value = target_value(target_id, x)
            if not math.isfinite(value):
                raise ValueError(f"Non-finite registered target value: {target_id} at {x}")


validate_registry()
