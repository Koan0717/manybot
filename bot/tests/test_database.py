"""database の主な読み書きを本物の PostgreSQL で確かめる（分割前後で同じ結果になることの確認用）。"""
import datetime
import types

import pytest

from tests.conftest import (
    TEST_DEDICATED_DATABASE_URL, requires_db, requires_dedicated_db, run,
)

pytestmark = requires_db


# --- スキーマ ---------------------------------------------------------------

def test_setup_db_can_run_again_without_breaking(db):
    run(db.setup_db())
    p = run(db.get_master_pool())
    for table in ["users", "bot_settings", "shop_items", "rooms", "evaluation_periods",
                  "log_settings", "gacha_settings", "gacha_prizes", "guild_databases"]:
        assert run(p.fetchval("SELECT to_regclass($1)", table)) is not None, table


# --- 残高・送金・XP -----------------------------------------------------------

def test_new_user_starts_with_zero_balance(db, guild_id):
    user = run(db.get_user(guild_id, 1))
    assert user["balance"] == 0
    assert run(db.get_balance(guild_id, 1)) == 0


def test_add_and_remove_balance(db, guild_id):
    assert run(db.add_balance(guild_id, 1, 500)) == 500
    assert run(db.remove_balance(guild_id, 1, 200)) is True
    assert run(db.get_balance(guild_id, 1)) == 300


def test_remove_balance_refuses_overdraft_and_negative(db, guild_id):
    run(db.add_balance(guild_id, 1, 100))
    assert run(db.remove_balance(guild_id, 1, 101)) is False
    assert run(db.remove_balance(guild_id, 1, -5)) is False
    assert run(db.get_balance(guild_id, 1)) == 100


def test_remove_balance_force_allows_negative(db, guild_id):
    run(db.add_balance(guild_id, 1, 100))
    assert run(db.remove_balance(guild_id, 1, 150, force=True)) is True
    assert run(db.get_balance(guild_id, 1)) == -50


def test_transfer_moves_money_and_logs_it(db, guild_id):
    run(db.add_balance(guild_id, 1, 1000))
    assert run(db.transfer_balance(guild_id, 1, 2, 300)) is True
    assert run(db.get_balance(guild_id, 1)) == 700
    assert run(db.get_balance(guild_id, 2)) == 300
    p = run(db.get_pool(guild_id))
    assert run(p.fetchval("SELECT count(*) FROM transfer_logs WHERE guild_id = $1", guild_id)) == 1


@pytest.mark.parametrize("amount, receiver", [(0, 2), (-1, 2), (5000, 2), (10, 1)])
def test_transfer_rejects_invalid(db, guild_id, amount, receiver):
    run(db.add_balance(guild_id, 1, 1000))
    assert run(db.transfer_balance(guild_id, 1, receiver, amount)) is False
    assert run(db.get_balance(guild_id, 1)) == 1000


def test_add_xp_levels_up_and_carries_over(db, guild_id):
    # レベルは 1 から始まり、レベル1→2 に必要なのは 200
    assert db.get_next_level_xp(1) == 200
    assert run(db.add_xp(guild_id, 1, 50, "tc")) is None
    assert run(db.add_xp(guild_id, 1, 160, "tc")) == 2
    user = run(db.get_user(guild_id, 1))
    assert (user["tc_level"], user["tc_xp"]) == (2, 10)
    assert user["vc_level"] == 1


def test_get_top_users_orders_by_level_then_xp(db, guild_id):
    run(db.add_xp(guild_id, 1, 10, "vc"))
    run(db.add_xp(guild_id, 2, 150, "vc"))
    run(db.add_xp(guild_id, 3, 20, "vc"))
    top = run(db.get_top_users(guild_id, "vc", limit=2))
    assert [u["user_id"] for u in top] == [2, 3]


# --- 設定 ---------------------------------------------------------------------

def test_settings_round_trip(db, guild_id):
    run(db.save_setting(guild_id, "CURRENCY_NAME", "ゴールド"))
    run(db.save_setting(guild_id, "ROLE_IDS", ["123", "456"]))
    assert run(db.get_setting_value(guild_id, "CURRENCY_NAME")) == "ゴールド"
    assert run(db.get_setting_value(guild_id, "MISSING")) is None
    loaded = run(db.load_settings())[guild_id]
    # load_settings は数字だけの文字列を int に直す
    assert loaded["ROLE_IDS"] == [123, 456]
    assert loaded["CURRENCY_NAME"] == "ゴールド"


def test_log_channel_round_trip(db, guild_id):
    assert run(db.get_log_channel(guild_id, "gambling")) is None
    run(db.set_log_channel(guild_id, "gambling", 999))
    assert run(db.get_log_channel(guild_id, "gambling")) == 999


# --- ショップ -----------------------------------------------------------------

def test_shop_item_crud(db, guild_id):
    item_id = run(db.add_shop_item(guild_id, "延長券", "評価期間を延ばす", 1000,
                                   reward_role_ids=[1], is_eval_extend=True, extend_days=3))
    items = run(db.get_shop_items(guild_id))
    assert [(i["item_id"], i["name"], i["price"], i["extend_days"]) for i in items] == [(item_id, "延長券", 1000, 3)]

    async def update_from_command():
        # 実際のコマンドと同じく interaction を持つ関数から呼ぶ（get_pool() がここからギルドを探す）
        interaction = types.SimpleNamespace(guild=types.SimpleNamespace(id=guild_id))  # noqa: F841
        await db.update_shop_item(item_id, "延長券", "変更後", 2000)
    run(update_from_command())
    assert run(db.get_shop_item(item_id))["price"] == 2000

    async def delete_from_command():
        interaction = types.SimpleNamespace(guild=types.SimpleNamespace(id=guild_id))  # noqa: F841
        await db.delete_shop_item(item_id)
    run(delete_from_command())
    assert run(db.get_shop_items(guild_id)) == []


# --- 評価期間 -----------------------------------------------------------------

def test_evaluation_period_add_get_extend(db, guild_id):
    start = datetime.datetime(2026, 1, 1, 12, 0)
    end = datetime.datetime(2026, 1, 8, 12, 0)
    run(db.add_evaluation_period(guild_id, 1, start, end))
    assert run(db.get_evaluation_period(guild_id, 1)) == {"start_time": start, "end_time": end}
    assert run(db.extend_evaluation_period(guild_id, 1, 3)) is True
    assert run(db.get_evaluation_period(guild_id, 1))["end_time"] == end + datetime.timedelta(days=3)
    assert run(db.extend_evaluation_period(guild_id, 2, 3)) is False


def test_evaluation_period_accepts_japan_time(db, guild_id):
    """Bot は datetime.now(JST)（タイムゾーン付き）を渡す。TIMESTAMP 列には日本時間のまま入る。"""
    jst = datetime.timezone(datetime.timedelta(hours=9))
    start = datetime.datetime(2026, 12, 3, 23, 30, tzinfo=jst)
    run(db.add_evaluation_period(guild_id, 1, start, start + datetime.timedelta(days=14)))
    assert run(db.get_evaluation_period(guild_id, 1)) == {
        "start_time": datetime.datetime(2026, 12, 3, 23, 30), "end_time": datetime.datetime(2026, 12, 17, 23, 30),
    }
    assert run(db.update_evaluation_period_end(guild_id, 1, datetime.datetime(2026, 12, 20, 9, 0, tzinfo=datetime.timezone.utc))) is True
    assert run(db.get_evaluation_period(guild_id, 1))["end_time"] == datetime.datetime(2026, 12, 20, 18, 0)


# --- 部屋 ---------------------------------------------------------------------

def test_room_lifecycle(db, guild_id):
    channel_id = guild_id + 7
    expire = datetime.datetime(2026, 1, 1, 0, 0)
    run(db.add_room(channel_id, 42, "宿", expire, guild_id=guild_id))
    room = run(db.get_room(channel_id, guild_id=guild_id))
    assert room == {"owner_id": 42, "room_type": "宿", "expire_at": expire, "trigger_channel_id": None}
    assert run(db.get_room(channel_id)) == room  # guild_id なしは全DBから探す
    owned = run(db.get_owned_rooms(42, ["宿"], guild_id=guild_id))
    assert [r["channel_id"] for r in owned] == [channel_id]
    run(db.remove_room(channel_id))
    assert run(db.get_room(channel_id, guild_id=guild_id)) is None


# --- ガチャ -------------------------------------------------------------------

def test_gacha_settings_and_prizes(db, guild_id):
    assert run(db.get_gacha_settings(guild_id)) == {
        "allowed_role_ids": [], "pull_cost": 0, "is_enabled": True, "panel_channel_id": ""}
    run(db.save_gacha_settings(guild_id, [11, 22], 300, False, 77))
    assert run(db.get_gacha_settings(guild_id)) == {
        "allowed_role_ids": ["11", "22"], "pull_cost": 300, "is_enabled": False, "panel_channel_id": "77"}
    run(db.replace_gacha_prizes(guild_id, [
        {"prize_number": 2, "prize_name": "はずれ"},
        {"prize_number": 1, "prize_name": "大当たり", "weight": 5, "reward_coins": 1000},
    ]))
    prizes = run(db.get_gacha_prizes(guild_id))
    assert [(p["prize_number"], p["prize_name"], p["weight"], p["reward_coins"]) for p in prizes] == [
        (1, "大当たり", 5, 1000), (2, "はずれ", 1, 0)]


# --- 純粋な関数 ---------------------------------------------------------------

def test_mask_db_url_hides_password(db):
    assert db.mask_db_url("postgresql://user:secret@host:5432/db") == "postgresql://user:****@host:5432/db"
    assert db.mask_db_url("") == "(未設定)"
    assert db.mask_db_url("no-at-sign") == "(設定あり)"


# --- 専用DBへの振り分け -------------------------------------------------------

def test_guild_without_dedicated_db_uses_master(db, guild_id):
    assert run(db.get_pool(guild_id)) is run(db.get_master_pool())


@requires_dedicated_db
def test_dedicated_db_routing(db, guild_id):
    run(db.set_guild_db_url(guild_id, TEST_DEDICATED_DATABASE_URL))
    try:
        master = run(db.get_master_pool())
        dedicated = run(db.get_pool(guild_id))
        assert dedicated is not master

        run(db.add_balance(guild_id, 1, 123))
        assert run(dedicated.fetchval(
            "SELECT balance FROM users WHERE guild_id = $1 AND user_id = 1", guild_id)) == 123
        assert run(master.fetchval(
            "SELECT count(*) FROM users WHERE guild_id = $1", guild_id)) == 0

        # 引数なしの get_pool() は呼び出し元の interaction からギルドを見つける
        async def command_handler():
            interaction = types.SimpleNamespace(guild=types.SimpleNamespace(id=guild_id))  # noqa: F841
            return await db.get_pool()
        assert run(command_handler()) is dedicated

        assert dedicated in run(db.get_all_configured_pools())
    finally:
        run(db.set_guild_db_url(guild_id, None))
    assert run(db.get_pool(guild_id)) is run(db.get_master_pool())
