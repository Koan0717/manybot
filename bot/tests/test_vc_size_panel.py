"""VC作成パネル（自由追加・削除対応、初期枠: プライベート・ラウンジ・オープン）のユニットテスト。"""
import asyncio
import datetime
import json
import re
import types

import discord

import cogs.rooms as rooms
from cogs.rooms.control import VCRenamePanelView
from cogs.rooms.size_panel import (
    DEFAULT_VC_SIZE_PANEL_CONFIG,
    MAX_VC_PANEL_ITEMS,
    VCPanelItemButton,
    VCSizePanelView,
    _collect_existing_numbers,
    _forget_recent_channel,
    _parse_number_suffix,
    _safe_button_emoji,
    build_channel_name,
    build_channel_overwrites,
    build_vc_size_panel_embed,
    format_size_button_label,
    get_vc_size_panel_config,
    handle_vc_size_create,
    item_room_type,
    resolve_target_category,
    room_type_to_item_id,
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
    def __init__(self, id=GID, categories=None, roles=None, cache_created_vcs=True, create_delay=0.0):
        self.id = id
        self.default_role = FakeRole(id, "@everyone")
        self._categories = {c.id: c for c in (categories or [])}
        self._roles = {r.id: r for r in (roles or [])}
        self.created = []
        self._uncategorized_vcs = []
        self.cache_created_vcs = cache_created_vcs
        self.create_delay = create_delay

    @property
    def voice_channels(self):
        all_vcs = list(self._uncategorized_vcs)
        for cat in self._categories.values():
            all_vcs.extend(cat.voice_channels)
        return all_vcs

    def get_channel(self, cid):
        return self._categories.get(cid)

    def get_role(self, rid):
        return self._roles.get(rid)

    async def create_voice_channel(self, name, category=None, user_limit=0, overwrites=None, reason=None):
        if self.create_delay > 0:
            await asyncio.sleep(self.create_delay)
        ch = FakeVoiceChannel(9000 + len(self.created), name=name, category=category, user_limit=user_limit, overwrites=overwrites)
        self.created.append(ch)
        if self.cache_created_vcs:
            if category is not None:
                category.voice_channels.append(ch)
            else:
                self._uncategorized_vcs.append(ch)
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


def test_config_defaults_legacy_sizes_and_dynamic_items():
    bot_empty = FakeBot({})
    cfg = get_vc_size_panel_config(bot_empty, GID)
    assert cfg["panel_title"] == "🔊 VC作成パネル"
    assert [(i["id"], i["emoji"], i["label"], i["user_limit"]) for i in cfg["items"]] == [
        ("small", "🛋️", "プライベート", 4),
        ("medium", "💬", "ラウンジ", 8),
        ("large", "🌐", "オープン", 0),
    ]
    assert cfg["items"][0]["category_mode"] == "same"

    # 旧形式 sizes の後方互換変換
    legacy_override = {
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
    bot_json = FakeBot({GID: {"VC_SIZE_PANEL_CONFIG": json.dumps(legacy_override)}})
    cfg2 = get_vc_size_panel_config(bot_json, GID)
    assert cfg2["panel_title"] == "カスタムパネル"
    assert len(cfg2["items"]) == 3
    assert cfg2["items"][0]["id"] == "small"
    assert cfg2["items"][0]["label"] == "ミニ"
    assert cfg2["items"][0]["user_limit"] == 2
    assert cfg2["items"][0]["category_mode"] == "custom"
    assert cfg2["items"][0]["allow_stream"] is False
    assert cfg2["items"][0]["allowed_role_ids"] == [111, 222]
    assert cfg2["items"][1]["user_limit"] == 8  # 未指定はデフォルト維持

    # 新形式 items の重複ID回避と25件上限
    dynamic = {
        "items": [
            {"id": "small", "emoji": "🎮", "label": "ゲーム", "user_limit": 5},
            {"id": "small", "emoji": "abc", "label": "重複ID", "user_limit": 2},
            {"id": "bad id!", "label": "不正ID", "user_limit": 3},
            *[{"id": f"extra_{i}", "label": f"追加{i}"} for i in range(30)],
        ]
    }
    cfg3 = get_vc_size_panel_config(FakeBot({GID: {"VC_SIZE_PANEL_CONFIG": dynamic}}), GID)
    assert len(cfg3["items"]) == MAX_VC_PANEL_ITEMS
    assert [i["id"] for i in cfg3["items"][:3]] == ["small", "item_1", "item_2"]

    # 不正 JSON はデフォルト
    bot_bad = FakeBot({GID: {"VC_SIZE_PANEL_CONFIG": "{broken json"}})
    assert get_vc_size_panel_config(bot_bad, GID) == DEFAULT_VC_SIZE_PANEL_CONFIG


def test_room_type_helpers_and_safe_emoji():
    assert item_room_type("small") == "少人数VC"
    assert item_room_type("medium") == "中人数VC"
    assert item_room_type("large") == "大人数VC"
    assert item_room_type("item_1") == "vc_panel:item_1"
    assert item_room_type("bad id!") == ""

    assert room_type_to_item_id("少人数VC") == "small"
    assert room_type_to_item_id("vc_panel:item_1") == "item_1"
    assert room_type_to_item_id("宿") is None

    assert _safe_button_emoji("🛋️") == "🛋️"
    assert _safe_button_emoji("💬") == "💬"
    assert _safe_button_emoji("🌐") == "🌐"
    assert _safe_button_emoji("🎮") == "🎮"
    assert isinstance(_safe_button_emoji("<:custom:123456>"), discord.PartialEmoji)
    assert _safe_button_emoji("abc") is None
    assert _safe_button_emoji("部屋") is None
    assert _safe_button_emoji("   ") is None
    assert _safe_button_emoji(None) is None

    cfg = get_vc_size_panel_config(FakeBot({GID: {"VC_SIZE_PANEL_CONFIG": {"panel_channel_id": "123456789012345678"}}}), GID)
    assert cfg["panel_channel_id"] == "123456789012345678"
    cfg_bad = get_vc_size_panel_config(FakeBot({GID: {"VC_SIZE_PANEL_CONFIG": {"panel_channel_id": "bad"}}}), GID)
    assert cfg_bad["panel_channel_id"] == ""


def test_format_size_button_label():
    assert format_size_button_label({"label": "プライベート", "user_limit": 4}) == "プライベート (最大4人)"
    assert format_size_button_label({"label": "オープン", "user_limit": 0}) == "オープン (無制限)"


def test_build_channel_name():
    assert build_channel_name("太郎", {"base_name": "🔊━プライベート({user})", "include_owner_name": True, "use_numbering": False}) == "🔊━プライベート(太郎)"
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


def test_vc_size_panel_view_embed_and_dynamic_button(monkeypatch):
    async def build():
        default_view = VCSizePanelView()
        default_ids = [(c.custom_id, c.label) for c in default_view.children]

        cfg = {
            "panel_title": "VC募集",
            "panel_description": "選んでね",
            "items": [
                {"id": "small", "enabled": True, "emoji": "🛋️", "label": "プライベート", "user_limit": 3, "category_mode": "same"},
                {"id": "medium", "enabled": False, "emoji": "💬", "label": "ラウンジ", "user_limit": 6, "category_mode": "same"},
                {"id": "item_1", "enabled": True, "emoji": "abc", "label": "ゲーム部屋", "user_limit": 0, "category_mode": "custom", "category_id": "20"},
            ],
        }
        bot = FakeBot({GID: {"VC_SIZE_PANEL_CONFIG": cfg}})
        guild = FakeGuild(categories=[FakeCategory(20, "ゲーム用")])
        custom_view = VCSizePanelView.for_guild(bot, GID)
        embed = build_vc_size_panel_embed(bot, GID, guild)

        # DynamicItem の復元とコールバック呼び出し
        match = re.fullmatch(r"vc_panel_item:(?P<item_id>[A-Za-z0-9_-]{1,32})", "vc_panel_item:item_1")
        dummy_item = types.SimpleNamespace(label="ゲーム部屋 (無制限)", emoji=None, style=discord.ButtonStyle.success)
        restored = await VCPanelItemButton.from_custom_id(None, dummy_item, match)
        return default_ids, [(c.custom_id, c.item.label, c.item.emoji) for c in custom_view.children], embed, restored

    default_ids, custom_ids, embed, restored = run(build())
    assert default_ids == [
        ("persistent_vc_size_small_btn", "プライベート (最大4人)"),
        ("persistent_vc_size_medium_btn", "ラウンジ (最大8人)"),
        ("persistent_vc_size_large_btn", "オープン (無制限)"),
    ]
    assert [(cid, label) for cid, label, _ in custom_ids] == [
        ("vc_panel_item:small", "プライベート (最大3人)"),
        ("vc_panel_item:item_1", "ゲーム部屋 (無制限)"),
    ]
    assert custom_ids[1][2] is None  # 非絵文字 ASCII "abc" は安全に無視される
    assert embed.title == "VC募集"
    assert len(embed.fields) == 2
    assert "ゲーム用" in embed.fields[1].value
    assert restored.item_id == "item_1"

    called = []

    async def fake_handle(bot, interaction, size_key):
        called.append(size_key)

    monkeypatch.setattr("cogs.rooms.size_panel.handle_vc_size_create", fake_handle)
    run(restored.callback(types.SimpleNamespace(client=FakeBot())))
    assert called == ["item_1"]


def test_handle_vc_size_create_role_check_and_dynamic_creation(monkeypatch):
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
                "items": [
                    {
                        "id": "item_1",
                        "enabled": True,
                        "emoji": "🎮",
                        "label": "ゲーム部屋",
                        "user_limit": 4,
                        "category_mode": "custom",
                        "category_id": "20",
                        "base_name": "ゲーム({user})",
                        "allow_stream": False,
                        "show_panel": True,
                        "is_invite_only": True,
                        "allowed_role_ids": ["555"],
                    }
                ]
            }
        }
    })
    bot.get_channel = lambda cid: None

    # 1. 権限なしユーザーは defer 後に拒否される
    member_denied = FakeVoiceMember(id=1, display_name="ゲスト", role_ids=[])
    i_denied = _make_interaction(bot, guild, member_denied, panel_ch)
    run(handle_vc_size_create(bot, i_denied, "item_1"))
    assert i_denied.response.is_done() is True
    assert "権限がありません" in all_messages(i_denied)[0]
    assert guild.created == []

    # 2. 許可ロールあり（VC未参加）→ 作成・パネル投稿・3分自動削除リスト登録
    member_ok = FakeVoiceMember(id=2, display_name="花子", role_ids=[555])
    i_ok = _make_interaction(bot, guild, member_ok, panel_ch)
    run(handle_vc_size_create(bot, i_ok, "item_1"))
    assert len(guild.created) == 1
    ch = guild.created[0]
    assert ch.category is custom_cat
    assert ch.name == "ゲーム(花子)"
    assert ch.user_limit == 4
    assert added == [(ch.id, 2, "vc_panel:item_1", None, GID)]
    assert len(ch.sent) == 2  # 設定パネル + 招待パネル
    assert ch.id in bot.empty_size_panel_vcs
    assert "3分以内" in all_messages(i_ok)[0]

    # 3. 管理者（VC参加中）→ 即座に移動し empty_size_panel_vcs に載らない
    existing_vc = FakeVoiceChannel(123)
    admin = FakeVoiceMember(id=3, display_name="運営", role_ids=[], admin=True, voice_channel=existing_vc)
    i_admin = _make_interaction(bot, guild, admin, panel_ch)
    run(handle_vc_size_create(bot, i_admin, "item_1"))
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


def test_vc_rename_panel_respects_legacy_and_dynamic_rules(monkeypatch):
    async def fake_get_room_legacy(channel_id, guild_id=None):
        return {"owner_id": 10, "room_type": "少人数VC", "trigger_channel_id": None}

    monkeypatch.setattr(database, "get_room", fake_get_room_legacy)
    bot = FakeBot({
        GID: {
            "VC_SIZE_PANEL_CONFIG": {
                "items": [
                    {"id": "small", "allow_rename": False, "allow_limit_change": False},
                    {"id": "item_1", "allow_rename": False, "allow_limit_change": False},
                ]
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

    # 動的追加項目 (vc_panel:item_1) でも同じルールが効く
    async def fake_get_room_dynamic(channel_id, guild_id=None):
        return {"owner_id": 10, "room_type": "vc_panel:item_1", "trigger_channel_id": None}

    monkeypatch.setattr(database, "get_room", fake_get_room_dynamic)
    msg_rename2, msg_limit2 = run(run_buttons())
    assert "名前変更が禁止" in msg_rename2[0]
    assert "人数制限の変更が禁止" in msg_limit2[0]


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


def _patch_room_db(monkeypatch):
    async def fake_get_owned_rooms(owner_id, room_types, guild_id=None):
        return []

    async def fake_add_room(channel_id, owner_id, room_type, expire_at, trigger_channel_id=None, guild_id=None):
        return None

    async def fake_remove_room(channel_id):
        return None

    monkeypatch.setattr(database, "get_owned_rooms", fake_get_owned_rooms)
    monkeypatch.setattr(database, "add_room", fake_add_room)
    monkeypatch.setattr(database, "remove_room", fake_remove_room)


def _same_name_item(item_id, label, category_mode="same", category_id=""):
    return {
        "id": item_id,
        "enabled": True,
        "emoji": "🔊",
        "label": label,
        "user_limit": 0,
        "category_mode": category_mode,
        "category_id": category_id,
        "base_name": "🔊━雑談",
        "include_owner_name": False,
        "use_numbering": True,
        "show_panel": False,
        "is_invite_only": False,
    }


def test_numbering_does_not_collide_across_sizes_and_custom_items(monkeypatch):
    _patch_room_db(monkeypatch)
    cat = FakeCategory(10, "共通カテゴリ")
    panel_ch = types.SimpleNamespace(category=cat)
    guild = FakeGuild(categories=[cat])
    bot = FakeBot({
        GID: {
            "VC_SIZE_PANEL_CONFIG": {
                "items": [
                    _same_name_item("small", "プライベート"),
                    _same_name_item("medium", "ラウンジ"),
                    _same_name_item("large", "オープン"),
                    _same_name_item("item_1", "カスタム"),
                ]
            }
        }
    })

    for uid, key in enumerate(("small", "medium", "large", "item_1"), start=1):
        inter = _make_interaction(bot, guild, FakeVoiceMember(id=uid, display_name=f"人{uid}"), panel_ch)
        run(handle_vc_size_create(bot, inter, key))

    assert [ch.name for ch in guild.created] == ["🔊━雑談ー①", "🔊━雑談ー②", "🔊━雑談ー③", "🔊━雑談ー④"]


def test_numbering_does_not_collide_across_different_categories_and_no_category(monkeypatch):
    _patch_room_db(monkeypatch)
    cat_a = FakeCategory(10, "カテゴリA")
    cat_b = FakeCategory(20, "カテゴリB")
    guild = FakeGuild(categories=[cat_a, cat_b])
    bot = FakeBot({
        GID: {
            "VC_SIZE_PANEL_CONFIG": {
                "items": [
                    _same_name_item("small", "プライベート", category_mode="custom", category_id="10"),
                    _same_name_item("medium", "ラウンジ", category_mode="custom", category_id="20"),
                    _same_name_item("large", "オープン", category_mode="same"),
                ]
            }
        }
    })

    run(handle_vc_size_create(bot, _make_interaction(bot, guild, FakeVoiceMember(id=1), types.SimpleNamespace(category=None)), "small"))
    run(handle_vc_size_create(bot, _make_interaction(bot, guild, FakeVoiceMember(id=2), types.SimpleNamespace(category=None)), "medium"))
    run(handle_vc_size_create(bot, _make_interaction(bot, guild, FakeVoiceMember(id=3), types.SimpleNamespace(category=None)), "large"))

    assert [(ch.category, ch.name) for ch in guild.created] == [
        (cat_a, "🔊━雑談ー①"),
        (cat_b, "🔊━雑談ー②"),
        (None, "🔊━雑談ー③"),
    ]


def test_numbering_concurrent_different_sizes_with_cache_lag(monkeypatch):
    _patch_room_db(monkeypatch)
    cat = FakeCategory(10, "共通カテゴリ")
    panel_ch = types.SimpleNamespace(category=cat)
    guild = FakeGuild(categories=[cat], cache_created_vcs=False, create_delay=0.01)
    bot = FakeBot({
        GID: {
            "VC_SIZE_PANEL_CONFIG": {
                "items": [
                    _same_name_item("small", "プライベート"),
                    _same_name_item("medium", "ラウンジ"),
                    _same_name_item("large", "オープン"),
                ]
            }
        }
    })

    async def run_concurrent():
        i1 = _make_interaction(bot, guild, FakeVoiceMember(id=1), panel_ch)
        i2 = _make_interaction(bot, guild, FakeVoiceMember(id=2), panel_ch)
        await asyncio.gather(
            handle_vc_size_create(bot, i1, "small"),
            handle_vc_size_create(bot, i2, "medium"),
        )

    run(run_concurrent())
    assert sorted(ch.name for ch in guild.created) == ["🔊━雑談ー①", "🔊━雑談ー②"]

    # ① が削除されて直近キャッシュから消えたら空き番 ① が再利用される
    ch_one = next(ch for ch in guild.created if ch.name == "🔊━雑談ー①")
    _forget_recent_channel(bot, GID, ch_one.id)
    run(handle_vc_size_create(bot, _make_interaction(bot, guild, FakeVoiceMember(id=3), panel_ch), "large"))
    assert guild.created[-1].name == "🔊━雑談ー①"


def test_numbering_suffix_edge_cases():
    assert _parse_number_suffix("") is None
    assert _parse_number_suffix("①") == 1
    assert _parse_number_suffix("⑳") == 20
    assert _parse_number_suffix("(21)") == 21
    assert _parse_number_suffix("(0)") is None
    assert _parse_number_suffix("abc") is None

    # 番号なし（末尾ーのみ）を 1 と誤認しないこと
    cat_empty = FakeCategory(10)
    cat_empty.voice_channels = [FakeVoiceChannel(1, name="🔊━雑談ー", category=cat_empty)]
    rule = _same_name_item("small", "プライベート")
    used_empty = _collect_existing_numbers(FakeBot({}), FakeGuild(categories=[cat_empty]), cat_empty, "太郎", rule)
    assert used_empty == set()
    assert build_channel_name("太郎", rule, used_empty) == "🔊━雑談ー①"

    # ①〜⑳ と (21) があれば次は (22)
    cat_many = FakeCategory(20)
    cat_many.voice_channels = [
        FakeVoiceChannel(i, name=f"🔊━雑談ー{rooms.get_circled_number(i)}", category=cat_many)
        for i in range(1, 22)
    ]
    used_many = _collect_existing_numbers(FakeBot({}), FakeGuild(categories=[cat_many]), cat_many, "太郎", rule)
    assert used_many == set(range(1, 22))
    assert build_channel_name("太郎", rule, used_many) == "🔊━雑談ー(22)"
