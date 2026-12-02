"""設定値（ダッシュボードの設定と初期値）の読み出し。"""
import datetime
import sys


JST = datetime.timezone(datetime.timedelta(hours=9))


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


ADMIN_ROLE_NAMES = ["【仮】管理者ロール名A", "【仮】管理者ロール名B"]


EVALUATOR_ROLE_NAMES = ["【仮】評価員ロール名A", "【仮】評価員ロール名B"]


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
