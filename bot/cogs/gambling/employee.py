"""賭博従業員向けの管理パネルと /賭博従業員 コマンド。"""
import discord
from discord import app_commands
import datetime
import database
from helpers import JST

from .settings_ui import GambleSettingsView


class GambleLimitResetView(discord.ui.View):
    def __init__(self, user, bot):
        super().__init__(timeout=300)
        self.user = user
        self.bot = bot
        self.selected_user = None
        
        self.user_select = discord.ui.UserSelect(placeholder="制限解除するユーザーを選択...", min_values=1, max_values=1, custom_id="gamble_limit_reset_user_select")
        self.user_select.callback = self.user_select_callback
        self.add_item(self.user_select)
        
        self.complete_btn = discord.ui.Button(label="完了", style=discord.ButtonStyle.success, custom_id="gamble_limit_reset_complete_btn")
        self.complete_btn.callback = self.complete_callback
        self.add_item(self.complete_btn)
        
        self.back_btn = discord.ui.Button(label="⬅️ 戻る", style=discord.ButtonStyle.secondary, custom_id="gamble_limit_reset_back_btn")
        self.back_btn.callback = self.back_callback
        self.add_item(self.back_btn)

    async def user_select_callback(self, interaction: discord.Interaction):
        if interaction.user != self.user:
            return await interaction.response.send_message("操作権限がありません。", ephemeral=True)
        self.selected_user = self.user_select.values[0]
        await interaction.response.defer()

    async def complete_callback(self, interaction: discord.Interaction):
        if interaction.user != self.user:
            return await interaction.response.send_message("操作権限がありません。", ephemeral=True)
        
        if not self.selected_user:
            return await interaction.response.send_message("ユーザーを選択してください。", ephemeral=True)
            
        await interaction.response.defer(ephemeral=True)
        
        today_str = datetime.datetime.now(JST).strftime("%Y-%m-%d")
        await database.reset_gambling_count(interaction.guild.id, self.selected_user.id, today_str)
        
        from cogs.gambling import GambleEmployeePanelView
        back_view = GambleEmployeePanelView(self.user, self.bot)
        embed = back_view.build_embed()
        
        await interaction.followup.edit_message(message_id=interaction.message.id, embed=embed, view=back_view)
        await interaction.followup.send(f"✅ {self.selected_user.mention} の1日10回のギャンブル制限を解除しました。", ephemeral=True)

    async def back_callback(self, interaction: discord.Interaction):
        if interaction.user != self.user:
            return await interaction.response.send_message("操作権限がありません。", ephemeral=True)
            
        from cogs.gambling import GambleEmployeePanelView
        back_view = GambleEmployeePanelView(self.user, self.bot)
        embed = back_view.build_embed()
        await interaction.response.edit_message(embed=embed, view=back_view)


class GambleEmployeePanelView(discord.ui.View):
    def __init__(self, user, bot):
        super().__init__(timeout=300)
        self.user = user
        self.bot = bot

    def build_embed(self):
        embed = discord.Embed(
            title="🎰 ギャンブル管理パネル",
            description="賭博統括および管理者専用の操作パネルです。\n実行したい操作を下のボタンから選択してください。",
            color=discord.Color.blue()
        )
        return embed

    @discord.ui.button(label="ギャンブル設定", style=discord.ButtonStyle.primary, emoji="🎰", custom_id="gamble_employee_settings_btn")
    async def gamble_config_btn(self, interaction: discord.Interaction, button: discord.ui.Button):
        if interaction.user != self.user:
            return await interaction.response.send_message("操作権限がありません。", ephemeral=True)
        
        view = GambleSettingsView(self.user, back_to="employee")
        embed = await view.build_embed(self.bot)
        await interaction.response.edit_message(embed=embed, view=view)

    @discord.ui.button(label="1日10回の制限解除", style=discord.ButtonStyle.success, emoji="🔓", custom_id="gamble_employee_reset_btn")
    async def reset_limit_btn(self, interaction: discord.Interaction, button: discord.ui.Button):
        if interaction.user != self.user:
            return await interaction.response.send_message("操作権限がありません。", ephemeral=True)
        
        view = GambleLimitResetView(self.user, self.bot)
        embed = discord.Embed(
            title="🔓 1日10回の制限解除",
            description="制限解除（本日のプレイ回数をリセット）したいユーザーを選択し、完了ボタンを押してください。",
            color=discord.Color.green()
        )
        await interaction.response.edit_message(embed=embed, view=view)


class GambleEmployeeGroup(app_commands.Group):
    def __init__(self, bot):
        super().__init__(name="賭博従業員", description="賭博統括および管理者専用コマンド")
        self.bot = bot

    @app_commands.command(name="設定", description="【賭博統括・管理者専用】ギャンブル管理パネルを表示します")
    async def gamble_setup(self, interaction: discord.Interaction):
        from helpers import has_gamble_manager_role
        if not has_gamble_manager_role(self.bot, interaction.user):
            return await interaction.response.send_message("このコマンドを実行する権限がありません。", ephemeral=True)
        
        view = GambleEmployeePanelView(interaction.user, self.bot)
        embed = view.build_embed()
        await interaction.response.send_message(embed=embed, view=view, ephemeral=True)
