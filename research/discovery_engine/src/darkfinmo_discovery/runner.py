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

from .active import committee_disagreement, seeded_disagreement_committee, select_diverse_committee, select_max_disagreement
from .archive import HypothesisArchive
from .ast_ops import canonical, evaluate, fit_constants, mutate, node_count, random_tree, seed_trees
from .contracts import Hypothesis, ValidityDomain, validate_run_report
from .regime import fit_regime_models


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
        "schema_version": "1.0.0", "engine": "darkfinmo-discovery", "engine_version": "0.2.0",
        "run": {"seed": seed, "query_budget": budget, "queries_used": len(observations), "wall_clock_seconds": round(time.monotonic() - started, 6), "python_version": sys.version.split()[0], "git_commit": git_commit},
        "observations": [{"x": x, "y": y, "query_index": i} for x, y, i in observations],
        "pareto_hypotheses": front,
        "falsification_log": [],
        "limitations": ["Training residual is not an OOD score.", "Epistemic uncertainty is null until a calibrated ensemble estimator is implemented.", "Validity bounds are empirical observation bounds, not a mathematical proof.", "Prototype 0.1 uses a small expression grammar and derivative-free coordinate polishing."],
    }




def _archive_path_for_output(output: Path) -> Path:
    return output.with_name(f"{output.stem}_hypotheses.sqlite")


def _prepare_archive_path(output: Path) -> Path:
    path = _archive_path_for_output(output)
    for candidate in (path, Path(str(path) + "-wal"), Path(str(path) + "-shm")):
        try:
            candidate.unlink()
        except FileNotFoundError:
            pass
    return path


def discover_stage1b(sim: Simulator, *, seed: int = 17, budget: int = 23, git_commit: str = "unknown") -> dict:
    """Active query-by-committee using a preregistered, diversity-filtered candidate pool."""
    initial_count = 8
    if budget <= initial_count:
        raise ValueError("Stage 1B budget must exceed the initial design size")
    started = time.monotonic()
    initial_xs = np.linspace(-1.0, 1.0, initial_count)
    observations = []
    for x in initial_xs:
        y, index = sim.query(float(x))
        observations.append((float(x), y, index))
    train_x = np.asarray([row[0] for row in observations], dtype=float)
    train_y = np.asarray([row[1] for row in observations], dtype=float)
    grid = np.linspace(-4.0, 4.0, 1601)
    committee, selection = select_diverse_committee(
        seeded_disagreement_committee(), train_x, train_y, grid,
        loss_tolerance=0.01, max_size=4,
    )
    queried = [float(x) for x in initial_xs]
    active_log = []
    for _ in range(budget - initial_count):
        query_x, score, predictions = select_max_disagreement(
            committee, grid, queried, min_distance=0.12,
        )
        observed_y, query_index = sim.query(query_x)
        active_log.append({
            "x": query_x, "committee_variance": score,
            "committee_predictions": predictions, "observed_y": observed_y,
            "query_index": query_index,
        })
        queried.append(query_x)
        observations.append((query_x, observed_y, query_index))
    all_x = np.asarray([row[0] for row in observations], dtype=float)
    all_y = np.asarray([row[1] for row in observations], dtype=float)
    hypotheses = []
    for tree in committee:
        expression = canonical(tree)
        digest = hashlib.sha256(expression.encode("utf-8")).hexdigest()[:16]
        hypotheses.append(Hypothesis(
            digest, expression, tree, node_count(tree), _score(tree, all_x, all_y), None,
            ValidityDomain({"x": (-4.0, 4.0)}),
        ).to_dict())
    hypotheses.sort(key=lambda item: (item["train_mse"], item["complexity"]))
    return {
        "schema_version": "1.0.0", "engine": "darkfinmo-discovery", "engine_version": "0.2.0",
        "run": {"task": "1B", "seed": seed, "query_budget": budget, "queries_used": len(observations),
                "noise_sigma": 0.0, "wall_clock_seconds": round(time.monotonic() - started, 6),
                "python_version": sys.version.split()[0], "git_commit": git_commit},
        "observations": [{"x": x, "y": y, "query_index": i} for x, y, i in observations],
        "pareto_hypotheses": hypotheses, "committee_hypotheses": hypotheses,
        "active_query_log": active_log,
        "query_policy": {
            "name": "seeded_query_by_committee", "initial_domain": [-1.0, 1.0],
            "candidate_domain": [-4.0, 4.0], "initial_queries": initial_count,
            "active_queries": budget - initial_count, "minimum_separation": 0.12,
            "disagreement_metric": "variance across a diversity-preserving committee",
            "committee_loss_tolerance": 0.01, "committee_selection": selection,
            "committee_note": "Seeded candidates are scored on initial observations, then retained within a train-loss tolerance and greedily diversified over the candidate domain; they are not yet generated from the evolutionary archive.",
        },
        "falsification_log": [],
        "limitations": [
            "The committee is seeded and fixed for this experiment; it is not generated from the SQLite archive.",
            "This synthetic target demonstrates query informativeness, not broad discovery ability.",
            "Epistemic uncertainty remains uncalibrated.",
        ],
    }


def discover_stage1c(sim: Simulator, *, seed: int = 17, budget: int = 40,
                     noise: float = 0.05, git_commit: str = "unknown") -> dict:
    """Detect one continuous quadratic-to-linear regime boundary with a BIC gate."""
    started = time.monotonic()
    query_xs = np.linspace(-1.0, 5.0, budget)
    observations = []
    for x in query_xs:
        y, index = sim.query(float(x))
        observations.append((float(x), y, index))
    xs = np.asarray([row[0] for row in observations], dtype=float)
    ys = np.asarray([row[1] for row in observations], dtype=float)
    analysis = fit_regime_models(xs, ys, min_points_per_regime=6)
    return {
        "schema_version": "1.0.0", "engine": "darkfinmo-discovery", "engine_version": "0.2.0",
        "run": {"task": "1C", "seed": seed, "query_budget": budget, "queries_used": len(observations),
                "noise_sigma": noise, "wall_clock_seconds": round(time.monotonic() - started, 6),
                "python_version": sys.version.split()[0], "git_commit": git_commit},
        "observations": [{"x": x, "y": y, "query_index": i} for x, y, i in observations],
        "pareto_hypotheses": [], "regime_analysis": analysis,
        "falsification_log": [],
        "limitations": [
            "The regime detector is limited to one continuous quadratic-left/linear-right split.",
            "Boundary resolution is limited by the sampled x grid.",
            "This is a synthetic kink benchmark, not a general change-point detector.",
            "Noise sensitivity is measured in the frozen multi-seed sweep; higher-noise misses are retained.",
        ],
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Run the blinded DarkFinMo discovery benchmark")
    parser.add_argument("--task", choices=["1A", "1B", "1C"], default="1A")
    parser.add_argument("--seed", type=int, default=17)
    parser.add_argument("--budget", type=int, default=None)
    parser.add_argument("--noise", type=float, default=0.05)
    parser.add_argument("--output", type=Path, default=None)
    args = parser.parse_args()
    if args.noise < 0 or not math.isfinite(args.noise):
        parser.error("noise must be a finite non-negative value")
    budget = args.budget if args.budget is not None else {"1A": 40, "1B": 23, "1C": 40}[args.task]
    if budget < 1:
        parser.error("budget must be positive")
    root = Path(__file__).resolve().parents[2]
    if args.output is None:
        stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
        args.output = root / "artifacts" / f"discovery_run_{args.task}_{stamp}.json"
    args.output.parent.mkdir(parents=True, exist_ok=True)
    archive_path = _prepare_archive_path(args.output) if args.task == "1A" else None
    oracle = root / "benchmark_private" / "oracle_sim.py"
    proc = subprocess.Popen(
        [sys.executable, str(oracle), "--serve", "--task", args.task, "--seed", str(args.seed),
         "--budget", str(budget), "--noise", str(args.noise)],
        stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=sys.stderr,
        text=True, bufsize=1,
    )
    try:
        client = JsonLineSimulator(proc)
        if args.task == "1A":
            report = discover(client, seed=args.seed, budget=budget,
                              archive_path=str(archive_path), git_commit=_git_commit(root))
        elif args.task == "1B":
            report = discover_stage1b(client, seed=args.seed, budget=budget, git_commit=_git_commit(root))
        else:
            report = discover_stage1c(client, seed=args.seed, budget=budget, noise=args.noise,
                                      git_commit=_git_commit(root))
    finally:
        if proc.stdin:
            proc.stdin.close()
        return_code = proc.wait(timeout=5)
        if return_code != 0:
            raise RuntimeError(f"Private simulator exited with status {return_code}")
    validate_run_report(report)
    schema = json.loads((root / "artifact.schema.json").read_text(encoding="utf-8"))
    validate_json_schema(instance=report, schema=schema)
    args.output.write_text(json.dumps(report, indent=2, sort_keys=True, allow_nan=False) + "\n", encoding="utf-8")
    print(json.dumps({"output": str(args.output), "queries_used": report["run"]["queries_used"],
                      "hypotheses": len(report["pareto_hypotheses"]), "task": args.task}))

if __name__ == "__main__": main()
