from __future__ import annotations

import math
import random
from typing import Iterable

import numpy as np
import sympy as sp

from .contracts import ASTNode

X = ASTNode("var", "x")


def node_count(node: ASTNode) -> int:
    return 1 + sum(node_count(child) for child in node.children)


def evaluate(node: ASTNode, x: np.ndarray | float) -> np.ndarray:
    xv = np.asarray(x, dtype=float)
    if node.op == "var": return xv
    if node.op == "const": return np.full_like(xv, float(node.value), dtype=float)
    vals = [evaluate(c, xv) for c in node.children]
    with np.errstate(all="ignore"):
        if node.op == "add": out = vals[0] + vals[1]
        elif node.op == "sub": out = vals[0] - vals[1]
        elif node.op == "mul": out = vals[0] * vals[1]
        elif node.op == "div": out = vals[0] / np.where(np.abs(vals[1]) < 1e-8, np.nan, vals[1])
        elif node.op == "sin": out = np.sin(vals[0])
        elif node.op == "cos": out = np.cos(vals[0])
        elif node.op == "exp": out = np.exp(np.clip(vals[0], -30, 30))
        elif node.op == "pow2": out = np.square(vals[0])
        else: raise ValueError(f"Unsupported operation: {node.op}")
    return np.asarray(out, dtype=float)


def to_sympy(node: ASTNode) -> sp.Expr:
    x = sp.Symbol("x", real=True)
    if node.op == "var": return x
    if node.op == "const": return sp.Float(float(node.value), 12)
    a = [to_sympy(c) for c in node.children]
    return {"add": lambda: a[0] + a[1], "sub": lambda: a[0] - a[1], "mul": lambda: a[0] * a[1], "div": lambda: a[0] / a[1], "sin": lambda: sp.sin(a[0]), "cos": lambda: sp.cos(a[0]), "exp": lambda: sp.exp(a[0]), "pow2": lambda: a[0] ** 2}[node.op]()


def _validate_canonicalization_ops(node: ASTNode) -> None:
    """Keep operators with evaluator-specific semantics out of archive keys."""
    if node.op in {"div", "exp"}:
        raise ValueError(
            f"{node.op} requires evaluator-aware canonicalization before archive insertion"
        )
    allowed = {"add", "sub", "mul", "sin", "cos", "pow2", "var", "const"}
    if node.op not in allowed:
        raise ValueError(f"Unsupported operation for canonicalization: {node.op}")
    for child in node.children:
        _validate_canonicalization_ops(child)


def _structural_expression(node: ASTNode) -> str:
    """Serialize the AST without algebraic rewrites that can alter evaluator behavior."""
    if node.op == "var":
        return "x"
    if node.op == "const":
        value = float(node.value)
        if value == 0.0:
            value = 0.0
        return repr(value)

    children = [_structural_expression(child) for child in node.children]
    if node.op in {"add", "mul"}:
        children.sort()
        symbol = "+" if node.op == "add" else "*"
        return f"({children[0]}{symbol}{children[1]})"
    if node.op == "sub":
        return f"({children[0]}-{children[1]})"
    if node.op == "sin":
        return f"sin({children[0]})"
    if node.op == "cos":
        return f"cos({children[0]})"
    if node.op == "pow2":
        return f"({children[0]}**2)"
    raise ValueError(f"Unsupported operation for canonicalization: {node.op}")


def canonical(node: ASTNode) -> str:
    """Build evaluator-safe structural keys; normalize only commutative operand order.

    This deliberately avoids unrestricted symbolic simplification in the repeated
    refit loop. It does not cancel terms or apply identities that could change the
    restricted evaluator's behavior. Protected division and clipped exponential
    remain rejected until evaluator-aware canonicalization is implemented.
    """
    _validate_canonicalization_ops(node)
    return _structural_expression(node)


def constants(node: ASTNode) -> list[float]:
    result: list[float] = []
    if node.op == "const": result.append(float(node.value))
    for child in node.children: result.extend(constants(child))
    return result


def replace_constants(node: ASTNode, values: Iterable[float]) -> ASTNode:
    iterator = iter(values)
    def visit(n: ASTNode) -> ASTNode:
        if n.op == "const": return ASTNode("const", float(next(iterator)))
        return ASTNode(n.op, n.value, tuple(visit(c) for c in n.children))
    return visit(node)


def random_tree(rng: random.Random, max_depth: int = 3) -> ASTNode:
    if max_depth <= 0 or rng.random() < 0.24:
        return X if rng.random() < 0.55 else ASTNode("const", rng.uniform(-2.5, 2.5))
    op = rng.choice(["add", "sub", "mul", "sin", "cos", "pow2"])
    if op in {"sin", "cos", "pow2"}: return ASTNode(op, children=(random_tree(rng, max_depth - 1),))
    return ASTNode(op, children=(random_tree(rng, max_depth - 1), random_tree(rng, max_depth - 1)))


def mutate(node: ASTNode, rng: random.Random, sigma: float = 0.2) -> ASTNode:
    """Small typed mutations, including ephemeral random constant perturbation."""
    if node.op == "const" and rng.random() < 0.7:
        return ASTNode("const", float(np.clip(float(node.value) + rng.gauss(0, sigma), -8, 8)))
    if node.op == "var": return ASTNode("const", rng.uniform(-2, 2)) if rng.random() < 0.25 else X
    if rng.random() < 0.25: return random_tree(rng, 2)
    if not node.children: return random_tree(rng, 2)
    idx = rng.randrange(len(node.children))
    children = list(node.children)
    children[idx] = mutate(children[idx], rng, sigma)
    return ASTNode(node.op, node.value, tuple(children))


def fit_constants(node: ASTNode, xs: np.ndarray, ys: np.ndarray, rounds: int = 12) -> ASTNode:
    """Derivative-free coordinate polishing of ERCs on already-observed points."""
    values = constants(node)
    if not values: return node
    current = np.asarray(values, dtype=float)
    def loss(candidate: np.ndarray) -> float:
        try:
            pred = evaluate(replace_constants(node, candidate.tolist()), xs)
            if not np.all(np.isfinite(pred)): return 1e30
            return float(np.mean((pred - ys) ** 2))
        except (FloatingPointError, ValueError, OverflowError): return 1e30
    best = loss(current)
    step = 0.35
    for _ in range(rounds):
        improved = False
        for i in range(len(current)):
            for direction in (-1.0, 1.0):
                trial = current.copy(); trial[i] = np.clip(trial[i] + direction * step, -8, 8)
                score = loss(trial)
                if score < best:
                    current, best, improved = trial, score, True
        if not improved: step *= 0.55
        if step < 1e-4: break
    return replace_constants(node, current.tolist())


def seed_trees() -> list[ASTNode]:
    """Small, transparent grammar seeds; constants remain evolvable ERCs."""
    a, b, c = ASTNode("const", 1.0), ASTNode("const", 1.0), ASTNode("const", 0.1)
    sin_term = ASTNode("mul", children=(a, ASTNode("sin", children=(ASTNode("mul", children=(b, X)),))))
    quad = ASTNode("mul", children=(c, ASTNode("pow2", children=(X,))))
    return [
        X,
        ASTNode("pow2", children=(X,)),
        ASTNode("sin", children=(X,)),
        ASTNode("add", children=(sin_term, quad)),
        ASTNode("add", children=(ASTNode("mul", children=(a, ASTNode("sin", children=(X,)))), quad)),
    ]
