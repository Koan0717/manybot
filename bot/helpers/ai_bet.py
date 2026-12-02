"""AI 対戦の賭けの設定。"""

from .settings import get_setting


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
