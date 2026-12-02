"""マイルと階級アップのコマンド。"""
import re
import discord
from discord import app_commands
from doumori import db

from .common import color_of, base_embed, progress_bar, resolve_rank, defer, send, resident_card_embed


class RankCommands:
    """マイルと階級アップのコマンド。"""

    @app_commands.command(name="マイル", description="現在の所持マイルポイントと階級昇格状況を確認します🌟")
    @app_commands.guild_only()
    async def miles_cmd(self, interaction: discord.Interaction):
        if await self.guard(interaction):
            await self.do_miles(interaction)

    async def do_miles(self, interaction: discord.Interaction):
        await defer(interaction, True)
        guild_id, user = interaction.guild.id, interaction.user
        ranks = await db.get_ranks(guild_id)
        data = await db.get_user_miles(guild_id, user.id)
        miles = data["miles"] or 0
        current = resolve_rank(user, data["rank_level"] or 1, ranks)
        nxt = next((r for r in ranks if r["level"] == current["level"] + 1), None)
        embed = base_embed("🌟 マイルポイント & 階級ステータス", "ステップアップサーバーの現在の実績データです。", current["color"])
        embed.add_field(name="🏷️ 現在の階級", value=f"**{current['name']}**", inline=True)
        embed.add_field(name="🌟 所持マイルポイント", value=f"**{miles:,}** pt", inline=True)
        if nxt:
            need = nxt["required_miles"]
            embed.add_field(name=f"⬆️ 次のランク: {nxt['name']}",
                            value=f"必要マイル: **{need:,}** マイル (あと **{max(0, need - miles):,}** マイル)", inline=False)
            embed.add_field(name="昇格進捗", value=progress_bar(min(miles, need), need), inline=False)
        else:
            embed.add_field(name="🏆 ランクステータス", value="🎉 **最高ランクに到達しています！おめでとうございます！**", inline=False)
        await send(interaction, ephemeral=True, embed=embed)

    @app_commands.command(name="ランクアップ", description="貯まったマイルポイントを使って次の階級へ昇格します⬆️")
    @app_commands.guild_only()
    async def rankup_cmd(self, interaction: discord.Interaction):
        if await self.guard(interaction):
            await self.do_rankup(interaction, ephemeral=False)

    async def do_rankup(self, interaction: discord.Interaction, ephemeral: bool):
        await defer(interaction, ephemeral)
        guild, member = interaction.guild, interaction.user
        ranks = await db.get_ranks(guild.id)
        data = await db.get_user_miles(guild.id, member.id)
        miles = data["miles"] or 0
        current = resolve_rank(member, data["rank_level"] or 1, ranks)
        nxt = next((r for r in ranks if r["level"] == current["level"] + 1), None)
        if not nxt:
            await send(interaction, ephemeral=ephemeral, embed=base_embed("🏆 階級アップ不可", "すでに最高階級に到達しています！", "#F1C40F"))
            return
        if miles < nxt["required_miles"]:
            await send(interaction, ephemeral=ephemeral, embed=base_embed(
                "⚠️ マイルポイント不足",
                f"**{nxt['name']}** へ昇格するには **{nxt['required_miles']:,}** pt が必要です。\n"
                f"（現在の所持: **{miles:,}** pt / あと **{nxt['required_miles'] - miles:,}** pt 必要）\n\n"
                "デイリーミッションやイベントでマイルを貯めましょう！", "#E74C3C"))
            return

        await db.rank_up(guild.id, member.id, nxt["level"], nxt["required_miles"])
        granted = ""
        try:
            clean = re.sub(r"^\S+ ", "", nxt["name"])
            role = next((r for r in guild.roles if r.name in (nxt["name"], clean, f"{clean}ロール") or clean in r.name), None)
            if role is None:
                role = await guild.create_role(name=nxt["name"], color=color_of(nxt["color"]), hoist=True,
                                               reason=f"ステップアップ階級昇格報酬 ({nxt['name']})")
            if role not in member.roles:
                await member.add_roles(role, reason="階級アップ")
                granted = f"\n🏅 限定階級ロール **「{role.name}」** を付与しました！"
            # 下位の階級ロールが残ると判定がずれるので外す
            citizen = {"住人", "住民", "🏠 住人", "🏠 住民", "住人ロール", "住民ロール"}
            old = [r for r in member.roles if r.id != role.id and (
                (nxt["level"] >= 2 and ("新規住人" in r.name or "新規住民" in r.name))
                or (nxt["level"] >= 3 and r.name in citizen)
                or (nxt["level"] >= 4 and ("常連住人" in r.name or "常連住民" in r.name))
            )]
            if old:
                await member.remove_roles(*old, reason="階級アップ（旧階級ロールの整理）")
        except discord.HTTPException as e:
            print(f"[Doumori] rank role update failed: {e}")

        member = guild.get_member(member.id) or member
        success = base_embed("🎉 階級アップ成功！", f"{member.mention} さんが **{nxt['name']}** に昇格しました！{granted}", nxt["color"])
        await send(interaction, ephemeral=ephemeral, embeds=[success, await resident_card_embed(guild, member, member)])

    @app_commands.command(name="diy作業台", description="週1回、個人的なイベントを開催告知してマイルを獲得します🛠️")
    @app_commands.describe(title="開催するイベントのタイトル", details="イベントの開催日時・ルール・内容")
    @app_commands.guild_only()
    async def diy_cmd(self, interaction: discord.Interaction, title: str, details: str):
        if await self.guard(interaction):
            await self.do_diy(interaction, title, details)

    async def do_diy(self, interaction: discord.Interaction, title: str, details: str):
        guild_id, user = interaction.guild.id, interaction.user
        diff_days = await db.diy_days_since(guild_id, user.id)
        if diff_days is not None:
            diff_days = float(diff_days)
            if diff_days < db.DIY_COOLDOWN_DAYS:
                remain = int(-(-(db.DIY_COOLDOWN_DAYS - diff_days) // 1))
                await send(interaction, ephemeral=True, embed=base_embed(
                    "⚠️ クールダウン中",
                    f"DIY作業台でのイベント開催は **1週間に1回まで** です。\n（あと **{remain} 日** 後に再度開催できます）", "#E74C3C"))
                return
        await defer(interaction, False)
        await db.update_last_diy_at(guild_id, user.id)
        new_miles = await db.add_miles(guild_id, user.id, db.DIY_EVENT_REWARD_MILES)
        embed = base_embed("🛠️ DIY作業台 - 住民主催イベント告知！",
                           f"主催者: {user.mention}\n\n**【{title}】**\n\n*{details}*", "#9B59B6")
        embed.add_field(name="🎁 主催者特典",
                        value=f"イベント開催につき **+{db.DIY_EVENT_REWARD_MILES}** マイル獲得！ (現在の所持: **{new_miles:,}** マイル)", inline=False)
        await send(interaction, content="📢 **新しいイベントがDIY作業台から開催されました！**", embed=embed)
