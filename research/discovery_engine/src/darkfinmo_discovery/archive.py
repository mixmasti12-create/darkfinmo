from __future__ import annotations

import hashlib
import json
import sqlite3
from pathlib import Path
from typing import Iterable

from .contracts import Hypothesis


class HypothesisArchive:
    """SQLite ledger retaining fitted hypotheses and exposing their Pareto front."""
    def __init__(self, path: str | Path = ":memory:") -> None:
        self.db = sqlite3.connect(str(path))
        self.db.execute("PRAGMA journal_mode=WAL")
        self.db.execute("CREATE TABLE IF NOT EXISTS hypotheses (id TEXT PRIMARY KEY, canonical TEXT NOT NULL, payload TEXT NOT NULL, mse REAL NOT NULL, complexity INTEGER NOT NULL, digest TEXT NOT NULL UNIQUE)")
        self.db.commit()

    def add(self, hypothesis: Hypothesis) -> bool:
        digest = hashlib.sha256(hypothesis.canonical_expr.encode()).hexdigest()
        try:
            self.db.execute("INSERT INTO hypotheses VALUES (?, ?, ?, ?, ?, ?)", (hypothesis.hypothesis_id, hypothesis.canonical_expr, json.dumps(hypothesis.to_dict(), sort_keys=True), hypothesis.train_mse, hypothesis.complexity, digest))
            self.db.commit()
            return True
        except sqlite3.IntegrityError:
            return False

    def pareto_front(self, limit: int = 20) -> list[dict]:
        rows = self.db.execute("SELECT payload, mse, complexity FROM hypotheses ORDER BY mse ASC, complexity ASC").fetchall()
        front: list[tuple[str, float, int]] = []
        for payload, mse, complexity in rows:
            if any(m <= mse and c <= complexity and (m < mse or c < complexity) for _, m, c in front):
                continue
            front = [(p, m, c) for p, m, c in front if not (mse <= m and complexity <= c and (mse < m or complexity < c))]
            front.append((payload, mse, complexity))
        return [json.loads(p) for p, _, _ in sorted(front, key=lambda row: (row[1], row[2]))[:limit]]

    def all_hypotheses(self, limit: int | None = None) -> list[dict]:
        """Return every retained fitted hypothesis in deterministic rank order.

        The Pareto front can legitimately contain one point when a simple model
        dominates every other fitted model. Committee construction still needs
        alternatives, so callers may use this complete SQLite ledger as a
        diversity pool without inventing or hand-seeding candidates.
        """
        query = (
            "SELECT payload FROM hypotheses "
            "ORDER BY mse ASC, complexity ASC, canonical ASC"
        )
        params: tuple[int, ...] = ()
        if limit is not None:
            if limit < 1:
                raise ValueError("limit must be positive when supplied")
            query += " LIMIT ?"
            params = (int(limit),)
        rows = self.db.execute(query, params).fetchall()
        return [json.loads(row[0]) for row in rows]

    def close(self) -> None:
        self.db.close()
