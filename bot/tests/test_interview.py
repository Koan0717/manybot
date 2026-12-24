"""入界手続き（cogs.interview）のテスト。分割の前後で同じ結果になることを確かめる。

名前・よみかたの判定、被りの確認、ロールの事前確認、入界手続きの本体（名前変更・ロール付け替え・初期発行・記録）、
自己申告パネル（入力画面）と面接官コマンドの応答を確かめる。
モジュール内の関数が参照する名前は fn.__globals__ で差し替える（分割後もその関数が置かれたモジュールに効く）。
"""
import datetime
import types

import discord
import pytest

from cogs import interview
from tests.conftest import run
from tests.fakes import FakeBot, FakeChannel, FakeFollowup, FakeResponse
from tests.surface import assert_same_as_snapshot, names_imported_from

GID = 424242


# ---------------------------------------------------------------- 偽物

class Role:
    def __init__(self, id, name, position):
        self.id, self.name, self.position = id, name, position
        self.mention = f"<@&{id}>"

    def __ge__(self, other):
        return self.position >= other.position

    def __repr__(self):
        return f"Role({self.name})"


class Member:
    def __init__(self, id, name="name", nick=None, display_name=None, global_name=None, roles=(), bot=False):
        self.id, self.name, self.nick, self.global_name, self.bot = id, name, nick, global_name, bot
        self.display_name = display_name or nick or global_name or name
        self.mention = f"<@{id}>"
        self.roles = list(roles)
        self.display_avatar = types.SimpleNamespace(url=f"https://cdn/{id}.png")
        self.voice = None
        self.calls = []
        self.fail = {}

    async def edit(self, **kw):
        self.calls.append(("edit", kw))
        if "edit" in self.fail:
            raise self.fail["edit"]
        self.nick = kw.get("nick", self.nick)

    async def add_roles(self, *roles, reason=None):
        self.calls.append(("add_roles", [r.name for r in roles], reason))
        if "add_roles" in self.fail:
            raise self.fail["add_roles"]
        self.roles += [r for r in roles if r not in self.roles]

    async def remove_roles(self, *roles, reason=None):
        self.calls.append(("remove_roles", [r.name for r in roles], reason))
        if "remove_roles" in self.fail:
            raise self.fail["remove_roles"]
        self.roles = [r for r in self.roles if r not in roles]


class Guild:
    def __init__(self, id=GID, members=(), manage_roles=True, top_position=50, channels=None):
        self.id = id
        self.members = list(members)
        self.me = types.SimpleNamespace(
            guild_permissions=types.SimpleNamespace(manage_roles=manage_roles),
            top_role=Role(999, "Bot", top_position))
        self.channels = channels or {}

    def get_member(self, uid):
        return next((m for m in self.members if m.id == uid), None)

    def get_channel(self, cid):
        return self.channels.get(cid)

    get_channel_or_thread = get_channel

    async def fetch_member(self, uid):
        raise _http_exc(discord.NotFound)

    async def fetch_channel(self, cid):
        raise _http_exc(discord.NotFound)


def _http_exc(cls=discord.HTTPException, text="nope"):
    resp = types.SimpleNamespace(status=403 if cls is discord.Forbidden else 404 if cls is discord.NotFound else 500,
                                 reason="x")
    return cls(resp, text)


def _globals(monkeypatch, fn, **values):
    for k, v in values.items():
        monkeypatch.setitem(fn.__globals__, k, v)


NEW = Role(1, "住民", 10)
PENDING = Role(2, "入界待機", 5)
GUEST = Role(3, "ゲスト", 4)


# ---------------------------------------------------------------- 形

def test_names_and_signatures_are_unchanged():
    assert_same_as_snapshot("cogs.interview")


def test_names_imported_by_the_bot_exist():
    missing = sorted(n for n in names_imported_from("cogs.interview") if not hasattr(interview, n))
    assert not missing


def test_panel_button_id_and_commands():
    async def build():
        return interview.InterviewPanelView()
    view = run(build())
    assert [i.custom_id for i in view.children] == ["persistent_interview_btn"]
    group = interview.InterviewerGroup(FakeBot())
    assert group.name == "面接官"
    assert [c.name for c in group.commands] == ["help", "練習", "チャット削除", "入界パネル", "告知パネル", "入界許可実行"]


def test_cog_registers_panel_and_group_and_removes_group():
    bot = FakeBot()
    cog = interview.Interview(bot)
    run(cog.cog_load())
    assert [type(v).__name__ for v in bot.views] == ["InterviewPanelView"]
    assert list(bot.tree.commands) == ["面接官"]
    run(cog.cog_unload())
    assert bot.tree.commands == {}


# ---------------------------------------------------------------- 名前の判定

@pytest.mark.parametrize("text, expected", [
    ("  ﾄｳｷｮｳ  ", "トウキョウ"), ("１２３", "123"), (None, ""), ("", ""), ("Ａｂ", "Ab"),
])
def test_normalize_name(text, expected):
    assert interview.normalize_name(text) == expected


def test_name_key_ignores_case_and_width():
    assert interview._name_key("ＡＢＣ ") == interview._name_key("abc")


@pytest.mark.parametrize("name, ok", [
    ("東京都・世田谷区", True), ("とうきょう", True), ("トーキョー", True), ("佐々木", True), ("123", True),
    ("Tokyo", False), ("東京 都", False), ("東京!", False), ("한국", False), ("", False),
])
def test_name_pattern(name, ok):
    assert bool(interview.NAME_PATTERN.match(interview.normalize_name(name))) is ok


@pytest.mark.parametrize("reading, ok", [
    ("とうきょう", True), ("らーめん", True), ("ゝゞ", True), ("トウキョウ", False), ("とう きょう", False), ("abc", False),
])
def test_reading_pattern(reading, ok):
    assert bool(interview.READING_PATTERN.match(reading)) is ok


@pytest.mark.parametrize("value, expected", [("12", 12), (3, 3), (None, None), ("x", None), ([1], None)])
def test_to_int(value, expected):
    assert interview._to_int(value) == expected


@pytest.mark.parametrize("value, expected", [
    (None, []), ("5", [5]), (7, [7]), (["1", "x", 0, "2", None], [1, 2]), ([], []),
])
def test_id_list(value, expected):
    assert interview._id_list(value) == expected


@pytest.mark.parametrize("value, enabled", [
    (None, True), (True, True), ("true", True), (False, False), ("false", False), ("False", False), (0, False),
])
def test_self_apply_switch(value, enabled):
    settings = {} if value is None else {"INTERVIEW_SELF_APPLY_ENABLED": value}
    assert interview.is_self_apply_enabled(FakeBot({GID: settings}), GID) is enabled


# ---------------------------------------------------------------- 被りの確認

def _conflict(monkeypatch, guild, user, name, reading=None, pending=None, entries=()):
    async def get_entries(gid):
        assert gid == guild.id
        return [dict(e) for e in entries]
    _globals(monkeypatch, interview.find_name_conflict, get_entries=get_entries)
    return run(interview.find_name_conflict(guild, user, name, reading, pending))


def test_name_conflict_with_member_names(monkeypatch):
    user = Member(1)
    other = Member(2, name="taro", nick="東京")
    guild = Guild(members=[user, other])
    assert _conflict(monkeypatch, guild, user, "東京") == "名前「東京」は、すでにサーバー内で <@2> が使っています。"
    assert _conflict(monkeypatch, guild, user, "TARO") is not None  # name も大文字小文字を無視して比べる
    assert _conflict(monkeypatch, guild, user, "大阪") is None


def test_name_conflict_skips_self_bots_and_pending(monkeypatch):
    user = Member(1, nick="東京")
    bot = Member(2, nick="東京", bot=True)
    waiting = Member(3, nick="東京", roles=[PENDING])
    guild = Guild(members=[user, bot, waiting])
    assert _conflict(monkeypatch, guild, user, "東京", pending=PENDING) is None
    assert _conflict(monkeypatch, guild, user, "東京") is not None  # 待機ロールを渡さなければ待機者とも比べる


def test_reading_conflict_only_with_members_still_in_the_server(monkeypatch):
    user = Member(1)
    holder = Member(2, nick="京都")
    guild = Guild(members=[user, holder])
    entries = [
        {"user_id": 1, "name": "自分", "reading": "とうきょう"},
        {"user_id": 3, "name": "退出者", "reading": "おおさか"},
        {"user_id": 2, "name": "京都", "reading": "きょうと"},
        {"user_id": 4, "name": "よみなし", "reading": None},
    ]
    assert _conflict(monkeypatch, guild, user, "新", "とうきょう", entries=entries) is None
    assert _conflict(monkeypatch, guild, user, "新", "おおさか", entries=entries) is None
    assert _conflict(monkeypatch, guild, user, "新", "きょうと", entries=entries) == \
        "よみかた「きょうと」は、すでにサーバー内で <@2>（京都）が使っています。"
    assert _conflict(monkeypatch, guild, user, "新", None, entries=entries) is None


# ---------------------------------------------------------------- ロールの事前確認

def test_role_preflight_errors():
    assert interview._role_preflight_error(Guild(), [NEW], [PENDING]) is None
    no_perm = interview._role_preflight_error(Guild(manage_roles=False), [NEW], [])
    assert "ロールの管理" in no_perm and no_perm.startswith("❌ **Botの権限不足エラー**")
    high = interview._role_preflight_error(Guild(top_position=10), [NEW], [])
    assert "付与対象のロール 「**住民**」" in high and "**Bot**" in high
    high_remove = interview._role_preflight_error(Guild(top_position=5), [Role(9, "低", 1)], [PENDING])
    assert "剥奪対象のロール 「**入界待機**」" in high_remove


def test_entry_remove_roles_never_removes_a_granted_role(monkeypatch):
    _globals(monkeypatch, interview._entry_remove_roles, get_entry_remove_roles=lambda bot, guild: [PENDING, NEW, GUEST])
    assert interview._entry_remove_roles(None, None, [NEW]) == [PENDING, GUEST]


# ---------------------------------------------------------------- 自己紹介

def test_intro_embeds_split_long_text():
    member = Member(5, name="taro", nick="太郎")
    when = datetime.datetime(2026, 1, 2, tzinfo=datetime.timezone.utc)
    short = interview._intro_embeds(member, "よろしく", when)
    assert len(short) == 1
    d = short[0].to_dict()
    assert d["description"] == "**<@5>（太郎）の自己紹介**\n\nよろしく"
    assert d["author"]["name"] == "太郎" and d["footer"]["text"] == "taro / ID: 5"
    assert d["thumbnail"]["url"] == "https://cdn/5.png"

    long = interview._intro_embeds(member, "あ" * 9000, when)
    assert [len(e.description) for e in long] == [4000, 4000, len("**<@5>（太郎）の自己紹介**\n\n") + 9000 - 8000]
    assert "author" in long[0].to_dict() and "footer" not in long[0].to_dict()
    assert "author" not in long[-1].to_dict() and long[-1].timestamp == when
    assert interview._intro_embeds(member, "", when)[0].description == "**<@5>（太郎）の自己紹介**"


class Msg:
    def __init__(self, author_id, content, minute, attachments=(), fail_delete=False, bot=False):
        self.author = types.SimpleNamespace(id=author_id, bot=bot)
        self.content = self.clean_content = content
        self.created_at = datetime.datetime(2026, 1, 1, 0, minute, tzinfo=datetime.timezone.utc)
        self.attachments = list(attachments)
        self.deleted = False
        self._fail = fail_delete

    async def delete(self):
        if self._fail:
            raise _http_exc()
        self.deleted = True


class HistChannel(FakeChannel):
    def __init__(self, id, messages=(), mention=None):
        super().__init__(id)
        self.messages = list(messages)
        self.mention = mention or f"<#{id}>"

    def history(self, limit=None):
        async def gen():
            for m in self.messages[:limit]:
                yield m
        return gen()


def _intro_bot(source=None, output=None):
    settings = {}
    if source is not None:
        settings["INTERVIEW_INTRO_SOURCE_CHANNEL_IDS"] = source
    if output is not None:
        settings["INTERVIEW_INTRO_OUTPUT_CHANNEL_ID"] = output
    return FakeBot({GID: settings})


def test_repost_self_intro_needs_both_channels():
    member = Member(5)
    assert run(interview.repost_self_intro(_intro_bot(), Guild(), member)) is None
    assert run(interview.repost_self_intro(_intro_bot(source=["10"]), Guild(), member)) is None
    assert run(interview.repost_self_intro(_intro_bot(output="20"), Guild(), member)) is None
    assert run(interview.repost_self_intro(_intro_bot(["10"], "20"), Guild(), member)) == \
        "⚠️ 転載先チャンネルが見つからないため、転載していません"


def test_repost_self_intro_moves_messages_in_order():
    member = Member(5, name="taro", nick="太郎")
    att = types.SimpleNamespace(to_file=lambda: _coro("FILE"))
    src = HistChannel(10, [Msg(5, "二つ目", 3), Msg(6, "他人", 2), Msg(5, "  ", 1), Msg(5, "一つ目", 1, [att])])
    out = HistChannel(20)
    guild = Guild(channels={10: src, 20: out})
    result = run(interview.repost_self_intro(_intro_bot([10, 99], 20), guild, member))
    assert result == "✅ <#20> に転載し、元のメッセージ 2 件を消しました"
    (_content, kw), = out.sent
    assert kw["embed"].description == "**<@5>（太郎）の自己紹介**\n\n一つ目\n\n二つ目"
    assert kw["files"] == ["FILE"]
    assert [m.deleted for m in src.messages] == [True, False, False, True]  # 空白だけで添付もない投稿は対象外


def test_repost_self_intro_reports_missing_and_undeletable():
    member = Member(5)
    out = HistChannel(20)
    guild = Guild(channels={10: HistChannel(10, [Msg(6, "他人", 1)]), 20: out})
    assert run(interview.repost_self_intro(_intro_bot([10], 20), guild, member)) == \
        "ℹ️ 自己紹介が見つからなかったため、転載していません"
    guild.channels[10] = HistChannel(10, [Msg(5, "a", 1, fail_delete=True), Msg(5, "b", 2)])
    assert run(interview.repost_self_intro(_intro_bot([10], 20), guild, member)).startswith(
        "⚠️ <#20> に転載しましたが、元のメッセージ 1 件を消せませんでした")


async def _coro(value):
    return value


# ---------------------------------------------------------------- 入界手続きの本体

@pytest.fixture
def entry_env(monkeypatch, db, guild_id):
    """complete_entry が使う設定・ロール・ログ送信を差し替える。DB は本物を使う。"""
    logs = []

    async def send_log(bot, guild, kind, embed):
        logs.append((kind, embed.to_dict()))
    fn = interview.complete_entry
    _globals(monkeypatch, fn, send_log=send_log,
             get_entry_grant_roles=lambda bot, guild: [NEW])
    _globals(monkeypatch, interview._entry_remove_roles, get_entry_remove_roles=lambda bot, guild: [PENDING, NEW])
    intro = []

    async def repost(bot, guild, member):
        intro.append(member.id)
        return "✅ 転載した"
    _globals(monkeypatch, fn, repost_self_intro=repost)
    bot = FakeBot({guild_id: {"CURRENCY_NAME": "ゴールド", "INITIAL_COINS": 500}})
    return types.SimpleNamespace(bot=bot, guild=Guild(id=guild_id), logs=logs, intro=intro, gid=guild_id)


def test_complete_entry_new_member_by_self_apply(entry_env):
    env = entry_env
    member = Member(11, roles=[PENDING])
    result = run(interview.complete_entry(env.bot, env.guild, member, name="東京", reading="とうきょう"))
    assert result == {"roles_ok": True, "issued": 500, "returnee": False, "issue_disabled": False,
                      "intro": "✅ 転載した", "nick": "✅ 「東京」に変更", "roles": "✅ 住民 を付与",
                      "pending": "✅ 「入界待機」を外しました", "balance": 500}
    assert member.roles == [NEW] and member.nick == "東京"
    assert member.calls[0] == ("edit", {"nick": "東京", "reason": "入界手続き（自己申告）"})
    assert [k for k, _ in env.logs] == ["currency", "interviewer"]
    currency = env.logs[0][1]
    assert currency["title"] == "🪙 初期給与 (自己入界)"
    assert [f["name"] for f in currency["fields"]] == ["対象者", "発行額"]
    assert currency["fields"][1]["value"] == "500 ゴールド"
    log = env.logs[1][1]
    assert log["title"] == "📝 入界手続き（自己申告）"
    assert [f["name"] for f in log["fields"]] == ["対象者", "名前", "よみかた", "名前変更", "ロール付与", "待機ロール",
                                                  "初期発行", "現在の残高", "自己紹介の転載"]
    assert run(interview.get_entries(env.gid)) == [{"user_id": 11, "name": "東京", "reading": "とうきょう"}]
    assert run(interview.has_entry(env.gid, 11)) and not run(interview.has_entry(env.gid, 12))


def test_complete_entry_returnee_gets_no_coins(entry_env):
    env = entry_env
    run(interview.save_entry(env.gid, 11, "前の名前", "まえ", None))
    member = Member(11, roles=[PENDING])
    result = run(interview.complete_entry(env.bot, env.guild, member, name="東京"))
    assert result["returnee"] is True and result["issued"] is None and result["balance"] == 0
    assert [k for k, _ in env.logs] == ["interviewer"]
    field = {f["name"]: f["value"] for f in env.logs[0][1]["fields"]}
    assert field["初期発行"].startswith("❌ 配布失敗：出戻り")
    # よみかたを渡さなかったときは前のよみかたが残る
    assert run(interview.get_entries(env.gid)) == [{"user_id": 11, "name": "東京", "reading": "まえ"}]


def test_complete_entry_with_issue_disabled_and_interviewer(entry_env, monkeypatch):
    env = entry_env
    env.bot.bot_settings[env.gid]["ENTRY_INITIAL_ISSUE_ENABLED"] = "false"
    counted = []

    async def add_interviewer_log(iid, uid, gid):
        counted.append((iid, uid, gid))

    async def get_interviewer_count(iid, guild_id=None):
        return 7
    db = interview.complete_entry.__globals__["database"]
    monkeypatch.setattr(db, "add_interviewer_log", add_interviewer_log)
    monkeypatch.setattr(db, "get_interviewer_count", get_interviewer_count)
    interviewer = Member(99, nick="面接官A")
    interviewer.voice = types.SimpleNamespace(channel=types.SimpleNamespace(name="面接室"))
    member = Member(11, roles=[PENDING, NEW])
    result = run(interview.complete_entry(env.bot, env.guild, member, name="東京", interviewer=interviewer))
    assert result["issue_disabled"] and result["issued"] is None and result["roles"] == "✅ 付与済み"
    assert counted == [(99, 11, env.gid)]
    log = env.logs[0][1]
    assert log["title"] == "📝 面接官アクション: 入界許可"
    field = {f["name"]: f["value"] for f in log["fields"]}
    assert field["初期発行"].startswith("⏸️ 入界時の初期発行がOFF")
    assert field["実行場所"] == "🔊 面接室" and field["対応実績"] == "累計 7 人目の対応"
    assert member.calls[0][1]["reason"] == "面接官入界許可 (面接官: 面接官A)"


def test_complete_entry_role_failure_stops_the_procedure(entry_env):
    env = entry_env
    member = Member(11, roles=[PENDING])
    member.fail = {"edit": _http_exc(discord.Forbidden), "add_roles": _http_exc()}
    result = run(interview.complete_entry(env.bot, env.guild, member, name="東京"))
    assert result["roles_ok"] is False and result["issued"] is None and result["intro"] is None
    assert result["nick"].startswith("⚠️ 権限不足のため変更できませんでした")
    assert result["pending"] == "⏸️ ロール付与に失敗したため外していません"
    assert env.intro == [] and run(interview.get_entries(env.gid)) == []
    log = env.logs[0][1]
    assert log["color"] == discord.Color.red().value
    assert {f["name"]: f["value"] for f in log["fields"]}["初期発行"] == "⏸️ 手続きが完了していないため配布していません"


def test_complete_entry_nick_and_remove_failures(entry_env):
    env = entry_env
    member = Member(11, roles=[PENDING])
    member.fail = {"edit": _http_exc(text="boom"), "remove_roles": _http_exc()}
    result = run(interview.complete_entry(env.bot, env.guild, member, name="東京"))
    assert result["nick"].startswith("❌ 変更に失敗しました: ")
    assert result["pending"] == "⚠️ 「入界待機」を外せませんでした（Botのロールを上に移動してください）"
    assert result["roles_ok"] is True


# ---------------------------------------------------------------- 自己申告パネル

def _inter(bot, guild, user, channel=None):
    return types.SimpleNamespace(client=bot, guild=guild, user=user, channel=channel or FakeChannel(),
                                 response=FakeResponse(), followup=FakeFollowup())


@pytest.fixture
def modal_env(monkeypatch):
    calls = []

    async def complete_entry(bot, guild, member, **kw):
        calls.append(kw)
        return dict(env.result)

    async def find_name_conflict(guild, user, name, reading=None, pending_role=None):
        calls.append(("conflict", name, reading, pending_role))
        return env.conflict
    on_submit = interview.InterviewEntryModal.on_submit
    _globals(monkeypatch, on_submit, complete_entry=complete_entry, find_name_conflict=find_name_conflict,
             get_entry_grant_roles=lambda bot, guild: env.roles,
             get_role_by_setting=lambda bot, guild, key, name: PENDING)
    _globals(monkeypatch, interview._entry_remove_roles, get_entry_remove_roles=lambda bot, guild: [PENDING])
    env = types.SimpleNamespace(calls=calls, conflict=None, roles=[NEW],
                                result={"roles_ok": True, "issued": 500, "issue_disabled": False,
                                        "nick": "✅ 「東京」に変更", "roles": "ok"})
    return env


def _submit(name, reading, settings=None, guild=None, user=None):
    bot = FakeBot({GID: settings or {}})
    guild = guild or Guild()

    async def go():
        modal = interview.InterviewEntryModal()
        modal.name_input._value = name
        modal.reading_input._value = reading
        inter = _inter(bot, guild, user)
        await modal.on_submit(inter)
        return inter
    return run(go())


class _RealMember(discord.Member):
    """isinstance(user, discord.Member) を通すための本物の Member のサブクラス（中身は空）。"""
    roles = None
    mention = "<@11>"

    def __init__(self, roles):
        self.roles = list(roles)


@pytest.fixture
def real_member():
    return _RealMember([PENDING])


def test_modal_success(modal_env, real_member):
    inter = _submit(" 東京 ", "とうきょう", {"CURRENCY_NAME": "ゴールド"}, user=real_member)
    assert inter.followup.sent[0][0] == "✅ 完了！名前を「東京」（とうきょう）で登録しました。500 ゴールド を発行しました。\n名前変更: ✅ 「東京」に変更"
    assert inter.channel.sent[0][0] == "✅ <@11> さんの入界手続きが完了しました！（名前: 東京）"
    assert modal_env.calls == [("conflict", "東京", "とうきょう", PENDING), {"name": "東京", "reading": "とうきょう"}]


@pytest.mark.parametrize("result, text", [
    ({"issued": None, "issue_disabled": True}, "✅ 完了！名前を「東京」（とうきょう）で登録しました。\n名前変更: n"),
    ({"issued": None, "issue_disabled": False},
     "✅ 完了！名前を「東京」（とうきょう）で登録しました。初期通貨は以前に受け取り済みのため、今回は発行していません。\n名前変更: n"),
])
def test_modal_success_without_coins(modal_env, real_member, result, text):
    modal_env.result.update(result, nick="n")
    assert _submit("東京", "とうきょう", user=real_member).followup.sent[0][0] == text


def test_modal_rejections(modal_env, real_member):
    assert _submit("東京", "とうきょう", {"INTERVIEW_SELF_APPLY_ENABLED": False}, user=real_member).followup.sent[0][0] \
        == interview.SELF_APPLY_DISABLED_TEXT
    assert _submit("Tokyo", "とうきょう", user=real_member).followup.sent[0][0].startswith(
        "❌ 名前「Tokyo」に使えない文字が含まれています。\n・名前に使えるのは")
    assert _submit("東京", "トウキョウ", user=real_member).followup.sent[0][0].startswith(
        "❌ よみかた「トウキョウ」はひらがなだけで入力してください。")
    modal_env.conflict = "名前「東京」は使われています。"
    assert _submit("東京", "とうきょう", user=real_member).followup.sent[0][0] == \
        "❌ 名前「東京」は使われています。\n別の名前・よみかたで、もう一度ボタンから申請してください。"
    modal_env.conflict = None
    modal_env.result["roles_ok"] = False
    assert _submit("東京", "とうきょう", user=real_member).followup.sent[0][0] == \
        "❌ ロールの付与に失敗しました。サーバー管理者にお問い合わせください。\nok"
    assert _submit("東京", "とうきょう", guild=Guild(manage_roles=False), user=real_member).followup.sent[0][0].endswith(
        "\nサーバー管理者にお問い合わせください。")
    modal_env.roles = []
    assert _submit("東京", "とうきょう", user=real_member).followup.sent[0][0].startswith("❌ エラー: 付与するロール")


def test_modal_already_done_and_outside_member(modal_env, real_member):
    real_member.roles = [NEW]
    assert _submit("東京", "とうきょう", user=real_member).followup.sent[0][0] == "ℹ️ 既に手続きは完了しています。"
    assert _submit("東京", "とうきょう", user=object()).followup.sent[0][0] == "❌ サーバー内で使ってください。"


def test_panel_button_opens_modal_or_refuses():
    async def press(settings):
        view = interview.InterviewPanelView()
        inter = _inter(FakeBot({GID: settings}), Guild(), None)
        await view.children[0].callback(inter)
        return inter
    opened = run(press({}))
    assert [type(m).__name__ for m in opened.response.modals] == ["InterviewEntryModal"]
    refused = run(press({"INTERVIEW_SELF_APPLY_ENABLED": "false"}))
    assert refused.response.sent[0][0] == interview.SELF_APPLY_DISABLED_TEXT


def test_post_entry_panel():
    channel = FakeChannel()
    run(interview.post_interview_entry_panel(Guild(), channel))
    (_content, kw), = channel.sent
    assert kw["embed"].title == "📝 入界手続き" and interview.NAME_RULE_TEXT in kw["embed"].description
    assert type(kw["view"]).__name__ == "InterviewPanelView"


# ---------------------------------------------------------------- 面接官コマンド

def _command(group, name):
    return next(c for c in group.commands if c.name == name)


def test_clear_chat(monkeypatch):
    group = interview.InterviewerGroup(FakeBot())
    cmd = _command(group, "チャット削除")
    allowed = [True]
    _globals(monkeypatch, cmd.callback, has_interviewer_role=lambda bot, user: allowed[0])

    class Ch(FakeChannel):
        manage = True

        def permissions_for(self, me):
            return types.SimpleNamespace(manage_messages=self.manage)

        async def purge(self, limit):
            return list(range(limit))

    def call(count, manage=True):
        ch = Ch()
        ch.manage = manage
        inter = _inter(FakeBot(), Guild(), None, ch)
        run(cmd.callback(group, inter, count))
        return [c for c, _ in inter.response.sent + inter.followup.sent]
    assert call(3) == ["🧹 メッセージを 3 件削除しました。"]
    assert call(0) == ["1以上の件数を指定してください。"]
    assert call(3, manage=False)[0].startswith("❌ エラー: Botにこのチャンネルの「メッセージの管理」権限がありません。")
    allowed[0] = False
    assert call(3) == ["このコマンドを実行する権限がありません（面接官ロールが必要です）。"]


def test_entry_panel_command(monkeypatch):
    bot = FakeBot({GID: {"INTERVIEW_SELF_APPLY_ENABLED": False}})
    group = interview.InterviewerGroup(bot)
    cmd = _command(group, "入界パネル")
    _globals(monkeypatch, cmd.callback, has_interview_staff_role=lambda bot, user: True)
    inter = _inter(bot, Guild(), None)
    run(cmd.callback(group, inter))
    assert inter.followup.sent[0][0].startswith("✅ 入界パネルを設置しました。\n⚠️ 自己申告型がOFFのため")
    assert type(inter.channel.sent[0][1]["view"]).__name__ == "InterviewPanelView"


def test_help_lists_commands():
    group = interview.InterviewerGroup(FakeBot())
    inter = _inter(FakeBot(), Guild(), None)
    run(_command(group, "help").callback(group, inter))
    embed = inter.response.sent[0][1]["embed"]
    assert [f.name for f in embed.fields] == ["1. /面接官 入界許可実行", "2. /面接官 チャット削除 <件数>",
                                              "3. /面接官 入界パネル", "4. /面接官 告知パネル",
                                              "5. /面接官 練習 <コマンド>"]


class ExecChannel(HistChannel):
    def permissions_for(self, me):
        return types.SimpleNamespace(read_message_history=True)


@pytest.fixture
def exec_env(monkeypatch):
    calls = []
    group = interview.InterviewerGroup(FakeBot({GID: {"CURRENCY_NAME": "ゴールド"}}))
    cmd = _command(group, "入界許可実行")

    async def complete_entry(bot, guild, member, **kw):
        calls.append((member.id, kw["name"], kw["interviewer"]))
        return dict(env.result)

    async def find_name_conflict(guild, user, name, reading=None, pending_role=None):
        return env.conflict
    _globals(monkeypatch, cmd.callback, has_interviewer_role=lambda bot, user: True,
             complete_entry=complete_entry, find_name_conflict=find_name_conflict,
             get_entry_grant_roles=lambda bot, guild: [NEW],
             get_role_by_setting=lambda bot, guild, key, name: PENDING)
    _globals(monkeypatch, interview._entry_remove_roles, get_entry_remove_roles=lambda bot, guild: [PENDING])
    waiting = Member(11, nick="待機中", roles=[PENDING])
    guild = Guild(members=[waiting])
    env = types.SimpleNamespace(calls=calls, conflict=None, group=group, cmd=cmd, guild=guild, waiting=waiting,
                                result={"roles_ok": True, "issued": 500, "issue_disabled": False, "nick": "n",
                                        "pending": "p", "balance": 500, "intro": None})
    return env


def _exec(env, messages):
    ch = ExecChannel(1, messages)
    interviewer = Member(99)
    inter = _inter(env.group.bot, env.guild, interviewer, ch)
    run(env.cmd.callback(env.group, inter))
    return inter


def test_execute_interview_finds_the_waiting_member(exec_env):
    exec_env.guild.members.append(Member(50, nick="Bot", roles=[PENDING], bot=True))  # Bot の発言は対象外
    inter = _exec(exec_env, [Msg(50, "bot", 3, bot=True), Msg(12, "部外者", 2), Msg(11, " " + "長" * 40, 1)])
    assert exec_env.calls == [(11, "長" * 32, inter.user)]
    assert inter.followup.sent[0][0] == ("✅ <@11> の入界手続きを完了しました！（500 ゴールド 発行済み）"
                                         "\n名前変更: n\n待機ロール: p\n現在の残高: 500 ゴールド")


def test_execute_interview_outcomes(exec_env):
    msgs = [Msg(11, "東京", 1)]
    exec_env.result.update(issued=None, issue_disabled=True, intro="✅ 転載")
    text = _exec(exec_env, msgs).followup.sent[0][0]
    assert "⏸️ 入界時の初期発行がOFF" in text and text.endswith("\n自己紹介の転載: ✅ 転載")
    exec_env.result.update(issue_disabled=False)
    assert "❌ 初期通貨の配布失敗：出戻り" in _exec(exec_env, msgs).followup.sent[0][0]
    exec_env.result["roles_ok"] = False
    assert _exec(exec_env, msgs).followup.sent[0][0].startswith("❌ **ロール付与に失敗しました (403 Forbidden)**")
    exec_env.conflict = "被り"
    inter = _exec(exec_env, msgs)
    assert inter.followup.sent[0][0].endswith("\n被り")
    assert inter.channel.sent[0][0].startswith("⚠️ <@11> さんの希望した名前「東京」は、すでに鯖内で使用されている名前です。")
    assert _exec(exec_env, [Msg(12, "東京", 1)]).followup.sent[0][0].startswith(
        "⚠️ チャンネル履歴（直近50件）から「入界待機」ロールを持ち")
    exec_env.waiting.roles = [PENDING, NEW]
    assert _exec(exec_env, msgs).followup.sent[0][0] == "ℹ️ 待機中 は既に 「住民」 が付与されており、手続き完了済みです。"


@pytest.mark.parametrize("cmd_name,expect_view", [
    ("入界許可実行", "PracticeExecuteRoleplayView"),
    ("チャット削除", "PracticeClearChatView"),
    ("入界パネル", "PracticeEntryPanelView"),
    ("告知パネル", "PracticeAnnouncePanelView"),
    ("help", None),
])
def test_practice_command(monkeypatch, cmd_name, expect_view):
    from discord import app_commands
    bot = FakeBot({GID: {"CURRENCY_NAME": "ゴールド", "INTERVIEW_SELF_APPLY_ENABLED": True}})
    group = interview.InterviewerGroup(bot)
    cmd = _command(group, "練習")
    _globals(monkeypatch, cmd.callback, has_interview_staff_role=lambda bot, user: True)
    inter = _inter(bot, Guild(), Member(99))
    run(cmd.callback(group, inter, app_commands.Choice(name=cmd_name, value=cmd_name)))
    _content, kw = inter.response.sent[0]
    assert kw["ephemeral"] is True
    assert len(kw["embeds"]) == 2
    if expect_view is None:
        assert "view" not in kw
    else:
        assert type(kw["view"]).__name__ == expect_view
    # チャンネルへの送信・副作用は一切なし
    assert inter.channel.sent == []


def test_practice_permission_denied(monkeypatch):
    from discord import app_commands
    bot = FakeBot()
    group = interview.InterviewerGroup(bot)
    cmd = _command(group, "練習")
    _globals(monkeypatch, cmd.callback, has_interview_staff_role=lambda bot, user: False)
    inter = _inter(bot, Guild(), Member(99))
    run(cmd.callback(group, inter, app_commands.Choice(name="help", value="help")))
    content, kw = inter.response.sent[0]
    assert "権限がありません" in content
    assert kw["ephemeral"] is True
