"""RPG のイベント報酬を配ったとき、Bot が DM でお知らせする（cogs/rpg_notify.py）。DB は偽物を使う。"""
import types

import asyncpg

from cogs import rpg_notify
from tests.conftest import run


class Conn:
    def __init__(self, rows=None, error=None):
        self.rows, self.error, self.calls = rows or [], error, []

    async def fetch(self, sql, *args):
        self.calls.append(sql)
        if self.error:
            raise self.error
        return self.rows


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


def guild(*members):
    by_id = {m.id: m for m in members}
    return types.SimpleNamespace(id=1, name="テスト鯖", get_member=lambda uid: by_id.get(uid))


def test_marks_notified_then_sends_dm():
    a = Member(10)
    conn = Conn(rows=[{"user_id": 10, "name": "夏祭り"}])
    sent = run(rpg_notify.notify_rpg_events(guild(a), pool=Pool(conn)))
    assert sent == 1
    # 通知済みにする UPDATE と、対象の読み出しが同じ文（2回送らない）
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


def test_ipc_handles_rpg_event_notify():
    import inspect
    import cogs.ipc

    src = inspect.getsource(cogs.ipc)
    assert '"rpg_event_notify"' in src and "notify_rpg_events" in src
