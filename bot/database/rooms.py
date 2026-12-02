"""部屋（宿・VC）・部屋パネル・自動VC・部屋の価格。"""
import asyncpg
import datetime

from .core import get_all_configured_pools, get_master_pool, get_now_naive, get_pool, pools


async def add_room(channel_id: int, owner_id: int, room_type: str, expire_at: datetime.datetime, trigger_channel_id: int = None, guild_id: int = None):

    p = await get_pool(guild_id)

    async with p.acquire() as conn:

        try:

            await conn.execute('INSERT INTO rooms (channel_id, owner_id, room_type, expire_at, trigger_channel_id, guild_id) VALUES ($1, $2, $3, $4, $5, $6)',
                             channel_id, owner_id, room_type, expire_at, trigger_channel_id, guild_id)

        except asyncpg.UndefinedColumnError:

            await conn.execute('INSERT INTO rooms (channel_id, owner_id, room_type, expire_at, trigger_channel_id) VALUES ($1, $2, $3, $4, $5)',
                             channel_id, owner_id, room_type, expire_at, trigger_channel_id)


async def get_room(channel_id: int, guild_id: int = None):
    """channel_idでroomを取得。guild_idを渡せばそのDBのみを検索し、なければ全DBを検索する。"""

    if guild_id is not None:
        p = await get_pool(guild_id)
        async with p.acquire() as conn:
            row = await conn.fetchrow('SELECT owner_id, room_type, expire_at, trigger_channel_id FROM rooms WHERE channel_id = $1', channel_id)
            if row:
                return {"owner_id": row['owner_id'], "room_type": row['room_type'], "expire_at": row['expire_at'], "trigger_channel_id": row['trigger_channel_id']}
        return None

    # guild_idなし: 全プールを検索して最初にヒットした結果を返す
    for p in await get_all_configured_pools():
        async with p.acquire() as conn:
            row = await conn.fetchrow('SELECT owner_id, room_type, expire_at, trigger_channel_id FROM rooms WHERE channel_id = $1', channel_id)
            if row:
                return {"owner_id": row['owner_id'], "room_type": row['room_type'], "expire_at": row['expire_at'], "trigger_channel_id": row['trigger_channel_id']}

    return None


async def has_room_type(owner_id: int, room_types: list[str], guild_id: int = None) -> bool:

    p = await get_pool(guild_id)

    async with p.acquire() as conn:

        if guild_id is None:

            row = await conn.fetchrow('SELECT 1 FROM rooms WHERE owner_id = $1 AND room_type = ANY($2) LIMIT 1', owner_id, room_types)

        else:

            # guild_id が NULL の古いレコードは、どのギルドのものか判別できないため
            # 互換のために対象に含める(呼び出し側で実チャンネルを確認して補正する)
            try:

                row = await conn.fetchrow(
                    'SELECT 1 FROM rooms WHERE owner_id = $1 AND room_type = ANY($2) AND (guild_id = $3 OR guild_id IS NULL) LIMIT 1',
                    owner_id, room_types, guild_id
                )

            except asyncpg.UndefinedColumnError:

                row = await conn.fetchrow('SELECT 1 FROM rooms WHERE owner_id = $1 AND room_type = ANY($2) LIMIT 1', owner_id, room_types)

        return row is not None


async def get_owned_rooms(owner_id: int, room_types: list[str], guild_id: int = None) -> list[dict]:
    """指定オーナーの部屋レコードを取得する。

    guild_id を指定した場合は、そのギルドのレコードと
    guild_id 未設定(古いレコード)のみを返す。"""

    p = await get_pool(guild_id)

    async with p.acquire() as conn:

        try:

            if guild_id is None:

                rows = await conn.fetch(
                    'SELECT channel_id, owner_id, room_type, expire_at, guild_id FROM rooms WHERE owner_id = $1 AND room_type = ANY($2)',
                    owner_id, room_types
                )

            else:

                rows = await conn.fetch(
                    'SELECT channel_id, owner_id, room_type, expire_at, guild_id FROM rooms WHERE owner_id = $1 AND room_type = ANY($2) AND (guild_id = $3 OR guild_id IS NULL)',
                    owner_id, room_types, guild_id
                )

        except asyncpg.UndefinedColumnError:

            # guild_id カラムのマイグレーションが未適用のDBでも動作するようにする
            rows = await conn.fetch(
                'SELECT channel_id, owner_id, room_type, expire_at FROM rooms WHERE owner_id = $1 AND room_type = ANY($2)',
                owner_id, room_types
            )

        result = []

        for r in rows:

            d = dict(r)

            d.setdefault("guild_id", None)

            result.append(d)

        return result


async def set_room_guild(channel_id: int, guild_id: int):
    """guild_id が未設定の古いレコードに、実チャンネルから判明したギルドIDを補完する。"""

    p = await get_pool(guild_id)

    async with p.acquire() as conn:

        try:

            await conn.execute('UPDATE rooms SET guild_id = $1 WHERE channel_id = $2 AND guild_id IS NULL', guild_id, channel_id)

        except asyncpg.UndefinedColumnError:

            pass


async def remove_room(channel_id: int):

    for p in await get_all_configured_pools():

        await p.execute("DELETE FROM rooms WHERE channel_id = $1", channel_id)


async def extend_room(channel_id: int, new_expire_at: datetime.datetime):

    if new_expire_at.tzinfo:

        new_expire_at = new_expire_at.replace(tzinfo=None)

    p = await get_pool()

    async with p.acquire() as conn:

        await conn.execute('UPDATE rooms SET expire_at = $1 WHERE channel_id = $2', new_expire_at, channel_id)


async def get_all_rooms_for_guild(guild_id: int):

    p = await get_pool(guild_id)

    async with p.acquire() as conn:

        rows = await conn.fetch('SELECT channel_id, owner_id, room_type, expire_at FROM rooms')

        return [{"channel_id": r['channel_id'], "owner_id": r['owner_id'], "room_type": r['room_type'], "expire_at": r['expire_at']} for r in rows]


async def get_expired_rooms():

    all_expired = []

    for p in await get_all_configured_pools():

        try:

            rows = await p.fetch("SELECT channel_id FROM rooms WHERE expire_at < $1", get_now_naive())

            all_expired.extend([row['channel_id'] for row in rows])

        except Exception:

            pass

    return all_expired


async def save_room_panel(guild_id: int, channel_id: int, message_id: int, panel_type: str = 'inn'):

    p = await get_pool(guild_id)

    async with p.acquire() as conn:

        await conn.execute('''

            INSERT INTO room_panels (guild_id, channel_id, message_id, panel_type)

            VALUES ($1, $2, $3, $4)

            ON CONFLICT (guild_id, panel_type)

            DO UPDATE SET channel_id = $2, message_id = $3, created_at = CURRENT_TIMESTAMP

        ''', guild_id, channel_id, message_id, panel_type)


async def get_room_panels(guild_id: int):

    p = await get_pool(guild_id)

    async with p.acquire() as conn:

        rows = await conn.fetch('SELECT channel_id, message_id, panel_type, created_at FROM room_panels WHERE guild_id = $1', guild_id)

        return [dict(r) for r in rows]


async def has_panel_type(guild_id: int, panel_type: str) -> bool:

    p = await get_pool(guild_id)

    try:

        async with p.acquire() as conn:

            row = await conn.fetchrow('SELECT 1 FROM room_panels WHERE guild_id = $1 AND panel_type = $2 LIMIT 1', guild_id, panel_type)

            return row is not None

    except Exception:

        return False


async def delete_room_panel(guild_id: int, panel_type: str):

    p = await get_pool(guild_id)

    async with p.acquire() as conn:

        await conn.execute('DELETE FROM room_panels WHERE guild_id = $1 AND panel_type = $2', guild_id, panel_type)


async def add_auto_vc_trigger(channel_id: int):

    p = await get_pool()

    async with p.acquire() as conn:

        await conn.execute('INSERT INTO auto_vc_triggers (channel_id) VALUES ($1) ON CONFLICT (channel_id) DO NOTHING', channel_id)


async def remove_auto_vc_trigger(channel_id: int):

    p = await get_pool()

    async with p.acquire() as conn:

        await conn.execute('DELETE FROM auto_vc_triggers WHERE channel_id = $1', channel_id)


async def get_auto_vc_triggers() -> list[int]:

    pools = await get_all_configured_pools()

    all_triggers = []

    for p in pools:

        try:

            async with p.acquire() as conn:

                rows = await conn.fetch('SELECT channel_id FROM auto_vc_triggers')

                all_triggers.extend([row['channel_id'] for row in rows])

        except Exception as e:

            print(f'[DB Error] Failed to fetch auto_vc_triggers: {e}')

    return all_triggers


async def save_auto_vc_config(channel_id: int, base_name: str, allow_rename: bool, include_owner_name: bool, use_numbering: bool, allow_limit_change: bool, show_panel: bool, is_invite_only: bool = False, invite_visible_role_ids: list = None, allowed_role_ids: list = None):

    p = await get_pool()

    if invite_visible_role_ids is None:
        invite_visible_role_ids = []
    if allowed_role_ids is None:
        allowed_role_ids = []

    async with p.acquire() as conn:

        await conn.execute('''

            INSERT INTO auto_vc_config (channel_id, base_name, allow_rename, include_owner_name, use_numbering, allow_limit_change, show_panel, is_invite_only, invite_visible_role_ids, allowed_role_ids)

            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)

            ON CONFLICT (channel_id) DO UPDATE SET

                base_name = $2, allow_rename = $3, include_owner_name = $4, use_numbering = $5, allow_limit_change = $6, show_panel = $7, is_invite_only = $8, invite_visible_role_ids = $9, allowed_role_ids = $10

        ''', channel_id, base_name, allow_rename, include_owner_name, use_numbering, allow_limit_change, show_panel, is_invite_only, invite_visible_role_ids, allowed_role_ids)


async def get_auto_vc_config(channel_id: int) -> dict | None:

    p = await get_pool()

    async with p.acquire() as conn:

        row = await conn.fetchrow('SELECT base_name, allow_rename, include_owner_name, use_numbering, allow_limit_change, show_panel, is_invite_only, invite_visible_role_ids, allowed_role_ids, allow_stream FROM auto_vc_config WHERE channel_id = $1', channel_id)

        if row:

            return {

                "base_name": row["base_name"],

                "allow_rename": row["allow_rename"],

                "include_owner_name": row["include_owner_name"],

                "use_numbering": row["use_numbering"],

                "allow_limit_change": row["allow_limit_change"],

                "show_panel": row["show_panel"],

                "is_invite_only": row["is_invite_only"] or False,

                "invite_visible_role_ids": list(row["invite_visible_role_ids"]) if row["invite_visible_role_ids"] else [],
                
                "allowed_role_ids": list(row["allowed_role_ids"]) if row["allowed_role_ids"] else [],

                "allow_stream": row["allow_stream"] is not False

            }

        return None


async def remove_auto_vc_config(channel_id: int):

    p = await get_pool()

    async with p.acquire() as conn:

        await conn.execute('DELETE FROM auto_vc_config WHERE channel_id = $1', channel_id)


async def get_all_auto_vc_configs() -> list[dict]:

    pools = await get_all_configured_pools()

    all_configs = []

    for p in pools:

        try:

            async with p.acquire() as conn:

                rows = await conn.fetch('SELECT channel_id, base_name, allow_rename, include_owner_name, use_numbering, allow_limit_change, show_panel, is_invite_only, invite_visible_role_ids, allowed_role_ids, allow_stream FROM auto_vc_config')

                all_configs.extend([{

                    "channel_id": r["channel_id"],

                    "base_name": r["base_name"],

                    "allow_rename": r["allow_rename"],

                    "include_owner_name": r["include_owner_name"],

                    "use_numbering": r["use_numbering"],

                    "allow_limit_change": r["allow_limit_change"],

                    "show_panel": r["show_panel"],

                    "is_invite_only": r["is_invite_only"] or False,

                    "invite_visible_role_ids": list(r["invite_visible_role_ids"]) if r["invite_visible_role_ids"] else [],

                    "allowed_role_ids": list(r["allowed_role_ids"]) if r["allowed_role_ids"] else [],

                    "allow_stream": r["allow_stream"] is not False

                } for r in rows])

        except Exception as e:

            print(f'[DB Error] Failed to fetch auto_vc_configs: {e}')

    return all_configs


async def get_all_room_prices() -> list[dict]:

    p = await get_pool()

    async with p.acquire() as conn:

        rows = await conn.fetch('SELECT room_type, duration, price FROM room_prices ORDER BY room_type ASC, duration ASC')

        return [{"room_type": r["room_type"], "duration": r["duration"], "price": r["price"]} for r in rows]


async def update_room_price(room_type: str, duration: int, price: int):

    p = await get_pool()

    async with p.acquire() as conn:

        await conn.execute('''

            INSERT INTO room_prices (room_type, duration, price) 

            VALUES ($1, $2, $3)

            ON CONFLICT (room_type, duration) 

            DO UPDATE SET price = EXCLUDED.price

        ''', room_type, duration, price)


async def get_all_role_room_prices() -> dict:

    results = {}

    master = await get_master_pool()

    
    guild_urls = {}

    try:

        rows = await master.fetch("SELECT guild_id, database_url FROM guild_databases")

        for r in rows:

            guild_urls[r['guild_id']] = r['database_url']

    except Exception:

        pass

        
    for g_id, url in guild_urls.items():

        if url not in pools:

            pools[url] = await asyncpg.create_pool(url, statement_cache_size=0, min_size=1, max_size=10)

        p = pools[url]

        try:

            async with p.acquire() as conn:

                db_rows = await conn.fetch('SELECT role_key, room_type, duration, price FROM role_room_prices ORDER BY role_key ASC, room_type ASC, duration ASC')

                results[g_id] = [{"role_key": r["role_key"], "room_type": r["room_type"], "duration": r["duration"], "price": r["price"]} for r in db_rows]

        except Exception:

            pass

            
    try:

        async with master.acquire() as conn:

            master_rows = await conn.fetch('SELECT role_key, room_type, duration, price FROM role_room_prices ORDER BY role_key ASC, room_type ASC, duration ASC')

            results['default'] = [{"role_key": r["role_key"], "room_type": r["room_type"], "duration": r["duration"], "price": r["price"]} for r in master_rows]

    except Exception:

        pass

        
    return results


async def save_role_room_price(role_key: str, room_type: str, duration: int, price: int):

    p = await get_pool()

    async with p.acquire() as conn:

        await conn.execute('''

            INSERT INTO role_room_prices (role_key, room_type, duration, price)

            VALUES ($1, $2, $3, $4)

            ON CONFLICT (role_key, room_type, duration)

            DO UPDATE SET price = EXCLUDED.price

        ''', role_key, room_type, duration, price)


async def delete_role_room_price(role_key: str, room_type: str, duration: int):

    p = await get_pool()

    async with p.acquire() as conn:

        await conn.execute('''

            DELETE FROM role_room_prices

            WHERE role_key = $1 AND room_type = $2 AND duration = $3

        ''', role_key, room_type, duration)
