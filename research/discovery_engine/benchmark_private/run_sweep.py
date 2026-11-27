from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def run_one(task: str, seed: int, budget: int, noise: float, output_dir: Path) -> dict:
    artifact = output_dir / f"{task.lower()}_seed{seed}_noise{noise:g}.json"
    evaluation = artifact.with_name(artifact.stem + "_evaluation.json")
    env = dict(os.environ)
    env["PYTHONPATH"] = str(ROOT / "src")
    command = [sys.executable, "-m", "darkfinmo_discovery.runner", "--task", task,
               "--seed", str(seed), "--budget", str(budget), "--noise", str(noise),
               "--output", str(artifact)]
    subprocess.run(command, cwd=ROOT, env=env, check=True, capture_output=True, text=True, timeout=120)
    scoring = [sys.executable, str(ROOT / "benchmark_private" / "evaluate_frozen.py"),
               str(artifact), "--task", task, "--output", str(evaluation)]
    subprocess.run(scoring, cwd=ROOT, env=env, check=True, capture_output=True, text=True, timeout=120)
    report = json.loads(evaluation.read_text(encoding="utf-8"))
    row = {"task": task, "seed": seed, "noise_sigma": noise,
           "artifact": artifact.name, "evaluation": evaluation.name}
    if task == "1A":
        row["best_ood_mse"] = (report.get("best_discovery_hypothesis") or {}).get("mse")
        row["random_ast_mse"] = report["baselines"]["random_ast_search"]["mse"]
        row["global_polynomial_mse"] = report["baselines"]["degree3_polynomial_ridge"]["mse"]
    elif task == "1B":
        row["best_ood_mse"] = (report.get("best_discovery_hypothesis") or {}).get("mse")
        row["active_random_disagreement_ratio"] = report["query_selection_ablation"]["active_to_random_disagreement_ratio"]
    else:
        row["estimated_boundary"] = report["estimated_boundary"]
        row["boundary_absolute_error"] = report["absolute_boundary_error"]
        row["within_two_percent_span"] = report["boundary_within_two_percent_target"]
        row["piecewise_holdout_mse"] = report["holdout_scores"]["piecewise_regime_model"]["mse"]
        row["global_cubic_holdout_mse"] = report["holdout_scores"]["global_cubic_baseline"]["mse"]
    return row


def main() -> None:
    parser = argparse.ArgumentParser(description="Run reproducible private discovery benchmark sweeps")
    parser.add_argument("--tasks", nargs="+", choices=["1A", "1B", "1C"], default=["1A", "1B", "1C"])
    parser.add_argument("--seeds", nargs="+", type=int, default=[1, 17, 42, 99])
    parser.add_argument("--noises", nargs="+", type=float, default=[0.05, 0.15])
    parser.add_argument("--budget-1a", type=int, default=40)
    parser.add_argument("--budget-1b", type=int, default=23)
    parser.add_argument("--budget-1c", type=int, default=40)
    parser.add_argument("--output-dir", type=Path, default=None)
    args = parser.parse_args()
    if any(noise < 0 for noise in args.noises):
        parser.error("noise values must be non-negative")
    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    output_dir = args.output_dir or ROOT / "artifacts" / f"benchmark_sweep_{stamp}"
    output_dir.mkdir(parents=True, exist_ok=True)
    rows = []
    for task in args.tasks:
        for seed in args.seeds:
            if task == "1A":
                rows.append(run_one(task, seed, args.budget_1a, 0.05, output_dir))
            elif task == "1B":
                rows.append(run_one(task, seed, args.budget_1b, 0.0, output_dir))
            else:
                for noise in args.noises:
                    rows.append(run_one(task, seed, args.budget_1c, noise, output_dir))
    summary = {"schema_version": "1.0.0", "results": rows,
               "note": "Synthetic benchmarks only. The private evaluator runs after the solver process exits."}
    path = output_dir / "sweep_summary.json"
    path.write_text(json.dumps(summary, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    print(json.dumps({"summary": str(path), "runs": len(rows)}))


if __name__ == "__main__":
    main()
