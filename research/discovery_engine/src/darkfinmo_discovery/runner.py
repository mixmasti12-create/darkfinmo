from __future__ import annotations

import argparse
from datetime import datetime, timezone
import hashlib
import json
import math
import os
import random
import subprocess
import sys
import time
from pathlib import Path
from typing import Protocol

import numpy as np
from jsonschema import validate as validate_json_schema

from .active import select_diverse_committee, select_max_disagreement
from .archive import HypothesisArchive
from .ast_ops import canonical, evaluate, fit_constants, mutate, node_count, random_tree, seed_trees
from .contracts import ASTNode, Hypothesis, ValidityDomain, validate_run_report
from .regime import fit_regime_models


class Simulator(Protocol):
    def query(self, x: float) -> tuple[float, int]: ...


class JsonLineSimulator:
    """Narrow RPC client; the solver never imports the private oracle package."""

    def __init__(self, process: subprocess.Popen[str]) -> None:
        self.process = process

    def query(self, x: float) -> tuple[float, int]:
        if self.process.stdin is None or self.process.stdout is None:
            raise RuntimeError("Simulator pipe unavailable")
        self.process.stdin.write(json.dumps({"x": float(x)}) + "\n")
        self.process.stdin.flush()
        line = self.process.stdout.readline()
        if not line:
            raise RuntimeError("Simulator terminated before responding")
        response = json.loads(line)
        if "error" in response:
            raise RuntimeError(response["error"])
        return float(response["y"]), int(response["query_index"])


def _score(tree, xs: np.ndarray, ys: np.ndarray) -> float:
    try:
        pred = evaluate(tree, xs)
        if not np.all(np.isfinite(pred)):
            return 1e30
        return float(np.mean((pred - ys) ** 2))
    except (ValueError, OverflowError, FloatingPointError):
        return 1e30


def _git_commit(root: Path) -> str:
    override = os.environ.get("GIT_COMMIT")
    if override:
        return override
    try:
        result = subprocess.run(
            ["git", "-C", str(root), "rev-parse", "HEAD"],
            capture_output=True, text=True, check=True, timeout=2,
        )
        return result.stdout.strip()
    except (OSError, subprocess.SubprocessError):
        return "unknown"


def discover(
    sim: Simulator, *, seed: int = 17, budget: int = 40, generations: int = 5,
    population_size: int = 32, archive_path: str | Path = ":memory:",
    git_commit: str = "unknown",
) -> dict:
    """Run a blinded search. Only observations returned by Simulator are visible here."""
    started = time.monotonic()
    rng = random.Random(seed)
    xs_query = np.linspace(-3.0, 3.0, budget)
    observations: list[tuple[float, float, int]] = []
    for x in xs_query:
        y, idx = sim.query(float(x))
        observations.append((float(x), y, idx))
    xs = np.asarray([r[0] for r in observations])
    ys = np.asarray([r[1] for r in observations])
    candidates = seed_trees() + [
        random_tree(rng, 3) for _ in range(max(0, population_size - len(seed_trees())))
    ]
    archive = HypothesisArchive(archive_path)
    seen: set[str] = set()
    for generation in range(generations):
        polished = []
        for tree in candidates:
            tree = fit_constants(tree, xs, ys)
            expr = canonical(tree)
            if expr in seen:
                continue
            seen.add(expr)
            mse = _score(tree, xs, ys)
            if not math.isfinite(mse) or mse >= 1e20:
                continue
            hypothesis_id = hashlib.sha256(expr.encode("utf-8")).hexdigest()[:16]
            hypothesis = Hypothesis(
                hypothesis_id, expr, tree, node_count(tree), mse, None,
                ValidityDomain({"x": (float(xs.min()), float(xs.max()))}),
            )
            archive.add(hypothesis)
            polished.append((mse + 0.002 * node_count(tree), tree))
        polished.sort(key=lambda item: item[0])
        elites = [tree for _, tree in polished[:max(8, population_size // 5)]]
        if not elites:
            elites = [random_tree(rng, 3)]
        candidates = list(elites)
        while len(candidates) < population_size:
            parent = rng.choice(elites)
            candidates.append(mutate(parent, rng, sigma=max(0.04, 0.3 / (generation + 1))))
    front = archive.pareto_front(limit=20)
    archive.close()
    return {
        "schema_version": "1.0.0",
        "engine": "darkfinmo-discovery",
        "engine_version": "0.4.0",
        "run": {
            "task": "1A", "seed": seed, "query_budget": budget,
            "queries_used": len(observations),
            "wall_clock_seconds": round(time.monotonic() - started, 6),
            "python_version": sys.version.split()[0], "git_commit": git_commit,
        },
        "observations": [
            {"x": x, "y": y, "query_index": i} for x, y, i in observations
        ],
        "pareto_hypotheses": front,
        "falsification_log": [],
        "limitations": [
            "Training residual is not an OOD score.",
            "Epistemic uncertainty is null until a calibrated ensemble estimator is implemented.",
            "Validity bounds are empirical observation bounds, not a mathematical proof.",
            "The prototype uses a small expression grammar and derivative-free coordinate polishing.",
        ],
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


def _stage1b_candidates(seed: int, candidate_count: int) -> list[ASTNode]:
    """Build a target-agnostic grammar population before looking at its scores."""
    if candidate_count < len(seed_trees()):
        raise ValueError(f"candidate_count must be at least {len(seed_trees())}")
    rng = random.Random(seed)
    base = seed_trees()
    candidates = list(base)
    while len(candidates) < candidate_count:
        if rng.random() < 0.7:
            parent = rng.choice(base)
            candidates.append(mutate(parent, rng, sigma=0.25))
        else:
            candidates.append(random_tree(rng, max_depth=3))
    return candidates


def _refit_stage1b_archive(
    candidates: list[ASTNode],
    train_x: np.ndarray,
    train_y: np.ndarray,
    *,
    archive_path: str | Path = ":memory:",
    fit_rounds: int = 3,
) -> tuple[list[dict], list[dict], list[ASTNode], list[dict], int, float, str]:
    """Refit the fixed candidate pool on every observation and select a fresh committee."""
    persistent = str(archive_path) != ":memory:"
    if persistent:
        path = Path(archive_path)
        for candidate_path in (path, Path(str(path) + "-wal"), Path(str(path) + "-shm")):
            try:
                candidate_path.unlink()
            except FileNotFoundError:
                pass

    archive = HypothesisArchive(archive_path)
    seen: set[str] = set()
    archived_count = 0
    try:
        for raw_tree in candidates:
            tree = fit_constants(raw_tree, train_x, train_y, rounds=fit_rounds)
            expression = canonical(tree)
            if expression in seen:
                continue
            seen.add(expression)
            train_mse = _score(tree, train_x, train_y)
            if not math.isfinite(train_mse) or train_mse >= 1e20:
                continue
            digest = hashlib.sha256(expression.encode("utf-8")).hexdigest()[:16]
            hypothesis = Hypothesis(
                digest, expression, tree, node_count(tree), train_mse, None,
                ValidityDomain({"x": (float(train_x.min()), float(train_x.max()))}),
            )
            archived_count += int(archive.add(hypothesis))

        archive_front = archive.pareto_front(limit=100)
        committee_candidates = archive_front
        committee_source = "sqlite_pareto_front"
        if len(committee_candidates) < 2:
            # A one-point Pareto front is a valid outcome: one simple model may
            # dominate every other fitted candidate on (MSE, complexity). The
            # archive still contains real, refitted alternatives. Use those
            # only for diversity selection; never fabricate or hand-seed one.
            committee_candidates = archive.all_hypotheses(limit=100)
            committee_source = "sqlite_full_archive_fallback_single_point_pareto_front"
        archive_trees = [ASTNode.from_dict(row["ast"]) for row in committee_candidates]
        if len(archive_trees) < 2:
            raise RuntimeError(
                "SQLite archive retained fewer than two fitted committee candidates; "
                "refusing to fabricate or hand-seed a committee"
            )
        committee = []
        selection = []
        used_tolerance = None
        for tolerance in (0.02, 0.05, 0.1, 0.25, 0.5, 1.0, 2.0, 5.0, 10.0, 50.0, 1e30):
            committee, selection = select_diverse_committee(
                archive_trees, train_x, train_y, np.linspace(-3.0, 3.0, 1201),
                loss_tolerance=tolerance, max_size=6,
            )
            if len(committee) >= 2:
                used_tolerance = tolerance
                break
        if len(committee) < 2:
            raise RuntimeError("Refitted SQLite candidate pool cannot support a two-member disagreement committee")
        return (
            archive_front, committee_candidates, committee, selection,
            archived_count, used_tolerance, committee_source,
        )
    finally:
        archive.close()


def _stage1b_refit_record(
    observation_count: int,
    candidate_pool_size: int,
    archive_front: list[dict],
    committee_candidates: list[dict],
    committee: list[ASTNode],
    committee_source: str,
) -> dict:
    selected = {canonical(tree) for tree in committee}
    selected_rows = [row for row in committee_candidates if row["canonical_expr"] in selected]
    selected_rows.sort(key=lambda row: (row["train_mse"], row["complexity"]))
    best = selected_rows[0] if selected_rows else None
    return {
        "observation_count": observation_count,
        "candidate_pool_size": candidate_pool_size,
        "pareto_front_size": len(archive_front),
        "committee_candidate_pool_size": len(committee_candidates),
        "committee_selection_source": committee_source,
        "selected_committee_size": len(committee),
        "best_training_expression": best["canonical_expr"] if best else None,
        "best_training_mse": best["train_mse"] if best else None,
    }


def discover_stage1b(
    sim: Simulator, *, seed: int = 17, budget: int = 23,
    archive_path: str | Path = ":memory:", candidate_count: int = 96,
    git_commit: str = "unknown",
) -> dict:
    """Run active disagreement with a full candidate refit after every new observation."""
    initial_count = 8
    if budget <= initial_count:
        raise ValueError("Stage 1B budget must exceed the initial design size")
    started = time.monotonic()
    initial_xs = np.linspace(-1.0, 1.0, initial_count)
    observations: list[tuple[float, float, int]] = []
    for x in initial_xs:
        y, index = sim.query(float(x))
        observations.append((float(x), y, index))

    candidates = _stage1b_candidates(seed, candidate_count)
    train_x = np.asarray([row[0] for row in observations], dtype=float)
    train_y = np.asarray([row[1] for row in observations], dtype=float)
    archive_front, committee_candidates, committee, selection, archived_count, selection_tolerance, committee_source = _refit_stage1b_archive(
        candidates, train_x, train_y, fit_rounds=8,
    )
    refit_history = [
        _stage1b_refit_record(
            len(observations), len(candidates), archive_front,
            committee_candidates, committee, committee_source,
        )
    ]
    queried = [float(x) for x in initial_xs]
    active_log = []

    for step in range(budget - initial_count):
        query_x, score, predictions = select_max_disagreement(
            committee, np.linspace(-3.0, 3.0, 1201), queried, min_distance=0.12,
        )
        observed_y, query_index = sim.query(query_x)
        active_log.append({
            "x": query_x,
            "committee_variance": score,
            "committee_predictions": predictions,
            "observed_y": observed_y,
            "query_index": query_index,
            "committee_generation": step,
            "refit_observation_count_before_query": len(observations),
        })
        queried.append(query_x)
        observations.append((query_x, observed_y, query_index))

        train_x = np.asarray([row[0] for row in observations], dtype=float)
        train_y = np.asarray([row[1] for row in observations], dtype=float)
        final_refit = step == budget - initial_count - 1
        archive_front, committee_candidates, committee, selection, archived_count, selection_tolerance, committee_source = _refit_stage1b_archive(
            candidates, train_x, train_y,
            archive_path=archive_path if final_refit else ":memory:",
            fit_rounds=3,
        )
        refit_history.append(
            _stage1b_refit_record(
                len(observations), len(candidates), archive_front,
                committee_candidates, committee, committee_source,
            )
        )
        active_log[-1]["post_refit_observation_count"] = len(observations)
        active_log[-1]["post_refit_committee_size"] = len(committee)
        active_log[-1]["post_refit_best_training_mse"] = refit_history[-1]["best_training_mse"]

    selected_canonical = {canonical(tree) for tree in committee}
    hypotheses = [
        row for row in committee_candidates
        if row["canonical_expr"] in selected_canonical
    ]
    hypotheses.sort(key=lambda item: (item["train_mse"], item["complexity"]))
    return {
        "schema_version": "1.0.0",
        "engine": "darkfinmo-discovery",
        "engine_version": "0.4.0",
        "run": {
            "task": "1B", "seed": seed, "query_budget": budget,
            "queries_used": len(observations), "noise_sigma": 0.0,
            "wall_clock_seconds": round(time.monotonic() - started, 6),
            "python_version": sys.version.split()[0], "git_commit": git_commit,
        },
        "observations": [
            {"x": x, "y": y, "query_index": i} for x, y, i in observations
        ],
        "pareto_hypotheses": archive_front,
        "committee_hypotheses": hypotheses,
        "active_query_log": active_log,
        "committee_refit": {
            "strategy": "refit_fixed_candidate_pool_after_every_observation",
            "initial_fit_rounds": 8,
            "subsequent_fit_rounds": 3,
            "committee_loss_tolerance": selection_tolerance,
            "refit_count_after_initial_design": budget - initial_count,
            "final_observation_count": len(observations),
            "history": refit_history,
        },
        "committee_archive": {
            "backend": "sqlite",
            "source": (
                "sqlite_pareto_front_after_iterative_refit"
                if committee_source == "sqlite_pareto_front"
                else "sqlite_pareto_front_with_sqlite_archive_diversity_fallback"
            ),
            "committee_selection_source": committee_source,
            "archive_file": None if str(archive_path) == ":memory:" else Path(archive_path).name,
            "candidate_pool_size": len(candidates),
            "unique_hypotheses_archived": archived_count,
            "pareto_front_size": len(archive_front),
            "committee_candidate_pool_size": len(committee_candidates),
            "selected_committee_size": len(committee),
            "selection_loss_tolerance": selection_tolerance,
            "final_training_observation_count": len(observations),
        },
        "query_policy": {
            "name": "archive_pareto_iterative_refit_disagreement",
            "initial_domain": [-1.0, 1.0],
            "candidate_domain": [-3.0, 3.0],
            "initial_queries": initial_count,
            "active_queries": budget - initial_count,
            "minimum_separation": 0.12,
            "disagreement_metric": (
                "variance across a diverse committee selected from the refitted SQLite Pareto front; "
                "when that front contains one candidate, selection uses the full deduplicated fitted SQLite archive"
            ),
            "committee_selection": selection,
            "committee_selection_source": committee_source,
            "committee_note": (
                "A fixed target-agnostic pool of grammar templates, seeded mutations and random ASTs "
                "is fitted on the initial observations, then fully refitted and reselected after every "
                "active oracle response. The candidate pool itself is held fixed across the trajectory. "
                "If a single candidate dominates the Pareto front, committee diversity selection uses "
                "the complete deduplicated fitted SQLite archive and records that fallback explicitly."
            ),
        },
        "falsification_log": [],
        "limitations": [
            "The archive is rebuilt from a fixed grammar and per-run candidate pool; it is not a persistent cross-run knowledge base.",
            "The selected committee is small and its disagreement is not a calibrated epistemic uncertainty estimate.",
            "The candidate pool is fixed during the run; new structural candidates are not evolved from later observations.",
            "The synthetic target demonstrates closed-loop refitting mechanics, not broad discovery ability.",
        ],
    }

def discover_stage1c(
    sim: Simulator, *, task: str = "1C", seed: int = 17, budget: int = 40,
    noise: float = 0.05, git_commit: str = "unknown",
) -> dict:
    """Detect one continuous kink; 1C-step deliberately violates its continuity assumption."""
    if task not in {"1C", "1C-step"}:
        raise ValueError(f"Unsupported Stage 1C task: {task}")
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
        "schema_version": "1.0.0",
        "engine": "darkfinmo-discovery",
        "engine_version": "0.4.0",
        "run": {
            "task": task, "seed": seed, "query_budget": budget,
            "queries_used": len(observations), "noise_sigma": noise,
            "wall_clock_seconds": round(time.monotonic() - started, 6),
            "python_version": sys.version.split()[0], "git_commit": git_commit,
        },
        "observations": [
            {"x": x, "y": y, "query_index": i} for x, y, i in observations
        ],
        "pareto_hypotheses": [],
        "regime_analysis": analysis,
        "falsification_log": [],
        "limitations": [
            "The regime detector is limited to one continuous quadratic-left/linear-right split.",
            "Boundary resolution is limited by the sampled x grid.",
            "This is a synthetic kink benchmark, not a general change-point detector.",
            "The model assumes continuity; 1C-step is an explicit misspecification probe.",
            "Noise sensitivity is measured in the frozen multi-seed sweep; higher-noise misses are retained.",
        ],
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Run the blinded DarkFinMo discovery benchmark")
    parser.add_argument("--task", choices=["1A", "1B", "1C", "1C-step"], default="1A")
    parser.add_argument("--seed", type=int, default=17)
    parser.add_argument("--budget", type=int, default=None)
    parser.add_argument("--noise", type=float, default=0.05)
    parser.add_argument("--output", type=Path, default=None)
    args = parser.parse_args()
    if args.noise < 0 or not math.isfinite(args.noise):
        parser.error("noise must be a finite non-negative value")
    budget = args.budget if args.budget is not None else {"1A": 40, "1B": 23, "1C": 40, "1C-step": 40}[args.task]
    if budget < 1:
        parser.error("budget must be positive")
    root = Path(__file__).resolve().parents[2]
    if args.output is None:
        stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
        args.output = root / "artifacts" / f"discovery_run_{args.task}_{stamp}.json"
    args.output.parent.mkdir(parents=True, exist_ok=True)
    archive_path = _prepare_archive_path(args.output) if args.task in {"1A", "1B"} else None
    oracle = root / "benchmark_private" / "oracle_sim.py"
    proc = subprocess.Popen(
        [
            sys.executable, str(oracle), "--serve", "--task", args.task,
            "--seed", str(args.seed), "--budget", str(budget), "--noise", str(args.noise),
        ],
        stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=sys.stderr,
        text=True, bufsize=1,
    )
    try:
        client = JsonLineSimulator(proc)
        if args.task == "1A":
            report = discover(
                client, seed=args.seed, budget=budget, archive_path=str(archive_path),
                git_commit=_git_commit(root),
            )
        elif args.task == "1B":
            report = discover_stage1b(
                client, seed=args.seed, budget=budget, archive_path=archive_path,
                git_commit=_git_commit(root),
            )
        else:
            report = discover_stage1c(
                client, task=args.task, seed=args.seed, budget=budget, noise=args.noise,
                git_commit=_git_commit(root),
            )
    finally:
        if proc.stdin:
            proc.stdin.close()
        return_code = proc.wait(timeout=5)
        if return_code != 0:
            raise RuntimeError(f"Private simulator exited with status {return_code}")
    validate_run_report(report)
    schema = json.loads((root / "artifact.schema.json").read_text(encoding="utf-8"))
    validate_json_schema(instance=report, schema=schema)
    args.output.write_text(
        json.dumps(report, indent=2, sort_keys=True, allow_nan=False) + "\n",
        encoding="utf-8",
    )
    print(json.dumps({
        "output": str(args.output),
        "queries_used": report["run"]["queries_used"],
        "hypotheses": len(report["pareto_hypotheses"]),
        "task": args.task,
    }))


if __name__ == "__main__":
    main()
