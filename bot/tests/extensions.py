"""bot.py が読み込む Cog を本物の discord.py に読み込み、登録されるものを丸ごと取り出す。

Discord にはログインしない。取り出すもの: Cog 名とリスナー、スラッシュコマンド（サブコマンドと引数まで）、
接頭辞コマンド、Bot 再起動後も押せるパネルのボタン ID。

スナップショットはリファクタリング前に作る:  python -m tests.extensions
"""
import ast
import asyncio
import json
import logging
import os
import sys

import discord
from discord import app_commands
from discord.ext import commands

ROOT = os.path.dirname(os.path.dirname(__file__))
SNAPSHOT = os.path.join(os.path.dirname(__file__), "extensions_snapshot.json")


def bot_extensions() -> list:
    """bot.py に書かれている "cogs.xxx" の一覧。"""
    with open(os.path.join(ROOT, "bot.py"), encoding="utf-8") as f:
        tree = ast.parse(f.read())
    return [n.value for n in ast.walk(tree)
            if isinstance(n, ast.Constant) and isinstance(n.value, str) and n.value.startswith("cogs.")]


def _app_command(cmd):
    if isinstance(cmd, app_commands.Group):
        return {"group": {c.name: _app_command(c) for c in cmd.commands}}
    return {"params": [[p.name, p.required] for p in cmd.parameters]}


async def _describe(ext):
    bot = commands.Bot(command_prefix="!", intents=discord.Intents.none())
    await bot.load_extension(ext)
    try:
        return {
            "cogs": {name: sorted(f"{ev}:{fn.__name__}" for ev, fn in cog.get_listeners())
                     for name, cog in bot.cogs.items()},
            "app_commands": {c.name: _app_command(c) for c in bot.tree.get_commands()},
            "prefix_commands": sorted(c.qualified_name for c in bot.walk_commands() if c.name != "help"),
            "persistent_views": sorted(
                [type(v).__name__, sorted(i.custom_id for i in v.children if getattr(i, "custom_id", None))]
                for v in bot.persistent_views),
        }
    finally:
        await bot.unload_extension(ext)


def describe_all() -> dict:
    logging.disable(logging.CRITICAL)  # ログインしていないので出る、定期処理の警告を黙らせる
    # unload_extension は cogs.* を sys.modules から消すので、後で import し直すと別物のクラスになる。
    # ほかのテストが持っているクラスと食い違わないよう、終わったら元のモジュールに戻す
    saved = {k: v for k, v in sys.modules.items() if k == "cogs" or k.startswith("cogs.")}
    loop = asyncio.new_event_loop()
    try:
        return {ext: loop.run_until_complete(_describe(ext)) for ext in bot_extensions()}
    finally:
        logging.disable(logging.NOTSET)
        for k in [k for k in sys.modules if k.startswith("cogs.") and k not in saved]:
            del sys.modules[k]
        sys.modules.update(saved)


if __name__ == "__main__":
    with open(SNAPSHOT, "w", encoding="utf-8") as f:
        json.dump(describe_all(), f, ensure_ascii=False, indent=1, sort_keys=True)
        f.write("\n")
    print("wrote", SNAPSHOT)
