"""ランク・レベル報酬・VCコイン・VC滞在時間の設定。"""

from .core import get_all_configured_pools, get_pool


async def add_level_role_reward(guild_id: int, level_type: str, level: int, role_id: int, condition_role_id: int = None):

    p = await get_pool(guild_id)

    async with p.acquire() as conn:

        await conn.execute('''

            INSERT INTO level_role_rewards (guild_id, level_type, level, role_id, condition_role_id)

            VALUES ($1, $2, $3, $4, $5)

            ON CONFLICT (guild_id, level_type, level, role_id, condition_role_id) DO NOTHING

        ''', guild_id, level_type, level, role_id, condition_role_id)


async def get_level_role_rewards(guild_id: int, level_type: str = None) -> list[dict]:

    p = await get_pool(guild_id)

    async with p.acquire() as conn:

        if level_type:

            rows = await conn.fetch('''

                SELECT level_type, level, role_id, condition_role_id 

                FROM level_role_rewards 

                WHERE guild_id = $1 AND level_type = $2 

                ORDER BY level ASC

            ''', guild_id, level_type)

        else:

            rows = await conn.fetch('''

                SELECT level_type, level, role_id, condition_role_id 

                FROM level_role_rewards 

                WHERE guild_id = $1

                ORDER BY level_type ASC, level ASC

            ''', guild_id)

        return [{"level_type": r["level_type"], "level": r["level"], "role_id": r["role_id"], "condition_role_id": r["condition_role_id"]} for r in rows]


async def remove_level_role_reward(guild_id: int, level_type: str, level: int, role_id: int, condition_role_id: int = None):

    p = await get_pool(guild_id)

    async with p.acquire() as conn:

        await conn.execute('''

            DELETE FROM level_role_rewards 

            WHERE guild_id = $1 AND level_type = $2 AND level = $3 AND role_id = $4 AND condition_role_id IS NOT DISTINCT FROM $5

        ''', guild_id, level_type, level, role_id, condition_role_id)


async def get_rank_settings(guild_id: int) -> dict:

    p = await get_pool(guild_id)

    async with p.acquire() as conn:

        row = await conn.fetchrow('SELECT whitelist_channel_ids, blacklist_channel_ids, whitelist_category_ids, blacklist_category_ids, enable_exclude_rank_role, exclude_rank_role_ids, ephemeral_rank_commands FROM rank_settings WHERE guild_id = $1', guild_id)

        if row:
            return {
                "whitelist": row["whitelist_channel_ids"] or [],
                "blacklist": row["blacklist_channel_ids"] or [],
                "categories": row["whitelist_category_ids"] or [],
                "blacklist_categories": row["blacklist_category_ids"] or [],
                "enable_exclude_rank_role": row["enable_exclude_rank_role"],
                "exclude_rank_role_ids": row["exclude_rank_role_ids"] or [],
                "ephemeral_rank_commands": row["ephemeral_rank_commands"]
            }
        else:
            await conn.execute('INSERT INTO rank_settings (guild_id, whitelist_channel_ids, blacklist_channel_ids, whitelist_category_ids, blacklist_category_ids, enable_exclude_rank_role, exclude_rank_role_ids, ephemeral_rank_commands) VALUES ($1, $2, $3, $4, $5, FALSE, \'{}\', FALSE) ON CONFLICT (guild_id) DO NOTHING', guild_id, [], [], [], [])
            return {"whitelist": [], "blacklist": [], "categories": [], "blacklist_categories": [], "enable_exclude_rank_role": False, "exclude_rank_role_ids": [], "ephemeral_rank_commands": False}


async def toggle_ephemeral_rank_commands(guild_id: int) -> bool:
    p = await get_pool(guild_id)
    async with p.acquire() as conn:
        row = await conn.fetchrow('SELECT ephemeral_rank_commands FROM rank_settings WHERE guild_id = $1', guild_id)
        if not row:
            await conn.execute('INSERT INTO rank_settings (guild_id, whitelist_channel_ids, blacklist_channel_ids, whitelist_category_ids, blacklist_category_ids, ephemeral_rank_commands) VALUES ($1, $2, $3, $4, $5, TRUE) ON CONFLICT (guild_id) DO NOTHING', guild_id, [], [], [], [])
            return True
        else:
            new_val = not row['ephemeral_rank_commands']
            await conn.execute('UPDATE rank_settings SET ephemeral_rank_commands = $2 WHERE guild_id = $1', guild_id, new_val)
            return new_val


async def get_all_rank_settings() -> list[dict]:

    pools = await get_all_configured_pools()

    all_settings = []

    for p in pools:

        try:

            async with p.acquire() as conn:

                rows = await conn.fetch('SELECT guild_id, whitelist_channel_ids, blacklist_channel_ids, whitelist_category_ids, blacklist_category_ids FROM rank_settings')

                all_settings.extend([

                    {

                        "guild_id": r["guild_id"],

                        "whitelist": r["whitelist_channel_ids"] or [],

                        "blacklist": r["blacklist_channel_ids"] or [],

                        "categories": r["whitelist_category_ids"] or [],

                        "blacklist_categories": r["blacklist_category_ids"] or []

                    }

                    for r in rows

                ])

        except Exception as e:

            print(f'[DB Error] Failed to fetch rank_settings: {e}')

    return all_settings


async def set_rank_settings(guild_id: int, whitelist_ids: list[int], blacklist_ids: list[int], category_ids: list[int], blacklist_category_ids: list[int]):

    p = await get_pool(guild_id)

    async with p.acquire() as conn:

        await conn.execute('''

            INSERT INTO rank_settings (guild_id, whitelist_channel_ids, blacklist_channel_ids, whitelist_category_ids, blacklist_category_ids, enable_exclude_rank_role, exclude_rank_role_ids)

            VALUES ($1, $2, $3, $4, $5, $6, $7)

            ON CONFLICT (guild_id)

            DO UPDATE SET whitelist_channel_ids = $2, blacklist_channel_ids = $3, whitelist_category_ids = $4, blacklist_category_ids = $5

        ''', guild_id, whitelist_ids, blacklist_ids, category_ids, blacklist_category_ids, False, [])


async def get_vc_coins_settings(guild_id: int) -> dict:

    p = await get_pool(guild_id)

    async with p.acquire() as conn:

        try:
            row = await conn.fetchrow('SELECT is_enabled, whitelist_channel_ids, blacklist_channel_ids, whitelist_category_ids, blacklist_category_ids, enable_exclude_rank_role, exclude_rank_role_ids, use_common_reward, role_scope_per_rule, stack_multiple_roles, common_reward_amount, common_reward_interval FROM vc_coins_settings WHERE guild_id = $1', guild_id)
        except Exception:
            try:
                await conn.execute('ALTER TABLE vc_coins_settings ADD COLUMN IF NOT EXISTS is_enabled BOOLEAN NOT NULL DEFAULT FALSE')
                row = await conn.fetchrow('SELECT is_enabled, whitelist_channel_ids, blacklist_channel_ids, whitelist_category_ids, blacklist_category_ids, enable_exclude_rank_role, exclude_rank_role_ids, use_common_reward, role_scope_per_rule, stack_multiple_roles, common_reward_amount, common_reward_interval FROM vc_coins_settings WHERE guild_id = $1', guild_id)
            except Exception:
                row = await conn.fetchrow('SELECT whitelist_channel_ids, blacklist_channel_ids, whitelist_category_ids, blacklist_category_ids, enable_exclude_rank_role, exclude_rank_role_ids FROM vc_coins_settings WHERE guild_id = $1', guild_id)

        try:
            role_rows = await conn.fetch('SELECT role_id, reward_amount, reward_interval, is_whitelist_mode, whitelist_channel_ids, blacklist_channel_ids, whitelist_category_ids, blacklist_category_ids FROM vc_coins_role_rewards WHERE guild_id = $1', guild_id)
        except Exception:
            role_rows = []

        role_rewards = [
            {
                "role_id": r["role_id"],
                "reward_amount": r["reward_amount"],
                "reward_interval": r["reward_interval"],
                "is_whitelist_mode": r["is_whitelist_mode"],
                "whitelist": r["whitelist_channel_ids"] or [],
                "blacklist": r["blacklist_channel_ids"] or [],
                "categories": r["whitelist_category_ids"] or [],
                "blacklist_categories": r["blacklist_category_ids"] or [],
            }
            for r in role_rows
        ]

        if row:

            def _get(key, default):
                try:
                    return row[key] if key in row and row[key] is not None else default
                except Exception:
                    return default

            return {

                "is_enabled": row["is_enabled"] if "is_enabled" in row and row["is_enabled"] is not None else False,

                "whitelist": row["whitelist_channel_ids"] or [],

                "blacklist": row["blacklist_channel_ids"] or [],

                "categories": row["whitelist_category_ids"] or [],

                "blacklist_categories": row["blacklist_category_ids"] or [],
                "enable_exclude_rank_role": row.get("enable_exclude_rank_role", False) if hasattr(row, "get") else (row["enable_exclude_rank_role"] if "enable_exclude_rank_role" in row else False),
                "exclude_rank_role_ids": row.get("exclude_rank_role_ids", []) if hasattr(row, "get") else (row["exclude_rank_role_ids"] if "exclude_rank_role_ids" in row else []),
                "use_common_reward": _get("use_common_reward", True),
                "role_scope_per_rule": _get("role_scope_per_rule", False),
                "stack_multiple_roles": _get("stack_multiple_roles", False),
                "common_reward_amount": _get("common_reward_amount", 100),
                "common_reward_interval": _get("common_reward_interval", 10),
                "role_rewards": role_rewards,

            }

        else:

            await conn.execute('INSERT INTO vc_coins_settings (guild_id, is_enabled, whitelist_channel_ids, blacklist_channel_ids, whitelist_category_ids, blacklist_category_ids, enable_exclude_rank_role, exclude_rank_role_ids) VALUES ($1, $2, $3, $4, $5, $6, $7, $8) ON CONFLICT (guild_id) DO NOTHING', guild_id, False, [], [], [], [], False, [])

            return {"is_enabled": False, "whitelist": [], "blacklist": [], "categories": [], "blacklist_categories": [], "enable_exclude_rank_role": False, "exclude_rank_role_ids": [], "use_common_reward": True, "role_scope_per_rule": False, "stack_multiple_roles": False, "common_reward_amount": 100, "common_reward_interval": 10, "role_rewards": []}


async def get_all_vc_coins_settings() -> list[dict]:

    pools = await get_all_configured_pools()

    all_settings = []

    for p in pools:

        try:

            async with p.acquire() as conn:

                try:
                    rows = await conn.fetch('SELECT guild_id, is_enabled, whitelist_channel_ids, blacklist_channel_ids, whitelist_category_ids, blacklist_category_ids, use_common_reward, role_scope_per_rule, stack_multiple_roles, common_reward_amount, common_reward_interval FROM vc_coins_settings')
                except Exception:
                    rows = await conn.fetch('SELECT guild_id, whitelist_channel_ids, blacklist_channel_ids, whitelist_category_ids, blacklist_category_ids FROM vc_coins_settings')

                try:
                    role_rows = await conn.fetch('SELECT guild_id, role_id, reward_amount, reward_interval, is_whitelist_mode, whitelist_channel_ids, blacklist_channel_ids, whitelist_category_ids, blacklist_category_ids FROM vc_coins_role_rewards')
                except Exception:
                    role_rows = []

                role_rewards_by_guild: dict = {}
                for rr in role_rows:
                    role_rewards_by_guild.setdefault(rr["guild_id"], []).append({
                        "role_id": rr["role_id"],
                        "reward_amount": rr["reward_amount"],
                        "reward_interval": rr["reward_interval"],
                        "is_whitelist_mode": rr["is_whitelist_mode"],
                        "whitelist": rr["whitelist_channel_ids"] or [],
                        "blacklist": rr["blacklist_channel_ids"] or [],
                        "categories": rr["whitelist_category_ids"] or [],
                        "blacklist_categories": rr["blacklist_category_ids"] or [],
                    })

                def _rget(r, key, default):
                    try:
                        return r[key] if key in r and r[key] is not None else default
                    except Exception:
                        return default

                all_settings.extend([

                    {

                        "guild_id": r["guild_id"],

                        "is_enabled": r["is_enabled"] if "is_enabled" in r and r["is_enabled"] is not None else False,

                        "whitelist": r["whitelist_channel_ids"] or [],

                        "blacklist": r["blacklist_channel_ids"] or [],

                        "categories": r["whitelist_category_ids"] or [],

                        "blacklist_categories": r["blacklist_category_ids"] or [],

                        "use_common_reward": _rget(r, "use_common_reward", True),

                        "role_scope_per_rule": _rget(r, "role_scope_per_rule", False),

                        "stack_multiple_roles": _rget(r, "stack_multiple_roles", False),

                        "common_reward_amount": _rget(r, "common_reward_amount", 100),

                        "common_reward_interval": _rget(r, "common_reward_interval", 10),

                        "role_rewards": role_rewards_by_guild.get(r["guild_id"], []),

                    }

                    for r in rows

                ])

        except Exception as e:

            print(f'[DB Error] Failed to fetch vc_coins_settings: {e}')

    return all_settings


async def set_vc_coins_settings(guild_id: int, whitelist_ids: list[int], blacklist_ids: list[int], category_ids: list[int], blacklist_category_ids: list[int]):

    p = await get_pool(guild_id)

    async with p.acquire() as conn:

        await conn.execute('''

            INSERT INTO vc_coins_settings (guild_id, whitelist_channel_ids, blacklist_channel_ids, whitelist_category_ids, blacklist_category_ids, enable_exclude_rank_role, exclude_rank_role_ids)

            VALUES ($1, $2, $3, $4, $5, $6, $7)

            ON CONFLICT (guild_id)

            DO UPDATE SET whitelist_channel_ids = $2, blacklist_channel_ids = $3, whitelist_category_ids = $4, blacklist_category_ids = $5

        ''', guild_id, whitelist_ids, blacklist_ids, category_ids, blacklist_category_ids, False, [])


async def add_vc_duration(guild_id: int, user_id: int, category_id: int, seconds: int):

    p = await get_pool(guild_id)

    async with p.acquire() as conn:

        await conn.execute('''

            INSERT INTO user_vc_durations (guild_id, user_id, category_id, duration_seconds)

            VALUES ($1, $2, $3, $4)

            ON CONFLICT (guild_id, user_id, category_id)

            DO UPDATE SET duration_seconds = user_vc_durations.duration_seconds + $4

        ''', guild_id, user_id, category_id, seconds)


async def get_vc_duration_for_categories(user_id: int, category_ids: list[int]) -> int:

    if not category_ids:

        return 0

    p = await get_pool()

    async with p.acquire() as conn:

        row = await conn.fetchrow('''

            SELECT SUM(duration_seconds) FROM user_vc_durations

            WHERE user_id = $1 AND category_id = ANY($2)

        ''', user_id, category_ids)

        return row[0] if row and row[0] is not None else 0


async def update_rank_settings_list(guild_id: int, field_type: str, item_id: int, action: str):

    p = await get_pool(guild_id)

    async with p.acquire() as conn:

        row = await conn.fetchrow('SELECT whitelist_channel_ids, blacklist_channel_ids, whitelist_category_ids, blacklist_category_ids, enable_exclude_rank_role, exclude_rank_role_ids FROM rank_settings WHERE guild_id = $1', guild_id)

        if not row:

            await conn.execute('INSERT INTO rank_settings (guild_id, whitelist_channel_ids, blacklist_channel_ids, whitelist_category_ids, blacklist_category_ids, enable_exclude_rank_role, exclude_rank_role_ids) VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT (guild_id) DO NOTHING', guild_id, [], [], [], [], False, [])

            wl_ch, bl_ch, wl_cat, bl_cat = [], [], [], []

        else:

            wl_ch = row["whitelist_channel_ids"] or []

            bl_ch = row["blacklist_channel_ids"] or []

            wl_cat = row["whitelist_category_ids"] or []

            bl_cat = row["blacklist_category_ids"] or []


        if field_type == "whitelist_channels":

            target_list = wl_ch

        elif field_type == "blacklist_channels":

            target_list = bl_ch

        elif field_type == "whitelist_categories":

            target_list = wl_cat

        elif field_type == "blacklist_categories":

            target_list = bl_cat

        else:

            return


        if action == "add":

            if item_id not in target_list:

                target_list.append(item_id)

        elif action == "remove":

            if item_id in target_list:

                target_list.remove(item_id)


        await conn.execute('''

            UPDATE rank_settings

            SET whitelist_channel_ids = $2, blacklist_channel_ids = $3, whitelist_category_ids = $4, blacklist_category_ids = $5

            WHERE guild_id = $1

        ''', guild_id, wl_ch, bl_ch, wl_cat, bl_cat)


async def clear_rank_settings_field(guild_id: int, field_name: str):

    p = await get_pool(guild_id)

    async with p.acquire() as conn:

        if field_name in ["whitelist_channel_ids", "blacklist_channel_ids", "whitelist_category_ids", "blacklist_category_ids"]:

            await conn.execute(f'UPDATE rank_settings SET {field_name} = $2 WHERE guild_id = $1', guild_id, [])


async def update_vc_coins_settings_list(guild_id: int, field_type: str, item_id: int, action: str):

    p = await get_pool(guild_id)

    async with p.acquire() as conn:

        row = await conn.fetchrow('SELECT whitelist_channel_ids, blacklist_channel_ids, whitelist_category_ids, blacklist_category_ids FROM vc_coins_settings WHERE guild_id = $1', guild_id)

        if not row:

            await conn.execute('INSERT INTO vc_coins_settings (guild_id, whitelist_channel_ids, blacklist_channel_ids, whitelist_category_ids, blacklist_category_ids, enable_exclude_rank_role, exclude_rank_role_ids) VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT (guild_id) DO NOTHING', guild_id, [], [], [], [], False, [])

            wl_ch, bl_ch, wl_cat, bl_cat = [], [], [], []

        else:

            wl_ch = row["whitelist_channel_ids"] or []

            bl_ch = row["blacklist_channel_ids"] or []

            wl_cat = row["whitelist_category_ids"] or []

            bl_cat = row["blacklist_category_ids"] or []


        if field_type == "whitelist_channels":

            target_list = wl_ch

        elif field_type == "blacklist_channels":

            target_list = bl_ch

        elif field_type == "whitelist_categories":

            target_list = wl_cat

        elif field_type == "blacklist_categories":

            target_list = bl_cat

        else:

            return


        if action == "add":

            if item_id not in target_list:

                target_list.append(item_id)

        elif action == "remove":

            if item_id in target_list:

                target_list.remove(item_id)


        await conn.execute('''

            UPDATE vc_coins_settings

            SET whitelist_channel_ids = $2, blacklist_channel_ids = $3, whitelist_category_ids = $4, blacklist_category_ids = $5

            WHERE guild_id = $1

        ''', guild_id, wl_ch, bl_ch, wl_cat, bl_cat)


async def clear_vc_coins_settings_field(guild_id: int, field_name: str):

    p = await get_pool(guild_id)

    async with p.acquire() as conn:

        if field_name in ["whitelist_channel_ids", "blacklist_channel_ids", "whitelist_category_ids", "blacklist_category_ids"]:

            await conn.execute(f'UPDATE vc_coins_settings SET {field_name} = $2 WHERE guild_id = $1', guild_id, [])


async def add_level_coin_reward(guild_id: int, level_type: str, level: int, coins: int, condition_role_id: int = None):
    p = await get_pool(guild_id)
    async with p.acquire() as conn:
        await conn.execute('''
            INSERT INTO level_coin_rewards (guild_id, level_type, level, coins, condition_role_id)
            VALUES ($1, $2, $3, $4, $5)
            ON CONFLICT (guild_id, level_type, level, condition_role_id)
            DO UPDATE SET coins = EXCLUDED.coins
        ''', guild_id, level_type, level, coins, condition_role_id)


async def get_level_coin_rewards(guild_id: int, level_type: str = None) -> list[dict]:
    p = await get_pool(guild_id)
    async with p.acquire() as conn:
        if level_type:
            rows = await conn.fetch('''
                SELECT level_type, level, coins, condition_role_id 
                FROM level_coin_rewards 
                WHERE guild_id = $1 AND level_type = $2 
                ORDER BY level ASC
            ''', guild_id, level_type)
        else:
            rows = await conn.fetch('''
                SELECT level_type, level, coins, condition_role_id 
                FROM level_coin_rewards 
                WHERE guild_id = $1
                ORDER BY level_type ASC, level ASC
            ''', guild_id)
        return [{"level_type": r["level_type"], "level": r["level"], "coins": r["coins"], "condition_role_id": r["condition_role_id"]} for r in rows]


async def remove_level_coin_reward(guild_id: int, level_type: str, level: int, condition_role_id: int = None):
    p = await get_pool(guild_id)
    async with p.acquire() as conn:
        await conn.execute('''
            DELETE FROM level_coin_rewards 
            WHERE guild_id = $1 AND level_type = $2 AND level = $3 AND condition_role_id IS NOT DISTINCT FROM $4
        ''', guild_id, level_type, level, condition_role_id)
