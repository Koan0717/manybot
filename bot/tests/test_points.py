"""ポイント機能（cogs/points.py）が読み込めて、/ポイント のコマンドが登録されることを確かめる。"""
import discord
from discord.ext import commands

from tests.conftest import run


def test_points_extension_loads_and_registers_point_commands():
    async def go():
        bot = commands.Bot(command_prefix="!", intents=discord.Intents.none())
        await bot.load_extension("cogs.points")
        group = bot.tree.get_command("ポイント")
        names = sorted(c.name for c in group.commands)
        await bot.unload_extension("cogs.points")
        return names, bot.tree.get_command("ポイント")
    names, after_unload = run(go())
    assert names == ["付与", "残高", "没収"]
    assert after_unload is None
