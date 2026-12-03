"""住人データ・マイル・昇格・DIY の利用日時。"""
from doumori.data import DEFAULT_RANKS

from .schema import get_pool


async def get_user(guild_id: int, user_id: int) -> dict:
    p = await get_pool(guild_id)
    async with p.acquire() as conn:
        row = await conn.fetchrow(
            "INSERT INTO doumori_users (guild_id, user_id) VALUES ($1, $2) "
            "ON CONFLICT (guild_id, user_id) DO UPDATE SET guild_id = EXCLUDED.guild_id RETURNING *",
            guild_id, user_id,
        )
    return dict(row)


async def get_user_miles(guild_id: int, user_id: int) -> dict:
    p = await get_pool(guild_id)
    async with p.acquire() as conn:
        row = await conn.fetchrow(
            "INSERT INTO doumori_miles (guild_id, user_id, miles, rank_level) VALUES ($1, $2, 0, 1) "
            "ON CONFLICT (guild_id, user_id) DO UPDATE SET guild_id = EXCLUDED.guild_id RETURNING *",
            guild_id, user_id,
        )
    return dict(row)


async def add_miles(guild_id: int, user_id: int, amount: int) -> int:
    p = await get_pool(guild_id)
    async with p.acquire() as conn:
        return await conn.fetchval(
            "INSERT INTO doumori_miles (guild_id, user_id, miles) VALUES ($1, $2, GREATEST(0, $3)) "
            "ON CONFLICT (guild_id, user_id) DO UPDATE SET miles = GREATEST(0, doumori_miles.miles + $3) RETURNING miles",
            guild_id, user_id, amount,
        )


async def update_last_diy_at(guild_id: int, user_id: int):
    p = await get_pool(guild_id)
    async with p.acquire() as conn:
        await conn.execute(
            "INSERT INTO doumori_miles (guild_id, user_id, last_diy_at) VALUES ($1, $2, CURRENT_TIMESTAMP) "
            "ON CONFLICT (guild_id, user_id) DO UPDATE SET last_diy_at = CURRENT_TIMESTAMP",
            guild_id, user_id,
        )


async def diy_days_since(guild_id: int, user_id: int) -> float | None:
    """前回 DIY 作業台を使ってからの日数（DB の時計で計算する。未使用なら None）"""
    p = await get_pool(guild_id)
    async with p.acquire() as conn:
        return await conn.fetchval(
            "SELECT EXTRACT(EPOCH FROM (CURRENT_TIMESTAMP::timestamp - last_diy_at)) / 86400.0 "
            "FROM doumori_miles WHERE guild_id = $1 AND user_id = $2 AND last_diy_at IS NOT NULL",
            guild_id, user_id,
        )


async def rank_up(guild_id: int, user_id: int, new_level: int, cost: int):
    """マイルを支払って昇格し、階級内のミッション回数をリセットする"""
    p = await get_pool(guild_id)
    async with p.acquire() as conn:
        await conn.execute(
            "INSERT INTO doumori_miles (guild_id, user_id, miles, rank_level, mission_count) VALUES ($1, $2, 0, $3, 0) "
            "ON CONFLICT (guild_id, user_id) DO UPDATE SET miles = GREATEST(0, doumori_miles.miles - $4), "
            "rank_level = $3, mission_count = 0",
            guild_id, user_id, new_level, cost,
        )


async def get_ranks(guild_id: int) -> list[dict]:
    p = await get_pool(guild_id)
    async with p.acquire() as conn:
        rows = await conn.fetch("SELECT level, name, required_miles, color, role_name FROM doumori_ranks_master ORDER BY level ASC")
    return [dict(r) for r in rows] or [dict(r) for r in DEFAULT_RANKS]


async def admin_add_miles(guild_id: int, user_id: int, amount: int, admin_id: int, reason: str) -> int:
    new_miles = await add_miles(guild_id, user_id, amount)
    await _log_miles(guild_id, user_id, admin_id, amount, "grant", reason)
    return new_miles


async def admin_remove_miles(guild_id: int, user_id: int, amount: int, admin_id: int, reason: str) -> tuple[int, int]:
    current = (await get_user_miles(guild_id, user_id))["miles"] or 0
    deducted = min(current, amount)
    new_miles = await add_miles(guild_id, user_id, -deducted)
    await _log_miles(guild_id, user_id, admin_id, deducted, "revoke", reason)
    return new_miles, deducted


async def _log_miles(guild_id, user_id, admin_id, amount, action, reason):
    try:
        p = await get_pool(guild_id)
        async with p.acquire() as conn:
            await conn.execute(
                "INSERT INTO doumori_mile_logs (guild_id, user_id, admin_id, amount, action, reason) VALUES ($1, $2, $3, $4, $5, $6)",
                guild_id, user_id, admin_id, amount, action, reason,
            )
    except Exception as e:
        print(f"[Doumori] mile log failed: {e}")
