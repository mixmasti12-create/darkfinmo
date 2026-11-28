"""Public, solver-safe configuration for the Stage 1C benchmark.

This module contains identifiers and fixed protocol settings only. It contains
no target function implementations or frozen OOD truth.
"""
from __future__ import annotations

from typing import Final

PROTOCOL_ID: Final = "stage1c-og-v1"
TRAIN_DOMAIN: Final = (-3.0, 3.0)
INITIAL_OBSERVATIONS: Final = 8
QUERY_BUDGET: Final = 23
MIN_QUERY_SEPARATION: Final = 0.12
CANDIDATE_GRID_POINTS: Final = 1201
CANDIDATE_POOL_SIZE: Final = 96

NOISE_TRACKS: Final = (0.0, 0.05)


TARGET_IDS: Final = (
    "OG-HARMONIC-MIXTURE",
    "OG-MODULATED-TRIG",
    "OG-PRODUCT-OSCILLATION",
    "OG-POLY-TRIG-MIXTURE",
)


def target_ids() -> tuple[str, ...]:
    return TARGET_IDS


def is_target_id(target_id: str) -> bool:
    return target_id in TARGET_IDS
