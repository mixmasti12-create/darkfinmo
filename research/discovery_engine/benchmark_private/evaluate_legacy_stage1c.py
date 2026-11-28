"""Post-run compatibility adapter for original strict-Pareto Stage 1C artifacts.

This helper is deliberately outside run_stage1c_sweep.SOURCE_PATHS. It does not
change the frozen protocol evaluator or any benchmark execution source. It
accepts only the original artifact shape when the archived metadata proves that
all active refits used a strict Pareto front with at least two members, then
adds explicit equivalent provenance in a temporary copy for frozen replay.
"""
from __future__ import annotations

import argparse
import json
import tempfile
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))

from evaluate_stage1c_suite import evaluate_artifact
from stage1c_config import CANDIDATE_POOL_SIZE, INITIAL_OBSERVATIONS, QUERY_BUDGET


PROVENANCE_FIELDS = ("committee_selection_source", "committee_candidate_pool_size")
LEGACY_ARCHIVE_SOURCE = "sqlite_pareto_front_after_iterative_refit"


def _normalized_legacy_artifact(artifact: dict) -> dict:
    archive = artifact.get("committee_archive", {})
    history = artifact.get("committee_refit", {}).get("history", [])
    if archive.get("source") != LEGACY_ARCHIVE_SOURCE:
        raise ValueError("Artifact is not from the original strict-Pareto archive schema")
    if any(field in archive for field in PROVENANCE_FIELDS):
        raise ValueError("Legacy artifact contains partial/new archive provenance")
    if any(any(field in row for field in PROVENANCE_FIELDS) for row in history):
        raise ValueError("Legacy artifact contains partial/new refit provenance")

    if (
        archive.get("backend") != "sqlite"
        or archive.get("candidate_pool_size") != CANDIDATE_POOL_SIZE
        or archive.get("final_training_observation_count") != QUERY_BUDGET
        or int(archive.get("selected_committee_size", 0)) < 2
    ):
        raise ValueError("Legacy archive metadata does not meet the registered criteria")

    front_size = int(archive.get("pareto_front_size", 0))
    archived_front = artifact.get("pareto_hypotheses", [])
    if front_size < 2 or len(archived_front) != front_size:
        raise ValueError("Legacy final archive does not prove a complete strict Pareto front")
    front_expressions = {row.get("canonical_expr") for row in archived_front}
    committee_expressions = {
        row.get("canonical_expr") for row in artifact.get("committee_hypotheses", [])
    }
    if len(committee_expressions) < 2 or not committee_expressions <= front_expressions:
        raise ValueError("Legacy selected committee is not fully represented in the strict Pareto front")

    expected_observations = list(range(INITIAL_OBSERVATIONS, QUERY_BUDGET + 1))
    if [int(row.get("observation_count", -1)) for row in history] != expected_observations:
        raise ValueError("Legacy refit history does not cover the complete registered observation schedule")
    for row in history:
        if (
            row.get("candidate_pool_size") != CANDIDATE_POOL_SIZE
            or int(row.get("pareto_front_size", 0)) < 2
            or int(row.get("selected_committee_size", 0)) < 2
        ):
            raise ValueError("Legacy refit history does not prove strict Pareto committee selection")

    normalized = json.loads(json.dumps(artifact))
    normalized_archive = normalized["committee_archive"]
    normalized_archive["committee_selection_source"] = "sqlite_pareto_front"
    normalized_archive["committee_candidate_pool_size"] = int(normalized_archive["pareto_front_size"])
    for row in normalized["committee_refit"]["history"]:
        row["committee_selection_source"] = "sqlite_pareto_front"
        row["committee_candidate_pool_size"] = int(row["pareto_front_size"])
    return normalized


def evaluate_legacy_artifact(artifact_path: Path) -> dict:
    """Replay an original artifact without changing the source artifact on disk."""
    artifact_path = Path(artifact_path)
    artifact = json.loads(artifact_path.read_text(encoding="utf-8"))
    normalized = _normalized_legacy_artifact(artifact)
    with tempfile.TemporaryDirectory(prefix="darkfinmo-stage1c-legacy-") as temp_dir:
        normalized_path = Path(temp_dir) / artifact_path.name
        normalized_path.write_text(
            json.dumps(normalized, sort_keys=True, allow_nan=False),
            encoding="utf-8",
        )
        evaluation = evaluate_artifact(normalized_path)

    random_refits = [evaluation.get("random_initial_refit", {})] + evaluation.get("random_refit_history", [])
    if not random_refits or any(
        row.get("committee_selection_source") != "sqlite_pareto_front"
        or int(row.get("committee_candidate_pool_size", -1)) != int(row.get("pareto_front_size", -2))
        for row in random_refits
    ):
        raise ValueError(
            "Legacy matched-random replay did not reproduce strict Pareto-front committee selection"
        )

    # This marker describes a post-run compatibility validation, not a
    # benchmark execution source or a change to the frozen protocol evaluator.
    evaluation["active_committee_provenance_validation"] = "legacy_strict_pareto_front_adapter"
    evaluation["legacy_artifact_git_commit"] = artifact.get("run", {}).get("git_commit", "unknown")
    evaluation["compatibility_adapter"] = "evaluate_legacy_stage1c.py"
    return evaluation


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Post-run replay of original Stage 1C strict-Pareto artifacts"
    )
    parser.add_argument("artifact", type=Path)
    parser.add_argument("--output", type=Path, default=None)
    args = parser.parse_args()
    result = evaluate_legacy_artifact(args.artifact)
    output = args.output or args.artifact.with_name(args.artifact.stem + "_legacy_evaluation.json")
    output.write_text(
        json.dumps(result, indent=2, sort_keys=True, allow_nan=False) + "\n",
        encoding="utf-8",
    )
    print(json.dumps({
        "output": str(output),
        "target_id": result["target_id"],
        "seed": result["seed"],
        "noise_sigma": result["noise_sigma"],
        "active_mse": result["active_ood"]["mse"],
        "random_mse": result["random_ood"]["mse"],
        "outcome": result["paired_result"]["outcome"],
        "active_committee_provenance_validation": result["active_committee_provenance_validation"],
    }))


if __name__ == "__main__":
    main()
