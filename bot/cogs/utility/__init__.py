"""チケット・申請・匿名チャット・自由チケット・イベントの機能。

役割ごとにファイルを分けている。bot.py からは今までどおり "cogs.utility" として読み込む。
ここから全部の名前を公開しているので、`from cogs.utility import TicketControlView` のような使い方もそのままできる。
"""
import discord
from discord.ext import commands
from discord import app_commands
import database

from .tickets import (  # noqa: F401
    close_ticket_channel,
    can_delete_ticket,
    TicketDeleteView,
    TicketDeleteConfirmView,
    TicketCloseConfirmView,
    TicketAddMemberView,
    TicketControlView,
)
from .requests import (  # noqa: F401
    EmblemRequestModal,
    EmblemSelectView,
    EmblemRequestPanelView,
    ConfessionRequestModal,
    ConfessionSelectView,
    ConfessionRequestPanelView,
    InquiryRequestModal,
    InquiryRequestPanelView,
    InquirySetupRoleSelect,
    InquirySetupView,
)
from .anonymous import (  # noqa: F401
    AnonymousMessageModal,
    AnonymousChatPanelView,
    AnonymousPanelChannelSelect,
    AnonymousDestChannelSelect,
    ConfirmAnonymousSetupButton,
    AnonymousChatSetupView,
)
from .custom_ticket import (  # noqa: F401
    CustomTicketSetupModal,
    CustomTicketMentionRoleSelectView,
    CustomTicketMentionRoleSelect,
    CustomTicketTargetRoleSelectView,
    CustomTicketTargetRoleSelect,
    CustomTicketPanelButton,
    ReservationSelectView,
    ReservationPanelButton,
    CustomTicketPanelView,
    CustomTicketSelectView,
    CustomTicketRequestModal,
)
from .survey_ticket import (  # noqa: F401
    format_survey_answer,
    build_survey_ticket_result_embeds,
    SurveyTicketTextModal,
    SurveyTicketChoiceSelect,
    SurveyTicketFlowView,
    SurveyTicketPanelButton,
)
from .events import (  # noqa: F401
    EventGroup,
)


class Utility(commands.Cog):
    def __init__(self, bot):
        self.bot = bot

    @app_commands.command(name="help", description="Botのヘルプ・各種コマンドの使い方を表示します")
    async def main_help(self, interaction: discord.Interaction):
        embed = discord.Embed(
            title="ℹ️ ０番区bot ヘルプ",
            description="Botの主要なコマンドと、各役職向けヘルプコマンドの一覧です。",
            color=discord.Color.blue()
        )
        embed.add_field(name="💰 経済 / ユーザー用", value="・`/balance` - 所持金を確認します\n・`/pay <ユーザー> <金額>` - 他のユーザーにコインを送ります\n・`/rank` - レベル/経験値を確認します", inline=False)
        embed.add_field(name="📋 役職・役割向けヘルプ一覧", value="・`/評価員 help` - 評価の開始・確認方法など\n・`/面接官 help` - 面接官の入界手続きの処理について\n・`/賭博従業員 help` - ギャンブル設定・制限解除について\n・`/イベント help` - イベントの登録・修正・削除について", inline=False)
        await interaction.response.send_message(embed=embed, ephemeral=True)

    async def cog_load(self):
        self.bot.add_view(EmblemRequestPanelView())
        self.bot.add_view(ConfessionRequestPanelView())
        self.bot.add_view(TicketControlView())
        self.bot.add_view(TicketDeleteView())
        self.bot.add_view(InquiryRequestPanelView())
        self.bot.add_view(AnonymousChatPanelView())
        self.bot.add_view(CustomTicketPanelView())
        self.bot.add_dynamic_items(CustomTicketPanelButton, ReservationPanelButton, SurveyTicketPanelButton)

        # コマンドグループの追加
        self.bot.tree.add_command(EventGroup(self.bot), override=True)

    async def cog_unload(self):
        self.bot.remove_dynamic_items(SurveyTicketPanelButton)
        self.bot.tree.remove_command("イベント")

    @commands.Cog.listener()
    async def on_guild_channel_delete(self, channel):
        await database.remove_inquiry_panel(channel.id)
        await database.remove_anonymous_chat(channel.id)
        if channel.guild:
            await database.remove_custom_ticket_panel(channel.guild.id, channel.id)

    @commands.Cog.listener()
    async def on_message(self, message: discord.Message):
        if message.author.bot:
            return
        if not message.guild:
            return

        panel_channel_ids = await database.get_panel_channel_by_dest(message.channel.id)
        if panel_channel_ids:
            for panel_id in panel_channel_ids:
                panel_channel = self.bot.get_channel(panel_id) or await self.bot.fetch_channel(panel_id)
                if panel_channel:
                    embed = discord.Embed(
                        description=message.content,
                        color=discord.Color.green(),
                        timestamp=message.created_at
                    )
                    embed.set_author(name="運営メンバー")
                    
                    files = []
                    if message.attachments:
                        for att in message.attachments:
                            try:
                                file = await att.to_file()
                                files.append(file)
                            except Exception:
                                pass
                                
                    await panel_channel.send(embed=embed, files=files)


async def setup(bot):
    await bot.add_cog(Utility(bot))
