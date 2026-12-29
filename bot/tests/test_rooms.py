"""cogs.rooms（宿・VC部屋）のテスト。分割などのリファクタリングの前後で同じ結果になることを確かめる。"""
import types

import discord

import cogs.rooms as rooms
from tests.conftest import run
from tests.fakes import FakeBot, fake_member
from tests.surface import PERSISTENT_VIEWS, assert_same_as_snapshot, names_imported_from

GID = 888


def test_names_methods_and_panel_buttons_are_unchanged():
    assert_same_as_snapshot("cogs.rooms")


def test_every_name_imported_by_the_bot_exists():
    assert all(hasattr(rooms, n) for n in names_imported_from("cogs.rooms"))


def test_cog_registers_all_room_panels():
    bot = FakeBot()
    run(rooms.Rooms.cog_load(types.SimpleNamespace(bot=bot)))  # __init__ は期限切れ確認のループを始めるので通さない
    assert [type(v).__name__ for v in bot.views] == [
        "RoomView", "LuxuryRoomView", "InnCombinedView", "CustomRoomView", "InnControlView", "RoomControlView",
        "CustomRoomControlView", "LegacyStreamButtonsView", "VCRenamePanelView", "VCInvitePanelView",
        "MainInnPanelView", "MainLuxuryInnPanelView", "TempInnPanelView", "LuxuryInnPanelView",
        "GameRoomPanelView", "GambleRoomPanelView", "VCSizePanelView"]
    assert sorted(PERSISTENT_VIEWS["cogs.rooms"]) == sorted(type(v).__name__ for v in bot.views)


def test_stream_setting():
    bot = FakeBot({GID: {"ROOM_STREAM_INN": False, "ROOM_STREAM_GAME_VC": "false"}})
    assert rooms.is_room_stream_allowed(bot, GID, "宿") is False
    assert rooms.is_room_stream_allowed(bot, GID, "ゲームVC") is False
    assert rooms.is_room_stream_allowed(bot, GID, "高級宿") is True
    assert rooms.is_room_stream_allowed(bot, GID, "未知の部屋") is True
    assert rooms.stream_status_text(True) == "🖥️ 画面共有: **できます**"
    assert rooms.stream_status_text(False) == "🚫 画面共有: **できません**"


def _inn_buttons(settings):
    bot = FakeBot({GID: settings})
    member = fake_member(GID)

    async def build():
        view = rooms.InnDurationSelectView(bot, False, member=member)
        rooms.apply_duration_restrictions(view, bot, "宿", member=member)
        return [c.label.split(" ")[0] for c in view.children if c.label != "キャンセル"]
    return run(build())


def test_duration_buttons_follow_settings():
    assert _inn_buttons({}) == ["12時間", "24時間"]
    assert _inn_buttons({"DISABLE_12H_INN": True}) == ["24時間"]
    assert _inn_buttons({"DISABLE_24H_INN": "true"}) == ["12時間"]
    # 両方消す設定なら、長い方は残す
    assert _inn_buttons({"DISABLE_12H_INN": True, "DISABLE_24H_INN": True}) == ["24時間"]
    # 宿ごとの設定が無ければ共通設定を使う
    assert _inn_buttons({"DISABLE_12H_ROOMS": True}) == ["24時間"]


def test_panel_denial_reason():
    guild = types.SimpleNamespace(id=GID)
    settings = {"ROOM_ACCESS_LOW_EVAL_inn": False, "DOWNGRADE_ROLE_ID": "40",
                "ROOM_PANEL_CONFIGS": {"game_vc": {"allowTemp": False}}, "NEW_MEMBER_ROLE_IDS": [41]}
    bot = FakeBot({GID: settings})
    deny = lambda member, panel: run(rooms.panel_denial_reason(bot, guild, member, panel))  # noqa: E731
    assert deny(fake_member(GID, role_ids=[40]), "inn") == "評価落ちロールを持っているため"
    assert deny(fake_member(GID, role_ids=[41]), "game_vc") == "このパネルは仮メンバーが使えない設定のため"
    assert deny(fake_member(GID, role_ids=[1]), "game_vc") is None
    assert run(rooms.check_panel_permission(bot, guild, fake_member(GID), "inn")) is True


def test_resolve_room_channel():
    found = object()
    not_found = discord.NotFound(types.SimpleNamespace(status=404, reason="Not Found"), "unknown channel")

    def bot_with(fetch_result):
        async def fetch_channel(cid):
            if isinstance(fetch_result, Exception):
                raise fetch_result
            return fetch_result
        return types.SimpleNamespace(get_channel=lambda cid: found if cid == 1 else None, fetch_channel=fetch_channel)
    assert run(rooms.resolve_room_channel(bot_with(None), 1)) == (found, False)
    assert run(rooms.resolve_room_channel(bot_with(found), 2)) == (found, False)
    assert run(rooms.resolve_room_channel(bot_with(not_found), 2)) == (None, True)
    # 権限不足や通信エラーでは「消えた」と決めつけない（部屋の記録を消さない）
    assert run(rooms.resolve_room_channel(bot_with(RuntimeError("timeout")), 2)) == (None, False)
