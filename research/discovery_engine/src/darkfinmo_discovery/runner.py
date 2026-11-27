from __future__ import annotations

import argparse
from datetime import datetime, timezone
import json
import math
import os
import random
import subprocess
import sys
import time
import hashlib
from pathlib import Path
from typing import Protocol

import numpy as np
from jsonschema import validate as validate_json_schema

from .archive import HypothesisArchive
from .ast_ops import canonical, evaluate, fit_constants, mutate, node_count, random_tree, seed_trees
from .contracts import Hypothesis, ValidityDomain, validate_run_report


class Simulator(Protocol):
    def query(self, x: float) -> tuple[float, int]: ...


class JsonLineSimulator:
    """Narrow RPC client; the solver never imports the private oracle package."""
    def __init__(self, process: subprocess.Popen[str]) -> None:
        self.process = process

    def query(self, x: float) -> tuple[float, int]:
        if self.process.stdin is None or self.process.stdout is None: raise RuntimeError("Simulator pipe unavailable")
        self.process.stdin.write(json.dumps({"x": float(x)}) + "\n"); self.process.stdin.flush()
        line = self.process.stdout.readline()
        if not line: raise RuntimeError("Simulator terminated before responding")
        response = json.loads(line)
        if "error" in response: raise RuntimeError(response["error"])
        return float(response["y"]), int(response["query_index"])


def _score(tree, xs: np.ndarray, ys: np.ndarray) -> float:
    try:
        pred = evaluate(tree, xs)
        if not np.all(np.isfinite(pred)): return 1e30
        return float(np.mean((pred - ys) ** 2))
    except (ValueError, OverflowError, FloatingPointError): return 1e30


def _git_commit(root: Path) -> str:
    override = os.environ.get("GIT_COMMIT")
    if override: return override
    try:
        result = subprocess.run(["git", "-C", str(root), "rev-parse", "HEAD"], capture_output=True, text=True, check=True, timeout=2)
        return result.stdout.strip()
    except (OSError, subprocess.SubprocessError):
        return "unknown"


def discover(sim: Simulator, *, seed: int = 17, budget: int = 40, generations: int = 5, population_size: int = 32, archive_path: str = ":memory:", git_commit: str = "unknown") -> dict:
    """Run a blinded search. Only observations returned by Simulator are visible here."""
    started = time.monotonic(); rng = random.Random(seed)
    xs_query = np.linspace(-3.0, 3.0, budget)
    observations: list[tuple[float, float, int]] = []
    for x in xs_query:
        y, idx = sim.query(float(x)); observations.append((float(x), y, idx))
    xs = np.asarray([r[0] for r in observations]); ys = np.asarray([r[1] for r in observations])
    candidates = seed_trees() + [random_tree(rng, 3) for _ in range(max(0, population_size - len(seed_trees())))]
    archive = HypothesisArchive(archive_path)
    seen: set[str] = set()
    for generation in range(generations):
        polished = []
        for tree in candidates:
            tree = fit_constants(tree, xs, ys)
            expr = canonical(tree)
            if expr in seen: continue
            seen.add(expr)
            mse = _score(tree, xs, ys)
            if not math.isfinite(mse) or mse >= 1e20: continue
            hypothesis_id = hashlib.sha256(expr.encode("utf-8")).hexdigest()[:16]
            h = Hypothesis(hypothesis_id, expr, tree, node_count(tree), mse, None, ValidityDomain({"x": (float(xs.min()), float(xs.max()))}))
            archive.add(h); polished.append((mse + 0.002 * node_count(tree), tree))
        polished.sort(key=lambda item: item[0])
        elites = [tree for _, tree in polished[: max(8, population_size // 5)]]
        if not elites: elites = [random_tree(rng, 3)]
        candidates = list(elites)
        while len(candidates) < population_size:
            parent = rng.choice(elites)
            candidates.append(mutate(parent, rng, sigma=max(0.04, 0.3 / (generation + 1))))
    front = archive.pareto_front(limit=20)
    archive.close()
    return {
        "schema_version": "1.0.0", "engine": "darkfinmo-discovery", "engine_version": "0.1.0",
        "run": {"seed": seed, "query_budget": budget, "queries_used": len(observations), "wall_clock_seconds": round(time.monotonic() - started, 6), "python_version": sys.version.split()[0], "git_commit": git_commit},
        "observations": [{"x": x, "y": y, "query_index": i} for x, y, i in observations],
        "pareto_hypotheses": front,
        "falsification_log": [],
        "limitations": ["Training residual is not an OOD score.", "Epistemic uncertainty is null until a calibrated ensemble estimator is implemented.", "Validity bounds are empirical observation bounds, not a mathematical proof.", "Prototype 0.1 uses a small expression grammar and derivative-free coordinate polishing."],
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Run the blinded DarkFinMo Stage 1 discovery loop")
    parser.add_argument("--task", choices=["1A"], default="1A")
    parser.add_argument("--seed", type=int, default=17)
    parser.add_argument("--budget", type=int, default=40)
    parser.add_argument("--output", type=Path, default=None)
    args = parser.parse_args()
    root = Path(__file__).resolve().parents[2]
    if args.output is None:
        stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
        args.output = root / "artifacts" / f"discovery_run_{stamp}.json"
    args.output.parent.mkdir(parents=True, exist_ok=True)
    oracle = root / "benchmark_private" / "oracle_sim.py"
    proc = subprocess.Popen([sys.executable, str(oracle), "--serve", "--task", args.task, "--seed", str(args.seed), "--budget", str(args.budget)], stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=sys.stderr, text=True, bufsize=1)
    try:
        report = discover(JsonLineSimulator(proc), seed=args.seed, budget=args.budget, archive_path=str(args.output.parent / "hypotheses.sqlite"), git_commit=_git_commit(root))
    finally:
        if proc.stdin: proc.stdin.close()
        proc.wait(timeout=5)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    validate_run_report(report)
    schema = json.loads((root / "artifact.schema.json").read_text(encoding="utf-8"))
    validate_json_schema(instance=report, schema=schema)
    args.output.write_text(json.dumps(report, indent=2, sort_keys=True, allow_nan=False) + "\n", encoding="utf-8")
    print(json.dumps({"output": str(args.output), "queries_used": report["run"]["queries_used"], "hypotheses": len(report["pareto_hypotheses"])}))

if __name__ == "__main__": main()
