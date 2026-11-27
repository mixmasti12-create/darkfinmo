from __future__ import annotations

import argparse
import json
import math
import random
import sys

from stage1c_registry import is_target_id, target_value


def truth(task: str, x: float) -> float:
    if is_target_id(task):
        return target_value(task, x)\n    if task == "1A":
        return 2.5 * math.sin(1.5 * x) + 0.4 * x * x
    if task == "1B":
        return math.sin(x)
    if task == "1C":
        return x * x if x <= 2.0 else 4.0 + 3.0 * (x - 2.0)
    if task == "1C-step":
        return 0.0 if x <= 2.0 else 1.0
    raise ValueError(f"Unknown task: {task}")


class Oracle:
    def __init__(self, task: str, seed: int, budget: int, noise: float = 0.05):
        self.task = task
        self.rng = random.Random(seed)
        self.budget = budget
        self.noise = 0.0 if task == "1B" else noise
        self.count = 0

    def query(self, x: float) -> dict:
        if self.count >= self.budget:
            raise RuntimeError("Simulator query budget exhausted")
        if not math.isfinite(x) or abs(x) > 10:
            raise ValueError("Query x must be finite and within [-10, 10]")
        self.count += 1
        return {"y": truth(self.task, x) + self.rng.gauss(0.0, self.noise), "query_index": self.count}


def serve(args: argparse.Namespace) -> None:
    oracle = Oracle(args.task, args.seed, args.budget, args.noise)
    for line in sys.stdin:
        try:
            request = json.loads(line)
            print(json.dumps(oracle.query(float(request["x"]))), flush=True)
        except Exception as exc:
            print(json.dumps({"error": str(exc)}), flush=True)
            if "budget exhausted" in str(exc):
                break


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--serve", action="store_true")
    parser.add_argument("--task", choices=["1A", "1B", "1C", "1C-step", "OG-HARMONIC-MIXTURE", "OG-MODULATED-TRIG", "OG-PRODUCT-OSCILLATION", "OG-POLY-TRIG-MIXTURE"], default="1A")
    parser.add_argument("--seed", type=int, default=17)
    parser.add_argument("--budget", type=int, default=40)
    parser.add_argument("--noise", type=float, default=0.05)
    args = parser.parse_args()
    if args.serve:
        serve(args)


if __name__ == "__main__":
    main()
