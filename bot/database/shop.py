"""ショップ（商品・所持アイテム）と福引ガチャ。"""
import datetime

from .core import get_all_configured_pools, get_now_naive, get_pool


async def get_shop_settings(guild_id: int):

    p = await get_pool(guild_id)

    async with p.acquire() as conn:

        row = await conn.fetchrow('SELECT employee_role_id, manager_role_id, inquiry_mention_role_id, inquiry_mention_role_ids FROM shop_settings WHERE guild_id = $1', guild_id)

        if row:

            try:

                inquiry_val = row["inquiry_mention_role_id"]

            except KeyError:

                inquiry_val = None

            try:

                inquiry_vals = row["inquiry_mention_role_ids"]

            except KeyError:

                inquiry_vals = None

            if inquiry_vals is None:

                inquiry_vals = []

            return {

                "employee_role_id": row["employee_role_id"], 

                "manager_role_id": row["manager_role_id"],

                "inquiry_mention_role_id": inquiry_val,

                "inquiry_mention_role_ids": inquiry_vals

            }

        else:

            return {"employee_role_id": None, "manager_role_id": None, "inquiry_mention_role_id": None, "inquiry_mention_role_ids": []}


async def set_shop_settings(guild_id: int, employee_role_id: int, manager_role_id: int, inquiry_mention_role_id: int, inquiry_mention_role_ids: list):

    p = await get_pool(guild_id)

    async with p.acquire() as conn:

        await conn.execute('''

            INSERT INTO shop_settings (guild_id, employee_role_id, manager_role_id, inquiry_mention_role_id, inquiry_mention_role_ids)

            VALUES ($1, $2, $3, $4, $5)

            ON CONFLICT (guild_id) DO UPDATE SET

            employee_role_id = EXCLUDED.employee_role_id,

            manager_role_id = EXCLUDED.manager_role_id,

            inquiry_mention_role_id = EXCLUDED.inquiry_mention_role_id,

            inquiry_mention_role_ids = EXCLUDED.inquiry_mention_role_ids

        ''', guild_id, employee_role_id, manager_role_id, inquiry_mention_role_id, inquiry_mention_role_ids)


async def get_shop_items(guild_id: int):

    p = await get_pool(guild_id)

    async with p.acquire() as conn:

        rows = await conn.fetch('SELECT item_id, name, usage, price, target_role_ids, reward_role_ids, duration_days, is_eval_extend, extend_days FROM shop_items WHERE guild_id = $1 ORDER BY item_id ASC', guild_id)

        return [dict(r) for r in rows]


async def get_shop_item(item_id: int):

    p = await get_pool()

    async with p.acquire() as conn:

        row = await conn.fetchrow('SELECT item_id, guild_id, name, usage, price, target_role_ids, reward_role_ids, duration_days, is_eval_extend, extend_days FROM shop_items WHERE item_id = $1', item_id)

        return dict(row) if row else None


async def add_shop_item(guild_id: int, name: str, usage: str, price: int, target_role_ids: list = None, reward_role_ids: list = None, duration_days: int = None, is_eval_extend: bool = False, extend_days: int = None) -> int:
    if target_role_ids is None: target_role_ids = []
    if reward_role_ids is None: reward_role_ids = []

    p = await get_pool(guild_id)

    async with p.acquire() as conn:

        row = await conn.fetchrow('''

            INSERT INTO shop_items (guild_id, name, usage, price, target_role_ids, reward_role_ids, duration_days, is_eval_extend, extend_days)

            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)

            RETURNING item_id

        ''', guild_id, name, usage, price, target_role_ids, reward_role_ids, duration_days, is_eval_extend, extend_days)

        return dict(row)["item_id"] if row else None


async def update_shop_item(item_id: int, name: str, usage: str, price: int, target_role_ids: list = None, reward_role_ids: list = None, duration_days: int = None, is_eval_extend: bool = False, extend_days: int = None):

    if target_role_ids is None: target_role_ids = []

    if reward_role_ids is None: reward_role_ids = []

    p = await get_pool()

    async with p.acquire() as conn:

        await conn.execute('''

            UPDATE shop_items SET name = $1, usage = $2, price = $3, target_role_ids = $4, reward_role_ids = $5, duration_days = $6, is_eval_extend = $7, extend_days = $8 WHERE item_id = $9

        ''', name, usage, price, target_role_ids, reward_role_ids, duration_days, is_eval_extend, extend_days, item_id)


async def delete_shop_item(item_id: int):

    p = await get_pool()

    async with p.acquire() as conn:

        await conn.execute('DELETE FROM shop_items WHERE item_id = $1', item_id)


async def add_user_item(user_id: int, item_id: int, expire_at: datetime.datetime = None):

    p = await get_pool()

    async with p.acquire() as conn:

        await conn.execute('''

            INSERT INTO user_items (user_id, item_id, expire_at, role_removed) 

            VALUES ($1, $2, $3, FALSE)

        ''', user_id, item_id, expire_at)


async def get_user_items(user_id: int):

    p = await get_pool()

    async with p.acquire() as conn:

        rows = await conn.fetch('SELECT * FROM user_items WHERE user_id = $1', user_id)

        return [dict(r) for r in rows]


async def get_expired_user_items():

    all_expired = []

    for p in await get_all_configured_pools():

        try:

            # 期限切れロールの剥奪（cogs/shop.py の check_expired_roles）には guild_id と reward_role_ids が要るので商品と結合する

            rows = await p.fetch("SELECT ui.id, ui.user_id, ui.item_id, si.guild_id, si.reward_role_ids FROM user_items ui JOIN shop_items si ON si.item_id = ui.item_id WHERE ui.expire_at < $1 AND COALESCE(ui.role_removed, FALSE) = FALSE", get_now_naive())

            all_expired.extend([dict(row) for row in rows])

        except Exception:

            pass

    return all_expired


async def mark_user_item_role_removed(user_item_id: int):
    for p in await get_all_configured_pools():
        try:
            await p.execute("UPDATE user_items SET role_removed = TRUE WHERE id = $1", user_item_id)
        except Exception:
            pass


async def get_gacha_settings(guild_id: int) -> dict:
    p = await get_pool(guild_id)
    async with p.acquire() as conn:
        row = await conn.fetchrow(
            'SELECT allowed_role_ids, pull_cost, is_enabled, panel_channel_id FROM gacha_settings WHERE guild_id = $1',
            guild_id
        )
        if row:
            return {
                "allowed_role_ids": [str(r) for r in (row["allowed_role_ids"] or [])],
                "pull_cost": row["pull_cost"],
                "is_enabled": row["is_enabled"],
                "panel_channel_id": str(row["panel_channel_id"]) if row["panel_channel_id"] else "",
            }
        return {"allowed_role_ids": [], "pull_cost": 0, "is_enabled": True, "panel_channel_id": ""}


async def save_gacha_settings(guild_id: int, allowed_role_ids: list[int], pull_cost: int, is_enabled: bool, panel_channel_id: int = None):
    p = await get_pool(guild_id)
    async with p.acquire() as conn:
        await conn.execute('''
            INSERT INTO gacha_settings (guild_id, allowed_role_ids, pull_cost, is_enabled, panel_channel_id)
            VALUES ($1, $2, $3, $4, $5)
            ON CONFLICT (guild_id) DO UPDATE
            SET allowed_role_ids = $2, pull_cost = $3, is_enabled = $4, panel_channel_id = $5
        ''', guild_id, allowed_role_ids, pull_cost, is_enabled, panel_channel_id)


async def get_gacha_prizes(guild_id: int) -> list[dict]:
    p = await get_pool(guild_id)
    async with p.acquire() as conn:
        rows = await conn.fetch(
            'SELECT id, prize_number, prize_name, weight, reward_coins, reward_role_id, reward_role_duration_days FROM gacha_prizes WHERE guild_id = $1 ORDER BY prize_number ASC',
            guild_id
        )
        return [dict(r) for r in rows]


async def replace_gacha_prizes(guild_id: int, prizes: list[dict]):
    """ダッシュボードからの保存時、その guild の景品リストを丸ごと入れ替える"""
    p = await get_pool(guild_id)
    async with p.acquire() as conn:
        async with conn.transaction():
            await conn.execute('DELETE FROM gacha_prizes WHERE guild_id = $1', guild_id)
            for prize in prizes:
                await conn.execute('''
                    INSERT INTO gacha_prizes (guild_id, prize_number, prize_name, weight, reward_coins, reward_role_id, reward_role_duration_days)
                    VALUES ($1, $2, $3, $4, $5, $6, $7)
                ''', guild_id, prize["prize_number"], prize["prize_name"], prize.get("weight", 1),
                    prize.get("reward_coins", 0), prize.get("reward_role_id"), prize.get("reward_role_duration_days", 0))


async def add_gacha_history(guild_id: int, user_id: int, prize_id: int, prize_number: int, prize_name: str):
    p = await get_pool(guild_id)
    async with p.acquire() as conn:
        await conn.execute('''
            INSERT INTO gacha_history (guild_id, user_id, prize_id, prize_number, prize_name)
            VALUES ($1, $2, $3, $4, $5)
        ''', guild_id, user_id, prize_id, prize_number, prize_name)


async def add_gacha_user_role(guild_id: int, user_id: int, role_id: int, duration_days: int, prize_id: int = None) -> datetime.datetime:
    """有効期限付きロールのレコードを追加または既存期限を延長する"""
    now = get_now_naive()
    p = await get_pool(guild_id)
    async with p.acquire() as conn:
        existing = await conn.fetchrow('''
            SELECT id, expires_at FROM gacha_user_roles
            WHERE guild_id = $1 AND user_id = $2 AND role_id = $3 AND role_removed = FALSE AND expires_at > $4
            ORDER BY expires_at DESC LIMIT 1
        ''', guild_id, user_id, role_id, now)

        if existing:
            base_time = max(existing['expires_at'], now)
            new_expires_at = base_time + datetime.timedelta(days=duration_days)
            await conn.execute('''
                UPDATE gacha_user_roles
                SET expires_at = $1, prize_id = COALESCE($2, prize_id)
                WHERE id = $3
            ''', new_expires_at, prize_id, existing['id'])
            return new_expires_at
        else:
            new_expires_at = now + datetime.timedelta(days=duration_days)
            await conn.execute('''
                INSERT INTO gacha_user_roles (guild_id, user_id, role_id, prize_id, expires_at, role_removed)
                VALUES ($1, $2, $3, $4, $5, FALSE)
            ''', guild_id, user_id, role_id, prize_id, new_expires_at)
            return new_expires_at


async def get_expired_gacha_user_roles() -> list[dict]:
    """期限切れになった福引ロールを全設定プールから取得"""
    now = get_now_naive()
    all_expired = []
    for p in await get_all_configured_pools():
        try:
            rows = await p.fetch('''
                SELECT id, guild_id, user_id, role_id, prize_id, expires_at
                FROM gacha_user_roles
                WHERE expires_at < $1 AND role_removed = FALSE
            ''', now)
            all_expired.extend([dict(r) for r in rows])
        except Exception:
            pass
    return all_expired


async def mark_gacha_user_role_removed(record_id: int):
    """ロール剥奪完了フラグを更新"""
    for p in await get_all_configured_pools():
        try:
            await p.execute('UPDATE gacha_user_roles SET role_removed = TRUE WHERE id = $1', record_id)
        except Exception:
            pass
