"""どう森機能のDB操作（doumori/db.py）のテスト。本物の PostgreSQL で、分割の前後で同じ結果になることを確かめる。

設定・マイル・昇格・チケット・道具・図鑑・浮上時間・デイリーミッションの読み書きを確かめる。
"""
import datetime
import random

import pytest

from doumori import db as ddb
from doumori.data import DEFAULT_RANKS
from tests.conftest import requires_db, run
from tests.surface import names_imported_from

pytestmark = requires_db


def _fetch(guild_id, sql, *args):
    async def go():
        p = await ddb.get_pool(guild_id)
        async with p.acquire() as conn:
            return [dict(r) for r in await conn.fetch(sql, *args)]
    return run(go())


def test_names_used_by_the_cogs_exist():
    import ast
    import os
    root = os.path.dirname(os.path.dirname(__file__))
    used = set()
    for dirpath, _, files in os.walk(os.path.join(root, "cogs", "doumori")):
        for fn in files:
            if fn.endswith(".py"):
                tree = ast.parse(open(os.path.join(dirpath, fn), encoding="utf-8").read())
                used |= {n.attr for n in ast.walk(tree)
                         if isinstance(n, ast.Attribute) and isinstance(n.value, ast.Name) and n.value.id == "db"}
    assert used and not sorted(n for n in used if not hasattr(ddb, n))
    assert not sorted(n for n in names_imported_from("doumori.db") if not hasattr(ddb, n))


def test_schema_is_prepared_once_per_pool(db, guild_id, monkeypatch):
    calls = []

    async def ensure(p):
        calls.append(id(p))
    monkeypatch.setitem(ddb.get_pool.__globals__, "_ensure_schema", ensure)
    pools = ddb.get_pool.__globals__["_ensured_pools"]
    saved = set(pools)
    pools.clear()
    try:
        run(ddb.get_pool(guild_id))
        run(ddb.get_pool(guild_id))
    finally:
        pools.update(saved)
    assert len(calls) == 1


# ---------------------------------------------------------------- 設定

def test_settings_round_trip_and_defaults(db, guild_id):
    s = run(ddb.get_settings(guild_id))
    assert s == ddb.DEFAULT_SETTINGS and s is not ddb.DEFAULT_SETTINGS
    assert run(ddb.is_enabled(guild_id)) is False
    run(ddb.save_settings(guild_id, {"doumori_enabled": True, "miles_per_ticket": 250, "mission_staff_role_ids": [1, 2],
                                     "ticket_notify_channel_id": "123", "x": {"a": 1}}))
    run(ddb.save_settings(guild_id, {"miles_per_ticket": 300}))
    s = run(ddb.get_settings(guild_id))
    assert s["doumori_enabled"] is True and s["miles_per_ticket"] == 300 and s["mission_staff_role_ids"] == [1, 2]
    assert s["ticket_notify_channel_id"] == 123  # 数字だけの文字列は JSON として数値に戻る（今の動きのまま）
    assert s["x"] == {"a": 1}
    assert run(ddb.is_enabled(guild_id)) is True
    run(ddb.save_settings(guild_id, {"ticket_notify_message": "こんにちは {user}"}))
    assert run(ddb.get_settings(guild_id))["ticket_notify_message"] == "こんにちは {user}"


@pytest.mark.parametrize("value, expected", [
    ("true", True), (" ON ", True), ("1", True), ("yes", True), ("false", False), ("", False), (1, True), (0, False),
    (None, False),
])
def test_as_bool(value, expected):
    assert ddb.as_bool(value) is expected


def test_as_int_and_float():
    assert ddb.as_int("3.9", 1) == 3 and ddb.as_int(None, 7) == 7 and ddb.as_int("x", 2) == 2
    assert ddb.as_float("2.5", 0) == 2.5 and ddb.as_float(None, 1.5) == 1.5


def test_daily_slot_count(db, guild_id):
    assert run(ddb.get_daily_slot_count(guild_id)) == 3
    for value, expected in [(5, 5), (0, 3), (31, 3), ("30", 30)]:
        run(ddb.save_settings(guild_id, {"daily_mission_slot_count": value}))
        assert run(ddb.get_daily_slot_count(guild_id)) == expected


# ---------------------------------------------------------------- マイル・昇格

def test_users_and_miles(db, guild_id):
    user = run(ddb.get_user(guild_id, 1))
    assert (user["guild_id"], user["user_id"], user["tickets"]) == (guild_id, 1, 0)
    miles = run(ddb.get_user_miles(guild_id, 1))
    assert (miles["miles"], miles["rank_level"]) == (0, 1)
    assert run(ddb.add_miles(guild_id, 2, -50)) == 0  # 新規でもマイナスにはならない
    assert run(ddb.add_miles(guild_id, 1, 500)) == 500
    assert run(ddb.add_miles(guild_id, 1, -800)) == 0
    assert run(ddb.admin_add_miles(guild_id, 1, 300, 99, "配布")) == 300
    assert run(ddb.admin_remove_miles(guild_id, 1, 500, 99, "回収")) == (0, 300)
    assert _fetch(guild_id, "SELECT user_id, admin_id, amount, action, reason FROM doumori_mile_logs "
                            "WHERE guild_id = $1 ORDER BY id", guild_id) == [
        {"user_id": 1, "admin_id": 99, "amount": 300, "action": "grant", "reason": "配布"},
        {"user_id": 1, "admin_id": 99, "amount": 300, "action": "revoke", "reason": "回収"}]


def test_rank_up_and_ranks(db, guild_id):
    run(ddb.add_miles(guild_id, 1, 1000))
    _fetch(guild_id, "UPDATE doumori_miles SET mission_count = 5 WHERE guild_id = $1 AND user_id = 1 RETURNING 1", guild_id)
    run(ddb.rank_up(guild_id, 1, 3, 400))
    run(ddb.rank_up(guild_id, 2, 2, 400))
    m1, m2 = run(ddb.get_user_miles(guild_id, 1)), run(ddb.get_user_miles(guild_id, 2))
    assert (m1["miles"], m1["rank_level"], m1["mission_count"]) == (600, 3, 0)
    assert (m2["miles"], m2["rank_level"]) == (0, 2)
    ranks = run(ddb.get_ranks(guild_id))
    assert [r["level"] for r in ranks] == sorted(r["level"] for r in ranks)
    assert {r["level"] for r in DEFAULT_RANKS} <= {r["level"] for r in ranks}


def test_diy_days_since(db, guild_id):
    assert run(ddb.diy_days_since(guild_id, 1)) is None
    run(ddb.update_last_diy_at(guild_id, 1))
    days = run(ddb.diy_days_since(guild_id, 1))
    assert 0 <= float(days) < 0.01


# ---------------------------------------------------------------- チケット・道具・図鑑

def test_tickets(db, guild_id):
    assert run(ddb.add_tickets(guild_id, 1, 3)) == 3
    assert run(ddb.add_tickets(guild_id, 1, -10)) == 0
    run(ddb.add_tickets(guild_id, 1, 2))
    assert run(ddb.spend_tickets(guild_id, 1, 3)) is None
    assert run(ddb.spend_tickets(guild_id, 1, 2)) == 0


def test_buy_tickets_with_miles(db, guild_id):
    assert run(ddb.buy_tickets_with_miles(guild_id, 1, 2, 100)) == {"success": False, "needed": 200, "current": 0}
    run(ddb.add_miles(guild_id, 1, 250))
    assert run(ddb.buy_tickets_with_miles(guild_id, 1, 0, 100)) == {
        "success": True, "spent": 100, "count": 1, "new_miles": 150, "new_tickets": 1}
    assert run(ddb.buy_tickets_with_miles(guild_id, 1, 2, 100)) == {"success": False, "needed": 200, "current": 150}


def test_items(db, guild_id):
    assert run(ddb.get_item_count(guild_id, 1, "net")) == 0
    assert run(ddb.use_item(guild_id, 1, "net")) is False
    assert run(ddb.add_item(guild_id, 1, "net", 2)) == 2
    assert run(ddb.use_item(guild_id, 1, "net")) is True
    assert run(ddb.get_item_count(guild_id, 1, "net")) == 1
    assert run(ddb.add_item(guild_id, 1, "net", -5)) == 0
    assert run(ddb.use_item(guild_id, 1, "net")) is False


def test_collection_duplicates_and_leaderboard(db, guild_id):
    assert run(ddb.record_catch(guild_id, 1, "fish", "bass", False)) is True
    assert run(ddb.record_catch(guild_id, 1, "fish", "bass", True)) is False
    run(ddb.record_catch(guild_id, 1, "fish", "bass", False))
    run(ddb.record_catch(guild_id, 1, "bug", "ant", False))
    run(ddb.record_catch(guild_id, 2, "fish", "bass", False))
    col = run(ddb.get_collection(guild_id, 1, "fish"))
    assert [(c["creature_id"], c["count"], c["has_shiny"]) for c in col] == [("bass", 3, True)]
    assert run(ddb.take_duplicates(guild_id, 1)) == [
        {"category": "fish", "creature_id": "bass", "has_shiny": True, "old_count": 3}]
    assert run(ddb.take_duplicates(guild_id, 1)) == []
    assert run(ddb.get_collection(guild_id, 1, "fish"))[0]["count"] == 1
    assert run(ddb.get_leaderboard(guild_id)) == [{"user_id": 1, "caught_types": 2}, {"user_id": 2, "caught_types": 1}]


def test_activity_seconds_turn_into_tickets(db, guild_id):
    assert run(ddb.add_activity_seconds(guild_id, 1, 50, 60)) == (0, 0)
    assert run(ddb.add_activity_seconds(guild_id, 1, 150, 60)) == (3, 3)
    user = run(ddb.get_user(guild_id, 1))
    assert (user["vc_total_seconds"], user["vc_unclaimed_seconds"]) == (200, 20)
    assert run(ddb.add_activity_seconds(guild_id, 1, 1000, 0)) == (0, 0)  # 必要時間 0 は換算しない


# ---------------------------------------------------------------- デイリーミッション

def test_today_key_is_jst():
    assert ddb.today_key() == datetime.datetime.now(ddb.JST).strftime("%Y-%m-%d")


def _add_master(guild_id, title, target_rank=0, reward=100, active=True):
    return _fetch(guild_id, "INSERT INTO doumori_missions_master (guild_id, title, description, target_rank, reward_miles, is_active) "
                            "VALUES ($1, $2, $3, $4, $5, $6) RETURNING id",
                  guild_id, title, title + "の説明", target_rank, reward, active)[0]["id"]


def test_daily_missions_use_server_masters_and_rank(db, guild_id):
    random.seed(1)
    a = _add_master(guild_id, "A", reward=150)
    _add_master(guild_id, "B", target_rank=2)
    c = _add_master(guild_id, "C")
    _add_master(guild_id, "D", active=False)
    run(ddb.save_settings(guild_id, {"daily_mission_slot_count": 5}))
    missions = run(ddb.get_or_create_daily_missions(guild_id, 1, rank_level=1))
    assert [m["mission_slot"] for m in missions] == [1, 2]  # 階級1で使えるのは A と C だけ
    assert sorted(m["mission_id"] for m in missions) == [a, c]
    assert {m["date_key"] for m in missions} == {ddb.today_key()}
    again = run(ddb.get_or_create_daily_missions(guild_id, 1, rank_level=1))
    assert [m["mission_id"] for m in again] == [m["mission_id"] for m in missions]  # 同じ日は作り直さない
    assigned = _fetch(guild_id, "SELECT title, times_assigned FROM doumori_missions_master WHERE guild_id = $1 ORDER BY id", guild_id)
    assert assigned == [{"title": "A", "times_assigned": 1}, {"title": "B", "times_assigned": 0},
                        {"title": "C", "times_assigned": 1}, {"title": "D", "times_assigned": 0}]
    rank2 = run(ddb.get_or_create_daily_missions(guild_id, 2, rank_level=2))
    assert sorted(m["mission_title"] for m in rank2) == ["A", "B", "C"]


def test_daily_missions_rebuild_when_slots_shrink(db, guild_id):
    random.seed(2)
    for t in "ABCD":
        _add_master(guild_id, t)
    run(ddb.save_settings(guild_id, {"daily_mission_slot_count": 4}))
    first = run(ddb.get_or_create_daily_missions(guild_id, 1))
    assert len(first) == 4
    run(ddb.submit_mission_report(guild_id, 1, ddb.today_key(), 1, "https://proof/1"))
    run(ddb.submit_mission_report(guild_id, 1, ddb.today_key(), 3, "https://proof/3"))
    run(ddb.save_settings(guild_id, {"daily_mission_slot_count": 2}))
    second = run(ddb.get_or_create_daily_missions(guild_id, 1))
    assert [m["mission_slot"] for m in second] == [1, 2]
    assert second[0]["status"] == "submitted" and second[0]["mission_title"] == first[0]["mission_title"]
    # 枠の外になった未報告の枠は消し、報告済みの枠は残す
    assert _fetch(guild_id, "SELECT mission_slot, status FROM doumori_daily_missions WHERE guild_id = $1 ORDER BY mission_slot",
                  guild_id) == [{"mission_slot": 1, "status": "submitted"}, {"mission_slot": 2, "status": "pending"},
                                {"mission_slot": 3, "status": "submitted"}]


def test_active_masters_builtin_when_nothing_exists(db, guild_id):
    class Conn:
        async def fetch(self, sql, *args):
            return []
    masters = run(ddb._active_masters(Conn(), guild_id, 1))
    assert [m["title"] for m in masters] == ["VC交流", "雑談チャット", "魚釣り挑戦"]
    assert {m["id"] for m in masters} == {None}


def test_submit_and_approve_missions(db, guild_id):
    random.seed(3)
    for t, r in [("A", 100), ("B", 200), ("C", 300)]:
        _add_master(guild_id, t, reward=r)
    missions = run(ddb.get_or_create_daily_missions(guild_id, 1))
    key = ddb.today_key()
    by_slot = {m["mission_slot"]: m for m in missions}
    run(ddb.submit_mission_report(guild_id, 1, key, 2, "https://p/2"))
    assert [m["status"] for m in run(ddb.get_or_create_daily_missions(guild_id, 1))] == ["pending", "submitted", "pending"]
    res = run(ddb.approve_missions(guild_id, 1, key, 2, 77))
    assert res == {"approved_count": 1, "reward_miles": by_slot[2]["reward_miles"], "miles": by_slot[2]["reward_miles"],
                   "rank_level": 1, "mission_count": 1, "total_mission_count": 1}
    assert run(ddb.approve_missions(guild_id, 1, key, 2, 77)) is None
    run(ddb.submit_mission_report(guild_id, 1, key, 0, "https://p/all"))
    statuses = _fetch(guild_id, "SELECT mission_slot, status, proof_url FROM doumori_daily_missions WHERE guild_id = $1 "
                                "ORDER BY mission_slot", guild_id)
    assert statuses == [{"mission_slot": 1, "status": "submitted", "proof_url": "https://p/all"},
                        {"mission_slot": 2, "status": "approved", "proof_url": "https://p/2"},
                        {"mission_slot": 3, "status": "submitted", "proof_url": "https://p/all"}]
    res = run(ddb.approve_missions(guild_id, 1, key, 0, 77))
    assert res["approved_count"] == 2 and res["reward_miles"] == 600 - by_slot[2]["reward_miles"]
    assert (res["miles"], res["mission_count"], res["total_mission_count"]) == (600, 3, 3)
    logs = _fetch(guild_id, "SELECT staff_id, reward_miles FROM doumori_mission_logs WHERE guild_id = $1", guild_id)
    assert len(logs) == 3 and {lg["staff_id"] for lg in logs} == {77}
    done = _fetch(guild_id, "SELECT SUM(times_completed) AS n FROM doumori_missions_master WHERE guild_id = $1", guild_id)
    assert done == [{"n": 3}]
