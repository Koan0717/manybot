"""部屋の利用時間を選ぶ画面と、ゲームVC・賭博VCの作成パネル。"""
import discord
from helpers import get_setting, get_room_price

from .control import apply_duration_restrictions
from .purchase import process_room_purchase


class GameVCDurationSelectView(discord.ui.View):
    def __init__(self, bot, member=None):
        super().__init__(timeout=60)
        self.bot = bot
        self.member = member
        p2 = get_room_price(self.bot, self.member, "ゲームVC", 2)
        p6 = get_room_price(self.bot, self.member, "ゲームVC", 6)
        p12 = get_room_price(self.bot, self.member, "ゲームVC", 12)
        currency_name = get_setting(self.bot, "CURRENCY_NAME") or "コイン"
        self.two_hours.label = f"2時間 ({p2:,} {currency_name})"
        self.six_hours.label = f"6時間 ({p6:,} {currency_name})"
        self.twelve_hours.label = f"12時間 ({p12:,} {currency_name})"
        apply_duration_restrictions(self, self.bot, "ゲームVC", self.member)
        guild_id = self.member.guild.id if self.member and hasattr(self.member, "guild") and self.member.guild else None
        if not get_setting(self.bot, "ENABLE_GAME_VC_HOURLY", guild_id):
            self.remove_item(self.hourly_create)

    @discord.ui.button(label="2時間", style=discord.ButtonStyle.success, emoji="🎮")
    async def two_hours(self, interaction: discord.Interaction, button: discord.ui.Button):
        await process_room_purchase(self.bot, interaction, "ゲームVC", 2)

    @discord.ui.button(label="6時間", style=discord.ButtonStyle.success, emoji="🎮")
    async def six_hours(self, interaction: discord.Interaction, button: discord.ui.Button):
        await process_room_purchase(self.bot, interaction, "ゲームVC", 6)

    @discord.ui.button(label="12時間", style=discord.ButtonStyle.success, emoji="🎮")
    async def twelve_hours(self, interaction: discord.Interaction, button: discord.ui.Button):
        await process_room_purchase(self.bot, interaction, "ゲームVC", 12)

    @discord.ui.button(label="⏱ 時間指定で通話作成", style=discord.ButtonStyle.primary, row=1)
    async def hourly_create(self, interaction: discord.Interaction, button: discord.ui.Button):
        await interaction.response.send_modal(GameVCHourlyModal(self.bot))

    @discord.ui.button(label="キャンセル", style=discord.ButtonStyle.secondary, emoji="✖", row=1)
    async def cancel(self, interaction: discord.Interaction, button: discord.ui.Button):
        await interaction.response.edit_message(content="キャンセルしました。", view=None)


class GambleVCDurationSelectView(discord.ui.View):
    def __init__(self, bot, member=None):
        super().__init__(timeout=60)
        self.bot = bot
        self.member = member
        p6 = get_room_price(self.bot, self.member, "賭博VC", 6)
        p12 = get_room_price(self.bot, self.member, "賭博VC", 12)
        currency_name = get_setting(self.bot, "CURRENCY_NAME") or "コイン"
        self.six_hours.label = f"6時間 ({p6:,} {currency_name})"
        self.twelve_hours.label = f"12時間 ({p12:,} {currency_name})"
        apply_duration_restrictions(self, self.bot, "賭博VC", self.member)

    @discord.ui.button(label="6時間", style=discord.ButtonStyle.success, emoji="🎲")
    async def six_hours(self, interaction: discord.Interaction, button: discord.ui.Button):
        await process_room_purchase(self.bot, interaction, "賭博VC", 6)

    @discord.ui.button(label="12時間", style=discord.ButtonStyle.success, emoji="🎲")
    async def twelve_hours(self, interaction: discord.Interaction, button: discord.ui.Button):
        await process_room_purchase(self.bot, interaction, "賭博VC", 12)

    @discord.ui.button(label="キャンセル", style=discord.ButtonStyle.secondary, emoji="✖")
    async def cancel(self, interaction: discord.Interaction, button: discord.ui.Button):
        await interaction.response.edit_message(content="キャンセルしました。", view=None)


class GameVCHourlyModal(discord.ui.Modal, title='📞 通話作成'):
    name_input = discord.ui.TextInput(
        label='通話名',
        placeholder='通話名を入力してください',
        max_length=90,
        required=True
    )
    hours_input = discord.ui.TextInput(
        label='利用時間',
        placeholder='時間単位で入力してください（例: 1）',
        max_length=4,
        required=True
    )

    def __init__(self, bot):
        super().__init__()
        self.bot = bot

    async def on_submit(self, interaction: discord.Interaction):
        name = self.name_input.value.strip()
        if not name:
            return await interaction.response.send_message("通話名を入力してください。", ephemeral=True)

        hours_raw = self.hours_input.value.strip()
        if not hours_raw.isdigit():
            return await interaction.response.send_message("利用時間は半角数字で入力してください。（例: 1）", ephemeral=True)
        hours = int(hours_raw)
        if hours < 1 or hours > 168:
            return await interaction.response.send_message("利用時間は1〜168時間（1週間）の範囲で入力してください。", ephemeral=True)

        currency_name = get_setting(self.bot, "CURRENCY_NAME", interaction.guild.id) or "コイン"
        base_12h_price = get_room_price(self.bot, interaction.user, "ゲームVC", 12)
        price = 0 if base_12h_price <= 0 else max(1, round((base_12h_price / 12) * hours))

        embed = discord.Embed(
            title="🎮 通話VCの作成確認",
            description="以下の内容でVCを作成します。よろしいですか？",
            color=discord.Color.blurple()
        )
        embed.add_field(name="📛 通話名", value=name, inline=False)
        embed.add_field(name="⏱ 利用時間", value=f"{hours}時間", inline=True)
        embed.add_field(name="💰 料金", value=(f"{price:,} {currency_name}" if price > 0 else "無料"), inline=True)
        embed.set_footer(text="内容を確認し、「作成する」ボタンを押してください。")

        view = GameVCHourlyConfirmView(self.bot, name, hours, price)
        await interaction.response.send_message(embed=embed, view=view, ephemeral=True)


class GameVCHourlyConfirmView(discord.ui.View):
    def __init__(self, bot, name: str, hours: int, price: int):
        super().__init__(timeout=60)
        self.bot = bot
        self.name = name
        self.hours = hours
        self.price = price

    @discord.ui.button(label="作成する", style=discord.ButtonStyle.success, emoji="✅")
    async def confirm(self, interaction: discord.Interaction, button: discord.ui.Button):
        await process_room_purchase(self.bot, interaction, "ゲームVC", self.hours, custom_name=self.name, override_price=self.price)

    @discord.ui.button(label="キャンセル", style=discord.ButtonStyle.secondary, emoji="✖")
    async def cancel(self, interaction: discord.Interaction, button: discord.ui.Button):
        await interaction.response.edit_message(content="キャンセルしました。", embed=None, view=None)


class GameRoomPanelView(discord.ui.View):
    def __init__(self):
        super().__init__(timeout=None)

    @discord.ui.button(label="ゲームVCを作成", style=discord.ButtonStyle.primary, emoji="🎮", custom_id="persistent_game_vc_btn")
    async def game_vc(self, it, btn):
        msg = "「ゲームVC」の利用期間を選択してください。"
        await it.response.send_message(msg, view=GameVCDurationSelectView(it.client, it.user), ephemeral=True)


class GambleRoomPanelView(discord.ui.View):
    def __init__(self):
        super().__init__(timeout=None)

    @discord.ui.button(label="賭博VCを作成", style=discord.ButtonStyle.primary, emoji="🎲", custom_id="persistent_gamble_vc_btn")
    async def gamble_vc(self, it, btn):
        msg = "「賭博VC」の利用期間を選択してください。"
        await it.response.send_message(msg, view=GambleVCDurationSelectView(it.client, it.user), ephemeral=True)


class InnDurationSelectView(discord.ui.View):
    def __init__(self, bot, is_free: bool, member=None, panel_id=None):
        super().__init__(timeout=60)
        self.bot = bot
        self.member = member
        self.panel_id = panel_id
        p12 = get_room_price(self.bot, getattr(self, "member", None), "宿", 12)
        p24 = get_room_price(self.bot, getattr(self, "member", None), "宿", 24)
        currency_name = get_setting(self.bot, "CURRENCY_NAME") or "コイン"
        self.twelve_hours.label = f"12時間 ({p12:,} {currency_name})"
        self.twenty_four_hours.label = f"24時間 ({p24:,} {currency_name})"
        if is_free:
            self.twelve_hours.label = "12時間 (無料)"
            self.twenty_four_hours.label = "24時間 (無料)"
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


class LuxuryInnDurationSelectView(discord.ui.View):
    def __init__(self, bot, member: discord.Member, panel_id=None):
        super().__init__(timeout=60)
        self.bot = bot
        self.member = member
        self.panel_id = panel_id
        p12 = get_room_price(self.bot, self.member, "高級宿", 12)
        p24 = get_room_price(self.bot, self.member, "高級宿", 24)
        currency_name = get_setting(self.bot, "CURRENCY_NAME") or "コイン"
        self.twelve_hours.label = f"12時間 ({p12:,} {currency_name})"
        self.twenty_four_hours.label = f"24時間 ({p24:,} {currency_name})"
        apply_duration_restrictions(self, self.bot, "高級宿", self.member)

    @discord.ui.button(label="12時間", style=discord.ButtonStyle.success, emoji="🏰")
    async def twelve_hours(self, interaction: discord.Interaction, button: discord.ui.Button):
        await process_room_purchase(self.bot, interaction, "高級宿", 12, getattr(self, "panel_id", None))

    @discord.ui.button(label="24時間", style=discord.ButtonStyle.success, emoji="🏰")
    async def twenty_four_hours(self, interaction: discord.Interaction, button: discord.ui.Button):
        await process_room_purchase(self.bot, interaction, "高級宿", 24, getattr(self, "panel_id", None))

    @discord.ui.button(label="キャンセル", style=discord.ButtonStyle.secondary, emoji="✖")
    async def cancel(self, interaction: discord.Interaction, button: discord.ui.Button):
        await interaction.response.edit_message(content="キャンセルしました。", view=None)


class CustomRoomConfirmView(discord.ui.View):
    def __init__(self, bot, member=None):
        super().__init__(timeout=60)
        self.bot = bot
        self.member = member
        p24 = get_room_price(bot, getattr(self, "member", None), "カスタムVC", 24)
        currency_name = get_setting(self.bot, "CURRENCY_NAME") or "コイン"
        self.confirm.label = f"確定 (24時間 / {p24:,} {currency_name})"

    @discord.ui.button(label="確定", style=discord.ButtonStyle.success, emoji="✅")
    async def confirm(self, interaction: discord.Interaction, button: discord.ui.Button):
        await process_room_purchase(self.bot, interaction, "カスタムVC", 24)

    @discord.ui.button(label="キャンセル", style=discord.ButtonStyle.secondary, emoji="✖")
    async def cancel(self, interaction: discord.Interaction, button: discord.ui.Button):
        await interaction.response.edit_message(content="キャンセルしました。", view=None)
