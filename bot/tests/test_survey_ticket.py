"""アンケートチケット（cogs.utility.survey_ticket）のテスト。"""
import datetime
import types

import discord
import pytest

import cogs.utility.survey_ticket as survey_ticket
import database
from helpers import JST
from tests.conftest import run
from tests.fakes import FakeBot, FakeChannel, FakeFollowup, FakeResponse, FakeRole


def _make_interaction(guild, user, channel_id=100):
    resp = FakeResponse()
    followup = FakeFollowup()
    edited_originals = []

    async def edit_original_response(**kwargs):
        edited_originals.append(kwargs)

    return types.SimpleNamespace(
        client=FakeBot(),
        guild=guild,
        guild_id=guild.id,
        channel=types.SimpleNamespace(id=channel_id),
        channel_id=channel_id,
        user=user,
        response=resp,
        followup=followup,
        edited_originals=edited_originals,
        edit_original_response=edit_original_response,
    )


def _make_user(user_id=42, name="taro", display_name="たろう", role_ids=()):
    roles = [FakeRole(r, f"role{r}") for r in role_ids]
    return types.SimpleNamespace(
        id=user_id,
        name=name,
        display_name=display_name,
        mention=f"<@{user_id}>",
        roles=roles,
        display_avatar=types.SimpleNamespace(url="https://example.com/avatar.png"),
    )


class _FakeForumChannel(discord.ForumChannel):
    def __init__(self, channel_id=999, require_tag=True):
        self.id = channel_id
        self.name = f"forum-{channel_id}"
        self.created_threads = []
        self._require_tag = require_tag
        self._tags = [types.SimpleNamespace(id=1, name="アンケート")]

    @property
    def flags(self):
        return types.SimpleNamespace(require_tag=self._require_tag)

    @property
    def available_tags(self):
        return self._tags

    async def create_thread(self, **kwargs):
        thread = FakeChannel(id=self.id + 100)
        msg = types.SimpleNamespace(id=7777)
        self.created_threads.append((kwargs, thread))
        return types.SimpleNamespace(thread=thread, message=msg)


class _FakeGuild:
    def __init__(self, guild_id=12345, channels=None, roles=None):
        self.id = guild_id
        self._channels = channels or {}
        self._roles = roles or {}

    def get_channel(self, cid):
        return self._channels.get(cid)

    async def fetch_channel(self, cid):
        return self._channels.get(cid)

    def get_role(self, rid):
        return self._roles.get(rid)


def _sample_panel(**overrides):
    panel = {
        "id": 10,
        "panel_title": "イベント参加アンケート",
        "panel_description": "回答をお願いします。",
        "button_label": "アンケートに回答する",
        "button_emoji": "📋",
        "mention_role_ids": [501],
        "target_role_ids": [],
        "staff_role_ids": [],
        "ticket_prefix": "survey",
        "panel_type": "survey_ticket",
        "forum_post_title": "",
        "forum_post_content": "",
        "output_channel_id": 888,
        "single_response_only": False,
        "survey_questions": [
            {"id": "q1", "type": "single", "title": "好きな色", "description": "", "required": True, "options": ["赤", "青"]},
            {"id": "q2", "type": "multi", "title": "参加曜日", "description": "複数可", "required": False, "options": ["土", "日"]},
            {"id": "q3", "type": "text", "title": "自由意見", "description": "", "required": False},
        ],
    }
    panel.update(overrides)
    return panel


# --- Embed formatting ---------------------------------------------------------

def test_build_survey_ticket_result_embeds_basic():
    panel = _sample_panel()
    user = _make_user(user_id=77, name="hanako", display_name="はなこ")
    submitted_at = datetime.datetime(2026, 5, 1, 14, 30, 5, tzinfo=JST)
    answers = {"q1": "赤", "q2": ["土", "日"]}

    embeds = survey_ticket.build_survey_ticket_result_embeds(
        panel, user, panel["survey_questions"], answers, submitted_at, response_id=5
    )

    assert len(embeds) == 1
    e = embeds[0]
    assert e.title == "📋 イベント参加アンケート 回答結果"
    assert "<@77>" in e.description
    assert "はなこ" in e.description
    assert "77" in e.description
    assert "2026/05/01 14:30:05 JST" in e.description
    assert "t:1777613405:F" in e.description or "<t:" in e.description
    assert e.author.name == "はなこ（@hanako）"
    assert [(f.name, f.value) for f in e.fields] == [
        ("Q1. 好きな色", "赤"),
        ("Q2. 参加曜日", "土、日"),
        ("Q3. 自由意見", "（未回答）"),
    ]
    assert e.footer.text == "イベント参加アンケート ・ #5"


def test_build_survey_ticket_result_embeds_splits_large_payload():
    panel = _sample_panel()
    user = _make_user()
    submitted_at = datetime.datetime(2026, 5, 1, 10, 0, 0, tzinfo=JST)
    questions = [{"id": f"q{i}", "type": "text", "title": f"質問{i}", "required": False} for i in range(30)]
    answers = {f"q{i}": "あ" * 900 for i in range(30)}

    embeds = survey_ticket.build_survey_ticket_result_embeds(panel, user, questions, answers, submitted_at)

    assert len(embeds) >= 2
    assert embeds[0].title == "📋 イベント参加アンケート 回答結果"
    assert embeds[1].title == "📋 イベント参加アンケート（続き）"
    assert sum(len(e.fields) for e in embeds) == 30
    assert all(len(e) <= 6000 for e in embeds)


# --- Panel button checks ------------------------------------------------------

def test_panel_button_from_custom_id_and_guards(monkeypatch):
    async def case():
        item = await survey_ticket.SurveyTicketPanelButton.from_custom_id(None, None, {"panel_id": "123"})
        assert item.panel_id == 123
        assert item.custom_id == "survey_ticket_panel:123"

        panel = _sample_panel(id=123, target_role_ids=[900], single_response_only=True)

        async def fake_get_panel(gid, cid, pid=None):
            return panel

        monkeypatch.setattr(database, "get_custom_ticket_panel", fake_get_panel)

        guild = _FakeGuild(channels={888: FakeChannel(id=888)})
        # 権限なし
        no_role_inter = _make_interaction(guild, _make_user(role_ids=[1]))
        await item.callback(no_role_inter)
        assert no_role_inter.response.sent[0][0] == "❌ このアンケートに回答する権限がありません。"

        # 質問なし
        panel_no_q = _sample_panel(id=123, survey_questions=[])
        monkeypatch.setattr(database, "get_custom_ticket_panel", lambda gid, cid, pid=None: _async(panel_no_q))
        inter_no_q = _make_interaction(guild, _make_user())
        await item.callback(inter_no_q)
        assert "質問が設定されていません" in inter_no_q.response.sent[0][0]

        # 送信先未設定
        panel_no_out = _sample_panel(id=123, output_channel_id=None)
        monkeypatch.setattr(database, "get_custom_ticket_panel", lambda gid, cid, pid=None: _async(panel_no_out))
        inter_no_out = _make_interaction(guild, _make_user())
        await item.callback(inter_no_out)
        assert "送信先チャンネルが設定されていません" in inter_no_out.response.sent[0][0]

        # 1人1回制限: 回答済みブロック
        monkeypatch.setattr(database, "get_custom_ticket_panel", fake_get_panel)
        monkeypatch.setattr(database, "has_survey_ticket_response", lambda gid, pid, uid: _async(True))
        inter_dup = _make_interaction(guild, _make_user(role_ids=[900]))
        await item.callback(inter_dup)
        assert "既に回答済みです" in inter_dup.response.sent[0][0]

        # 正常に回答画面が開く
        monkeypatch.setattr(database, "has_survey_ticket_response", lambda gid, pid, uid: _async(False))
        inter_ok = _make_interaction(guild, _make_user(role_ids=[900]))
        await item.callback(inter_ok)
        _, kwargs = inter_ok.response.sent[0]
        assert kwargs["ephemeral"] is True
        assert isinstance(kwargs["view"], survey_ticket.SurveyTicketFlowView)
        assert kwargs["embed"].title == "Q1 / 3（必須）"

    run(case())


# --- Full step-by-step flow & submission --------------------------------------

def test_flow_view_text_channel_full_flow_and_submit(monkeypatch):
    async def case():
        panel = _sample_panel()
        dest = FakeChannel(id=888)
        mention_role = types.SimpleNamespace(id=501, mention="<@&501>")
        guild = _FakeGuild(channels={888: dest}, roles={501: mention_role})
        user = _make_user(user_id=77, name="taro", display_name="たろう")

        view = survey_ticket.SurveyTicketFlowView(panel, user.id)
        view._build()
        assert view.index == 0

        # Q1: 単一選択
        select1 = next(c for c in view.children if isinstance(c, survey_ticket.SurveyTicketChoiceSelect))
        select1._refresh_state(None, {"values": ["0"]})
        inter1 = _make_interaction(guild, user)
        await select1.callback(inter1)
        assert view.answers["q1"] == "赤"
        assert view.index == 1

        # 戻る -> Q1 に戻る
        back_btn = next(c for c in view.children if isinstance(c, discord.ui.Button) and c.label == "戻る")
        await back_btn.callback(_make_interaction(guild, user))
        assert view.index == 0

        # Q1 で「次へ」を押す -> Q2 へ
        next_btn = next(c for c in view.children if isinstance(c, discord.ui.Button) and c.label == "次へ")
        await next_btn.callback(_make_interaction(guild, user))
        assert view.index == 1

        # Q2: 複数選択
        select2 = next(c for c in view.children if isinstance(c, survey_ticket.SurveyTicketChoiceSelect))
        select2._refresh_state(None, {"values": ["0", "1"]})
        await select2.callback(_make_interaction(guild, user))
        assert view.answers["q2"] == ["土", "日"]
        assert view.index == 2

        # Q3: 自由記述モーダル
        text_btn = next(c for c in view.children if isinstance(c, discord.ui.Button) and c.label == "回答を入力")
        modal_inter = _make_interaction(guild, user)
        await text_btn.callback(modal_inter)
        (modal,) = modal_inter.response.modals
        assert isinstance(modal, survey_ticket.SurveyTicketTextModal)
        modal.input._value = "楽しかったです！"
        await modal.on_submit(_make_interaction(guild, user))
        assert view.answers["q3"] == "楽しかったです！"
        assert view.index == 3

        # 確認画面の送信ボタン
        saved_calls = []
        updated_calls = []

        async def fake_create(gid, pid, uid, uname, dname, ans, snap, single_response_only=False):
            saved_calls.append((gid, pid, uid, uname, dname, ans, snap, single_response_only))
            return 99

        async def fake_update(gid, rid, ch_id, msg_id):
            updated_calls.append((gid, rid, ch_id, msg_id))

        monkeypatch.setattr(database, "get_custom_ticket_panel", lambda gid, cid, pid=None: _async(panel))
        monkeypatch.setattr(database, "create_survey_ticket_response", fake_create)
        monkeypatch.setattr(database, "update_survey_ticket_response_message", fake_update)

        submit_btn = next(c for c in view.children if isinstance(c, discord.ui.Button) and c.label == "送信する")
        submit_inter = _make_interaction(guild, user)
        await submit_btn.callback(submit_inter)

        assert len(saved_calls) == 1
        assert saved_calls[0][5] == {"q1": "赤", "q2": ["土", "日"], "q3": "楽しかったです！"}
        assert len(dest.sent) == 1
        content, kwargs = dest.sent[0]
        assert content == "<@&501>"
        assert kwargs["embed"].title == "📋 イベント参加アンケート 回答結果"
        assert "たろう" in kwargs["embed"].description
        assert len(updated_calls) == 1
        assert updated_calls[0] == (guild.id, 99, 888, 1)
        assert "✅ アンケートの回答を送信しました" in submit_inter.edited_originals[0]["content"]

    run(case())


def test_flow_view_forum_channel_and_skip_optional(monkeypatch):
    async def case():
        panel = _sample_panel(output_channel_id=999, mention_role_ids=[])
        forum = _FakeForumChannel(channel_id=999, require_tag=True)
        guild = _FakeGuild(channels={999: forum})
        user = _make_user(user_id=55, name="jiro", display_name="じろう")

        view = survey_ticket.SurveyTicketFlowView(panel, user.id)
        view._build()

        # Q1 選択
        select1 = next(c for c in view.children if isinstance(c, survey_ticket.SurveyTicketChoiceSelect))
        select1._refresh_state(None, {"values": ["1"]})
        await select1.callback(_make_interaction(guild, user))

        # Q2 スキップ (任意)
        skip2 = next(c for c in view.children if isinstance(c, discord.ui.Button) and c.label == "スキップ")
        await skip2.callback(_make_interaction(guild, user))

        # Q3 スキップ (任意)
        skip3 = next(c for c in view.children if isinstance(c, discord.ui.Button) and c.label == "スキップ")
        await skip3.callback(_make_interaction(guild, user))
        assert view.index == 3

        updated_calls = []
        monkeypatch.setattr(database, "get_custom_ticket_panel", lambda gid, cid, pid=None: _async(panel))
        monkeypatch.setattr(database, "create_survey_ticket_response", lambda *a, **k: _async(101))
        monkeypatch.setattr(
            database,
            "update_survey_ticket_response_message",
            lambda gid, rid, ch_id, msg_id: _record_async(updated_calls, (gid, rid, ch_id, msg_id)),
        )

        submit_btn = next(c for c in view.children if isinstance(c, discord.ui.Button) and c.label == "送信する")
        submit_inter = _make_interaction(guild, user)
        await submit_btn.callback(submit_inter)

        assert len(forum.created_threads) == 1
        thread_kwargs, _ = forum.created_threads[0]
        assert thread_kwargs["name"].startswith("【イベント参加アンケート】じろう（")
        assert len(thread_kwargs["applied_tags"]) == 1
        assert updated_calls == [(guild.id, 101, 1099, 7777)]

    run(case())


def test_flow_view_single_response_race_and_send_rollback(monkeypatch):
    async def case():
        panel = _sample_panel(single_response_only=True)
        dest = FakeChannel(id=888)
        guild = _FakeGuild(channels={888: dest})
        user = _make_user()

        # 1) DB競合で create_survey_ticket_response が None を返した場合は Discord に送信しない
        view = survey_ticket.SurveyTicketFlowView(panel, user.id)
        view.answers = {"q1": "赤"}
        view.index = 3
        view._build()

        monkeypatch.setattr(database, "get_custom_ticket_panel", lambda gid, cid, pid=None: _async(panel))
        monkeypatch.setattr(database, "create_survey_ticket_response", lambda *a, **k: _async(None))

        submit_btn = next(c for c in view.children if isinstance(c, discord.ui.Button) and c.label == "送信する")
        dup_inter = _make_interaction(guild, user)
        await submit_btn.callback(dup_inter)
        assert dest.sent == []
        assert "既に回答済みです" in dup_inter.edited_originals[0]["content"]

        # 2) send が Forbidden で失敗したら create したレコードを削除（ロールバック）する
        class _ForbiddenChannel(FakeChannel):
            mention = "<#888>"

            async def send(self, content=None, **kwargs):
                raise discord.Forbidden(types.SimpleNamespace(status=403, reason="Forbidden"), "Missing Permissions")

        guild2 = _FakeGuild(channels={888: _ForbiddenChannel(id=888)})
        deleted_calls = []
        view2 = survey_ticket.SurveyTicketFlowView(panel, user.id)
        view2.answers = {"q1": "赤"}
        view2.index = 3
        view2._build()

        monkeypatch.setattr(database, "create_survey_ticket_response", lambda *a, **k: _async(555))
        monkeypatch.setattr(
            database,
            "delete_survey_ticket_response",
            lambda gid, rid: _record_async(deleted_calls, (gid, rid)),
        )

        submit_btn2 = next(c for c in view2.children if isinstance(c, discord.ui.Button) and c.label == "送信する")
        err_inter = _make_interaction(guild2, user)
        await submit_btn2.callback(err_inter)
        assert deleted_calls == [(guild2.id, 555)]
        assert "送信する権限がBotにありません" in err_inter.edited_originals[0]["content"]
        assert err_inter.edited_originals[0]["view"] is view2

    run(case())


def test_create_survey_ticket_response_advisory_lock_and_duplicate(monkeypatch):
    class _FakeTx:
        async def __aenter__(self):
            return self

        async def __aexit__(self, *exc):
            return False

    class _FakeConn:
        def __init__(self, already_exists: bool):
            self.already_exists = already_exists
            self.executed = []
            self.fetchvals = []

        def transaction(self):
            return _FakeTx()

        async def execute(self, sql, *args):
            self.executed.append((sql, args))

        async def fetchval(self, sql, *args):
            self.fetchvals.append((sql, args))
            if "SELECT 1 FROM survey_ticket_responses" in sql:
                return 1 if self.already_exists else None
            if "INSERT INTO survey_ticket_responses" in sql:
                return 123
            return None

    class _FakePool:
        def __init__(self, conn):
            self.conn = conn

        def acquire(self):
            pool = self

            class _AcquireCtx:
                async def __aenter__(self):
                    return pool.conn

                async def __aexit__(self, *exc):
                    return False

            return _AcquireCtx()

    async def case():
        import database.panels as panels_mod

        # 1) 既に回答が存在する場合は None を返し、INSERT しない
        conn_dup = _FakeConn(already_exists=True)
        pool_dup = _FakePool(conn_dup)
        panels_mod._ticket_schema_ready.add(id(pool_dup))
        monkeypatch.setattr(panels_mod, "get_pool", lambda gid=None: _async(pool_dup))

        res_dup = await database.create_survey_ticket_response(
            guild_id=12345,
            panel_id=10,
            user_id=77,
            user_name="taro",
            user_display_name="たろう",
            answers={"q1": "赤"},
            questions_snapshot=[{"id": "q1", "title": "好きな色", "type": "single"}],
            single_response_only=True,
        )
        assert res_dup is None
        assert conn_dup.executed == [
            ("SELECT pg_advisory_xact_lock(hashtext($1))", ("survey_ticket:10:77",))
        ]
        assert isinstance(conn_dup.executed[0][1][0], str)
        assert len(conn_dup.fetchvals) == 1

        # 2) 未回答の場合はロック取得後に INSERT して新しい ID を返す
        conn_new = _FakeConn(already_exists=False)
        pool_new = _FakePool(conn_new)
        panels_mod._ticket_schema_ready.add(id(pool_new))
        monkeypatch.setattr(panels_mod, "get_pool", lambda gid=None: _async(pool_new))

        res_new = await database.create_survey_ticket_response(
            guild_id=12345,
            panel_id=10,
            user_id=77,
            user_name="taro",
            user_display_name="たろう",
            answers={"q1": "赤"},
            questions_snapshot=[{"id": "q1", "title": "好きな色", "type": "single"}],
            single_response_only=True,
        )
        assert res_new == 123
        assert conn_new.executed == [
            ("SELECT pg_advisory_xact_lock(hashtext($1))", ("survey_ticket:10:77",))
        ]
        assert isinstance(conn_new.executed[0][1][0], str)
        assert len(conn_new.fetchvals) == 2
        assert "INSERT INTO survey_ticket_responses" in conn_new.fetchvals[1][0]

    run(case())


async def _async(val):
    return val


async def _record_async(lst, item):
    lst.append(item)
