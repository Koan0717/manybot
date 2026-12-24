"""RPG（ELYSIA）の Discord コマンド & 遠征完了通知ループ。

- /rpg ranking [category]: 無限迷宮 / コロシアム / レイド のランキング表示
- /rpg raid: 今週のレイドボス状況と上位貢献者表示
- 5分ごとに完了した秘境探索（rpg_expeditions）へ DM 通知
"""
import asyncpg
import discord
from discord import app_commands
from discord.ext import commands, tasks

import database
from cogs.rpg_notify import (
    COLOSSEUM_RANK_NAMES,
    build_raid_embed,
    notify_expeditions_completed,
)


def build_labyrinth_ranking_embed(rows: list[dict], guild_name: str = "") -> discord.Embed:
    title = "無限迷宮 ランキング"
    if guild_name:
        title = f"[{guild_name}] {title}"
    embed = discord.Embed(title=f"🏰 {title}", color=discord.Color.blue())
    if not rows:
        embed.description = "まだ挑戦記録がありません。"
        return embed
    lines = []
    for i, r in enumerate(rows, start=1):
        name = r.get("display_name") or f"<@{r['user_id']}>"
        lines.append(f"**{i}.** {name} — 最高 **{int(r['best_floor'])}F**")
    embed.description = "\n".join(lines)
    return embed


def build_colosseum_ranking_embed(rows: list[dict], guild_name: str = "") -> discord.Embed:
    title = "コロシアム ランキング"
    if guild_name:
        title = f"[{guild_name}] {title}"
    embed = discord.Embed(title=f"🏟️ {title}", color=discord.Color.gold())
    if not rows:
        embed.description = "まだ挑戦記録がありません。"
        return embed
    lines = []
    for i, r in enumerate(rows, start=1):
        name = r.get("display_name") or f"<@{r['user_id']}>"
        ridx = int(r.get("rank_idx", 0))
        rname = COLOSSEUM_RANK_NAMES[ridx] if 0 <= ridx < len(COLOSSEUM_RANK_NAMES) else f"Rank {ridx}"
        pts = int(r.get("points", 0))
        streak = int(r.get("streak", 0))
        lines.append(f"**{i}.** {name} — {rname}（{pts:,}pt / {streak}連勝）")
    embed.description = "\n".join(lines)
    return embed


class RpgBot(commands.Cog):
    def __init__(self, bot: commands.Bot):
        self.bot = bot
        self.expedition_notify_loop.start()

    async def cog_unload(self):
        self.expedition_notify_loop.cancel()

    @tasks.loop(minutes=5)
    async def expedition_notify_loop(self):
        for guild in self.bot.guilds:
            try:
                n = await notify_expeditions_completed(guild)
                if n:
                    print(f"[RpgBot] Sent {n} expedition completion DMs for guild {guild.id}")
            except Exception as e:
                print(f"[RpgBot] Expedition notify error for guild {guild.id}: {e}")

    @expedition_notify_loop.before_loop
    async def before_expedition_notify_loop(self):
        await self.bot.wait_until_ready()

    rpg_group = app_commands.Group(name="rpg", description="RPG（ELYSIA）関連のコマンド")

    @rpg_group.command(name="ranking", description="無限迷宮・コロシアム・レイドのランキングを表示します")
    @app_commands.describe(category="表示するランキングの種類")
    @app_commands.choices(
        category=[
            app_commands.Choice(name="無限迷宮（到達階層）", value="labyrinth"),
            app_commands.Choice(name="コロシアム（ランク・ポイント）", value="colosseum"),
            app_commands.Choice(name="レイド（与ダメージ）", value="raid"),
        ]
    )
    async def rpg_ranking(self, interaction: discord.Interaction, category: app_commands.Choice[str]):
        if interaction.guild is None:
            await interaction.response.send_message("サーバー内で実行してください。", ephemeral=True)
            return
        await interaction.response.defer()
        guild = interaction.guild
        try:
            pool = await database.get_pool(guild.id)
            async with pool.acquire() as conn:
                if category.value == "labyrinth":
                    rows = await conn.fetch(
                        """
                        SELECT user_id, display_name, best_floor
                          FROM rpg_labyrinth_state
                         WHERE guild_id = $1 AND best_floor > 0
                         ORDER BY best_floor DESC, updated_at ASC
                         LIMIT 10
                        """,
                        guild.id,
                    )
                    embed = build_labyrinth_ranking_embed([dict(r) for r in rows], guild_name=guild.name)
                elif category.value == "colosseum":
                    rows = await conn.fetch(
                        """
                        SELECT user_id, display_name, rank_idx, points, streak
                          FROM rpg_colosseum_progress
                         WHERE guild_id = $1
                         ORDER BY rank_idx DESC, points DESC, updated_at ASC
                         LIMIT 10
                        """,
                        guild.id,
                    )
                    embed = build_colosseum_ranking_embed([dict(r) for r in rows], guild_name=guild.name)
                else:
                    raid = await conn.fetchrow(
                        """
                        SELECT week_key, boss_id, max_hp, cur_hp, defeated_at
                          FROM rpg_raids
                         WHERE guild_id = $1
                         ORDER BY created_at DESC
                         LIMIT 1
                        """,
                        guild.id,
                    )
                    if not raid:
                        await interaction.followup.send("現在開催中のレイドはありません。", ephemeral=True)
                        return
                    top = await conn.fetch(
                        """
                        SELECT user_id, display_name, total_damage
                          FROM rpg_raid_contributions
                         WHERE guild_id = $1 AND week_key = $2
                         ORDER BY total_damage DESC, updated_at ASC
                         LIMIT 10
                        """,
                        guild.id,
                        raid["week_key"],
                    )
                    factions = await conn.fetch(
                        """
                        SELECT faction, SUM(total_damage)::bigint AS total_damage, COUNT(*)::int AS members
                          FROM rpg_raid_contributions
                         WHERE guild_id = $1 AND week_key = $2
                         GROUP BY faction
                         ORDER BY total_damage DESC
                        """,
                        guild.id,
                        raid["week_key"],
                    )
                    embed = build_raid_embed(
                        dict(raid),
                        [dict(r) for r in top],
                        guild_name=guild.name,
                        faction_rows=[dict(f) for f in factions],
                    )
            await interaction.followup.send(embed=embed)
        except asyncpg.exceptions.UndefinedTableError:
            await interaction.followup.send("このサーバーではまだ RPG が利用されていません。", ephemeral=True)
        except Exception as e:
            print(f"[RpgBot] ranking error: {e}")
            await interaction.followup.send("ランキングの取得に失敗しました。", ephemeral=True)

    @rpg_group.command(name="raid", description="今週のレイドボスの状況を表示します")
    async def rpg_raid(self, interaction: discord.Interaction):
        if interaction.guild is None:
            await interaction.response.send_message("サーバー内で実行してください。", ephemeral=True)
            return
        await interaction.response.defer()
        guild = interaction.guild
        try:
            pool = await database.get_pool(guild.id)
            async with pool.acquire() as conn:
                raid = await conn.fetchrow(
                    """
                    SELECT week_key, boss_id, max_hp, cur_hp, defeated_at
                      FROM rpg_raids
                     WHERE guild_id = $1
                     ORDER BY created_at DESC
                     LIMIT 1
                    """,
                    guild.id,
                )
                if not raid:
                    await interaction.followup.send("現在開催中のレイドはありません。", ephemeral=True)
                    return
                top = await conn.fetch(
                    """
                    SELECT user_id, display_name, total_damage
                      FROM rpg_raid_contributions
                     WHERE guild_id = $1 AND week_key = $2
                     ORDER BY total_damage DESC, updated_at ASC
                     LIMIT 5
                    """,
                    guild.id,
                    raid["week_key"],
                )
                factions = await conn.fetch(
                    """
                    SELECT faction, SUM(total_damage)::bigint AS total_damage, COUNT(*)::int AS members
                      FROM rpg_raid_contributions
                     WHERE guild_id = $1 AND week_key = $2
                     GROUP BY faction
                     ORDER BY total_damage DESC
                    """,
                    guild.id,
                    raid["week_key"],
                )
            embed = build_raid_embed(
                dict(raid),
                [dict(r) for r in top],
                guild_name=guild.name,
                faction_rows=[dict(f) for f in factions],
            )
            await interaction.followup.send(embed=embed)
        except asyncpg.exceptions.UndefinedTableError:
            await interaction.followup.send("このサーバーではまだ RPG が利用されていません。", ephemeral=True)
        except Exception as e:
            print(f"[RpgBot] raid error: {e}")
            await interaction.followup.send("レイド状況の取得に失敗しました。", ephemeral=True)


async def setup(bot: commands.Bot):
    await bot.add_cog(RpgBot(bot))
