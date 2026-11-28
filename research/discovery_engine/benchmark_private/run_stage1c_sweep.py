from __future__ import annotations

import argparse
import json
import hashlib
from importlib.metadata import version
import os
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))

from evaluate_stage1c_suite import summarize_track
from run_sweep import (
    append_checkpoint,
    atomic_write_json,
    read_checkpoint,
    sha256_file,
    verified_completed_keys,
)
from stage1c_config import NOISE_TRACKS, PROTOCOL_ID, TARGET_IDS
from stage1c_registry import EXPANSION_SEEDS, INITIAL_SEEDS


SOURCE_PATHS = (
    "STAGE1C_OUT_OF_GRAMMAR_PROTOCOL.md",
    "pyproject.toml",
    "artifact.schema.json",
    "benchmark_private/stage1c_config.py",
    "benchmark_private/stage1c_registry.py",
    "benchmark_private/oracle_sim.py",
    "benchmark_private/run_stage1c_suite.py",
    "benchmark_private/evaluate_stage1c_suite.py",
    "benchmark_private/evaluate_frozen.py",
    "benchmark_private/run_stage1c_sweep.py",
    "benchmark_private/run_sweep.py",
    "src/darkfinmo_discovery/runner.py",
    "src/darkfinmo_discovery/active.py",
    "src/darkfinmo_discovery/ast_ops.py",
    "src/darkfinmo_discovery/archive.py",
    "src/darkfinmo_discovery/contracts.py",
    "src/darkfinmo_discovery/regime.py",
)

VALIDATION_SOURCE_PATHS = (
    "tests/test_stage1c_suite.py",
    "tests/test_pareto_committee_fallback.py",
)


def _sha256_paths(paths: tuple[str, ...]) -> dict[str, str]:
    result = {}
    for relative in paths:
        path = ROOT / relative
        if not path.is_file():
            raise FileNotFoundError(f"Required Stage 1C source is missing: {relative}")
        result[relative] = hashlib.sha256(path.read_bytes()).hexdigest()
    return result


def pinned_source_hashes() -> dict[str, str]:
    """Strictly pin executable/protocol sources that can change benchmark meaning."""
    return _sha256_paths(SOURCE_PATHS)


def validation_source_hashes() -> dict[str, str]:
    """Record test-source provenance without making test-only edits block resume."""
    return _sha256_paths(VALIDATION_SOURCE_PATHS)


def build_cases(seeds: tuple[int, ...]) -> list[dict]:
    return [
        {"target_id": target_id, "seed": seed, "noise": float(noise)}
        for target_id in TARGET_IDS
        for noise in NOISE_TRACKS
        for seed in seeds
    ]


def case_key(case: dict) -> str:
    return (
        f"{case['target_id']}|seed={int(case['seed'])}|"
        f"noise={float(case['noise']):.2f}"
    )


def run_one(case: dict, output_dir: Path, timeout_seconds: int) -> dict:
    runs_dir = output_dir / "runs"
    runs_dir.mkdir(parents=True, exist_ok=True)
    stem = f"{case['target_id'].lower()}_seed{case['seed']}_noise{case['noise']:.2f}"
    artifact = runs_dir / f"{stem}.json"
    evaluation = runs_dir / f"{stem}_evaluation.json"
    env = dict(os.environ)
    env["PYTHONPATH"] = os.pathsep.join([
        str(ROOT / "src"), str(ROOT / "benchmark_private"),
        env.get("PYTHONPATH", ""),
    ]).rstrip(os.pathsep)
    command = [
        sys.executable, str(ROOT / "benchmark_private" / "run_stage1c_suite.py"),
        "--target", case["target_id"], "--seed", str(case["seed"]),
        "--noise", str(case["noise"]), "--output", str(artifact),
    ]
    subprocess.run(command, cwd=ROOT, env=env, check=True, capture_output=True,
                   text=True, timeout=timeout_seconds)
    score = [
        sys.executable, str(ROOT / "benchmark_private" / "evaluate_stage1c_suite.py"),
        str(artifact), "--output", str(evaluation),
    ]
    subprocess.run(score, cwd=ROOT, env=env, check=True, capture_output=True,
                   text=True, timeout=timeout_seconds)
    report = json.loads(evaluation.read_text(encoding="utf-8"))
    if report.get("protocol_id") != PROTOCOL_ID:
        raise ValueError("Frozen evaluator output has the wrong protocol ID")
    if report.get("target_id") != case["target_id"] or int(report.get("seed", -1)) != int(case["seed"]):
        raise ValueError("Frozen evaluator output does not match the requested target/seed")
    if float(report.get("noise_sigma", -1.0)) != float(case["noise"]):
        raise ValueError("Frozen evaluator output does not match the requested noise track")
    compute = report.get("acquisition_compute", {})
    if compute.get("active_candidate_locations_scored") != [1201] * 15:
        raise ValueError("Active policy did not score the full registered candidate grid on every query")
    if compute.get("random_candidate_locations_scored") != [1201] * 15:
        raise ValueError("Random control did not score the full registered candidate grid on every query")
    return {
        "key": case_key(case),
        "status": "complete",
        "target_id": case["target_id"],
        "seed": int(case["seed"]),
        "noise_sigma": float(case["noise"]),
        "artifact": str(artifact.relative_to(output_dir)),
        "evaluation": str(evaluation.relative_to(output_dir)),
        "artifact_sha256": sha256_file(artifact, sync=True),
        "evaluation_sha256": sha256_file(evaluation, sync=True),
        "active_ood_mse": report["active_ood"]["mse"],
        "random_ood_mse": report["random_ood"]["mse"],
        "paired_outcome": report["paired_result"]["outcome"],
        "candidate_grid_location_budget_matched": compute["candidate_grid_location_budget_matched"],
        "aggregate_prediction_evaluation_count_equal": compute["aggregate_prediction_evaluation_count_equal"],
        "active_committee_prediction_evaluations": compute["active_committee_prediction_evaluations"],
        "random_committee_prediction_evaluations": compute["random_committee_prediction_evaluations"],
        "active_prediction_evaluations_per_query": compute["active_prediction_evaluations_per_query"],
        "random_prediction_evaluations_per_query": compute["random_prediction_evaluations_per_query"],
        "active_ood_nmse": report["active_ood"]["nmse"],
        "random_ood_nmse": report["random_ood"]["nmse"],
        "active_solver_wall_clock_seconds": report["runtime_metrics"]["active_solver_wall_clock_seconds"],
        "random_control_replay_wall_clock_seconds": report["runtime_metrics"]["random_control_replay_wall_clock_seconds"],
    }


def _verified_rows(records: list[dict], output_dir: Path) -> tuple[dict[str, dict], list[dict]]:
    keys, failures = verified_completed_keys(records, output_dir)
    return (
        {str(row["key"]): row for row in records
         if row.get("status") == "complete" and row.get("key") in keys},
        failures,
    )


def _track_evaluations(target_id: str, noise: float, cases: list[dict],
                       verified: dict[str, dict], output_dir: Path) -> list[dict]:
    selected = []
    for case in cases:
        if case["target_id"] != target_id or float(case["noise"]) != float(noise):
            continue
        record = verified.get(case_key(case))
        if record is None:
            raise ValueError("Cannot summarize a track with an incomplete or unverified slice")
        selected.append(json.loads((output_dir / record["evaluation"]).read_text(encoding="utf-8")))
    selected.sort(key=lambda row: int(row["seed"]))
    return selected


def _expansion_decision(initial_cases: list[dict], verified: dict[str, dict],
                        output_dir: Path) -> dict:
    track_decisions = {}
    expansion_cases = []
    for target_id in TARGET_IDS:
        for noise in NOISE_TRACKS:
            rows = _track_evaluations(target_id, noise, initial_cases, verified, output_dir)
            summary = summarize_track(rows)
            key = f"{target_id}|noise={noise:.2f}"
            track_decisions[key] = summary
            for seed in summary["expansion_seeds"]:
                expansion_cases.append({
                    "target_id": target_id, "seed": int(seed), "noise": float(noise),
                })
    return {
        "protocol_id": PROTOCOL_ID,
        "initial_seed_count": len(INITIAL_SEEDS),
        "track_decisions": track_decisions,
        "expansion_cases": expansion_cases,
        "rule": "Expand only the individual target/noise tracks whose 30-seed paired-bootstrap 95% CI includes zero.",
    }


def _final_track_summaries(initial_cases: list[dict], expansion_cases: list[dict],
                           verified: dict[str, dict], output_dir: Path) -> dict:
    summaries = {}
    all_cases = initial_cases + expansion_cases
    for target_id in TARGET_IDS:
        for noise in NOISE_TRACKS:
            rows = _track_evaluations(target_id, noise, all_cases, verified, output_dir)
            key = f"{target_id}|noise={noise:.2f}"
            summaries[key] = summarize_track(rows)
    return summaries


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Resumable, hash-verified Stage 1C out-of-grammar sweep"
    )
    parser.add_argument("--chunk-size", type=int, default=1)
    parser.add_argument("--timeout-seconds", type=int, default=300)
    parser.add_argument("--output-dir", type=Path, required=True)
    parser.add_argument("--resume", action="store_true")
    parser.add_argument(
        "--verify-only", action="store_true",
        help="verify a resumable manifest/checkpoint without running another benchmark slice",
    )
    args = parser.parse_args()
    if args.verify_only and not args.resume:
        parser.error("--verify-only requires --resume")
    if args.chunk_size < 1 or args.timeout_seconds < 1:
        parser.error("chunk-size and timeout-seconds must be positive")

    output_dir = args.output_dir.resolve()
    output_dir.mkdir(parents=True, exist_ok=True)
    manifest_path = output_dir / "sweep_manifest.json"
    checkpoint_path = output_dir / "checkpoint.jsonl"
    config = {
        "protocol_id": PROTOCOL_ID,
        "targets": list(TARGET_IDS),
        "noise_tracks": list(NOISE_TRACKS),
        "initial_seeds": list(INITIAL_SEEDS),
        "expansion_seeds": list(EXPANSION_SEEDS),
        "query_budget": 23,
        "candidate_grid_points": 1201,
        "candidate_pool_size": 96,
        "runtime_versions": {
            "python": sys.version.split()[0],
            "numpy": version("numpy"),
            "sympy": version("sympy"),
            "jsonschema": version("jsonschema"),
        },
        "pinned_source_sha256": pinned_source_hashes(),
    }
    if args.resume:
        if not manifest_path.exists():
            parser.error("Cannot resume: Stage 1C manifest is missing")
        existing = json.loads(manifest_path.read_text(encoding="utf-8"))
        if existing.get("config") != config:
            parser.error("Saved Stage 1C manifest does not match the registered protocol/execution sources")
        validation_hash_at_start = existing.get("validation_source_sha256", {})
    else:
        if manifest_path.exists() or checkpoint_path.exists():
            parser.error("Sweep output already exists; use --resume")
        validation_hash_at_start = validation_source_hashes()
        atomic_write_json(manifest_path, {
            "schema_version": "1.0.0",
            "protocol_id": PROTOCOL_ID,
            "config": config,
            "validation_source_sha256": validation_hash_at_start,
        })

    validation_hash_current = validation_source_hashes()
    validation_sources_changed = validation_hash_at_start != validation_hash_current
    records = read_checkpoint(checkpoint_path)
    verified, integrity_failures = _verified_rows(records, output_dir)
    initial_cases = build_cases(INITIAL_SEEDS)
    initial_keys = {case_key(case) for case in initial_cases}
    initial_complete = initial_keys.issubset(verified)
    decision_path = output_dir / "stage1c_expansion_decision.json"
    expansion_cases: list[dict] = []
    if initial_complete:
        expected_decision = _expansion_decision(initial_cases, verified, output_dir)
        if decision_path.exists():
            decision = json.loads(decision_path.read_text(encoding="utf-8"))
            if decision != expected_decision:
                parser.error("Saved expansion decision does not match the verified initial 30-seed results")
        else:
            decision = expected_decision
            atomic_write_json(decision_path, decision)
        expansion_cases = decision["expansion_cases"]

    all_cases = initial_cases + expansion_cases
    pending = [case for case in all_cases if case_key(case) not in verified]
    if args.verify_only:
        if not verified:
            parser.error("--verify-only requires at least one SHA-256-verified completed slice")
        verification = {
            "protocol_id": PROTOCOL_ID,
            "manifest_valid": True,
            "execution_source_hashes_match": True,
            "verified_completed_runs": len(verified),
            "remaining_registered_runs": len(pending),
            "failed_attempts": sum(row.get("status") == "failed" for row in records),
            "integrity_failures": integrity_failures,
            "integrity_ok": not integrity_failures,
            "validation_test_sources_changed_since_manifest": validation_sources_changed,
            "validation_test_source_sha256_at_manifest": validation_hash_at_start,
            "validation_test_source_sha256_current": validation_hash_current,
            "note": (
                "Test-only source changes do not invalidate benchmark artifacts or block resume; "
                "they are disclosed separately. Re-run pytest before starting a new sweep or before "
                "treating a changed validation suite as passed."
            ),
        }
        atomic_write_json(output_dir / "sweep_verification.json", verification)
        print(json.dumps(verification, sort_keys=True))
        if integrity_failures:
            raise RuntimeError("Checkpoint verification found SHA-256 integrity failures")
        return

    chunk = pending[:args.chunk_size]
    for case in chunk:
        key = case_key(case)
        attempt = 1 + sum(1 for row in records if row.get("key") == key)
        try:
            row = run_one(case, output_dir, args.timeout_seconds)
            row["attempt"] = attempt
        except Exception as exc:
            row = {
                "key": key, "status": "failed", "attempt": attempt,
                "target_id": case["target_id"], "seed": case["seed"],
                "noise_sigma": case["noise"],
                "error_type": type(exc).__name__, "error": str(exc)[:1200],
            }
        append_checkpoint(checkpoint_path, row)
        records.append(row)
        verified, integrity_failures = _verified_rows(records, output_dir)

    initial_complete = initial_keys.issubset(verified)
    if initial_complete:
        expected_decision = _expansion_decision(initial_cases, verified, output_dir)
        if decision_path.exists():
            decision = json.loads(decision_path.read_text(encoding="utf-8"))
            if decision != expected_decision:
                raise RuntimeError("Saved expansion decision does not match the verified initial 30-seed results")
        else:
            decision = expected_decision
            atomic_write_json(decision_path, decision)
        expansion_cases = decision["expansion_cases"]
    else:
        decision = None
        expansion_cases = []

    all_cases = initial_cases + expansion_cases
    verified, integrity_failures = _verified_rows(records, output_dir)
    remaining = [case for case in all_cases if case_key(case) not in verified]
    summary = {
        "protocol_id": PROTOCOL_ID,
        "expected_initial_runs": len(initial_cases),
        "expected_expansion_runs": len(expansion_cases),
        "expected_total_runs": len(all_cases),
        "verified_completed_runs": len(verified),
        "remaining_runs": len(remaining),
        "failed_attempts": sum(row.get("status") == "failed" for row in records),
        "integrity_failures": integrity_failures,
        "validation_test_sources_changed_since_manifest": validation_sources_changed,
        "validation_test_source_sha256_at_manifest": validation_hash_at_start,
        "validation_test_source_sha256_current": validation_hash_current,
        "expansion_decision_recorded": decision is not None,
        "expansion_decision": decision,
        "track_summaries": (
            _final_track_summaries(initial_cases, expansion_cases, verified, output_dir)
            if not remaining else None
        ),
        "note": (
            "A result is reused only when its solver artifact and frozen evaluator report exist "
            "and match their checkpoint SHA-256 digests. Expansion is decided independently per "
            "target/noise track after all initial 30-seed slices are verified."
        ),
    }
    atomic_write_json(output_dir / "sweep_summary.json", summary)
    print(json.dumps({
        "attempted_this_chunk": len(chunk),
        "verified_completed_runs": summary["verified_completed_runs"],
        "remaining_runs": summary["remaining_runs"],
        "expansion_decision_recorded": summary["expansion_decision_recorded"],
        "summary": str(output_dir / "sweep_summary.json"),
    }))


if __name__ == "__main__":
    main()
