"""ユーザーの残高・イベントポイント・ゲーム戦績・XP・データの退避と復元。"""
import asyncpg
import json

from .core import get_now_naive, get_pool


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


async def reset_gambling_count(guild_id: int, user_id: int, date_str: str):

    p = await get_pool(guild_id)

    async with p.acquire() as conn:

        await conn.execute('UPDATE users SET chinchiro_count = 0, chinchiro_daily_bet = 0, chinchiro_last_date = $1 WHERE guild_id = $2 AND user_id = $3', date_str, guild_id, user_id)


async def increment_gambling_count(guild_id: int, user_id: int, amount: int = 0):

    p = await get_pool(guild_id)

    async with p.acquire() as conn:

        await conn.execute('UPDATE users SET chinchiro_count = chinchiro_count + 1, chinchiro_daily_bet = chinchiro_daily_bet + $1 WHERE guild_id = $2 AND user_id = $3', amount, guild_id, user_id)


async def record_game_result(
    guild_id: int,
    user_id: int,
    game_type: str,
    is_win: bool,
    is_draw: bool,
    bet: int,
    payout: int,
    extra_key: str = None,
    custom_extra: dict = None
):
    """
    ユーザーのゲーム・ギャンブル戦績を記録・更新する。
    """
    p = await get_pool(guild_id)
    net_profit = int(payout - bet)
    win_inc = 1 if (is_win and not is_draw) else 0
    draw_inc = 1 if is_draw else 0
    loss_inc = 1 if (not is_win and not is_draw) else 0

    async with p.acquire() as conn:
        row = await conn.fetchrow(
            "SELECT extra_data, max_win FROM user_game_stats WHERE guild_id = $1 AND user_id = $2 AND game_type = $3",
            guild_id, user_id, game_type
        )

        extra_data = {}
        prev_max_win = 0
        if row:
            prev_max_win = row['max_win'] or 0
            raw_extra = row['extra_data']
            if raw_extra:
                try:
                    if isinstance(raw_extra, str):
                        extra_data = json.loads(raw_extra)
                    elif isinstance(raw_extra, dict):
                        extra_data = dict(raw_extra)
                except Exception:
                    extra_data = {}

        if extra_key:
            extra_data[extra_key] = extra_data.get(extra_key, 0) + 1
        if custom_extra:
            for k, v in custom_extra.items():
                if isinstance(v, int):
                    extra_data[k] = extra_data.get(k, 0) + v
                else:
                    extra_data[k] = v

        new_max_win = max(prev_max_win, payout)
        extra_json = json.dumps(extra_data)

        await conn.execute('''
            INSERT INTO user_game_stats (
                guild_id, user_id, game_type, plays, wins, losses, draws,
                total_bet, total_payout, net_profit, max_win, extra_data, updated_at
            ) VALUES ($1, $2, $3, 1, $4, $5, $6, $7, $8, $9, $10, $11::jsonb, CURRENT_TIMESTAMP)
            ON CONFLICT (guild_id, user_id, game_type) DO UPDATE SET
                plays = user_game_stats.plays + 1,
                wins = user_game_stats.wins + $4,
                losses = user_game_stats.losses + $5,
                draws = user_game_stats.draws + $6,
                total_bet = user_game_stats.total_bet + $7,
                total_payout = user_game_stats.total_payout + $8,
                net_profit = user_game_stats.net_profit + $9,
                max_win = GREATEST(user_game_stats.max_win, $10),
                extra_data = $11::jsonb,
                updated_at = CURRENT_TIMESTAMP
        ''', guild_id, user_id, game_type, win_inc, loss_inc, draw_inc, bet, payout, net_profit, new_max_win, extra_json)


async def get_user_game_stats(guild_id: int, user_id: int, game_type: str = None):
    p = await get_pool(guild_id)
    async with p.acquire() as conn:
        if game_type:
            row = await conn.fetchrow(
                "SELECT * FROM user_game_stats WHERE guild_id = $1 AND user_id = $2 AND game_type = $3",
                guild_id, user_id, game_type
            )
            if not row:
                return {
                    "guild_id": guild_id,
                    "user_id": user_id,
                    "game_type": game_type,
                    "plays": 0,
                    "wins": 0,
                    "losses": 0,
                    "draws": 0,
                    "total_bet": 0,
                    "total_payout": 0,
                    "net_profit": 0,
                    "max_win": 0,
                    "extra_data": {}
                }
            res = dict(row)
            if isinstance(res.get("extra_data"), str):
                try:
                    res["extra_data"] = json.loads(res["extra_data"])
                except Exception:
                    res["extra_data"] = {}
            elif res.get("extra_data") is None:
                res["extra_data"] = {}
            return res
        else:
            rows = await conn.fetch(
                "SELECT * FROM user_game_stats WHERE guild_id = $1 AND user_id = $2",
                guild_id, user_id
            )
            results = {}
            for r in rows:
                d = dict(r)
                if isinstance(d.get("extra_data"), str):
                    try:
                        d["extra_data"] = json.loads(d["extra_data"])
                    except Exception:
                        d["extra_data"] = {}
                elif d.get("extra_data") is None:
                    d["extra_data"] = {}
                results[d["game_type"]] = d
            return results


async def get_all_user_game_stats(guild_id: int, user_id: int):
    return await get_user_game_stats(guild_id, user_id, game_type=None)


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


async def archive_user_data(guild_id: int, user_id: int) -> bool:
    """削除する前にランク・通貨を退避しておく。

    退出時にデータを消す運用でも、再参加したときにランクを戻せるようにする。
    アイテムやガチャロールは対象外。"""
    pool = await get_pool(guild_id)
    async with pool.acquire() as conn:
        try:
            row = await conn.fetchrow(
                '''SELECT balance, tc_xp, tc_level, vc_xp, vc_level,
                          evaluation_vc_time, event_points, initial_issued
                   FROM users WHERE guild_id = $1 AND user_id = $2''',
                guild_id, user_id
            )
            if row is None:
                return False
            await conn.execute(
                '''INSERT INTO deleted_user_data
                       (guild_id, user_id, balance, tc_xp, tc_level, vc_xp, vc_level,
                        evaluation_vc_time, event_points, initial_issued, deleted_at)
                   VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
                   ON CONFLICT (guild_id, user_id) DO UPDATE SET
                       balance = EXCLUDED.balance,
                       tc_xp = EXCLUDED.tc_xp,
                       tc_level = EXCLUDED.tc_level,
                       vc_xp = EXCLUDED.vc_xp,
                       vc_level = EXCLUDED.vc_level,
                       evaluation_vc_time = EXCLUDED.evaluation_vc_time,
                       event_points = EXCLUDED.event_points,
                       initial_issued = EXCLUDED.initial_issued,
                       deleted_at = EXCLUDED.deleted_at''',
                guild_id, user_id,
                row["balance"] or 0, row["tc_xp"] or 0, row["tc_level"] or 1,
                row["vc_xp"] or 0, row["vc_level"] or 1,
                row["evaluation_vc_time"] or 0, row["event_points"] or 0,
                bool(row["initial_issued"]), get_now_naive()
            )
            return True
        except Exception as e:
            print(f"[UserData Archive] Failed to archive user {user_id} in guild {guild_id}: {e}")
            return False


async def restore_user_data(guild_id: int, user_id: int) -> dict | None:
    """退避しておいたランク・通貨を復元する。復元した内容を返す。"""
    pool = await get_pool(guild_id)
    async with pool.acquire() as conn:
        try:
            row = await conn.fetchrow(
                '''SELECT balance, tc_xp, tc_level, vc_xp, vc_level,
                          evaluation_vc_time, event_points, initial_issued
                   FROM deleted_user_data WHERE guild_id = $1 AND user_id = $2''',
                guild_id, user_id
            )
            if row is None:
                return None
            await conn.execute(
                '''INSERT INTO users
                       (guild_id, user_id, balance, tc_xp, tc_level, vc_xp, vc_level,
                        evaluation_vc_time, event_points, initial_issued)
                   VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
                   ON CONFLICT (guild_id, user_id) DO UPDATE SET
                       balance = EXCLUDED.balance,
                       tc_xp = EXCLUDED.tc_xp,
                       tc_level = EXCLUDED.tc_level,
                       vc_xp = EXCLUDED.vc_xp,
                       vc_level = EXCLUDED.vc_level,
                       evaluation_vc_time = EXCLUDED.evaluation_vc_time,
                       event_points = EXCLUDED.event_points,
                       initial_issued = EXCLUDED.initial_issued''',
                guild_id, user_id,
                row["balance"] or 0, row["tc_xp"] or 0, row["tc_level"] or 1,
                row["vc_xp"] or 0, row["vc_level"] or 1,
                row["evaluation_vc_time"] or 0, row["event_points"] or 0,
                bool(row["initial_issued"])
            )
            await conn.execute(
                'DELETE FROM deleted_user_data WHERE guild_id = $1 AND user_id = $2',
                guild_id, user_id
            )
            print(f"[UserData Restore] Restored data for user {user_id} in guild {guild_id}.")
            return dict(row)
        except Exception as e:
            print(f"[UserData Restore] Failed to restore user {user_id} in guild {guild_id}: {e}")
            return None


async def delete_user_data(guild_id: int, user_id: int):
    # 退出者のランク・通貨は消す前に退避しておき、再参加時に戻せるようにする
    await archive_user_data(guild_id, user_id)
    pool = await get_pool(guild_id)
    async with pool.acquire() as conn:
        try:
            await conn.execute('DELETE FROM users WHERE guild_id = $1 AND user_id = $2', guild_id, user_id)
            await conn.execute('DELETE FROM user_items WHERE guild_id = $1 AND user_id = $2', guild_id, user_id)
            await conn.execute('DELETE FROM user_vc_durations WHERE guild_id = $1 AND user_id = $2', guild_id, user_id)
            await conn.execute('DELETE FROM self_intro_welcome_messages WHERE guild_id = $1 AND user_id = $2', guild_id, user_id)
            await conn.execute('DELETE FROM gacha_user_roles WHERE guild_id = $1 AND user_id = $2', guild_id, user_id)
            print(f"[UserData Cleanup] Successfully deleted data for user {user_id} in guild {guild_id} upon leave.")
        except Exception as e:
            print(f"[UserData Cleanup] Error deleting user data for user {user_id} in guild {guild_id}: {e}")
