"""database を分割しても、呼び出し側から見える名前と引数が変わっていないことを確かめる。"""
import json
import os

import database
from tests.api_surface import describe_module

SNAPSHOT = os.path.join(os.path.dirname(__file__), "database_api_snapshot.json")


def test_all_names_and_signatures_are_unchanged():
    with open(SNAPSHOT, encoding="utf-8") as f:
        expected = json.load(f)
    actual = describe_module(database)
    missing = sorted(set(expected) - set(actual))
    changed = sorted(n for n in expected if n in actual and expected[n] != actual[n])
    assert not missing, f"なくなった名前: {missing}"
    assert not changed, "引数が変わった: " + ", ".join(f"{n}: {expected[n]} -> {actual[n]}" for n in changed)


def test_every_name_used_by_the_bot_exists():
    """bot 内のコードが database.xxx で参照している名前が、すべて存在する。"""
    import re
    root = os.path.dirname(os.path.dirname(__file__))
    used = set()
    for dirpath, _, files in os.walk(root):
        if "tests" in dirpath.split(os.sep) or "database" in dirpath.split(os.sep):
            continue
        for fn in files:
            if fn.endswith(".py") and fn != "database.py":
                with open(os.path.join(dirpath, fn), encoding="utf-8") as f:
                    used |= set(re.findall(r"\bdatabase\.([A-Za-z_]\w*)", f.read()))
    used.discard("py")
    missing = sorted(n for n in used if not hasattr(database, n))
    assert not missing, f"bot から参照されているのに存在しない: {missing}"
