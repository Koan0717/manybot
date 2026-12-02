"""ユーザーの残高・送金・イベントポイント・初期発行の記録。

ゲーム戦績は game_stats.py、ランク（XP）は user_rank.py、退出時の退避と復元は user_archive.py にある。
"""
import asyncpg

from .core import get_pool


async def get_user(guild_id: int, user_id: int):

    p = await get_pool(guild_id)

    async with p.acquire() as conn:

        try:
            row = await conn.fetchrow('SELECT balance, chinchiro_count, chinchiro_last_date, tc_xp, tc_level, vc_xp, vc_level, evaluation_vc_time, initial_issued, chinchiro_daily_bet, event_points FROM users WHERE guild_id = $1 AND user_id = $2', guild_id, user_id)
        except asyncpg.exceptions.UndefinedColumnError:
            # カラムが存在しなぁE合、E動的に追加して再試衁E
            print("[Auto-Recovery] users チEEブルに不足カラムを追加中...")
            for col_sql in [
                'ALTER TABLE users ADD COLUMN IF NOT EXISTS evaluation_vc_time INTEGER DEFAULT 0',
                'ALTER TABLE users ADD COLUMN IF NOT EXISTS initial_issued BOOLEAN DEFAULT FALSE',
                'ALTER TABLE users ADD COLUMN IF NOT EXISTS event_points INTEGER DEFAULT 0',
                'ALTER TABLE users ADD COLUMN IF NOT EXISTS chinchiro_daily_bet INTEGER DEFAULT 0',
            ]:
                try:
                    await conn.execute(col_sql)
                except Exception:
                    pass
            row = await conn.fetchrow('SELECT balance, chinchiro_count, chinchiro_last_date, tc_xp, tc_level, vc_xp, vc_level, evaluation_vc_time, initial_issued, chinchiro_daily_bet, event_points FROM users WHERE guild_id = $1 AND user_id = $2', guild_id, user_id)

        if row:

            return {

                "balance": row['balance'], 

                "chinchiro_count": row['chinchiro_count'],

                "chinchiro_last_date": row['chinchiro_last_date'],

                "tc_xp": row['tc_xp'],

                "tc_level": row['tc_level'],

                "vc_xp": row['vc_xp'],

                "vc_level": row['vc_level'],

                "evaluation_vc_time": row['evaluation_vc_time'],

                "initial_issued": row['initial_issued'],

                "chinchiro_daily_bet": row['chinchiro_daily_bet'] if 'chinchiro_daily_bet' in row.keys() else 0,

                "event_points": row['event_points'] if 'event_points' in row.keys() else 0

            }

        else:
            try:
                await conn.execute('INSERT INTO users (guild_id, user_id, balance, initial_issued) VALUES ($1, $2, 0, FALSE) ON CONFLICT (guild_id, user_id) DO NOTHING', guild_id, user_id)
            except Exception:
                try:
                    await conn.execute('INSERT INTO users (guild_id, user_id, balance, initial_issued) VALUES ($1, $2, 0, FALSE) ON CONFLICT DO NOTHING', guild_id, user_id)
                except Exception:
                    pass
            return {"balance": 0, "chinchiro_count": 0, "chinchiro_last_date": None, "tc_xp": 0, "tc_level": 1, "vc_xp": 0, "vc_level": 1, "evaluation_vc_time": 0, "initial_issued": False, "chinchiro_daily_bet": 0, "event_points": 0}


async def get_balance(guild_id: int, user_id: int) -> int:

    user = await get_user(guild_id, user_id)

    return user["balance"]


async def add_balance(guild_id: int, user_id: int, amount: int):

    await get_user(guild_id, user_id)

    p = await get_pool(guild_id)

    async with p.acquire() as conn:

        new_balance = await conn.fetchval('UPDATE users SET balance = balance + $1 WHERE guild_id = $2 AND user_id = $3 RETURNING balance', amount, guild_id, user_id)

        return new_balance


async def remove_balance(guild_id: int, user_id: int, amount: int, force: bool = False) -> bool:

    if amount < 0:

        return False

        
    p = await get_pool(guild_id)

    async with p.acquire() as conn:

        if force:

            await conn.execute('UPDATE users SET balance = balance - $1 WHERE guild_id = $2 AND user_id = $3', amount, guild_id, user_id)

            return True

        else:

            status = await conn.execute('UPDATE users SET balance = balance - $1 WHERE guild_id = $2 AND user_id = $3 AND balance >= $1', amount, guild_id, user_id)

            return status == "UPDATE 1"


async def add_role_history(guild_id: int, user_id: int, role_id: int, role_name: str, action: str):

    p = await get_pool(guild_id)

    async with p.acquire() as conn:

        await conn.execute(

            'INSERT INTO role_history (guild_id, user_id, role_id, role_name, action) VALUES ($1, $2, $3, $4, $5)',

            guild_id, user_id, role_id, role_name, action

        )


async def transfer_balance(guild_id: int, sender_id: int, receiver_id: int, amount: int, source: str = 'pay') -> bool:

    if amount <= 0:

        return False

    if sender_id == receiver_id:

        return False

        
    await get_user(guild_id, receiver_id)

    await get_user(guild_id, sender_id)

    
    p = await get_pool(guild_id)

    async with p.acquire() as conn:

        async with conn.transaction():

            status = await conn.execute('UPDATE users SET balance = balance - $1 WHERE guild_id = $2 AND user_id = $3 AND balance >= $1', amount, guild_id, sender_id)

            if status != "UPDATE 1":

                return False

            await conn.execute('UPDATE users SET balance = balance + $1 WHERE guild_id = $2 AND user_id = $3', amount, guild_id, receiver_id)

            # 送金履歴。記録に失敗しても送金自体は成立させる（セーブポイントで巻き戻すのは記録だけ）

            try:

                async with conn.transaction():

                    await conn.execute('INSERT INTO transfer_logs (guild_id, sender_id, receiver_id, amount, source) VALUES ($1, $2, $3, $4, $5)', guild_id, sender_id, receiver_id, amount, source)

            except Exception as e:

                print(f"[transfer_logs] failed to record transfer: {e}")

            return True


async def log_transfer(guild_id: int, sender_id: int, receiver_id: int, amount: int, source: str) -> None:
    """残高の移動は済んでいて、送金履歴だけ残したいとき用（対局の賭けで負けた人→勝った人など）。失敗しても例外は出さない"""
    if not guild_id or not sender_id or not receiver_id or amount <= 0 or sender_id == receiver_id:
        return
    try:
        p = await get_pool(guild_id)
        async with p.acquire() as conn:
            await conn.execute('INSERT INTO transfer_logs (guild_id, sender_id, receiver_id, amount, source) VALUES ($1, $2, $3, $4, $5)',
                               guild_id, sender_id, receiver_id, amount, source)
    except Exception as e:
        print(f"[transfer_logs] failed to record {source}: {e}")


async def get_event_points(guild_id: int, user_id: int) -> int:

    user = await get_user(guild_id, user_id)

    return user.get("event_points", 0)


async def add_event_points(guild_id: int, user_id: int, amount: int) -> int:

    await get_user(guild_id, user_id)

    p = await get_pool(guild_id)

    async with p.acquire() as conn:

        new_points = await conn.fetchval('UPDATE users SET event_points = event_points + $1 WHERE guild_id = $2 AND user_id = $3 RETURNING event_points', amount, guild_id, user_id)

        return new_points


async def remove_event_points(guild_id: int, user_id: int, amount: int) -> int:

    await get_user(guild_id, user_id)

    p = await get_pool(guild_id)

    async with p.acquire() as conn:

        new_points = await conn.fetchval('UPDATE users SET event_points = GREATEST(0, event_points - $1) WHERE guild_id = $2 AND user_id = $3 RETURNING event_points', amount, guild_id, user_id)

        return new_points


async def reset_user_balance(guild_id: int, user_id: int):

    p = await get_pool(guild_id)

    async with p.acquire() as conn:

        await conn.execute('UPDATE users SET balance = 0 WHERE guild_id = $1 AND user_id = $2', guild_id, user_id)


async def add_evaluation_vc_time(guild_id: int, user_id: int, seconds: int):

    await get_user(guild_id, user_id)

    p = await get_pool(guild_id)

    async with p.acquire() as conn:

        await conn.execute('UPDATE users SET evaluation_vc_time = evaluation_vc_time + $1 WHERE guild_id = $3 AND user_id = $2', seconds, user_id, guild_id)


async def check_initial_issued(guild_id: int, user_id: int) -> bool:

    user = await get_user(guild_id, user_id)

    return user["initial_issued"]


async def set_initial_issued(guild_id: int, user_id: int):

    await get_user(guild_id, user_id)

    p = await get_pool(guild_id)

    async with p.acquire() as conn:

        await conn.execute('UPDATE users SET initial_issued = TRUE WHERE guild_id = $2 AND user_id = $1', user_id, guild_id)


async def mark_initial_issued(guild_id: int, user_id: int):

    await set_initial_issued(guild_id, user_id)


async def ensure_user(guild_id: int, user_id: int):
    p = await get_pool(guild_id)
    async with p.acquire() as conn:
        await conn.execute(
            '''
            INSERT INTO users (guild_id, user_id) VALUES ($1, $2)
            ON CONFLICT (guild_id, user_id) DO NOTHING
            ''',
            guild_id, user_id
        )
