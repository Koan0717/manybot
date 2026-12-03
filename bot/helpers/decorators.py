"""コマンドの権限チェック用デコレータ。"""
import discord
from discord import app_commands

from .roles import has_admin_role, has_banker_role, has_gamble_employee_role, has_interviewer_role


def is_admin():
    async def predicate(interaction: discord.Interaction):
        if not interaction.guild:
            return False
        if has_admin_role(interaction.client, interaction.user):
            return True
        await interaction.response.send_message("このコマンドを実行する権限がありません（運営専用ロールが必要です）。", ephemeral=True)
        return False
    return app_commands.check(predicate)


def is_gamble_employee():
    async def predicate(interaction: discord.Interaction):
        if not interaction.guild:
            return False
        if has_gamble_employee_role(interaction.client, interaction.user):
            return True
        await interaction.response.send_message("このコマンドを実行する権限がありません（賭博従業員または管理者専用です）。", ephemeral=True)
        return False
    return app_commands.check(predicate)


def is_admin_or_interviewer():
    async def predicate(interaction: discord.Interaction):
        if not interaction.guild:
            return False
        if has_admin_role(interaction.client, interaction.user) or has_interviewer_role(interaction.client, interaction.user):
            return True
        await interaction.response.send_message("このコマンドを実行する権限がありません（運営または面接官専用です）。", ephemeral=True)
        return False
    return app_commands.check(predicate)


def is_admin_or_banker():
    async def predicate(interaction: discord.Interaction):
        if not interaction.guild:
            return False
        if has_admin_role(interaction.client, interaction.user) or has_banker_role(interaction.client, interaction.user):
            return True
        await interaction.response.send_message("このコマンドを実行する権限がありません（運営または銀行員専用です）。", ephemeral=True)
        return False
    return app_commands.check(predicate)
