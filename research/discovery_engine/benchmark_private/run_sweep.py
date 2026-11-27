from __future__ import annotations

import argparse
import hashlib
import json
import math
import os
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def build_cases(
    tasks: list[str], seeds: list[int], noises: list[float],
    budget_1a: int = 40, budget_1b: int = 23, budget_1c: int = 40,
) -> list[dict]:
    budgets = {"1A": budget_1a, "1B": budget_1b, "1C": budget_1c}
    cases = []
    for task in dict.fromkeys(tasks):
        for seed in dict.fromkeys(seeds):
            task_noises = noises if task in {"1A", "1C"} else [0.0]
            for noise in dict.fromkeys(task_noises):
                cases.append({
                    "task": task, "seed": seed, "noise": float(noise),
                    "budget": budgets[task],
                })
    return cases


def case_key(case: dict) -> str:
    return (
        f"{case['task']}|seed={int(case['seed'])}|"
        f"noise={float(case['noise']):.8g}|budget={int(case['budget'])}"
    )


def completed_keys(records: list[dict]) -> set[str]:
    """Return keys marked complete, without asserting output integrity."""
    return {
        str(row["key"]) for row in records
        if row.get("status") == "complete" and row.get("key")
    }


def sha256_file(path: Path, *, sync: bool = False) -> str:
    """Hash a closed output; optionally sync its contents before checkpointing it."""
    digest = hashlib.sha256()
    with path.open("r+b" if sync else "rb") as handle:
        if sync:
            handle.flush()
            os.fsync(handle.fileno())
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    if sync and os.name != "nt":
        directory_fd = os.open(path.parent, os.O_RDONLY)
        try:
            os.fsync(directory_fd)
        finally:
            os.close(directory_fd)
    return digest.hexdigest()


def _completion_problems(row: dict, root: Path) -> list[str]:
    problems = []
    for path_field, digest_field in (
        ("artifact", "artifact_sha256"),
        ("evaluation", "evaluation_sha256"),
    ):
        relative = row.get(path_field)
        expected = row.get(digest_field)
        if not isinstance(relative, str) or not relative:
            problems.append(f"missing {path_field} path")
            continue
        if (
            not isinstance(expected, str) or len(expected) != 64
            or any(char not in "0123456789abcdef" for char in expected)
        ):
            problems.append(f"missing or malformed {digest_field}")
            continue
        try:
            candidate = (root / relative).resolve()
            candidate.relative_to(root)
        except (OSError, RuntimeError, ValueError):
            problems.append(f"{path_field} path is invalid or escapes output directory")
            continue
        if not candidate.is_file():
            problems.append(f"{path_field} file is missing")
            continue
        if sha256_file(candidate) != expected:
            problems.append(f"{path_field} SHA-256 mismatch")
    return problems


def verified_completed_records(
    records: list[dict], output_dir: Path,
) -> tuple[list[dict], list[dict]]:
    """Return individually verified completion entries and integrity failures."""
    root = output_dir.resolve()
    verified_rows = []
    failures = []
    for row in records:
        if row.get("status") != "complete":
            continue
        problems = _completion_problems(row, root)
        if not problems:
            verified_rows.append(row)
        elif row.get("key"):
            failures.append({"key": str(row["key"]), "reasons": problems})
    return verified_rows, failures


def verified_completed_keys(
    records: list[dict], output_dir: Path,
) -> tuple[set[str], list[dict]]:
    verified_rows, failures = verified_completed_records(records, output_dir)
    return {str(row["key"]) for row in verified_rows if row.get("key")}, failures


def read_checkpoint(path: Path) -> list[dict]:
    """Read JSONL records; recover from a torn final append, but reject mid-file damage."""
    if not path.exists():
        return []
    records: list[dict] = []
    with path.open("r+b") as handle:
        while True:
            start = handle.tell()
            raw = handle.readline()
            if not raw:
                break
            try:
                row = json.loads(raw.decode("utf-8"))
            except (UnicodeDecodeError, json.JSONDecodeError):
                if not raw.endswith(b"\n") and handle.read(1) == b"":
                    handle.seek(start)
                    handle.truncate()
                    break
                raise RuntimeError(f"Corrupt checkpoint record at byte {start}: {path}")
            if not isinstance(row, dict) or not row.get("key") or row.get("status") not in {"complete", "failed"}:
                raise RuntimeError(f"Invalid checkpoint record at byte {start}: {path}")
            records.append(row)
            if not raw.endswith(b"\n"):
                handle.seek(0, os.SEEK_END)
                handle.write(b"\n")
                handle.flush()
                os.fsync(handle.fileno())
    return records


def append_checkpoint(path: Path, row: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    payload = json.dumps(row, sort_keys=True, allow_nan=False) + "\n"
    with path.open("a", encoding="utf-8") as handle:
        handle.write(payload)
        handle.flush()
        os.fsync(handle.fileno())


def atomic_write_json(path: Path, payload: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_name(path.name + ".tmp")
    with temporary.open("w", encoding="utf-8") as handle:
        json.dump(payload, handle, indent=2, sort_keys=True, allow_nan=False)
        handle.write("\n")
        handle.flush()
        os.fsync(handle.fileno())
    os.replace(temporary, path)


def run_one(case: dict, output_dir: Path, timeout_seconds: int = 120) -> dict:
    runs_dir = output_dir / "runs"
    runs_dir.mkdir(parents=True, exist_ok=True)
    task, seed, noise, budget = (
        str(case["task"]), int(case["seed"]), float(case["noise"]), int(case["budget"])
    )
    stem = f"{task.lower()}_seed{seed}_noise{noise:g}"
    artifact = runs_dir / f"{stem}.json"
    evaluation = runs_dir / f"{stem}_evaluation.json"
    env = dict(os.environ)
    env["PYTHONPATH"] = str(ROOT / "src")
    command = [
        sys.executable, "-m", "darkfinmo_discovery.runner",
        "--task", task, "--seed", str(seed), "--budget", str(budget),
        "--noise", str(noise), "--output", str(artifact),
    ]
    subprocess.run(
        command, cwd=ROOT, env=env, check=True, capture_output=True,
        text=True, timeout=timeout_seconds,
    )
    scoring = [
        sys.executable, str(ROOT / "benchmark_private" / "evaluate_frozen.py"),
        str(artifact), "--task", task, "--output", str(evaluation),
    ]
    subprocess.run(
        scoring, cwd=ROOT, env=env, check=True, capture_output=True,
        text=True, timeout=timeout_seconds,
    )
    report = json.loads(evaluation.read_text(encoding="utf-8"))
    artifact_report = json.loads(artifact.read_text(encoding="utf-8"))
    artifact_sha256 = sha256_file(artifact, sync=True)
    evaluation_sha256 = sha256_file(evaluation, sync=True)
    row = {
        "key": case_key(case), "status": "complete",
        "task": task, "seed": seed, "noise_sigma": noise, "query_budget": budget,
        "artifact": str(artifact.relative_to(output_dir)),
        "evaluation": str(evaluation.relative_to(output_dir)),
        "artifact_sha256": artifact_sha256,
        "evaluation_sha256": evaluation_sha256,
        "queries_used": artifact_report["run"]["queries_used"],
    }
    if task == "1A":
        row["best_ood_mse"] = (report.get("best_discovery_hypothesis") or {}).get("mse")
        row["random_ast_mse"] = report["baselines"]["random_ast_search"]["mse"]
        row["global_polynomial_mse"] = report["baselines"]["degree3_polynomial_ridge"]["mse"]
    elif task == "1B":
        row["best_ood_mse"] = (report.get("best_discovery_hypothesis") or {}).get("mse")
        comparison = report["post_refit_predictive_comparison"]
        row["active_ood_mse"] = comparison["active"]["selected_model"]["mse"]
        row["matched_random_ood_mse"] = comparison["matched_random"]["selected_model"]["mse"]
        row["active_minus_random_ood_mse_improvement"] = comparison["active_minus_random_ood_mse_improvement"]
        row["active_beats_random"] = comparison["active_beats_random"]
        row["active_random_disagreement_ratio"] = report["query_selection_ablation"]["active_to_random_disagreement_ratio"]
        row["refits_after_initial_design"] = comparison["active"]["refit_count_after_initial_design"]
        row["committee_archive"] = artifact_report.get("committee_archive")
    else:
        row["estimated_boundary"] = report["estimated_boundary"]
        row["boundary_absolute_error"] = report["absolute_boundary_error"]
        row["within_two_percent_span"] = report["boundary_within_two_percent_target"]
        row["piecewise_holdout_mse"] = report["holdout_scores"]["piecewise_regime_model"]["mse"]
        row["global_cubic_holdout_mse"] = report["holdout_scores"]["global_cubic_baseline"]["mse"]
    return row


def write_summary(output_dir: Path, records: list[dict], expected_runs: int) -> dict:
    completed, integrity_failures = verified_completed_records(records, output_dir)
    verified_keys = {str(row["key"]) for row in completed if row.get("key")}
    failed_attempts = [row for row in records if row.get("status") == "failed"]
    completed_count = len(verified_keys)
    summary = {
        "schema_version": "1.2.0",
        "expected_runs": expected_runs,
        "completed_runs": completed_count,
        "remaining_runs": max(0, expected_runs - completed_count),
        "attempt_count": len(records),
        "failed_attempt_count": len(failed_attempts),
        "unverified_completion_count": len(integrity_failures),
        "integrity_failures": integrity_failures,
        "results": completed,
        "failed_attempts": failed_attempts,
        "note": (
            "A slice counts as complete only when both its solver artifact and frozen evaluation "
            "exist and match SHA-256 digests stored in the synced checkpoint record. Legacy or "
            "damaged completion records are rerun on resume."
        ),
    }
    atomic_write_json(output_dir / "sweep_summary.json", summary)
    return summary


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Run checkpointed, resumable private discovery benchmark slices"
    )
    parser.add_argument("--tasks", nargs="+", choices=["1A", "1B", "1C"], default=["1A", "1B", "1C"])
    parser.add_argument("--seeds", nargs="+", type=int, default=[1, 17, 42, 99])
    parser.add_argument("--noises", nargs="+", type=float, default=[0.05, 0.15])
    parser.add_argument("--budget-1a", type=int, default=40)
    parser.add_argument("--budget-1b", type=int, default=23)
    parser.add_argument("--budget-1c", type=int, default=40)
    parser.add_argument("--chunk-size", type=int, default=1, help="Maximum slices to attempt in this invocation")
    parser.add_argument("--timeout-seconds", type=int, default=300)
    parser.add_argument("--output-dir", type=Path, default=None)
    parser.add_argument("--resume", action="store_true", help="Continue an existing sweep with the same manifest")
    args = parser.parse_args()
    if not args.seeds or not args.tasks:
        parser.error("at least one task and seed are required")
    if args.chunk_size < 1 or args.timeout_seconds < 1:
        parser.error("chunk-size and timeout-seconds must be positive")
    if min(args.budget_1a, args.budget_1b, args.budget_1c) < 1:
        parser.error("query budgets must be positive")
    if any(noise < 0 or not math.isfinite(noise) for noise in args.noises):
        parser.error("noise values must be finite and non-negative")
    if args.resume and args.output_dir is None:
        parser.error("--resume requires the original --output-dir")

    cases = build_cases(
        args.tasks, args.seeds, args.noises,
        args.budget_1a, args.budget_1b, args.budget_1c,
    )
    config = {
        "tasks": list(dict.fromkeys(args.tasks)),
        "seeds": list(dict.fromkeys(args.seeds)),
        "noises": list(dict.fromkeys(args.noises)),
        "budgets": {"1A": args.budget_1a, "1B": args.budget_1b, "1C": args.budget_1c},
        "cases": cases,
    }
    if args.output_dir is None:
        stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
        output_dir = ROOT / "artifacts" / f"benchmark_sweep_{stamp}"
    else:
        output_dir = args.output_dir
        if not output_dir.is_absolute():
            output_dir = (Path.cwd() / output_dir).resolve()
    output_dir.mkdir(parents=True, exist_ok=True)
    manifest_path = output_dir / "sweep_manifest.json"
    checkpoint_path = output_dir / "checkpoint.jsonl"

    if args.resume:
        if not manifest_path.exists():
            parser.error(f"Cannot resume: missing manifest at {manifest_path}")
        existing = json.loads(manifest_path.read_text(encoding="utf-8"))
        if existing.get("config") != config:
            parser.error("Sweep arguments do not match the saved manifest; use the original task/seed/noise/budget set")
    else:
        if manifest_path.exists() or checkpoint_path.exists():
            parser.error(f"Sweep already exists at {output_dir}; pass --resume to continue")
        atomic_write_json(manifest_path, {
            "schema_version": "1.0.0",
            "created_at": datetime.now(timezone.utc).isoformat(),
            "config": config,
        })

    records = read_checkpoint(checkpoint_path)
    done, _integrity_failures = verified_completed_keys(records, output_dir)
    pending = [case for case in cases if case_key(case) not in done]
    chunk = pending[:args.chunk_size]
    write_summary(output_dir, records, len(cases))

    for case in chunk:
        key = case_key(case)
        attempt = 1 + sum(1 for row in records if row.get("key") == key)
        try:
            row = run_one(case, output_dir, timeout_seconds=args.timeout_seconds)
            row["attempt"] = attempt
        except Exception as exc:
            row = {
                "key": key, "status": "failed", "attempt": attempt,
                "task": case["task"], "seed": case["seed"],
                "noise_sigma": case["noise"], "query_budget": case["budget"],
                "error_type": type(exc).__name__,
                "error": str(exc)[:1200],
            }
        append_checkpoint(checkpoint_path, row)
        records.append(row)
        summary = write_summary(output_dir, records, len(cases))
        print(json.dumps({
            "key": key, "status": row["status"],
            "completed_runs": summary["completed_runs"],
            "remaining_runs": summary["remaining_runs"],
            "checkpoint": str(checkpoint_path),
        }))

    summary = write_summary(output_dir, records, len(cases))
    print(json.dumps({
        "summary": str(output_dir / "sweep_summary.json"),
        "checkpoint": str(checkpoint_path),
        "attempted_this_chunk": len(chunk),
        "completed_runs": summary["completed_runs"],
        "remaining_runs": summary["remaining_runs"],
    }))


if __name__ == "__main__":
    main()
