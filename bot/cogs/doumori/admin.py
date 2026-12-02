"""運営用のコマンド（マイル・チケットの付与と没収、パネル設置、設定パネル）。"""
import discord
from discord import app_commands
from doumori import db

from .common import base_embed, check_permission, defer, send, resident_card_embed
from .panel import DoumoriPanelView, build_panel_embed
from .settings_ui import SettingsPanelView


class AdminCommands:
    """運営用のコマンド（マイル・チケットの付与と没収、パネル設置、設定パネル）。"""

    async def _grant(self, interaction, kind: str, user: discord.Member, amount: int, reason: str | None, revoke: bool):
        guild_id = interaction.guild.id
        if not await check_permission(interaction.user, guild_id, "mile_grant" if kind == "mile" else "ticket_grant"):
            staff = "マイル付与スタッフ" if kind == "mile" else "チケット管理スタッフ"
            await send(interaction, ephemeral=True, content=f"⚠️ このコマンドを実行する権限がありません（{staff}専用）。")
            return
        await defer(interaction, False)
        action = "没収" if revoke else "付与"
        reason = reason or f"{'管理者' if kind == 'mile' else 'スタッフ'}による手動{action}{'・調整' if revoke else ''}"
        if kind == "mile":
            if revoke:
                new, changed = await db.admin_remove_miles(guild_id, user.id, amount, interaction.user.id, reason)
            else:
                new, changed = await db.admin_add_miles(guild_id, user.id, amount, interaction.user.id, reason), amount
            embed = base_embed(
                f"{'⚠️' if revoke else '🎁'} マイルポイント手動{action}完了",
                f"{interaction.user.mention} により、{user.mention} さんのマイルポイントが{action}されました。\n\n"
                f"{'➖' if revoke else '➕'} **{action}ポイント**: **{'-' if revoke else '+'}{changed:,}** pt\n"
                f"🌟 **現在のマイル残高**: **{new:,}** pt\n📝 **理由**: {reason}",
                "#E74C3C" if revoke else "#2ECC71")
            await send(interaction, embeds=[embed, await resident_card_embed(interaction.guild, user, user)])
        else:
            if revoke:
                current = (await db.get_user(guild_id, user.id))["tickets"] or 0
                changed = min(current, amount)
                new = await db.add_tickets(guild_id, user.id, -changed)
            else:
                changed, new = amount, await db.add_tickets(guild_id, user.id, amount)
            embed = base_embed(
                f"{'⚠️' if revoke else '🎫'} 図鑑チケット手動{action}完了",
                f"{interaction.user.mention} により、{user.mention} さんの図鑑チケットが{action}されました。\n\n"
                f"{'➖' if revoke else '➕'} **{action}枚数**: **{'-' if revoke else '+'}{changed:,}** 枚\n"
                f"🎫 **現在の所持チケット**: **{new:,}** 枚\n📝 **理由**: {reason}",
                "#E74C3C" if revoke else "#2ECC71")
            await send(interaction, embed=embed)

    @app_commands.command(name="マイル付与", description="【スタッフ専用】指定した住民にマイルポイントを手動で付与します🎁")
    @app_commands.describe(user="マイルを付与する対象住民", amount="付与するマイルポイント数", reason="付与の理由・メモ (任意)")
    @app_commands.guild_only()
    async def mile_grant_cmd(self, interaction: discord.Interaction, user: discord.Member, amount: app_commands.Range[int, 1, 10_000_000], reason: str = None):
        if await self.guard(interaction):
            await self._grant(interaction, "mile", user, amount, reason, revoke=False)

    @app_commands.command(name="マイル没収", description="【スタッフ専用】指定した住民からマイルポイントを減額・没収します⚠️")
    @app_commands.describe(user="マイルを没収する対象住民", amount="没収するマイルポイント数", reason="没収の理由・メモ (任意)")
    @app_commands.guild_only()
    async def mile_revoke_cmd(self, interaction: discord.Interaction, user: discord.Member, amount: app_commands.Range[int, 1, 10_000_000], reason: str = None):
        if await self.guard(interaction):
            await self._grant(interaction, "mile", user, amount, reason, revoke=True)

    @app_commands.command(name="チケット付与", description="【スタッフ専用】指定した住民に図鑑チケットを手動で付与します🎫")
    @app_commands.describe(user="チケットを付与する対象住民", amount="付与するチケット枚数", reason="付与の理由・メモ (任意)")
    @app_commands.guild_only()
    async def ticket_grant_cmd(self, interaction: discord.Interaction, user: discord.Member, amount: app_commands.Range[int, 1, 100_000], reason: str = None):
        if await self.guard(interaction):
            await self._grant(interaction, "ticket", user, amount, reason, revoke=False)

    @app_commands.command(name="チケット没収", description="【スタッフ専用】指定した住民から図鑑チケットを減額・没収します⚠️")
    @app_commands.describe(user="チケットを没収する対象住民", amount="没収するチケット枚数", reason="没収の理由・メモ (任意)")
    @app_commands.guild_only()
    async def ticket_revoke_cmd(self, interaction: discord.Interaction, user: discord.Member, amount: app_commands.Range[int, 1, 100_000], reason: str = None):
        if await self.guard(interaction):
            await self._grant(interaction, "ticket", user, amount, reason, revoke=True)

    @app_commands.command(name="パネル設置", description="このチャンネルに全機能がボタン操作できる【総合操作パネル】を設置します🎮")
    @app_commands.guild_only()
    async def panel_cmd(self, interaction: discord.Interaction):
        if not await self.guard(interaction):
            return
        member = interaction.user
        if not (await check_permission(member, interaction.guild.id, "admin") or member.guild_permissions.manage_messages):
            await send(interaction, ephemeral=True, content="⚠️ このコマンドを実行する権限がありません（管理者・モデレーター専用）。")
            return
        await defer(interaction, True)
        s = await db.get_settings(interaction.guild.id)
        await interaction.channel.send(embed=build_panel_embed(s.get("panel_title"), s.get("panel_color")), view=DoumoriPanelView())
        await send(interaction, ephemeral=True, content="✅ チャンネルに【総合操作パネル】を設置しました！")

    @app_commands.command(name="設定パネル", description="【管理者専用】どう森機能のロール権限や通知チャンネルを設定します⚙️")
    @app_commands.guild_only()
    async def settings_panel_cmd(self, interaction: discord.Interaction):
        if not await self.guard(interaction):
            return
        if not await check_permission(interaction.user, interaction.guild.id, "admin"):
            await send(interaction, ephemeral=True, content="⚠️ このコマンドを実行する権限がありません（管理者専用）。")
            return
        await defer(interaction, True)
        view = SettingsPanelView(interaction.user.id, interaction.guild.id)
        embed = await view.build_main()
        view.message = await send(interaction, ephemeral=True, embed=embed, view=view)
