"""database/users.py のうち、test_database.py で確かめていない読み書きのテスト（分割前後で同じ結果になることの確認用）。

イベントポイント・ギャンブル回数・ゲーム戦績・ランクのリセット・初期発行の記録・
退出時のデータ退避と再参加時の復元を、本物の PostgreSQL で確かめる。
"""
from tests.conftest import requires_db, run

pytestmark = requires_db


def _fetch(db, guild_id, sql, *args):
    async def go():
        p = await db.get_pool(guild_id)
        async with p.acquire() as conn:
            return [dict(r) for r in await conn.fetch(sql, *args)]
    return run(go())


def test_role_history_and_transfer_log(db, guild_id):
    run(db.add_role_history(guild_id, 1, 77, "住民", "add"))
    assert _fetch(db, guild_id, "SELECT user_id, role_id, role_name, action FROM role_history WHERE guild_id = $1",
                  guild_id) == [{"user_id": 1, "role_id": 77, "role_name": "住民", "action": "add"}]
    run(db.log_transfer(guild_id, 1, 2, 100, "othello"))
    for bad in [(0, 2, 5), (1, 0, 5), (1, 2, 0), (1, 1, 5)]:
        run(db.log_transfer(guild_id, bad[0], bad[1], bad[2], "x"))
    assert _fetch(db, guild_id, "SELECT sender_id, receiver_id, amount, source FROM transfer_logs WHERE guild_id = $1",
                  guild_id) == [{"sender_id": 1, "receiver_id": 2, "amount": 100, "source": "othello"}]
    run(db.log_transfer(None, 1, 2, 5, "x"))  # サーバーなしは何もしない


def test_event_points(db, guild_id):
    assert run(db.get_event_points(guild_id, 1)) == 0
    assert run(db.add_event_points(guild_id, 1, 30)) == 30
    assert run(db.remove_event_points(guild_id, 1, 10)) == 20
    assert run(db.remove_event_points(guild_id, 1, 999)) == 0  # 0 未満にはならない
    assert run(db.get_event_points(guild_id, 1)) == 0


def test_gambling_count(db, guild_id):
    run(db.get_user(guild_id, 1))
    run(db.increment_gambling_count(guild_id, 1, 100))
    run(db.increment_gambling_count(guild_id, 1))
    user = run(db.get_user(guild_id, 1))
    assert (user["chinchiro_count"], user["chinchiro_daily_bet"]) == (2, 100)
    run(db.reset_gambling_count(guild_id, 1, "2026-12-02"))
    user = run(db.get_user(guild_id, 1))
    assert (user["chinchiro_count"], user["chinchiro_daily_bet"], user["chinchiro_last_date"]) == (0, 0, "2026-12-02")


def _stats(db, guild_id, user_id, game):
    s = run(db.get_user_game_stats(guild_id, user_id, game))
    return {k: s[k] for k in ("game_type", "plays", "wins", "losses", "draws", "total_bet", "total_payout",
                              "net_profit", "max_win", "extra_data")}


def test_game_stats(db, guild_id):
    empty = run(db.get_user_game_stats(guild_id, 1, "slot"))
    assert empty == {"guild_id": guild_id, "user_id": 1, "game_type": "slot", "plays": 0, "wins": 0, "losses": 0,
                     "draws": 0, "total_bet": 0, "total_payout": 0, "net_profit": 0, "max_win": 0, "extra_data": {}}
    run(db.record_game_result(guild_id, 1, "slot", True, False, 100, 500, extra_key="777"))
    run(db.record_game_result(guild_id, 1, "slot", False, False, 100, 0, custom_extra={"spins": 3, "last": "x"}))
    run(db.record_game_result(guild_id, 1, "slot", True, True, 100, 100, extra_key="777",
                              custom_extra={"spins": 2, "last": "y"}))
    run(db.record_game_result(guild_id, 1, "coinflip", False, False, 50, 0))
    assert _stats(db, guild_id, 1, "slot") == {
        "game_type": "slot", "plays": 3, "wins": 1, "losses": 1, "draws": 1, "total_bet": 300, "total_payout": 600,
        "net_profit": 300, "max_win": 500, "extra_data": {"777": 2, "spins": 5, "last": "y"}}
    every = run(db.get_all_user_game_stats(guild_id, 1))
    assert sorted(every) == ["coinflip", "slot"]
    assert every["coinflip"]["losses"] == 1 and every["coinflip"]["extra_data"] == {}
    assert run(db.get_user_game_stats(guild_id, 2)) == {}


def test_resets_and_vc_time(db, guild_id):
    run(db.add_balance(guild_id, 1, 500))
    run(db.add_xp(guild_id, 1, 250, "tc"))
    run(db.add_xp(guild_id, 1, 250, "vc"))
    run(db.add_evaluation_vc_time(guild_id, 1, 60))
    run(db.add_evaluation_vc_time(guild_id, 1, 30))
    run(db.reset_user_rank(guild_id, 1))
    user = run(db.get_user(guild_id, 1))
    assert (user["tc_xp"], user["tc_level"], user["vc_xp"], user["vc_level"]) == (0, 1, 0, 1)
    assert user["evaluation_vc_time"] == 90 and user["balance"] == 500
    run(db.reset_user_balance(guild_id, 1))
    assert run(db.get_balance(guild_id, 1)) == 0


def test_initial_issued_and_ensure_user(db, guild_id):
    assert run(db.check_initial_issued(guild_id, 1)) is False
    run(db.mark_initial_issued(guild_id, 1))
    assert run(db.check_initial_issued(guild_id, 1)) is True
    assert run(db.check_initial_issued(guild_id, 2)) is False
    run(db.ensure_user(guild_id, 3))
    run(db.ensure_user(guild_id, 3))
    assert _fetch(db, guild_id, "SELECT user_id, balance FROM users WHERE guild_id = $1 AND user_id = 3",
                  guild_id) == [{"user_id": 3, "balance": 0}]


def test_leave_archives_and_rejoin_restores(db, guild_id):
    assert run(db.archive_user_data(guild_id, 1)) is False  # まだいない人は退避しない
    assert run(db.restore_user_data(guild_id, 1)) is None
    run(db.add_balance(guild_id, 1, 700))
    run(db.add_xp(guild_id, 1, 250, "tc"))
    run(db.add_event_points(guild_id, 1, 5))
    run(db.mark_initial_issued(guild_id, 1))
    run(db.add_evaluation_vc_time(guild_id, 1, 40))
    before = run(db.get_user(guild_id, 1))
    run(db.delete_user_data(guild_id, 1))
    assert _fetch(db, guild_id, "SELECT 1 FROM users WHERE guild_id = $1 AND user_id = 1", guild_id) == []
    restored = run(db.restore_user_data(guild_id, 1))
    assert restored == {"balance": 700, "tc_xp": before["tc_xp"], "tc_level": before["tc_level"], "vc_xp": 0,
                        "vc_level": 1, "evaluation_vc_time": 40, "event_points": 5, "initial_issued": True}
    after = run(db.get_user(guild_id, 1))
    for key in restored:
        assert after[key] == before[key], key
    assert run(db.restore_user_data(guild_id, 1)) is None  # 一度戻したら退避分は消える
