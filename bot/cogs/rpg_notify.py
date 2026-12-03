"""RPG（ダッシュボードの ELYSIA）のイベント報酬を配ったときの DM のお知らせ。

ダッシュボードで達成者に報酬を配ると panel_requests に rpg_event_notify（channel_id = 0）が入り、
cogs/ipc.py がこれを呼ぶ。拡張（Cog）ではなく、ipc から使う関数だけの部品。
"""
import asyncpg

import database


async def notify_rpg_events(guild, pool=None) -> int:
    """まだ知らせていない報酬を「知らせた」にしてから DM を送る。送れた人数を返す。

    先に1つの UPDATE で印を付けるので、同じ人に2回送らない（DM が送れなくても送り直さない）。
    テーブルが無い（RPG を使っていない）ときは何もしない。
    """
    pool = pool or await database.get_pool(guild.id)
    try:
        async with pool.acquire() as conn:
            rows = await conn.fetch(
                """
                UPDATE rpg_event_grants g SET notified = TRUE
                  FROM rpg_events e
                 WHERE e.id = g.event_id AND g.guild_id = $1 AND NOT g.notified
                RETURNING g.user_id, e.name
                """,
                guild.id,
            )
    except asyncpg.exceptions.UndefinedTableError:
        return 0

    sent = 0
    for row in rows:
        member = guild.get_member(int(row["user_id"]))
        if member is None:
            continue
        try:
            await member.send(
                f"🎁 {guild.name} のイベント「{row['name']}」の報酬が届きました。\n"
                "RPG かメンバーページを開くと受け取れます。"
            )
            sent += 1
        except Exception:
            # DM を閉じている人などは、ゲームを開いたときに受け取れるので何もしない
            continue
    return sent
