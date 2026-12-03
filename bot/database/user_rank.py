"""テキスト・VC のランク（XP・レベル）の加算・リセット・ランキング。"""
from .core import get_pool
from .users import get_user


def get_next_level_xp(level: int) -> int:

    return int(100 * (level ** 1.2) + 100)


async def add_xp(guild_id: int, user_id: int, amount: int, mode: str):

    await get_user(guild_id, user_id)

    field_xp = "tc_xp" if mode == "tc" else "vc_xp"

    field_lv = "tc_level" if mode == "tc" else "vc_level"

    
    p = await get_pool(guild_id)

    async with p.acquire() as conn:

        row = await conn.fetchrow(f'SELECT {field_xp}, {field_lv} FROM users WHERE guild_id = $1 AND user_id = $2', guild_id, user_id)

        current_xp, current_lv = row[0], row[1]

        new_xp = current_xp + amount

        new_lv = current_lv

        leveled_up = False

        while True:

            needed = get_next_level_xp(new_lv)

            if new_xp >= needed:

                new_xp -= needed

                new_lv += 1

                leveled_up = True

            else:

                break

        await conn.execute(f'UPDATE users SET {field_xp} = $1, {field_lv} = $2 WHERE guild_id = $3 AND user_id = $4', new_xp, new_lv, guild_id, user_id)

        return new_lv if leveled_up else None


async def reset_user_rank(guild_id: int, user_id: int):

    p = await get_pool(guild_id)

    async with p.acquire() as conn:

        await conn.execute('''

            UPDATE users 

            SET tc_xp = 0, tc_level = 1, vc_xp = 0, vc_level = 1 

            WHERE guild_id = $1 AND user_id = $2

        ''', guild_id, user_id)


async def get_top_users(guild_id: int, mode: str, limit: int = 10) -> list[dict]:
    p = await get_pool(guild_id)
    async with p.acquire() as conn:
        if mode == "tc":
            rows = await conn.fetch('''
                SELECT user_id, tc_level as level, tc_xp as xp
                FROM users
                WHERE guild_id = $1
                ORDER BY tc_level DESC, tc_xp DESC
                LIMIT $2
            ''', guild_id, limit)
        else:
            rows = await conn.fetch('''
                SELECT user_id, vc_level as level, vc_xp as xp
                FROM users
                WHERE guild_id = $1
                ORDER BY vc_level DESC, vc_xp DESC
                LIMIT $2
            ''', guild_id, limit)
        return [{"user_id": r["user_id"], "level": r["level"], "xp": r["xp"]} for r in rows]
