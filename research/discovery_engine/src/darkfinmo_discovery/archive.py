from __future__ import annotations

import hashlib
import json
import sqlite3
from pathlib import Path
from typing import Iterable

from .contracts import Hypothesis


class HypothesisArchive:
    """Small SQLite ledger retaining a non-dominated accuracy/complexity front."""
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

    def close(self) -> None:
        self.db.close()
