"""評価期間・評価設定・評価記録・面接官の記録。"""
import datetime

from .core import get_all_configured_pools, get_now_naive, get_pool

_JST = datetime.timezone(datetime.timedelta(hours=9))


async def _period_time(conn, dt):
    """evaluation_periods の列の型に合わせて日時を変換する。
    列はふつう TIMESTAMP（タイムゾーンなし・日本時間として扱う）で、asyncpg はタイムゾーン付きの日時を
    そのまま書けない（エラーになる）。古いDBで TIMESTAMPTZ の場合はタイムゾーン付きにして渡す。"""
    if not isinstance(dt, datetime.datetime):
        return dt
    data_type = await conn.fetchval(
        "SELECT data_type FROM information_schema.columns WHERE table_name = 'evaluation_periods' AND column_name = 'end_time' LIMIT 1"
    )
    if data_type == "timestamp with time zone":
        return dt if dt.tzinfo else dt.replace(tzinfo=_JST)
    return dt.astimezone(_JST).replace(tzinfo=None) if dt.tzinfo else dt


async def ensure_evaluation_periods_schema(conn):
    try:
        await conn.execute('''
            CREATE TABLE IF NOT EXISTS evaluation_periods (
                guild_id BIGINT,
                user_id BIGINT,
                PRIMARY KEY (guild_id, user_id),
                start_time TIMESTAMP,
                end_time TIMESTAMP
            )
        ''')
        renames = [
            ("start_date", "start_time"),
            ("end_date", "end_time"),
            ("member_id", "user_id"),
            ("target_user_id", "user_id"),
            ("target_id", "user_id"),
            ("server_id", "guild_id"),
        ]
        for old_col, new_col in renames:
            try:
                await conn.execute(f'ALTER TABLE evaluation_periods RENAME COLUMN {old_col} TO {new_col}')
            except Exception:
                pass
        try:
            await conn.execute('ALTER TABLE evaluation_periods ADD COLUMN IF NOT EXISTS guild_id BIGINT')
            await conn.execute('ALTER TABLE evaluation_periods ADD COLUMN IF NOT EXISTS user_id BIGINT')
            await conn.execute('ALTER TABLE evaluation_periods ADD COLUMN IF NOT EXISTS start_time TIMESTAMP')
            await conn.execute('ALTER TABLE evaluation_periods ADD COLUMN IF NOT EXISTS end_time TIMESTAMP')
        except Exception:
            pass
    except Exception as e:
        print(f"[Migration] ensure_evaluation_periods_schema error: {e}")


async def add_evaluation_period(guild_id: int, user_id: int, start_time: datetime.datetime, end_time: datetime.datetime):
    p = await get_pool(guild_id)
    async with p.acquire() as conn:
        start_time, end_time = await _period_time(conn, start_time), await _period_time(conn, end_time)
        try:
            await conn.execute('''
                INSERT INTO evaluation_periods (guild_id, user_id, start_time, end_time) 
                VALUES ($1, $2, $3, $4) 
                ON CONFLICT (guild_id, user_id) DO UPDATE SET start_time = $3, end_time = $4
            ''', guild_id, user_id, start_time, end_time)
        except Exception as e:
            if "column \"start_time\" does not exist" in str(e) or "column \"start_date\"" in str(e):
                await ensure_evaluation_periods_schema(conn)
                await conn.execute('''
                    INSERT INTO evaluation_periods (guild_id, user_id, start_time, end_time) 
                    VALUES ($1, $2, $3, $4) 
                    ON CONFLICT (guild_id, user_id) DO UPDATE SET start_time = $3, end_time = $4
                ''', guild_id, user_id, start_time, end_time)
            else:
                raise e


async def get_evaluation_period(guild_id: int, user_id: int):
    p = await get_pool(guild_id)
    async with p.acquire() as conn:
        try:
            row = await conn.fetchrow('SELECT start_time, end_time FROM evaluation_periods WHERE guild_id = $1 AND user_id = $2', guild_id, user_id)
            if row:
                return {"start_time": row['start_time'], "end_time": row['end_time']}
            return None
        except Exception as e:
            if "column \"start_time\" does not exist" in str(e) or "column \"start_date\"" in str(e):
                await ensure_evaluation_periods_schema(conn)
                # フォールバックで再取得
                row = await conn.fetchrow('SELECT start_time, end_time FROM evaluation_periods WHERE guild_id = $1 AND user_id = $2', guild_id, user_id)
                if row:
                    return {"start_time": row['start_time'], "end_time": row['end_time']}
                return None
            else:
                raise e


async def get_all_evaluation_periods():
    all_periods = []
    for p in await get_all_configured_pools():
        try:
            async with p.acquire() as conn:
                try:
                    rows = await p.fetch("SELECT guild_id, user_id, start_time, end_time FROM evaluation_periods")
                    all_periods.extend([dict(row) for row in rows])
                except Exception as e:
                    if "column \"start_time\" does not exist" in str(e) or "column \"start_date\"" in str(e):
                        await ensure_evaluation_periods_schema(conn)
                        rows = await p.fetch("SELECT guild_id, user_id, start_time, end_time FROM evaluation_periods")
                        all_periods.extend([dict(row) for row in rows])
        except Exception:
            pass
    return all_periods


async def extend_evaluation_period(guild_id: int, user_id: int, extra_days: int) -> bool:
    p = await get_pool(guild_id)
    async with p.acquire() as conn:
        try:
            row = await conn.fetchrow('SELECT end_time FROM evaluation_periods WHERE guild_id = $1 AND user_id = $2', guild_id, user_id)
            if not row:
                return False
            new_end_time = row['end_time'] + datetime.timedelta(days=extra_days)
            await conn.execute('UPDATE evaluation_periods SET end_time = $1 WHERE guild_id = $2 AND user_id = $3', new_end_time, guild_id, user_id)
            return True
        except Exception as e:
            if "column \"end_time\" does not exist" in str(e) or "column \"end_date\"" in str(e):
                await ensure_evaluation_periods_schema(conn)
                row = await conn.fetchrow('SELECT end_time FROM evaluation_periods WHERE guild_id = $1 AND user_id = $2', guild_id, user_id)
                if not row:
                    return False
                new_end_time = row['end_time'] + datetime.timedelta(days=extra_days)
                await conn.execute('UPDATE evaluation_periods SET end_time = $1 WHERE guild_id = $2 AND user_id = $3', new_end_time, guild_id, user_id)
                return True
            else:
                raise e


async def update_evaluation_period_end(guild_id: int, user_id: int, new_end_time: datetime.datetime) -> bool:
    p = await get_pool(guild_id)
    async with p.acquire() as conn:
        new_end_time = await _period_time(conn, new_end_time)
        try:
            result = await conn.execute('UPDATE evaluation_periods SET end_time = $1 WHERE guild_id = $2 AND user_id = $3', new_end_time, guild_id, user_id)
            return result != "UPDATE 0"
        except Exception as e:
            if "column \"end_time\" does not exist" in str(e) or "column \"end_date\"" in str(e):
                await ensure_evaluation_periods_schema(conn)
                result = await conn.execute('UPDATE evaluation_periods SET end_time = $1 WHERE guild_id = $2 AND user_id = $3', new_end_time, guild_id, user_id)
                return result != "UPDATE 0"
            else:
                raise e


def _evaluation_settings_row_to_dict(row) -> dict:
    """evaluation_settings の行（SELECT *）を設定 dict に変換する。古いスキーマで列が無くても既定値で埋める。"""
    r = dict(row)

    def pick(key, default):
        v = r.get(key)
        return default if v is None else v

    return {
        "is_enabled": pick("is_enabled", True),
        "auto_generate_period": pick("auto_generate_period", True),
        "auto_fail_on_deadline": pick("auto_fail_on_deadline", False),
        "evaluation_duration_days": max(1, int(pick("evaluation_duration_days", 14))),
        "period_button_enabled": pick("period_button_enabled", False),
        "period_channel_ids": list(pick("period_channel_ids", [])),
        "forum_channel_ids": list(pick("forum_channel_ids", [])),
        "self_intro_channel_ids": list(pick("self_intro_channel_ids", [])),
    }


async def get_evaluation_settings(guild_id: int) -> dict:

    p = await get_pool(guild_id)

    async with p.acquire() as conn:

        row = await conn.fetchrow('SELECT * FROM evaluation_settings WHERE guild_id = $1', guild_id)

        if row:

            return _evaluation_settings_row_to_dict(row)

        return None


async def get_all_evaluation_settings() -> list[dict]:

    pools = await get_all_configured_pools()

    all_settings = []

    for p in pools:

        try:

            async with p.acquire() as conn:

                rows = await conn.fetch('SELECT * FROM evaluation_settings')

                for r in rows:

                    d = _evaluation_settings_row_to_dict(r)

                    d["guild_id"] = r["guild_id"]

                    all_settings.append(d)

        except Exception as e:

            print(f'[DB Error] Failed to fetch evaluation_settings: {e}')

    return all_settings


async def set_evaluation_settings(guild_id: int, forum_channel_ids: list[int], self_intro_channel_ids: list[int], period_channel_ids: list[int] | None = None):
    """チャンネル一覧だけを更新する（チャンネル削除時の掃除用）。他の設定は変えない。"""

    p = await get_pool(guild_id)

    async with p.acquire() as conn:

        await conn.execute('''

            INSERT INTO evaluation_settings (guild_id, forum_channel_ids, self_intro_channel_ids)

            VALUES ($1, $2, $3)

            ON CONFLICT (guild_id)

            DO UPDATE SET forum_channel_ids = $2, self_intro_channel_ids = $3

        ''', guild_id, forum_channel_ids, self_intro_channel_ids)

        if period_channel_ids is not None:

            await conn.execute('UPDATE evaluation_settings SET period_channel_ids = $2 WHERE guild_id = $1', guild_id, period_channel_ids)


async def get_user_evaluation_counts(target_user_id: int, guild_id: int = None) -> dict:

    p = await get_pool(guild_id)

    async with p.acquire() as conn:

        rows = await conn.fetch('''

            SELECT result, COUNT(*) as count

            FROM user_evaluations

            WHERE target_user_id = $1

            GROUP BY result

        ''', target_user_id)

        return {r['result']: r['count'] for r in rows}


async def add_user_evaluation(user_id: int, evaluator_id: int, evaluator_name: str, score: int, stamp_count: int, comment: str, guild_id: int = None):

    p = await get_pool(guild_id)

    async with p.acquire() as conn:

        await conn.execute('''

            INSERT INTO user_evaluations (target_user_id, evaluator_id, evaluator_name, score, stamp_count, comment, created_at)

            VALUES ($1, $2, $3, $4, $5, $6, $7)

        ''', user_id, evaluator_id, evaluator_name, score, stamp_count, comment, get_now_naive())


async def get_user_evaluations(target_user_id: int, guild_id: int = None) -> list[dict]:

    p = await get_pool(guild_id)

    async with p.acquire() as conn:

        rows = await conn.fetch('''

            SELECT id as eval_id, evaluator_id, evaluator_name, score, stamp_count, comment, created_at

            FROM user_evaluations

            WHERE target_user_id = $1

            ORDER BY created_at DESC

        ''', target_user_id)

        return [dict(r) for r in rows]


async def add_interviewer_log(interviewer_id: int, target_user_id: int, guild_id: int):

    p = await get_pool(guild_id)

    async with p.acquire() as conn:

        await conn.execute('''

            INSERT INTO interviewer_logs (interviewer_id, target_user_id, guild_id)

            VALUES ($1, $2, $3)

            ON CONFLICT (interviewer_id, target_user_id) DO NOTHING

        ''', interviewer_id, target_user_id, guild_id)


async def get_interviewer_count(interviewer_id: int, guild_id: int = None) -> int:

    p = await get_pool(guild_id)

    async with p.acquire() as conn:

        val = await conn.fetchval('SELECT COUNT(*) FROM interviewer_logs WHERE interviewer_id = $1', interviewer_id)

        return val or 0


async def get_expired_evaluation_periods() -> list:
    pools = await get_all_configured_pools()
    now = get_now_naive()
    all_expired = []
    for p in pools:
        try:
            async with p.acquire() as conn:
                rows = await conn.fetch('''
                    SELECT guild_id, user_id, start_time, end_time
                    FROM evaluation_periods
                    WHERE end_time < $1
                ''', now)
                all_expired.extend([dict(row) for row in rows])
        except Exception as e:
            print(f'[DB Error] Failed to fetch expired evaluation periods: {e}')
    return all_expired


async def get_interviewer_stats(guild_id: int, interviewer_id: int) -> int:
    pool = await get_pool(guild_id)
    async with pool.acquire() as conn:
        row = await conn.fetchrow('SELECT total_handled FROM interviewer_stats WHERE guild_id = $1 AND interviewer_id = $2', guild_id, interviewer_id)
        return row['total_handled'] if row else 0


async def increment_interviewer_stats(guild_id: int, interviewer_id: int) -> int:
    pool = await get_pool(guild_id)
    async with pool.acquire() as conn:
        row = await conn.fetchrow('''
            INSERT INTO interviewer_stats (guild_id, interviewer_id, total_handled)
            VALUES ($1, $2, 1)
            ON CONFLICT (guild_id, interviewer_id)
            DO UPDATE SET total_handled = interviewer_stats.total_handled + 1
            RETURNING total_handled
        ''', guild_id, interviewer_id)
        return row['total_handled']


async def set_interviewer_stats(guild_id: int, interviewer_id: int, total: int):
    pool = await get_pool(guild_id)
    async with pool.acquire() as conn:
        await conn.execute('''
            INSERT INTO interviewer_stats (guild_id, interviewer_id, total_handled)
            VALUES ($1, $2, $3)
            ON CONFLICT (guild_id, interviewer_id)
            DO UPDATE SET total_handled = $3
        ''', guild_id, interviewer_id, total)


async def get_all_interviewer_stats(guild_id: int):
    pool = await get_pool(guild_id)
    async with pool.acquire() as conn:
        rows = await conn.fetch('SELECT interviewer_id, total_handled FROM interviewer_stats WHERE guild_id = $1 ORDER BY total_handled DESC', guild_id)
        return [{"interviewer_id": str(r['interviewer_id']), "total_handled": r['total_handled']} for r in rows]


async def remove_evaluation_period(guild_id: int, user_id: int):
    p = await get_pool(guild_id)
    async with p.acquire() as conn:
        await conn.execute(
            'DELETE FROM evaluation_periods WHERE guild_id = $1 AND user_id = $2',
            guild_id, user_id
        )
