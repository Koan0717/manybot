"""釣り・虫捕りと図鑑のコマンド。"""
import datetime
import random
import discord
from discord import app_commands
from doumori import db

from .common import FOOTER, CATEGORY, RARITY_COLORS, base_embed, progress_bar, defer, send, award_completion_role
from .views import BookView


class GatheringCommands:
    """釣り・虫捕りと図鑑のコマンド。"""

    @app_commands.command(name="釣り", description="つりざおを1つ消費して魚を釣ります🎣")
    @app_commands.guild_only()
    async def fish_cmd(self, interaction: discord.Interaction):
        if await self.guard(interaction):
            await self.do_gather(interaction, "fish", ephemeral=True)

    @app_commands.command(name="虫捕り", description="虫取り網を1つ消費して虫を捕まえます🦋")
    @app_commands.guild_only()
    async def bug_cmd(self, interaction: discord.Interaction):
        if await self.guard(interaction):
            await self.do_gather(interaction, "bug", ephemeral=True)

    async def do_gather(self, interaction: discord.Interaction, category: str, ephemeral: bool):
        await defer(interaction, ephemeral)
        guild, user = interaction.guild, interaction.user
        meta = CATEGORY[category]
        if not await db.use_item(guild.id, user.id, meta["item"]):
            await send(interaction, ephemeral=ephemeral, embed=base_embed(
                f"{meta['emoji']} {meta['item_name']}がありません！",
                f"{meta['name']}を{'釣る' if category == 'fish' else '捕まえる'}には **{meta['item_name']}** が必要です。\n"
                f"`/ショップ`（または操作パネル）で図鑑チケットを使って{meta['item_name']}を交換してください！",
                "#E74C3C"))
            return

        settings = await db.get_settings(guild.id)
        hour = datetime.datetime.now(db.JST).hour
        time_filter = "day" if 6 <= hour < 18 else "night"
        candidates = [c for c in meta["list"] if c["time"] in ("all", time_filter)]
        caught = random.choices(candidates, weights=[c["weight"] for c in candidates], k=1)[0]
        shiny_percent = db.as_float(settings.get("shiny_chance_percent"), 0.5)
        is_shiny = random.random() < shiny_percent / 100
        is_new = await db.record_catch(guild.id, user.id, category, caught["id"], is_shiny)
        role_name = await award_completion_role(guild, interaction.user, category, settings)

        color = "#FFD700" if is_shiny else RARITY_COLORS.get(caught["rarity"], "#2ECC71")
        name = f"✨ 【金色・色違い】金色の{caught['name']}" if is_shiny else caught["name"]
        verb = "釣り上げました" if category == "fish" else "ゲットしました"
        embed = base_embed(
            f"{'🎣 魚が釣れました' if category == 'fish' else '🦋 虫を捕まえました'}！ {caught['emoji']}",
            f"**{name}** を{verb}！\n\n*{caught['desc']}*", color)
        embed.add_field(name="レア度", value=f"`{caught['rarity']}`", inline=True)
        embed.add_field(name="図鑑登録", value="🌟 **NEW! (初GET)**" if is_new else "✅ 登録済み", inline=True)
        if is_shiny:
            embed.add_field(name="✨ 超激レア！", value=f"{shiny_percent:g}% の確率で出現する金色個体です！大発見！", inline=False)
        extra = ""
        if role_name:
            extra = f"\n\n🏆 **【コンプリート達成！】** {meta['name']}図鑑をすべて埋めました！限定ロール **「{role_name}」** を付与しました！"
        await send(interaction, ephemeral=ephemeral,
                   content=f"{user.mention} さんの{'釣果' if category == 'fish' else '成果'}です！{extra}", embed=embed)

    @app_commands.command(name="魚図鑑", description="魚図鑑と図鑑達成率を確認します🐟")
    @app_commands.guild_only()
    async def fishbook_cmd(self, interaction: discord.Interaction):
        if await self.guard(interaction):
            await self.do_book(interaction, "fish")

    @app_commands.command(name="虫図鑑", description="虫図鑑と図鑑達成率を確認します🦋")
    @app_commands.guild_only()
    async def bugbook_cmd(self, interaction: discord.Interaction):
        if await self.guard(interaction):
            await self.do_book(interaction, "bug")

    async def do_book(self, interaction: discord.Interaction, category: str):
        await defer(interaction, True)
        guild, user = interaction.guild, interaction.user
        creatures = CATEGORY[category]["list"]
        caught = {c["creature_id"]: c for c in await db.get_collection(guild.id, user.id, category)}
        settings = await db.get_settings(guild.id)
        page_size = max(1, min(25, db.as_int(settings.get("book_page_size"), 10)))
        title = "📖 魚図鑑 (Fish Book)" if category == "fish" else "📖 虫図鑑 (Bug Book)"
        color = "#3498DB" if category == "fish" else "#2ECC71"
        total_pages = (len(creatures) + page_size - 1) // page_size

        pages = []
        for page in range(total_pages):
            embed = base_embed(title, f"収集状況: {progress_bar(len(caught), len(creatures))}", color)
            for idx, c in enumerate(creatures[page * page_size:(page + 1) * page_size], start=page * page_size + 1):
                data = caught.get(c["id"])
                if data:
                    shiny = " ✨ [金色]" if data["has_shiny"] else ""
                    embed.add_field(name=f"#{idx:02d} {c['emoji']} {c['name']}{shiny}",
                                    value=f"レア度: `{c['rarity']}` | 捕獲数: **{data['count']}** 匹\n*{c['desc']}*", inline=False)
                else:
                    embed.add_field(name=f"#{idx:02d} ❓ ？？？", value=f"レア度: `{c['rarity']}` | 未入手", inline=False)
            embed.set_footer(text=f"ページ {page + 1} / {total_pages} | {FOOTER}")
            pages.append(embed)

        if total_pages <= 1:
            await send(interaction, ephemeral=True, embed=pages[0])
            return
        view = BookView(user.id, pages)
        view.message = await send(interaction, ephemeral=True, embed=pages[0], view=view)
