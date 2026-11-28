import numpy as np
import pytest

from darkfinmo_discovery.ast_ops import canonical, evaluate, fit_constants, node_count
from darkfinmo_discovery.contracts import ASTNode


def test_typed_ast_evaluates_and_canonicalizes():
    tree = ASTNode("add", children=(ASTNode("sin", children=(ASTNode("var", "x"),)), ASTNode("pow2", children=(ASTNode("var", "x"),))))
    assert np.allclose(evaluate(tree, np.array([0.0, 1.0])), [0.0, 1.0 + np.sin(1.0)])
    assert "sin" in canonical(tree)
    assert node_count(tree) == 5


def test_archive_canonicalization_rejects_evaluator_specific_operators():
    x = ASTNode("var", "x")
    quotient = ASTNode("div", children=(x, x))
    clipped_exp = ASTNode("exp", children=(x,))

    # x/x has a protected zero-denominator behavior that SymPy simplification erases.
    assert np.isnan(evaluate(quotient, np.array([0.0]))[0])
    with pytest.raises(ValueError, match="evaluator-aware canonicalization"):
        canonical(quotient)
    with pytest.raises(ValueError, match="evaluator-aware canonicalization"):
        canonical(clipped_exp)

    # The current active grammar remains canonicalizable.
    assert canonical(x) == "x"
    assert "sin" in canonical(ASTNode("sin", children=(x,)))


def test_constant_polishing_reduces_training_error():
    x = np.linspace(-2, 2, 30)
    y = 2.0 * x + 0.5
    tree = ASTNode("add", children=(ASTNode("mul", children=(ASTNode("const", 0.5), ASTNode("var", "x"))), ASTNode("const", -1.0)))
    fitted = fit_constants(tree, x, y)
    assert np.mean((evaluate(fitted, x) - y) ** 2) < np.mean((evaluate(tree, x) - y) ** 2)


def test_rejects_invalid_ast_contract():
    with pytest.raises(ValueError): ASTNode.from_dict({"op": "call", "children": []})
