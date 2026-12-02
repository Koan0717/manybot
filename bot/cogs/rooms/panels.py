"""チャンネルに設置する購入パネル。"""
import discord
import database
from helpers import (
    get_setting,
    is_free_inn_member,
    is_main_or_sub_member,
    has_admin_role,
    is_new_member,
    is_downgrade_member,
    get_room_price,
)

from .control import apply_duration_restrictions
from .purchase import CustomRoomConfirmView, InnDurationSelectView, LuxuryInnDurationSelectView, panel_denial_reason, process_room_purchase


class RoomView(discord.ui.View):
    def __init__(self):
        super().__init__(timeout=None)
        
    @discord.ui.button(label="一般宿", style=discord.ButtonStyle.primary, emoji="🛖", custom_id="persistent_inn_btn")
    async def inn(self, it, btn):
        await it.response.defer(ephemeral=True)
        # 本準メン専用の宿パネルが設置されている場合、本準メンは一般宿パネル系を利用不可
        if is_main_or_sub_member(it.client, it.user) and await database.has_panel_type(it.guild.id, "main_inn"):
            return await it.followup.send("本・準メンバーの方は専用のパネルをご利用ください。", ephemeral=True)
        if (deny_reason := await panel_denial_reason(it.client, it.guild, it.user, "inn")):
            return await it.followup.send(f"こちらの宿はご利用になれません（{deny_reason}）。", ephemeral=True)
        is_free = is_free_inn_member(it.client, it.user)
        if is_free:
            msg = "「一般宿」を作成しますか？\nあなたは対象ロールのため **無料** で作成可能です。"
        else:
            msg = "「一般宿」の利用期間を選択してください。"
        await it.followup.send(msg, view=InnDurationSelectView(it.client, is_free, it.user, "inn"), ephemeral=True)


class LuxuryRoomView(discord.ui.View):
    def __init__(self):
        super().__init__(timeout=None)
        
    @discord.ui.button(label="高級宿", style=discord.ButtonStyle.primary, emoji="🏰", custom_id="persistent_luxury_inn_btn")
    async def luxury(self, it, btn):
        await it.response.defer(ephemeral=True)
        bot = it.client
        member = it.user
        # 本準メン専用の高級宿パネルが設置されている場合、本準メンは一般高級宿パネル系を利用不可
        if is_main_or_sub_member(bot, member) and await database.has_panel_type(it.guild.id, "main_luxury_inn"):
            return await it.followup.send("本・準メンバーの方は専用の高級宿パネルをご利用ください。", ephemeral=True)
        if (deny_reason := await panel_denial_reason(bot, it.guild, member, "luxury_inn_single")):
            return await it.followup.send(f"こちらの宿はご利用になれません（{deny_reason}）。", ephemeral=True)
        if not (has_admin_role(bot, member) or is_main_or_sub_member(bot, member) or is_new_member(bot, member) or is_downgrade_member(bot, member)):
            return await it.followup.send("ロールがありません。", ephemeral=True)
        await it.followup.send("「高級宿」の利用期間を選択してください。", view=LuxuryInnDurationSelectView(it.client, it.user, "luxury_inn_single"), ephemeral=True)


class InnCombinedView(discord.ui.View):
    def __init__(self):
        super().__init__(timeout=None)

    @discord.ui.button(label="一般宿", style=discord.ButtonStyle.primary, emoji="🛖", custom_id="persistent_combined_inn_btn")
    async def inn(self, it, btn):
        await it.response.defer(ephemeral=True)
        # 本準メン専用の宿パネルが設置されている場合、本準メンは一般宿パネル系を利用不可
        if is_main_or_sub_member(it.client, it.user) and await database.has_panel_type(it.guild.id, "main_inn"):
            return await it.followup.send("本・準メンバーの方は専用のパネルをご利用ください。", ephemeral=True)
        if (deny_reason := await panel_denial_reason(it.client, it.guild, it.user, "inn_combined")):
            return await it.followup.send(f"こちらの宿はご利用になれません（{deny_reason}）。", ephemeral=True)
        is_free = is_free_inn_member(it.client, it.user)
        if is_free:
            msg = "「一般宿」を作成しますか？\nあなたは対象ロールのため **無料** で作成可能です。"
        else:
            msg = "「一般宿」の利用期間を選択してください。"
        await it.followup.send(msg, view=InnDurationSelectView(it.client, is_free, it.user, "inn_combined"), ephemeral=True)

    @discord.ui.button(label="高級宿", style=discord.ButtonStyle.primary, emoji="🏰", custom_id="persistent_combined_luxury_inn_btn")
    async def luxury(self, it, btn):
        await it.response.defer(ephemeral=True)
        bot = it.client
        member = it.user
        # 本準メン専用の高級宿パネルが設置されている場合、本準メンは一般高級宿パネル系を利用不可
        if is_main_or_sub_member(bot, member) and await database.has_panel_type(it.guild.id, "main_luxury_inn"):
            return await it.followup.send("本・準メンバーの方は専用の高級宿パネルをご利用ください。", ephemeral=True)
        if (deny_reason := await panel_denial_reason(bot, it.guild, member, "inn_combined")):
            return await it.followup.send(f"こちらの宿はご利用になれません（{deny_reason}）。", ephemeral=True)
        if not (has_admin_role(bot, member) or is_main_or_sub_member(bot, member) or is_new_member(bot, member) or is_downgrade_member(bot, member)):
            return await it.followup.send("ロールがありません。", ephemeral=True)
        await it.followup.send("「高級宿」の利用期間を選択してください。", view=LuxuryInnDurationSelectView(it.client, it.user, "inn_combined"), ephemeral=True)


class CustomRoomView(discord.ui.View):
    def __init__(self):
        super().__init__(timeout=None)
        
    @discord.ui.button(label="カスタムVCを作成", style=discord.ButtonStyle.primary, emoji="✨", custom_id="persistent_custom_room_btn")
    async def custom(self, it, btn):
        await it.response.send_message("「カスタムVC」を購入しますか？", view=CustomRoomConfirmView(it.client), ephemeral=True)


class TempInnDurationSelectView(discord.ui.View):
    def __init__(self, bot, member=None, panel_id=None):
        super().__init__(timeout=60)
        self.bot = bot
        self.member = member
        self.panel_id = panel_id
        p12 = get_room_price(self.bot, getattr(self, "member", None), "宿", 12)
        p24 = get_room_price(self.bot, getattr(self, "member", None), "宿", 24)
        currency_name = get_setting(self.bot, "CURRENCY_NAME") or "コイン"
        self.twelve_hours.label = f"12時間 ({p12:,} {currency_name})"
        self.twenty_four_hours.label = f"24時間 ({p24:,} {currency_name})"
        apply_duration_restrictions(self, self.bot, "宿", self.member)

    @discord.ui.button(label="12時間", style=discord.ButtonStyle.success, emoji="🛖")
    async def twelve_hours(self, interaction: discord.Interaction, button: discord.ui.Button):
        await process_room_purchase(self.bot, interaction, "宿", 12, getattr(self, "panel_id", None))

    @discord.ui.button(label="24時間", style=discord.ButtonStyle.success, emoji="🛖")
    async def twenty_four_hours(self, interaction: discord.Interaction, button: discord.ui.Button):
        await process_room_purchase(self.bot, interaction, "宿", 24, getattr(self, "panel_id", None))

    @discord.ui.button(label="キャンセル", style=discord.ButtonStyle.secondary, emoji="✖")
    async def cancel(self, interaction: discord.Interaction, button: discord.ui.Button):
        await interaction.response.edit_message(content="キャンセルしました。", view=None)


class MainInnConfirmView(discord.ui.View):
    def __init__(self, bot, member=None, panel_id=None):
        super().__init__(timeout=60)
        self.bot = bot
        self.member = member
        self.panel_id = panel_id

    @discord.ui.button(label="作成する", style=discord.ButtonStyle.success, emoji="✅")
    async def confirm(self, interaction: discord.Interaction, button: discord.ui.Button):
        await process_room_purchase(self.bot, interaction, "宿", 0, getattr(self, "panel_id", None))

    @discord.ui.button(label="キャンセル", style=discord.ButtonStyle.secondary, emoji="✖")
    async def cancel(self, interaction: discord.Interaction, button: discord.ui.Button):
        await interaction.response.edit_message(content="キャンセルしました。", view=None)


class MainInnPanelView(discord.ui.View):
    def __init__(self):
        super().__init__(timeout=None)
        
    @discord.ui.button(label="一般宿を作成 (無料・無制限)", style=discord.ButtonStyle.primary, emoji="🛖", custom_id="persistent_inn_main_btn")
    async def inn_main(self, it, btn):
        if (deny_reason := await panel_denial_reason(it.client, it.guild, it.user, "main_inn")):
            return await it.response.send_message(f"こちらの宿はご利用になれません（{deny_reason}）。", ephemeral=True)
        if not (is_main_or_sub_member(it.client, it.user) or has_admin_role(it.client, it.user)):
            return await it.response.send_message("このパネルは対象ロール(本・準メンバー)をお持ちの方のみ利用可能です。仮メンバーの方は有料の一般宿をご利用ください。", ephemeral=True)
        await it.response.send_message("「一般宿」を無料・時間無制限で作成しますか？", view=MainInnConfirmView(it.client), ephemeral=True)


class TempInnPanelView(discord.ui.View):
    def __init__(self):
        super().__init__(timeout=None)
        
    @discord.ui.button(label="一般宿を作成 (有料)", style=discord.ButtonStyle.primary, emoji="🛖", custom_id="persistent_inn_temp_btn")
    async def inn_temp(self, it, btn):
        if is_main_or_sub_member(it.client, it.user) and await database.has_panel_type(it.guild.id, "main_inn"):
            return await it.response.send_message("本・準メンバーの方は専用のパネルをご利用ください。", ephemeral=True)
        if (deny_reason := await panel_denial_reason(it.client, it.guild, it.user, "inn_temp")):
            return await it.response.send_message(f"こちらの宿はご利用になれません（{deny_reason}）。", ephemeral=True)
        if is_main_or_sub_member(it.client, it.user):
            return await it.response.send_message("本・準メンバーの方は専用のパネルをご利用ください。", ephemeral=True)
        await it.response.send_message("「一般宿」の利用期間を選択してください。", view=TempInnDurationSelectView(it.client, it.user, "inn_temp"), ephemeral=True)


class LuxuryInnPanelView(discord.ui.View):
    def __init__(self):
        super().__init__(timeout=None)
        
    @discord.ui.button(label="高級宿を作成", style=discord.ButtonStyle.primary, emoji="🏰", custom_id="persistent_luxury_inn_panel_btn")
    async def luxury(self, it, btn):
        bot = it.client
        member = it.user
        # 本準メン専用の高級宿パネルが設置されている場合、本準メンは一般高級宿パネル系を利用不可
        if is_main_or_sub_member(bot, member) and await database.has_panel_type(it.guild.id, "main_luxury_inn"):
            return await it.response.send_message("本・準メンバーの方は専用の高級宿パネルをご利用ください。", ephemeral=True)
        if (deny_reason := await panel_denial_reason(bot, it.guild, member, "luxury_inn_single")):
            return await it.response.send_message(f"こちらの宿はご利用になれません（{deny_reason}）。", ephemeral=True)
        if not (has_admin_role(bot, member) or is_main_or_sub_member(bot, member) or is_new_member(bot, member) or is_downgrade_member(bot, member)):
            return await it.response.send_message("ロールがありません。", ephemeral=True)
        await it.response.send_message("「高級宿」の利用期間を選択してください。", view=LuxuryInnDurationSelectView(it.client, it.user, "luxury_inn_single"), ephemeral=True)


class MainLuxuryInnPanelView(discord.ui.View):
    def __init__(self):
        super().__init__(timeout=None)
        
    @discord.ui.button(label="高級宿を作成 (本/準メン専用)", style=discord.ButtonStyle.primary, emoji="🏰", custom_id="persistent_main_luxury_inn_btn")
    async def main_luxury(self, it, btn):
        bot = it.client
        member = it.user
        if (deny_reason := await panel_denial_reason(bot, it.guild, member, "main_luxury_inn")):
            return await it.response.send_message(f"こちらの宿はご利用になれません（{deny_reason}）。", ephemeral=True)
        if not (is_main_or_sub_member(bot, member) or has_admin_role(bot, member)):
            return await it.response.send_message("このパネルは対象ロール(本・準メンバー)をお持ちの方のみ利用可能です。", ephemeral=True)
        await it.response.send_message("「高級宿」の利用期間を選択してください。", view=LuxuryInnDurationSelectView(it.client, it.user, "main_luxury_inn"), ephemeral=True)
