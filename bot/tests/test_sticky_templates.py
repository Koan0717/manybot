"""固定テンプレート（テンプレートと説明パネル）のテスト。本物の DB に保存して、出し直し・削除・コマンド・ダッシュボードからの依頼を確かめる。"""
import types

import discord
import pytest

import sticky_templates
from cogs.admin.ui import StickyTemplateModal
from tests.conftest import requires_db, run
from tests.fakes import FakeFollowup, FakeResponse


class Channel:
    """送ったメッセージと消したメッセージを記録するチャンネル。"""

    def __init__(self, id, guild_id):
        self.id = id
        self.guild = types.SimpleNamespace(id=guild_id)
        self.sent = []
        self.deleted = []
        self._next = 1000

    async def send(self, content=None, embed=None, **kwargs):
        self._next += 1
        self.sent.append({"id": self._next, "content": content, "embed": embed.to_dict() if embed else None})
        return types.SimpleNamespace(id=self._next)

    def get_partial_message(self, message_id):
        async def delete():
            self.deleted.append(message_id)
        return types.SimpleNamespace(id=message_id, delete=delete)


def save_panel(db, channel_id, guild_id, title, description, color=None):
    """ダッシュボードが保存するのと同じ形で説明パネルを書き込む。"""
    async def go():
        p = await db.get_pool(guild_id)
        async with p.acquire() as conn:
            await conn.execute(
                "UPDATE sticky_templates SET title = $2, panel_description = $3, panel_color = $4, guild_id = $5 WHERE channel_id = $1",
                channel_id, title, description, color, guild_id,
            )
    run(go())


@pytest.fixture
def channel(db, guild_id):
    return Channel(guild_id + 7, guild_id)


def test_parse_color():
    assert sticky_templates.parse_color("#00ff00") == 0x00FF00
    assert sticky_templates.parse_color("ABCDEF") == 0xABCDEF
    assert sticky_templates.parse_color(None) == sticky_templates.DEFAULT_PANEL_COLOR
    assert sticky_templates.parse_color("赤") == sticky_templates.DEFAULT_PANEL_COLOR


def test_build_panel_embed():
    assert sticky_templates.build_panel_embed({"title": " ", "panel_description": ""}) is None
    e = sticky_templates.build_panel_embed({"title": "転生について", "panel_description": "**21時**です", "panel_color": "#ff0000"})
    assert (e.title, e.description, e.color.value) == ("転生について", "**21時**です", 0xFF0000)
    only_body = sticky_templates.build_panel_embed({"title": None, "panel_description": "本文だけ"})
    assert (only_body.title, only_body.description, only_body.color.value) == (None, "本文だけ", 0xF1C40F)


@requires_db
def test_template_only_is_reposted_at_the_bottom(db, guild_id, channel):
    assert run(sticky_templates.repost(channel)) is False
    run(db.save_sticky_template(channel.id, "名前：\n希望日程：", guild_id=guild_id))
    assert run(sticky_templates.repost(channel)) is True
    assert channel.sent == [{"id": 1001, "content": "名前：\n希望日程：", "embed": None}]
    run(sticky_templates.repost(channel))
    assert channel.deleted == [1001]
    data = run(db.get_sticky_template(channel.id, guild_id=guild_id))
    assert (data["last_message_id"], data["last_panel_message_id"], data["guild_id"]) == (1002, None, guild_id)


@requires_db
def test_panel_is_posted_above_the_template(db, guild_id, channel):
    run(db.save_sticky_template(channel.id, "テンプレ本文", guild_id=guild_id))
    save_panel(db, channel.id, guild_id, "転生について", "固定時間は**21時**です。", "#f1c40f")
    run(sticky_templates.repost(channel))
    assert [m["content"] for m in channel.sent] == [None, "テンプレ本文"]
    embed = channel.sent[0]["embed"]
    assert (embed["title"], embed["description"], embed["color"]) == ("転生について", "固定時間は**21時**です。", 0xF1C40F)
    run(sticky_templates.repost(channel))
    assert channel.deleted == [1001, 1002]
    data = run(db.get_sticky_template(channel.id, guild_id=guild_id))
    assert (data["last_panel_message_id"], data["last_message_id"]) == (1003, 1004)


@requires_db
def test_panel_only(db, guild_id, channel):
    run(db.save_sticky_template(channel.id, "", guild_id=guild_id))
    save_panel(db, channel.id, guild_id, "お知らせ", None)
    run(sticky_templates.repost(channel))
    assert len(channel.sent) == 1 and channel.sent[0]["embed"]["title"] == "お知らせ"


@requires_db
def test_command_keeps_the_panel_and_edits_only_the_text(db, guild_id, channel):
    run(db.save_sticky_template(channel.id, "古い文面", guild_id=guild_id))
    save_panel(db, channel.id, guild_id, "説明", "本文", "#123456")
    run(db.save_sticky_template(channel.id, "新しい文面", guild_id=guild_id))
    data = run(db.get_sticky_template(channel.id, guild_id=guild_id))
    assert (data["content"], data["title"], data["panel_description"], data["panel_color"]) == ("新しい文面", "説明", "本文", "#123456")


@requires_db
def test_legacy_rows_get_the_guild_id(db, guild_id, channel):
    """コマンドで作った昔のテンプレート（guild_id なし）も、出し直したときにサーバーが記録されてダッシュボードに出る。"""
    run(db.save_sticky_template(channel.id, "昔のテンプレ"))
    assert run(db.get_sticky_template(channel.id))["guild_id"] is None
    run(sticky_templates.repost(channel))
    assert run(db.get_sticky_template(channel.id))["guild_id"] == guild_id


@requires_db
def test_remove_deletes_the_messages_and_the_setting(db, guild_id, channel):
    assert run(sticky_templates.remove(channel)) is False
    run(db.save_sticky_template(channel.id, "本文", guild_id=guild_id))
    save_panel(db, channel.id, guild_id, "説明", None)
    run(sticky_templates.repost(channel))
    assert run(sticky_templates.remove(channel)) is True
    assert channel.deleted == [1001, 1002]
    assert run(db.get_sticky_template(channel.id, guild_id=guild_id)) is None


def _interaction(channel):
    return types.SimpleNamespace(channel=channel, guild=channel.guild, response=FakeResponse(), followup=FakeFollowup())


@requires_db
def test_modal_prefills_the_current_text_and_reposts(db, guild_id, channel):
    assert StickyTemplateModal().content_input.default is None
    modal = StickyTemplateModal("今の文面")
    assert (modal.content_input.default, modal.title) == ("今の文面", "固定テンプレートの編集")
    run(db.save_sticky_template(channel.id, "今の文面", guild_id=guild_id))
    save_panel(db, channel.id, guild_id, "説明", None)
    run(sticky_templates.repost(channel))
    modal.content_input._value = "直した文面"
    inter = _interaction(channel)
    run(modal.on_submit(inter))
    assert channel.deleted == [1001, 1002]
    assert [m["content"] for m in channel.sent[2:]] == [None, "直した文面"]
    assert inter.followup.sent[0][0].startswith("✅ 固定テンプレートを設定しました。")


@requires_db
def test_commands(db, guild_id, channel):
    from cogs.admin.groups import AdminGroup
    group = AdminGroup.__new__(AdminGroup)
    inter = _interaction(channel)
    run(AdminGroup.sticky_template_create.callback(group, inter))
    assert inter.response.modals[0].content_input.default is None
    run(db.save_sticky_template(channel.id, "設定済み", guild_id=guild_id))
    inter = _interaction(channel)
    run(AdminGroup.sticky_template_create.callback(group, inter))
    assert inter.response.modals[0].content_input.default == "設定済み"
    inter = _interaction(channel)
    run(AdminGroup.sticky_template_delete.callback(group, inter))
    assert inter.followup.sent[0][0] == "🗑️ 固定テンプレートの設定を削除しました。"
    inter = _interaction(channel)
    run(AdminGroup.sticky_template_delete.callback(group, inter))
    assert inter.followup.sent[0][0] == "⚠️ このチャンネルには固定テンプレートが設定されていません。"


@requires_db
def test_member_message_reposts_the_template(db, guild_id, channel):
    from cogs.logging_cog.messages import MessageLogs
    run(db.save_sticky_template(channel.id, "本文", guild_id=guild_id))
    cog = types.SimpleNamespace(bot=None)
    message = types.SimpleNamespace(author=types.SimpleNamespace(bot=False), guild=channel.guild, channel=channel, content="こんにちは")

    async def no_antigrief(*a):
        return False

    async def no_panels(*a):
        return []

    import cogs.logging_cog.messages as m
    orig = (m.handle_antigrief, m.database.get_panel_channel_by_dest)
    m.handle_antigrief, m.database.get_panel_channel_by_dest = no_antigrief, no_panels
    try:
        run(MessageLogs.on_message(cog, message))
    finally:
        m.handle_antigrief, m.database.get_panel_channel_by_dest = orig
    assert [s["content"] for s in channel.sent] == ["本文"]


@requires_db
def test_dashboard_request(db, guild_id, channel, monkeypatch):
    """ダッシュボードからの依頼: sticky_template で出し直し、sticky_template_remove:<ID>,... で前のメッセージを消す。"""
    from cogs.ipc import IPC
    run(db.save_sticky_template(channel.id, "本文", guild_id=guild_id))
    guild = types.SimpleNamespace(id=guild_id, get_channel=lambda cid: channel if cid == channel.id else None)
    bot = types.SimpleNamespace(guilds=[guild], get_guild=lambda gid: guild if gid == guild_id else None)
    requests = [
        {"id": 1, "guild_id": guild_id, "channel_id": channel.id, "panel_type": "sticky_template"},
        {"id": 2, "guild_id": guild_id, "channel_id": channel.id, "panel_type": "sticky_template_remove:11,22,"},
    ]
    done = []

    async def get_requests(ids):
        return requests if guild_id in ids else []

    async def delete_request(req_id, gid):
        done.append(req_id)

    monkeypatch.setattr(db, "get_panel_requests", get_requests)
    monkeypatch.setattr(db, "delete_panel_request", delete_request)
    ipc = IPC.__new__(IPC)
    ipc.bot = bot
    run(IPC.check_panel_requests.coro(ipc))
    assert [s["content"] for s in channel.sent] == ["本文"]
    assert channel.deleted == [11, 22]
    assert done == [1, 2]


def test_forbidden_is_not_raised_from_delete(db):
    class Ch:
        def get_partial_message(self, mid):
            async def delete():
                raise discord.NotFound(types.SimpleNamespace(status=404, reason="x"), "gone")
            return types.SimpleNamespace(delete=delete)
    run(sticky_templates.delete_messages(Ch(), 1, None, 0))
