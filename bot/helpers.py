import datetime
import inspect
import re
import discord
from discord.ext import commands
from discord import app_commands
import database
import os
import json

JST = datetime.timezone(datetime.timedelta(hours=9))

# --- Botアイコン(サーバーごとのアバター)関連 ---

_GDRIVE_ID_PATTERNS = [
    re.compile(r"drive\.google\.com/file/d/([a-zA-Z0-9_-]+)"),
    re.compile(r"drive\.google\.com/open\?id=([a-zA-Z0-9_-]+)"),
    re.compile(r"drive\.google\.com/uc\?(?:export=[a-z]+&)?id=([a-zA-Z0-9_-]+)"),
    re.compile(r"[?&]id=([a-zA-Z0-9_-]+)"),
]

def normalize_image_url(url: str) -> str:
    """
    Googleドライブの共有リンク等、画像バイト列を直接返さない形式のURLを
    直接ダウンロード可能な形式に変換する。対応不可の場合はそのまま返す。
    """
    if not url:
        return url
    url = url.strip()

    if "drive.google.com" in url:
        file_id = None
        for pattern in _GDRIVE_ID_PATTERNS:
            m = pattern.search(url)
            if m:
                file_id = m.group(1)
                break
        if file_id:
            return f"https://drive.google.com/uc?export=download&id={file_id}"

    return url


async def _read_body_limited(resp, max_bytes: int):
    """
    レスポンス本文を最後まで読み込む。max_bytes を超えた場合はNoneを返す。
    ※ resp.content.read(n) は「最大n バイト」しか保証せず、最初に届いた一部だけを
      返すことがあるため（画像が途中で切れてアイコンが真っ暗になる原因）、必ずEOFまで読む。
    """
    chunks = []
    total = 0
    async for chunk in resp.content.iter_chunked(64 * 1024):
        total += len(chunk)
        if total > max_bytes:
            return None
        chunks.append(chunk)
    return b"".join(chunks)


async def fetch_image_bytes(session, url: str, max_bytes: int = 10 * 1024 * 1024):
    """
    指定URLから画像バイト列を取得する。Googleドライブのウイルススキャン確認ページや
    HTMLページが返ってきた場合はNoneを返す。
    """
    if not url:
        return None
    normalized = normalize_image_url(url)

    try:
        async with session.get(normalized, allow_redirects=True) as resp:
            if resp.status != 200:
                return None
            content_type = resp.headers.get("Content-Type", "")
            data = await _read_body_limited(resp, max_bytes)

            if data is None:
                return None

            # Google Driveの大容量ファイル確認ページ(HTML)対策:
            # confirm/uuidトークンが必要な場合、再度リクエストする
            if "text/html" in content_type and "drive.google.com" in normalized:
                text = data.decode("utf-8", errors="ignore")
                m = re.search(r'name="confirm" value="([0-9A-Za-z_-]+)"', text) or re.search(r'confirm=([0-9A-Za-z_-]+)', text)
                m_uuid = re.search(r'name="uuid" value="([0-9A-Za-z_-]+)"', text)
                m_id = re.search(r'id=([a-zA-Z0-9_-]+)', normalized)
                if m and m_id:
                    confirm_url = f"https://drive.usercontent.google.com/download?export=download&id={m_id.group(1)}&confirm={m.group(1)}"
                    if m_uuid:
                        confirm_url += f"&uuid={m_uuid.group(1)}"
                    async with session.get(confirm_url, allow_redirects=True) as resp2:
                        if resp2.status != 200:
                            return None
                        data = await _read_body_limited(resp2, max_bytes)
                        if data is None:
                            return None
                        content_type = resp2.headers.get("Content-Type", "")

            if not content_type.startswith("image/"):
                # Content-Typeが取れない場合はマジックバイトで簡易判定
                if not (data[:8] == b'\x89PNG\r\n\x1a\n' or data[:3] == b'\xff\xd8\xff' or data[:6] in (b'GIF87a', b'GIF89a') or data[:4] == b'RIFF'):
                    return None

            return data
    except Exception as e:
        print(f"[fetch_image_bytes] Failed to fetch image from {url}: {e}")
        return None


def prepare_avatar_bytes(data: bytes, max_size: int = 1024):
    """
    取得した画像がアイコンとして使えるか(途中で切れていないか等)をPillowで検証し、
    Discordが確実に表示できるPNGに変換する。アニメーションGIF/WebPはそのまま返す。
    壊れた画像の場合はNoneを返す。
    """
    import io
    from PIL import Image, ImageOps

    try:
        with Image.open(io.BytesIO(data)) as img:
            if getattr(img, "is_animated", False):
                # 全フレームを読めるか確認だけして元データを使う
                for i in range(img.n_frames):
                    img.seek(i)
                    img.load()
                return data

            img.load()  # 途中で切れた画像はここで例外になる
            img = ImageOps.exif_transpose(img)
            # CMYK等はDiscord側で黒く表示されることがあるためRGB(A)に統一
            img = img.convert("RGBA" if ("A" in img.getbands() or "transparency" in img.info) else "RGB")
            img.thumbnail((max_size, max_size), Image.LANCZOS)

            out = io.BytesIO()
            img.save(out, format="PNG", optimize=True)
            return out.getvalue()
    except Exception as e:
        print(f"[prepare_avatar_bytes] Invalid image data: {e}")
        return None

def get_room_settings(bot, guild_id: int = None) -> dict:
    default_settings = {
        "宿": {
            12: {"price": 10000, "duration_hours": 12},
            24: {"price": 15000, "duration_hours": 24}
        },
        "高級宿": {
            12: {"price": 150000, "duration_hours": 12},
            24: {"price": 250000, "duration_hours": 24}
        },
        "カスタムVC": {
            24: {"price": 30000, "duration_hours": 24}
        },
        "ゲームVC": {
            6: {"price": 5000, "duration_hours": 6},
            12: {"price": 10000, "duration_hours": 12}
        },
        "賭博VC": {
            6: {"price": 5000, "duration_hours": 6},
            12: {"price": 10000, "duration_hours": 12}
        }
    }

    if guild_id is None:
        import inspect
        for frame_info in inspect.stack()[1:]:
            frame = frame_info.frame
            if 'interaction' in frame.f_locals:
                obj = frame.f_locals['interaction']
                if hasattr(obj, 'guild') and obj.guild:
                    guild_id = obj.guild.id
                    break
            if 'it' in frame.f_locals:
                obj = frame.f_locals['it']
                if hasattr(obj, 'guild') and obj.guild:
                    guild_id = obj.guild.id
                    break

    if guild_id and hasattr(bot, "bot_settings") and guild_id in bot.bot_settings:
        if "ROOM_PRICES" in bot.bot_settings[guild_id]:
            try:
                raw_settings = bot.bot_settings[guild_id]["ROOM_PRICES"]
                if isinstance(raw_settings, str):
                    import json
                    db_settings = json.loads(raw_settings)
                else:
                    db_settings = raw_settings
                parsed_settings = {}
                for room_type, durations in db_settings.items():
                    parsed_settings[room_type] = {}
                    for dur, data in durations.items():
                        parsed_settings[room_type][int(dur)] = data
                # Merge defaults for any missing types/durations
                for rt in default_settings:
                    if rt not in parsed_settings:
                        parsed_settings[rt] = default_settings[rt]
                    else:
                        for dur in default_settings[rt]:
                            if dur not in parsed_settings[rt]:
                                parsed_settings[rt][dur] = default_settings[rt][dur]
                return parsed_settings
            except Exception:
                pass
    return default_settings

CREATE_VC_CHANNEL_ID = 123456789012345678

# 面接・入界設定
NEW_MEMBER_ROLE_NAME = "【仮】新規メンバーロール名"
PENDING_MEMBER_ROLE_NAME = "【仮】入界待機者ロール名"
INTERVIEWER_ROLE_NAMES = ["【仮】面接官ロール名A", "【仮】面接官ロール名B"]
FREE_INN_ROLE_NAMES = ["【仮】無料宿ロール名A", "【仮】無料宿ロール名B"]
MAIN_SUB_MEMBER_ROLE_NAMES = ["【仮】本メンバーロール名", "【仮】準メンバーロール名"]
EMBLEM_MANAGER_ROLE_NAME = "【仮】スタンプ統括ロール名"
EMBLEM_MASTER_ROLE_NAME = "【仮】スタンプ制作ロール名"
CONFESSION_PRIEST_ROLE_NAME = "【仮】告解司祭ロール名"
PRIEST_ROLE_NAME = "【仮】司祭ロール名"
EVALUATION_FAILED_ROLE_NAME = "評価落ち"  # config.py と同じ値

# 自己紹介・評価設定
SELF_INTRO_CHANNEL_IDS = [123456789012345678, 123456789012345678]
EVALUATION_FORUM_CHANNEL_IDS = []

# --- 運営権限チェック用の仮ロール名 ---
ADMIN_ROLE_NAMES = ["【仮】管理者ロール名A", "【仮】管理者ロール名B"]
EVALUATOR_ROLE_NAMES = ["【仮】評価員ロール名A", "【仮】評価員ロール名B"]

# --- 動的設定管理 (DB保存) ---
DEFAULT_SETTINGS = {
    "LEVEL_UP_CHANNEL_ID": 123456789012345678,
    "CREATE_VC_CHANNEL_ID": 123456789012345678,
    "EVALUATION_CATEGORY_ID": 123456789012345678,
    "NEW_MEMBER_ROLE_ID": 123456789012345678,
    "NEW_MEMBER_ROLE_IDS": [],
    "PENDING_MEMBER_ROLE_ID": 123456789012345678,
    "INTERVIEWER_ROLE_IDS": [],
    "INTERVIEW_MANAGER_ROLE_IDS": [],
    "INTERVIEW_SELF_APPLY_ENABLED": True,
    "INTERVIEW_INTRO_SOURCE_CHANNEL_IDS": [],
    "INTERVIEW_INTRO_OUTPUT_CHANNEL_ID": None,
    "INTERVIEW_ANNOUNCE_CHANNEL_ID": None,
    "INTERVIEW_ANNOUNCE_TIMES": ["20:30", "21:30", "22:30", "23:30"],
    "INTERVIEW_MANAGER_NOTIFY_CHANNEL_ID": None,
    "FREE_INN_ROLE_IDS": [],
    "EMBLEM_MANAGER_ROLE_ID": 123456789012345678,
    "EMBLEM_MASTER_ROLE_ID": 123456789012345678,
    "EMBLEM_MASTER_ROLE_IDS": [],
    "CONFESSION_PRIEST_ROLE_ID": 123456789012345678,
    "PRIEST_ROLE_ID": 123456789012345678,
    "ADMIN_ROLE_IDS": [],
    "EVALUATOR_ROLE_IDS": [],
    "SELF_INTRO_CHANNEL_IDS": [],
    "EVALUATION_FORUM_CHANNEL_IDS": [],
    "CURRENCY_NAME": "コイン",
    "ALLOW_PAY_TO_BOT": True,
    "AUTO_INITIAL_ISSUE_ENABLED": False,
    "AUTO_INITIAL_ISSUE_CHANNEL_IDS": [],
    "AUTO_INITIAL_ISSUE_KEYWORD": "初期発行お願いします",
    "ENTRY_INITIAL_ISSUE_ENABLED": True,
    "ENTRY_GRANT_ROLE_IDS": [],
    "ENTRY_REMOVE_ROLE_IDS": [],
    "GAMBLE_EMPLOYEE_ROLE_IDS": [],
    "GAMBLE_MANAGER_ROLE_IDS": [],
    "GAMBLE_MAX_BET": 100000,
    "GAMBLE_MAX_PLAYS": 10,
    "GAMBLE_DAILY_LIMIT": 0,
    "GAMBLE_TAX_ENABLED": False,
    "GAMBLE_TAX_RATE": 0.05,
    "GAMBLE_CHINCHIRO_RATE_PINZORO": 0.02,
    "GAMBLE_CHINCHIRO_RATE_ARASHI": 0.05,
    "GAMBLE_CHINCHIRO_RATE_SHIGORO": 0.08,
    "GAMBLE_CHINCHIRO_RATE_NORMAL_WIN": 0.295,
    "GAMBLE_CHINCHIRO_RATE_HIFUMI": 0.11,
    "GAMBLE_CHINCHIRO_RATE_LOSE": 0.445,
    "GAMBLE_CHINCHIRO_MUL_PINZORO": 5.0,
    "GAMBLE_CHINCHIRO_MUL_ARASHI": 3.0,
    "GAMBLE_CHINCHIRO_MUL_SHIGORO": 2.0,
    "GAMBLE_CHINCHIRO_MUL_HIFUMI": -2.0,
    "GAMBLE_CHINCHIRO_MUL_NORMAL": 1.0,
    "GAMBLE_COINFLIP_RATE_WIN": 0.475,
    "GAMBLE_COINFLIP_RATE_LOSE": 0.525,
    "GAMBLE_COINFLIP_MUL": 2.0,
    "GAMBLE_SLOT_RATE_7": 0.002,
    "GAMBLE_SLOT_RATE_STAR": 0.002,
    "GAMBLE_SLOT_RATE_THREE": 0.012,
    "GAMBLE_SLOT_RATE_TWO": 0.328,
    "GAMBLE_SLOT_MUL_7": 10.0,
    "GAMBLE_SLOT_MUL_STAR": 5.0,
    "GAMBLE_SLOT_MUL_THREE": 3.0,
    "GAMBLE_SLOT_MUL_TWO": 1.5,
    "GAMBLE_BLACKJACK_RATE_NORMAL_WIN": 0.38,
    "GAMBLE_BLACKJACK_RATE_BJ_WIN": 0.05,
    "GAMBLE_BLACKJACK_RATE_DRAW": 0.09,
    "GAMBLE_BLACKJACK_RATE_LOSE": 0.48,
    "GAMBLE_BLACKJACK_MUL_NORMAL": 2.0,
    "GAMBLE_BLACKJACK_MUL_BJ": 2.5,
    "GAMBLE_ROULETTE_WIN_RATE_2X": 0.475,
    "GAMBLE_ROULETTE_WIN_RATE_3X": 0.316,
    "GAMBLE_ROULETTE_WIN_RATE_36X": 0.0264,
    "GAMBLE_ROULETTE_MUL_2X": 2.0,
    "GAMBLE_ROULETTE_MUL_3X": 3.0,
    "GAMBLE_ROULETTE_MUL_36X": 36.0,
    "MAIN_SUB_MEMBER_ROLE_IDS": [],
    "DOWNGRADE_ROLE_ID": 123456789012345678,
    "EVALUATION_FAILED_ROLE_ID": None,
    "VIOLATOR_ROLE_ID": None,
    "MINUS_TARGET_ROLE_IDS": [],
    "ENABLE_VC_COINS": True,
    "MSG_COOLDOWN": 60,
    "TC_XP_REWARD": 10,
    "TC_XP_COOLDOWN": 10,
    "VC_XP_PER_MIN": 15,
    "INITIAL_COINS": 30000,
    "ENABLE_TC_RANK": True,
    "VC_COINS_PER_MIN": 12,
    "BANKER_ROLE_IDS": [],
    "GAMBLE_VIOLATOR_ROLE_ID": 123456789012345678,
    "GAMBLE_VIOLATOR_ROLE_IDS": [],
    "MINUS_PUNISHMENT_TYPE": "evaluation_failure",
    "ENABLE_ANTIGRIEF": True,
    # 退出したメンバーのランク・通貨をDBから削除するか。
    # False にすると削除せずそのまま残す。
    "DELETE_DATA_ON_LEAVE": True,
    # --- ギャンブル・ゲーム戦績ボタン表示設定 ---
    "GAMBLE_SHOW_STATS": True,
    "GAMBLE_CHINCHIRO_SHOW_STATS": True,
    "GAMBLE_COINFLIP_SHOW_STATS": True,
    "GAMBLE_SLOT_SHOW_STATS": True,
    "GAMBLE_BLACKJACK_SHOW_STATS": True,
    "GAMBLE_ROULETTE_SHOW_STATS": True,
    "GAMBLE_HORSE_SHOW_STATS": True,
    "GAMBLE_HIGHLOW_SHOW_STATS": True,
    # --- オセロゲーム設定 ---
    "OTHELLO_SHOW_STATS": True,
    # --- チェス・将棋（cogs/board_games.py） ---
    "CHESS_SHOW_STATS": True,
    "CHESS_BET_ENABLED": False,
    "CHESS_DEFAULT_BET": 100,
    "SHOGI_SHOW_STATS": True,
    "SHOGI_BET_ENABLED": False,
    "SHOGI_DEFAULT_BET": 100,
    "OTHELLO_BET_ENABLED": False,
    # AI に勝ったときの倍率（AI 対戦で賭けられるのはレベル4・5だけ）
    "OTHELLO_AI_MULT_4": 2,
    "OTHELLO_AI_MULT_5": 3,
    "CHESS_AI_MULT_4": 2,
    "CHESS_AI_MULT_5": 3,
    "SHOGI_AI_MULT_4": 2,
    "SHOGI_AI_MULT_5": 3,
    # AI 対戦（レベル4・5）の賭け金上限。0 は上限なし
    "OTHELLO_AI_MAX_BET_4": 0,
    "OTHELLO_AI_MAX_BET_5": 0,
    "CHESS_AI_MAX_BET_4": 0,
    "CHESS_AI_MAX_BET_5": 0,
    "SHOGI_AI_MAX_BET_4": 0,
    "SHOGI_AI_MAX_BET_5": 0,
    "OTHELLO_DEFAULT_BET": 100,
    "OTHELLO_PANEL_CHANNEL": "",
    "OTHELLO_AUTO_VC_ENABLED": False,
    "OTHELLO_VC_CATEGORY_ID": "",
    "OTHELLO_VC_NAME": "オセロ対戦",
    "OTHELLO_GAME_CHANNEL": "",
    "ROOM_ACCESS_LOW_EVAL_INN_TEXT": True,
    "ENABLE_GAME_VC_HOURLY": True,
}

import sys
def get_setting(bot, key: str, guild_id: int = None):
    if guild_id is None:
        try:
            f = sys._getframe(1)
            for _ in range(15):
                if f is None: break
                locs = f.f_locals
                if 'interaction' in locs:
                    obj = locs['interaction']
                    if hasattr(obj, 'guild') and obj.guild:
                        guild_id = obj.guild.id
                        break
                elif 'message' in locs:
                    obj = locs['message']
                    if hasattr(obj, 'guild') and obj.guild:
                        guild_id = obj.guild.id
                        break
                elif 'member' in locs:
                    obj = locs['member']
                    if hasattr(obj, 'guild') and obj.guild:
                        guild_id = obj.guild.id
                        break
                elif 'guild' in locs:
                    obj = locs['guild']
                    if hasattr(obj, 'id'):
                        guild_id = obj.id
                        break
                elif 'channel' in locs:
                    obj = locs['channel']
                    if hasattr(obj, 'guild') and obj.guild:
                        guild_id = obj.guild.id
                        break
                f = f.f_back
        except Exception:
            pass

    if hasattr(bot, 'bot_settings') and guild_id in bot.bot_settings and key in bot.bot_settings[guild_id]:
        return bot.bot_settings[guild_id][key]
    return DEFAULT_SETTINGS.get(key)

def get_role_by_setting(bot, guild, key, default_name):
    role_id = get_setting(bot, key, guild.id)
    try:
        role_id = int(role_id)
    except (TypeError, ValueError):
        role_id = None
    role = guild.get_role(role_id) if role_id else None
    if not role:
        role = discord.utils.get(guild.roles, name=default_name)
    return role

def get_role_by_id_or_name(guild, role_id, default_name):
    role = guild.get_role(role_id) if role_id else None
    if not role:
        role = discord.utils.get(guild.roles, name=default_name)
    return role

def has_admin_role(bot, user: discord.Member):
    if isinstance(user, discord.User) or not hasattr(user, 'roles'):
        return False
    admin_role_ids = get_setting(bot, "ADMIN_ROLE_IDS") or []
    user_role_ids = [role.id for role in user.roles]
    if any(rid in admin_role_ids for rid in user_role_ids) or user.guild_permissions.administrator:
        return True
    user_role_names = [role.name for role in user.roles]
    if any(name in ADMIN_ROLE_NAMES for name in user_role_names):
        return True
    return False

def has_banker_role(bot, user: discord.Member) -> bool:
    if isinstance(user, discord.User) or not hasattr(user, 'roles'):
        return False
    banker_role_ids = get_setting(bot, "BANKER_ROLE_IDS") or []
    user_role_ids = [r.id for r in user.roles]
    if any(rid in banker_role_ids for rid in user_role_ids):
        return True
    return False

def get_evaluator_tier(bot, user: discord.Member) -> int:
    if user.guild_permissions.administrator: return 3
    user_role_ids = [r.id for r in user.roles]
    
    admin_ids = get_setting(bot, "ADMIN_ROLE_IDS") or []
    if any(rid in admin_ids for rid in user_role_ids): return 3
    
    tier3_ids = get_setting(bot, "EVALUATOR_TIER3_ROLE_IDS") or []
    if any(rid in tier3_ids for rid in user_role_ids): return 3
    
    tier2_ids = get_setting(bot, "EVALUATOR_TIER2_ROLE_IDS") or []
    if any(rid in tier2_ids for rid in user_role_ids): return 2
    
    tier1_ids = get_setting(bot, "EVALUATOR_TIER1_ROLE_IDS") or []
    if any(rid in tier1_ids for rid in user_role_ids): return 1

    # 見習いも評価員として扱う（権限は初級と同じ）
    apprentice_ids = get_setting(bot, "EVALUATOR_APPRENTICE_ROLE_IDS") or []
    if any(rid in apprentice_ids for rid in user_role_ids): return 1
    
    old_eval_ids = get_setting(bot, "EVALUATOR_ROLE_IDS") or []
    if any(rid in old_eval_ids for rid in user_role_ids): return 1
    
    user_role_names = [role.name for role in user.roles]
    if any(name in EVALUATOR_ROLE_NAMES or name in ADMIN_ROLE_NAMES for name in user_role_names):
        return 1
    
    return 0

def has_evaluator_role(bot, user: discord.Member) -> bool:
    return get_evaluator_tier(bot, user) > 0

# 評価員の階級の名前と、その階級になる設定キー。上ほど上位。評価シートの階級ごとの送信先のキーに使う。
# 初級はダッシュボードの「初級評価員ロール」（EVALUATOR_ROLE_IDS）と、以前の EVALUATOR_TIER1_ROLE_IDS
EVALUATOR_RANKS = [
    ("tier3", ("EVALUATOR_TIER3_ROLE_IDS",)),
    ("tier2", ("EVALUATOR_TIER2_ROLE_IDS",)),
    ("tier1", ("EVALUATOR_TIER1_ROLE_IDS", "EVALUATOR_ROLE_IDS")),
    ("apprentice", ("EVALUATOR_APPRENTICE_ROLE_IDS",)),
]

def get_evaluator_rank(bot, user: discord.Member) -> str | None:
    """上級・中級・初級・見習いのどれか（tier3 / tier2 / tier1 / apprentice）。
    複数持っていれば上位、管理者は上級。どれも無ければ None。"""
    if user.guild_permissions.administrator:
        return "tier3"
    user_role_ids = [r.id for r in user.roles]
    if any(rid in (get_setting(bot, "ADMIN_ROLE_IDS") or []) for rid in user_role_ids):
        return "tier3"
    for rank, keys in EVALUATOR_RANKS:
        ids = [rid for key in keys for rid in (get_setting(bot, key) or [])]
        if any(rid in ids for rid in user_role_ids):
            return rank
    return None

def has_gamble_employee_role(bot, user: discord.Member):
    employee_role_ids = get_setting(bot, "GAMBLE_EMPLOYEE_ROLE_IDS") or []
    admin_role_ids = get_setting(bot, "ADMIN_ROLE_IDS") or []
    user_role_ids = [role.id for role in user.roles]
    if any(rid in employee_role_ids or rid in admin_role_ids for rid in user_role_ids) or user.guild_permissions.administrator:
        return True
    return False

def has_gamble_manager_role(bot, user: discord.Member):
    manager_role_ids = get_setting(bot, "GAMBLE_MANAGER_ROLE_IDS") or []
    admin_role_ids = get_setting(bot, "ADMIN_ROLE_IDS") or []
    user_role_ids = [role.id for role in user.roles]
    if any(rid in manager_role_ids or rid in admin_role_ids for rid in user_role_ids) or user.guild_permissions.administrator:
        return True
    return False

def has_interviewer_role(bot, user: discord.Member):
    interviewer_role_ids = get_setting(bot, "INTERVIEWER_ROLE_IDS") or []
    admin_role_ids = get_setting(bot, "ADMIN_ROLE_IDS") or []
    user_role_ids = [str(r.id) for r in user.roles]
    if any(str(rid) in user_role_ids for rid in interviewer_role_ids + admin_role_ids) or user.guild_permissions.administrator:
        return True
    user_role_names = [r.name for r in user.roles]
    if any(name in INTERVIEWER_ROLE_NAMES or name in ADMIN_ROLE_NAMES for name in user_role_names):
        return True
    return False

def has_interview_staff_role(bot, user: discord.Member) -> bool:
    """運営・面接官・面接官統括のいずれかなら True（入界パネルの設置などに使う）。"""
    if isinstance(user, discord.User) or not hasattr(user, 'roles'):
        return False
    if has_interviewer_role(bot, user) or has_admin_role(bot, user):
        return True
    manager_role_ids = get_setting(bot, "INTERVIEW_MANAGER_ROLE_IDS", user.guild.id) or []
    if not isinstance(manager_role_ids, list):
        manager_role_ids = [manager_role_ids]
    user_role_ids = {str(r.id) for r in user.roles}
    return any(str(rid) in user_role_ids for rid in manager_role_ids)

def has_event_manager_role(bot, user: discord.Member):
    event_manager_role_ids = get_setting(bot, "EVENT_MANAGER_ROLE_IDS")
    if not event_manager_role_ids:
        event_manager_role_ids = []
    user_role_ids = [role.id for role in user.roles]
    if any(rid in event_manager_role_ids for rid in user_role_ids) or user.guild_permissions.administrator:
        return True
    return False

def is_free_inn_member(bot, user: discord.Member):
    free_inn_role_ids = get_setting(bot, "FREE_INN_ROLE_IDS") or []
    user_role_ids = [r.id for r in user.roles]
    if any(rid in free_inn_role_ids for rid in user_role_ids):
        return True
    user_role_names = [r.name for r in user.roles]
    if any(name in FREE_INN_ROLE_NAMES for name in user_role_names):
        return True
    return False

def is_main_or_sub_member(bot, user: discord.Member) -> bool:
    main_sub_role_ids = get_setting(bot, "MAIN_SUB_MEMBER_ROLE_IDS", user.guild.id if hasattr(user, "guild") and user.guild else None) or []
    if isinstance(main_sub_role_ids, (int, str)):
        main_sub_role_ids = [main_sub_role_ids]
    user_role_ids = [r.id for r in user.roles]
    if any(str(rid) in [str(u) for u in user_role_ids] for rid in main_sub_role_ids):
        return True
    user_role_names = [r.name for r in user.roles]
    if any(name in MAIN_SUB_MEMBER_ROLE_NAMES for name in user_role_names):
        return True
    return False

def get_main_sub_member_role_ids(bot, guild_id: int = None) -> list:
    """
    本メンバー・準メンバーロールのID一覧を返す。
    """
    result = []
    seen = set()
    ids = get_setting(bot, "MAIN_SUB_MEMBER_ROLE_IDS", guild_id)
    if ids:
        if isinstance(ids, (int, str)):
            ids = [ids]
        for rid in ids:
            try:
                if rid:
                    val = int(rid)
                    if val not in seen:
                        result.append(val)
                        seen.add(val)
            except (TypeError, ValueError):
                pass
    return result

def get_main_sub_member_roles(bot, guild: discord.Guild) -> list:
    """
    設定された本メンバー・準メンバーロールの discord.Role オブジェクト一覧を返す。
    IDで見つからない場合はデフォルト名 (MAIN_SUB_MEMBER_ROLE_NAMES) でフォールバック検索する。
    """
    roles = []
    seen_ids = set()
    role_ids = get_main_sub_member_role_ids(bot, guild.id)
    for rid in role_ids:
        r = guild.get_role(rid)
        if r and r.id not in seen_ids:
            roles.append(r)
            seen_ids.add(r.id)
            
    if not roles:
        for name in MAIN_SUB_MEMBER_ROLE_NAMES:
            r = discord.utils.get(guild.roles, name=name)
            if r and r.id not in seen_ids:
                roles.append(r)
                seen_ids.add(r.id)
    return roles

def get_downgrade_role_ids(bot, guild_id: int = None) -> list:
    """
    評価落ちロールのID一覧を返す。
    """
    result = []
    seen = set()
    for key in ["DOWNGRADE_ROLE_ID", "EVALUATION_FAILED_ROLE_ID"]:
        rid = get_setting(bot, key, guild_id)
        if rid:
            try:
                val = int(rid)
                if val not in seen:
                    result.append(val)
                    seen.add(val)
            except (TypeError, ValueError):
                pass
    return result

def get_downgrade_roles(bot, guild: discord.Guild) -> list:
    """
    設定された評価落ちロールの discord.Role オブジェクト一覧を返す。
    IDで見つからない場合はデフォルト名 (EVALUATION_FAILED_ROLE_NAME / "評価落ち") でフォールバック検索する。
    """
    roles = []
    seen_ids = set()
    role_ids = get_downgrade_role_ids(bot, guild.id)
    for rid in role_ids:
        r = guild.get_role(rid)
        if r and r.id not in seen_ids:
            roles.append(r)
            seen_ids.add(r.id)
            
    if not roles:
        for name in [EVALUATION_FAILED_ROLE_NAME, "評価落ち"]:
            r = discord.utils.get(guild.roles, name=name)
            if r and r.id not in seen_ids:
                roles.append(r)
                seen_ids.add(r.id)
    return roles

def is_downgrade_member(bot, user: discord.Member) -> bool:
    downgrade_role_ids = get_downgrade_role_ids(bot, user.guild.id if hasattr(user, "guild") and user.guild else None)
    if downgrade_role_ids:
        user_role_ids = {r.id for r in user.roles}
        if any(rid in user_role_ids for rid in downgrade_role_ids):
            return True
    user_role_names = [r.name for r in user.roles]
    if any(name in [EVALUATION_FAILED_ROLE_NAME, "評価落ち"] for name in user_role_names):
        return True
    return False

def get_new_member_role_ids(bot, guild_id: int = None) -> list:
    """
    仮（新規）メンバーロールのID一覧を返す。
    新設定の NEW_MEMBER_ROLE_IDS(複数選択)を優先/統合し、
    旧設定の NEW_MEMBER_ROLE_ID(単一)も後方互換のためサポートする。
    """
    result = []
    seen = set()
    ids = get_setting(bot, "NEW_MEMBER_ROLE_IDS", guild_id)
    if ids:
        if isinstance(ids, (int, str)):
            ids = [ids]
        for rid in ids:
            try:
                if rid:
                    val = int(rid)
                    if val not in seen:
                        result.append(val)
                        seen.add(val)
            except (TypeError, ValueError):
                pass

    legacy_id = get_setting(bot, "NEW_MEMBER_ROLE_ID", guild_id)
    if legacy_id:
        try:
            val = int(legacy_id)
            if val not in seen:
                result.append(val)
                seen.add(val)
        except (TypeError, ValueError):
            pass

    return result

def get_new_member_roles(bot, guild: discord.Guild) -> list:
    """
    設定された仮メンバーロールの discord.Role オブジェクト一覧を返す。
    IDで見つからない場合はデフォルト名 (NEW_MEMBER_ROLE_NAME) でフォールバック検索する。
    """
    roles = []
    seen_ids = set()
    role_ids = get_new_member_role_ids(bot, guild.id)
    for rid in role_ids:
        r = guild.get_role(rid)
        if r and r.id not in seen_ids:
            roles.append(r)
            seen_ids.add(r.id)
            
    if not roles:
        r = discord.utils.get(guild.roles, name=NEW_MEMBER_ROLE_NAME)
        if r:
            roles.append(r)
    return roles

def _roles_from_setting(bot, guild: discord.Guild, key: str) -> list:
    """設定に保存されたロールID（単一・複数どちらでも）から、サーバーに存在するロールだけを返す。"""
    roles = []
    raw = get_setting(bot, key, guild.id) or []
    if not isinstance(raw, (list, tuple)):
        raw = [raw]
    for rid in raw:
        try:
            r = guild.get_role(int(rid))
        except (TypeError, ValueError):
            r = None
        if r and r not in roles:
            roles.append(r)
    return roles

def get_entry_grant_roles(bot, guild: discord.Guild) -> list:
    """
    入界手続き（入界パネル・/面接官 入界許可実行）で付与するロール一覧を返す。
    ダッシュボードの「入場許可ロール設定」(ENTRY_GRANT_ROLE_IDS) を使い、未設定・全て見つからない場合は仮メンバーロールにする。
    """
    return _roles_from_setting(bot, guild, "ENTRY_GRANT_ROLE_IDS") or get_new_member_roles(bot, guild)

def get_entry_remove_roles(bot, guild: discord.Guild) -> list:
    """
    入界手続きで外す（剥奪する）ロール一覧を返す。
    ダッシュボードの「入場許可ロール設定」(ENTRY_REMOVE_ROLE_IDS) を使い、未設定・全て見つからない場合は入界待機者ロールにする。
    """
    roles = _roles_from_setting(bot, guild, "ENTRY_REMOVE_ROLE_IDS")
    if roles:
        return roles
    pending = get_role_by_setting(bot, guild, "PENDING_MEMBER_ROLE_ID", PENDING_MEMBER_ROLE_NAME)
    return [pending] if pending else []

def is_new_member(bot, user: discord.Member) -> bool:
    if isinstance(user, discord.User) or not hasattr(user, 'roles'):
        return False
    new_member_role_ids = get_new_member_role_ids(bot, user.guild.id)
    if new_member_role_ids:
        user_role_ids = [r.id for r in user.roles]
        if any(rid in user_role_ids for rid in new_member_role_ids):
            return True
    user_role_names = [r.name for r in user.roles]
    if NEW_MEMBER_ROLE_NAME in user_role_names:
        return True
    return False

def get_violator_role_ids(bot, guild_id: int = None) -> list:
    """
    違反者ロールのID一覧を返す。
    新設定の GAMBLE_VIOLATOR_ROLE_IDS(複数選択)を優先し、
    未設定の場合は旧設定の GAMBLE_VIOLATOR_ROLE_ID(単一)を後方互換のため使用する。
    """
    ids = get_setting(bot, "GAMBLE_VIOLATOR_ROLE_IDS", guild_id)
    if ids:
        try:
            return [int(rid) for rid in ids if rid]
        except (TypeError, ValueError):
            pass

    legacy_id = get_setting(bot, "GAMBLE_VIOLATOR_ROLE_ID", guild_id)
    if legacy_id:
        try:
            return [int(legacy_id)]
        except (TypeError, ValueError):
            pass

    return []

def is_violator_member(bot, user: discord.Member) -> bool:
    violator_role_ids = get_violator_role_ids(bot, user.guild.id if hasattr(user, "guild") and user.guild else None)
    if not violator_role_ids:
        return False
    user_role_ids = {r.id for r in user.roles}
    return any(rid in user_role_ids for rid in violator_role_ids)

def get_room_price(bot, user: discord.Member, room_type: str, duration: int) -> int:
    """汎用的なルーム料金計算関数。ロール別特別料金が有効な場合はそれを優先する。"""
    if room_type == "高級宿" and duration == 0:
        if is_main_or_sub_member(bot, user) or has_admin_role(bot, user):
            return 0
        return -1 # Should not happen usually, caught before

    if room_type == "宿" and is_free_inn_member(bot, user):
        return 0

    if room_type == "宿" and get_setting(bot, "ENABLE_FREE_INN_MAIN_SUB") and is_main_or_sub_member(bot, user):
        return 0

    guild_id = user.guild.id if user and hasattr(user, "guild") else None
    base_price = get_room_settings(bot, guild_id).get(room_type, {}).get(duration, {}).get("price", 0)
    all_role_prices = getattr(bot, "role_room_prices", {})
    role_prices = all_role_prices.get(guild_id)
    if role_prices is None:
        role_prices = all_role_prices.get('default', {})

    # 1. 違反者
    if get_setting(bot, "ENABLE_PRICE_VIOLATOR") and is_violator_member(bot, user):
        custom_price = role_prices.get(("VIOLATOR_ROLE", room_type, duration))
        if custom_price is not None:
            return custom_price

    # 2. 評価落ち
    if get_setting(bot, "ENABLE_PRICE_DOWNGRADE") and is_downgrade_member(bot, user):
        custom_price = role_prices.get(("DOWNGRADE_ROLE", room_type, duration))
        if custom_price is not None:
            return custom_price

    # 3. 仮メン
    if get_setting(bot, "ENABLE_PRICE_NEW_MEMBER") and is_new_member(bot, user):
        custom_price = role_prices.get(("NEW_MEMBER_ROLE", room_type, duration))
        if custom_price is not None:
            return custom_price

    # 4. 本メン・準メン
    if get_setting(bot, "ENABLE_PRICE_MAIN_SUB") and is_main_or_sub_member(bot, user):
        custom_price = role_prices.get(("MAIN_SUB_MEMBER_ROLE", room_type, duration))
        if custom_price is not None:
            return custom_price

    return base_price

def is_rank_eligible(bot, channel) -> bool:
    if not channel or not hasattr(channel, "guild") or not channel.guild:
        return False
    guild_id = channel.guild.id
    cfg = bot.get_rank_config(guild_id)
    whitelist_channels = cfg.get("whitelist", set())
    whitelist_categories = cfg.get("categories", set())
    blacklist_channels = cfg.get("blacklist", set())
    blacklist_categories = cfg.get("blacklist_categories", set())
    
    has_whitelist = len(whitelist_channels) > 0 or len(whitelist_categories) > 0
    has_blacklist = len(blacklist_channels) > 0 or len(blacklist_categories) > 0
    
    in_whitelist = (channel.id in whitelist_channels) or (channel.category and channel.category.id in whitelist_categories)
    in_blacklist = (channel.id in blacklist_channels) or (channel.category and channel.category.id in blacklist_categories)
    
    if not has_whitelist and not has_blacklist:
        return True
    elif not has_whitelist and has_blacklist:
        return not in_blacklist
    elif has_whitelist and not has_blacklist:
        return in_whitelist
    else:
        return in_whitelist and not in_blacklist

def _channel_in_scope(channel, whitelist_channels, whitelist_categories, blacklist_channels, blacklist_categories) -> bool:
    has_whitelist = len(whitelist_channels) > 0 or len(whitelist_categories) > 0
    has_blacklist = len(blacklist_channels) > 0 or len(blacklist_categories) > 0

    in_whitelist = (channel.id in whitelist_channels) or (channel.category and channel.category.id in whitelist_categories)
    in_blacklist = (channel.id in blacklist_channels) or (channel.category and channel.category.id in blacklist_categories)

    if not has_whitelist and not has_blacklist:
        return True
    elif not has_whitelist and has_blacklist:
        return not in_blacklist
    elif has_whitelist and not has_blacklist:
        return in_whitelist
    else:
        return in_whitelist and not in_blacklist

def get_effective_vc_coins_rate(bot, member, channel) -> float:
    """メンバーが指定VCに滞在した際の、1分あたりのVCコイン獲得レートを算出する。

    - use_common_reward が True の場合は全員共通のレートを返す。
    - False の場合はメンバーが持つ役職に紐づく獲得ルールを優先し、
      該当ルールが無ければ共通レートにフォールバックする。
    - role_scope_per_rule が True の場合、役職ルールは全体の対象カテゴリ/VC設定とは
      独立に、そのルール自身が指定する対象カテゴリ/VCでのみ適用される。
    """
    if not channel or not hasattr(channel, "guild") or not channel.guild:
        return 0.0

    guild_id = channel.guild.id
    cfg = bot.get_vc_coins_config(guild_id)

    # ダッシュボードの「VCコイン獲得機能」が全体OFFなら付与しない
    if not cfg.get("is_enabled", False):
        return 0.0
    global_eligible = _channel_in_scope(
        channel,
        cfg.get("whitelist", set()), cfg.get("categories", set()),
        cfg.get("blacklist", set()), cfg.get("blacklist_categories", set()),
    )

    interval = cfg.get("common_reward_interval") or 10
    amount = cfg.get("common_reward_amount", 100)
    common_rate = (amount / interval) if interval > 0 else 0.0

    if cfg.get("use_common_reward", True):
        return common_rate if global_eligible else 0.0

    role_scope_per_rule = cfg.get("role_scope_per_rule", False)
    stack = cfg.get("stack_multiple_roles", False)
    member_role_ids = {r.id for r in member.roles} if member else set()

    matched_rates = []
    for rule in cfg.get("role_rewards", []):
        if rule.get("role_id") not in member_role_ids:
            continue

        if role_scope_per_rule:
            in_scope = _channel_in_scope(
                channel,
                set(rule.get("whitelist", [])), set(rule.get("categories", [])),
                set(rule.get("blacklist", [])), set(rule.get("blacklist_categories", [])),
            )
            if not in_scope:
                continue
        elif not global_eligible:
            continue

        r_interval = rule.get("reward_interval") or 10
        r_amount = rule.get("reward_amount") or 0
        if r_interval > 0:
            matched_rates.append(r_amount / r_interval)

    if matched_rates:
        return sum(matched_rates) if stack else max(matched_rates)

    return common_rate if global_eligible else 0.0

def format_evaluation_datetime(dt) -> str:
    if not dt:
        return "データなし"
    if isinstance(dt, str):
        try:
            dt = datetime.datetime.fromisoformat(dt.replace("Z", "+00:00"))
        except Exception:
            try:
                dt = datetime.datetime.strptime(dt[:19], "%Y-%m-%d %H:%M:%S")
            except Exception:
                return str(dt)
    if hasattr(dt, "tzinfo") and dt.tzinfo is not None:
        dt = dt.astimezone(JST)
    try:
        weekday_ja = ["月", "火", "水", "木", "金", "土", "日"][dt.weekday()]
        return dt.strftime(f"%Y年%m月%d日({weekday_ja}) %H:%M")
    except Exception:
        return str(dt)

# AI 対戦で賭けられる最低レベル（ダッシュボードの Web 対局と同じ）
AI_BET_MIN_LEVEL = 4


AI_MULT_DEFAULT = {4: 2.0, 5: 3.0, 6: 5.0}  # ダッシュボードの初期値と同じ


def ai_bet_multiplier(bot, prefix: str, guild_id, level: int) -> float:
    """AI に勝ったときの倍率（{prefix}_AI_MULT_{level}）。未設定・不正な値はレベルごとの初期値"""
    fallback = AI_MULT_DEFAULT.get(level, 2.0)
    raw = get_setting(bot, f"{prefix}_AI_MULT_{level}", guild_id)
    try:
        v = float(raw)
    except (TypeError, ValueError):
        return fallback
    return min(100.0, v) if v >= 1 else fallback


def ai_bet_max(bot, prefix: str, guild_id, level: int) -> int:
    """AI 対戦の賭け金上限（{prefix}_AI_MAX_BET_{level}）。0・未設定・不正な値は上限なし (0)"""
    raw = get_setting(bot, f"{prefix}_AI_MAX_BET_{level}", guild_id)
    try:
        v = int(float(raw))
    except (TypeError, ValueError):
        return 0
    return v if v > 0 else 0


def ai_bet_over_max_message(bot, prefix: str, guild_id, level: int, bet: int):
    """賭け金が上限を超えていればエラーメッセージ、問題なければ None"""
    limit = ai_bet_max(bot, prefix, guild_id, level)
    if bet > 0 and limit and bet > limit:
        currency = get_setting(bot, "CURRENCY_NAME", guild_id) or "コイン"
        return f"レベル{level}の賭け金の上限は {limit:,} {currency} です。"
    return None


def format_mult(v: float) -> str:
    return f"{v:g}"


async def check_and_assign_level_roles(bot, member: discord.Member, level_type: str, new_level: int):
    rewards = await database.get_level_role_rewards(level_type)
    roles_to_add = []
    for r in rewards:
        if r["level"] <= new_level:
            role = member.guild.get_role(r["role_id"])
            if role and role not in member.roles:
                roles_to_add.append(role)
    if roles_to_add:
        try:
            await member.add_roles(*roles_to_add, reason=f"{level_type.upper()}レベル到達報酬 (Lv.{new_level})")
            role_mentions = ", ".join([role.mention for role in roles_to_add])
            lv_channel_id = get_setting(bot, "LEVEL_UP_CHANNEL_ID", member.guild.id)
            lv_channel = member.guild.get_channel(lv_channel_id)
            if lv_channel:
                await lv_channel.send(f"🎁 {member.mention} が {level_type.upper()} レベル {new_level} に達したため、以下のロールが付与されました！\n{role_mentions}")
        except Exception as e:
            print(f"[ERROR] check_and_assign_level_roles for {member.display_name}: {e}")

async def check_and_assign_level_coins(bot, member: discord.Member, level_type: str, new_level: int):
    rewards = await database.get_level_coin_rewards(level_type)
    coins_to_add = 0
    for r in rewards:
        if r["level"] == new_level:
            coins_to_add += r["coins"]
            
    if coins_to_add > 0:
        try:
            await database.add_balance(member.guild.id, member.id, coins_to_add)
            currency_name = get_setting(bot, "CURRENCY_NAME", member.guild.id) or "コイン"
            lv_channel_id = get_setting(bot, "LEVEL_UP_CHANNEL_ID", member.guild.id)
            lv_channel = member.guild.get_channel(lv_channel_id)
            if lv_channel:
                await lv_channel.send(f"🪙 {member.mention} が {level_type.upper()} レベル {new_level} に達したため、報酬として **{coins_to_add:,} {currency_name}** が付与されました！")
        except Exception as e:
            print(f"[ERROR] check_and_assign_level_coins for {member.display_name}: {e}")

# --- ログ用ヘルパー ---
# ログ内のユーザーメンション（直後の「(ID)」「(ID: ID)」「(`ID`)」表記も含む）
_LOG_USER_MENTION_PATTERN = re.compile(r"<@!?(\d{15,20})>(?:[ \t]*[（(](?:ID:\s*)?`?(\d{15,20})`?[)）])?")


def add_member_names_to_text(guild: discord.Guild, text: str) -> str:
    """ログ本文の <@ユーザーID> に、サーバー内にいるメンバーなら表示名を書き添える。

    Discord はキャッシュにないユーザーのメンションを数字のまま表示することがあるため、
    名前が分かるよう「<@ID> (**表示名** / ID: ID)」の形にする。サーバーにいないユーザーはそのまま。
    """
    if not guild or not text or "<@" not in text:
        return text

    def _replace(m: re.Match) -> str:
        user_id = int(m.group(1))
        member = guild.get_member(user_id)
        if member is None:
            return m.group(0)
        name = member.display_name
        # 既に名前が書き添えられている場合は二重にしない
        following = m.string[m.end():].lstrip()
        if following.startswith(f"({name}") or following.startswith(f"（{name}") or following.startswith(f"(`{name}") or following.startswith(f"(**{discord.utils.escape_markdown(name)}**"):
            return m.group(0)
        label = discord.utils.escape_markdown(name)
        if m.group(2):
            return f"<@{user_id}> (**{label}** / ID: {user_id})"
        return f"<@{user_id}> (**{label}**)"

    return _LOG_USER_MENTION_PATTERN.sub(_replace, text)


def add_member_names_to_embed(guild: discord.Guild, embed: discord.Embed) -> discord.Embed:
    """埋め込みの説明文・各フィールドのユーザーメンションに表示名を書き添える"""
    if not guild:
        return embed
    try:
        if embed.description:
            desc = add_member_names_to_text(guild, embed.description)
            embed.description = desc if len(desc) <= 4096 else desc[:4093] + "..."
        for i, field in enumerate(embed.fields):
            value = add_member_names_to_text(guild, field.value)
            if value != field.value:
                if len(value) > 1024:
                    value = value[:1021] + "..."
                embed.set_field_at(i, name=field.name, value=value, inline=field.inline)
    except Exception as e:
        print(f"[WARNING] Failed to add member names to log embed: {e}")
    return embed


async def send_log(bot, guild: discord.Guild, log_type: str, embed: discord.Embed):
    if not guild:
        return
    embed = add_member_names_to_embed(guild, embed)
    channel_id = await database.get_log_channel(guild.id, log_type)
    if channel_id:
        channel = guild.get_channel(channel_id)
        if not channel:
            try:
                channel = await guild.fetch_channel(channel_id)
            except:
                pass
        if channel:
            try:
                await channel.send(embed=embed)
            except Exception as e:
                print(f"[ERROR] Failed to send log to channel {channel_id}: {e}")

# --- 運営権限チェックデコレータ ---
def is_admin():
    async def predicate(interaction: discord.Interaction):
        if not interaction.guild:
            return False
        if has_admin_role(interaction.client, interaction.user):
            return True
        await interaction.response.send_message("このコマンドを実行する権限がありません（運営専用ロールが必要です）。", ephemeral=True)
        return False
    return app_commands.check(predicate)

def is_gamble_employee():
    async def predicate(interaction: discord.Interaction):
        if not interaction.guild:
            return False
        if has_gamble_employee_role(interaction.client, interaction.user):
            return True
        await interaction.response.send_message("このコマンドを実行する権限がありません（賭博従業員または管理者専用です）。", ephemeral=True)
        return False
    return app_commands.check(predicate)

def is_admin_or_interviewer():
    async def predicate(interaction: discord.Interaction):
        if not interaction.guild:
            return False
        if has_admin_role(interaction.client, interaction.user) or has_interviewer_role(interaction.client, interaction.user):
            return True
        await interaction.response.send_message("このコマンドを実行する権限がありません（運営または面接官専用です）。", ephemeral=True)
        return False
    return app_commands.check(predicate)

def is_admin_or_banker():
    async def predicate(interaction: discord.Interaction):
        if not interaction.guild:
            return False
        if has_admin_role(interaction.client, interaction.user) or has_banker_role(interaction.client, interaction.user):
            return True
        await interaction.response.send_message("このコマンドを実行する権限がありません（運営または銀行員専用です）。", ephemeral=True)
        return False
    return app_commands.check(predicate)

# --- ギャンブル用ヘルパー ---


def create_blackjack_deck():
    suits = ["♠️", "♥️", "♦️", "♣️"]
    values = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"]
    deck = [{"suit": suit, "value": val} for suit in suits for val in values]
    import random
    random.shuffle(deck)
    return deck

def calculate_blackjack_score(hand):
    score = 0
    aces = 0
    for card in hand:
        val = card["value"]
        if val in ["J", "Q", "K"]:
            score += 10
        elif val == "A":
            score += 11
            aces += 1
        else:
            score += int(val)
    while score > 21 and aces > 0:
        score -= 10
        aces -= 1
    return score

def check_roulette_win(number, bet_type, target_val=None):
    red_numbers = {1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36}
    black_numbers = {2, 4, 6, 8, 10, 11, 13, 15, 17, 20, 22, 24, 26, 28, 29, 31, 33, 35}
    
    if number == 0:
        if bet_type == "number" and target_val == 0:
            return True, 36
        return False, 0

    if bet_type == "red":
        is_win = number in red_numbers
        return is_win, 2 if is_win else 0
    elif bet_type == "black":
        is_win = number in black_numbers
        return is_win, 2 if is_win else 0
    elif bet_type == "even":
        is_win = number % 2 == 0
        return is_win, 2 if is_win else 0
    elif bet_type == "odd":
        is_win = number % 2 != 0
        return is_win, 2 if is_win else 0
    elif bet_type == "low":
        is_win = 1 <= number <= 18
        return is_win, 2 if is_win else 0
    elif bet_type == "high":
        is_win = 19 <= number <= 36
        return is_win, 2 if is_win else 0
    elif bet_type == "dozen1":
        is_win = 1 <= number <= 12
        return is_win, 3 if is_win else 0
    elif bet_type == "dozen2":
        is_win = 13 <= number <= 24
        return is_win, 3 if is_win else 0
    elif bet_type == "dozen3":
        is_win = 25 <= number <= 36
        return is_win, 3 if is_win else 0
    elif bet_type == "number":
        is_win = number == target_val
        return is_win, 36 if is_win else 0
        
    return False, 0

def format_bet_type(bet_type, target_num=None):
    names = {
        "red": "🔴 赤 (Red)",
        "black": "⚫ 黒 (Black)",
        "even": "🔢 偶数 (Even)",
        "odd": "🔣 奇数 (Odd)",
        "low": "⬇️ ロー (Low: 1-18)",
        "high": "⬆️ ハイ (High: 19-36)",
        "dozen1": "1️⃣ 第1ダズン (1-12)",
        "dozen2": "2️⃣ 第2ダズン (13-24)",
        "dozen3": "3️⃣ 第3ダズン (25-36)",
    }
    if bet_type == "number":
        return f"🎯 数字 1点賭け: {target_num}"
    return names.get(bet_type, bet_type)

def circled_to_int(s: str):
    circled = "①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳"
    if s in circled:
        return circled.index(s) + 1
    return None

def get_circled_number(n: int) -> str:
    circled = "①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳"
    if 1 <= n <= 20:
        return circled[n-1]
    return f"({n})"

# --- イベント用ヘルパー ---
EVENTS_FILE = 'events.json'

def load_events():
    if not os.path.exists(EVENTS_FILE):
        return {}
    try:
        with open(EVENTS_FILE, 'r', encoding='utf-8') as f:
            return json.load(f)
    except Exception:
        return {}

def save_events(data):
    with open(EVENTS_FILE, 'w', encoding='utf-8') as f:
        json.dump(data, f, indent=4, ensure_ascii=False)

def parse_date(date_str):
    if not date_str or date_str == "未定":
        return datetime.datetime.max
    
    formats = [
        "%Y/%m/%d %H:%M", "%Y-%m-%d %H:%M",
        "%m/%d %H:%M", "%m-%d %H:%M",
        "%Y/%m/%d", "%Y-%m-%d",
        "%m/%d", "%m-%d",
        "%Y年%m月%d日 %H:%M", "%m月%d日 %H:%M",
        "%Y年%m月%d日", "%m月%d日"
    ]
    for fmt in formats:
        try:
            parsed = datetime.datetime.strptime(date_str, fmt)
            if parsed.year == 1900:
                parsed = parsed.replace(year=datetime.datetime.now().year)
            return parsed
        except ValueError:
            pass
            
    return datetime.datetime.max

def format_setting_status(bot, guild, key):
    val = get_setting(bot, key)
    is_unset = False
    if val is None:
        is_unset = True
    elif isinstance(val, list) and not val:
        is_unset = True
    elif isinstance(val, int) and (val == 123456789012345678 or val == 0):
        is_unset = True
    
    if is_unset:
        return "❌ 未設定"
        
    if isinstance(val, bool):
        return "🟢 有効" if val else "🔴 無効"
    if "ROLE" in key:
        if isinstance(val, list):
            roles = [guild.get_role(rid) for rid in val]
            mentions = [role.mention for role in roles if role]
            return ", ".join(mentions) if mentions else "❌ 未設定 (ロールが見つかりません)"
        else:
            role = guild.get_role(val)
            return role.mention if role else "❌ 未設定 (ロールが見つかりません)"
            
    if "CHANNEL" in key or "FORUM" in key:
        if isinstance(val, list):
            channels = [guild.get_channel(cid) for cid in val]
            mentions = [chan.mention for chan in channels if chan]
            return ", ".join(mentions) if mentions else "❌ 未設定 (チャンネルが見つかりません)"
        else:
            chan = guild.get_channel(val)
            return chan.mention if chan else "❌ 未設定 (チャンネルが見つかりません)"
            
    if "CATEGORY" in key:
        chan = guild.get_channel(val)
        return chan.name if chan else "❌ 未設定 (カテゴリーが見つかりません)"
        
    return str(val)


async def _edit_guild_avatar(member: discord.Member, avatar_bytes: bytes | None) -> None:
    """Update the bot's avatar for this guild without changing its global avatar."""
    avatar = (
        discord.utils._bytes_to_base64_data(avatar_bytes)
        if avatar_bytes is not None
        else None
    )
    route = discord.http.Route(
        "PATCH",
        "/guilds/{guild_id}/members/@me",
        guild_id=member.guild.id,
    )
    updated_member = await member._state.http.request(
        route,
        json={"avatar": avatar},
        reason="Update bot's server-specific avatar",
    )
    if avatar is not None and not updated_member.get("avatar"):
        raise RuntimeError(
            "Discord did not save the server-specific avatar for this bot account."
        )

async def apply_bot_nicknames(bot):
    """
    bot.bot_settings から BOT_NICKNAME / BOT_ICON_URL を読み取り、
    各サーバーでのニックネームとサーバー別アイコン(Botのギルドアバター)を更新する。
    """
    if not hasattr(bot, 'bot_settings'):
        return

    if not hasattr(bot, '_bot_icon_applied_urls'):
        bot._bot_icon_applied_urls = {}  # {guild_id: last_applied_url}

    for guild in bot.guilds:
        settings = bot.bot_settings.get(guild.id, {})
        nick = settings.get("BOT_NICKNAME")

        if nick == "":
            nick = None  # 空文字の場合は元の名前に戻す

        # 現在のニックネームを取得（未設定の場合は None）
        current_nick = guild.me.nick

        # ニックネームが設定値と異なる場合のみ更新を試みる
        if current_nick != nick:
            try:
                await guild.me.edit(nick=nick)
            except Exception as e:
                print(f"[apply_bot_nicknames] Failed to edit nickname in {guild.name} ({guild.id}): {e}")

        # --- サーバー別Botアイコンの適用 ---
        icon_url = settings.get("BOT_ICON_URL") or None
        last_applied = bot._bot_icon_applied_urls.get(guild.id)

        if icon_url == last_applied:
            continue  # 前回と同じ設定なら何もしない（不要なAPI呼び出しを避ける）

        try:
            if not icon_url:
                # 空欄の場合はサーバー別アイコンを解除（グローバルアイコンに戻す）
                await _edit_guild_avatar(guild.me, None)
                bot._bot_icon_applied_urls[guild.id] = None
                print(f"[apply_bot_icons] Cleared guild icon in {guild.name} ({guild.id})")
            else:
                import aiohttp
                async with aiohttp.ClientSession() as session:
                    image_bytes = await fetch_image_bytes(session, icon_url)

                if image_bytes:
                    image_bytes = prepare_avatar_bytes(image_bytes)

                if not image_bytes:
                    print(f"[apply_bot_icons] Failed to fetch image for {guild.name} ({guild.id}): invalid URL or not an image")
                    continue

                await _edit_guild_avatar(guild.me, image_bytes)
                bot._bot_icon_applied_urls[guild.id] = icon_url
                print(f"[apply_bot_icons] Updated guild icon in {guild.name} ({guild.id})")
        except discord.HTTPException as e:
            print(f"[apply_bot_icons] Failed to edit icon in {guild.name} ({guild.id}): {e}")
        except Exception as e:
            print(f"[apply_bot_icons] Unexpected error in {guild.name} ({guild.id}): {e}")


def create_game_stats_embed(user: discord.User or discord.Member, game_type: str, stats: dict, currency_name: str = "コイン") -> discord.Embed:
    """
    ユーザーのゲーム/ギャンブル戦績Embedを生成する。
    """
    game_meta = {
        "chinchiro": {"name": "チンチロリン", "emoji": "🎲", "color": discord.Color.dark_green()},
        "coinflip": {"name": "コイントス", "emoji": "🪙", "color": discord.Color.blue()},
        "slot": {"name": "スロット", "emoji": "🎰", "color": discord.Color.gold()},
        "blackjack": {"name": "ブラックジャック", "emoji": "🃏", "color": discord.Color.dark_red()},
        "roulette": {"name": "ルーレット", "emoji": "🎡", "color": discord.Color.red()},
        "horse": {"name": "競馬", "emoji": "🏇", "color": discord.Color.dark_teal()},
        "highlow": {"name": "High & Low", "emoji": "🃏", "color": discord.Color.dark_green()},
        "othello": {"name": "オセロ", "emoji": "♟️", "color": discord.Color.green()},
        "chess": {"name": "チェス", "emoji": "♟️", "color": discord.Color.dark_gold()},
        "shogi": {"name": "将棋", "emoji": "☗", "color": discord.Color.from_rgb(222, 178, 108)},
        "poker": {"name": "ポーカー", "emoji": "🃏", "color": discord.Color.from_rgb(26, 122, 70)},
    }

    meta = game_meta.get(game_type, {"name": game_type, "emoji": "🎮", "color": discord.Color.blurple()})

    if not stats:
        stats = {}

    plays = stats.get("plays", 0)
    wins = stats.get("wins", 0)
    losses = stats.get("losses", 0)
    draws = stats.get("draws", 0)
    total_bet = stats.get("total_bet", 0)
    total_payout = stats.get("total_payout", 0)
    net_profit = stats.get("net_profit", 0)
    max_win = stats.get("max_win", 0)
    extra = stats.get("extra_data", {}) or {}

    win_decisive = wins + losses
    win_rate = (wins / win_decisive * 100) if win_decisive > 0 else 0.0

    embed_color = meta["color"]
    if plays > 0:
        if net_profit > 0:
            embed_color = discord.Color.gold()
        elif net_profit < 0:
            embed_color = discord.Color.red()

    embed = discord.Embed(
        title=f"{meta['emoji']} {meta['name']} 戦績",
        description=f"{user.mention} のこれまでの戦績データです。",
        color=embed_color,
        timestamp=discord.utils.utcnow()
    )
    if hasattr(user, 'display_avatar') and user.display_avatar:
        embed.set_thumbnail(url=user.display_avatar.url)

    embed.add_field(name="🎮 総プレイ回数", value=f"**{plays:,}** 回", inline=True)
    if game_type in ("othello", "chess", "shogi", "poker") or draws > 0:
        embed.add_field(name="🏆 勝敗", value=f"**{wins:,}** 勝 **{losses:,}** 敗 (**{draws:,}** 分)", inline=True)
    else:
        embed.add_field(name="🏆 勝敗", value=f"**{wins:,}** 勝 **{losses:,}** 敗", inline=True)
    embed.add_field(name="📈 勝率", value=f"**{win_rate:.1f}%**", inline=True)

    # 収支情報
    profit_prefix = "+" if net_profit > 0 else ""
    profit_emoji = "🟢" if net_profit > 0 else ("🔴" if net_profit < 0 else "⚪")

    embed.add_field(name="💰 総ベット額", value=f"{total_bet:,} {currency_name}", inline=True)
    embed.add_field(name="🎁 総獲得額", value=f"{total_payout:,} {currency_name}", inline=True)
    embed.add_field(name=f"{profit_emoji} 純損益", value=f"**{profit_prefix}{net_profit:,}** {currency_name}", inline=True)
    embed.add_field(name="🌟 最高獲得額", value=f"{max_win:,} {currency_name}", inline=True)

    # ゲーム別詳細情報
    if game_type == "chinchiro":
        detail_lines = [
            f"- **ピンゾロ**: {extra.get('pinzoro', 0):,} 回",
            f"- **アラシ**: {extra.get('arashi', 0):,} 回",
            f"- **シゴロ**: {extra.get('shigoro', 0):,} 回",
            f"- **通常出目**: {extra.get('normal', 0):,} 回",
            f"- **ヒフミ**: {extra.get('hifumi', 0):,} 回",
        ]
        embed.add_field(name="🎲 役の履歴", value="\n".join(detail_lines), inline=False)

    elif game_type == "slot":
        detail_lines = [
            f"- **7️⃣7️⃣7️⃣**: {extra.get('slot_7', 0):,} 回",
            f"- **⭐⭐⭐**: {extra.get('slot_star', 0):,} 回",
            f"- **絵柄3つ揃い**: {extra.get('slot_three', 0):,} 回",
            f"- **絵柄2つ揃い**: {extra.get('slot_two', 0):,} 回",
        ]
        embed.add_field(name="🎰 当選履歴", value="\n".join(detail_lines), inline=False)

    elif game_type == "blackjack":
        detail_lines = [
            f"- **ブラックジャック勝利**: {extra.get('bj_win', 0):,} 回",
            f"- **通常勝利**: {extra.get('normal_win', 0):,} 回",
            f"- **サレンダー**: {extra.get('surrender', 0):,} 回",
            f"- **バスト**: {extra.get('bust', 0):,} 回",
        ]
        embed.add_field(name="🃏 詳細履歴", value="\n".join(detail_lines), inline=False)

    elif game_type == "roulette":
        detail_lines = [
            f"- **数字1点的中 (36倍)**: {extra.get('win_36x', 0):,} 回",
            f"- **ダズン的中 (3倍)**: {extra.get('win_3x', 0):,} 回",
            f"- **赤黒/偶奇等的中 (2倍)**: {extra.get('win_2x', 0):,} 回",
        ]
        embed.add_field(name="🎡 当選履歴", value="\n".join(detail_lines), inline=False)

    elif game_type == "horse":
        detail_lines = [
            f"- **単勝的中 (1着)**: {extra.get('tan_win', 0):,} 回",
            f"- **複勝的中 (1〜3着)**: {extra.get('fuku_win', 0):,} 回",
        ]
        embed.add_field(name="🏇 的中履歴", value="\n".join(detail_lines), inline=False)

    elif game_type == "highlow":
        detail_lines = [
            f"- **最大連勝で受け取り**: {extra.get('max_streak', 0):,} 回",
            f"- **途中で受け取り**: {extra.get('cashout', 0):,} 回",
            f"- **ハズレ**: {extra.get('miss', 0):,} 回",
        ]
        embed.add_field(name="🃏 詳細履歴", value="\n".join(detail_lines), inline=False)

    elif game_type in ("othello", "chess", "shogi", "poker"):
        pvp_w = extra.get("pvp_wins", 0)
        pvp_l = extra.get("pvp_losses", 0)
        pvp_d = extra.get("pvp_draws", 0)
        ai_w = extra.get("ai_wins", 0)
        ai_l = extra.get("ai_losses", 0)
        ai_d = extra.get("ai_draws", 0)
        detail_lines = [
            f"- **PvP対戦**: {pvp_w:,} 勝 {pvp_l:,} 敗 ({pvp_d:,} 分)",
            f"- **AI対戦**: {ai_w:,} 勝 {ai_l:,} 敗 ({ai_d:,} 分)",
        ]
        embed.add_field(name="♟️ モード別成績", value="\n".join(detail_lines), inline=False)

    return embed

