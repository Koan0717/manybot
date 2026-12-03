"""部屋パネルを使えるかの確認と、既にある部屋の確認（消えた・期限切れの部屋の記録の整理）。"""
import discord
import database
from helpers import JST, get_setting, is_main_or_sub_member, is_new_member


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
