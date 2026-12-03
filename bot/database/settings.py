"""Bot の設定値・ログ送信先・コマンドの有効/無効・死活監視。"""
import json

from .core import get_all_configured_pools, get_master_pool, get_pool


async def save_setting(guild_id: int, key: str, value):

    p = await get_pool(guild_id)

    val_json = json.dumps(value)

    async with p.acquire() as conn:

        await conn.execute('''

            INSERT INTO bot_settings (guild_id, setting_key, setting_value)

            VALUES ($1, $2, $3)

            ON CONFLICT (guild_id, setting_key)

            DO UPDATE SET setting_value = $3

        ''', guild_id, key, val_json)


async def get_setting_value(guild_id: int, key: str):
    """bot_settings の値を1件だけ DB から直接読む（JSON をそのまま返す。無ければ None）。"""
    p = await get_pool(guild_id)
    async with p.acquire() as conn:
        raw = await conn.fetchval(
            'SELECT setting_value FROM bot_settings WHERE guild_id = $1 AND setting_key = $2', guild_id, key)
    if raw is None:
        return None
    try:
        return json.loads(raw)
    except (TypeError, ValueError):
        return raw


async def load_settings() -> dict:

    settings = {}

    for p in await get_all_configured_pools():

        try:

            rows = await p.fetch("SELECT guild_id, setting_key, setting_value FROM bot_settings")

            for row in rows:

                g_id = row['guild_id']

                if g_id not in settings:

                    settings[g_id] = {}

                try:

                    val = json.loads(row['setting_value'])

                    if isinstance(val, list):

                        val = [int(v) if isinstance(v, str) and v.isdigit() else v for v in val]

                    elif isinstance(val, str) and val.isdigit():

                        val = int(val)

                    settings[g_id][row['setting_key']] = val

                except (ValueError, TypeError):

                    settings[g_id][row['setting_key']] = row['setting_value']

        except Exception:

            pass

    return settings


async def set_log_channel(guild_id: int, log_type: str, channel_id: int):

    p = await get_pool(guild_id)

    async with p.acquire() as conn:

        await conn.execute('''

            INSERT INTO log_settings (guild_id, log_type, channel_id)

            VALUES ($1, $2, $3)

            ON CONFLICT (guild_id, log_type)

            DO UPDATE SET channel_id = $3

        ''', guild_id, log_type, channel_id)


async def save_log_channel(guild_id: int, log_type: str, channel_id: int):

    await set_log_channel(guild_id, log_type, channel_id)


async def get_log_channel(guild_id: int, log_type: str) -> int:

    p = await get_pool(guild_id)

    async with p.acquire() as conn:

        row = await conn.fetchrow('SELECT channel_id, is_enabled FROM log_settings WHERE guild_id = $1 AND log_type = $2', guild_id, log_type)

        if row and (row['is_enabled'] is None or row['is_enabled']):

            return row['channel_id']

        return None


async def get_all_log_settings(guild_id: int) -> dict:

    p = await get_pool(guild_id)

    async with p.acquire() as conn:

        rows = await conn.fetch('SELECT log_type, channel_id FROM log_settings WHERE guild_id = $1', guild_id)

        return {row['log_type']: row['channel_id'] for row in rows}


async def remove_log_channel(guild_id: int, log_type: str):

    p = await get_pool(guild_id)

    async with p.acquire() as conn:

        await conn.execute('DELETE FROM log_settings WHERE guild_id = $1 AND log_type = $2', guild_id, log_type)


async def update_available_commands(commands_to_sync: list):
    p = await get_master_pool()
    async with p.acquire() as conn:
        valid_names = [cmd['name'] for cmd in commands_to_sync]
        if valid_names:
            await conn.execute('''
                DELETE FROM available_commands WHERE NOT (command_name = ANY($1::text[]))
            ''', valid_names)
        for cmd in commands_to_sync:
            await conn.execute('''
                INSERT INTO available_commands (command_name, description, category)
                VALUES ($1, $2, $3)
                ON CONFLICT (command_name) DO UPDATE
                SET description = EXCLUDED.description, category = EXCLUDED.category
            ''', cmd['name'], cmd['description'], cmd['category'])


async def is_command_enabled(guild_id: int, command_name: str) -> bool:
    if guild_id is None:
        return True

    pool = await get_pool(guild_id)
    if not pool:
        return True

    async with pool.acquire() as conn:
        row = await conn.fetchrow('''
            SELECT is_enabled FROM command_settings
            WHERE guild_id = $1 AND (command_name = $2 OR command_name = $3)
            ORDER BY is_enabled ASC LIMIT 1
        ''', guild_id, command_name, f'/{command_name}')

        if row is not None:
            return row['is_enabled']

        return True


# Bot Heartbeat
async def update_heartbeat(guild_id: int):
    pool = await get_pool(guild_id)
    async with pool.acquire() as conn:
        await conn.execute('''
            CREATE TABLE IF NOT EXISTS bot_heartbeat (
                guild_id BIGINT PRIMARY KEY,
                last_seen_at TIMESTAMP NOT NULL
            )
        ''')
        await conn.execute('''
            INSERT INTO bot_heartbeat (guild_id, last_seen_at)
            VALUES ($1, CURRENT_TIMESTAMP AT TIME ZONE 'UTC')
            ON CONFLICT (guild_id) DO UPDATE SET last_seen_at = CURRENT_TIMESTAMP AT TIME ZONE 'UTC'
        ''', guild_id)


async def get_heartbeat(guild_id: int) -> dict | None:
    pool = await get_pool(guild_id)
    async with pool.acquire() as conn:
        try:
            row = await conn.fetchrow(
                'SELECT last_seen_at FROM bot_heartbeat WHERE guild_id = $1',
                guild_id
            )
            if row:
                return {"last_seen_at": row['last_seen_at']}
            return None
        except Exception:
            return None
