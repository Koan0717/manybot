"""人数別VC作成パネル（少人数・中人数・大人数）のユニットテスト。"""
import datetime
import json
import types

import discord

import cogs.rooms as rooms
from cogs.rooms.control import VCRenamePanelView
from cogs.rooms.size_panel import (
    DEFAULT_VC_SIZE_PANEL_CONFIG,
    VCSizePanelView,
    build_channel_name,
    build_channel_overwrites,
    build_vc_size_panel_embed,
    format_size_button_label,
    get_vc_size_panel_config,
    handle_vc_size_create,
    resolve_target_category,
)
import database
from tests.conftest import run
from tests.fakes import FakeBot, FakeFollowup, FakeResponse, FakeRole, all_messages

GID = 888888888888888888


class FakeCategory:
    def __init__(self, id, name="カテゴリ", overwrites=None):
        self.id = id
        self.name = name
        self.type = discord.ChannelType.category
        self.voice_channels = []
        self.overwrites = overwrites or {}


class FakeVoiceChannel:
    def __init__(self, id, name="vc", category=None, user_limit=0, overwrites=None):
        self.id = id
        self.name = name
        self.category = category
        self.user_limit = user_limit
        self.overwrites = overwrites or {}
        self.mention = f"<#{id}>"
        self.sent = []
        self.members = []

    async def send(self, content=None, **kwargs):
        self.sent.append((content, kwargs))


class FakeGuild:
    def __init__(self, id=GID, categories=None, roles=None):
        self.id = id
        self.default_role = FakeRole(id, "@everyone")
        self._categories = {c.id: c for c in (categories or [])}
        self._roles = {r.id: r for r in (roles or [])}
        self.created = []

    def get_channel(self, cid):
        return self._categories.get(cid)

    def get_role(self, rid):
        return self._roles.get(rid)

    async def create_voice_channel(self, name, category=None, user_limit=0, overwrites=None, reason=None):
        ch = FakeVoiceChannel(9000 + len(self.created), name=name, category=category, user_limit=user_limit, overwrites=overwrites)
        self.created.append(ch)
        if category is not None:
            category.voice_channels.append(ch)
        return ch


class FakeVoiceMember:
    def __init__(self, id=1, display_name="太郎", role_ids=(), admin=False, voice_channel=None):
        self.id = id
        self.display_name = display_name
        self.mention = f"<@{id}>"
        self.roles = [FakeRole(r) for r in role_ids]
        self.guild_permissions = types.SimpleNamespace(administrator=admin)
        self.voice = types.SimpleNamespace(channel=voice_channel) if voice_channel is not None else None
        self.moved_to = []

    async def move_to(self, channel):
        self.moved_to.append(channel)
        self.voice = types.SimpleNamespace(channel=channel)


def _make_interaction(bot, guild, member, panel_channel):
    return types.SimpleNamespace(
        client=bot,
        guild=guild,
        guild_id=guild.id,
        user=member,
        channel=panel_channel,
        response=FakeResponse(),
        followup=FakeFollowup(),
    )


def test_config_defaults_and_json_override():
    bot_empty = FakeBot({})
    cfg = get_vc_size_panel_config(bot_empty, GID)
    assert cfg["sizes"]["small"]["user_limit"] == 4
    assert cfg["sizes"]["medium"]["user_limit"] == 8
    assert cfg["sizes"]["large"]["user_limit"] == 0
    assert cfg["sizes"]["small"]["category_mode"] == "same"

    override = {
        "panel_title": "カスタムパネル",
        "sizes": {
            "small": {
                "enabled": True,
                "label": "ミニ",
                "user_limit": 2,
                "category_mode": "custom",
                "category_id": "123456789012345678",
                "allow_stream": False,
                "allowed_role_ids": ["111", "222", "111"],
            }
        },
    }
    bot_json = FakeBot({GID: {"VC_SIZE_PANEL_CONFIG": json.dumps(override)}})
    cfg2 = get_vc_size_panel_config(bot_json, GID)
    assert cfg2["panel_title"] == "カスタムパネル"
    assert cfg2["sizes"]["small"]["label"] == "ミニ"
    assert cfg2["sizes"]["small"]["user_limit"] == 2
    assert cfg2["sizes"]["small"]["category_mode"] == "custom"
    assert cfg2["sizes"]["small"]["allow_stream"] is False
    assert cfg2["sizes"]["small"]["allowed_role_ids"] == [111, 222]
    assert cfg2["sizes"]["medium"]["user_limit"] == 8  # 未指定サイズはデフォルト維持

    bot_bad = FakeBot({GID: {"VC_SIZE_PANEL_CONFIG": "{broken json"}})
    assert get_vc_size_panel_config(bot_bad, GID) == DEFAULT_VC_SIZE_PANEL_CONFIG


def test_format_size_button_label():
    assert format_size_button_label({"label": "少人数", "user_limit": 4}) == "少人数 (最大4人)"
    assert format_size_button_label({"label": "大人数", "user_limit": 0}) == "大人数 (無制限)"


def test_build_channel_name():
    assert build_channel_name("太郎", {"base_name": "🔊━少人数({user})", "include_owner_name": True, "use_numbering": False}) == "🔊━少人数(太郎)"
    assert build_channel_name("太郎", {"base_name": "雑談", "include_owner_name": True, "use_numbering": False}) == "雑談│太郎"
    assert build_channel_name("太郎", {"base_name": "雑談", "include_owner_name": False, "use_numbering": True}, {1}) == "雑談ー②"
    assert build_channel_name("太郎", {"base_name": "", "include_owner_name": True, "use_numbering": False}) == "🔊│太郎の部屋"


def test_resolve_target_category():
    same_cat = FakeCategory(10, "同カテゴリ")
    custom_cat = FakeCategory(20, "別カテゴリ")
    panel_ch = types.SimpleNamespace(category=same_cat)
    guild = FakeGuild(categories=[same_cat, custom_cat])

    assert resolve_target_category(guild, panel_ch, {"category_mode": "same", "category_id": "20"}) is same_cat
    assert resolve_target_category(guild, panel_ch, {"category_mode": "custom", "category_id": "20"}) is custom_cat
    assert resolve_target_category(guild, panel_ch, {"category_mode": "custom", "category_id": "999"}) is same_cat


def test_build_channel_overwrites():
    r_allow = FakeRole(101, "許可ロール")
    r_vis = FakeRole(202, "閲覧ロール")
    guild = FakeGuild(roles=[r_allow, r_vis])
    member = FakeVoiceMember(id=1)

    ow_stream = build_channel_overwrites(guild, member, {"is_invite_only": False, "allow_stream": False})
    assert list(ow_stream.keys()) == [guild.default_role]
    assert ow_stream[guild.default_role].stream is False

    ow_invite = build_channel_overwrites(guild, member, {
        "is_invite_only": True,
        "allow_stream": True,
        "invite_visible_role_ids": ["202"],
        "allowed_role_ids": [],
    })
    assert ow_invite[guild.default_role].view_channel is False
    assert ow_invite[guild.default_role].connect is False
    assert ow_invite[member].view_channel is True
    assert ow_invite[r_vis].view_channel is True
    assert r_allow not in ow_invite

    ow_allowed = build_channel_overwrites(guild, member, {
        "is_invite_only": True,
        "allow_stream": False,
        "invite_visible_role_ids": ["202"],
        "allowed_role_ids": ["101"],
    })
    assert ow_allowed[guild.default_role].stream is False
    assert ow_allowed[r_allow].connect is True
    assert r_vis not in ow_allowed

    r_member = FakeRole(303, "会員")
    private_cat = FakeCategory(30, "限定カテゴリ", overwrites={
        guild.default_role: discord.PermissionOverwrite(view_channel=False),
        r_member: discord.PermissionOverwrite(view_channel=True, connect=True),
    })
    ow_inherit = build_channel_overwrites(
        guild,
        member,
        {"is_invite_only": False, "allow_stream": False, "allowed_role_ids": []},
        category=private_cat,
    )
    assert ow_inherit[guild.default_role].view_channel is False
    assert ow_inherit[guild.default_role].stream is False
    assert ow_inherit[r_member].view_channel is True
    assert ow_inherit[r_member].connect is True
    # 元のカテゴリー権限オブジェクトが破壊されないこと
    assert private_cat.overwrites[guild.default_role].stream is None


def test_vc_size_panel_view_and_embed():
    async def build():
        default_view = VCSizePanelView()
        default_ids = [(c.custom_id, c.label) for c in default_view.children]

        cfg = {
            "panel_title": "VC募集",
            "panel_description": "選んでね",
            "sizes": {
                "small": {"enabled": True, "label": "少人数", "user_limit": 3, "category_mode": "same"},
                "medium": {"enabled": False, "label": "中人数", "user_limit": 6, "category_mode": "same"},
                "large": {"enabled": True, "label": "大人数", "user_limit": 0, "category_mode": "custom", "category_id": "20"},
            },
        }
        bot = FakeBot({GID: {"VC_SIZE_PANEL_CONFIG": cfg}})
        guild = FakeGuild(categories=[FakeCategory(20, "大人数用")])
        custom_view = VCSizePanelView.for_guild(bot, GID)
        embed = build_vc_size_panel_embed(bot, GID, guild)
        return default_ids, [(c.custom_id, c.label) for c in custom_view.children], embed

    default_ids, custom_ids, embed = run(build())
    assert default_ids == [
        ("persistent_vc_size_small_btn", "少人数 (最大4人)"),
        ("persistent_vc_size_medium_btn", "中人数 (最大8人)"),
        ("persistent_vc_size_large_btn", "大人数 (無制限)"),
    ]
    assert custom_ids == [
        ("persistent_vc_size_small_btn", "少人数 (最大3人)"),
        ("persistent_vc_size_large_btn", "大人数 (無制限)"),
    ]
    assert embed.title == "VC募集"
    assert len(embed.fields) == 2
    assert "大人数用" in embed.fields[1].value


def test_handle_vc_size_create_role_check_and_creation(monkeypatch):
    added = []
    removed = []

    async def fake_get_owned_rooms(owner_id, room_types, guild_id=None):
        return []

    async def fake_add_room(channel_id, owner_id, room_type, expire_at, trigger_channel_id=None, guild_id=None):
        added.append((channel_id, owner_id, room_type, trigger_channel_id, guild_id))

    async def fake_remove_room(channel_id):
        removed.append(channel_id)

    monkeypatch.setattr(database, "get_owned_rooms", fake_get_owned_rooms)
    monkeypatch.setattr(database, "add_room", fake_add_room)
    monkeypatch.setattr(database, "remove_room", fake_remove_room)

    same_cat = FakeCategory(10, "パネル側")
    custom_cat = FakeCategory(20, "別側")
    panel_ch = types.SimpleNamespace(category=same_cat)
    allowed_role = FakeRole(555, "会員")
    guild = FakeGuild(categories=[same_cat, custom_cat], roles=[allowed_role])
    bot = FakeBot({
        GID: {
            "VC_SIZE_PANEL_CONFIG": {
                "sizes": {
                    "small": {
                        "enabled": True,
                        "label": "少人数",
                        "user_limit": 4,
                        "category_mode": "custom",
                        "category_id": "20",
                        "base_name": "小部屋({user})",
                        "allow_stream": False,
                        "show_panel": True,
                        "is_invite_only": True,
                        "allowed_role_ids": ["555"],
                    }
                }
            }
        }
    })
    bot.get_channel = lambda cid: None

    # 1. 権限なしユーザーは defer 後に拒否される
    member_denied = FakeVoiceMember(id=1, display_name="ゲスト", role_ids=[])
    i_denied = _make_interaction(bot, guild, member_denied, panel_ch)
    run(handle_vc_size_create(bot, i_denied, "small"))
    assert i_denied.response.is_done() is True
    assert "権限がありません" in all_messages(i_denied)[0]
    assert guild.created == []

    # 2. 許可ロールあり（VC未参加）→ 作成・パネル投稿・3分自動削除リスト登録
    member_ok = FakeVoiceMember(id=2, display_name="花子", role_ids=[555])
    i_ok = _make_interaction(bot, guild, member_ok, panel_ch)
    run(handle_vc_size_create(bot, i_ok, "small"))
    assert len(guild.created) == 1
    ch = guild.created[0]
    assert ch.category is custom_cat
    assert ch.name == "小部屋(花子)"
    assert ch.user_limit == 4
    assert added == [(ch.id, 2, "少人数VC", None, GID)]
    assert len(ch.sent) == 2  # 設定パネル + 招待パネル
    assert ch.id in bot.empty_size_panel_vcs
    assert "3分以内" in all_messages(i_ok)[0]

    # 3. 管理者（VC参加中）→ 即座に移動し empty_size_panel_vcs に載らない
    existing_vc = FakeVoiceChannel(123)
    admin = FakeVoiceMember(id=3, display_name="運営", role_ids=[], admin=True, voice_channel=existing_vc)
    i_admin = _make_interaction(bot, guild, admin, panel_ch)
    run(handle_vc_size_create(bot, i_admin, "small"))
    assert len(guild.created) == 2
    ch2 = guild.created[1]
    assert admin.moved_to == [ch2]
    assert ch2.id not in bot.empty_size_panel_vcs
    assert "移動しました" in all_messages(i_admin)[0]


def test_handle_vc_size_create_cleans_dead_room_and_reuses_live(monkeypatch):
    removed = []
    live_ch = FakeVoiceChannel(777, name="既存VC")

    async def fake_get_owned_rooms(owner_id, room_types, guild_id=None):
        return [{"channel_id": 666}, {"channel_id": 777}]

    async def fake_remove_room(channel_id):
        removed.append(channel_id)

    monkeypatch.setattr(database, "get_owned_rooms", fake_get_owned_rooms)
    monkeypatch.setattr(database, "remove_room", fake_remove_room)

    guild = FakeGuild()
    bot = FakeBot({})
    bot.get_channel = lambda cid: live_ch if cid == 777 else None

    async def fake_fetch(cid):
        raise discord.NotFound(types.SimpleNamespace(status=404, reason="Not Found"), "gone")

    bot.fetch_channel = fake_fetch

    member = FakeVoiceMember(id=10, voice_channel=FakeVoiceChannel(1))
    inter = _make_interaction(bot, guild, member, types.SimpleNamespace(category=None))
    run(handle_vc_size_create(bot, inter, "medium"))
    assert removed == [666]
    assert member.moved_to == [live_ch]
    assert guild.created == []
    assert "既にあなたの" in all_messages(inter)[0]


def test_vc_rename_panel_respects_size_panel_rules(monkeypatch):
    async def fake_get_room(channel_id, guild_id=None):
        return {"owner_id": 10, "room_type": "少人数VC", "trigger_channel_id": None}

    monkeypatch.setattr(database, "get_room", fake_get_room)

    bot = FakeBot({
        GID: {
            "VC_SIZE_PANEL_CONFIG": {
                "sizes": {
                    "small": {"allow_rename": False, "allow_limit_change": False}
                }
            }
        }
    })
    guild = FakeGuild()
    vc = FakeVoiceChannel(500)
    member = FakeVoiceMember(id=10, voice_channel=vc)

    async def run_buttons():
        view = VCRenamePanelView()
        i1 = _make_interaction(bot, guild, member, vc)
        await view.rename_button.callback(i1)
        i2 = _make_interaction(bot, guild, member, vc)
        await view.limit_button.callback(i2)
        return all_messages(i1), all_messages(i2)

    msg_rename, msg_limit = run(run_buttons())
    assert "名前変更が禁止" in msg_rename[0]
    assert "人数制限の変更が禁止" in msg_limit[0]


def test_check_expired_rooms_deletes_unattended_size_panel_vc(monkeypatch):
    deleted = []
    removed = []

    class DeletableVC(FakeVoiceChannel):
        async def delete(self):
            deleted.append(self.id)

    empty_vc = DeletableVC(1001)
    occupied_vc = DeletableVC(1002)
    occupied_vc.members = [types.SimpleNamespace(bot=False)]

    async def fake_get_expired_rooms():
        return []

    async def fake_remove_room(cid):
        removed.append(cid)

    monkeypatch.setattr(database, "get_expired_rooms", fake_get_expired_rooms)
    monkeypatch.setattr(database, "remove_room", fake_remove_room)

    old = datetime.datetime.now(rooms.JST) - datetime.timedelta(seconds=rooms.EMPTY_SIZE_PANEL_TIMEOUT_SEC + 10)
    fresh = datetime.datetime.now(rooms.JST) - datetime.timedelta(seconds=30)

    bot = FakeBot({})
    bot.empty_custom_vcs = {}
    bot.empty_size_panel_vcs = {1001: old, 1002: old, 1003: fresh}
    bot.get_channel = lambda cid: {1001: empty_vc, 1002: occupied_vc}.get(cid)

    cog = types.SimpleNamespace(bot=bot)
    run(rooms.Rooms.check_expired_rooms.coro(cog))
    assert deleted == [1001]
    assert removed == [1001]
    assert 1001 not in bot.empty_size_panel_vcs
    assert 1002 not in bot.empty_size_panel_vcs  # 誰か入ったので解除のみ
    assert 1003 in bot.empty_size_panel_vcs  # まだ3分経っていない
