"""Każde zdarzenie zapisywane w dzienniku ma polski opis w interfejsie (ACTION_LABELS w frontend/src/api.ts).

Bez opisu historia zmian na karcie i Dziennik zdarzeń pokazują surowy kod, np. „document_sealed”.
"""

import ast
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


def _actions() -> set[str]:
    acts: set[str] = set()
    for f in (ROOT / "backend" / "app").rglob("*.py"):
        for n in ast.walk(ast.parse(f.read_text())):
            fn = getattr(n, "func", None)
            name = getattr(fn, "id", None) or getattr(fn, "attr", None)
            if isinstance(n, ast.Call) and name == "audit":
                for a in n.args[:4]:
                    val = a.value if isinstance(a, ast.Constant) else None
                    if isinstance(val, str) and re.fullmatch(r"[a-z_]+", val):
                        acts.add(val)
                        break
    return acts


def test_every_audit_action_has_label():
    api = ROOT / "frontend" / "src" / "api.ts"
    if not api.exists():  # obraz backendu bez frontu
        return
    m = re.search(r"export const ACTION_LABELS[^{]*\{(.*?)\n\};", api.read_text(), re.S)
    assert m
    labels = set(re.findall(r"^\s*([a-z_]+):", m.group(1), re.M))
    missing = sorted(_actions() - labels)
    assert not missing, f"Brak polskich opisów zdarzeń w ACTION_LABELS: {missing}"
