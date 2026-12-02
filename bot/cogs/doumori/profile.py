"""プロフィール・住民カード・ランキング・ヘルプのコマンド。"""
import discord
import database
from discord import app_commands
from doumori import db
from doumori.data import BUG_LIST, FISH_LIST

from .common import base_embed, progress_bar, currency_name, defer, send, resident_card_embed


class ProfileCommands:
    """プロフィール・住民カード・ランキング・ヘルプのコマンド。"""

    @app_commands.command(name="プロフィール", description="自分の図鑑収集状況・チケット・所持アイテムを確認します📊")
    @app_commands.describe(user="確認したいユーザー（省略時は自分）")
    @app_commands.guild_only()
    async def profile_cmd(self, interaction: discord.Interaction, user: discord.Member = None):
        if await self.guard(interaction):
            await self.do_profile(interaction, user)

    async def do_profile(self, interaction: discord.Interaction, target: discord.Member | None):
        await defer(interaction, True)
        guild_id = interaction.guild.id
        target = target or interaction.user
        data = await db.get_user(guild_id, target.id)
        miles = (await db.get_user_miles(guild_id, target.id))["miles"] or 0
        balance = await database.get_balance(guild_id, target.id)
        rods = await db.get_item_count(guild_id, target.id, "fishing_rod")
        nets = await db.get_item_count(guild_id, target.id, "bug_net")
        fish = await db.get_collection(guild_id, target.id, "fish")
        bugs = await db.get_collection(guild_id, target.id, "bug")
        currency = currency_name(self.bot, guild_id)
        embed = base_embed(f"📊 住民プロフィール - {target.display_name}", "どうぶつの森林の冒険者データです。")
        embed.set_thumbnail(url=target.display_avatar.url)
        embed.add_field(name="🌟 所持マイル", value=f"**{miles:,}** pt", inline=True)
        embed.add_field(name="🎫 所持チケット", value=f"**{data['tickets'] or 0}** 枚", inline=True)
        embed.add_field(name=f"🪙 鯖内通貨 ({currency})", value=f"**{balance:,}** {currency}", inline=True)
        embed.add_field(name="⏱️ 通算浮上時間", value=f"**{(data['vc_total_seconds'] or 0) / 3600:.1f}** 時間", inline=True)
        embed.add_field(name="🎒 所持道具", value=f"・つりざお: **{rods}** 本\n・虫取り網: **{nets}** 本", inline=False)
        embed.add_field(name="🐟 魚図鑑達成率", value=progress_bar(len(fish), len(FISH_LIST)), inline=False)
        embed.add_field(name="🦋 虫図鑑達成率", value=progress_bar(len(bugs), len(BUG_LIST)), inline=False)
        await send(interaction, ephemeral=True, embed=embed)

    @app_commands.command(name="住民カード", description="現在の階級・ミッション達成回数・ポイント等の【住民カード】を表示します🃏")
    @app_commands.describe(user="確認したい住民（省略時は自分）")
    @app_commands.guild_only()
    async def card_cmd(self, interaction: discord.Interaction, user: discord.Member = None):
        if await self.guard(interaction):
            await self.do_card(interaction, user)

    @app_commands.command(name="マイル残高", description="現在の所持マイルポイントや住民カード情報を確認します🌟")
    @app_commands.describe(user="確認したい住民（省略時は自分）")
    @app_commands.guild_only()
    async def mile_balance_cmd(self, interaction: discord.Interaction, user: discord.Member = None):
        if await self.guard(interaction):
            await self.do_card(interaction, user)

    async def do_card(self, interaction: discord.Interaction, target: discord.Member | None):
        await defer(interaction, True)
        target = target or interaction.user
        await send(interaction, ephemeral=True, embed=await resident_card_embed(interaction.guild, target, target))

    @app_commands.command(name="ランキング", description="サーバー内の図鑑完成率ランキングを表示します🏆")
    @app_commands.guild_only()
    async def leaderboard_cmd(self, interaction: discord.Interaction):
        if await self.guard(interaction):
            await self.do_leaderboard(interaction, ephemeral=False)

    async def do_leaderboard(self, interaction: discord.Interaction, ephemeral: bool):
        await defer(interaction, ephemeral)
        total = len(FISH_LIST) + len(BUG_LIST)
        rows = await db.get_leaderboard(interaction.guild.id)
        embed = base_embed("🏆 図鑑完成率 ランキング Top 10", None, "#FFD700")
        if not rows:
            embed.description = "まだ図鑑に登録された生き物がありません！最初に採集してみましょう！"
        else:
            medals = ["🥇", "🥈", "🥉", "4️⃣", "5️⃣", "6️⃣", "7️⃣", "8️⃣", "9️⃣", "🔟"]
            embed.description = "\n".join(
                f"{medals[i]} <@{r['user_id']}> — **{r['caught_types']}** / {total} 種 (`{r['caught_types'] * 100 // total}%`)"
                for i, r in enumerate(rows)
            )
        await send(interaction, ephemeral=ephemeral, embed=embed)

    @app_commands.command(name="ヘルプ", description="どうぶつの森林のコマンド一覧と遊び方を表示します📖")
    @app_commands.guild_only()
    async def help_cmd(self, interaction: discord.Interaction):
        if await self.guard(interaction):
            await self.do_help(interaction)

    async def do_help(self, interaction: discord.Interaction):
        currency = currency_name(self.bot, interaction.guild.id)
        embed = base_embed("📖 どうぶつの森林 - ヘルプ＆ガイド",
                           "Discordサーバーで浮上してチケットを集め、魚や虫を捕まえて図鑑を完成させよう！")
        embed.add_field(name="🔄 ゲームの基本フロー", value=(
            "① **VCやチャットで浮上 / ミッション達成** ➔ チケットや「マイルポイント」を獲得！\n"
            "② **`/ショップ` / `/両替`** ➔ マイルで「図鑑チケット」を購入し、「つりざお」や「虫取り網」に交換\n"
            "③ **`/釣り` / `/虫捕り`** ➔ 生き物を採集（まれに✨金色個体が出現！）\n"
            f"④ **`/売却`** ➔ ダブった生き物を売却して鯖内通貨「{currency}」を獲得！\n"
            "⑤ **図鑑コンプ** ➔ 限定ゴールドロールを獲得！"), inline=False)
        embed.add_field(name="🎣 🦋 採集＆ショップ・売却", value=(
            "・`/釣り` `/虫捕り` — 道具を1つ消費して採集\n"
            "・`/ショップ` — マイルでチケット購入 ＆ 道具交換\n"
            "・`/両替` — マイルを図鑑チケットに両替\n"
            "・`/売却` — 重複した生き物を売却"), inline=False)
        embed.add_field(name="🃏 🌟 📅 ⬆️ 住民カード・マイル・階級", value=(
            "・`/住民カード` — 階級・ミッション達成回数・ポイント\n"
            "・`/マイル` / `/マイル残高` — 所持マイルと階級ステータス\n"
            "・`/デイリーミッション` — 本日のミッション\n"
            "・`/ミッション報告` — スクショで報告（スタッフ承認でマイル付与）\n"
            "・`/ランクアップ` — マイルを消費して次の階級へ\n"
            "・`/diy作業台` — 週1回のイベント告知でマイル獲得"), inline=False)
        embed.add_field(name="📖 📊 🏆 🛠️ 図鑑・プロフ・パネル・管理", value=(
            "・`/魚図鑑` `/虫図鑑` — 図鑑と完成率\n"
            "・`/プロフィール` — 所持品と完成率\n"
            "・`/ランキング` — 図鑑完成率 Top 10\n"
            "・`/パネル設置` — ボタンで操作できる【総合操作パネル】を設置\n"
            "・`/マイル付与` `/マイル没収` `/チケット付与` `/チケット没収` `/設定パネル` — 運営用"), inline=False)
        await send(interaction, ephemeral=True, embed=embed)
