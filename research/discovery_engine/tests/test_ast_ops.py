import numpy as np
import pytest

from darkfinmo_discovery.ast_ops import canonical, evaluate, fit_constants, node_count
from darkfinmo_discovery.contracts import ASTNode


def test_typed_ast_evaluates_and_canonicalizes():
    tree = ASTNode("add", children=(ASTNode("sin", children=(ASTNode("var", "x"),)), ASTNode("pow2", children=(ASTNode("var", "x"),))))
    assert np.allclose(evaluate(tree, np.array([0.0, 1.0])), [0.0, 1.0 + np.sin(1.0)])
    assert "sin" in canonical(tree)
    assert node_count(tree) == 5


def test_canonical_key_preserves_protected_evaluator_structure():
    x = ASTNode("var", "x")
    quotient = ASTNode("div", children=(x, x))
    constant_one = ASTNode("const", 1.0)

    # Symbolic simplification would turn x/x into 1, but evaluation differs at zero.
    assert canonical(quotient) != canonical(constant_one)
    assert np.isnan(evaluate(quotient, np.array([0.0]))[0])
    assert evaluate(constant_one, np.array([0.0]))[0] == 1.0

    # Preserve operation order rather than applying commutative rewrites.
    left = ASTNode("add", children=(x, constant_one))
    right = ASTNode("add", children=(constant_one, x))
    assert canonical(left) != canonical(right)


def test_constant_polishing_reduces_training_error():
    x = np.linspace(-2, 2, 30)
    y = 2.0 * x + 0.5
    tree = ASTNode("add", children=(ASTNode("mul", children=(ASTNode("const", 0.5), ASTNode("var", "x"))), ASTNode("const", -1.0)))
    fitted = fit_constants(tree, x, y)
    assert np.mean((evaluate(fitted, x) - y) ** 2) < np.mean((evaluate(tree, x) - y) ** 2)


def test_rejects_invalid_ast_contract():
    with pytest.raises(ValueError): ASTNode.from_dict({"op": "call", "children": []})
