"""チケット・道具・図鑑と、浮上時間のチケット換算。"""
from .schema import get_pool


async def add_tickets(guild_id: int, user_id: int, amount: int) -> int:
    p = await get_pool(guild_id)
    async with p.acquire() as conn:
        return await conn.fetchval(
            "INSERT INTO doumori_users (guild_id, user_id, tickets) VALUES ($1, $2, GREATEST(0, $3)) "
            "ON CONFLICT (guild_id, user_id) DO UPDATE SET tickets = GREATEST(0, doumori_users.tickets + $3) RETURNING tickets",
            guild_id, user_id, amount,
        )


async def spend_tickets(guild_id: int, user_id: int, amount: int) -> int | None:
    """チケットが足りれば消費して残りを返す。足りなければ None"""
    p = await get_pool(guild_id)
    async with p.acquire() as conn:
        return await conn.fetchval(
            "UPDATE doumori_users SET tickets = tickets - $3 WHERE guild_id = $1 AND user_id = $2 AND tickets >= $3 RETURNING tickets",
            guild_id, user_id, amount,
        )


async def buy_tickets_with_miles(guild_id: int, user_id: int, count: int, rate: int) -> dict:
    count = max(1, int(count))
    needed = count * rate
    p = await get_pool(guild_id)
    async with p.acquire() as conn:
        async with conn.transaction():
            new_miles = await conn.fetchval(
                "UPDATE doumori_miles SET miles = miles - $3 WHERE guild_id = $1 AND user_id = $2 AND miles >= $3 RETURNING miles",
                guild_id, user_id, needed,
            )
            if new_miles is None:
                current = await conn.fetchval("SELECT miles FROM doumori_miles WHERE guild_id = $1 AND user_id = $2", guild_id, user_id)
                return {"success": False, "needed": needed, "current": current or 0}
            new_tickets = await conn.fetchval(
                "INSERT INTO doumori_users (guild_id, user_id, tickets) VALUES ($1, $2, $3) "
                "ON CONFLICT (guild_id, user_id) DO UPDATE SET tickets = doumori_users.tickets + $3 RETURNING tickets",
                guild_id, user_id, count,
            )
    return {"success": True, "spent": needed, "count": count, "new_miles": new_miles, "new_tickets": new_tickets}


async def get_item_count(guild_id: int, user_id: int, item_id: str) -> int:
    p = await get_pool(guild_id)
    async with p.acquire() as conn:
        return await conn.fetchval(
            "SELECT quantity FROM doumori_inventory WHERE guild_id = $1 AND user_id = $2 AND item_id = $3",
            guild_id, user_id, item_id,
        ) or 0


async def add_item(guild_id: int, user_id: int, item_id: str, amount: int) -> int:
    p = await get_pool(guild_id)
    async with p.acquire() as conn:
        return await conn.fetchval(
            "INSERT INTO doumori_inventory (guild_id, user_id, item_id, quantity) VALUES ($1, $2, $3, GREATEST(0, $4)) "
            "ON CONFLICT (guild_id, user_id, item_id) DO UPDATE SET quantity = GREATEST(0, doumori_inventory.quantity + $4) RETURNING quantity",
            guild_id, user_id, item_id, amount,
        )


async def use_item(guild_id: int, user_id: int, item_id: str) -> bool:
    """道具を1つ消費する。持っていなければ False"""
    p = await get_pool(guild_id)
    async with p.acquire() as conn:
        left = await conn.fetchval(
            "UPDATE doumori_inventory SET quantity = quantity - 1 WHERE guild_id = $1 AND user_id = $2 AND item_id = $3 AND quantity > 0 RETURNING quantity",
            guild_id, user_id, item_id,
        )
    return left is not None


# ───────────────────────── 図鑑 ─────────────────────────
async def record_catch(guild_id: int, user_id: int, category: str, creature_id: str, is_shiny: bool) -> bool:
    """捕獲を記録する。初めての種類なら True"""
    p = await get_pool(guild_id)
    async with p.acquire() as conn:
        count = await conn.fetchval(
            "INSERT INTO doumori_collection (guild_id, user_id, category, creature_id, count, has_shiny) VALUES ($1, $2, $3, $4, 1, $5) "
            "ON CONFLICT (guild_id, user_id, category, creature_id) DO UPDATE SET count = doumori_collection.count + 1, "
            "has_shiny = doumori_collection.has_shiny OR EXCLUDED.has_shiny RETURNING count",
            guild_id, user_id, category, creature_id, is_shiny,
        )
    return count == 1


async def get_collection(guild_id: int, user_id: int, category: str) -> list[dict]:
    p = await get_pool(guild_id)
    async with p.acquire() as conn:
        rows = await conn.fetch(
            "SELECT * FROM doumori_collection WHERE guild_id = $1 AND user_id = $2 AND category = $3",
            guild_id, user_id, category,
        )
    return [dict(r) for r in rows]


async def take_duplicates(guild_id: int, user_id: int) -> list[dict]:
    """2匹以上いる生き物を1匹だけ残して取り出す（売却用）。取り出した行（元の count 付き）を返す"""
    p = await get_pool(guild_id)
    async with p.acquire() as conn:
        rows = await conn.fetch(
            "UPDATE doumori_collection c SET count = 1 FROM doumori_collection o "
            "WHERE c.guild_id = $1 AND c.user_id = $2 AND c.count > 1 "
            "AND o.guild_id = c.guild_id AND o.user_id = c.user_id AND o.category = c.category AND o.creature_id = c.creature_id "
            "RETURNING c.category, c.creature_id, c.has_shiny, o.count AS old_count",
            guild_id, user_id,
        )
    return [dict(r) for r in rows]


async def get_leaderboard(guild_id: int) -> list[dict]:
    p = await get_pool(guild_id)
    async with p.acquire() as conn:
        rows = await conn.fetch(
            "SELECT user_id, COUNT(DISTINCT category || ':' || creature_id) AS caught_types FROM doumori_collection "
            "WHERE guild_id = $1 GROUP BY user_id ORDER BY caught_types DESC LIMIT 10",
            guild_id,
        )
    return [dict(r) for r in rows]


# ───────────────────────── 浮上（VC・チャット）時間 ─────────────────────────
async def add_activity_seconds(guild_id: int, user_id: int, seconds: int, required_seconds: int) -> tuple[int, int]:
    """浮上時間を加算し、必要時間ごとにチケットへ換算する。(今回付与したチケット数, 所持チケット数) を返す"""
    p = await get_pool(guild_id)
    async with p.acquire() as conn:
        async with conn.transaction():
            unclaimed = await conn.fetchval(
                "INSERT INTO doumori_users (guild_id, user_id, vc_total_seconds, vc_unclaimed_seconds) VALUES ($1, $2, $3, $3) "
                "ON CONFLICT (guild_id, user_id) DO UPDATE SET vc_total_seconds = doumori_users.vc_total_seconds + $3, "
                "vc_unclaimed_seconds = doumori_users.vc_unclaimed_seconds + $3 RETURNING vc_unclaimed_seconds",
                guild_id, user_id, seconds,
            )
            if not required_seconds or unclaimed < required_seconds:
                return 0, 0
            given = unclaimed // required_seconds
            total = await conn.fetchval(
                "UPDATE doumori_users SET vc_unclaimed_seconds = $3, tickets = tickets + $4 "
                "WHERE guild_id = $1 AND user_id = $2 RETURNING tickets",
                guild_id, user_id, unclaimed % required_seconds, given,
            )
    return given, total
