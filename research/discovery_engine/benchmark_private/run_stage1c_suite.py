from __future__ import annotations

import argparse
import json
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))

from jsonschema import validate as validate_json_schema

from darkfinmo_discovery.contracts import validate_run_report
from darkfinmo_discovery.runner import (
    JsonLineSimulator,
    _git_commit,
    _prepare_archive_path,
    discover_stage1b,
)
from stage1c_config import (
    CANDIDATE_GRID_POINTS,
    CANDIDATE_POOL_SIZE,
    INITIAL_OBSERVATIONS,
    MIN_QUERY_SEPARATION,
    NOISE_TRACKS,
    PROTOCOL_ID,
    QUERY_BUDGET,
    TARGETS,
    TRAIN_DOMAIN,
)


def run_target(target_id: str, seed: int, noise: float, output: Path, budget: int) -> dict:
    if target_id not in TARGETS:
        raise ValueError(f"Unknown registered target: {target_id}")
    if noise not in NOISE_TRACKS:
        raise ValueError(f"Noise must be one of the pre-registered tracks: {NOISE_TRACKS}")
    if budget != QUERY_BUDGET:
        raise ValueError(f"Stage 1C protocol fixes the total observation budget at {QUERY_BUDGET}")
    if seed < 1:
        raise ValueError("Seed must be a positive integer")

    output.parent.mkdir(parents=True, exist_ok=True)
    archive_path = _prepare_archive_path(output)
    root = ROOT
    oracle = root / "benchmark_private" / "oracle_sim.py"
    process = subprocess.Popen(
        [
            sys.executable, str(oracle), "--serve", "--task", target_id,
            "--seed", str(seed), "--budget", str(budget), "--noise", str(noise),
        ],
        stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=sys.stderr,
        text=True, bufsize=1,
    )
    try:
        report = discover_stage1b(
            JsonLineSimulator(process), seed=seed, budget=budget,
            archive_path=archive_path, candidate_count=CANDIDATE_POOL_SIZE,
            git_commit=_git_commit(root),
        )
    finally:
        if process.stdin:
            process.stdin.close()
        return_code = process.wait(timeout=5)
        if return_code != 0:
            raise RuntimeError(f"Private Stage 1C oracle exited with status {return_code}")

    report["run"]["engine_task"] = "1B-closed-loop-refit"
    report["run"]["task"] = target_id
    report["run"]["noise_sigma"] = noise
    validate_run_report(report)
    schema = json.loads((root / "artifact.schema.json").read_text(encoding="utf-8"))
    validate_json_schema(instance=report, schema=schema)
    report["benchmark"] = {
        "protocol_id": PROTOCOL_ID,
        "target_id": target_id,
        "family": TARGETS[target_id]["family"],
        "noise_sigma": noise,
        "training_domain": list(TRAIN_DOMAIN),
        "initial_observations": INITIAL_OBSERVATIONS,
        "total_observation_budget": QUERY_BUDGET,
        "active_queries": QUERY_BUDGET - INITIAL_OBSERVATIONS,
        "candidate_grid_points": CANDIDATE_GRID_POINTS,
        "candidate_pool_size": CANDIDATE_POOL_SIZE,
        "minimum_query_separation": MIN_QUERY_SEPARATION,
    }
    output.write_text(
        json.dumps(report, indent=2, sort_keys=True, allow_nan=False) + "\n",
        encoding="utf-8",
    )
    return report


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Run one pre-registered Stage 1C out-of-grammar active trajectory"
    )
    parser.add_argument("--target", choices=tuple(TARGETS), required=True)
    parser.add_argument("--seed", type=int, required=True)
    parser.add_argument("--noise", type=float, choices=NOISE_TRACKS, required=True)
    parser.add_argument("--budget", type=int, default=QUERY_BUDGET)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    result = run_target(args.target, args.seed, args.noise, args.output, args.budget)
    print(json.dumps({
        "output": str(args.output),
        "target_id": args.target,
        "seed": args.seed,
        "noise_sigma": args.noise,
        "queries_used": result["run"]["queries_used"],
        "committee_size": len(result.get("committee_hypotheses", [])),
    }))


if __name__ == "__main__":
    main()
