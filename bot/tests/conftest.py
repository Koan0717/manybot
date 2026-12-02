"""テスト共通の準備。

DB を使うテストは本物の PostgreSQL に対して実行する。環境変数で接続先を渡す:

    TEST_DATABASE_URL            メイン（マスター）DB。必須。未設定なら DB テストはスキップ
    TEST_DEDICATED_DATABASE_URL  サーバー専用DBの振り分けテスト用の別DB。未設定ならそのテストだけスキップ

どちらも中身を書き換えるので、本番のDBは絶対に指定しないこと。
"""
import asyncio
import itertools
import os

import pytest

TEST_DATABASE_URL = os.getenv("TEST_DATABASE_URL")
TEST_DEDICATED_DATABASE_URL = os.getenv("TEST_DEDICATED_DATABASE_URL")

# database モジュールは import 時に DATABASE_URL を読むので、先に差し替える
if TEST_DATABASE_URL:
    os.environ["DATABASE_URL"] = TEST_DATABASE_URL

import database  # noqa: E402

# asyncpg のプールは作ったイベントループに紐づくので、全テストで1つのループを使い回す
_loop = asyncio.new_event_loop()


def run(coro):
    return _loop.run_until_complete(coro)


requires_db = pytest.mark.skipif(not TEST_DATABASE_URL, reason="TEST_DATABASE_URL が未設定")
requires_dedicated_db = pytest.mark.skipif(
    not (TEST_DATABASE_URL and TEST_DEDICATED_DATABASE_URL),
    reason="TEST_DEDICATED_DATABASE_URL が未設定",
)

_ids = itertools.count(1)


@pytest.fixture(scope="session")
def db():
    """スキーマを作ってから database モジュールを渡す。"""
    if not TEST_DATABASE_URL:
        pytest.skip("TEST_DATABASE_URL が未設定")
    run(database.setup_db())
    yield database


@pytest.fixture
def guild_id(db):
    """テストごとに重ならないギルドIDを払い出す（前回の実行の残りとも重ならないよう時刻を混ぜる）。"""
    import time
    database.invalidate_guild_db_cache()
    return int(time.time() * 1000) * 1000 + next(_ids)
