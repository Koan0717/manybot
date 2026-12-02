"""テーブル作成とマイグレーション（database/schema.py）のテスト。

setup_db_schema() は数十個の CREATE TABLE / ALTER TABLE を順に実行する。順番が変わると、
新しいDBで「列の追加」が「テーブルの作成」より先に走って失敗する、といったことが起きる。
そこで、空のDBに対して実行した SQL を順番どおりにすべて記録し、スナップショットと比べる。
できあがったテーブルの列・制約・インデックスも比べる。

スナップショットはリファクタリング前に作る:  TEST_DATABASE_URL=... python -m tests.test_schema
"""
import json
import os
import re
import uuid

import asyncpg
import pytest

from tests.conftest import TEST_DATABASE_URL, requires_db, run

SNAPSHOT = os.path.join(os.path.dirname(__file__), "schema_snapshot.json")


class _Recorder:
    """本物の接続を包み、呼ばれた SQL を記録する。"""

    def __init__(self, conn, log):
        self._conn, self._log = conn, log

    def __getattr__(self, name):
        attr = getattr(self._conn, name)
        if name in ("execute", "fetch", "fetchrow", "fetchval", "executemany"):
            async def call(query, *args, **kwargs):
                self._log.append([name, " ".join(query.split()), [repr(a) for a in args]])
                return await attr(query, *args, **kwargs)
            return call
        return attr


class _Pool:
    def __init__(self, conn, log):
        self._conn, self._log = conn, log

    def acquire(self):
        pool = self

        class _Ctx:
            async def __aenter__(self):
                return _Recorder(pool._conn, pool._log)

            async def __aexit__(self, *exc):
                return False
        return _Ctx()


async def _with_fresh_db(fn):
    admin = await asyncpg.connect(TEST_DATABASE_URL)
    name = f"schema_test_{uuid.uuid4().hex[:12]}"
    await admin.execute(f'CREATE DATABASE "{name}"')
    try:
        conn = await asyncpg.connect(re.sub(r"/[^/]+$", f"/{name}", TEST_DATABASE_URL))
        try:
            return await fn(conn)
        finally:
            await conn.close()
    finally:
        await admin.execute(f'DROP DATABASE "{name}"')
        await admin.close()


async def _describe_tables(conn):
    cols = await conn.fetch("""
        SELECT table_name, column_name, data_type, column_default, is_nullable
        FROM information_schema.columns WHERE table_schema = 'public'
        ORDER BY table_name, column_name""")
    cons = await conn.fetch("""
        SELECT conrelid::regclass::text AS t, pg_get_constraintdef(oid) AS def
        FROM pg_constraint WHERE connamespace = 'public'::regnamespace ORDER BY 1, 2""")
    idx = await conn.fetch("""
        SELECT tablename, indexdef FROM pg_indexes WHERE schemaname = 'public' ORDER BY 1, 2""")
    tables = {}
    for r in cols:
        tables.setdefault(r["table_name"], {"columns": {}, "constraints": [], "indexes": []})
        tables[r["table_name"]]["columns"][r["column_name"]] = [r["data_type"], r["column_default"], r["is_nullable"]]
    for r in cons:
        tables[r["t"]]["constraints"].append(r["def"])
    for r in idx:
        tables[r["tablename"]]["indexes"].append(r["indexdef"])
    return tables


def describe_schema_setup():
    """空のDBで setup_db_schema を2回（新規作成・起動し直し）実行し、実行した SQL と最終的なテーブルを返す。"""
    from database.schema import setup_db_schema

    async def go(conn):
        first, second = [], []
        await setup_db_schema(_Pool(conn, first))
        tables = await _describe_tables(conn)
        await setup_db_schema(_Pool(conn, second))
        # 2回目で anonymous_chats に同じ内容の UNIQUE 制約が1つ増える（今の動きのまま記録する）
        return {"first_run": first, "second_run": second, "tables": tables,
                "tables_after_second_run": await _describe_tables(conn)}
    return run(_with_fresh_db(go))


@pytest.fixture(scope="module")
def actual():
    return json.loads(json.dumps(describe_schema_setup(), ensure_ascii=False))


@pytest.fixture(scope="module")
def expected():
    with open(SNAPSHOT, encoding="utf-8") as f:
        return json.load(f)


@requires_db
def test_runs_the_same_sql_in_the_same_order_on_a_new_database(actual, expected):
    assert len(actual["first_run"]) == len(expected["first_run"])
    for i, (a, e) in enumerate(zip(actual["first_run"], expected["first_run"])):
        assert a == e, f"{i} 番目の SQL が違う"


@requires_db
def test_runs_the_same_sql_when_restarted(actual, expected):
    assert actual["second_run"] == expected["second_run"]


@requires_db
@pytest.mark.parametrize("when", ["tables", "tables_after_second_run"])
def test_creates_the_same_tables(actual, expected, when):
    assert sorted(actual[when]) == sorted(expected[when])
    for name, desc in expected[when].items():
        assert actual[when][name] == desc, name


if __name__ == "__main__":
    with open(SNAPSHOT, "w", encoding="utf-8") as f:
        json.dump(describe_schema_setup(), f, ensure_ascii=False, indent=1, sort_keys=True)
        f.write("\n")
    print("wrote", SNAPSHOT)
