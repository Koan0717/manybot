"""スタンプチケット（cogs.utility.requests）の初回無料・支払いロジックのテスト。"""
import types

import discord

import cogs.utility.requests as req
import database
from tests.conftest import run
from tests.fakes import FakeBot, FakeChannel, FakeFollowup, FakeResponse, FakeRole


class _FakeMember:
    def __init__(self, user_id=10, name="staff", display_name="製作者A", role_ids=()):
        self.id = user_id
        self.name = name
        self.display_name = display_name
        self.mention = f"<@{user_id}>"
        self.roles = [FakeRole(r, f"role{r}") for r in role_ids]

    def __hash__(self):
        return hash(self.id)

    def __eq__(self, other):
        return isinstance(other, _FakeMember) and self.id == other.id


def _make_member(user_id=10, name="staff", display_name="製作者A", role_ids=()):
    return _FakeMember(user_id=user_id, name=name, display_name=display_name, role_ids=role_ids)


def _make_guild(guild_id=100, members=(), roles=(), created_channel=None, create_error=None):
    role_map = {r.id: r for r in roles}
    member_map = {m.id: m for m in members}
    created = []

    async def create_text_channel(**kwargs):
        if create_error is not None:
            raise create_error
        ch = created_channel or FakeChannel(id=900)
        ch.mention = f"<#{ch.id}>"
        created.append((kwargs, ch))
        return ch

    async def fetch_member(uid):
        return member_map.get(uid)

    return types.SimpleNamespace(
        id=guild_id,
        default_role=FakeRole(0, "@everyone"),
        roles=list(roles),
        members=list(members),
        channels=[],
        created=created,
        get_role=lambda rid: role_map.get(rid),
        get_member=lambda uid: member_map.get(uid),
        fetch_member=fetch_member,
        create_text_channel=create_text_channel,
    )


def _make_interaction(bot, guild, user, channel_id=50, data=None):
    return types.SimpleNamespace(
        client=bot,
        guild=guild,
        guild_id=guild.id,
        channel=types.SimpleNamespace(id=channel_id, category=None),
        user=user,
        data=data or {},
        response=FakeResponse(),
        followup=FakeFollowup(),
    )


def _sample_panel(**overrides):
    panel = {
        "id": 7,
        "panel_type": "stamp",
        "stamp_payment_enabled": True,
        "stamp_first_free_enabled": True,
        "stamp_price_mode": "uniform",
        "stamp_default_price": 500,
        "stamp_staff_prices": {},
    }
    panel.update(overrides)
    return panel


# --- resolve_stamp_effective_price --------------------------------------------

def test_resolve_stamp_effective_price_patterns():
    panel_on = _sample_panel(stamp_first_free_enabled=True, stamp_default_price=500)
    assert req.resolve_stamp_effective_price(panel_on, 10, is_first_free_eligible=True) == (0, 500, True)
    assert req.resolve_stamp_effective_price(panel_on, 10, is_first_free_eligible=False) == (500, 500, False)

    panel_off = _sample_panel(stamp_first_free_enabled=False, stamp_default_price=500)
    assert req.resolve_stamp_effective_price(panel_off, 10, is_first_free_eligible=True) == (500, 500, False)

    panel_per_staff = _sample_panel(
        stamp_first_free_enabled=True,
        stamp_price_mode="per_staff",
        stamp_default_price=500,
        stamp_staff_prices={"10": 1200, "20": 0},
    )
    assert req.resolve_stamp_effective_price(panel_per_staff, 10, is_first_free_eligible=True) == (0, 1200, True)
    assert req.resolve_stamp_effective_price(panel_per_staff, 10, is_first_free_eligible=False) == (1200, 1200, False)
    assert req.resolve_stamp_effective_price(panel_per_staff, 20, is_first_free_eligible=True) == (0, 0, False)
    assert req.resolve_stamp_effective_price(panel_per_staff, 30, is_first_free_eligible=True) == (0, 500, True)


# --- EmblemRequestPanelView & EmblemSelectView --------------------------------

def test_request_button_defers_and_shows_first_free_labels(monkeypatch):
    staff_paid = _make_member(10, name="paid_staff", display_name="有料担当者", role_ids=(300,))
    staff_free = _make_member(20, name="free_staff", display_name="無料担当者", role_ids=(300,))
    role = FakeRole(300, "製作者")
    role.members = [staff_paid, staff_free]
    guild = _make_guild(100, members=[staff_paid, staff_free], roles=[role])
    bot = FakeBot({100: {"CURRENCY_NAME": "コイン", "EMBLEM_MASTER_ROLE_IDS": [300]}})
    user = _make_member(999, name="buyer", display_name="依頼者")
    panel = _sample_panel(
        stamp_price_mode="per_staff",
        stamp_default_price=500,
        stamp_staff_prices={"20": 0},
    )

    events = []

    class TrackingResponse(FakeResponse):
        async def defer(self, **kwargs):
            events.append(("defer", kwargs))
            await super().defer(**kwargs)

    async def fake_get_panel(guild_id, channel_id):
        events.append(("get_panel", guild_id, channel_id))
        return panel

    async def fake_has_used(guild_id, user_id):
        events.append(("has_used", guild_id, user_id))
        return False

    monkeypatch.setattr(database, "get_stamp_ticket_panel", fake_get_panel)
    monkeypatch.setattr(database, "has_used_stamp_ticket", fake_has_used)

    inter = _make_interaction(bot, guild, user)
    inter.response = TrackingResponse()

    view = req.EmblemRequestPanelView()
    run(view.request_button.callback(inter))

    assert events[0] == ("defer", {"ephemeral": True})
    assert events[1] == ("get_panel", 100, 50)
    assert events[2] == ("has_used", 100, 999)
    assert len(inter.followup.sent) == 1
    sent_text, sent_kwargs = inter.followup.sent[0]
    assert sent_text == "担当者を選択してください："
    assert sent_kwargs["ephemeral"] is True

    select_view = sent_kwargs["view"]
    descs = {opt.value: opt.description for opt in select_view.master_select.options}
    assert descs["10"] == "料金: 初回無料（通常 500コイン） | @paid_staff"
    assert descs["20"] == "料金: 無料 | @free_staff"


def test_request_button_shows_normal_price_for_used_user(monkeypatch):
    staff = _make_member(10, name="paid_staff", display_name="有料担当者", role_ids=(300,))
    role = FakeRole(300, "製作者")
    role.members = [staff]
    guild = _make_guild(100, members=[staff], roles=[role])
    bot = FakeBot({100: {"CURRENCY_NAME": "コイン", "EMBLEM_MASTER_ROLE_IDS": [300]}})
    user = _make_member(999, name="buyer", display_name="依頼者")

    async def fake_get_panel(guild_id, channel_id):
        return _sample_panel()

    async def fake_has_used(guild_id, user_id):
        return True

    monkeypatch.setattr(database, "get_stamp_ticket_panel", fake_get_panel)
    monkeypatch.setattr(database, "has_used_stamp_ticket", fake_has_used)

    inter = _make_interaction(bot, guild, user)
    run(req.EmblemRequestPanelView().request_button.callback(inter))

    select_view = inter.followup.sent[0][1]["view"]
    assert select_view.master_select.options[0].description == "料金: 500コイン | @paid_staff"


def test_select_callback_and_confirm_zero_balance_first_free(monkeypatch):
    staff = _make_member(10, name="paid_staff", display_name="有料担当者", role_ids=(300,))
    role = FakeRole(300, "製作者")
    role.members = [staff]
    guild = _make_guild(100, members=[staff], roles=[role])
    bot = FakeBot({100: {"CURRENCY_NAME": "コイン", "EMBLEM_MASTER_ROLE_IDS": [300]}})
    user = _make_member(999, name="buyer", display_name="依頼者")

    select_view = req.EmblemSelectView(bot, guild, panel=_sample_panel(), is_first_free_eligible=True)
    sel_inter = _make_interaction(bot, guild, user, data={"values": ["10"]})
    run(select_view._select_callback(sel_inter))

    assert len(sel_inter.response.edited) == 1
    msg = sel_inter.response.edited[0]["content"]
    assert "初回無料" in msg
    assert "通常 500コイン → **無料**" in msg
    confirm_view = sel_inter.response.edited[0]["view"]
    assert confirm_view.first_free_applied is True
    assert confirm_view.price == 0
    assert confirm_view.original_price == 500
    assert confirm_view.panel_id == 7

    balance_called = False

    async def fake_get_balance(guild_id, user_id):
        nonlocal balance_called
        balance_called = True
        return 0

    monkeypatch.setattr(database, "get_balance", fake_get_balance)

    confirm_inter = _make_interaction(bot, guild, user)
    run(confirm_view.confirm_button.callback(confirm_inter))

    assert balance_called is False
    assert len(confirm_inter.response.modals) == 1
    modal = confirm_inter.response.modals[0]
    assert isinstance(modal, req.EmblemRequestModal)
    assert modal.price == 0
    assert modal.original_price == 500
    assert modal.first_free_applied is True
    assert modal.panel_id == 7


def test_confirm_cancel_does_not_record_usage(monkeypatch):
    staff = _make_member(10, name="paid_staff", display_name="有料担当者")
    user = _make_member(999, name="buyer", display_name="依頼者")
    guild = _make_guild(100, members=[staff, user])
    bot = FakeBot()

    called = []

    async def fail_if_called(*args, **kwargs):
        called.append((args, kwargs))
        return 1

    monkeypatch.setattr(database, "claim_stamp_ticket_first_free", fail_if_called)
    monkeypatch.setattr(database, "record_stamp_ticket_usage", fail_if_called)

    confirm_view = req.EmblemConfirmView(
        target_member=staff,
        price=0,
        currency_name="コイン",
        requester_id=999,
        original_price=500,
        first_free_applied=True,
        panel_id=7,
    )
    cancel_inter = _make_interaction(bot, guild, user)
    run(confirm_view.cancel_button.callback(cancel_inter))

    assert called == []
    assert "キャンセルしました" in cancel_inter.response.edited[0]["content"]


# --- EmblemRequestModal.on_submit ---------------------------------------------

def _make_modal(target_member, **kwargs):
    modal = req.EmblemRequestModal(target_member, **kwargs)
    modal.details._value = "了解スタンプをお願いします"
    return modal


def test_modal_submit_first_free_success(monkeypatch):
    staff = _make_member(10, display_name="有料担当者")
    user = _make_member(999, display_name="依頼者")
    ticket_ch = FakeChannel(id=777)
    guild = _make_guild(100, members=[staff, user], created_channel=ticket_ch)
    bot = FakeBot()
    bot.user = _make_member(1, display_name="ManyBot")

    calls = []

    async def fake_transfer(*args, **kwargs):
        calls.append(("transfer", args, kwargs))
        return True

    async def fake_claim(guild_id, user_id, panel_id=None, staff_user_id=None):
        calls.append(("claim", guild_id, user_id, panel_id, staff_user_id))
        return 55

    async def fake_update_channel(guild_id, usage_id, channel_id):
        calls.append(("update_channel", guild_id, usage_id, channel_id))

    async def fake_record(*args, **kwargs):
        calls.append(("record", args, kwargs))
        return 1

    monkeypatch.setattr(database, "transfer_balance", fake_transfer)
    monkeypatch.setattr(database, "claim_stamp_ticket_first_free", fake_claim)
    monkeypatch.setattr(database, "update_stamp_ticket_usage_channel", fake_update_channel)
    monkeypatch.setattr(database, "record_stamp_ticket_usage", fake_record)

    inter = _make_interaction(bot, guild, user)
    modal = _make_modal(
        staff,
        price=0,
        currency_name="コイン",
        payment_enabled=True,
        original_price=500,
        first_free_applied=True,
        panel_id=7,
    )
    run(modal.on_submit(inter))

    assert not any(c[0] == "transfer" for c in calls)
    assert not any(c[0] == "record" for c in calls)
    assert ("claim", 100, 999, 7, 10) in calls
    assert ("update_channel", 100, 55, 777) in calls
    embed = ticket_ch.sent[0][1]["embed"]
    assert "無料（初回無料 / 通常 500 コイン）" in embed.description
    assert "初回無料適用" in inter.followup.sent[0][0]


def test_modal_submit_concurrent_claim_denied(monkeypatch):
    staff = _make_member(10, display_name="有料担当者")
    user = _make_member(999, display_name="依頼者")
    guild = _make_guild(100, members=[staff, user])
    bot = FakeBot()

    transfer_called = False

    async def fake_transfer(*args, **kwargs):
        nonlocal transfer_called
        transfer_called = True
        return True

    async def fake_claim(*args, **kwargs):
        return None

    monkeypatch.setattr(database, "transfer_balance", fake_transfer)
    monkeypatch.setattr(database, "claim_stamp_ticket_first_free", fake_claim)

    inter = _make_interaction(bot, guild, user)
    modal = _make_modal(
        staff,
        price=0,
        currency_name="コイン",
        payment_enabled=True,
        original_price=500,
        first_free_applied=True,
        panel_id=7,
    )
    run(modal.on_submit(inter))

    assert transfer_called is False
    assert guild.created == []
    assert "すでに使用済み" in inter.followup.sent[0][0]


def test_modal_submit_channel_forbidden_rolls_back_first_free(monkeypatch):
    staff = _make_member(10, display_name="有料担当者")
    user = _make_member(999, display_name="依頼者")
    fake_resp = types.SimpleNamespace(status=403, reason="Forbidden")
    guild = _make_guild(100, members=[staff, user], create_error=discord.Forbidden(fake_resp, "no perms"))
    bot = FakeBot()

    deleted = []

    async def fake_claim(*args, **kwargs):
        return 88

    async def fake_delete(guild_id, usage_id):
        deleted.append((guild_id, usage_id))

    monkeypatch.setattr(database, "claim_stamp_ticket_first_free", fake_claim)
    monkeypatch.setattr(database, "delete_stamp_ticket_usage", fake_delete)

    inter = _make_interaction(bot, guild, user)
    modal = _make_modal(
        staff,
        price=0,
        currency_name="コイン",
        payment_enabled=True,
        original_price=500,
        first_free_applied=True,
        panel_id=7,
    )
    run(modal.on_submit(inter))

    assert deleted == [(100, 88)]
    assert "チャンネル作成権限" in inter.followup.sent[0][0]


def test_modal_submit_paid_records_usage(monkeypatch):
    staff = _make_member(10, display_name="有料担当者")
    user = _make_member(999, display_name="依頼者")
    ticket_ch = FakeChannel(id=778)
    guild = _make_guild(100, members=[staff, user], created_channel=ticket_ch)
    bot = FakeBot()
    bot.user = _make_member(1, display_name="ManyBot")

    transferred = []
    recorded = []

    async def fake_transfer(guild_id, sender_id, receiver_id, amount, source="pay"):
        transferred.append((guild_id, sender_id, receiver_id, amount, source))
        return True

    async def fake_record(guild_id, user_id, panel_id=None, staff_user_id=None, price_paid=0, used_first_free=False, channel_id=None):
        recorded.append((guild_id, user_id, panel_id, staff_user_id, price_paid, used_first_free, channel_id))
        return 9

    monkeypatch.setattr(database, "transfer_balance", fake_transfer)
    monkeypatch.setattr(database, "record_stamp_ticket_usage", fake_record)

    inter = _make_interaction(bot, guild, user)
    modal = _make_modal(
        staff,
        price=500,
        currency_name="コイン",
        payment_enabled=True,
        original_price=500,
        first_free_applied=False,
        panel_id=7,
    )
    run(modal.on_submit(inter))

    assert transferred == [(100, 999, 1, 500, "stamp_ticket")]
    assert recorded == [(100, 999, 7, 10, 500, False, 778)]


def test_modal_submit_payment_off_records_zero_usage(monkeypatch):
    staff = _make_member(10, display_name="担当者")
    user = _make_member(999, display_name="依頼者")
    ticket_ch = FakeChannel(id=779)
    guild = _make_guild(100, members=[staff, user], created_channel=ticket_ch)
    bot = FakeBot()

    transfer_called = False
    recorded = []

    async def fake_transfer(*args, **kwargs):
        nonlocal transfer_called
        transfer_called = True
        return True

    async def fake_record(guild_id, user_id, panel_id=None, staff_user_id=None, price_paid=0, used_first_free=False, channel_id=None):
        recorded.append((guild_id, user_id, panel_id, staff_user_id, price_paid, used_first_free, channel_id))
        return 10

    monkeypatch.setattr(database, "transfer_balance", fake_transfer)
    monkeypatch.setattr(database, "record_stamp_ticket_usage", fake_record)

    inter = _make_interaction(bot, guild, user)
    modal = _make_modal(staff, payment_enabled=False, panel_id=7)
    run(modal.on_submit(inter))

    assert transfer_called is False
    assert recorded == [(100, 999, 7, 10, 0, False, 779)]


# --- Item-based pricing & selection flow --------------------------------------

def test_resolve_stamp_item_price_and_first_free():
    panel_uniform = _sample_panel(
        stamp_price_mode="uniform",
        stamp_default_price=300,
        stamp_first_free_enabled=True,
        stamp_price_items=[
            {"id": "stamp", "name": "スタンプ", "price": 500, "first_free_eligible": True},
            {"id": "poster", "name": "ポスター", "price": 1000, "first_free_eligible": False},
        ],
        stamp_staff_item_prices={"10": {"poster": 1500}},
    )
    assert req.resolve_stamp_price(panel_uniform, 10, item_id="poster") == 1000
    assert req.resolve_stamp_effective_price(panel_uniform, 10, True, item_id="stamp") == (0, 500, True)
    assert req.resolve_stamp_effective_price(panel_uniform, 10, True, item_id="poster") == (1000, 1000, False)

    panel_per_staff = _sample_panel(
        stamp_price_mode="per_staff",
        stamp_default_price=300,
        stamp_first_free_enabled=True,
        stamp_price_items=[
            {"id": "stamp", "name": "スタンプ", "price": 500, "first_free_eligible": True},
            {"id": "poster", "name": "ポスター", "price": 1000, "first_free_eligible": False},
        ],
        stamp_staff_item_prices={"10": {"stamp": 700, "poster": 0}, "20": {"poster": 1500}},
    )
    assert req.resolve_stamp_price(panel_per_staff, 10, item_id="stamp") == 700
    assert req.resolve_stamp_price(panel_per_staff, 10, item_id="poster") == 0
    assert req.resolve_stamp_price(panel_per_staff, 20, item_id="poster") == 1500
    assert req.resolve_stamp_price(panel_per_staff, 30, item_id="poster") == 1000
    assert req.resolve_stamp_effective_price(panel_per_staff, 10, True, item_id="stamp") == (0, 700, True)
    assert req.resolve_stamp_effective_price(panel_per_staff, 20, True, item_id="poster") == (1500, 1500, False)
    assert req.resolve_stamp_effective_price(panel_per_staff, 10, True, item_id="poster") == (0, 0, False)


def test_item_select_flow_back_button_confirm_embed_and_db_record(monkeypatch):
    staff_a = _make_member(10, name="staff_a", display_name="絵師A", role_ids=(300,))
    staff_b = _make_member(20, name="staff_b", display_name="絵師B", role_ids=(300,))
    role = FakeRole(300, "製作者")
    role.members = [staff_a, staff_b]
    ticket_ch = FakeChannel(id=888)
    guild = _make_guild(100, members=[staff_a, staff_b], roles=[role], created_channel=ticket_ch)
    bot = FakeBot({100: {"CURRENCY_NAME": "コイン", "EMBLEM_MASTER_ROLE_IDS": [300]}})
    bot.user = _make_member(1, display_name="ManyBot")
    user = _make_member(999, name="buyer", display_name="依頼者")

    panel = _sample_panel(
        stamp_price_mode="per_staff",
        stamp_first_free_enabled=True,
        stamp_price_items=[
            {"id": "stamp", "name": "スタンプ", "price": 500, "first_free_eligible": True},
            {"id": "poster", "name": "ポスター", "price": 1000, "first_free_eligible": False},
        ],
        stamp_staff_item_prices={"10": {"poster": 1500}},
    )

    async def fake_get_panel(guild_id, channel_id):
        return panel

    async def fake_has_used(guild_id, user_id):
        return False

    transferred = []
    recorded = []

    async def fake_transfer(guild_id, sender_id, receiver_id, amount, source="pay"):
        transferred.append((guild_id, sender_id, receiver_id, amount, source))
        return True

    async def fake_get_balance(guild_id, user_id):
        return 5000

    async def fake_record(
        guild_id,
        user_id,
        panel_id=None,
        staff_user_id=None,
        price_paid=0,
        used_first_free=False,
        channel_id=None,
        item_id=None,
        item_name=None,
    ):
        recorded.append((guild_id, user_id, panel_id, staff_user_id, price_paid, used_first_free, channel_id, item_id, item_name))
        return 42

    monkeypatch.setattr(database, "get_stamp_ticket_panel", fake_get_panel)
    monkeypatch.setattr(database, "has_used_stamp_ticket", fake_has_used)
    monkeypatch.setattr(database, "transfer_balance", fake_transfer)
    monkeypatch.setattr(database, "get_balance", fake_get_balance)
    monkeypatch.setattr(database, "record_stamp_ticket_usage", fake_record)

    # 1. パネルボタン押下 -> 項目選択ビュー
    inter = _make_interaction(bot, guild, user)
    run(req.EmblemRequestPanelView().request_button.callback(inter))
    sent_text, sent_kwargs = inter.followup.sent[0]
    assert sent_text == "依頼する種類（項目）を選択してください："
    item_view = sent_kwargs["view"]
    assert isinstance(item_view, req.EmblemItemSelectView)
    item_descs = {opt.value: opt.description for opt in item_view.item_select.options}
    assert "初回無料（通常 500コイン）" in item_descs["stamp"]
    assert "基本 1,000コイン（担当者により異なる）（初回無料対象外）" == item_descs["poster"]

    # 2. ポスターを選択 -> 担当者選択ビュー（戻るボタン付き）
    item_inter = _make_interaction(bot, guild, user, data={"values": ["poster"]})
    run(item_view._select_callback(item_inter))
    assert "種類: **ポスター**" in item_inter.response.edited[0]["content"]
    select_view = item_inter.response.edited[0]["view"]
    assert isinstance(select_view, req.EmblemSelectView)
    assert hasattr(select_view, "back_button")
    staff_descs = {opt.value: opt.description for opt in select_view.master_select.options}
    assert staff_descs["10"] == "料金: 1,500コイン | @staff_a"
    assert staff_descs["20"] == "料金: 1,000コイン | @staff_b"

    # 3. 戻るボタンで項目選択ビューに戻れる
    back_inter = _make_interaction(bot, guild, user)
    run(select_view.back_button.callback(back_inter))
    assert isinstance(back_inter.response.edited[0]["view"], req.EmblemItemSelectView)

    # 4. 絵師Aを選択 -> 確認画面に種類名と初回無料対象外の注記
    sel_inter = _make_interaction(bot, guild, user, data={"values": ["10"]})
    run(select_view._select_callback(sel_inter))
    confirm_msg = sel_inter.response.edited[0]["content"]
    assert "種類: **ポスター**" in confirm_msg
    assert "1,500コイン" in confirm_msg
    assert "※ この項目は初回無料の対象外です。" in confirm_msg
    confirm_view = sel_inter.response.edited[0]["view"]
    assert confirm_view.item_id == "poster"
    assert confirm_view.item_name == "ポスター"

    # 5. 確定 -> モーダル -> 送信 -> Embed & DB 記録確認
    confirm_inter = _make_interaction(bot, guild, user)
    run(confirm_view.confirm_button.callback(confirm_inter))
    modal = confirm_inter.response.modals[0]
    assert modal.title == "ポスターの制作依頼"
    modal.details._value = "イベントポスターをお願いします"
    submit_inter = _make_interaction(bot, guild, user)
    run(modal.on_submit(submit_inter))

    assert transferred == [(100, 999, 1, 1500, "stamp_ticket")]
    assert recorded == [(100, 999, 7, 10, 1500, False, 888, "poster", "ポスター")]
    embed = ticket_ch.sent[0][1]["embed"]
    assert embed.title == "🎨 ポスター制作依頼チケット"
    assert "**依頼種類:** ポスター" in embed.description


def test_panel_parsers_in_database_panels():
    from database import panels as db_panels

    items = db_panels._parse_stamp_price_items(
        '[{"id":"poster","name":" ポスター ","price":"1000.9"},{"id":"bad id!","name":"ヘッダー","price":-5,"first_free_eligible":false},{"name":" "}]'
    )
    assert items == [
        {"id": "poster", "name": "ポスター", "price": 1000, "first_free_eligible": True},
        {"id": "item_2", "name": "ヘッダー", "price": 0, "first_free_eligible": False},
    ]

    staff_item_prices = db_panels._parse_stamp_staff_item_prices(
        '{"10":{"poster":1500,"header":0,"bad id!":200,"neg":-1},"abc":{"poster":500}}'
    )
    assert staff_item_prices == {
        "10": {"poster": 1500, "header": 0},
    }
