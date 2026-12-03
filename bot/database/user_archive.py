"""退出時のデータ削除と、ランク・通貨の退避・再参加時の復元。"""
from .core import get_now_naive, get_pool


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
