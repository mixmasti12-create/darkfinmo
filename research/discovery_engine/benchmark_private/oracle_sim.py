from __future__ import annotations

import argparse
import json
import math
import random
import sys


def truth(task: str, x: float) -> float:
    if task == "1A": return 2.5 * math.sin(1.5 * x) + 0.4 * x * x
    if task == "1B": return math.sin(x)
    if task == "1C": return x * x if x <= 2.0 else 4.0 + 3.0 * (x - 2.0)
    raise ValueError(f"Unknown task: {task}")


class Oracle:
    def __init__(self, task: str, seed: int, budget: int, noise: float = 0.05):
        self.task, self.rng, self.budget, self.noise, self.count = task, random.Random(seed), budget, noise, 0

    def query(self, x: float) -> dict:
        if self.count >= self.budget: raise RuntimeError("Simulator query budget exhausted")
        if not math.isfinite(x) or abs(x) > 10: raise ValueError("Query x must be finite and within [-10, 10]")
        self.count += 1
        sigma = 0.0 if self.task == "1B" else self.noise
        return {"y": truth(self.task, x) + self.rng.gauss(0.0, sigma), "query_index": self.count}


def serve(args: argparse.Namespace) -> None:
    oracle = Oracle(args.task, args.seed, args.budget)
    for line in sys.stdin:
        try:
            request = json.loads(line)
            print(json.dumps(oracle.query(float(request["x"]))), flush=True)
        except Exception as exc:
            print(json.dumps({"error": str(exc)}), flush=True)
            if "budget exhausted" in str(exc): break


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--serve", action="store_true")
    parser.add_argument("--task", choices=["1A", "1B", "1C"], default="1A")
    parser.add_argument("--seed", type=int, default=17)
    parser.add_argument("--budget", type=int, default=40)
    args = parser.parse_args()
    if args.serve: serve(args)

if __name__ == "__main__": main()
