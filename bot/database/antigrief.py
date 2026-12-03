"""荒らし対策（NGワード・承認済みBot）の設定。"""

from .core import get_all_configured_pools, get_pool


async def get_antigrief_settings(guild_id: int) -> dict:

    p = await get_pool(guild_id)

    async with p.acquire() as conn:

        row = await conn.fetchrow('SELECT target_category_ids, target_channel_ids, exempt_role_ids, admin_channel_id, bot_guard_enabled, bot_guard_action, bot_guard_allowed_user_ids FROM antigrief_settings WHERE guild_id = $1', guild_id)

        if row:

            return {

                "categories": row["target_category_ids"] or [],

                "channels": row["target_channel_ids"] or [],

                "exempt_roles": row["exempt_role_ids"] or [],

                                "admin_channel_id": row["admin_channel_id"],

                "bot_guard_enabled": row["bot_guard_enabled"],

                "bot_guard_action": row["bot_guard_action"],

                "bot_guard_allowed_users": row["bot_guard_allowed_user_ids"] or []

            }

        else:

            await conn.execute('INSERT INTO antigrief_settings (guild_id, target_category_ids, target_channel_ids, exempt_role_ids) VALUES ($1, $2, $3, $4) ON CONFLICT (guild_id) DO NOTHING', guild_id, [], [], [])

            return {"categories": [], "channels": [], "exempt_roles": [], "admin_channel_id": None, "bot_guard_enabled": False, "bot_guard_action": "kick", "bot_guard_allowed_users": []}


def _ng_rule_row_to_dict(r) -> dict:
    return {
        "id": r["id"],
        "guild_id": r["guild_id"],
        "name": r["name"] or "",
        "keywords": list(r["keywords"] or []),
        "categories": list(r["target_category_ids"] or []),
        "channels": list(r["target_channel_ids"] or []),
        "exempt_roles": list(r["exempt_role_ids"] or []),
        "enabled": r["enabled"] if r["enabled"] is not None else True,
    }


async def migrate_legacy_ng_keywords(conn):
    """旧形式（antigrief_settings.ng_keywords）のNGキーワードを NGワードルールへ移行する"""
    async with conn.transaction():
        await conn.execute('''
            INSERT INTO antigrief_ng_rules (guild_id, name, keywords, target_category_ids, target_channel_ids, exempt_role_ids)
            SELECT s.guild_id, 'NGワード（移行）', s.ng_keywords,
                   COALESCE(s.target_category_ids, '{}'), COALESCE(s.target_channel_ids, '{}'), COALESCE(s.exempt_role_ids, '{}')
            FROM antigrief_settings s
            WHERE cardinality(COALESCE(s.ng_keywords, '{}')) > 0
              AND NOT EXISTS (SELECT 1 FROM antigrief_ng_rules r WHERE r.guild_id = s.guild_id)
        ''')
        await conn.execute("UPDATE antigrief_settings SET ng_keywords = '{}' WHERE cardinality(COALESCE(ng_keywords, '{}')) > 0")


async def get_antigrief_ng_rules(guild_id: int) -> list[dict]:
    p = await get_pool(guild_id)
    async with p.acquire() as conn:
        rows = await conn.fetch('SELECT * FROM antigrief_ng_rules WHERE guild_id = $1 ORDER BY id', guild_id)
        return [_ng_rule_row_to_dict(r) for r in rows]


async def get_approved_bot_ids(guild_id: int) -> list[int]:
    p = await get_pool(guild_id)
    async with p.acquire() as conn:
        rows = await conn.fetch('SELECT bot_id FROM antigrief_approved_bots WHERE guild_id = $1', guild_id)
        return [r["bot_id"] for r in rows]


async def add_approved_bot(guild_id: int, bot_id: int, bot_name: str, source: str, approved_by: int | None = None):
    p = await get_pool(guild_id)
    async with p.acquire() as conn:
        await conn.execute('''
            INSERT INTO antigrief_approved_bots (guild_id, bot_id, bot_name, source, approved_by)
            VALUES ($1, $2, $3, $4, $5)
            ON CONFLICT (guild_id, bot_id) DO NOTHING
        ''', guild_id, bot_id, bot_name, source, approved_by)


async def remove_approved_bot(guild_id: int, bot_id: int):
    p = await get_pool(guild_id)
    async with p.acquire() as conn:
        await conn.execute('DELETE FROM antigrief_approved_bots WHERE guild_id = $1 AND bot_id = $2', guild_id, bot_id)


async def get_all_antigrief_settings() -> list[dict]:

    pools = await get_all_configured_pools()

    all_settings = []

    for p in pools:

        try:

            async with p.acquire() as conn:

                rows = await conn.fetch('SELECT guild_id, target_category_ids, target_channel_ids, exempt_role_ids, admin_channel_id FROM antigrief_settings')

                all_settings.extend([

                    {

                        "guild_id": r["guild_id"],

                        "categories": r["target_category_ids"] or [],

                        "channels": r["target_channel_ids"] or [],

                        "exempt_roles": r["exempt_role_ids"] or [],

                                                "admin_channel_id": r["admin_channel_id"]

                    }

                    for r in rows

                ])

        except Exception as e:

            print(f'[DB Error] Failed to fetch antigrief_settings: {e}')

    return all_settings


async def set_antigrief_settings(guild_id: int, category_ids: list[int], channel_ids: list[int], exempt_role_ids: list[int]):

    p = await get_pool(guild_id)

    async with p.acquire() as conn:

        await conn.execute('''

            INSERT INTO antigrief_settings (guild_id, target_category_ids, target_channel_ids, exempt_role_ids)

            VALUES ($1, $2, $3, $4)

            ON CONFLICT (guild_id)

            DO UPDATE SET target_category_ids = $2, target_channel_ids = $3, exempt_role_ids = $4

        ''', guild_id, category_ids, channel_ids, exempt_role_ids)


async def update_antigrief_settings_list(guild_id: int, field_type: str, item_id: int, action: str):

    cfg = await get_antigrief_settings(guild_id)

    if field_type == "categories":

        target = cfg["categories"]

    elif field_type == "channels":

        target = cfg["channels"]

    elif field_type == "exempt_roles":

        target = cfg["exempt_roles"]

    else:

        return


    if action == "add":

        if item_id not in target:

            target.append(item_id)

    elif action == "remove":

        if item_id in target:

            target.remove(item_id)


    await set_antigrief_settings(guild_id, cfg["categories"], cfg["channels"], cfg["exempt_roles"])


async def clear_antigrief_settings_field(guild_id: int, field_name: str):

    cfg = await get_antigrief_settings(guild_id)

    if field_name == "target_category_ids":

        cfg["categories"] = []

    elif field_name == "target_channel_ids":

        cfg["channels"] = []

    elif field_name == "exempt_role_ids":

        cfg["exempt_roles"] = []

    else:

        return


    await set_antigrief_settings(guild_id, cfg["categories"], cfg["channels"], cfg["exempt_roles"])
