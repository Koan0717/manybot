"""どう森の設定（ダッシュボードの基本設定）の読み書きと、値の変換。"""
import datetime
import json

from .schema import get_pool


JST = datetime.timezone(datetime.timedelta(hours=9))


# ダッシュボード（/doumori/[guild_id] の基本設定）と同じ既定値
DEFAULT_SETTINGS = {
    # どう森機能をこのサーバーで使うか（OFF のサーバーではコマンド・浮上計測とも動かない）
    "doumori_enabled": False,
    # 浮上・チケット獲得
    "ticket_required_minutes": 60,
    "ticket_chat_activity_seconds": 60,
    "ticket_chat_cooldown_seconds": 60,
    "ticket_notify_enabled": True,
    "ticket_notify_destination": "last_channel",  # 'dm' | 'channel' | 'last_channel'
    "ticket_notify_channel_id": "",
    "ticket_notify_message": "🎉 **【浮上特典】** {user} さんがアクティビティを達成し、**図鑑チケット ×{tickets}** を獲得しました！（所持数: {total}枚）",
    # ショップ・両替
    "miles_per_ticket": 100,
    "fishing_rod_price": 1,
    "bug_net_price": 1,
    # 採集
    "shiny_chance_percent": 0.5,
    # 図鑑
    "book_page_size": 10,
    # コンプリートロール
    "fish_completion_role_name": "🎣 金のつりざお",
    "fish_completion_role_color": "#FFD700",
    "bug_completion_role_name": "🦋 金の虫取り網",
    "bug_completion_role_color": "#FFD700",
    # 売却（レア度別・鯖内通貨）
    "sell_price_common": 100,
    "sell_price_uncommon": 300,
    "sell_price_rare": 800,
    "sell_price_super_rare": 2500,
    "sell_price_legendary": 10000,
    "sell_price_shiny_multiplier": 5,
    # ミッション
    "mission_report_channel_id": "",
    "daily_mission_slot_count": 3,
    # 総合操作パネル
    "panel_channel_id": "",
    "panel_title": "🍃 どうぶつの森林 - 総合操作パネル",
    "panel_color": "#2ECC71",
    # 権限ロール（/設定パネル で設定）
    "admin_role_ids": [],
    "mile_grant_role_ids": [],
    "ticket_grant_role_ids": [],
    "mission_staff_role_ids": [],
}


DIY_EVENT_REWARD_MILES = 150


DIY_COOLDOWN_DAYS = 7


def _parse_value(raw):
    try:
        return json.loads(raw)
    except (TypeError, ValueError):
        return raw


async def get_settings(guild_id: int) -> dict:
    """ダッシュボードの設定（未設定の項目は既定値）"""
    p = await get_pool(guild_id)
    async with p.acquire() as conn:
        rows = await conn.fetch("SELECT setting_key, setting_value FROM doumori_settings WHERE guild_id = $1", guild_id)
    settings = dict(DEFAULT_SETTINGS)
    for r in rows:
        settings[r["setting_key"]] = _parse_value(r["setting_value"])
    return settings


async def save_settings(guild_id: int, values: dict):
    p = await get_pool(guild_id)
    async with p.acquire() as conn:
        for key, value in values.items():
            text = json.dumps(value, ensure_ascii=False) if isinstance(value, (list, dict, bool)) else str(value)
            await conn.execute(
                "INSERT INTO doumori_settings (guild_id, setting_key, setting_value) VALUES ($1, $2, $3) "
                "ON CONFLICT (guild_id, setting_key) DO UPDATE SET setting_value = $3",
                guild_id, key, text,
            )


def as_bool(value) -> bool:
    if isinstance(value, str):
        return value.strip().lower() in ("true", "1", "on", "yes")
    return bool(value)


def as_int(value, default: int) -> int:
    try:
        return int(float(value))
    except (TypeError, ValueError):
        return default


def as_float(value, default: float) -> float:
    try:
        return float(value)
    except (TypeError, ValueError):
        return default


async def is_enabled(guild_id: int) -> bool:
    try:
        return as_bool((await get_settings(guild_id)).get("doumori_enabled"))
    except Exception as e:
        print(f"[Doumori] settings read failed for guild {guild_id}: {e}")
        return False
