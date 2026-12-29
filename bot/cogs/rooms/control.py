"""部屋の中の操作パネル（名前・人数・入室管理・延長・削除）。"""
import discord
import datetime
import asyncio
import database
from helpers import (
    JST,
    get_setting,
    is_free_inn_member,
    is_main_or_sub_member,
    send_log,
    has_admin_role,
    is_new_member,
    is_downgrade_member,
    get_room_price,
)


class RenameModal(discord.ui.Modal, title='チャンネル名の変更'):
    name_input = discord.ui.TextInput(label='新しいチャンネル名', max_length=100, required=True)

    def __init__(self, target=None):
        super().__init__()
        # 変更するチャンネル。未指定ならボタンを押したチャンネル（部屋の中の操作パネル）
        self.target = target

    async def on_submit(self, interaction: discord.Interaction):
        channel = self.target or interaction.channel
        # 3秒以内に応答しないと「応答しませんでした」になるので、先に受け付けてから変更する
        await interaction.response.defer(ephemeral=True, thinking=True)
        new_name = self.name_input.value
        try:
            # Discordのチャンネル名変更は「10分に2回まで」。超えると長く待たされるので打ち切る
            await asyncio.wait_for(channel.edit(name=new_name), timeout=10)
            await interaction.followup.send(f"チャンネル名を「{new_name}」に変更しました！", ephemeral=True)
        except asyncio.TimeoutError:
            await interaction.followup.send(
                "⚠️ Discordの制限（チャンネル名の変更は10分に2回まで）にかかったため、今は変更できません。少し時間をおいてからもう一度お試しください。",
                ephemeral=True,
            )
        except discord.Forbidden:
            await interaction.followup.send("変更に失敗しました（Botにチャンネルの管理権限がありません）。", ephemeral=True)
        except Exception as e:
            print(f"[Rooms] rename failed: {e}")
            await interaction.followup.send("変更に失敗しました。", ephemeral=True)


class LimitModal(discord.ui.Modal, title='人数制限の設定'):
    limit_input = discord.ui.TextInput(label='人数 (0 で無制限)', max_length=2, required=True)

    def __init__(self, target=None):
        super().__init__()
        # 変更するチャンネル。未指定ならボタンを押したチャンネル（部屋の中の操作パネル）
        self.target = target

    async def on_submit(self, interaction: discord.Interaction):
        try:
            limit = int(self.limit_input.value)
        except ValueError:
            return await interaction.response.send_message("数字を正しく入力してください。", ephemeral=True)
        try:
            await (self.target or interaction.channel).edit(user_limit=limit)
        except Exception as e:
            print(f"[ERROR] 人数制限の変更: {e}")
            return await interaction.response.send_message("人数制限を変更できませんでした。Botの権限や入力値（0〜99）を確認してください。", ephemeral=True)
        await interaction.response.send_message(f"人数制限を {limit if limit > 0 else '無制限'} に変更しました！", ephemeral=True)


def apply_duration_restrictions(view, bot, room_type: str = "宿", member=None, guild=None):
    guild_id = None
    if member and hasattr(member, 'guild') and member.guild:
        guild_id = member.guild.id
    elif guild:
        guild_id = guild.id
    elif hasattr(bot, 'guilds') and len(bot.guilds) > 0:
        guild_id = bot.guilds[0].id

    if room_type == "高級宿":
        disable_12h = get_setting(bot, "DISABLE_12H_LUXURY", guild_id)
        disable_24h = get_setting(bot, "DISABLE_24H_LUXURY", guild_id)
        if disable_12h is None and disable_24h is None:
            disable_12h = get_setting(bot, "DISABLE_12H_ROOMS", guild_id)
            disable_24h = get_setting(bot, "DISABLE_24H_ROOMS", guild_id)
    elif room_type == "宿":
        disable_12h = get_setting(bot, "DISABLE_12H_INN", guild_id)
        disable_24h = get_setting(bot, "DISABLE_24H_INN", guild_id)
        if disable_12h is None and disable_24h is None:
            disable_12h = get_setting(bot, "DISABLE_12H_ROOMS", guild_id)
            disable_24h = get_setting(bot, "DISABLE_24H_ROOMS", guild_id)
    elif room_type == "ゲームVC":
        # ゲームVCは 2時間/6時間/12時間 の3択（個別にON/OFF可能。全OFFの場合のみ12時間を残す）
        d2 = get_setting(bot, "DISABLE_2H_GAMEVC", guild_id)
        d6 = get_setting(bot, "DISABLE_6H_GAMEVC", guild_id)
        d12 = get_setting(bot, "DISABLE_12H_GAMEVC", guild_id)
        is_2h_off = str(d2).lower() == "true" or d2 is True
        is_6h_off = str(d6).lower() == "true" or d6 is True
        is_12h_off = str(d12).lower() == "true" or d12 is True
        if is_2h_off and is_6h_off and is_12h_off:
            is_12h_off = False
        if is_2h_off:
            if hasattr(view, 'two_hours'):
                view.remove_item(view.two_hours)
            elif hasattr(view, 'two'):
                view.remove_item(view.two)
        if is_6h_off:
            if hasattr(view, 'six_hours'):
                view.remove_item(view.six_hours)
            elif hasattr(view, 'six'):
                view.remove_item(view.six)
        if is_12h_off:
            if hasattr(view, 'twelve_hours'):
                view.remove_item(view.twelve_hours)
            elif hasattr(view, 'twelve'):
                view.remove_item(view.twelve)
        return
    elif room_type == "賭博VC":
        # 賭博VCは 6時間/12時間 の2択（DISABLE_6H_GAMBLEVCが短い方=6時間、DISABLE_12H_GAMBLEVCが長い方=12時間の非表示設定）
        disable_12h = get_setting(bot, "DISABLE_6H_GAMBLEVC", guild_id)
        disable_24h = get_setting(bot, "DISABLE_12H_GAMBLEVC", guild_id)
    else:
        disable_12h = get_setting(bot, "DISABLE_12H_ROOMS", guild_id)
        disable_24h = get_setting(bot, "DISABLE_24H_ROOMS", guild_id)

    is_12h_off = str(disable_12h).lower() == "true" or disable_12h is True
    is_24h_off = str(disable_24h).lower() == "true" or disable_24h is True

    if is_12h_off and is_24h_off:
        is_24h_off = False

    # is_12h_off = 短い方の選択肢を非表示 / is_24h_off = 長い方の選択肢を非表示
    if is_12h_off:
        if hasattr(view, 'six_hours'):
            view.remove_item(view.six_hours)
        elif hasattr(view, 'six'):
            view.remove_item(view.six)
        elif hasattr(view, 'twelve_hours'):
            view.remove_item(view.twelve_hours)
        elif hasattr(view, 'twelve'):
            view.remove_item(view.twelve)
    elif is_24h_off:
        if hasattr(view, 'twelve_hours') and room_type in ("ゲームVC", "賭博VC"):
            view.remove_item(view.twelve_hours)
        elif hasattr(view, 'twelve') and room_type in ("ゲームVC", "賭博VC"):
            view.remove_item(view.twelve)
        elif hasattr(view, 'twenty_four_hours'):
            view.remove_item(view.twenty_four_hours)
        elif hasattr(view, 'twenty_four'):
            view.remove_item(view.twenty_four)


class ExtendInnSelectView(discord.ui.View):
    def __init__(self, bot, is_free: bool, member=None):
        super().__init__(timeout=60)
        self.bot = bot
        self.member = member
        p12 = get_room_price(self.bot, getattr(self, "member", None), "宿", 12)
        p24 = get_room_price(self.bot, getattr(self, "member", None), "宿", 24)
        currency_name = get_setting(self.bot, "CURRENCY_NAME") or "コイン"
        self.twelve.label = f"12時間 ({p12:,} {currency_name})"
        self.twenty_four.label = f"24時間 ({p24:,} {currency_name})"
        if is_free:
            self.twelve.label = "12時間 (無料)"
            self.twenty_four.label = "24時間 (無料)"
        apply_duration_restrictions(self, self.bot, "宿", self.member)
            
    @discord.ui.button(label="12時間", style=discord.ButtonStyle.success)
    async def twelve(self, interaction: discord.Interaction, button: discord.ui.Button):
        price = get_room_price(self.bot, interaction.user, "宿", 12)
        await process_room_extension(self.bot, interaction, "宿", 12, price)
        
    @discord.ui.button(label="24時間", style=discord.ButtonStyle.success)
    async def twenty_four(self, interaction: discord.Interaction, button: discord.ui.Button):
        price = get_room_price(self.bot, interaction.user, "宿", 24)
        await process_room_extension(self.bot, interaction, "宿", 24, price)
        
    @discord.ui.button(label="キャンセル", style=discord.ButtonStyle.secondary, emoji="✖")
    async def cancel(self, interaction: discord.Interaction, button: discord.ui.Button):
        await interaction.response.edit_message(content="キャンセルしました。", view=None)


class ExtendLuxuryInnSelectView(discord.ui.View):
    def __init__(self, bot, member: discord.Member):
        super().__init__(timeout=60)
        self.bot = bot
        self.member = member
        p12 = get_room_price(self.bot, self.member, "高級宿", 12)
        p24 = get_room_price(self.bot, self.member, "高級宿", 24)
        currency_name = get_setting(self.bot, "CURRENCY_NAME") or "コイン"
        self.twelve.label = f"12時間 ({p12:,} {currency_name})"
        self.twenty_four.label = f"24時間 ({p24:,} {currency_name})"
        apply_duration_restrictions(self, self.bot, "高級宿", self.member)
        
    @discord.ui.button(label="12時間", style=discord.ButtonStyle.success)
    async def twelve(self, interaction: discord.Interaction, button: discord.ui.Button):
        price = get_room_price(self.bot, self.member, '高級宿', 12)
        await process_room_extension(self.bot, interaction, "高級宿", 12, price)
        
    @discord.ui.button(label="24時間", style=discord.ButtonStyle.success)
    async def twenty_four(self, interaction: discord.Interaction, button: discord.ui.Button):
        price = get_room_price(self.bot, self.member, '高級宿', 24)
        await process_room_extension(self.bot, interaction, "高級宿", 24, price)
        
    @discord.ui.button(label="キャンセル", style=discord.ButtonStyle.secondary, emoji="✖")
    async def cancel(self, interaction: discord.Interaction, button: discord.ui.Button):
        await interaction.response.edit_message(content="キャンセルしました。", view=None)


class ExtendGameVCSelectView(discord.ui.View):
    def __init__(self, bot, member=None):
        super().__init__(timeout=60)
        self.bot = bot
        self.member = member
        p2 = get_room_price(self.bot, self.member, "ゲームVC", 2)
        p6 = get_room_price(self.bot, self.member, "ゲームVC", 6)
        p12 = get_room_price(self.bot, self.member, "ゲームVC", 12)
        currency_name = get_setting(self.bot, "CURRENCY_NAME") or "コイン"
        self.two.label = f"2時間 ({p2:,} {currency_name})"
        self.six.label = f"6時間 ({p6:,} {currency_name})"
        self.twelve.label = f"12時間 ({p12:,} {currency_name})"
        apply_duration_restrictions(self, self.bot, "ゲームVC", self.member)

    @discord.ui.button(label="2時間", style=discord.ButtonStyle.success)
    async def two(self, interaction: discord.Interaction, button: discord.ui.Button):
        price = get_room_price(self.bot, interaction.user, "ゲームVC", 2)
        await process_room_extension(self.bot, interaction, "ゲームVC", 2, price)

    @discord.ui.button(label="6時間", style=discord.ButtonStyle.success)
    async def six(self, interaction: discord.Interaction, button: discord.ui.Button):
        price = get_room_price(self.bot, interaction.user, "ゲームVC", 6)
        await process_room_extension(self.bot, interaction, "ゲームVC", 6, price)

    @discord.ui.button(label="12時間", style=discord.ButtonStyle.success)
    async def twelve(self, interaction: discord.Interaction, button: discord.ui.Button):
        price = get_room_price(self.bot, interaction.user, "ゲームVC", 12)
        await process_room_extension(self.bot, interaction, "ゲームVC", 12, price)

    @discord.ui.button(label="キャンセル", style=discord.ButtonStyle.secondary, emoji="✖")
    async def cancel(self, interaction: discord.Interaction, button: discord.ui.Button):
        await interaction.response.edit_message(content="キャンセルしました。", view=None)


class ExtendGambleVCSelectView(discord.ui.View):
    def __init__(self, bot, member=None):
        super().__init__(timeout=60)
        self.bot = bot
        self.member = member
        p6 = get_room_price(self.bot, self.member, "賭博VC", 6)
        p12 = get_room_price(self.bot, self.member, "賭博VC", 12)
        currency_name = get_setting(self.bot, "CURRENCY_NAME") or "コイン"
        self.six.label = f"6時間 ({p6:,} {currency_name})"
        self.twelve.label = f"12時間 ({p12:,} {currency_name})"
        apply_duration_restrictions(self, self.bot, "賭博VC", self.member)

    @discord.ui.button(label="6時間", style=discord.ButtonStyle.success)
    async def six(self, interaction: discord.Interaction, button: discord.ui.Button):
        price = get_room_price(self.bot, interaction.user, "賭博VC", 6)
        await process_room_extension(self.bot, interaction, "賭博VC", 6, price)

    @discord.ui.button(label="12時間", style=discord.ButtonStyle.success)
    async def twelve(self, interaction: discord.Interaction, button: discord.ui.Button):
        price = get_room_price(self.bot, interaction.user, "賭博VC", 12)
        await process_room_extension(self.bot, interaction, "賭博VC", 12, price)

    @discord.ui.button(label="キャンセル", style=discord.ButtonStyle.secondary, emoji="✖")
    async def cancel(self, interaction: discord.Interaction, button: discord.ui.Button):
        await interaction.response.edit_message(content="キャンセルしました。", view=None)


async def process_room_extension(bot, interaction: discord.Interaction, room_type: str, duration: int, price: int):
    await interaction.response.defer(ephemeral=True)
    channel_id = interaction.channel_id
    room_data = await database.get_room(channel_id, interaction.guild_id)
    if not room_data:
        return await interaction.edit_original_response(content="この部屋のデータが見つかりません。", view=None)
        
    if interaction.user.id != room_data["owner_id"] and not interaction.user.guild_permissions.administrator:
        return await interaction.edit_original_response(content="延長は作成者または管理者のみ可能です。", view=None)
        
    if room_type == "高級宿":
        price = get_room_price(bot, interaction.user, room_type, duration)
    elif room_type == "宿" and is_free_inn_member(bot, interaction.user):
        price = 0

    currency_name = get_setting(bot, "CURRENCY_NAME") or "コイン"
    if await database.get_balance(interaction.guild.id, interaction.user.id) < price:
        return await interaction.edit_original_response(content=f"残高が不足しています！(必要: {price} {currency_name})", view=None)
        
    if price == 0 or await database.remove_balance(interaction.guild.id, interaction.user.id, price):
        new_expire = room_data["expire_at"] + datetime.timedelta(hours=duration)
        await database.extend_room(channel_id, new_expire)
        embed = discord.Embed(
            title="⏱️ 部屋の延長",
            description=f"**{price} {currency_name}** を支払い、部屋の時間を **{duration}時間** 延長しました！\n新しい終了予定時刻: <t:{int(new_expire.replace(tzinfo=JST).timestamp())}:F>",
            color=discord.Color.green()
        )
        await interaction.edit_original_response(content="✅ 延長手続きが完了しました！", view=None)
        await interaction.channel.send(embed=embed)

        # 通貨ログ送信
        if price > 0:
            embed_log = discord.Embed(
                title="⏱️ 部屋延長 (支払)",
                description="部屋の利用期限が延長されました。",
                color=discord.Color.orange(),
                timestamp=discord.utils.utcnow()
            )
            embed_log.add_field(name="支払者", value=f"{interaction.user.mention} ({interaction.user.id})", inline=True)
            embed_log.add_field(name="支払額", value=f"{price:,} {currency_name}", inline=True)
            embed_log.add_field(name="部屋の種類", value=f"{room_type}", inline=True)
            embed_log.add_field(name="延長時間", value=f"{duration}時間", inline=True)
            embed_log.add_field(name="対象チャンネル", value=f"{interaction.channel.mention} (ID: {channel_id})", inline=False)
            await send_log(bot, interaction.guild, "currency", embed_log)


async def handle_extend(bot, interaction: discord.Interaction):
    channel_id = interaction.channel_id
    room_data = await database.get_room(channel_id, interaction.guild_id)
    if not room_data:
        await interaction.response.send_message("この部屋のデータが見つかりません。", ephemeral=True)
        return
    if interaction.user.id != room_data["owner_id"] and not interaction.user.guild_permissions.administrator:
        await interaction.response.send_message("延長は作成者または管理者のみ可能です。", ephemeral=True)
        return
        
    room_type = room_data["room_type"]
    is_free_inn = room_type == "宿" and is_free_inn_member(bot, interaction.user)
    
    if room_type == "宿":
        view = ExtendInnSelectView(bot, is_free_inn)
        msg = "「一般宿」の延長期間を選択してください。"
        if is_free_inn:
            msg += "\nあなたは対象ロールのため **無料** で延長可能です。"
        await interaction.response.send_message(msg, view=view, ephemeral=True)
    elif room_type == "高級宿":
        if not (has_admin_role(bot, interaction.user) or is_main_or_sub_member(bot, interaction.user) or is_new_member(bot, interaction.user) or is_downgrade_member(bot, interaction.user)):
            await interaction.response.send_message("ロールがありません。", ephemeral=True)
            return
        view = ExtendLuxuryInnSelectView(bot, interaction.user)
        await interaction.response.send_message("「高級宿」の延長期間を選択してください。", view=view, ephemeral=True)
    elif room_type == "カスタムVC":
        price = get_room_price(bot, interaction.user, "カスタムVC", 24)
        await process_room_extension(bot, interaction, "カスタムVC", 24, price)
    elif room_type == "ゲームVC":
        view = ExtendGameVCSelectView(bot)
        await interaction.response.send_message("「ゲームVC」の延長期間を選択してください。", view=view, ephemeral=True)
    elif room_type == "賭博VC":
        view = ExtendGambleVCSelectView(bot)
        await interaction.response.send_message("「賭博VC」の延長期間を選択してください。", view=view, ephemeral=True)


async def handle_delete(interaction: discord.Interaction):
    room_data = await database.get_room(interaction.channel_id, interaction.guild_id)
    if room_data and interaction.user.id != room_data["owner_id"] and not interaction.user.guild_permissions.administrator:
        await interaction.response.send_message("削除は作成者または管理者のみ可能です。", ephemeral=True)
        return
    await interaction.response.send_message("部屋を削除します...")
    await asyncio.sleep(2)
    try:
        await interaction.channel.delete()
    except discord.NotFound:
        pass
    if room_data:
        await database.remove_room(interaction.channel_id)


async def check_room_owner(interaction: discord.Interaction) -> bool:
    room_data = await database.get_room(interaction.channel_id, interaction.guild_id)
    if room_data and interaction.user.id != room_data["owner_id"] and not interaction.user.guild_permissions.administrator:
        await interaction.response.send_message("作成者または管理者のみ可能です。", ephemeral=True)
        return False
    return True


DEFAULT_INN_EXTRA_MEMBER_PRICE = 1000


def is_inn_extra_member_enabled(bot, guild_id: int = None) -> bool:
    val = get_setting(bot, "ENABLE_INN_EXTRA_MEMBER", guild_id)
    return str(val).lower() == "true" or val is True


def get_inn_extra_member_price(bot, guild_id: int = None) -> int:
    val = get_setting(bot, "INN_EXTRA_MEMBER_PRICE", guild_id)
    if val is None or val == "":
        return DEFAULT_INN_EXTRA_MEMBER_PRICE
    try:
        return max(0, int(val))
    except (ValueError, TypeError):
        return DEFAULT_INN_EXTRA_MEMBER_PRICE


class ConfirmInnAddMemberView(discord.ui.View):
    def __init__(self, bot, guild_id: int, channel: discord.VoiceChannel, current_limit: int, price: int):
        super().__init__(timeout=60)
        self.bot = bot
        self.guild_id = guild_id
        self.channel = channel
        self.current_limit = current_limit
        self.price = price

    @discord.ui.button(label="支払って1人追加する", style=discord.ButtonStyle.success, emoji="➕")
    async def confirm_btn(self, interaction: discord.Interaction, button: discord.ui.Button):
        await interaction.response.defer(ephemeral=True)
        guild_id = interaction.guild_id
        if not is_inn_extra_member_enabled(self.bot, guild_id):
            return await interaction.edit_original_response(content="現在、一般宿の人数追加機能はオフになっています。", view=None)

        room_data = await database.get_room(self.channel.id, guild_id)
        if not room_data or room_data.get("room_type") != "宿":
            return await interaction.edit_original_response(content="一般宿のデータが見つかりません。", view=None)

        if interaction.user.id != room_data["owner_id"] and not interaction.user.guild_permissions.administrator:
            return await interaction.edit_original_response(content="人数追加は作成者または管理者のみ可能です。", view=None)

        current_limit = getattr(self.channel, "user_limit", 0) or 0
        if current_limit == 0:
            return await interaction.edit_original_response(content="この部屋はすでに人数無制限です。", view=None)
        if current_limit >= 99:
            return await interaction.edit_original_response(content="Discordの上限（99人）に達しているため、これ以上増やせません。", view=None)

        # ロールに関わらず一律の価格を適用（無料対象ロールも課金）
        price = get_inn_extra_member_price(self.bot, guild_id)
        currency_name = get_setting(self.bot, "CURRENCY_NAME", guild_id) or "コイン"

        if price > 0 and await database.get_balance(interaction.guild.id, interaction.user.id) < price:
            return await interaction.edit_original_response(content=f"残高が不足しています！(必要: {price:,} {currency_name})", view=None)

        paid = price == 0 or await database.remove_balance(interaction.guild.id, interaction.user.id, price)
        if not paid:
            return await interaction.edit_original_response(content=f"残高が不足しています！(必要: {price:,} {currency_name})", view=None)

        new_limit = current_limit + 1
        try:
            await self.channel.edit(user_limit=new_limit)
        except Exception as e:
            if price > 0:
                await database.add_balance(interaction.guild.id, interaction.user.id, price)
            print(f"[ERROR] 一般宿の人数追加: {e}")
            return await interaction.edit_original_response(content="人数制限を変更できませんでした（料金は返金しました）。Botの権限を確認してください。", view=None)

        await interaction.edit_original_response(content=f"✅ 人数制限を **{current_limit}人 → {new_limit}人** に変更しました！", view=None)
        embed = discord.Embed(
            title="➕ 人数追加",
            description=f"{interaction.user.mention} が **{price:,} {currency_name}** を支払い、部屋の人数制限を **{current_limit}人 → {new_limit}人** に変更しました！",
            color=discord.Color.green()
        )
        await self.channel.send(embed=embed)

        if price > 0:
            embed_log = discord.Embed(
                title="➕ 一般宿 人数追加 (支払)",
                description="一般宿の人数制限が追加されました。",
                color=discord.Color.orange(),
                timestamp=discord.utils.utcnow()
            )
            embed_log.add_field(name="支払者", value=f"{interaction.user.mention} ({interaction.user.id})", inline=True)
            embed_log.add_field(name="支払額", value=f"{price:,} {currency_name}", inline=True)
            embed_log.add_field(name="人数変更", value=f"{current_limit}人 → {new_limit}人", inline=True)
            embed_log.add_field(name="対象チャンネル", value=f"{self.channel.mention} (ID: {self.channel.id})", inline=False)
            await send_log(self.bot, interaction.guild, "currency", embed_log)

    @discord.ui.button(label="キャンセル", style=discord.ButtonStyle.secondary, emoji="✖")
    async def cancel_btn(self, interaction: discord.Interaction, button: discord.ui.Button):
        await interaction.response.edit_message(content="キャンセルしました。", view=None)


async def handle_inn_add_member(bot, interaction: discord.Interaction):
    guild_id = interaction.guild_id
    if not is_inn_extra_member_enabled(bot, guild_id):
        return await interaction.response.send_message("現在、一般宿の人数追加機能はオフになっています。", ephemeral=True)

    room_data = await database.get_room(interaction.channel_id, guild_id)
    if not room_data:
        return await interaction.response.send_message("この部屋のデータが見つかりません。", ephemeral=True)
    if room_data.get("room_type") != "宿":
        return await interaction.response.send_message("この機能は一般宿専用です。", ephemeral=True)
    if interaction.user.id != room_data["owner_id"] and not interaction.user.guild_permissions.administrator:
        return await interaction.response.send_message("人数追加は作成者または管理者のみ可能です。", ephemeral=True)

    current_limit = getattr(interaction.channel, "user_limit", 0) or 0
    if current_limit == 0:
        return await interaction.response.send_message("この部屋はすでに人数無制限です。", ephemeral=True)
    if current_limit >= 99:
        return await interaction.response.send_message("Discordの上限（99人）に達しているため、これ以上増やせません。", ephemeral=True)

    price = get_inn_extra_member_price(bot, guild_id)
    currency_name = get_setting(bot, "CURRENCY_NAME", guild_id) or "コイン"
    view = ConfirmInnAddMemberView(bot, guild_id, interaction.channel, current_limit, price)
    await interaction.response.send_message(
        f"一般宿の人数を **1人追加** しますか？（{current_limit}人 → {current_limit + 1}人）\n料金: **{price:,} {currency_name}**（ロールに関わらず一律）",
        view=view,
        ephemeral=True,
    )


class AccessManageView(discord.ui.View):
    def __init__(self, target_channel: discord.VoiceChannel):
        super().__init__(timeout=180)
        self.target_channel = target_channel
        self.selected_users = []
        
    @discord.ui.select(cls=discord.ui.UserSelect, placeholder="ユーザーを選択してください", min_values=1, max_values=10)
    async def select_users(self, interaction: discord.Interaction, select: discord.ui.UserSelect):
        self.selected_users = select.values
        await interaction.response.defer()

    @discord.ui.button(label="許可する", style=discord.ButtonStyle.success)
    async def allow_btn(self, interaction: discord.Interaction, button: discord.ui.Button):
        if not self.selected_users:
            return await interaction.response.send_message("ユーザーが選択されていません。", ephemeral=True)
        
        await interaction.response.defer(ephemeral=True)
        
        guild = interaction.guild
        jump_url = f"https://discord.com/channels/{guild.id}/{self.target_channel.id}"
        
        embed_dm = discord.Embed(
            title="📨 VCへの招待が届きました",
            description=(
                f"**{guild.name}** にて、{interaction.user.mention} さんから **{self.target_channel.name}** へ招待されました！\n\n"
                f"👉 [ここをタップしてチャンネルへ移動]({jump_url})"
            ),
            color=discord.Color.gold(),
            timestamp=discord.utils.utcnow()
        )
        if guild.icon:
            embed_dm.set_thumbnail(url=guild.icon.url)
        embed_dm.set_footer(text=guild.name)

        dm_view = discord.ui.View()
        dm_view.add_item(discord.ui.Button(label="チャンネルへ移動", style=discord.ButtonStyle.link, url=jump_url, emoji="🔗"))

        dm_failed_users = []
        allowed_count = 0

        for user in self.selected_users:
            if isinstance(user, discord.Member):
                await self.target_channel.set_permissions(user, view_channel=True, connect=True)
                allowed_count += 1
                try:
                    await user.send(embed=embed_dm, view=dm_view)
                except (discord.Forbidden, discord.HTTPException):
                    dm_failed_users.append(user.display_name)

        msg = f"✅ {allowed_count}名のアクセスを許可しました。"
        if dm_failed_users:
            msg += f"\n⚠️ 次のユーザーはDM受信が許可されていないため、招待DMを送信できませんでした: {', '.join(dm_failed_users)}"
        else:
            msg += "\n📨 選択したユーザーへ招待DMを送信しました！"

        await interaction.followup.send(msg, ephemeral=True)

    @discord.ui.button(label="拒否する", style=discord.ButtonStyle.danger)
    async def deny_btn(self, interaction: discord.Interaction, button: discord.ui.Button):
        if not self.selected_users:
            return await interaction.response.send_message("ユーザーが選択されていません。", ephemeral=True)
        for user in self.selected_users:
            if isinstance(user, discord.Member):
                await self.target_channel.set_permissions(user, view_channel=False, connect=False)
                if user in self.target_channel.members:
                    await user.move_to(None)
        await interaction.response.send_message("🚫 選択したユーザーのアクセスを拒否し、退出させました。", ephemeral=True)

    @discord.ui.button(label="キック (切断)", style=discord.ButtonStyle.secondary)
    async def kick_btn(self, interaction: discord.Interaction, button: discord.ui.Button):
        if not self.selected_users:
            return await interaction.response.send_message("ユーザーが選択されていません。", ephemeral=True)
        count = 0
        for user in self.selected_users:
            if isinstance(user, discord.Member) and user in self.target_channel.members:
                await user.move_to(None)
                count += 1
        await interaction.response.send_message(f"👞 {count}名のユーザーを切断しました。", ephemeral=True)
    
    @discord.ui.button(label="権限リセット", style=discord.ButtonStyle.secondary)
    async def reset_btn(self, interaction: discord.Interaction, button: discord.ui.Button):
        if not self.selected_users:
            return await interaction.response.send_message("ユーザーが選択されていません。", ephemeral=True)
        for user in self.selected_users:
            if isinstance(user, discord.Member):
                await self.target_channel.set_permissions(user, overwrite=None)
        await interaction.response.send_message("🔄 選択したユーザーの個別権限をリセットしました。", ephemeral=True)


class InnControlView(discord.ui.View):
    def __init__(self):
        super().__init__(timeout=None)
        
    @discord.ui.button(label="延長", style=discord.ButtonStyle.primary, emoji="⏱", custom_id="inn_extend_btn")
    async def extend_button(self, interaction, button):
        await handle_extend(interaction.client, interaction)
        
    @discord.ui.button(label="削除", style=discord.ButtonStyle.danger, emoji="🗑", custom_id="inn_delete_btn")
    async def delete_button(self, interaction, button):
        await handle_delete(interaction)
        
    @discord.ui.button(label="名前変更", style=discord.ButtonStyle.secondary, emoji="📝", custom_id="inn_rename_btn", row=1)
    async def rename_button(self, interaction, button):
        if not await check_room_owner(interaction): return
        await interaction.response.send_modal(RenameModal())

    @discord.ui.button(label="人数追加", style=discord.ButtonStyle.success, emoji="➕", custom_id="inn_add_member_btn", row=1)
    async def add_member_button(self, interaction, button):
        await handle_inn_add_member(interaction.client, interaction)


class RoomControlView(discord.ui.View):
    def __init__(self):
        super().__init__(timeout=None)
        
    @discord.ui.button(label="延長", style=discord.ButtonStyle.primary, custom_id="persistent_extend_btn")
    async def extend_button(self, interaction, button):
        await handle_extend(interaction.client, interaction)
        
    @discord.ui.button(label="削除", style=discord.ButtonStyle.danger, custom_id="persistent_delete_btn")
    async def delete_button(self, interaction, button):
        await handle_delete(interaction)
        
    @discord.ui.button(label="名前変更", style=discord.ButtonStyle.secondary, custom_id="persistent_rename_btn", row=1)
    async def rename_button(self, interaction, button):
        if not await check_room_owner(interaction): return
        await interaction.response.send_modal(RenameModal())
        
    @discord.ui.button(label="人数制限", style=discord.ButtonStyle.secondary, custom_id="persistent_limit_btn", row=1)
    async def limit_button(self, interaction, button):
        if not await check_room_owner(interaction): return
        await interaction.response.send_modal(LimitModal())

    @discord.ui.button(label="メンバー管理", style=discord.ButtonStyle.secondary, custom_id="persistent_manage_btn", emoji="👥", row=2)
    async def manage_button(self, interaction, button):
        if not await check_room_owner(interaction): return
        await interaction.response.send_message("管理するユーザーを選択し、操作を選んでください。", view=AccessManageView(interaction.channel), ephemeral=True)


class CustomRoomControlView(discord.ui.View):
    def __init__(self):
        super().__init__(timeout=None)
        
    @discord.ui.button(label="延長", style=discord.ButtonStyle.primary, custom_id="custom_extend_btn")
    async def extend_button(self, interaction, button):
        await handle_extend(interaction.client, interaction)
        
    @discord.ui.button(label="削除", style=discord.ButtonStyle.danger, custom_id="custom_delete_btn")
    async def delete_button(self, interaction, button):
        await handle_delete(interaction)
        
    @discord.ui.button(label="名前変更", style=discord.ButtonStyle.secondary, custom_id="custom_rename_btn", row=1)
    async def rename_button(self, interaction, button):
        if not await check_room_owner(interaction): return
        await interaction.response.send_modal(RenameModal())
        
    @discord.ui.button(label="人数制限", style=discord.ButtonStyle.secondary, custom_id="custom_limit_btn", row=1)
    async def limit_button(self, interaction, button):
        if not await check_room_owner(interaction): return
        await interaction.response.send_modal(LimitModal())

    @discord.ui.button(label="メンバー管理", style=discord.ButtonStyle.secondary, custom_id="custom_manage_btn", emoji="👥", row=2)
    async def manage_button(self, interaction, button):
        if not await check_room_owner(interaction): return
        await interaction.response.send_message("管理するユーザーを選択し、操作を選んでください。", view=AccessManageView(interaction.channel), ephemeral=True)


class VCInvitePanelView(discord.ui.View):
    def __init__(self):
        super().__init__(timeout=None)
        
    @discord.ui.button(label="招待・アクセス管理", style=discord.ButtonStyle.success, emoji="📨", custom_id="persistent_vc_invite_panel_btn")
    async def invite_button(self, interaction: discord.Interaction, button: discord.ui.Button):
        if not interaction.user.voice or not interaction.user.voice.channel:
            return await interaction.response.send_message("ボイスチャンネルに参加していません。", ephemeral=True)
        
        room_data = await database.get_room(interaction.user.voice.channel.id, interaction.guild_id)
        if not room_data or room_data["owner_id"] != interaction.user.id:
            if not interaction.user.guild_permissions.administrator:
                return await interaction.response.send_message("自分が作成した（所有している）部屋ではありません。", ephemeral=True)
                
        await interaction.response.send_message("アクセスを許可（またはキック・拒否）するユーザーを選択してください。", view=AccessManageView(interaction.user.voice.channel), ephemeral=True)


def _resolve_vc_room_config(bot, guild_id, room_data):
    if not room_data:
        return None
    trigger_id = room_data.get("trigger_channel_id")
    if trigger_id:
        return getattr(bot, "auto_vc_configs", {}).get(trigger_id)
    room_type = room_data.get("room_type")
    if room_type:
        from .size_panel import ROOM_TYPE_TO_SIZE_KEY, get_vc_size_rule
        size_key = ROOM_TYPE_TO_SIZE_KEY.get(room_type)
        if size_key:
            return get_vc_size_rule(bot, guild_id, size_key)
    return None


class VCRenamePanelView(discord.ui.View):
    def __init__(self):
        super().__init__(timeout=None)
        
    @discord.ui.button(label="VC名を変更", style=discord.ButtonStyle.primary, emoji="📝", custom_id="persistent_vc_rename_panel_btn")
    async def rename_button(self, interaction: discord.Interaction, button: discord.ui.Button):
        if not interaction.user.voice or not interaction.user.voice.channel:
            return await interaction.response.send_message("ボイスチャンネルに参加していません。", ephemeral=True)
        
        room_data = await database.get_room(interaction.user.voice.channel.id, interaction.guild_id)
        if not room_data or room_data["owner_id"] != interaction.user.id:
            if not interaction.user.guild_permissions.administrator:
                return await interaction.response.send_message("自分が作成した（所有している）部屋ではありません。", ephemeral=True)
        
        cfg = _resolve_vc_room_config(interaction.client, interaction.guild_id, room_data)
        if cfg and not cfg.get("allow_rename", True):
            return await interaction.response.send_message("❌ この部屋は名前変更が禁止されています。", ephemeral=True)
        
        await interaction.response.send_modal(RenameModal(interaction.user.voice.channel))

    @discord.ui.button(label="人数制限を変更", style=discord.ButtonStyle.secondary, emoji="👥", custom_id="persistent_vc_limit_panel_btn")
    async def limit_button(self, interaction: discord.Interaction, button: discord.ui.Button):
        if not interaction.user.voice or not interaction.user.voice.channel:
            return await interaction.response.send_message("ボイスチャンネルに参加していません。", ephemeral=True)
        
        room_data = await database.get_room(interaction.user.voice.channel.id, interaction.guild_id)
        if not room_data or room_data["owner_id"] != interaction.user.id:
            if not interaction.user.guild_permissions.administrator:
                return await interaction.response.send_message("自分が作成した（所有している）部屋ではありません。", ephemeral=True)
        
        if room_data and room_data.get("room_type") == "宿" and is_inn_extra_member_enabled(interaction.client, interaction.guild_id):
            return await interaction.response.send_message("一般宿の人数追加は、部屋内のパネルの「人数追加」ボタンから行ってください。", ephemeral=True)

        cfg = _resolve_vc_room_config(interaction.client, interaction.guild_id, room_data)
        if cfg and not cfg.get("allow_limit_change", True):
            return await interaction.response.send_message("❌ この部屋は人数制限の変更が禁止されています。", ephemeral=True)
        
        await interaction.response.send_modal(LimitModal(interaction.user.voice.channel))
