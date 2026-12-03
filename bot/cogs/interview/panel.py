"""自己申告型の入界パネル（ボタンと名前・よみかたの入力画面）。"""
import asyncio
import discord
from helpers import (
    get_setting,
    get_role_by_setting,
    get_entry_grant_roles,
    NEW_MEMBER_ROLE_NAME,
    PENDING_MEMBER_ROLE_NAME,
)

from .names import NAME_PATTERN, NAME_RULE_TEXT, READING_PATTERN, find_name_conflict, is_self_apply_enabled, normalize_name
from .procedure import SELF_APPLY_DISABLED_TEXT, _entry_locks, _entry_remove_roles, _role_preflight_error, complete_entry


class InterviewEntryModal(discord.ui.Modal, title='入界手続き'):
    name_input = discord.ui.TextInput(label='名前', placeholder='例: 東京都・世田谷区', max_length=32, required=True)
    reading_input = discord.ui.TextInput(label='よみかた（ひらがな）', placeholder='例: とうきょうとせたがやく', max_length=64, required=True)

    async def on_submit(self, interaction: discord.Interaction):
        await interaction.response.defer(ephemeral=True)
        bot = interaction.client
        guild = interaction.guild
        user = interaction.user
        if not guild or not isinstance(user, discord.Member):
            return await interaction.followup.send("❌ サーバー内で使ってください。", ephemeral=True)
        if not is_self_apply_enabled(bot, guild.id):
            return await interaction.followup.send(SELF_APPLY_DISABLED_TEXT, ephemeral=True)

        name = normalize_name(self.name_input.value)
        reading = normalize_name(self.reading_input.value)
        if not NAME_PATTERN.match(name):
            return await interaction.followup.send(f"❌ 名前「{name}」に使えない文字が含まれています。\n{NAME_RULE_TEXT}", ephemeral=True)
        if not READING_PATTERN.match(reading):
            return await interaction.followup.send(f"❌ よみかた「{reading}」はひらがなだけで入力してください。\n{NAME_RULE_TEXT}", ephemeral=True)

        new_roles = get_entry_grant_roles(bot, guild)
        pending_role = get_role_by_setting(bot, guild, "PENDING_MEMBER_ROLE_ID", PENDING_MEMBER_ROLE_NAME)
        if not new_roles:
            return await interaction.followup.send(f"❌ エラー: 付与するロール（未設定時は「{NEW_MEMBER_ROLE_NAME}」）が見つかりません。", ephemeral=True)
        if all(r in user.roles for r in new_roles):
            return await interaction.followup.send("ℹ️ 既に手続きは完了しています。", ephemeral=True)
        error = _role_preflight_error(guild, new_roles, _entry_remove_roles(bot, guild, new_roles))
        if error:
            return await interaction.followup.send(error + "\nサーバー管理者にお問い合わせください。", ephemeral=True)

        try:
            async with _entry_locks.setdefault(guild.id, asyncio.Lock()):
                conflict = await find_name_conflict(guild, user, name, reading, pending_role)
                if conflict:
                    return await interaction.followup.send(f"❌ {conflict}\n別の名前・よみかたで、もう一度ボタンから申請してください。", ephemeral=True)
                result = await complete_entry(bot, guild, user, name=name, reading=reading)
        except Exception as e:
            return await interaction.followup.send(f"❌ エラーが発生しました: {e}", ephemeral=True)

        if not result["roles_ok"]:
            return await interaction.followup.send(f"❌ ロールの付与に失敗しました。サーバー管理者にお問い合わせください。\n{result['roles']}", ephemeral=True)

        currency_name = get_setting(bot, "CURRENCY_NAME", guild.id) or "コイン"
        if result["issued"] is not None:
            coin_text = f"{result['issued']:,} {currency_name} を発行しました。"
        elif result["issue_disabled"]:
            coin_text = ""
        else:
            coin_text = "初期通貨は以前に受け取り済みのため、今回は発行していません。"
        await interaction.followup.send(f"✅ 完了！名前を「{name}」（{reading}）で登録しました。{coin_text}\n名前変更: {result['nick']}", ephemeral=True)
        try:
            await interaction.channel.send(
                f"✅ {user.mention} さんの入界手続きが完了しました！（名前: {name}）",
                allowed_mentions=discord.AllowedMentions(users=True, roles=False, everyone=False)
            )
        except discord.HTTPException:
            pass


class InterviewPanelView(discord.ui.View):
    def __init__(self):
        super().__init__(timeout=None)

    @discord.ui.button(label="入界手続きを開始", style=discord.ButtonStyle.success, emoji="📝", custom_id="persistent_interview_btn")
    async def start_button(self, interaction, button):
        try:
            if interaction.guild and not is_self_apply_enabled(interaction.client, interaction.guild.id):
                return await interaction.response.send_message(SELF_APPLY_DISABLED_TEXT, ephemeral=True)
            await interaction.response.send_modal(InterviewEntryModal())
        except Exception as e:
            print(f"[Interview Error] {e}")
            if not interaction.response.is_done():
                await interaction.response.send_message(f"❌ エラーが発生しました: {e}", ephemeral=True)
            else:
                await interaction.followup.send(f"❌ エラーが発生しました: {e}", ephemeral=True)


async def post_interview_entry_panel(guild: discord.Guild, channel):
    """IPC・コマンドから呼ばれる: 入界パネル（自己申告型）を投稿する。"""
    embed = discord.Embed(
        title="📝 入界手続き",
        description="下のボタンを押して、サーバーで使う「名前」と「よみかた」を入力してください。\n"
                    "名前・よみかたがサーバー内の人と被っていなければ、そのまま入界手続きが完了します。\n\n" + NAME_RULE_TEXT,
        color=discord.Color.green()
    )
    await channel.send(embed=embed, view=InterviewPanelView())
