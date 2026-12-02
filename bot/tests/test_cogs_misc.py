"""どう森・ポーカー・チェス将棋・チケット/申請（utility）・運営（admin）のテスト。分割の前後で同じ結果になることを確かめる。"""
import types

import discord
import pytest

import cogs.admin as admin
import cogs.board_games as board_games
import cogs.doumori as doumori
import cogs.poker as poker
import cogs.utility as utility
from tests.conftest import requires_db, run
from tests.fakes import FakeBot
from tests.surface import assert_same_as_snapshot, names_imported_from

GID = 31337


@pytest.mark.parametrize("mod", ["cogs.utility", "cogs.doumori", "cogs.poker", "cogs.board_games", "cogs.admin"])
def test_names_and_signatures_are_unchanged(mod):
    assert_same_as_snapshot(mod)


@pytest.mark.parametrize("mod, obj", [("cogs.utility", utility), ("cogs.doumori", doumori), ("cogs.poker", poker),
                                      ("cogs.board_games", board_games), ("cogs.admin", admin)])
def test_every_name_imported_by_the_bot_exists(mod, obj):
    missing = sorted(n for n in names_imported_from(mod) if not hasattr(obj, n))
    assert not missing


# --- どう森 -------------------------------------------------------------------

def test_doumori_display_helpers():
    assert doumori.color_of("#FF0000") == discord.Color(0xFF0000)
    assert doumori.color_of("xyz") == discord.Color(0x2ECC71)
    assert doumori.progress_bar(3, 10) == "`[███░░░░░░░]` **30%** (3/10)"
    assert doumori.progress_bar(5, 0) == "`[██████████]` **100%** (5/1)"  # 合計 0 は 1 として表示
    assert doumori._strip_symbols("🏠｜住人") == "住人"
    assert doumori._roles_text([1, 2]) == "<@&1> <@&2>"
    assert doumori._roles_text([]) == "*(未設定 - サーバー管理者のみ許可)*"
    assert doumori._channel_text(5) == "<#5>" and doumori._channel_text(None) == "*(未設定)*"
    assert doumori.currency_name(FakeBot({GID: {"CURRENCY_NAME": "ベル"}}), GID) == "ベル"
    assert doumori.currency_name(FakeBot(), GID) == "コイン"


def test_doumori_rank_falls_back_to_saved_level_for_non_members():
    ranks = [{"level": 1, "name": "新規", "color": "#111111"}, {"level": 2, "name": "住人", "color": "#222222"}]
    assert doumori.resolve_rank(types.SimpleNamespace(roles=[]), 2, ranks) == {"level": 2, "name": "住人", "color": "#222222"}
    assert doumori.resolve_rank(types.SimpleNamespace(roles=[]), 2, [])["level"] == 1


# --- ポーカー -----------------------------------------------------------------
# 卓の設定は Cog 起動時に覚えた Bot から読む。分割でここが切れると管理者の設定が無視される。

def test_poker_table_config_uses_server_settings():
    poker.PokerCog(FakeBot({GID: {"POKER_BIG_BLIND": "100", "POKER_START_CHIPS": 5, "POKER_BET_ENABLED": "true",
                                  "CURRENCY_NAME": "チップ"}}))
    cfg = poker.table_config(GID)
    assert (cfg["bb"], cfg["sb"], cfg["start_chips"], cfg["bet_enabled"]) == (100, 50, 10, True)  # 10 未満は 10 に
    assert poker._currency(GID) == "チップ"
    assert poker.table_config(1)["bb"] == 20  # 未設定は初期値
    assert poker._truthy("TRUE") and not poker._truthy("no")


# --- チェス・将棋 -------------------------------------------------------------

def test_board_games_currency_comes_from_server_settings():
    board_games.BoardGamesCog(FakeBot({GID: {"CURRENCY_NAME": "ゴールド"}}))
    assert board_games._currency(GID) == "ゴールド"
    assert board_games._currency(1) == "コイン"


@pytest.mark.parametrize("spec_name", ["ChessSpec", "ShogiSpec"])
def test_board_games_specs_start_with_legal_moves(spec_name):
    spec = getattr(board_games, spec_name)()
    session = board_games.BoardSession(spec, 1, None, 5, GID, is_ai=True)
    legal = spec.legal(session.state)
    assert len(legal) > 0 and spec.result(session.state, legal) is None
    assert session.key() == (spec.key, GID, 5)
    assert set(board_games.SPECS) >= {spec.key}


# --- チケット -----------------------------------------------------------------

def _ticket_interaction(role_ids, admin_ids=(), can_read=()):
    roles = [types.SimpleNamespace(id=r, name=f"r{r}", is_default=lambda r=r: r == 0) for r in role_ids]
    user = types.SimpleNamespace(id=1, roles=roles, guild_permissions=types.SimpleNamespace(administrator=False),
                                 guild=types.SimpleNamespace(id=GID))
    channel = types.SimpleNamespace(overwrites_for=lambda role: types.SimpleNamespace(read_messages=role.id in can_read))
    bot = FakeBot({GID: {"ADMIN_ROLE_IDS": list(admin_ids)}})
    return types.SimpleNamespace(user=user, client=bot, guild=types.SimpleNamespace(id=GID), channel=channel)


def test_can_delete_ticket():
    assert utility.can_delete_ticket(_ticket_interaction([0, 7], admin_ids=[7])) is True
    assert utility.can_delete_ticket(_ticket_interaction([0, 8], can_read=[8])) is True
    assert utility.can_delete_ticket(_ticket_interaction([0, 9])) is False
    # @everyone は数えない
    assert utility.can_delete_ticket(_ticket_interaction([0], can_read=[0])) is False


# --- 運営 ---------------------------------------------------------------------

def test_admin_totals_text():
    assert admin._fmt_totals({}) == "なし"
    assert admin._fmt_totals({"users": 2, "balance": 1500}) == "人数 2\n所持金 合計 1,500\nチャットXP 合計 0\nVC XP 合計 0"


@requires_db
def test_admin_db_diagnosis_embed_for_server_without_dedicated_db(db, guild_id):
    embed = run(admin.build_db_diagnosis_embed(guild_id))
    assert embed.title == "🗄️ データベース診断"
    assert embed.fields[0].value == "未設定（マスターDBを使用）"


# --- どう森の Cog 本体 -----------------------------------------------------------

@pytest.mark.parametrize("key, handler, args, kwargs", [
    ("fish", "do_gather", ("fish",), {"ephemeral": True}),
    ("bug", "do_gather", ("bug",), {"ephemeral": True}),
    ("fishbook", "do_book", ("fish",), {}),
    ("bugbook", "do_book", ("bug",), {}),
    ("shop", "do_shop", (), {}),
    ("miles", "do_miles", (), {}),
    ("mission", "do_mission", (), {}),
    ("rankup", "do_rankup", (), {"ephemeral": True}),
    ("exchange", "do_exchange", (None,), {}),
    ("sell", "do_sell", (), {}),
    ("card", "do_card", (None,), {}),
    ("profile", "do_profile", (None,), {}),
    ("leaderboard", "do_leaderboard", (), {"ephemeral": True}),
    ("help", "do_help", (), {}),
])
def test_doumori_panel_buttons_run_their_actions(monkeypatch, key, handler, args, kwargs):
    cog = doumori.Doumori(FakeBot())
    calls = []

    async def allow(interaction):
        return True

    async def record(interaction, *a, **k):
        calls.append((a, k))
    monkeypatch.setattr(cog, "guard", allow)
    monkeypatch.setattr(cog, handler, record)
    run(cog.run_panel_action(object(), key))
    assert calls == [(args, kwargs)]


def test_doumori_panel_covers_every_button():
    keys = {k for k, *_ in doumori.PANEL_BUTTONS}
    assert keys == {"fish", "bug", "shop", "miles", "mission", "diy", "rankup", "fishbook", "bugbook",
                    "exchange", "sell", "card", "profile", "leaderboard", "help"}


def test_doumori_diy_button_opens_modal_bound_to_cog(monkeypatch):
    cog = doumori.Doumori(FakeBot())

    async def allow(interaction):
        return True
    monkeypatch.setattr(cog, "guard", allow)
    from tests.fakes import fake_interaction
    inter = fake_interaction(FakeBot(), GID)
    run(cog.run_panel_action(inter, "diy"))
    (modal,) = inter.response.modals
    assert type(modal) is doumori.DiyModal


def test_doumori_commands_and_listeners_are_bound_to_the_cog():
    cog = doumori.Doumori(FakeBot())
    cmds = cog.get_app_commands()
    assert len(cmds) == 23
    for c in cmds:
        assert c.binding is cog, c.name
    assert sorted(name for name, _ in cog.get_listeners()) == ["on_message", "on_voice_state_update"]


# --- 評価（cogs.evaluation）・ショップ（cogs.shop） --------------------------------

import cogs.evaluation as evaluation  # noqa: E402
import cogs.shop as shop  # noqa: E402


@pytest.mark.parametrize("mod", ["cogs.evaluation", "cogs.shop"])
def test_evaluation_and_shop_names_are_unchanged(mod):
    assert_same_as_snapshot(mod)


@pytest.mark.parametrize("mod, obj", [("cogs.evaluation", evaluation), ("cogs.shop", shop)])
def test_evaluation_and_shop_names_imported_by_the_bot_exist(mod, obj):
    missing = sorted(n for n in names_imported_from(mod) if not hasattr(obj, n))
    assert not missing


@pytest.mark.parametrize("cfg, days", [
    ({}, 14), ({"evaluation_duration_days": 7}, 7), ({"evaluation_duration_days": 0}, 14),
    ({"evaluation_duration_days": -3}, 1), ({"evaluation_duration_days": "x"}, 14), ({"evaluation_duration_days": None}, 14),
])
def test_evaluation_period_duration(cfg, days):
    assert evaluation.get_period_duration_days(cfg) == days


def test_evaluation_period_embed():
    import datetime
    user = types.SimpleNamespace(mention="<@5>")
    waiting = evaluation.build_period_embed(user, None, 10)
    assert waiting.title == "📅 評価期間の開始待ち"
    assert "**10日間**" in waiting.description
    start = datetime.datetime(2024, 1, 1, 12, 0)
    started = evaluation.build_period_embed(user, {"start_time": start, "end_time": start + datetime.timedelta(days=3)}, 3)
    assert started.title == "📅 評価期間"
    assert [f.name for f in started.fields] == ["開始", "終了予定"]


def test_evaluation_period_start_button_keeps_user_in_custom_id():
    view = evaluation.make_period_start_view(1234)
    (item,) = view.children
    assert item.custom_id == "eval_period_start:1234"
    assert item.item.label == "評価期間開始" and not item.item.disabled
    done = evaluation.EvalPeriodStartButton(1234, disabled=True)
    assert done.item.label == "評価期間開始済み" and done.item.disabled


def test_evaluation_period_targets_prefer_temporary_members(monkeypatch):
    temp_role = types.SimpleNamespace(id=77)
    # 関数が実際に参照する場所（定義されたファイル）を差し替える
    g = evaluation.find_period_targets.__globals__
    monkeypatch.setitem(g, "get_new_member_roles", lambda bot, guild: [temp_role])
    monkeypatch.setitem(g, "has_evaluator_role", lambda bot, m: m.id == 3)

    def member(i, roles=(), bot=False):
        return types.SimpleNamespace(id=i, roles=list(roles), bot=bot)
    temp, normal, evaluator, a_bot = member(1, [temp_role]), member(2), member(3), member(4, bot=True)
    guild = types.SimpleNamespace(get_member=lambda i: {1: temp, 2: normal, 3: evaluator, 4: a_bot}.get(i))
    ref = lambda m: types.SimpleNamespace(id=m.id)  # noqa: E731  メンションは Member でないこともある
    assert evaluation.find_period_targets(None, guild, [ref(temp), ref(normal), ref(temp)]) == [temp]
    assert evaluation.find_period_targets(None, guild, [ref(normal), ref(evaluator), ref(a_bot)]) == [normal]


def test_shop_item_role_setup_view_ids():
    view = shop.ShopItemRoleSetupView(FakeBot(), GID, 42)
    assert [i.custom_id for i in view.children] == ["shop_item_target_42", "shop_item_reward_42", "shop_item_save_42"]
    extend = shop.ShopItemRoleSetupView(FakeBot(), GID, 42, is_eval_extend=True)
    assert [i.custom_id for i in extend.children] == ["shop_item_target_42", "shop_item_save_42"]


def test_shop_employee_add_button_opens_add_modal():
    from tests.fakes import fake_interaction
    bot = FakeBot()
    view = shop.ShopEmployeeView(bot, GID)
    inter = fake_interaction(bot, GID)
    run(view.add_item_btn.callback(inter))
    (modal,) = inter.response.modals
    assert type(modal) is shop.ShopItemAddModal


@requires_db
def test_shop_employee_edit_and_delete_list_items(db, guild_id):
    from tests.fakes import fake_interaction
    bot = FakeBot()
    view = shop.ShopEmployeeView(bot, guild_id)
    inter = fake_interaction(bot, guild_id)
    run(view.edit_item_btn.callback(inter))
    assert [c for c, _ in inter.followup.sent] == ["編集できる商品がありません。"]
    run(db.add_shop_item(guild_id, "テスト商品", "説明", 100))
    for btn, text in ((view.edit_item_btn, "編集する商品を選択してください:"), (view.delete_item_btn, "削除する商品を選択してください:")):
        inter = fake_interaction(bot, guild_id)
        run(btn.callback(inter))
        (content, kwargs), = inter.followup.sent
        assert content == text
        assert type(kwargs["view"]) is shop.ShopItemSelectView
