"""デイリーミッション（作成・報告・承認）。"""
import datetime
import random

from .schema import get_pool
from .settings import JST, as_int, get_settings


def today_key() -> str:
    return datetime.datetime.now(JST).strftime("%Y-%m-%d")


async def get_daily_slot_count(guild_id: int) -> int:
    v = as_int((await get_settings(guild_id)).get("daily_mission_slot_count"), 3)
    return v if 1 <= v <= 30 else 3


async def _active_masters(conn, guild_id: int, rank_level: int) -> list[dict]:
    """有効なミッション（サーバー専用を優先し、無ければ共通テンプレート guild_id = 0）"""
    rows = await conn.fetch(
        "SELECT * FROM doumori_missions_master WHERE guild_id = $1 AND is_active = TRUE AND (target_rank = 0 OR target_rank = $2) ORDER BY id",
        guild_id, rank_level,
    )
    if not rows:
        rows = await conn.fetch(
            "SELECT * FROM doumori_missions_master WHERE guild_id = $1 AND is_active = TRUE ORDER BY id", guild_id,
        )
    if not rows:
        rows = await conn.fetch(
            "SELECT * FROM doumori_missions_master WHERE (guild_id = 0 OR guild_id IS NULL) AND is_active = TRUE "
            "AND (target_rank = 0 OR target_rank = $1) ORDER BY id",
            rank_level,
        )
    masters = [dict(r) for r in rows]
    if not masters:
        masters = [
            {"id": None, "title": "VC交流", "description": "VCに通算30分以上参加する", "reward_miles": 100},
            {"id": None, "title": "雑談チャット", "description": "雑談チャンネルで3回以上メッセージを発言する", "reward_miles": 100},
            {"id": None, "title": "魚釣り挑戦", "description": "`/釣り` で魚を1匹以上釣り上げる", "reward_miles": 100},
        ]
    return masters


async def get_or_create_daily_missions(guild_id: int, user_id: int, rank_level: int = 1) -> list[dict]:
    """本日のデイリーミッション（設定の枠数分。足りない枠はランダムに選んで作る）"""
    date_key = today_key()
    slot_setting = await get_daily_slot_count(guild_id)
    p = await get_pool(guild_id)
    async with p.acquire() as conn:
        masters = await _active_masters(conn, guild_id, rank_level)
        target = max(1, min(slot_setting, len(masters)))
        current = [dict(r) for r in await conn.fetch(
            "SELECT * FROM doumori_daily_missions WHERE guild_id = $1 AND user_id = $2 AND date_key = $3 ORDER BY mission_slot",
            guild_id, user_id, date_key,
        )]
        ids = {m["id"] for m in masters if m.get("id")}
        titles = {m["title"] for m in masters}
        outdated = any(
            r["status"] == "pending" and (
                r["mission_slot"] > target
                or (r["mission_id"] and r["mission_id"] not in ids)
                or (not r["mission_id"] and r["mission_title"] not in titles)
            )
            for r in current
        )
        if outdated or len(current) != target:
            # 枠数を超えた・無効になった未報告の枠は作り直す（報告済み・承認済みは残す）
            await conn.execute(
                "DELETE FROM doumori_daily_missions WHERE guild_id = $1 AND user_id = $2 AND date_key = $3 "
                "AND status = 'pending' AND mission_slot > $4",
                guild_id, user_id, date_key, target,
            )
            if outdated or len(current) < target:
                await conn.execute(
                    "DELETE FROM doumori_daily_missions WHERE guild_id = $1 AND user_id = $2 AND date_key = $3 AND status = 'pending'",
                    guild_id, user_id, date_key,
                )

        saved = [dict(r) for r in await conn.fetch(
            "SELECT * FROM doumori_daily_missions WHERE guild_id = $1 AND user_id = $2 AND date_key = $3 AND mission_slot <= $4",
            guild_id, user_id, date_key, target,
        )]
        occupied = {r["mission_slot"] for r in saved}
        used_ids = {r["mission_id"] for r in saved if r["mission_id"]}
        used_titles = {r["mission_title"] for r in saved}
        available = [m for m in masters if m.get("id") not in used_ids and m["title"] not in used_titles]
        random.shuffle(available)
        fallback = masters[:]
        random.shuffle(fallback)

        idx = 0
        for slot in range(1, target + 1):
            if slot in occupied:
                continue
            m = available[idx] if idx < len(available) else fallback[idx % len(fallback)]
            idx += 1
            await conn.execute(
                "INSERT INTO doumori_daily_missions (guild_id, user_id, date_key, mission_slot, mission_id, mission_title, mission_desc, reward_miles, status) "
                "VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'pending') ON CONFLICT DO NOTHING",
                guild_id, user_id, date_key, slot, m.get("id"), m.get("title") or "デイリーミッション",
                m.get("description") or "ミッションを達成しよう！", m.get("reward_miles") or 100,
            )
            if m.get("id"):
                await conn.execute("UPDATE doumori_missions_master SET times_assigned = times_assigned + 1 WHERE id = $1", m["id"])

        rows = await conn.fetch(
            "SELECT * FROM doumori_daily_missions WHERE guild_id = $1 AND user_id = $2 AND date_key = $3 AND mission_slot <= $4 ORDER BY mission_slot",
            guild_id, user_id, date_key, target,
        )
    return [dict(r) for r in rows]


async def submit_mission_report(guild_id: int, user_id: int, date_key: str, slot: int, proof_url: str):
    p = await get_pool(guild_id)
    async with p.acquire() as conn:
        if slot > 0:
            await conn.execute(
                "UPDATE doumori_daily_missions SET status = 'submitted', proof_url = $1 "
                "WHERE guild_id = $2 AND user_id = $3 AND date_key = $4 AND mission_slot = $5 AND status = 'pending'",
                proof_url, guild_id, user_id, date_key, slot,
            )
        else:
            await conn.execute(
                "UPDATE doumori_daily_missions SET status = 'submitted', proof_url = $1 "
                "WHERE guild_id = $2 AND user_id = $3 AND date_key = $4 AND status = 'pending'",
                proof_url, guild_id, user_id, date_key,
            )


async def approve_missions(guild_id: int, user_id: int, date_key: str, slot: int, staff_id: int) -> dict | None:
    """ミッションを承認してマイルと達成回数を加算する。承認できるものが無ければ None"""
    p = await get_pool(guild_id)
    async with p.acquire() as conn:
        async with conn.transaction():
            if slot > 0:
                rows = await conn.fetch(
                    "UPDATE doumori_daily_missions SET status = 'approved' WHERE guild_id = $1 AND user_id = $2 "
                    "AND date_key = $3 AND mission_slot = $4 AND status <> 'approved' RETURNING *",
                    guild_id, user_id, date_key, slot,
                )
            else:
                rows = await conn.fetch(
                    "UPDATE doumori_daily_missions SET status = 'approved' WHERE guild_id = $1 AND user_id = $2 "
                    "AND date_key = $3 AND status <> 'approved' RETURNING *",
                    guild_id, user_id, date_key,
                )
            if not rows:
                return None
            total = 0
            for m in rows:
                reward = m["reward_miles"] or 100
                total += reward
                if m["mission_id"]:
                    await conn.execute("UPDATE doumori_missions_master SET times_completed = times_completed + 1 WHERE id = $1", m["mission_id"])
                await conn.execute(
                    "INSERT INTO doumori_mission_logs (guild_id, user_id, staff_id, mission_desc, reward_miles, mission_count) "
                    "VALUES ($1, $2, $3, $4, $5, 1)",
                    guild_id, user_id, staff_id, m["mission_desc"] or m["mission_title"], reward,
                )
            updated = await conn.fetchrow(
                "INSERT INTO doumori_miles (guild_id, user_id, miles, rank_level, mission_count, total_mission_count) "
                "VALUES ($1, $2, $3, 1, $4, $4) ON CONFLICT (guild_id, user_id) DO UPDATE SET "
                "miles = doumori_miles.miles + $3, mission_count = COALESCE(doumori_miles.mission_count, 0) + $4, "
                "total_mission_count = COALESCE(doumori_miles.total_mission_count, 0) + $4 "
                "RETURNING miles, rank_level, mission_count, total_mission_count",
                guild_id, user_id, total, len(rows),
            )
    return {"approved_count": len(rows), "reward_miles": total, **dict(updated)}
