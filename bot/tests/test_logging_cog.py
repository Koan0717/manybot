"""ログ機能（cogs.logging_cog）のテスト。分割の前後で同じ結果になることを確かめる。"""
import datetime

import pytest

import cogs.logging_cog as logging_cog
from tests.conftest import run
from tests.fakes import FakeBot
from tests.surface import assert_same_as_snapshot

JST = datetime.timezone(datetime.timedelta(hours=9))


def test_names_and_signatures_are_unchanged():
    assert_same_as_snapshot("cogs.logging_cog")


def test_listeners_are_bound_to_the_cog():
    cog = logging_cog.Logging(FakeBot())
    assert sorted(name for name, _ in cog.get_listeners()) == [
        "on_guild_channel_delete", "on_guild_join", "on_invite_create", "on_invite_delete",
        "on_member_ban", "on_member_join", "on_member_remove", "on_member_unban", "on_member_update",
        "on_message", "on_message_delete", "on_message_edit", "on_ready", "on_voice_state_update"]
    for name, fn in cog.get_listeners():
        assert fn.__self__ is cog, name


def test_cog_load_schedules_invite_cache_for_every_guild(monkeypatch):
    bot = FakeBot()
    bot.guilds = ["g1", "g2"]
    scheduled = []

    class Loop:
        def create_task(self, coro):
            scheduled.append(coro)
    bot.loop = Loop()
    cog = logging_cog.Logging(bot)
    seen = []

    async def update(guild):
        seen.append(guild)
    monkeypatch.setattr(cog, "update_invite_cache", update)
    run(cog.cog_load())
    for c in scheduled:
        run(c)
    assert seen == ["g1", "g2"]


def _ago(**kw):
    return datetime.datetime.now(datetime.timezone.utc) - datetime.timedelta(**kw)


def _later(**kw):
    return datetime.datetime.now(datetime.timezone.utc) + datetime.timedelta(**kw)


@pytest.mark.parametrize("dt, expected", [
    (lambda: _ago(seconds=5), "5秒前"),
    (lambda: _ago(minutes=3, seconds=10), "3分前"),
    (lambda: _ago(hours=2, minutes=1), "2時間前"),
    (lambda: _ago(days=3, hours=1), "3日前"),
    (lambda: _later(hours=5, minutes=1), "5時間後"),
    (lambda: _ago(days=800), "2年前"),
])
def test_format_relative_time(dt, expected):
    cog = logging_cog.Logging(FakeBot())
    value = dt()
    now = datetime.datetime.now(datetime.timezone.utc)
    if expected[-2] in "日間分秒" and (value.year, value.month) != (now.year, now.month):
        # 月をまたぐと、差が数日でも「1ヶ月前」になる（暦の月で数えるため。今の動きのまま）
        pytest.skip("今日の日付だと月をまたぐ")
    assert cog.format_relative_time(value) == expected


def test_format_relative_time_counts_calendar_months():
    cog = logging_cog.Logging(FakeBot())
    now = datetime.datetime.now(datetime.timezone.utc)
    first = now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    just_before = first - datetime.timedelta(seconds=1)  # 先月の最終日
    assert cog.format_relative_time(just_before) == "1ヶ月前"


def test_format_absolute_and_footer_time():
    cog = logging_cog.Logging(FakeBot())
    dt = datetime.datetime(2024, 1, 2, 3, 4, tzinfo=datetime.timezone.utc)  # 日本時間 12:04（火曜日）
    assert cog.format_absolute_time(dt) == "2024年1月2日 火曜日 12:04"
    assert cog.format_footer_time(dt) == "2024/01/02 12:04"
    now = datetime.datetime.now(JST)
    assert cog.format_footer_time(now) == f"今日 {now.strftime('%H:%M')}"
    yesterday = now - datetime.timedelta(days=1)
    assert cog.format_footer_time(yesterday) == f"昨日 {yesterday.strftime('%H:%M')}"


def test_on_invite_create_skips_duplicate_and_auto_invites(monkeypatch):
    from types import SimpleNamespace
    import cogs.logging_cog.invites as invites_mod

    class DummyGuild:
        def __init__(self, gid=1, vanity=None):
            self.id = gid
            self.name = "TestGuild"
            self.vanity_url_code = vanity

    monkeypatch.setattr(invites_mod.discord, "Guild", DummyGuild)

    bot = FakeBot()
    bot.invite_cache = {1: {"EXISTING": 0}}
    cog = logging_cog.Logging(bot)
    sent = []

    async def fake_send(invite):
        if invites_mod._is_auto_or_non_standard_invite(invite):
            return
        sent.append(invite.code)

    monkeypatch.setattr(cog, "send_invite_create_log", fake_send)

    guild = DummyGuild(1, vanity="vanity-code")
    user = SimpleNamespace(id=10, name="tester", mention="<@10>")
    now = datetime.datetime.now(datetime.timezone.utc)
    unknown = invites_mod.discord.InviteTarget.unknown
    embedded = invites_mod.discord.InviteTarget.embedded_application

    # 既存コードの再通知はスキップ
    run(cog.on_invite_create(SimpleNamespace(guild=guild, code="EXISTING", uses=0, inviter=user, target_type=unknown, created_at=now)))
    # 既に使用済みの招待はスキップ
    run(cog.on_invite_create(SimpleNamespace(guild=guild, code="USED1", uses=2, inviter=user, target_type=unknown, created_at=now)))
    # アクティビティ用の自動招待はスキップ
    run(cog.on_invite_create(SimpleNamespace(guild=guild, code="ACT1", uses=0, inviter=user, target_type=embedded, created_at=now)))
    # 作成者不明（システム自動生成）はスキップ
    run(cog.on_invite_create(SimpleNamespace(guild=guild, code="SYS1", uses=0, inviter=None, target_type=unknown, created_at=now)))
    # 過去に作られた招待の再通知はスキップ
    old_dt = now - datetime.timedelta(minutes=5)
    run(cog.on_invite_create(SimpleNamespace(guild=guild, code="OLD1", uses=0, inviter=user, target_type=unknown, created_at=old_dt)))
    # バニティURLと同一コードはスキップ
    run(cog.on_invite_create(SimpleNamespace(guild=guild, code="vanity-code", uses=0, inviter=user, target_type=unknown, created_at=now)))
    # 通常の新規招待はログ送信される
    run(cog.on_invite_create(SimpleNamespace(guild=guild, code="FRESH1", uses=0, inviter=user, target_type=unknown, created_at=now)))

    assert sent == ["FRESH1"]
