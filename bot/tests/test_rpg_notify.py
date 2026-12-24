"""RPG のイベント報酬・レイド告知・秘境探索完了通知・ランキング Embed のテスト（DB は偽物を使う）。"""
import types

import asyncpg

from cogs import rpg_bot, rpg_notify
from tests.conftest import run


class Conn:
    def __init__(self, rows=None, row=None, error=None):
        self.rows, self.row, self.error, self.calls = rows or [], row, error, []

    async def fetch(self, sql, *args):
        self.calls.append(sql)
        if self.error:
            raise self.error
        return self.rows

    async def fetchrow(self, sql, *args):
        self.calls.append(sql)
        if self.error:
            raise self.error
        return self.row


class Pool:
    def __init__(self, conn):
        self.conn = conn

    def acquire(self):
        conn = self.conn

        class Ctx:
            async def __aenter__(self):
                return conn

            async def __aexit__(self, *a):
                return False

        return Ctx()


class Member:
    def __init__(self, uid, fail=False):
        self.id, self.fail, self.sent = uid, fail, []

    async def send(self, content=None, **kwargs):
        if self.fail:
            raise RuntimeError("DM できない")
        self.sent.append(content)


class Channel:
    def __init__(self, cid):
        self.id, self.embeds = cid, []

    async def send(self, content=None, embed=None, **kwargs):
        self.embeds.append(embed)


def guild(*members, channels=None):
    by_id = {m.id: m for m in members}
    ch_map = {c.id: c for c in (channels or [])}
    return types.SimpleNamespace(
        id=1,
        name="テスト鯖",
        get_member=lambda uid: by_id.get(uid),
        get_channel=lambda cid: ch_map.get(cid),
    )


def test_marks_notified_then_sends_dm():
    a = Member(10)
    conn = Conn(rows=[{"user_id": 10, "name": "夏祭り"}])
    sent = run(rpg_notify.notify_rpg_events(guild(a), pool=Pool(conn)))
    assert sent == 1
    assert "UPDATE rpg_event_grants" in conn.calls[0] and "RETURNING" in conn.calls[0]
    assert "夏祭り" in a.sent[0] and "テスト鯖" in a.sent[0]


def test_dm_failure_does_not_stop_others():
    a, b = Member(10, fail=True), Member(11)
    conn = Conn(rows=[{"user_id": 10, "name": "祭り"}, {"user_id": 11, "name": "祭り"}, {"user_id": 12, "name": "祭り"}])
    assert run(rpg_notify.notify_rpg_events(guild(a, b), pool=Pool(conn))) == 1
    assert b.sent


def test_missing_table_is_ignored():
    conn = Conn(error=asyncpg.exceptions.UndefinedTableError("no table"))
    assert run(rpg_notify.notify_rpg_events(guild(), pool=Pool(conn))) == 0


def test_ipc_handles_rpg_event_and_raid_notify():
    import inspect
    import cogs.ipc

    src = inspect.getsource(cogs.ipc)
    assert '"rpg_event_notify"' in src and "notify_rpg_events" in src
    assert '"rpg_raid_notify"' in src and "notify_raid_announcement" in src


def test_notify_raid_announcement_sends_embed():
    ch = Channel(99)

    class RaidConn(Conn):
        async def fetch(self, sql, *args):
            self.calls.append(sql)
            if "GROUP BY faction" in sql:
                return [{"faction": "fire", "total_damage": 3500, "members": 2}]
            return [{"user_id": 10, "display_name": "アリス", "total_damage": 3500}]

    conn = RaidConn(
        row={"week_key": "2026-W52", "boss_id": "raid_star_dragon", "max_hp": 10000, "cur_hp": 4000, "defeated_at": None},
    )
    ok = run(rpg_notify.notify_raid_announcement(guild(channels=[ch]), 99, pool=Pool(conn)))
    assert ok is True
    assert len(ch.embeds) == 1
    embed = ch.embeds[0]
    assert "星喰いの巨竜・アストラ" in embed.title
    by_name = {f.name: f.value for f in embed.fields}
    assert "炎・情熱" in by_name["派閥対抗ダメージランキング"]
    assert "アリス" in by_name["与ダメージ上位"]
    assert "3,500" in by_name["与ダメージ上位"]


def test_notify_expeditions_completed_dedupes():
    a = Member(10)
    cache = set()
    conn = Conn(rows=[{"user_id": 10, "area_id": "star_valley", "ends_at": "2026-12-24T12:00:00Z"}])
    assert run(rpg_notify.notify_expeditions_completed(guild(a), pool=Pool(conn), notified_cache=cache)) == 1
    assert "星屑の渓谷" in a.sent[0]
    # 同じ探索完了は2回送らない
    assert run(rpg_notify.notify_expeditions_completed(guild(a), pool=Pool(conn), notified_cache=cache)) == 0


def test_ranking_embeds():
    lab = rpg_bot.build_labyrinth_ranking_embed([{"user_id": 1, "display_name": "ボブ", "best_floor": 27}], "テスト鯖")
    assert "ボブ" in lab.description and "27F" in lab.description

    col = rpg_bot.build_colosseum_ranking_embed(
        [{"user_id": 1, "display_name": "ボブ", "rank_idx": 2, "points": 450, "streak": 4}], "テスト鯖"
    )
    assert "ゴールド" in col.description and "450pt" in col.description and "4連勝" in col.description
