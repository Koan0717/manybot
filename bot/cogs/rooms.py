import discord
from discord.ext import commands, tasks
import datetime
import asyncio
import database
from helpers import (
    JST, get_setting, is_free_inn_member, is_main_or_sub_member,
    get_circled_number, circled_to_int, send_log,
    has_admin_role, is_new_member, is_downgrade_member, get_role_by_setting,
    PENDING_MEMBER_ROLE_NAME, get_room_price, get_main_sub_member_roles,
    get_new_member_roles, get_downgrade_roles
)

# --- 画面共有 ---
# ダッシュボード「VCルーム設定」の画面共有のON/OFF（未設定は許可）
_STREAM_SETTING_KEYS = {
    "宿": "ROOM_STREAM_INN",
    "高級宿": "ROOM_STREAM_LUXURY_INN",
    "ゲームVC": "ROOM_STREAM_GAME_VC",
    "賭博VC": "ROOM_STREAM_GAMBLE_VC",
    "カスタムVC": "ROOM_STREAM_CUSTOM_VC",
}


def is_room_stream_allowed(bot, guild_id: int, room_type: str) -> bool:
    key = _STREAM_SETTING_KEYS.get(room_type)
    if not key:
        return True
    return get_setting(bot, key, guild_id) not in (False, "false")


def stream_status_text(allowed: bool) -> str:
    """部屋のパネルに出す画面共有の状態"""
    return "🖥️ 画面共有: **できます**" if allowed else "🚫 画面共有: **できません**"


class LegacyStreamButtonsView(discord.ui.View):
    """
    以前のパネルにあった「画面共有を許可／禁止」ボタン。画面共有はダッシュボードの設定で決まるようになったので、
    すでに送られたパネルのボタンが押されたら、その部屋の今の状態を案内する（押しても変更はしない）。
    """

    def __init__(self):
        super().__init__(timeout=None)
        for custom_id in ("inn_stream_allow_btn", "inn_stream_deny_btn", "persistent_stream_allow_btn", "persistent_stream_deny_btn"):
            button = discord.ui.Button(label="画面共有", custom_id=custom_id)
            button.callback = self._explain
            self.add_item(button)

    async def _explain(self, interaction: discord.Interaction):
        channel = interaction.channel
        allowed = True
        try:
            allowed = channel.overwrites_for(channel.guild.default_role).stream is not False
        except Exception:
            pass
        await interaction.response.send_message(
            f"画面共有の許可・禁止は、ダッシュボードの設定で決まるようになりました。\n{stream_status_text(allowed)}",
            ephemeral=True,
        )


# --- モーダル ---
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

# --- 時間制限ボタン適用ヘルパー ---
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
        # ゲームVCは 6時間/12時間 の2択（DISABLE_6H_GAMEVCが短い方=6時間、DISABLE_12H_GAMEVCが長い方=12時間の非表示設定）
        disable_12h = get_setting(bot, "DISABLE_6H_GAMEVC", guild_id)
        disable_24h = get_setting(bot, "DISABLE_12H_GAMEVC", guild_id)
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

# --- 延長選択View ---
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
        p6 = get_room_price(self.bot, self.member, "ゲームVC", 6)
        p12 = get_room_price(self.bot, self.member, "ゲームVC", 12)
        currency_name = get_setting(self.bot, "CURRENCY_NAME") or "コイン"
        self.six.label = f"6時間 ({p6:,} {currency_name})"
        self.twelve.label = f"12時間 ({p12:,} {currency_name})"
        apply_duration_restrictions(self, self.bot, "ゲームVC", self.member)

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

# --- 延長・削除処理 ---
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

# --- 共通ユーティリティ ---
async def check_room_owner(interaction: discord.Interaction) -> bool:
    room_data = await database.get_room(interaction.channel_id, interaction.guild_id)
    if room_data and interaction.user.id != room_data["owner_id"] and not interaction.user.guild_permissions.administrator:
        await interaction.response.send_message("作成者または管理者のみ可能です。", ephemeral=True)
        return False
    return True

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

# --- コントロールパネルViews (永続的) ---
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
        
        if room_data and room_data.get("trigger_channel_id"):
            cfg = interaction.client.auto_vc_configs.get(room_data["trigger_channel_id"])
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
        
        if room_data and room_data.get("trigger_channel_id"):
            cfg = interaction.client.auto_vc_configs.get(room_data["trigger_channel_id"])
            if cfg and not cfg.get("allow_limit_change", True):
                return await interaction.response.send_message("❌ この部屋は人数制限の変更が禁止されています。", ephemeral=True)
        
        await interaction.response.send_modal(LimitModal(interaction.user.voice.channel))

# --- 購入用Views & Modals ---
async def panel_denial_reason(bot, guild, member, panel_id: str):
    """パネルを使えない理由（使えるなら None）。ボタンを押した人に理由を伝えるため"""
    # --- 評価落ちロールによるアクセス制御 ---
    # ROOM_ACCESS_LOW_EVAL_{panel_id} が False のとき、評価落ちロール保持者は弾く
    setting_key = f"ROOM_ACCESS_LOW_EVAL_{panel_id}"
    allow_low_eval = get_setting(bot, setting_key, guild.id)
    # 設定が明示的に False になっている場合のみ制限（未設定 or True なら許可）
    if allow_low_eval is False:
        downgrade_role_id = get_setting(bot, "DOWNGRADE_ROLE_ID", guild.id)
        if downgrade_role_id:
            try:
                downgrade_role_id = int(downgrade_role_id)
                member_role_ids = [r.id for r in member.roles]
                if downgrade_role_id in member_role_ids:
                    return "評価落ちロールを持っているため"
            except (ValueError, TypeError):
                pass

    # --- 違反者ロールによるアクセス制御 ---
    # ROOM_ACCESS_VIOLATOR_{panel_id} が False のとき、違反者ロール保持者は弾く
    violator_setting_key = f"ROOM_ACCESS_VIOLATOR_{panel_id}"
    allow_violator = get_setting(bot, violator_setting_key, guild.id)
    if allow_violator is False:
        from helpers import get_violator_role_ids
        violator_role_ids = get_violator_role_ids(bot, guild.id)
        if violator_role_ids:
            member_role_ids = [r.id for r in member.roles]
            if any(rid in member_role_ids for rid in violator_role_ids):
                return "違反者ロールを持っているため"

    # --- 本準メン専用の宿パネル(main_inn)が設置されている場合、一般宿パネル系は本準メン利用不可 ---
    if panel_id in ["inn", "inn_combined", "inn_temp"] and is_main_or_sub_member(bot, member):
        try:
            if await database.has_panel_type(guild.id, "main_inn"):
                return "本・準メンバーは専用の宿パネルを使うため"
        except Exception:
            pass

    # --- 本準メン専用の高級宿パネル(main_luxury_inn)が設置されている場合、一般高級宿パネル系は本準メン利用不可 ---
    if panel_id in ["luxury_inn", "luxury_inn_single", "inn_combined"] and is_main_or_sub_member(bot, member):
        try:
            if await database.has_panel_type(guild.id, "main_luxury_inn"):
                return "本・準メンバーは専用の高級宿パネルを使うため"
        except Exception:
            pass

    # --- 既存のパネル別設定チェック ---
    configs = get_setting(bot, "ROOM_PANEL_CONFIGS", guild.id)
    if not configs or not isinstance(configs, dict) or panel_id not in configs:
        return None  # 設定がなければ全員許可
    
    config = configs[panel_id]
    allow_temp = config.get("allowTemp", True)
    allow_main_sub = config.get("allowMainSub", True)
    
    # 仮メン判定
    if is_new_member(bot, member):
        if not allow_temp: return "このパネルは仮メンバーが使えない設定のため"
        
    # 本・準メン判定
    if is_main_or_sub_member(bot, member):
        if not allow_main_sub: return "このパネルは本・準メンバーが使えない設定のため"

    return None



async def check_panel_permission(bot, guild, member, panel_id: str) -> bool:
    return await panel_denial_reason(bot, guild, member, panel_id) is None


async def resolve_room_channel(bot, channel_id: int):
    """部屋チャンネルの実体を取得する。

    戻り値: (channel, deleted)
      channel : 取得できたチャンネル (取得できなければ None)
      deleted : Discord上から確実に消えていると判断できる場合のみ True
    """
    ch = bot.get_channel(channel_id)
    if ch is not None:
        return ch, False
    try:
        ch = await bot.fetch_channel(channel_id)
        return ch, False
    except discord.NotFound:
        # チャンネルが存在しないことが確定
        return None, True
    except Exception as e:
        # 権限不足や一時的な通信エラー。存在有無が判断できないので削除はしない
        print(f"[Rooms] channel fetch error ({channel_id}): {e}")
        return None, False


async def find_existing_room(bot, guild: discord.Guild, owner_id: int, room_types: list):
    """このギルドで実際に有効な部屋があるか調べる。

    戻り値: (exists, channel)
      exists  : 有効な部屋が存在する場合 True
      channel : その部屋のチャンネル (取得できなかった場合は None)

    DBに残っているだけの下記レコードは「部屋あり」と判定せず、その場で整理する。
      * チャンネルが既に削除済みのレコード
      * 他ギルドの部屋のレコード (DBを複数ギルドで共有している場合)
      * 有効期限切れのまま消し忘れているレコード
    """
    try:
        rows = await database.get_owned_rooms(owner_id, room_types, guild.id)
    except database.GuildDatabaseUnavailable:
        # DBが見えない状態で作成を許可すると、記録できない部屋が増えてしまう。
        # 呼び出し元でエラーとして扱わせる
        raise
    except Exception as e:
        print(f"[Rooms] get_owned_rooms error: {e}")
        return False, None

    now = database.get_now_naive()

    for row in rows:
        channel_id = row["channel_id"]
        row_guild_id = row.get("guild_id")
        channel, deleted = await resolve_room_channel(bot, channel_id)

        if deleted:
            # チャンネルが存在しないので古いレコードを削除して続行
            try:
                await database.remove_room(channel_id)
            except Exception as e:
                print(f"[Rooms] stale room cleanup error ({channel_id}): {e}")
            if hasattr(bot, "empty_custom_vcs"):
                bot.empty_custom_vcs.pop(channel_id, None)
            continue

        if channel is None:
            # 存在を確認できなかったレコード。
            # このギルドのものと確定している場合のみ安全側に倒して「部屋あり」とする
            if row_guild_id == guild.id:
                return True, None
            continue

        channel_guild_id = channel.guild.id if getattr(channel, "guild", None) else None

        # guild_id が未設定の古いレコードは、実チャンネルから判明したギルドIDを補完する
        if row_guild_id is None and channel_guild_id:
            try:
                await database.set_room_guild(channel_id, channel_guild_id)
            except Exception as e:
                print(f"[Rooms] set_room_guild error ({channel_id}): {e}")

        if channel_guild_id != guild.id:
            # 他ギルドの部屋なので、このギルドの重複判定には使わない
            continue

        expire_at = row.get("expire_at")
        if expire_at is not None:
            if expire_at.tzinfo:
                expire_at = expire_at.astimezone(JST).replace(tzinfo=None)
            if expire_at <= now:
                # 期限切れのまま残っている部屋は削除して新規作成を許可する
                try:
                    await channel.delete()
                except Exception as e:
                    print(f"[Rooms] expired room delete error ({channel_id}): {e}")
                try:
                    await database.remove_room(channel_id)
                except Exception as e:
                    print(f"[Rooms] expired room record delete error ({channel_id}): {e}")
                if hasattr(bot, "empty_custom_vcs"):
                    bot.empty_custom_vcs.pop(channel_id, None)
                continue

        return True, channel

    return False, None


async def process_room_purchase(bot, interaction: discord.Interaction, room_type: str, duration: int, panel_id: str = None, custom_name: str = None, override_price: int = None):
    owner_id = interaction.user.id
    if not hasattr(bot, 'processing_rooms'):
        bot.processing_rooms = set()
    if owner_id in bot.processing_rooms:
        # 既にdeferされている可能性もあるため、応答を試みる
        try:
            if not interaction.response.is_done():
                await interaction.response.send_message("現在処理中です。少しお待ちください。", ephemeral=True)
        except Exception:
            pass
        return
    bot.processing_rooms.add(owner_id)
    try:
        await _process_room_purchase_inner(bot, interaction, room_type, duration, panel_id, custom_name, override_price)
    finally:
        bot.processing_rooms.discard(owner_id)

async def _process_room_purchase_inner(bot, interaction: discord.Interaction, room_type: str, duration: int, panel_id: str = None, custom_name: str = None, override_price: int = None):
    await interaction.response.defer(ephemeral=True)
    owner_id = interaction.user.id

    guild_id = interaction.guild.id

    duplicate_checks = {
        "宿": (["宿", "高級宿"], "既に「宿」を持っています！(1人1つまで)"),
        "高級宿": (["宿", "高級宿"], "既に「宿」を持っています！(1人1つまで)"),
        "カスタムVC": (["カスタムVC"], "既に「カスタムVC」を持っています！"),
        "ゲームVC": (["ゲームVC"], "既に「ゲームVC」を持っています！(1人1つまで)"),
        "賭博VC": (["賭博VC"], "既に「賭博VC」を持っています！(1人1つまで)"),
    }
    if room_type in duplicate_checks:
        check_types, dup_message = duplicate_checks[room_type]
        try:
            exists, existing_channel = await find_existing_room(bot, interaction.guild, owner_id, check_types)
        except database.GuildDatabaseUnavailable:
            return await interaction.edit_original_response(
                content="❌ データベースに接続できないため、現在部屋を作成できません。運営にご連絡ください。"
            )
        if exists:
            if existing_channel is not None:
                dup_message = f"{dup_message}\n{existing_channel.mention}"
            return await interaction.edit_original_response(content=dup_message)
    
    if override_price is not None:
        price = override_price
    elif room_type == "高級宿":
        price = get_room_price(bot, interaction.user, room_type, duration)
    elif room_type == "宿" and duration == 0:
        if is_main_or_sub_member(bot, interaction.user) or has_admin_role(bot, interaction.user):
            price = 0
        else:
            return await interaction.edit_original_response(content="無制限宿を作成する権限がありません。")
    else:
        price = get_room_price(bot, interaction.user, room_type, duration)
    
    if room_type == "宿" and is_free_inn_member(bot, interaction.user):
        price = 0

    currency_name = get_setting(bot, "CURRENCY_NAME") or "コイン"
    if await database.get_balance(interaction.guild.id, owner_id) < price:
        return await interaction.edit_original_response(content="残高が不足しています。")
    
    if price == 0 or await database.remove_balance(interaction.guild.id, owner_id, price):
        try:
            if room_type == "高級宿":
                overwrites = {
                    interaction.guild.default_role: discord.PermissionOverwrite(view_channel=False, connect=False),
                    interaction.user: discord.PermissionOverwrite(view_channel=True, connect=True, manage_channels=True, move_members=True, manage_permissions=True)
                }
            else:
                overwrites = {
                    interaction.guild.default_role: discord.PermissionOverwrite(connect=True),
                    interaction.user: discord.PermissionOverwrite(manage_channels=True, move_members=True)
                }
                pending_role = get_role_by_setting(bot, interaction.guild, "PENDING_MEMBER_ROLE_ID", PENDING_MEMBER_ROLE_NAME)
                if pending_role:
                    overwrites[pending_role] = discord.PermissionOverwrite(view_channel=False, connect=False)

                if room_type == "宿":
                    # 本メン・準メンロールにテキスト書き込み権限を付与
                    main_sub_roles = get_main_sub_member_roles(bot, interaction.guild)
                    for r in main_sub_roles:
                        if r not in overwrites:
                            overwrites[r] = discord.PermissionOverwrite(send_messages=True)
                        else:
                            overwrites[r].send_messages = True

                    # 仮メンロールにテキスト書き込み権限を付与
                    new_member_roles = get_new_member_roles(bot, interaction.guild)
                    for r in new_member_roles:
                        if r not in overwrites:
                            overwrites[r] = discord.PermissionOverwrite(send_messages=True)
                        else:
                            overwrites[r].send_messages = True

                    # 評価落ちロールのテキスト書き込み制御
                    allow_low_eval_text = get_setting(bot, "ROOM_ACCESS_LOW_EVAL_INN_TEXT", interaction.guild.id)
                    downgrade_roles = get_downgrade_roles(bot, interaction.guild)
                    for r in downgrade_roles:
                        if allow_low_eval_text is False:
                            if r not in overwrites:
                                overwrites[r] = discord.PermissionOverwrite(send_messages=False)
                            else:
                                overwrites[r].send_messages = False
                        elif allow_low_eval_text is True:
                            if r not in overwrites:
                                overwrites[r] = discord.PermissionOverwrite(send_messages=True)
                            else:
                                overwrites[r].send_messages = True
            target_category = interaction.channel.category
            if panel_id:
                configs = get_setting(bot, "ROOM_PANEL_CONFIGS", interaction.guild.id)
                if configs and isinstance(configs, dict) and panel_id in configs:
                    cat_id = configs[panel_id].get("categoryId")
                    if cat_id:
                        try:
                            cat = interaction.guild.get_channel(int(cat_id))
                            if cat: target_category = cat
                        except (ValueError, TypeError):
                            pass
            # 画面共有（ダッシュボードの設定）。@everyone に許可/禁止を付ける（作成者も含めて全員に効く）
            stream_allowed = is_room_stream_allowed(bot, interaction.guild.id, room_type)
            overwrites[interaction.guild.default_role].stream = stream_allowed

            channel_name = custom_name if custom_name else f"{room_type}-{interaction.user.display_name}"
            channel = await interaction.guild.create_voice_channel(name=channel_name, category=target_category, overwrites=overwrites, user_limit=(2 if room_type=="宿" else 0))
            
            # 評価落ちロールの表示制御
            # room_type -> panel_key マッピング
            _ROOM_TYPE_TO_KEY = {
                "宿": "inn",
                "高級宿": "luxury_inn",
                "賭博VC": "gambling_vc",
                "ゲームVC": "game_vc",
                "カスタムVC": "custom_vc",
            }
            panel_key = _ROOM_TYPE_TO_KEY.get(room_type)
            if panel_key:
                allow_low_eval = get_setting(bot, f"ROOM_ACCESS_LOW_EVAL_{panel_key}", interaction.guild.id)
                if allow_low_eval is False:
                    downgrade_role_id = get_setting(bot, "DOWNGRADE_ROLE_ID", interaction.guild.id)
                    if downgrade_role_id:
                        try:
                            downgrade_role = interaction.guild.get_role(int(downgrade_role_id))
                            if downgrade_role:
                                await channel.set_permissions(downgrade_role, view_channel=False, connect=False)
                        except Exception as e:
                            print(f"[RoomAccess] 評価落ちロールのパーミッション設定に失敗: {e}")

                # 違反者ロールの表示制御
                allow_violator = get_setting(bot, f"ROOM_ACCESS_VIOLATOR_{panel_key}", interaction.guild.id)
                if allow_violator is False:
                    from helpers import get_violator_role_ids
                    violator_role_ids = get_violator_role_ids(bot, interaction.guild.id)
                    for rid in violator_role_ids:
                        try:
                            violator_role = interaction.guild.get_role(rid)
                            if violator_role:
                                await channel.set_permissions(violator_role, view_channel=False, connect=False)
                        except Exception as e:
                            print(f"[RoomAccess] 違反者ロールのパーミッション設定に失敗: {e}")

            if duration == 0:
                expire_at = database.get_now_naive() + datetime.timedelta(days=36500) # 無制限
            else:
                expire_at = database.get_now_naive() + datetime.timedelta(hours=duration)
                
            await database.add_room(channel.id, owner_id, room_type, expire_at, guild_id=guild_id)
            await interaction.edit_original_response(content=f"✅ {channel.mention} を作成しました！", view=None)
            
            view = CustomRoomControlView() if room_type=="カスタムVC" else (RoomControlView() if room_type=="高級宿" else InnControlView())
            
            expire_str = "無制限" if duration == 0 else f"<t:{int(expire_at.replace(tzinfo=JST).timestamp())}:F>"
            embed = discord.Embed(title=f"🏠 {room_type}", description=f"作成者: {interaction.user.mention}\n利用期間: {f'{duration}時間' if duration > 0 else '無制限'}\n終了予定: {expire_str}\n{stream_status_text(stream_allowed)}", color=discord.Color.blue())
            await channel.send(content=f"{interaction.user.mention}", embed=embed, view=view)
            
            if interaction.user.voice and interaction.user.voice.channel:
                try:
                    await interaction.user.move_to(channel)
                except Exception:
                    pass

            # 通貨ログ送信
            if price > 0:
                embed_log = discord.Embed(
                    title="🏠 部屋購入 (支払)",
                    description="新しい部屋が購入されました。",
                    color=discord.Color.blue(),
                    timestamp=discord.utils.utcnow()
                )
                embed_log.add_field(name="購入者", value=f"{interaction.user.mention} ({interaction.user.id})", inline=True)
                embed_log.add_field(name="支払額", value=f"{price:,} {currency_name}", inline=True)
                embed_log.add_field(name="部屋の種類", value=f"{room_type}", inline=True)
                embed_log.add_field(name="利用期間", value=f"{duration}時間" if duration > 0 else "無期限", inline=True)
                embed_log.add_field(name="作成チャンネル", value=f"{channel.mention} (ID: {channel.id})", inline=False)
                await send_log(bot, interaction.guild, "currency", embed_log)
        except Exception as e:
            if price > 0:
                await database.add_balance(interaction.guild.id, owner_id, price)
                # 返金ログ送信
                embed_log = discord.Embed(
                    title="↩️ 部屋購入エラー (返金)",
                    description="部屋の作成中にエラーが発生したため、支払われた金額が返金されました。",
                    color=discord.Color.red(),
                    timestamp=discord.utils.utcnow()
                )
                embed_log.add_field(name="返金先", value=f"{interaction.user.mention} ({interaction.user.id})", inline=True)
                embed_log.add_field(name="返金額", value=f"{price:,} {currency_name}", inline=True)
                embed_log.add_field(name="エラー内容", value=str(e), inline=False)
                await send_log(bot, interaction.guild, "currency", embed_log)
            msg = f"エラー: {e}"
            # よくある原因は分かる言葉で伝える
            if "Maximum number of channels in category" in str(e) or "50035" in str(e) and "category" in str(e).lower():
                msg = "❌ 作成先カテゴリのチャンネル数が上限（50個）に達しているため作成できません。運営にご連絡ください。"
            elif isinstance(e, discord.Forbidden):
                msg = "❌ Botに作成先カテゴリでチャンネルを作る権限がないため作成できません。運営にご連絡ください。"
            if price > 0:
                msg += "\n（支払った金額は返金しました）"
            await interaction.edit_original_response(content=msg)

class GameVCDurationSelectView(discord.ui.View):
    def __init__(self, bot, member=None):
        super().__init__(timeout=60)
        self.bot = bot
        self.member = member
        p6 = get_room_price(self.bot, self.member, "ゲームVC", 6)
        p12 = get_room_price(self.bot, self.member, "ゲームVC", 12)
        currency_name = get_setting(self.bot, "CURRENCY_NAME") or "コイン"
        self.six_hours.label = f"6時間 ({p6:,} {currency_name})"
        self.twelve_hours.label = f"12時間 ({p12:,} {currency_name})"
        apply_duration_restrictions(self, self.bot, "ゲームVC", self.member)
        guild_id = self.member.guild.id if self.member and hasattr(self.member, "guild") and self.member.guild else None
        if not get_setting(self.bot, "ENABLE_GAME_VC_HOURLY", guild_id):
            self.remove_item(self.hourly_create)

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

# --- 時間指定 (1時間単位) でのゲームVC作成 ---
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

# --- メッセージ設置用の購入ボタンパネル (永続的) ---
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

# --- Cogの定義 ---
class Rooms(commands.Cog):
    def __init__(self, bot):
        self.bot = bot
        self.check_expired_rooms.start()

    def cog_unload(self):
        self.check_expired_rooms.cancel()

    async def cog_load(self):
        # 永続ビューの登録
        self.bot.add_view(RoomView())
        self.bot.add_view(LuxuryRoomView())
        self.bot.add_view(InnCombinedView())
        self.bot.add_view(CustomRoomView())
        self.bot.add_view(InnControlView())
        self.bot.add_view(RoomControlView())
        self.bot.add_view(CustomRoomControlView())
        self.bot.add_view(LegacyStreamButtonsView())
        self.bot.add_view(VCRenamePanelView())
        self.bot.add_view(VCInvitePanelView())
        self.bot.add_view(MainInnPanelView())
        self.bot.add_view(MainLuxuryInnPanelView())
        self.bot.add_view(TempInnPanelView())
        self.bot.add_view(LuxuryInnPanelView())
        self.bot.add_view(GameRoomPanelView())
        self.bot.add_view(GambleRoomPanelView())
        
    @tasks.loop(minutes=1)
    async def check_expired_rooms(self):
        # 1. 有効期限切れの部屋を削除
        expired_channel_ids = await database.get_expired_rooms()
        for channel_id in expired_channel_ids:
            channel = self.bot.get_channel(channel_id)
            if channel:
                try:
                    await channel.delete()
                except Exception:
                    pass
            try:
                await database.remove_room(channel_id)
            except Exception:
                pass
            self.bot.empty_custom_vcs.pop(channel_id, None)
        
        # 2. 無人のカスタムVCをチェックして削除 (10分経過)
        now = datetime.datetime.now(JST)
        to_delete = []
        for channel_id, empty_since in list(self.bot.empty_custom_vcs.items()):
            if (now - empty_since).total_seconds() >= 600: # 10分 = 600秒
                to_delete.append(channel_id)
        
        for channel_id in to_delete:
            channel = self.bot.get_channel(channel_id)
            if channel:
                try:
                    await channel.delete()
                except Exception:
                    pass
            try:
                await database.remove_room(channel_id)
            except Exception:
                pass
            self.bot.empty_custom_vcs.pop(channel_id, None)

    @check_expired_rooms.before_loop
    async def before_check_expired_rooms(self):
        await self.bot.wait_until_ready()

    @commands.Cog.listener()
    async def on_guild_channel_delete(self, channel):
        room_data = await database.get_room(channel.id, channel.guild.id)
        if room_data:
            await database.remove_room(channel.id)
            self.bot.empty_custom_vcs.pop(channel.id, None)

    @commands.Cog.listener()
    async def on_voice_state_update(self, member, before, after):
        if member.bot:
            return
        user_id = member.id
        now_aware = datetime.datetime.now(JST)

        if after.channel is not None:
            if after.channel.id in self.bot.auto_vc_triggers:
                trigger_id = after.channel.id
                if not hasattr(self.bot, "creating_auto_vcs"):
                    self.bot.creating_auto_vcs = set()
                if member.id in self.bot.creating_auto_vcs:
                    return
                self.bot.creating_auto_vcs.add(member.id)

                # トリガーチャンネルごとに排他ロックを取得し、同時入室によるVC名の
                # 採番衝突・二重作成・他人のVCへの誤流用を防ぐ
                if not hasattr(self.bot, "auto_vc_locks"):
                    self.bot.auto_vc_locks = {}
                lock = self.bot.auto_vc_locks.setdefault(trigger_id, asyncio.Lock())

                try:
                    async with lock:
                        # ロック取得までの間に本人が既にVCから退出/移動している場合は何もしない
                        if not (member.voice and member.voice.channel and member.voice.channel.id == trigger_id):
                            return

                        pool = await database.get_pool(member.guild.id)
                        async with pool.acquire() as conn:
                            existing_room = await conn.fetchrow('SELECT channel_id FROM rooms WHERE owner_id = $1 AND room_type = $2 AND trigger_channel_id = $3', member.id, "一時部屋", trigger_id)

                        if existing_room:
                            existing_channel = self.bot.get_channel(existing_room["channel_id"])
                            if not existing_channel:
                                try:
                                    existing_channel = await self.bot.fetch_channel(existing_room["channel_id"])
                                except Exception:
                                    pass

                            if existing_channel:
                                await asyncio.sleep(0.3)
                                if member.voice and member.voice.channel and member.voice.channel.id == trigger_id:
                                    await member.move_to(existing_channel)
                                return
                            else:
                                await database.remove_room(existing_room["channel_id"])

                        guild = member.guild
                        category = after.channel.category

                        cfg = self.bot.auto_vc_configs.get(trigger_id)
                        if not cfg or not cfg.get("base_name"):
                            channel_name = f"🔊│{member.display_name}の部屋"
                        else:
                            # ベース名に {user} があれば既に名前が入るので、末尾にオーナー名を重ねて付けない
                            has_user_placeholder = "{user}" in cfg["base_name"]
                            base_name = cfg["base_name"].replace("{user}", member.display_name)
                            include_owner_name = cfg.get("include_owner_name", True) and not has_user_placeholder
                            use_numbering = cfg.get("use_numbering", False)

                            if include_owner_name:
                                channel_name = f"{base_name}│{member.display_name}"
                            else:
                                channel_name = base_name

                            if use_numbering:
                                # 既存の「このトリガー由来の一時部屋」の採番のみを対象にし、
                                # 同名の別チャンネル(他トリガー/手動作成)に影響されないようにする
                                existing_numbers = set()
                                if category:
                                    trigger_room_ids = set()
                                    try:
                                        async with pool.acquire() as conn:
                                            rows = await conn.fetch(
                                                'SELECT channel_id FROM rooms WHERE room_type = $1 AND trigger_channel_id = $2',
                                                "一時部屋", trigger_id
                                            )
                                        trigger_room_ids = {r["channel_id"] for r in rows}
                                    except Exception:
                                        pass
                                    prefix = channel_name + "ー"
                                    for ch in category.voice_channels:
                                        if ch.id in trigger_room_ids and ch.name.startswith(prefix):
                                            suffix = ch.name[len(prefix):]
                                            num = circled_to_int(suffix)
                                            if num is not None:
                                                existing_numbers.add(num)
                                next_num = 1
                                while next_num in existing_numbers:
                                    next_num += 1
                                circled_num = get_circled_number(next_num)
                                channel_name = f"{channel_name}ー{circled_num}"

                        # トリガーVCに人数制限があれば、作るVCも同じ人数にする（無ければ無制限のまま）
                        trigger_limit = after.channel.user_limit or 0
                        new_channel = await guild.create_voice_channel(
                            name=channel_name,
                            category=category,
                            user_limit=trigger_limit,
                            reason=f"Auto-VC for {member.display_name}"
                        )

                        now_naive = database.get_now_naive()
                        far_future = now_naive + datetime.timedelta(days=36500)
                        await database.add_room(new_channel.id, member.id, "一時部屋", far_future, trigger_channel_id=trigger_id, guild_id=member.guild.id)
                        print(f"[Auto-VC] Created room {new_channel.id} and registered in DB")

                    # --- ここからはロック外(他ユーザーの入室処理をブロックしない) ---
                    # 権限の適用
                    is_invite_only = cfg.get("is_invite_only", False) if cfg else False
                    invite_visible_role_ids = cfg.get("invite_visible_role_ids", []) if cfg else []
                    allowed_role_ids = cfg.get("allowed_role_ids", []) if cfg else []

                    # 画面共有（ダッシュボードのVCトリガー設定。未設定は許可）
                    allow_stream = cfg.get("allow_stream", True) is not False if cfg else True

                    # デフォルトで全員許可の前提で、制限がある場合のみ上書きする
                    if is_invite_only or allowed_role_ids:
                        overwrites = {
                            guild.default_role: discord.PermissionOverwrite(view_channel=False, connect=False, stream=allow_stream),
                            member: discord.PermissionOverwrite(view_channel=True, connect=True, speak=True)
                        }

                        if allowed_role_ids:
                            # 閲覧・接続を許可するロール
                            for rid in allowed_role_ids:
                                role = guild.get_role(rid)
                                if role:
                                    overwrites[role] = discord.PermissionOverwrite(view_channel=True, connect=True)
                        elif is_invite_only:
                            # 招待専用の場合、閲覧のみ許可するロール
                            for rid in invite_visible_role_ids:
                                role = guild.get_role(rid)
                                if role:
                                    # 元々の仕様（閲覧のみ許可）に合わせる（connect=True にするかは用途次第だが、ここでは以前の実装を踏襲）
                                    overwrites[role] = discord.PermissionOverwrite(view_channel=True, connect=True)
                        
                        await new_channel.edit(overwrites=overwrites)
                    else:
                        try:
                            everyone = new_channel.overwrites_for(guild.default_role)
                            everyone.stream = allow_stream
                            await new_channel.set_permissions(guild.default_role, overwrite=everyone)
                        except Exception as e:
                            print(f"[Auto-VC] Failed to apply stream permission: {e}")
                    
                    if member.voice and member.voice.channel and member.voice.channel.id == trigger_id:
                        try:
                            await member.move_to(new_channel)
                        except Exception:
                            pass

                    if not cfg or cfg.get("show_panel", True):
                        embed = discord.Embed(
                            title="⚙️ 部屋の設定",
                            description=f"このボタンから部屋の名前や人数制限を変更できます。\n{stream_status_text(allow_stream)}",
                            color=discord.Color.blue()
                        )
                        await new_channel.send(embed=embed, view=VCRenamePanelView())
                        
                    if is_invite_only:
                        embed_invite = discord.Embed(
                            title="📨 招待パネル",
                            description="この部屋は「招待専用」です。\n下のボタンから他のユーザーのアクセスを許可・管理できます。",
                            color=discord.Color.green()
                        )
                        await new_channel.send(embed=embed_invite, view=VCInvitePanelView())

                    # Move attempts are now done instantly above. We still keep a fallback just in case.
                    async def delayed_move():
                        for i in range(3):
                            await asyncio.sleep(0.5 if i == 0 else 1.0)
                            if member.voice and member.voice.channel and member.voice.channel.id == trigger_id:
                                try:
                                    await member.move_to(new_channel)
                                    break
                                except Exception:
                                    pass
                            else:
                                break
                    self.bot.loop.create_task(delayed_move())
                except Exception as e:
                    print(f"[Auto-VC] Error: {e}")
                finally:
                    if hasattr(self.bot, "creating_auto_vcs"):
                        self.bot.creating_auto_vcs.discard(member.id)

            self.bot.empty_custom_vcs.pop(after.channel.id, None)
        
        if before.channel is not None and (after.channel is None or before.channel != after.channel):
            humans = [m for m in before.channel.members if not m.bot]
            if len(humans) == 0:
                room_data = await database.get_room(before.channel.id, before.channel.guild.id)
                if room_data:
                    rtype = room_data.get("room_type")
                    if rtype == "高級宿":
                        # 高級宿は退出しても保持（タイマー切れで削除）
                        pass
                    elif rtype == "宿":
                        # 一般宿: 本メン・準メンオーナー、無料設定、無料対象者、または無制限宿なら無人時削除
                        guild = before.channel.guild
                        owner_id = room_data.get("owner_id")
                        owner_member = guild.get_member(owner_id) if guild else None
                        is_main_sub = owner_member is not None and is_main_or_sub_member(self.bot, owner_member)
                        is_free_setting = (
                            get_setting(self.bot, "ENABLE_FREE_INN_MAIN_SUB", guild.id if guild else None) or
                            get_setting(self.bot, "ENABLE_FREE_INN_MAIN_SUB")
                        )
                        is_free_member = owner_member is not None and is_free_inn_member(self.bot, owner_member)

                        expire_naive = room_data["expire_at"].replace(tzinfo=None) if room_data.get("expire_at") and room_data["expire_at"].tzinfo else room_data.get("expire_at")
                        is_unlimited = expire_naive and (expire_naive - database.get_now_naive()).total_seconds() > 365 * 24 * 3600

                        if is_main_sub or is_free_setting or is_free_member or is_unlimited:
                            try:
                                print(f"[Auto-VC] Deleting empty inn (owner={owner_id}, main_sub={is_main_sub}): {before.channel.name}")
                                await before.channel.delete()
                                await database.remove_room(before.channel.id)
                            except Exception as del_e:
                                print(f"[Auto-VC] Delete error: {del_e}")
                        else:
                            # 仮メン等の有料宿(12h/24h)はタイマー切れまで保持
                            pass
                    elif rtype in ["ゲームVC", "賭博VC"]:
                        pass # ゲームVC・賭博VCは退出しても保持
                    elif rtype == "カスタムVC":
                        self.bot.empty_custom_vcs[before.channel.id] = now_aware
                    else:
                        try:
                            print(f"[Auto-VC] Deleting empty room ({rtype}): {before.channel.name}")
                            await before.channel.delete()
                            await database.remove_room(before.channel.id)
                        except Exception as del_e:
                            print(f"[Auto-VC] Delete error: {del_e}")


async def setup(bot):
    await bot.add_cog(Rooms(bot))
