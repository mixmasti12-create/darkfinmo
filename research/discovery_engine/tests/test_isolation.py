import ast
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / "src" / "darkfinmo_discovery"
PRIVATE_NAMES = {"benchmark_private", "oracle_sim", "evaluate_frozen"}


def test_solver_package_never_imports_private_benchmark_code():
    violations = []
    for path in SRC.rglob("*.py"):
        tree = ast.parse(path.read_text(encoding="utf-8"), filename=str(path))
        for node in ast.walk(tree):
            if isinstance(node, ast.Import):
                names = [alias.name for alias in node.names]
            elif isinstance(node, ast.ImportFrom):
                names = [node.module or ""]
            else:
                continue
            for name in names:
                if any(part in PRIVATE_NAMES for part in name.split(".")):
                    violations.append(f"{path}: {name}")
    assert not violations, "Solver imports private benchmark code: " + "; ".join(violations)


def test_private_evaluator_is_outside_solver_source_tree():
    assert (ROOT / "benchmark_private" / "evaluate_frozen.py").is_file()
    assert not (SRC / "benchmark_private").exists()
