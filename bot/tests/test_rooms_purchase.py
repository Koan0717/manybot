"""部屋の購入手続き（cogs/rooms/purchase.py）のテスト。分割の前後で同じ結果になることを確かめる。

既にある部屋の確認（消えたチャンネル・他サーバー・期限切れの整理）、購入（料金・残高・権限・作成・返金）、
利用時間を選ぶ画面のボタンが正しい引数で購入手続きを呼ぶことを確かめる。
DB は database モジュールの関数を、helpers の関数は購入処理の __globals__ を差し替える。
"""
import datetime
import types

import discord
import pytest

import database
from cogs import rooms
from tests.conftest import run
from tests.fakes import FakeBot, FakeFollowup, FakeResponse

GID = 777
NOW = datetime.datetime(2026, 12, 2, 12, 0)


# ---------------------------------------------------------------- 偽物

class Obj:
    """dict のキーにできる（PermissionOverwrite の対象になる）入れ物。"""

    def __init__(self, **kw):
        self.__dict__.update(kw)


class Channel(Obj):
    def __init__(self, id, guild_id=GID):
        super().__init__(id=id, guild=Obj(id=guild_id), mention=f"<#{id}>", sent=[], perms=[], deleted=False)

    async def delete(self):
        self.deleted = True

    async def send(self, content=None, **kw):
        self.sent.append((content, kw))

    async def set_permissions(self, target, **kw):
        self.perms.append((target.name, kw))


class Guild(Obj):
    def __init__(self, fail=None):
        super().__init__(id=GID, default_role=Obj(name="@everyone"), created=[], roles={}, channels={}, fail=fail)

    async def create_voice_channel(self, **kw):
        if self.fail:
            raise self.fail
        self.created.append(kw)
        return Channel(5000 + len(self.created))

    def get_channel(self, cid):
        return self.channels.get(cid)

    def get_role(self, rid):
        return self.roles.get(rid)


def _inter(bot, guild=None, user=None):
    guild = guild or Guild()
    user = user or Obj(id=1, display_name="たろう", mention="<@1>", voice=None, roles=[])
    edits = []

    async def edit_original_response(**kw):
        edits.append(kw)
    return types.SimpleNamespace(client=bot, guild=guild, user=user, channel=Obj(category="既定カテゴリ"),
                                 response=FakeResponse(), followup=FakeFollowup(), edits=edits,
                                 edit_original_response=edit_original_response)


class FakeDB:
    def __init__(self, balance=1000, rooms=()):
        self.balance = balance
        self.rooms = rooms if isinstance(rooms, Exception) else list(rooms)
        self.calls = []

    def install(self, monkeypatch):
        for name in ("get_balance", "remove_balance", "add_balance", "add_room", "get_owned_rooms", "remove_room",
                     "set_room_guild"):
            monkeypatch.setattr(database, name, getattr(self, name))
        monkeypatch.setattr(database, "get_now_naive", lambda: NOW)
        return self

    async def get_balance(self, gid, uid):
        return self.balance

    async def remove_balance(self, gid, uid, amount):
        self.calls.append(("remove_balance", amount))
        self.balance -= amount
        return True

    async def add_balance(self, gid, uid, amount):
        self.calls.append(("add_balance", amount))
        self.balance += amount

    async def add_room(self, channel_id, owner_id, room_type, expire_at, guild_id=None):
        self.calls.append(("add_room", channel_id, owner_id, room_type, expire_at, guild_id))

    async def get_owned_rooms(self, owner_id, room_types, guild_id):
        self.calls.append(("get_owned_rooms", owner_id, room_types, guild_id))
        if isinstance(self.rooms, Exception):
            raise self.rooms
        return self.rooms

    async def remove_room(self, channel_id):
        self.calls.append(("remove_room", channel_id))

    async def set_room_guild(self, channel_id, guild_id):
        self.calls.append(("set_room_guild", channel_id, guild_id))


def _bot(channels=None, settings=None):
    bot = FakeBot({GID: dict(settings or {})})
    channels = channels or {}
    bot.get_channel = lambda cid: channels.get(cid) if not isinstance(channels.get(cid), Exception) else None

    async def fetch_channel(cid):
        v = channels.get(cid)
        if isinstance(v, Exception):
            raise v
        raise discord.NotFound(types.SimpleNamespace(status=404, reason="x"), "gone")
    bot.fetch_channel = fetch_channel
    return bot


# ---------------------------------------------------------------- 既にある部屋の確認

def test_find_existing_room_cleans_up_stale_records(monkeypatch):
    mine = Channel(10)
    other = Channel(11, guild_id=999)
    expired = Channel(12)
    rows = [
        {"channel_id": 9, "guild_id": GID},                              # Discord から消えている
        {"channel_id": 11, "guild_id": None},                            # 他サーバーの部屋（guild_id を補完）
        {"channel_id": 12, "guild_id": GID, "expire_at": NOW},           # 期限切れ
        {"channel_id": 10, "guild_id": GID, "expire_at": NOW + datetime.timedelta(hours=1)},
    ]
    db = FakeDB(rooms=rows).install(monkeypatch)
    bot = _bot({10: mine, 11: other, 12: expired})
    bot.empty_custom_vcs = {9: 1, 12: 1, 10: 1}
    assert run(rooms.find_existing_room(bot, Guild(), 1, ["宿"])) == (True, mine)
    assert db.calls == [("get_owned_rooms", 1, ["宿"], GID), ("remove_room", 9), ("set_room_guild", 11, 999),
                        ("remove_room", 12)]
    assert expired.deleted and not mine.deleted
    assert bot.empty_custom_vcs == {10: 1}


def test_find_existing_room_unknown_channel(monkeypatch):
    rows = [{"channel_id": 20, "guild_id": 999}, {"channel_id": 21, "guild_id": GID}]
    FakeDB(rooms=rows).install(monkeypatch)
    bot = _bot({20: RuntimeError("timeout"), 21: RuntimeError("timeout")})
    # 確かめられなかったときは、このサーバーの記録なら「部屋あり」として扱う
    assert run(rooms.find_existing_room(bot, Guild(), 1, ["宿"])) == (True, None)
    FakeDB(rooms=rows[:1]).install(monkeypatch)
    assert run(rooms.find_existing_room(bot, Guild(), 1, ["宿"])) == (False, None)


def test_find_existing_room_db_errors(monkeypatch):
    FakeDB(rooms=RuntimeError("db")).install(monkeypatch)
    assert run(rooms.find_existing_room(_bot(), Guild(), 1, ["宿"])) == (False, None)
    FakeDB(rooms=database.GuildDatabaseUnavailable(GID, RuntimeError("down"))).install(monkeypatch)
    with pytest.raises(database.GuildDatabaseUnavailable):
        run(rooms.find_existing_room(_bot(), Guild(), 1, ["宿"]))


def test_find_existing_room_timezone_aware_expiry(monkeypatch):
    jst = datetime.timezone(datetime.timedelta(hours=9))
    ch = Channel(30)
    FakeDB(rooms=[{"channel_id": 30, "guild_id": GID,
                   "expire_at": (NOW - datetime.timedelta(minutes=1)).replace(tzinfo=jst)}]).install(monkeypatch)
    assert run(rooms.find_existing_room(_bot({30: ch}), Guild(), 1, ["宿"])) == (False, None)
    assert ch.deleted


# ---------------------------------------------------------------- 購入

@pytest.fixture
def buy(monkeypatch):
    """購入処理で使う helpers の関数を差し替え、購入を実行する関数を返す。"""
    env = types.SimpleNamespace(price=300, main_sub=False, admin=False, free_inn=False, logs=[],
                                pending=Obj(name="入界待機"), main_roles=[Obj(name="本メン")],
                                new_roles=[Obj(name="仮メン")], down_roles=[Obj(name="評価落ち")], violators=[])

    async def send_log(bot, guild, kind, embed):
        env.logs.append((kind, embed.title, {f.name: f.value for f in embed.fields}))
    fn = rooms.process_room_purchase
    inner = fn.__globals__["_process_room_purchase_inner"]
    for name, value in {
        "get_room_price": lambda bot, user, room_type, duration: env.price,
        "is_main_or_sub_member": lambda bot, user: env.main_sub,
        "has_admin_role": lambda bot, user: env.admin,
        "is_free_inn_member": lambda bot, user: env.free_inn,
        "get_role_by_setting": lambda bot, guild, key, name: env.pending,
        "get_main_sub_member_roles": lambda bot, guild: env.main_roles,
        "get_new_member_roles": lambda bot, guild: env.new_roles,
        "get_downgrade_roles": lambda bot, guild: env.down_roles,
        "send_log": send_log,
    }.items():
        monkeypatch.setitem(inner.__globals__, name, value)
    import helpers
    monkeypatch.setattr(helpers, "get_violator_role_ids", lambda bot, gid: env.violators)

    def go(room_type, duration, settings=None, db=None, guild=None, channels=None, **kw):
        env.db = (db or FakeDB()).install(monkeypatch)
        bot = _bot(channels, settings={"CURRENCY_NAME": "ゴールド", **(settings or {})})
        inter = _inter(bot, guild)
        run(fn(bot, inter, room_type, duration, **kw))
        env.bot, env.inter = bot, inter
        return inter
    env.go = go
    return env


def _perm(ow):
    return {k: v for k, v in ow._values.items() if v is not None}


def test_buy_inn(buy):
    inter = buy.go("宿", 12)
    (created,) = inter.guild.created
    assert created["name"] == "宿-たろう" and created["category"] == "既定カテゴリ" and created["user_limit"] == 2
    ow = {getattr(k, "name", None) or k.display_name: _perm(v) for k, v in created["overwrites"].items()}
    assert ow == {"@everyone": {"connect": True, "stream": True},
                  "たろう": {"manage_channels": True, "move_members": True},
                  "入界待機": {"read_messages": False, "connect": False},
                  "本メン": {"send_messages": True}, "仮メン": {"send_messages": True}, "評価落ち": {"send_messages": True}}
    assert buy.db.calls == [("get_owned_rooms", 1, ["宿", "高級宿"], GID), ("remove_balance", 300),
                            ("add_room", 5001, 1, "宿", NOW + datetime.timedelta(hours=12), GID)]
    assert inter.edits[0] == {"content": "✅ <#5001> を作成しました！", "view": None}
    assert buy.logs == [("currency", "🏠 部屋購入 (支払)", {
        "購入者": "<@1> (1)", "支払額": "300 ゴールド", "部屋の種類": "宿", "利用期間": "12時間",
        "作成チャンネル": "<#5001> (ID: 5001)"})]


def test_buy_inn_message_in_room(buy, monkeypatch):
    created = []
    orig = Guild.create_voice_channel

    async def create(self, **kw):
        ch = await orig(self, **kw)
        created.append(ch)
        return ch
    monkeypatch.setattr(Guild, "create_voice_channel", create)
    buy.go("高級宿", 24)
    (ch,) = created
    (content, kw), = ch.sent
    assert content == "<@1>" and type(kw["view"]).__name__ == "RoomControlView"
    exp = int((NOW + datetime.timedelta(hours=24)).replace(tzinfo=rooms.JST).timestamp())
    assert kw["embed"].description == (f"作成者: <@1>\n利用期間: 24時間\n終了予定: <t:{exp}:F>\n"
                                       + rooms.stream_status_text(True))


def test_buy_luxury_inn_is_private(buy):
    inter = buy.go("高級宿", 24, settings={"ROOM_STREAM_LUXURY_INN": False})
    ow = {getattr(k, "name", None) or k.display_name: _perm(v) for k, v in inter.guild.created[0]["overwrites"].items()}
    # view_channel は discord.py の中では read_messages として持っている
    assert ow == {"@everyone": {"read_messages": False, "connect": False, "stream": False},
                  "たろう": {"read_messages": True, "connect": True, "manage_channels": True, "move_members": True,
                          "manage_roles": True}}  # manage_permissions も中では manage_roles
    assert inter.guild.created[0]["user_limit"] == 0


@pytest.mark.parametrize("value, expected", [(False, {"send_messages": False}), (True, {"send_messages": True}),
                                             (None, {"send_messages": True}), ("x", None)])
def test_buy_inn_low_eval_text_setting(buy, value, expected):
    settings = {} if value is None else {"ROOM_ACCESS_LOW_EVAL_INN_TEXT": value}
    inter = buy.go("宿", 12, settings=settings)
    ow = {getattr(k, "name", None) or k.display_name: _perm(v) for k, v in inter.guild.created[0]["overwrites"].items()}
    assert ow.get("評価落ち") == expected


def test_buy_hides_room_from_downgraded_and_violators(buy):
    guild = Guild()
    guild.roles = {40: Obj(name="評価落ち"), 41: Obj(name="違反者")}
    buy.violators = [41, 42]
    created = []
    orig = guild.create_voice_channel

    async def create(**kw):
        ch = await orig(**kw)
        created.append(ch)
        return ch
    guild.create_voice_channel = create
    buy.go("ゲームVC", 6, guild=guild, settings={"ROOM_ACCESS_LOW_EVAL_game_vc": False, "DOWNGRADE_ROLE_ID": "40",
                                                "ROOM_ACCESS_VIOLATOR_game_vc": False})
    assert created[0].perms == [("評価落ち", {"view_channel": False, "connect": False}),
                                ("違反者", {"view_channel": False, "connect": False})]


def test_buy_uses_panel_category_and_custom_name(buy):
    guild = Guild()
    guild.channels = {55: "パネルのカテゴリ"}
    inter = buy.go("ゲームVC", 3, guild=guild, panel_id="p1", custom_name="みんなで通話", override_price=0,
                   settings={"ROOM_PANEL_CONFIGS": {"p1": {"categoryId": "55"}}})
    assert inter.guild.created[0]["category"] == "パネルのカテゴリ"
    assert inter.guild.created[0]["name"] == "みんなで通話"
    assert ("remove_balance", 0) not in buy.db.calls and buy.logs == []


def test_buy_refuses(buy):
    assert buy.go("宿", 12, db=FakeDB(balance=299)).edits == [{"content": "残高が不足しています。"}]
    assert buy.go("宿", 0).edits == [{"content": "無制限宿を作成する権限がありません。"}]
    buy.main_sub = True
    inter = buy.go("宿", 0, db=FakeDB(balance=0))
    assert inter.edits[0]["content"].startswith("✅")
    assert buy.db.calls[-1][4] == NOW + datetime.timedelta(days=36500)
    buy.main_sub = False
    buy.free_inn = True
    assert buy.go("宿", 12, db=FakeDB(balance=0)).edits[0]["content"].startswith("✅")


def test_buy_refuses_duplicates(buy):
    inter = buy.go("カスタムVC", 24, db=FakeDB(rooms=[{"channel_id": 10, "guild_id": GID}]),
                   channels={10: RuntimeError("timeout")})
    # 既存の部屋のチャンネルが確かめられないときは、メンションなしで断る
    assert inter.edits == [{"content": "既に「カスタムVC」を持っています！"}]
    assert buy.db.calls == [("get_owned_rooms", 1, ["カスタムVC"], GID)]
    inter = buy.go("賭博VC", 6, db=FakeDB(rooms=database.GuildDatabaseUnavailable(GID, RuntimeError("x"))))
    assert inter.edits == [{"content": "❌ データベースに接続できないため、現在部屋を作成できません。運営にご連絡ください。"}]


def test_buy_refuses_duplicate_with_channel_mention(buy, monkeypatch):
    ch = Channel(10)

    async def find(bot, guild, owner_id, types_):
        return True, ch
    inner = rooms.process_room_purchase.__globals__["_process_room_purchase_inner"]
    monkeypatch.setitem(inner.__globals__, "find_existing_room", find)
    assert buy.go("高級宿", 12).edits == [{"content": "既に「宿」を持っています！(1人1つまで)\n<#10>"}]


@pytest.mark.parametrize("error, message", [
    (RuntimeError("boom"), "エラー: boom"),
    (RuntimeError("Maximum number of channels in category reached"),
     "❌ 作成先カテゴリのチャンネル数が上限（50個）に達しているため作成できません。運営にご連絡ください。"),
    (discord.Forbidden(types.SimpleNamespace(status=403, reason="x"), "no"),
     "❌ Botに作成先カテゴリでチャンネルを作る権限がないため作成できません。運営にご連絡ください。"),
])
def test_buy_refunds_on_error(buy, error, message):
    inter = buy.go("宿", 12, guild=Guild(fail=error))
    assert inter.edits == [{"content": message + "\n（支払った金額は返金しました）"}]
    assert [c for c in buy.db.calls if c[0] != "get_owned_rooms"] == [("remove_balance", 300), ("add_balance", 300)]
    assert buy.logs[0][1] == "↩️ 部屋購入エラー (返金)" and buy.logs[0][2]["返金額"] == "300 ゴールド"


def test_buy_error_without_payment(buy):
    buy.price = 0
    inter = buy.go("宿", 12, guild=Guild(fail=RuntimeError("boom")))
    assert inter.edits == [{"content": "エラー: boom"}] and buy.logs == []


def test_buy_is_not_run_twice_at_once(buy):
    bot = _bot()
    bot.processing_rooms = {1}
    inter = _inter(bot)
    run(rooms.process_room_purchase(bot, inter, "宿", 12))
    assert inter.response.sent[0][0] == "現在処理中です。少しお待ちください。"
    assert bot.processing_rooms == {1}
    buy.go("宿", 12)
    assert buy.bot.processing_rooms == set()


# ---------------------------------------------------------------- 利用時間を選ぶ画面

@pytest.fixture
def calls(monkeypatch):
    got = []

    async def fake(bot, interaction, room_type, duration, panel_id=None, custom_name=None, override_price=None):
        got.append((room_type, duration, panel_id, custom_name, override_price))
    for cls in (rooms.InnDurationSelectView, rooms.GameVCHourlyConfirmView):
        monkeypatch.setitem(cls.__init__.__globals__, "process_room_purchase", fake)
    monkeypatch.setitem(rooms.InnDurationSelectView.__init__.__globals__, "get_room_price",
                        lambda bot, member, room_type, duration: {2: 50, 6: 100, 12: 200, 24: 400}[duration])
    return got


def _press(view, label_start, inter=None):
    item = next(i for i in view.children if (i.label or "").startswith(label_start))
    run(item.callback(inter or _inter(view.bot)))


def test_duration_views_call_purchase(calls):
    bot = _bot(settings={"CURRENCY_NAME": "ゴールド", "ENABLE_GAME_VC_HOURLY": True})
    member = Obj(id=1, guild=Obj(id=GID), roles=[])

    async def build():
        return [rooms.InnDurationSelectView(bot, False, member=member, panel_id="p"),
                rooms.LuxuryInnDurationSelectView(bot, member, panel_id="q"),
                rooms.GameVCDurationSelectView(bot, member),
                rooms.GambleVCDurationSelectView(bot, member),
                rooms.CustomRoomConfirmView(bot, member),
                rooms.GameVCHourlyConfirmView(bot, "通話", 3, 50)]
    inn, lux, game, gamble, custom, hourly = run(build())
    assert [c.label for c in inn.children] == ["12時間 (200 ゴールド)", "24時間 (400 ゴールド)", "キャンセル"]
    assert [c.label for c in game.children] == ["2時間 (50 ゴールド)", "6時間 (100 ゴールド)", "12時間 (200 ゴールド)",
                                                "⏱ 時間指定で通話作成", "キャンセル"]
    assert custom.children[0].label == "確定 (24時間 / 400 ゴールド)"
    for view, label in [(inn, "12"), (inn, "24"), (lux, "12"), (lux, "24"), (game, "2"), (game, "6"), (game, "12"),
                        (gamble, "6"), (gamble, "12"), (custom, "確定"), (hourly, "作成する")]:
        _press(view, label)
    assert calls == [("宿", 12, "p", None, None), ("宿", 24, "p", None, None), ("高級宿", 12, "q", None, None),
                     ("高級宿", 24, "q", None, None), ("ゲームVC", 2, None, None, None), ("ゲームVC", 6, None, None, None),
                     ("ゲームVC", 12, None, None, None), ("賭博VC", 6, None, None, None), ("賭博VC", 12, None, None, None),
                     ("カスタムVC", 24, None, None, None), ("ゲームVC", 3, None, "通話", 50)]
    inter = _inter(bot)
    _press(game, "⏱", inter)
    assert [type(m).__name__ for m in inter.response.modals] == ["GameVCHourlyModal"]
    inter = _inter(bot)
    _press(inn, "キャンセル", inter)
    assert inter.response.edited == [{"content": "キャンセルしました。", "view": None}]


def test_free_inn_labels_and_hourly_button_hidden(calls):
    bot = _bot(settings={"ENABLE_GAME_VC_HOURLY": False})
    member = Obj(id=1, guild=Obj(id=GID), roles=[])

    async def build():
        return rooms.InnDurationSelectView(bot, True), rooms.GameVCDurationSelectView(bot, member)
    inn, game = run(build())
    assert [c.label for c in inn.children][:2] == ["12時間 (無料)", "24時間 (無料)"]
    assert "⏱ 時間指定で通話作成" not in [c.label for c in game.children]


@pytest.mark.parametrize("name, hours, reply", [
    ("  ", "1", "通話名を入力してください。"),
    ("通話", "1h", "利用時間は半角数字で入力してください。（例: 1）"),
    ("通話", "0", "利用時間は1〜168時間（1週間）の範囲で入力してください。"),
    ("通話", "169", "利用時間は1〜168時間（1週間）の範囲で入力してください。"),
])
def test_hourly_modal_rejects(calls, name, hours, reply):
    inter = _hourly(name, hours)
    assert inter.response.sent[0][0] == reply


def _hourly(name, hours):
    bot = _bot(settings={"CURRENCY_NAME": "ゴールド"})

    async def go():
        modal = rooms.GameVCHourlyModal(bot)
        modal.name_input._value = name
        modal.hours_input._value = hours
        inter = _inter(bot)
        await modal.on_submit(inter)
        return inter
    return run(go())


@pytest.mark.parametrize("price12, hours, price_text, price", [(240, 3, "60 ゴールド", 60), (0, 3, "無料", 0),
                                                               (5, 1, "1 ゴールド", 1)])
def test_hourly_modal_confirms_price(calls, monkeypatch, price12, hours, price_text, price):
    monkeypatch.setitem(rooms.GameVCHourlyModal.on_submit.__globals__, "get_room_price",
                        lambda bot, user, room_type, duration: price12)
    inter = _hourly(" 通話 ", str(hours))
    kw = inter.response.sent[0][1]
    assert {f.name: f.value for f in kw["embed"].fields} == {"📛 通話名": "通話", "⏱ 利用時間": f"{hours}時間",
                                                             "💰 料金": price_text}
    view = kw["view"]
    assert (view.name, view.hours, view.price) == ("通話", hours, price)
