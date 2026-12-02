"""入界の記録（interview_entries テーブル: 名前・よみかた・面接官）の読み書き。"""
import database


_ensured_pools = set()


async def ensure_interview_schema(guild_id: int):
    p = await database.get_pool(guild_id)
    if id(p) in _ensured_pools:
        return p
    async with p.acquire() as conn:
        await conn.execute('''
            CREATE TABLE IF NOT EXISTS interview_entries (
                guild_id BIGINT,
                user_id BIGINT,
                name TEXT NOT NULL DEFAULT '',
                reading TEXT,
                interviewer_id BIGINT,
                entered_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
                PRIMARY KEY (guild_id, user_id)
            )
        ''')
    _ensured_pools.add(id(p))
    return p


async def get_entries(guild_id: int) -> list[dict]:
    p = await ensure_interview_schema(guild_id)
    async with p.acquire() as conn:
        rows = await conn.fetch('SELECT user_id, name, reading FROM interview_entries WHERE guild_id = $1', guild_id)
    return [dict(r) for r in rows]


async def has_entry(guild_id: int, user_id: int) -> bool:
    p = await ensure_interview_schema(guild_id)
    async with p.acquire() as conn:
        return await conn.fetchval('SELECT 1 FROM interview_entries WHERE guild_id = $1 AND user_id = $2', guild_id, user_id) is not None


async def save_entry(guild_id: int, user_id: int, name: str, reading: str | None, interviewer_id: int | None):
    p = await ensure_interview_schema(guild_id)
    async with p.acquire() as conn:
        await conn.execute('''
            INSERT INTO interview_entries (guild_id, user_id, name, reading, interviewer_id, entered_at)
            VALUES ($1, $2, $3, $4, $5, CURRENT_TIMESTAMP)
            ON CONFLICT (guild_id, user_id) DO UPDATE SET
                name = EXCLUDED.name,
                reading = COALESCE(EXCLUDED.reading, interview_entries.reading),
                interviewer_id = EXCLUDED.interviewer_id,
                entered_at = EXCLUDED.entered_at
        ''', guild_id, user_id, name, reading, interviewer_id)
