"""helpers（共通の関数）のテスト。分割などのリファクタリングの前後で同じ結果になることを確かめる。"""
import datetime
import types

import pytest

import helpers
from tests.fakes import FakeBot, fake_member
from tests.surface import assert_same_as_snapshot, names_imported_from

GID = 777


def test_names_and_signatures_are_unchanged():
    assert_same_as_snapshot("helpers")


def test_every_name_imported_by_the_bot_exists():
    missing = sorted(n for n in names_imported_from("helpers") if not hasattr(helpers, n))
    assert not missing, f"bot が import しているのに無い: {missing}"


# --- 設定の読み出し -----------------------------------------------------------

def test_get_setting_reads_server_value_then_default():
    bot = FakeBot({GID: {"CURRENCY_NAME": "ゴールド"}})
    assert helpers.get_setting(bot, "CURRENCY_NAME", GID) == "ゴールド"
    assert helpers.get_setting(bot, "CURRENCY_NAME", 999) == helpers.DEFAULT_SETTINGS.get("CURRENCY_NAME")


def test_get_setting_finds_server_from_callers_interaction():
    """guild_id を省くと、呼び出し元の interaction からサーバーを探す（コマンドの中で使う書き方）。"""
    bot = FakeBot({GID: {"CURRENCY_NAME": "ゴールド"}})

    def command_handler():
        interaction = types.SimpleNamespace(guild=types.SimpleNamespace(id=GID))  # noqa: F841
        return helpers.get_setting(bot, "CURRENCY_NAME")
    assert command_handler() == "ゴールド"


def test_get_room_settings_uses_dashboard_prices():
    rooms = helpers.get_room_settings(FakeBot(), GID)
    assert {"宿", "高級宿"} <= set(rooms)


# --- ロール判定 ---------------------------------------------------------------

def test_admin_role_by_setting_permission_or_name():
    bot = FakeBot({GID: {"ADMIN_ROLE_IDS": [5]}})

    def check(member):
        guild = member.guild  # noqa: F841  get_setting がここからサーバーを探す
        return helpers.has_admin_role(bot, member)
    assert check(fake_member(GID, role_ids=[5])) is True
    assert check(fake_member(GID, admin=True)) is True
    assert check(fake_member(GID, role_names=[helpers.ADMIN_ROLE_NAMES[0]])) is True
    assert check(fake_member(GID, role_ids=[6])) is False


def test_evaluator_tier():
    bot = FakeBot({GID: {
        "EVALUATOR_MANAGER_ROLE_IDS": [4],
        "EVALUATOR_TIER2_ROLE_IDS": [2],
        "EVALUATOR_TIER1_ROLE_IDS": [1],
        "EVALUATOR_APPRENTICE_ROLE_IDS": [5],
    }})

    def tier(member):
        guild = member.guild  # noqa: F841
        return helpers.get_evaluator_tier(bot, member)
    assert tier(fake_member(GID, admin=True)) == 3
    assert tier(fake_member(GID, role_ids=[4])) == 3
    assert tier(fake_member(GID, role_ids=[2])) == 2
    assert tier(fake_member(GID, role_ids=[1])) == 1
    assert tier(fake_member(GID, role_ids=[5])) == 1
    assert tier(fake_member(GID, role_ids=[9])) == 0


def test_evaluator_rank():
    bot = FakeBot({GID: {
        "ADMIN_ROLE_IDS": [99],
        "EVALUATOR_MANAGER_ROLE_IDS": [4],
        "EVALUATOR_TIER3_ROLE_IDS": [3],
        "EVALUATOR_TIER2_ROLE_IDS": [2],
        "EVALUATOR_ROLE_IDS": [1],
        "EVALUATOR_APPRENTICE_ROLE_IDS": [5],
    }})

    def rank(member):
        guild = member.guild  # noqa: F841
        return helpers.get_evaluator_rank(bot, member)
    assert rank(fake_member(GID, role_ids=[4])) == "manager"
    assert rank(fake_member(GID, role_ids=[4, 3])) == "manager"
    assert rank(fake_member(GID, role_ids=[4], admin=True)) == "manager"
    assert rank(fake_member(GID, role_ids=[99, 4])) == "manager"
    assert rank(fake_member(GID, admin=True)) == "tier3"
    assert rank(fake_member(GID, role_ids=[99])) == "tier3"
    assert rank(fake_member(GID, role_ids=[3])) == "tier3"
    assert rank(fake_member(GID, role_ids=[2])) == "tier2"
    assert rank(fake_member(GID, role_ids=[1])) == "tier1"
    assert rank(fake_member(GID, role_ids=[5])) == "apprentice"
    assert rank(fake_member(GID, role_ids=[9])) is None


def test_new_member_role_ids_merge_new_and_legacy_settings():
    bot = FakeBot({GID: {"NEW_MEMBER_ROLE_IDS": ["11", 12, "x", 11], "NEW_MEMBER_ROLE_ID": "13"}})
    assert helpers.get_new_member_role_ids(bot, GID) == [11, 12, 13]
    assert helpers.is_new_member(bot, fake_member(GID, role_ids=[12])) is True
    assert helpers.is_new_member(bot, fake_member(GID, role_ids=[99])) is False


def test_room_price_free_inn_and_base_price():
    bot = FakeBot({GID: {"FREE_INN_ROLE_IDS": [3]}})
    base = helpers.get_room_settings(bot, GID)["宿"][12]["price"]
    member = fake_member(GID, role_ids=[99])
    guild = member.guild  # noqa: F841
    assert helpers.get_room_price(bot, member, "宿", 12) == base


# --- 計算・表示 ---------------------------------------------------------------

def test_normalize_image_url_converts_google_drive_links():
    url = "https://drive.google.com/file/d/ABC_123/view?usp=sharing"
    assert helpers.normalize_image_url(url) == "https://drive.google.com/uc?export=download&id=ABC_123"
    assert helpers.normalize_image_url(" https://example.com/a.png ") == "https://example.com/a.png"
    assert helpers.normalize_image_url("") == ""


@pytest.mark.parametrize("hand, score", [
    (["A", "K"], 21), (["A", "A", "9"], 21), (["10", "9", "5"], 24), (["A", "5", "A"], 17)])
def test_blackjack_score(hand, score):
    assert helpers.calculate_blackjack_score([{"value": v, "suit": "♠"} for v in hand]) == score


def test_blackjack_deck_has_52_cards():
    deck = helpers.create_blackjack_deck()
    assert len(deck) == 52 and len({(c["value"], c["suit"]) for c in deck}) == 52


@pytest.mark.parametrize("number, bet, target, expected", [
    (0, "number", 0, (True, 36)), (0, "red", None, (False, 0)), (1, "red", None, (True, 2)),
    (2, "red", None, (False, 0)), (2, "black", None, (True, 2)), (13, "dozen2", None, (True, 3)),
    (17, "number", 17, (True, 36)), (17, "odd", None, (True, 2)), (20, "high", None, (True, 2))])
def test_roulette(number, bet, target, expected):
    assert helpers.check_roulette_win(number, bet, target) == expected


def test_format_helpers():
    assert helpers.format_bet_type("red") == "🔴 赤 (Red)"
    assert helpers.format_bet_type("number", 7) == "🎯 数字 1点賭け: 7"
    assert helpers.circled_to_int("③") == 3 and helpers.circled_to_int("x") is None
    assert helpers.get_circled_number(20) == "⑳" and helpers.get_circled_number(21) == "(21)"
    assert helpers.format_mult(2.0) == "2" and helpers.format_mult(2.5) == "2.5"
    assert helpers.format_evaluation_datetime(None) == "データなし"
    assert helpers.format_evaluation_datetime(datetime.datetime(2026, 12, 2, 9, 5)) == "2026年12月02日(水) 09:05"
    assert helpers.format_evaluation_datetime("2026-12-02T00:00:00Z") == "2026年12月02日(水) 09:00"


def test_parse_date():
    assert helpers.parse_date("2026/12/24 19:30") == datetime.datetime(2026, 12, 24, 19, 30)
    assert helpers.parse_date("2026年1月2日") == datetime.datetime(2026, 1, 2)
    assert helpers.parse_date("未定") == datetime.datetime.max
    assert helpers.parse_date("いつか") == datetime.datetime.max


def test_ai_bet_settings():
    bot = FakeBot({GID: {"OTHELLO_AI_MULT_5": "4.5", "OTHELLO_AI_MULT_4": "0.5", "OTHELLO_AI_MAX_BET_5": "1000"}})
    assert helpers.ai_bet_multiplier(bot, "OTHELLO", GID, 5) == 4.5
    assert helpers.ai_bet_multiplier(bot, "OTHELLO", GID, 4) == helpers.AI_MULT_DEFAULT[4]  # 1未満は初期値
    assert helpers.ai_bet_max(bot, "OTHELLO", GID, 5) == 1000
    assert helpers.ai_bet_max(bot, "OTHELLO", GID, 6) == 0


def test_add_member_names_to_text():
    """Discord の ID（15〜20桁）のメンションに、サーバーにいるメンバーなら表示名を書き添える。"""
    uid, other = 123456789012345678, 223456789012345678
    member = types.SimpleNamespace(display_name="たろう")
    guild = types.SimpleNamespace(get_member=lambda u: member if u == uid else None)
    assert helpers.add_member_names_to_text(guild, f"送金: <@{uid}> → <@{other}>") == f"送金: <@{uid}> (**たろう**) → <@{other}>"
    assert helpers.add_member_names_to_text(guild, f"<@{uid}> (ID: {uid})") == f"<@{uid}> (**たろう** / ID: {uid})"
    once = helpers.add_member_names_to_text(guild, f"<@{uid}>")
    assert helpers.add_member_names_to_text(guild, once) == once  # 二重に付けない
    assert helpers.add_member_names_to_text(guild, "<@1>") == "<@1>"  # ID の形でないものはそのまま


def test_is_rank_eligible_white_and_black_lists():
    cfg = {"whitelist": {10}, "categories": set(), "blacklist": set(), "blacklist_categories": {50}}
    bot = types.SimpleNamespace(get_rank_config=lambda gid: cfg)

    def ch(id, cat=None):
        return types.SimpleNamespace(id=id, guild=types.SimpleNamespace(id=GID),
                                     category=types.SimpleNamespace(id=cat) if cat else None)
    assert helpers.is_rank_eligible(bot, ch(10)) is True
    assert not helpers.is_rank_eligible(bot, ch(11))  # 対象外は None を返すことがある（偽として扱われる）
    assert not helpers.is_rank_eligible(bot, ch(10, cat=50))
    assert helpers.is_rank_eligible(bot, None) is False
