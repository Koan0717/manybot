"""カジノ設定画面（/賭博従業員 設定・管理パネルのギャンブル設定）のテスト。

画面どうしは互いに行き来する（ゲーム選択 → ゲームごとの設定 → 入力画面 → 設定画面に戻る …）。
ファイルを分けたときに行き先の画面が見つからなくなると、そのボタンだけが押せなくなるので、
全ての行き来を実際に押して確かめる。
"""
import json
import os
import types

import pytest

import cogs.gambling as gambling
from tests.conftest import requires_db, run
from tests.fakes import FakeBot, FakeChannel, all_messages, fake_interaction
from tests.gambling_settings_surface import (
    GID, auto_expectation_settings, describe_settings_ui, describe_view,
)

SNAPSHOT = os.path.join(os.path.dirname(__file__), "gambling_settings_snapshot.json")


def _snapshot():
    with open(SNAPSHOT, encoding="utf-8") as f:
        return json.load(f)


def _json(x):
    return json.loads(json.dumps(x, ensure_ascii=False))


# --- 見た目 ---------------------------------------------------------------------

def test_screens_modals_and_panels_look_the_same():
    expected = _snapshot()["ui"]
    actual = _json(describe_settings_ui())
    for section in expected:
        assert actual[section] == expected[section], f"{section} が変わった"
    assert actual.keys() == expected.keys()


@requires_db
@pytest.mark.parametrize("case", sorted(json.load(open(SNAPSHOT, encoding="utf-8"))["auto_expectation"]))
def test_auto_expectation_writes_the_same_rates(db, case):
    expected = _snapshot()["auto_expectation"][case]
    parts = case.split(":")
    base = {"GAMBLE_HORSE_MUL_TAN": 3.0, "GAMBLE_HORSE_MUL_FUKU": 1.2} if len(parts) == 3 else None
    actual = auto_expectation_settings(parts[0], float(parts[1]), base)
    assert actual == pytest.approx(expected)


# --- 画面の行き来 -----------------------------------------------------------------

def _inter(bot, user, guild_id=GID):
    inter = fake_interaction(bot, guild_id)
    inter.user = user
    inter.message = types.SimpleNamespace(id=99, delete=_noop)
    inter.edited_original = []

    async def edit_original_response(**kwargs):
        inter.edited_original.append(kwargs)
    inter.edit_original_response = edit_original_response
    return inter


async def _noop(*a, **k):
    return None


def _item(view, cls):
    found = [i for i in view.children if isinstance(i, cls)]
    assert len(found) == 1, f"{cls.__name__} が {len(found)} 個"
    return found[0]


def _bot():
    return FakeBot({GID: {}})


def test_game_select_opens_game_settings_and_keeps_where_to_go_back():
    bot, user = _bot(), object()
    view = gambling.GambleSettingsView(user, back_to="employee")
    select = _item(view, gambling.GambleGameSelect)
    select._values = ["slot"]
    inter = _inter(bot, user)
    run(select.callback(inter))
    (edited,) = inter.response.edited
    sub = edited["view"]
    assert type(sub) is gambling.GambleGameSettingsView
    assert (sub.game_key, sub.back_to, sub.user) == ("slot", "employee", user)
    assert edited["embed"].title == "🎰 スロット 詳細設定"


def test_other_users_cannot_press_settings_buttons():
    bot, owner, other = _bot(), object(), object()
    view = gambling.GambleSettingsView(owner)
    select = _item(view, gambling.GambleGameSelect)
    select._values = ["slot"]
    inter = _inter(bot, other)
    run(select.callback(inter))
    assert all_messages(inter) == ["操作権限がありません。"]
    assert inter.response.edited == []


def test_game_settings_back_button_returns_to_game_select():
    bot, user = _bot(), object()
    view = gambling.GambleGameSettingsView(user, "coinflip", bot, back_to="employee")
    inter = _inter(bot, user)
    run(_item(view, gambling.GambleSubSettingsBackButton).callback(inter))
    (edited,) = inter.response.edited
    assert type(edited["view"]) is gambling.GambleSettingsView
    assert edited["view"].back_to == "employee"
    assert edited["embed"].title == "🎰 ギャンブル詳細設定パネル"


def test_settings_back_button_returns_to_employee_panel():
    bot, user = _bot(), object()
    view = gambling.GambleSettingsView(user, back_to="employee")
    inter = _inter(bot, user)
    run(_item(view, gambling.GambleSettingsBackButton).callback(inter))
    (edited,) = inter.edited_original
    assert type(edited["view"]) is gambling.GambleEmployeePanelView
    assert edited["embed"].title == "🎰 ギャンブル管理パネル"


def test_settings_back_button_from_admin_closes_panel():
    bot, user = _bot(), object()
    view = gambling.GambleSettingsView(user, back_to="admin")
    inter = _inter(bot, user)
    run(_item(view, gambling.GambleSettingsBackButton).callback(inter))
    assert all_messages(inter) == ["このパネルは無効になりました。メッセージを削除してください。"]


@pytest.mark.parametrize("game_key", ["chinchiro", "coinflip", "slot", "blackjack", "roulette", "horse"])
def test_game_settings_open_their_input_screens(game_key):
    bot, user = _bot(), object()
    view = gambling.GambleGameSettingsView(user, game_key, bot, back_to="employee")

    inter = _inter(bot, user)
    run(_item(view, gambling.GambleExpectationButton).callback(inter))
    (modal,) = inter.response.modals
    assert type(modal) is gambling.GambleAutoExpectationModal
    assert (modal.game_key, modal.back_to) == (game_key, "employee")

    for cls in (gambling.GambleRateSelect, gambling.GambleMultiplierSelect):
        select = _item(view, cls)
        select._values = [select.options[-1].value]
        inter = _inter(bot, user)
        run(select.callback(inter))
        (modal,) = inter.response.modals
        assert type(modal) is gambling.GambleDetailSettingsModal
        assert (modal.key, modal.game_key, modal.back_to) == (select.options[-1].value, game_key, "employee")


def test_common_settings_open_input_screen():
    bot, user = _bot(), object()
    view = gambling.GambleGameSettingsView(user, "common", bot)
    select = _item(view, gambling.GambleCommonSelect)
    select._values = ["GAMBLE_TAX_RATE"]
    inter = _inter(bot, user)
    run(select.callback(inter))
    (modal,) = inter.response.modals
    assert type(modal) is gambling.GambleDetailSettingsModal
    assert (modal.key, modal.game_key) == ("GAMBLE_TAX_RATE", "common")


def test_employee_panel_buttons():
    bot, user = _bot(), object()
    panel = gambling.GambleEmployeePanelView(user, bot)

    inter = _inter(bot, user)
    run(panel.gamble_config_btn.callback(inter))
    (edited,) = inter.response.edited
    assert type(edited["view"]) is gambling.GambleSettingsView
    assert edited["view"].back_to == "employee"

    inter = _inter(bot, user)
    run(panel.reset_limit_btn.callback(inter))
    (edited,) = inter.response.edited
    assert type(edited["view"]) is gambling.GambleLimitResetView
    assert edited["embed"].title == "🔓 1日10回の制限解除"


def test_limit_reset_back_button_returns_to_employee_panel():
    bot, user = _bot(), object()
    view = gambling.GambleLimitResetView(user, bot)
    inter = _inter(bot, user)
    run(view.back_callback(inter))
    (edited,) = inter.response.edited
    assert type(edited["view"]) is gambling.GambleEmployeePanelView


def test_employee_command_checks_permission(monkeypatch):
    import helpers
    bot = _bot()
    group = gambling.GambleEmployeeGroup(bot)
    (cmd,) = group.commands

    monkeypatch.setattr(helpers, "has_gamble_manager_role", lambda b, u: False)
    inter = _inter(bot, object())
    run(cmd.callback(group, inter))
    assert all_messages(inter) == ["このコマンドを実行する権限がありません。"]

    monkeypatch.setattr(helpers, "has_gamble_manager_role", lambda b, u: True)
    inter = _inter(bot, object())
    run(cmd.callback(group, inter))
    (_, kwargs), = inter.response.sent
    assert type(kwargs["view"]) is gambling.GambleEmployeePanelView


def test_panel_setup_respects_stats_settings():
    user = object()
    bot = FakeBot({GID: {"GAMBLE_SHOW_STATS": False}})
    button = gambling.GamblePanelSetupButton("coinflip")
    button._view = types.SimpleNamespace(user=user)
    inter = _inter(bot, user)
    inter.channel = FakeChannel()
    run(button.callback(inter))
    (_, kwargs), = inter.channel.sent
    assert type(kwargs["view"]) is gambling.CoinflipView
    # 戦績ボタンを出さない設定なので、遊ぶボタンだけのパネルになる
    assert [i.custom_id for i in kwargs["view"].children] == ["persistent_coinflip_btn"]


# --- 入力画面で保存する -------------------------------------------------------------

def _submit(modal, bot, guild_id, value, user=None):
    inp = modal.children[0]
    inp._value = value
    inter = _inter(bot, user or object(), guild_id)
    run(modal.on_submit(inter))
    return inter


@requires_db
@pytest.mark.parametrize("key, text, saved", [
    ("GAMBLE_COINFLIP_RATE_WIN", "45%", 0.45),
    ("GAMBLE_COINFLIP_RATE_WIN", "45", 0.45),
    ("GAMBLE_SLOT_MUL_7", "12.5", 12.5),
    ("GAMBLE_CHINCHIRO_MUL_HIFUMI", "-3", -3.0),
    ("GAMBLE_TAX_ENABLED", "1", True),
    ("GAMBLE_MAX_PLAYS", "20", 20),
])
def test_detail_modal_saves_setting(db, guild_id, key, text, saved):
    bot = FakeBot({guild_id: {}})
    inter = _submit(gambling.GambleDetailSettingsModal(key, "coinflip", "employee"), bot, guild_id, text)
    assert bot.bot_settings[guild_id][key] == saved
    assert run(db.get_setting_value(guild_id, key)) == saved
    (content, kwargs), = inter.response.sent
    assert kwargs["embed"].title == "✅ 設定更新完了"
    assert type(kwargs["view"]) is gambling.GambleGameSettingsView
    assert (kwargs["view"].game_key, kwargs["view"].back_to) == ("coinflip", "employee")


@requires_db
@pytest.mark.parametrize("key, text, message", [
    ("GAMBLE_COINFLIP_RATE_WIN", "150%", "確率は 0.0 〜 1.0 (0% 〜 100%) の範囲で入力してください。"),
    ("GAMBLE_TAX_ENABLED", "2", "1（有効）か0（無効）を入力してください。"),
    ("GAMBLE_MAX_BET", "-5", "0以上の数値を入力してください。"),
    ("GAMBLE_SLOT_MUL_7", "abc", "入力された値の形式が正しくありません。数値で入力してください。"),
])
def test_detail_modal_rejects_bad_values(db, guild_id, key, text, message):
    bot = FakeBot({guild_id: {}})
    inter = _submit(gambling.GambleDetailSettingsModal(key, "slot"), bot, guild_id, text)
    assert all_messages(inter) == [message]
    assert key not in bot.bot_settings[guild_id]


@requires_db
def test_auto_expectation_modal_saves_and_returns_to_game_settings(db, guild_id):
    bot = FakeBot({guild_id: {}})
    inter = _submit(gambling.GambleAutoExpectationModal("coinflip", "employee"), bot, guild_id, "95%")
    assert bot.bot_settings[guild_id]["GAMBLE_COINFLIP_RATE_WIN"] == pytest.approx(0.475)
    (_, kwargs), = inter.response.sent
    assert kwargs["embed"].title == "✅ 期待値自動設定完了"
    assert type(kwargs["view"]) is gambling.GambleGameSettingsView
    assert kwargs["view"].back_to == "employee"


@requires_db
def test_auto_expectation_modal_rejects_out_of_range(db, guild_id):
    bot = FakeBot({guild_id: {}})
    inter = _submit(gambling.GambleAutoExpectationModal("slot"), bot, guild_id, "250%")
    assert all_messages(inter) == ["期待値は 0.0 〜 2.0 (0% 〜 200%) の範囲で入力してください。"]


@requires_db
def test_toggle_stats_button_saves_and_redraws(db, guild_id):
    user = object()
    bot = FakeBot({guild_id: {}})
    view = gambling.GambleGameSettingsView(user, "slot", bot, back_to="employee")
    toggle = _item(view, gambling.GambleToggleStatsButton)
    assert toggle.is_enabled is True
    inter = _inter(bot, user, guild_id)
    run(toggle.callback(inter))
    assert bot.bot_settings[guild_id]["GAMBLE_SLOT_SHOW_STATS"] is False
    (edited,) = inter.response.edited
    new_toggle = _item(edited["view"], gambling.GambleToggleStatsButton)
    assert new_toggle.is_enabled is False
    assert describe_view(edited["view"])["items"][-2]["label"] == "📊 戦績ボタン: 非表示中 (OFF)"


@requires_db
def test_limit_reset_complete_clears_todays_count(db, guild_id):
    import datetime
    from helpers import JST
    user = object()
    bot = FakeBot({guild_id: {}})
    target = types.SimpleNamespace(id=777, mention="<@777>")
    today = datetime.datetime.now(JST).strftime("%Y-%m-%d")
    run(db.reset_gambling_count(guild_id, target.id, today))
    view = gambling.GambleLimitResetView(user, bot)
    view.selected_user = target
    inter = _inter(bot, user, guild_id)
    run(view.complete_callback(inter))
    (edited,) = inter.followup.edited
    assert type(edited["view"]) is gambling.GambleEmployeePanelView
    assert all_messages(inter) == ["✅ <@777> の1日10回のギャンブル制限を解除しました。"]
