"""招待と評価期間（referral）の設定と記録の読み書き。テーブルは最初に使うときに作る。

referrals の status:
  pending      招待された人が選んだ。招待した人の承認待ち（承認ありの設定のとき）
  approved     承認済み（承認なしの設定では選んだ時点でこれ）。招待された人の入界待ち
  established  成立。招待された人が入界した。招待した人の評価期間を延ばした日数を bonus_days に記録する
"""
import json

import database

DEFAULT_SETTINGS = {
    "enabled": True,
    "mode": "approve",  # approve: 本人が選んで招待した人が承認 / select: 本人が選ぶだけ
    "male_role_ids": [],
    "female_role_ids": [],
    "male_days": 2,
    "female_days": 3,
    "other_days": 0,
    "max_bonus_days": 30,
    # 招待した人への通貨の報酬。per_person: 1人成立ごと / milestone: 成立人数が count に届いたら
    "reward_enabled": False,
    "reward_mode": "per_person",
    "reward_per_person": 0,
    "reward_milestones": [],  # [{"count": 3, "amount": 500}, ...]（count の小さい順）
}

_ensured_pools = set()


async def ensure_schema(guild_id: int):
    p = await database.get_pool(guild_id)
    if id(p) in _ensured_pools:
        return p
    async with p.acquire() as conn:
        await conn.execute('''
            CREATE TABLE IF NOT EXISTS referral_settings (
                guild_id BIGINT PRIMARY KEY,
                enabled BOOLEAN NOT NULL DEFAULT TRUE,
                mode TEXT NOT NULL DEFAULT 'approve',
                male_role_ids BIGINT[] NOT NULL DEFAULT '{}',
                female_role_ids BIGINT[] NOT NULL DEFAULT '{}',
                male_days INT NOT NULL DEFAULT 2,
                female_days INT NOT NULL DEFAULT 3,
                other_days INT NOT NULL DEFAULT 0,
                max_bonus_days INT NOT NULL DEFAULT 30
            )
        ''')
        await conn.execute('''
            CREATE TABLE IF NOT EXISTS referrals (
                guild_id BIGINT NOT NULL,
                invitee_id BIGINT NOT NULL,
                inviter_id BIGINT NOT NULL,
                status TEXT NOT NULL,
                gender TEXT,
                bonus_days INT NOT NULL DEFAULT 0,
                created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                established_at TIMESTAMPTZ,
                PRIMARY KEY (guild_id, invitee_id)
            )
        ''')
        await conn.execute('CREATE INDEX IF NOT EXISTS referrals_inviter_idx ON referrals (guild_id, inviter_id)')
        for col in (
            "reward_enabled BOOLEAN NOT NULL DEFAULT FALSE",
            "reward_mode TEXT NOT NULL DEFAULT 'per_person'",
            "reward_per_person INT NOT NULL DEFAULT 0",
            "reward_milestones JSONB NOT NULL DEFAULT '[]'",
        ):
            await conn.execute(f'ALTER TABLE referral_settings ADD COLUMN IF NOT EXISTS {col}')
        # 払った報酬。同じ報酬を2回払わないための記録（kind: person なら key は招待された人、milestone なら人数）
        await conn.execute('''
            CREATE TABLE IF NOT EXISTS referral_rewards (
                guild_id BIGINT NOT NULL,
                inviter_id BIGINT NOT NULL,
                kind TEXT NOT NULL,
                key BIGINT NOT NULL,
                amount INT NOT NULL,
                created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                PRIMARY KEY (guild_id, inviter_id, kind, key)
            )
        ''')
    _ensured_pools.add(id(p))
    return p


async def load_settings(guild_id: int) -> dict:
    p = await ensure_schema(guild_id)
    async with p.acquire() as conn:
        row = await conn.fetchrow('SELECT * FROM referral_settings WHERE guild_id = $1', guild_id)
    if not row:
        return dict(DEFAULT_SETTINGS)
    return {
        "enabled": bool(row["enabled"]),
        "mode": row["mode"] if row["mode"] in ("approve", "select") else "approve",
        "male_role_ids": list(row["male_role_ids"] or []),
        "female_role_ids": list(row["female_role_ids"] or []),
        "male_days": max(0, row["male_days"] or 0),
        "female_days": max(0, row["female_days"] or 0),
        "other_days": max(0, row["other_days"] or 0),
        "max_bonus_days": max(0, row["max_bonus_days"] or 0),
        "reward_enabled": bool(row["reward_enabled"]),
        "reward_mode": row["reward_mode"] if row["reward_mode"] in ("per_person", "milestone") else "per_person",
        "reward_per_person": max(0, row["reward_per_person"] or 0),
        "reward_milestones": _milestones(row["reward_milestones"]),
    }


def _milestones(raw) -> list[dict]:
    """[{count, amount}] を count の小さい順に。おかしな値は捨てる。"""
    if isinstance(raw, str):
        try:
            raw = json.loads(raw)
        except ValueError:
            return []
    out = {}
    for m in raw if isinstance(raw, list) else []:
        try:
            count, amount = int(m["count"]), int(m["amount"])
        except (KeyError, TypeError, ValueError):
            continue
        if count > 0 and amount > 0:
            out[count] = amount
    return [{"count": c, "amount": out[c]} for c in sorted(out)]


async def claim_reward(guild_id: int, inviter_id: int, kind: str, key: int, amount: int) -> bool:
    """報酬を払った記録を付ける。まだ払っていなければ True（払ってよい）。"""
    p = await ensure_schema(guild_id)
    async with p.acquire() as conn:
        result = await conn.execute(
            '''INSERT INTO referral_rewards (guild_id, inviter_id, kind, key, amount) VALUES ($1, $2, $3, $4, $5)
               ON CONFLICT DO NOTHING''',
            guild_id, inviter_id, kind, key, amount,
        )
    return result.endswith(" 1")


async def reward_total(guild_id: int, inviter_id: int) -> int:
    p = await ensure_schema(guild_id)
    async with p.acquire() as conn:
        return await conn.fetchval(
            'SELECT COALESCE(SUM(amount), 0) FROM referral_rewards WHERE guild_id = $1 AND inviter_id = $2', guild_id, inviter_id
        )


async def get_referral(guild_id: int, invitee_id: int) -> dict | None:
    p = await ensure_schema(guild_id)
    async with p.acquire() as conn:
        row = await conn.fetchrow('SELECT * FROM referrals WHERE guild_id = $1 AND invitee_id = $2', guild_id, invitee_id)
    return dict(row) if row else None


async def create_referral(guild_id: int, invitee_id: int, inviter_id: int, status: str) -> bool:
    """招待した人を登録する。すでに登録済みなら何もせず False。"""
    p = await ensure_schema(guild_id)
    async with p.acquire() as conn:
        result = await conn.execute(
            '''INSERT INTO referrals (guild_id, invitee_id, inviter_id, status) VALUES ($1, $2, $3, $4)
               ON CONFLICT (guild_id, invitee_id) DO NOTHING''',
            guild_id, invitee_id, inviter_id, status,
        )
    return result.endswith(" 1")


async def set_status(guild_id: int, invitee_id: int, from_status: str, to_status: str) -> bool:
    p = await ensure_schema(guild_id)
    async with p.acquire() as conn:
        result = await conn.execute(
            'UPDATE referrals SET status = $4 WHERE guild_id = $1 AND invitee_id = $2 AND status = $3',
            guild_id, invitee_id, from_status, to_status,
        )
    return result.endswith(" 1")


async def delete_unestablished(guild_id: int, invitee_id: int, inviter_id: int | None = None) -> bool:
    """成立前の登録を消す（取り消し・断り）。inviter_id を渡したらその人の招待だけ。"""
    p = await ensure_schema(guild_id)
    async with p.acquire() as conn:
        result = await conn.execute(
            '''DELETE FROM referrals WHERE guild_id = $1 AND invitee_id = $2 AND status <> 'established'
               AND ($3::bigint IS NULL OR inviter_id = $3)''',
            guild_id, invitee_id, inviter_id,
        )
    return result.endswith(" 1")


async def mark_established(guild_id: int, invitee_id: int, gender: str, bonus_days: int) -> bool:
    p = await ensure_schema(guild_id)
    async with p.acquire() as conn:
        result = await conn.execute(
            '''UPDATE referrals SET status = 'established', gender = $3, bonus_days = $4, established_at = NOW()
               WHERE guild_id = $1 AND invitee_id = $2 AND status = 'approved' ''',
            guild_id, invitee_id, gender, bonus_days,
        )
    return result.endswith(" 1")


async def list_by_inviter(guild_id: int, inviter_id: int) -> list[dict]:
    p = await ensure_schema(guild_id)
    async with p.acquire() as conn:
        rows = await conn.fetch(
            'SELECT * FROM referrals WHERE guild_id = $1 AND inviter_id = $2 ORDER BY created_at, invitee_id',
            guild_id, inviter_id,
        )
    return [dict(r) for r in rows]


async def ranking(guild_id: int) -> list[dict]:
    """成立した招待の多い順（同じ数なら先に達成した人が上）。性別ごとの人数とのびた日数つき。全員ぶん返す。"""
    p = await ensure_schema(guild_id)
    async with p.acquire() as conn:
        rows = await conn.fetch(
            '''SELECT inviter_id, COUNT(*) AS count,
                 COUNT(*) FILTER (WHERE gender = 'male') AS male,
                 COUNT(*) FILTER (WHERE gender = 'female') AS female,
                 COUNT(*) FILTER (WHERE gender IS DISTINCT FROM 'male' AND gender IS DISTINCT FROM 'female') AS other,
                 COALESCE(SUM(bonus_days), 0) AS days, MAX(established_at) AS last_at
               FROM referrals WHERE guild_id = $1 AND status = 'established'
               GROUP BY inviter_id ORDER BY count DESC, last_at ASC, inviter_id''',
            guild_id,
        )
    return [{k: r[k] for k in ("inviter_id", "count", "male", "female", "other", "days")} for r in rows]


async def count_by_gender(guild_id: int) -> dict:
    """サーバー全体の成立済み招待数を男女別に集計して返す。"""
    p = await ensure_schema(guild_id)
    async with p.acquire() as conn:
        row = await conn.fetchrow(
            '''SELECT COUNT(*) AS total,
                 COUNT(*) FILTER (WHERE gender = 'male') AS male,
                 COUNT(*) FILTER (WHERE gender = 'female') AS female,
                 COUNT(*) FILTER (WHERE gender IS DISTINCT FROM 'male' AND gender IS DISTINCT FROM 'female') AS other
               FROM referrals WHERE guild_id = $1 AND status = 'established' ''',
            guild_id,
        )
    if not row:
        return {"total": 0, "male": 0, "female": 0, "other": 0}
    return {k: int(row[k] or 0) for k in ("total", "male", "female", "other")}
