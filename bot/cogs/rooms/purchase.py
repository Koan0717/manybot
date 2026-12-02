"""部屋の購入手続き（使えるかの確認・利用時間の選択・作成）。"""
import discord
import datetime
import database
from helpers import (
    JST,
    get_setting,
    is_free_inn_member,
    is_main_or_sub_member,
    send_log,
    has_admin_role,
    is_new_member,
    get_role_by_setting,
    PENDING_MEMBER_ROLE_NAME,
    get_room_price,
    get_main_sub_member_roles,
    get_new_member_roles,
    get_downgrade_roles,
)

from .stream import is_room_stream_allowed, stream_status_text
from .control import CustomRoomControlView, InnControlView, RoomControlView, apply_duration_restrictions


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
