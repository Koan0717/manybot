"""部屋（宿・高級宿・カスタムVC・ゲームVC・賭博VC）の購入と管理。

役割ごとにファイルを分けている。bot.py からは今までどおり "cogs.rooms" として読み込む。
ここから全部の名前を公開しているので、`from cogs.rooms import RoomView` のような使い方もそのままできる。
"""
import discord
from discord.ext import commands, tasks
import datetime
import asyncio
import database
from helpers import (
    JST,
    get_setting,
    is_free_inn_member,
    is_main_or_sub_member,
    get_circled_number,
    circled_to_int,
)

from .stream import (  # noqa: F401
    _STREAM_SETTING_KEYS,
    is_room_stream_allowed,
    stream_status_text,
    LegacyStreamButtonsView,
)
from .control import (  # noqa: F401
    RenameModal,
    LimitModal,
    apply_duration_restrictions,
    ExtendInnSelectView,
    ExtendLuxuryInnSelectView,
    ExtendGameVCSelectView,
    ExtendGambleVCSelectView,
    process_room_extension,
    handle_extend,
    handle_delete,
    check_room_owner,
    AccessManageView,
    InnControlView,
    RoomControlView,
    CustomRoomControlView,
    VCInvitePanelView,
    VCRenamePanelView,
)
from .access import (  # noqa: F401
    panel_denial_reason,
    check_panel_permission,
    resolve_room_channel,
    find_existing_room,
)
from .purchase import (  # noqa: F401
    process_room_purchase,
    _process_room_purchase_inner,
)
from .duration_views import (  # noqa: F401
    GameVCDurationSelectView,
    GambleVCDurationSelectView,
    GameVCHourlyModal,
    GameVCHourlyConfirmView,
    GameRoomPanelView,
    GambleRoomPanelView,
    InnDurationSelectView,
    LuxuryInnDurationSelectView,
    CustomRoomConfirmView,
)
from .panels import (  # noqa: F401
    RoomView,
    LuxuryRoomView,
    InnCombinedView,
    CustomRoomView,
    TempInnDurationSelectView,
    MainInnConfirmView,
    MainInnPanelView,
    TempInnPanelView,
    LuxuryInnPanelView,
    MainLuxuryInnPanelView,
)
from .size_panel import (  # noqa: F401
    SETTING_KEY as VC_SIZE_PANEL_SETTING_KEY,
    MAX_VC_PANEL_ITEMS,
    SIZE_KEYS as VC_SIZE_KEYS,
    SIZE_KEY_TO_ROOM_TYPE,
    ROOM_TYPE_TO_SIZE_KEY,
    EMPTY_SIZE_PANEL_TIMEOUT_SEC,
    DEFAULT_VC_SIZE_PANEL_CONFIG,
    item_room_type,
    room_type_to_item_id,
    get_vc_size_panel_config,
    get_vc_size_rule,
    format_size_button_label,
    build_vc_size_panel_embed,
    build_channel_name,
    resolve_target_category,
    build_channel_overwrites,
    handle_vc_size_create,
    VCPanelItemButton,
    VCSizePanelView,
)


class Rooms(commands.Cog):
    def __init__(self, bot):
        self.bot = bot
        self.check_expired_rooms.start()

    def cog_unload(self):
        self.check_expired_rooms.cancel()
        self.bot.remove_dynamic_items(VCPanelItemButton)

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
        self.bot.add_view(VCSizePanelView())
        self.bot.add_dynamic_items(VCPanelItemButton)
        
    @tasks.loop(minutes=1)
    async def check_expired_rooms(self):
        empty_size_vcs = getattr(self.bot, "empty_size_panel_vcs", None)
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
            if empty_size_vcs is not None:
                empty_size_vcs.pop(channel_id, None)
        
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

        # 3. 作成後に誰も入室していない人数別パネルVCを削除 (3分経過)
        if empty_size_vcs is not None:
            size_to_delete = []
            for channel_id, empty_since in list(empty_size_vcs.items()):
                if (now - empty_since).total_seconds() >= EMPTY_SIZE_PANEL_TIMEOUT_SEC:
                    size_to_delete.append(channel_id)

            for channel_id in size_to_delete:
                channel = self.bot.get_channel(channel_id)
                if channel and any(not m.bot for m in getattr(channel, "members", [])):
                    empty_size_vcs.pop(channel_id, None)
                    continue
                if channel:
                    try:
                        await channel.delete()
                    except Exception:
                        pass
                try:
                    await database.remove_room(channel_id)
                except Exception:
                    pass
                empty_size_vcs.pop(channel_id, None)
                from .size_panel import _forget_recent_channel
                _forget_recent_channel(self.bot, getattr(getattr(channel, "guild", None), "id", None), channel_id)

    @check_expired_rooms.before_loop
    async def before_check_expired_rooms(self):
        await self.bot.wait_until_ready()

    @commands.Cog.listener()
    async def on_guild_channel_delete(self, channel):
        room_data = await database.get_room(channel.id, channel.guild.id)
        if room_data:
            await database.remove_room(channel.id)
            self.bot.empty_custom_vcs.pop(channel.id, None)
            if hasattr(self.bot, "empty_size_panel_vcs"):
                self.bot.empty_size_panel_vcs.pop(channel.id, None)
            from .size_panel import _forget_recent_channel
            _forget_recent_channel(self.bot, getattr(getattr(channel, "guild", None), "id", None), channel.id)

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
            if hasattr(self.bot, "empty_size_panel_vcs"):
                self.bot.empty_size_panel_vcs.pop(after.channel.id, None)
        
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
                            if hasattr(self.bot, "empty_size_panel_vcs"):
                                self.bot.empty_size_panel_vcs.pop(before.channel.id, None)
                            from .size_panel import _forget_recent_channel
                            _forget_recent_channel(self.bot, getattr(getattr(before.channel, "guild", None), "id", None), before.channel.id)
                        except Exception as del_e:
                            print(f"[Auto-VC] Delete error: {del_e}")


async def setup(bot):
    await bot.add_cog(Rooms(bot))
