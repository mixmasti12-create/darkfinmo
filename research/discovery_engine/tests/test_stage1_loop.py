import json
import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / "src"


def test_oracle_budget_is_enforced():
    script = ROOT / "benchmark_private" / "oracle_sim.py"
    proc = subprocess.Popen([sys.executable, str(script), "--serve", "--task", "1A", "--budget", "1"], stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True)
    assert proc.stdin and proc.stdout
    proc.stdin.write('{"x": 0}\n'); proc.stdin.flush()
    first = json.loads(proc.stdout.readline())
    assert first["query_index"] == 1
    proc.stdin.write('{"x": 1}\n'); proc.stdin.flush()
    second = json.loads(proc.stdout.readline())
    assert "budget exhausted" in second["error"]
    proc.stdin.close(); proc.wait(timeout=3)


def test_stage1_run_respects_query_budget(tmp_path):
    env = dict(__import__("os").environ)
    env["PYTHONPATH"] = str(SRC)
    output = tmp_path / "run.json"
    run = subprocess.run([sys.executable, "-m", "darkfinmo_discovery.runner", "--task", "1A", "--budget", "12", "--output", str(output)], cwd=ROOT, env=env, capture_output=True, text=True, timeout=60)
    assert run.returncode == 0, run.stderr
    artifact = json.loads(output.read_text())
    assert artifact["run"]["queries_used"] == 12
    assert artifact["run"]["query_budget"] == 12
    assert artifact["pareto_hypotheses"]
    assert "ground_truth" not in json.dumps(artifact).lower()


def test_1a_beats_random_ast_and_polynomial_ridge_on_frozen_ood(tmp_path):
    env = dict(__import__("os").environ)
    env["PYTHONPATH"] = str(SRC)
    artifact = tmp_path / "run.json"
    run = subprocess.run([sys.executable, "-m", "darkfinmo_discovery.runner", "--task", "1A", "--budget", "40", "--output", str(artifactY], cwd=ROOT, env=env, capture_output=True, text=True, timeout=60)
    assert run.returncode == 0, run.stderr
    evaluation = tmp_path / "evaluation.json"
    scored = subprocess.run([sys.executable, str(ROOT / "benchmark_private" / "evaluate_frozen.py"), str(artifact), "--task", "1A", "--output", str(evaluation)], cwd=ROOT, env=env, capture_output=True, text=True, timeout=60)
    assert scored.returncode == 0, scored.stderr
    report = json.loads(evaluation.read_text())
    best = report["best_discovery_hypothesis"]["mse"]
    assert best < report["baselines"]["random_ast_search"]["mse"]
    assert best < report["baselines"]["degree3_polynomial_ridge"]["mse"]
