"""ポーカー全体で共有する状態・定数・設定の読み出し。"""
import discord
import poker_engine as pe
from helpers import get_setting


PREFIX = "POKER"


AI_UID = "ai"


AI_MAX_LEVEL = 6


LEVEL_NAMES = pe.AI_LEVEL_NAMES


LOBBY_LIMIT_SEC = 15 * 60


NEXT_HAND_DELAY = 4      # ハンドの結果を出してから次のハンドまで（秒）


AI_THINK_SEC = 1.5       # AI が考えているように見せる間（秒）


COLOR = discord.Color.from_rgb(26, 122, 70)


_bot = None


games: dict = {}    # key: (guild_id, channel_id) または ("dm", user_id)


lobbies: dict = {}  # key: (guild_id, channel_id)


def _truthy(v) -> bool:
    return v is True or str(v).lower() == "true"


def _int_setting(guild_id, key, default, lo, hi):
    raw = get_setting(_bot, f"{PREFIX}_{key}", guild_id) if _bot else None
    try:
        v = int(float(raw))
    except (TypeError, ValueError):
        return default
    return max(lo, min(hi, v))


def _currency(guild_id):
    return (get_setting(_bot, "CURRENCY_NAME", guild_id) if _bot else None) or "コイン"


def table_config(guild_id) -> dict:
    """ダッシュボードの設定（未設定は初期値）"""
    bb = _int_setting(guild_id, "BIG_BLIND", 20, 2, 1_000_000)
    sb = _int_setting(guild_id, "SMALL_BLIND", max(1, bb // 2), 1, bb)
    return {
        "start_chips": _int_setting(guild_id, "START_CHIPS", 1000, 10, 100_000_000),
        "sb": sb,
        "bb": bb,
        "blind_up": _int_setting(guild_id, "BLIND_UP_HANDS", 0, 0, 1000),
        "turn_sec": _int_setting(guild_id, "TURN_SECONDS", 60, 15, 600),
        "max_players": _int_setting(guild_id, "MAX_PLAYERS", 10, 2, 10),
        "ai_max_hands": _int_setting(guild_id, "AI_MAX_HANDS", 30, 0, 1000),
        "pvp_max_hands": _int_setting(guild_id, "PVP_MAX_HANDS", 0, 0, 1000),
        "pvp_max_buyin": _int_setting(guild_id, "PVP_MAX_BUYIN", 0, 0, 10 ** 12),
        "bet_enabled": _truthy(get_setting(_bot, f"{PREFIX}_BET_ENABLED", guild_id)) if _bot else False,
    }


async def _reply(interaction: discord.Interaction, msg: str, **kw):
    if interaction.response.is_done():
        await interaction.followup.send(msg, ephemeral=True, **kw)
    else:
        await interaction.response.send_message(msg, ephemeral=True, **kw)
