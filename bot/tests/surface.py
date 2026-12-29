"""モジュールの外から見える形（名前・メソッドの引数・永続パネルのボタン ID）を取り出し、スナップショットと比べる共通処理。

スナップショットはリファクタリング前に一度だけ作る:
    python -m tests.surface helpers
    python -m tests.surface cogs.rooms
    python -m tests.surface cogs.othello
"""
import asyncio
import importlib
import json
import re
import os
import sys

from tests.api_surface import describe_module

# モジュール名 -> Bot 再起動後も押せる（Cog 起動時に登録する）パネルのクラス名
PERSISTENT_VIEWS = {
    "helpers": [],
    "cogs.rooms": ["RoomView", "LuxuryRoomView", "InnCombinedView", "CustomRoomView", "InnControlView",
                   "RoomControlView", "CustomRoomControlView", "LegacyStreamButtonsView", "VCRenamePanelView",
                   "VCInvitePanelView", "MainInnPanelView", "MainLuxuryInnPanelView", "TempInnPanelView",
                   "LuxuryInnPanelView", "GameRoomPanelView", "GambleRoomPanelView", "VCSizePanelView"],
    "cogs.othello": ["OthelloPanelView"],
    # 以下のパネルのボタンは tests/extensions_snapshot.json（全 Cog の登録内容）で確認している
    "cogs.utility": [], "cogs.doumori": [], "cogs.poker": [], "cogs.board_games": [], "cogs.admin": [],
    "server_template": [],
    "cogs.logging_cog": [],
    "cogs.evaluation": [],
    "cogs.interview": ["InterviewPanelView"],
    "cogs.shop": [],  # ShopPanelView は bot を受け取るので、ボタン ID は extensions_snapshot.json で確認している
}


def snapshot_path(modname):
    return os.path.join(os.path.dirname(__file__), f"{modname.replace('.', '_')}_api_snapshot.json")


def persistent_view_items(mod, names) -> dict:
    """custom_id が変わると設置済みパネルのボタンが反応しなくなるので記録する。"""
    async def build():
        out = {}
        for name in names:
            view = getattr(mod, name)()
            out[name] = [[type(i).__name__, getattr(i, "custom_id", None), getattr(i, "label", None)]
                         for i in view.children]
        return out
    return asyncio.new_event_loop().run_until_complete(build())


def describe(modname) -> dict:
    mod = importlib.import_module(modname)
    return json.loads(json.dumps({
        "names": describe_module(mod, package=modname, with_methods=True),
        "persistent_views": persistent_view_items(mod, PERSISTENT_VIEWS[modname]),
    }, ensure_ascii=False))


def assert_same_as_snapshot(modname):
    with open(snapshot_path(modname), encoding="utf-8") as f:
        expected = json.load(f)
    actual = describe(modname)
    # 分割後は型注釈のモジュール名にサブモジュールが付く（cogs.othello.play.OthelloSession など）ので、そろえて比べる
    norm = re.compile(rf"\b{re.escape(modname)}\.\w+\.")
    actual = json.loads(norm.sub(modname + ".", json.dumps(actual, ensure_ascii=False)))
    missing = sorted(set(expected["names"]) - set(actual["names"]))
    assert not missing, f"なくなった名前: {missing}"
    changed = [n for n, d in expected["names"].items() if actual["names"][n] != d]
    assert not changed, f"形が変わった: {changed}"
    assert actual["persistent_views"] == expected["persistent_views"], "パネルのボタンが変わった"


def names_imported_from(modname) -> set:
    """bot 内のコードが `from <modname> import ...` で取り込んでいる名前を集める（テスト自身と分割後のパッケージ内は除く）。"""
    import ast
    root = os.path.dirname(os.path.dirname(__file__))
    pkg_dir = os.path.join(root, *modname.split("."))
    names = set()
    for dirpath, _, files in os.walk(root):
        if dirpath.startswith(os.path.join(root, "tests")) or dirpath.startswith(pkg_dir):
            continue
        for fn in files:
            path = os.path.join(dirpath, fn)
            if not fn.endswith(".py") or path == pkg_dir + ".py":
                continue
            with open(path, encoding="utf-8") as f:
                tree = ast.parse(f.read())
            for node in ast.walk(tree):
                if isinstance(node, ast.ImportFrom) and node.module == modname and node.level == 0:
                    names |= {a.name for a in node.names}
    return names


if __name__ == "__main__":
    name = sys.argv[1]
    with open(snapshot_path(name), "w", encoding="utf-8") as f:
        json.dump(describe(name), f, ensure_ascii=False, indent=1, sort_keys=True)
        f.write("\n")
    print("wrote", snapshot_path(name))
