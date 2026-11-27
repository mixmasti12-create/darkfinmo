"""Public, solver-safe configuration for the Stage 1C benchmark.

This module contains identifiers and fixed protocol settings only. It contains
no target function implementations or frozen OOD truth.
"""
from __future__ import annotations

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
        "description": "Two harmonics plus a small unsupported tanh component",
    },
    "OG-MODULATED-TRIG": {
        "family": "amplitude-modulation",
        "description": "Tanh-shaped amplitude modulation of a non-unit-frequency sine",
    },
    "OG-PRODUCT-OSCILLATION": {
        "family": "product-oscillation",
        "description": "Sine times an arctangent envelope plus a low-frequency cosine",
    },
    "OG-POLY-TRIG-MIXTURE": {
        "family": "polynomial-trigonometric-mixture",
        "description": "Quadratic trend plus a non-unit-frequency sinusoid and tanh perturbation",
    },
}


def target_ids() -> tuple[str, ...]:
    return tuple(TARGETS)


def is_target_id(target_id: str) -> bool:
    return target_id in TARGETS
