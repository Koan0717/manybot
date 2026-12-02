"""cogs.gambling（カジノ機能）のテスト。分割などのリファクタリングの前後で同じ結果になることを確かめる。"""
import json
import os
import random
import types

import pytest

import database
import cogs.gambling as gambling
from tests.conftest import requires_db, run
from tests.fakes import FakeBot, all_messages, fake_interaction
from tests.gambling_surface import describe_gambling

SNAPSHOT = os.path.join(os.path.dirname(__file__), "gambling_api_snapshot.json")


# --- 外から見える形 -----------------------------------------------------------

def test_names_methods_and_panel_buttons_are_unchanged():
    with open(SNAPSHOT, encoding="utf-8") as f:
        expected = json.load(f)
    actual = json.loads(json.dumps(describe_gambling(gambling), ensure_ascii=False))
    assert sorted(set(expected["names"]) - set(actual["names"])) == [], "なくなった名前がある"
    for name, desc in expected["names"].items():
        assert actual["names"][name] == desc, f"{name} の形が変わった"
    # 設置済みパネルのボタンは custom_id で結びついているので、1つでも変わると押せなくなる
    assert actual["persistent_views"] == expected["persistent_views"]


def test_cog_registers_all_panels_and_employee_command():
    bot = FakeBot()

    async def load():
        cog = gambling.Gambling(bot)
        await cog.cog_load()
        return cog
    cog = run(load())
    assert [type(v).__name__ for v in bot.views] == [
        "ChinchiroView", "CoinflipView", "SlotView", "BlackjackView",
        "RouletteView", "HorseRacingView", "HighLowView"]
    assert "賭博従業員" in bot.tree.commands
    run(cog.cog_unload())
    assert "賭博従業員" not in bot.tree.commands


# --- サーバーごとの設定がゲームに効くこと -------------------------------------
# ゲーム画面の一部は、Cog 起動時に覚えた Bot から設定を読む。分割でここが切れると
# 管理者の設定が無視されて既定値で遊ばれてしまう。

GID = 424242


def _start_cog(settings):
    bot = FakeBot({GID: settings})
    gambling.Gambling(bot)
    return bot


def test_chinchiro_uses_server_multiplier_settings():
    _start_cog({"GAMBLE_CHINCHIRO_MUL_PINZORO": 9.0, "GAMBLE_CHINCHIRO_MUL_HIFUMI": -4.0})
    guild = types.SimpleNamespace(id=GID)  # noqa: F841  設定はここからサーバーを探して読まれる

    async def go():
        view = gambling.ChinchiroGameView(types.SimpleNamespace(id=1), 100)
        return view.get_rank_and_score([1, 1, 1]), view.get_rank_and_score([1, 2, 3]), view.get_rank_and_score([2, 2, 5])
    pinzoro, hifumi, normal = run(go())
    assert pinzoro == ("ピンゾロ", 1000, 9.0)
    assert hifumi == ("ヒフミ", -100, -4.0)
    assert normal == ("出目5", 105, 1.0)


def test_blackjack_uses_server_outcome_rates():
    _start_cog({"GAMBLE_BLACKJACK_RATE_NORMAL_WIN": 0.0001, "GAMBLE_BLACKJACK_RATE_BJ_WIN": 0.0001,
                "GAMBLE_BLACKJACK_RATE_DRAW": 1000.0, "GAMBLE_BLACKJACK_RATE_LOSE": 0.0001})
    guild = types.SimpleNamespace(id=GID)  # noqa: F841

    async def go():
        view = gambling.BlackjackGameView.__new__(gambling.BlackjackGameView)
        return [view.determine_target_outcome() for _ in range(30)]
    assert set(run(go())) == {"draw"}


# --- 計算 ---------------------------------------------------------------------

def test_parse_highlow_table():
    assert gambling.parse_highlow_table(None) == []
    assert gambling.parse_highlow_table("1.8, 3.2,6") == [1.8, 3.2, 6.0]
    assert gambling.parse_highlow_table("1.8,abc,6") == [1.8]          # 読めない所で止める
    assert gambling.parse_highlow_table("2,0,3") == [2.0]              # 0 は止める
    assert gambling.parse_highlow_table("0.5,0,1.5", allow_zero=True, upper=1.0) == [0.5, 0.0, 1.0]
    assert gambling.parse_highlow_table(2) == [2.0]


def test_highlow_total_mul_extends_table_with_per_round_multiplier():
    s = {"table": [1.8, 3.0], "mul": 2.0}
    assert gambling.highlow_total_mul(s, 0) == 1.0
    assert gambling.highlow_total_mul(s, 2) == 3.0
    assert gambling.highlow_total_mul(s, 4) == 12.0
    assert gambling.highlow_total_mul({"table": [], "mul": 1.5}, 2) == 2.25


def test_highlow_rates_prefers_per_streak_win_rate():
    s = {"win": 0.45, "draw": 0.07, "lose": 0.48, "win_table": [0.9]}
    assert gambling.highlow_rates(s, 0) == pytest.approx((0.9, 0.07, 0.03))
    assert gambling.highlow_rates(s, 1) == (0.45, 0.07, 0.48)


def test_highlow_settings_reads_server_settings():
    bot = FakeBot({GID: {"GAMBLE_HIGHLOW_MUL": "2.5", "GAMBLE_HIGHLOW_MAX_STREAK": 3,
                         "GAMBLE_HIGHLOW_STREAK_MULS": "2,4"}})
    s = gambling.highlow_settings(bot, GID)
    assert (s["mul"], s["max_streak"], s["table"], s["win"]) == (2.5, 3, [2.0, 4.0], 0.45)


def test_highlow_next_card_never_returns_impossible_cards():
    random.seed(1)
    s = {"win": 1.0, "draw": 0.0, "lose": 0.0}
    for _ in range(50):
        outcome, (value, suit) = gambling.highlow_next_card(5, "high", s)
        assert outcome == "win" and 5 < value <= 13 and suit in gambling.HL_SUITS
    # K で High は勝てないので負けに、負けのカードも無い A で Low は引き分けになる
    assert gambling.highlow_next_card(13, "high", s)[0] == "lose"
    assert gambling.highlow_next_card(1, "low", s) [0] == "lose"
    assert gambling.highlow_next_card(1, "high", {"win": 0.0, "draw": 0.0, "lose": 1.0})[0] == "draw"


def test_hl_card_text():
    assert gambling.hl_card_text((1, "♠️")) == "♠️ **A**"
    assert gambling.hl_card_text((13, "♥️")) == "♥️ **K**"


def test_render_horse_track():
    text = gambling.render_horse_track({1: 3, 2: 15}, track_length=5)
    lines = text.split("\n")
    assert lines[0] == "🏁━━━━━━━ [START]"
    assert lines[1].startswith("1️⃣🟥 ┫━━━🏇━━┣")
    assert "🏆" in lines[2]
    assert len(lines) == 1 + len(gambling.HORSE_DATA)


@pytest.mark.parametrize("game, e, expected", [
    ("coinflip", 1.0, (50.0, 50.0, 0.0)),
    ("slot", 2.0, (100.0, 0.0, 0.0)),
    ("chinchiro", 1.0, (44.5, 44.5, 11.0)),
    ("blackjack", 0.95, (43.0, 48.0, 9.0)),
    ("horse", 1.5, (pytest.approx(100 / 3), pytest.approx(200 / 3), 100.0)),
    ("unknown", 1.0, (0.0, 0.0, 0.0)),
])
def test_calculate_gamble_win_rates(game, e, expected):
    assert gambling.calculate_gamble_win_rates(game, e) == pytest.approx(expected)


def test_get_win_rate_str():
    assert gambling.get_win_rate_str("coinflip", 1.0) == "プレイヤー勝率: 50.0% / Bot勝率: 50.0%"
    assert gambling.get_win_rate_str("slot", 2.0) == "当選率: 100.0%"
    assert gambling.get_win_rate_str("chinchiro", 1.0).endswith("引き分け: 11.0%")
    assert gambling.get_win_rate_str("horse", 4.5) == "単勝当選率: 100.0% / 複勝当選率: 100.0%"


# --- 賭け金の入力（本物のDB） -------------------------------------------------

def _submit(modal_cls, bot, guild_id, value):
    async def go():
        modal = modal_cls()
        modal.bet_input._value = value
        it = fake_interaction(bot, guild_id)
        await modal.on_submit(it)
        return it
    return run(go())


@requires_db
@pytest.mark.parametrize("modal", ["ChinchiroBetModal", "CoinflipBetModal"])
def test_bet_modal_rejects_non_number(db, guild_id, modal):
    it = _submit(getattr(gambling, modal), FakeBot(), guild_id, "abc")
    assert all_messages(it) == ["数字を入力してください。"]


@requires_db
@pytest.mark.parametrize("modal", ["ChinchiroBetModal", "CoinflipBetModal"])
def test_bet_modal_rejects_insufficient_balance(db, guild_id, modal):
    run(database.add_balance(guild_id, 1, 50))
    it = _submit(getattr(gambling, modal), FakeBot(), guild_id, "100")
    assert all_messages(it) == ["残高不足です。"]
    assert run(database.get_balance(guild_id, 1)) == 50


@requires_db
def test_chinchiro_bet_starts_game_and_takes_the_bet(db, guild_id):
    run(database.add_balance(guild_id, 1, 1000))
    it = _submit(gambling.ChinchiroBetModal, FakeBot(), guild_id, "300")
    [(content, kwargs)] = it.followup.sent
    assert content.startswith("🎲 **チンチロリン開始！** (本日 1/10回目)")
    assert isinstance(kwargs["view"], gambling.ChinchiroGameView)
    assert run(database.get_balance(guild_id, 1)) == 700


@requires_db
def test_coinflip_bet_shows_choice_without_taking_the_bet_yet(db, guild_id):
    run(database.add_balance(guild_id, 1, 1000))
    it = _submit(gambling.CoinflipBetModal, FakeBot(), guild_id, "300")
    [(content, kwargs)] = it.followup.sent
    assert content.startswith("🪙 **コイントス！**")
    assert isinstance(kwargs["view"], gambling.CoinflipGameView)
    assert run(database.get_balance(guild_id, 1)) == 1000


@requires_db
def test_bet_modal_reports_error_once_when_something_breaks_after_defer(db, guild_id, monkeypatch):
    """defer した後で失敗しても、二重応答にならずエラーを1回だけ返す。"""
    async def broken(*a, **k):
        raise RuntimeError("DB が落ちた")
    monkeypatch.setattr(database, "get_balance", broken)
    it = _submit(gambling.ChinchiroBetModal, FakeBot(), guild_id, "100")
    assert all_messages(it) == ["エラーが発生しました。時間をおいてもう一度お試しください。"]
