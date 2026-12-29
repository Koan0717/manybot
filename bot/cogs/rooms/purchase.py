"""部屋の購入手続き（料金の支払い・チャンネルの作成と権限・記録・返金）。

使えるかの確認は access.py、利用時間を選ぶ画面は duration_views.py にある。
"""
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
    get_role_by_setting,
    PENDING_MEMBER_ROLE_NAME,
    get_room_price,
    get_main_sub_member_roles,
    get_new_member_roles,
    get_downgrade_roles,
)

from .stream import is_room_stream_allowed, stream_status_text
from .control import CustomRoomControlView, InnControlView, RoomControlView, get_inn_extra_member_price, is_inn_extra_member_enabled
from .access import find_existing_room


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
            extra_info = ""
            if room_type == "宿" and is_inn_extra_member_enabled(bot, guild_id):
                extra_price = get_inn_extra_member_price(bot, guild_id)
                extra_info = f"\n定員: 基本2人（人数追加: 1人あたり **{extra_price:,} {currency_name}** / ロール一律）"
            embed = discord.Embed(title=f"🏠 {room_type}", description=f"作成者: {interaction.user.mention}\n利用期間: {f'{duration}時間' if duration > 0 else '無制限'}\n終了予定: {expire_str}\n{stream_status_text(stream_allowed)}{extra_info}", color=discord.Color.blue())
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
