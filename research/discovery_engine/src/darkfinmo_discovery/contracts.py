from __future__ import annotations

from dataclasses import asdict, dataclass, field
import math
from typing import Any, Literal

OpType = Literal["add", "sub", "mul", "div", "sin", "cos", "exp", "pow2", "var", "const"]


@dataclass(frozen=True)
class ASTNode:
    op: OpType
    value: float | str | None = None
    children: tuple["ASTNode", ...] = ()

    def to_dict(self) -> dict[str, Any]:
        return {"op": self.op, "value": self.value, "children": [c.to_dict() for c in self.children]}

    @classmethod
    def from_dict(cls, raw: dict[str, Any]) -> "ASTNode":
        allowed = {"add", "sub", "mul", "div", "sin", "cos", "exp", "pow2", "var", "const"}
        op = raw.get("op")
        if op not in allowed:
            raise ValueError(f"Unsupported AST operation: {op!r}")
        children = tuple(cls.from_dict(c) for c in raw.get("children", []))
        arity = {"add": 2, "sub": 2, "mul": 2, "div": 2, "sin": 1, "cos": 1, "exp": 1, "pow2": 1, "var": 0, "const": 0}[op]
        if len(children) != arity:
            raise ValueError(f"{op} requires {arity} children")
        value = raw.get("value")
        if op == "var" and value != "x":
            raise ValueError("Only the x variable is allowed in prototype 0.1")
        if op == "const" and (not isinstance(value, (int, float)) or not math.isfinite(float(value))):
            raise ValueError("Constants must be finite numbers")
        return cls(op=op, value=value, children=children)


@dataclass(frozen=True)
class Observation:
    x: float
    y: float
    query_index: int


@dataclass(frozen=True)
class ValidityDomain:
    bounds: dict[str, tuple[float, float]]
    notes: str = "Empirical validity only; not a proof outside observed inputs."

    def to_dict(self) -> dict[str, Any]:
        return {"bounds": {k: list(v) for k, v in self.bounds.items()}, "notes": self.notes}


@dataclass
class Hypothesis:
    hypothesis_id: str
    canonical_expr: str
    ast: ASTNode
    complexity: int
    train_mse: float
    epistemic_uncertainty: float | None
    validity_domain: ValidityDomain
    parent_ids: list[str] = field(default_factory=list)
    falsified_by: list[dict[str, Any]] = field(default_factory=list)

    def to_dict(self) -> dict[str, Any]:
        return {
            "hypothesis_id": self.hypothesis_id,
            "canonical_expr": self.canonical_expr,
            "ast": self.ast.to_dict(),
            "complexity": self.complexity,
            "train_mse": self.train_mse,
            "epistemic_uncertainty": self.epistemic_uncertainty,
            "validity_domain": self.validity_domain.to_dict(),
            "parent_ids": self.parent_ids,
            "falsified_by": self.falsified_by,
        }


@dataclass(frozen=True)
class FalsificationRecord:
    hypothesis_id: str
    x: float
    observed_y: float
    predicted_y: float
    absolute_error: float
    query_index: int

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


def validate_run_report(report: dict[str, Any]) -> None:
    """Validate the stable public artifact contract without importing the private evaluator."""
    required = {"schema_version", "engine", "engine_version", "run", "observations", "pareto_hypotheses", "falsification_log", "limitations"}
    missing = required - report.keys()
    if missing:
        raise ValueError(f"Discovery report missing fields: {sorted(missing)}")
    if report["schema_version"] != "1.0.0":
        raise ValueError("Unsupported discovery report schema version")
    run = report["run"]
    for key in ("seed", "query_budget", "queries_used", "wall_clock_seconds", "python_version", "git_commit"):
        if key not in run:
            raise ValueError(f"Run metadata missing {key}")
    if run["queries_used"] > run["query_budget"]:
        raise ValueError("Simulator query budget was exceeded")
    if not isinstance(report["observations"], list) or len(report["observations"]) != run["queries_used"]:
        raise ValueError("Observation count must equal queries_used")
    for observation in report["observations"]:
        if not all(isinstance(observation.get(k), (int, float)) for k in ("x", "y", "query_index")):
            raise ValueError("Malformed observation record")
    for hypothesis in report["pareto_hypotheses"]:
        ASTNode.from_dict(hypothesis["ast"])
        if not isinstance(hypothesis.get("canonical_expr"), str) or not isinstance(hypothesis.get("complexity"), int):
            raise ValueError("Malformed hypothesis record")
