"""招待と評価期間（cogs/referral）のテスト。本物の DB で、登録・承認・成立・取り消しと、招待した人の評価期間の延長、
残り日数の数え方（日付が変わるたびに1日へる）を確かめる。"""
import datetime
import json
import types

import pytest

from cogs.referral import life, service, store, views
from tests.conftest import requires_db, run
from tests.fakes import FakeBot, FakeRole

JST = life.JST
TEMP, MAIN, MALE, FEMALE = 11, 12, 21, 22


def member(guild_id, user_id, *role_ids, bot=False):
    return types.SimpleNamespace(
        id=user_id, bot=bot, mention=f"<@{user_id}>", display_name=f"u{user_id}",
        roles=[FakeRole(r) for r in role_ids], guild=types.SimpleNamespace(id=guild_id),
    )


class Guild:
    def __init__(self, id, *members):
        self.id, self.name = id, "テスト鯖"
        self.members = {m.id: m for m in members}

    def get_member(self, user_id):
        return self.members.get(user_id)


@pytest.fixture
def bot(guild_id):
    return FakeBot({guild_id: {"NEW_MEMBER_ROLE_IDS": [TEMP], "MAIN_SUB_MEMBER_ROLE_IDS": [MAIN]}})


def go(coro):
    """登録・承認の結果から、成立したときの詳しい中身（done）を除いたもの。"""
    return {k: v for k, v in run(coro).items() if k != "done"}


def set_settings(guild_id, **over):
    s = {**store.DEFAULT_SETTINGS, "male_role_ids": [MALE], "female_role_ids": [FEMALE], **over}

    async def go():
        p = await store.ensure_schema(guild_id)
        async with p.acquire() as conn:
            await conn.execute(
                '''INSERT INTO referral_settings (guild_id, enabled, mode, male_role_ids, female_role_ids, male_days, female_days,
                     other_days, max_bonus_days, reward_enabled, reward_mode, reward_per_person, reward_milestones)
                   VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13::jsonb)
                   ON CONFLICT (guild_id) DO UPDATE SET enabled = $2, mode = $3, male_role_ids = $4, female_role_ids = $5,
                   male_days = $6, female_days = $7, other_days = $8, max_bonus_days = $9, reward_enabled = $10,
                   reward_mode = $11, reward_per_person = $12, reward_milestones = $13::jsonb''',
                guild_id, s["enabled"], s["mode"], s["male_role_ids"], s["female_role_ids"],
                s["male_days"], s["female_days"], s["other_days"], s["max_bonus_days"],
                s["reward_enabled"], s["reward_mode"], s["reward_per_person"], json.dumps(s["reward_milestones"]),
            )
    run(go())


def start_period(db, guild_id, user_id, days=14, start=None):
    start = start or datetime.datetime.now(JST).replace(hour=12, minute=0, second=0, microsecond=0)
    run(db.add_evaluation_period(guild_id, user_id, start, start + datetime.timedelta(days=days)))


def period_days(db, guild_id, user_id):
    p = run(db.get_evaluation_period(guild_id, user_id))
    return (p["end_time"] - p["start_time"]).days


# ───────────── 計算だけ（DB なし） ─────────────

def test_life_summary_counts_down_by_date():
    # DB の評価期間はタイムゾーンなし（日本時間）で入っている
    period = {"start_time": datetime.datetime(2026, 12, 1, 21, 30), "end_time": datetime.datetime(2026, 12, 19, 21, 30)}  # noqa: DTZ001
    at = lambda m, d: life.life_summary(period, 14, 5, datetime.date(2026, m, d))
    first = at(12, 1)
    assert (first["total"], first["remaining"], first["elapsed"], first["adjust"]) == (18, 18, 0, -1)
    assert [at(12, d)["remaining"] for d in (2, 3, 18, 19, 25)] == [17, 16, 1, 0, 0]
    assert at(12, 19)["finished"] and not at(12, 18)["finished"]
    before = at(11, 28)
    assert (before["started"], before["remaining"], before["elapsed"]) == (False, 18, 0)


def test_life_summary_uses_japan_date_for_aware_times():
    # UTC 15:30 は日本時間では次の日
    period = {"start_time": datetime.datetime(2026, 12, 1, 15, 30, tzinfo=datetime.timezone.utc),
              "end_time": datetime.datetime(2026, 12, 15, 15, 30, tzinfo=datetime.timezone.utc)}
    s = life.life_summary(period, 14, 0, datetime.date(2026, 12, 2))
    assert (s["start"], s["remaining"]) == (datetime.date(2026, 12, 2), 14)


def test_progress_bar_gender_and_bonus():
    assert life.progress_bar(0, 14) == "■" * 10
    assert life.progress_bar(7, 14) == "■" * 5 + "□" * 5
    assert life.progress_bar(3, 0) == "□" * 10
    s = {**store.DEFAULT_SETTINGS, "male_role_ids": [MALE], "female_role_ids": [FEMALE]}
    assert [life.gender_of(r, s) for r in ({MALE}, {FEMALE}, {MALE, FEMALE}, {1})] == ["male", "female", "female", "other"]
    assert [life.bonus_days_for(g, s, 0) for g in ("male", "female", "other")] == [2, 3, 0]
    assert [life.bonus_days_for("female", s, given) for given in (27, 28, 30, 31)] == [3, 2, 0, 0]


def test_decision_button_custom_id():
    assert views.DecisionButton("ok", 5, 9).item.custom_id == "referral:ok:5:9"
    m = views.DecisionButton.__discord_ui_compiled_template__.fullmatch("referral:ng:5")
    assert (m["act"], m["invitee"], m["guild"]) == ("ng", "5", None)


# ───────────── 本物の DB ─────────────

@requires_db
def test_select_mode_establishes_on_entry_and_extends_inviter(db, guild_id, bot):
    set_settings(guild_id, mode="select")
    inviter, invitee = member(guild_id, 1, TEMP), member(guild_id, 2, FEMALE)
    guild = Guild(guild_id, inviter, invitee)
    start_period(db, guild_id, inviter.id)

    assert go(service.register(bot, guild, invitee, inviter)) == {"status": "approved"}
    assert run(service.establish_if_ready(bot, guild, invitee)) is None  # まだ入界していない
    invitee.roles.append(FakeRole(TEMP))
    assert run(service.establish_if_ready(bot, guild, invitee)) == {"inviter_id": 1, "gender": "female", "bonus_days": 3, "rewards": []}
    assert period_days(db, guild_id, inviter.id) == 17
    assert run(service.establish_if_ready(bot, guild, invitee)) is None  # 2回は延ばさない
    assert period_days(db, guild_id, inviter.id) == 17

    info = run(service.life_info(bot, guild_id, inviter.id, 14))
    assert (info["invite_days"], info["established"], info["waiting"], info["counts"]) == (3, 1, 0, {"male": 0, "female": 1, "other": 0})
    assert (info["life"]["total"], info["life"]["adjust"], info["life"]["remaining"]) == (17, 0, 17)
    assert run(service.life_info(bot, guild_id, invitee.id, 14))["invited_by"]["status"] == "established"


@requires_db
def test_approve_mode(db, guild_id, bot):
    set_settings(guild_id, mode="approve")
    inviter, other = member(guild_id, 1, TEMP), member(guild_id, 3)
    invitee = member(guild_id, 2, MALE, MAIN)  # もう入界している
    guild = Guild(guild_id, inviter, invitee, other)
    start_period(db, guild_id, inviter.id)

    assert go(service.register(bot, guild, invitee, inviter)) == {"status": "pending"}
    assert run(service.establish_if_ready(bot, guild, invitee)) is None  # 承認前は成立しない
    assert go(service.approve(bot, guild, other.id, invitee.id)) == {"error": "この招待は取り消されたか、見つかりません。"}
    assert run(service.decline(guild_id, other.id, invitee.id)) is False
    assert go(service.approve(bot, guild, inviter.id, invitee.id)) == {"status": "established", "bonus_days": 2}
    assert period_days(db, guild_id, inviter.id) == 16
    assert go(service.approve(bot, guild, inviter.id, invitee.id)) == {"error": "この招待はすでに承認済みです。"}


@requires_db
def test_decline_and_cancel_allow_registering_again(db, guild_id, bot):
    set_settings(guild_id, mode="approve")
    a, b, invitee = member(guild_id, 1), member(guild_id, 4), member(guild_id, 2)
    guild = Guild(guild_id, a, b, invitee)
    go(service.register(bot, guild, invitee, a))
    assert go(service.register(bot, guild, invitee, b)) == {"error": "招待してくれた人はすでに登録済みです（登録は1回だけです）。"}
    assert run(service.decline(guild_id, a.id, invitee.id)) is True
    assert go(service.register(bot, guild, invitee, b)) == {"status": "pending"}
    assert run(service.cancel(guild_id, invitee.id)) == {"inviter_id": b.id, "status": "pending"}
    assert run(service.cancel(guild_id, invitee.id)) == {"error": "まだ招待してくれた人を登録していません。"}

    set_settings(guild_id, mode="select")
    invitee.roles.append(FakeRole(TEMP))
    assert go(service.register(bot, guild, invitee, a)) == {"status": "established", "bonus_days": 0}  # a は評価期間なし
    assert run(service.cancel(guild_id, invitee.id)) == {"error": "招待はもう成立しているので取り消せません。"}
    assert run(service.decline(guild_id, a.id, invitee.id)) is False


@requires_db
def test_register_rejects_bad_targets_and_disabled(db, guild_id, bot):
    set_settings(guild_id)
    me = member(guild_id, 2)
    guild = Guild(guild_id, me)
    assert go(service.register(bot, guild, me, None)) == {"error": "そのメンバーはこのサーバーにいません。"}
    assert go(service.register(bot, guild, me, member(guild_id, 9, bot=True))) == {"error": "Bot は選べません。"}
    assert go(service.register(bot, guild, me, me)) == {"error": "自分自身は選べません。"}
    set_settings(guild_id, enabled=False)
    assert go(service.register(bot, guild, me, member(guild_id, 1))) == {"error": "招待の登録は現在受け付けていません。"}
    assert run(store.get_referral(guild_id, me.id)) is None


@requires_db
def test_bonus_stops_at_max_and_ended_period_gets_none(db, guild_id, bot):
    set_settings(guild_id, mode="select", max_bonus_days=4)
    inviter = member(guild_id, 1, TEMP)
    invitees = [member(guild_id, 100 + i, FEMALE, TEMP) for i in range(3)]
    guild = Guild(guild_id, inviter, *invitees)
    start_period(db, guild_id, inviter.id)
    got = [go(service.register(bot, guild, m, inviter)).get("bonus_days") for m in invitees]
    assert got == [3, 1, 0]
    assert period_days(db, guild_id, inviter.id) == 18
    assert run(store.ranking(guild_id)) == [{"inviter_id": 1, "count": 3, "male": 0, "female": 3, "other": 0, "days": 4}]

    # 評価期間がもう終わった人は延ばさない
    ended = member(guild_id, 5)
    start_period(db, guild_id, ended.id, days=3, start=datetime.datetime.now(JST) - datetime.timedelta(days=10))
    late = member(guild_id, 200, MALE, TEMP)
    guild.members.update({5: ended, 200: late})
    assert go(service.register(bot, guild, late, ended)) == {"status": "established", "bonus_days": 0}
    assert [(r["inviter_id"], r["count"], r["male"], r["days"]) for r in run(store.ranking(guild_id))] == [(1, 3, 0, 4), (5, 1, 1, 0)]


@requires_db
def test_settings_default_and_embeds(db, guild_id, bot):
    assert run(store.load_settings(guild_id)) == store.DEFAULT_SETTINGS
    s = {**store.DEFAULT_SETTINGS, "mode": "select", "other_days": 1}
    panel = views.panel_embed("鯖", s).to_dict()
    text = str(panel)
    assert "承認" not in panel["fields"][0]["value"] and "女性 +3日" in text and "その他 +1日" in text and "合計 **30日**" in text

    user = types.SimpleNamespace(display_name="あ", display_avatar=types.SimpleNamespace(url="https://x/a.png"))
    period = {"start_time": datetime.datetime.now(JST) - datetime.timedelta(days=2), "end_time": datetime.datetime.now(JST) + datetime.timedelta(days=15)}
    info = {"life": life.life_summary(period, 14, 3, life.today_jst()), "invite_days": 3, "counts": {"male": 0, "female": 1, "other": 0},
            "established": 1, "waiting": 2, "invited_by": {"inviter_id": 7, "status": "pending"}}
    e = views.life_embed(user, info, store.DEFAULT_SETTINGS).to_dict()
    assert e["description"].startswith("残り **15日**")
    assert [f["value"] for f in e["fields"]] == [
        "初期 14日 ／ 招待 +3日\n＝ 合計 17日",
        "成立 **1人**（男性0・女性1・その他0）\n成立待ち 2人\nのびた日数 +3日（上限 30日）",
        "<@7>（承認待ち）",
    ]
    none = views.life_embed(user, {**info, "life": None, "invited_by": None}, store.DEFAULT_SETTINGS).to_dict()
    assert none["description"] == "評価期間はありません（入界すると始まります）。" and none["fields"][-1]["value"] == "未登録"


def test_ranking_embed():
    row = lambda uid, n, m, f, o=0, d=0: {"inviter_id": uid, "count": n, "male": m, "female": f, "other": o, "days": d}
    rows = [row(1, 5, 2, 3, d=12), row(2, 4, 1, 2, o=1, d=7)] + [row(10 + i, 1, 1, 0, d=2) for i in range(10)]
    e = views.ranking_embed(rows, viewer_id=2).to_dict()
    lines = e["description"].split("\n")
    assert len(lines) == 10
    assert lines[0] == "🥇 <@1>　**5人**　（男2・女3／+12日）"
    assert lines[1] == "🥈 <@2>　**4人**　（男1・女2・他1／+7日）"
    assert lines[3] == "`4位` <@11>　**1人**　（男1・女0／+2日）"
    assert e["fields"] == [{"name": "あなた", "value": "**2位**／12人中　4人成立（+7日）", "inline": False}]
    assert views.ranking_embed(rows, viewer_id=19).to_dict()["fields"][0]["value"] == "**12位**／12人中　1人成立（+2日）"
    empty = views.ranking_embed([], viewer_id=3).to_dict()
    assert (empty["description"], empty["fields"][0]["value"]) == ("まだ成立した招待はありません。", "まだランク外（成立 0人）")
    assert "fields" not in views.ranking_embed(rows).to_dict()


# ───────────── 報酬（通貨） ─────────────

def test_rewards_due_and_milestone_parsing():
    base = {**store.DEFAULT_SETTINGS, "reward_enabled": True}
    assert life.rewards_due({**base, "reward_per_person": 100}, 7, 1) == [{"kind": "person", "key": 7, "amount": 100}]
    assert life.rewards_due({**base, "reward_per_person": 0}, 7, 1) == []
    assert life.rewards_due({**base, "reward_per_person": 100, "reward_enabled": False}, 7, 1) == []
    ms = {**base, "reward_mode": "milestone", "reward_milestones": [{"count": 1, "amount": 50}, {"count": 3, "amount": 500}]}
    assert [r["key"] for r in life.rewards_due(ms, 7, 2)] == [1]
    assert life.rewards_due(ms, 7, 3) == [{"kind": "milestone", "key": 1, "amount": 50}, {"kind": "milestone", "key": 3, "amount": 500}]
    assert store._milestones('[{"count": 3, "amount": 5}, {"count": 1, "amount": 2}, {"count": 0, "amount": 9}, {"count": 2}, "x", {"count": 1, "amount": 4}]') == [
        {"count": 1, "amount": 4}, {"count": 3, "amount": 5}]
    assert store._milestones("壊れた") == [] and store._milestones(None) == []


def balance(db, guild_id, user_id):
    return run(db.get_user(guild_id, user_id))["balance"]


@requires_db
def test_per_person_reward_is_paid_once_per_invitee(db, guild_id, bot):
    set_settings(guild_id, mode="select", reward_enabled=True, reward_per_person=300)
    assert run(store.load_settings(guild_id))["reward_per_person"] == 300
    inviter = member(guild_id, 1)
    a, b = member(guild_id, 2, TEMP), member(guild_id, 3, TEMP)
    guild = Guild(guild_id, inviter, a, b)
    start = balance(db, guild_id, inviter.id)
    done = run(service.register(bot, guild, a, inviter))["done"]
    assert [(r["kind"], r["key"], r["amount"], r["count"], r["balance"]) for r in done["rewards"]] == [("person", 2, 300, 1, start + 300)]
    run(service.register(bot, guild, b, inviter))
    assert balance(db, guild_id, inviter.id) == start + 600
    assert run(store.reward_total(guild_id, inviter.id)) == 600

    # 運営が取り消して登録し直しても、同じ人のぶんは2回払わない
    async def wipe():
        p = await store.ensure_schema(guild_id)
        async with p.acquire() as conn:
            await conn.execute("DELETE FROM referrals WHERE guild_id = $1 AND invitee_id = $2", guild_id, a.id)
    run(wipe())
    assert run(service.register(bot, guild, a, inviter))["done"]["rewards"] == []
    assert balance(db, guild_id, inviter.id) == start + 600


@requires_db
def test_milestone_rewards(db, guild_id, bot):
    set_settings(guild_id, mode="select", reward_enabled=True, reward_mode="milestone", reward_per_person=999,
                 reward_milestones=[{"count": 1, "amount": 100}, {"count": 3, "amount": 500}])
    inviter = member(guild_id, 1)
    invitees = [member(guild_id, 10 + i, TEMP) for i in range(4)]
    guild = Guild(guild_id, inviter, *invitees)
    start = balance(db, guild_id, inviter.id)
    # まだ入界していない人（成立前）は人数に数えない
    run(store.create_referral(guild_id, 99, inviter.id, "approved"))
    paid = [[r["key"] for r in run(service.register(bot, guild, m, inviter))["done"]["rewards"]] for m in invitees[:3]]
    assert paid == [[1], [], [3]]
    assert balance(db, guild_id, inviter.id) == start + 600
    # 後から段階を足したら、届いていれば次の成立のときに払う
    set_settings(guild_id, mode="select", reward_enabled=True, reward_mode="milestone",
                 reward_milestones=[{"count": 1, "amount": 100}, {"count": 2, "amount": 50}, {"count": 3, "amount": 500}])
    assert [r["key"] for r in run(service.register(bot, guild, invitees[3], inviter))["done"]["rewards"]] == [2]
    assert balance(db, guild_id, inviter.id) == start + 650


@requires_db
def test_rewards_off_pays_nothing(db, guild_id, bot):
    set_settings(guild_id, mode="select", reward_enabled=False, reward_per_person=300)
    inviter, a = member(guild_id, 1), member(guild_id, 2, TEMP)
    start = balance(db, guild_id, inviter.id)
    assert run(service.register(bot, Guild(guild_id, inviter, a), a, inviter))["done"]["rewards"] == []
    assert balance(db, guild_id, inviter.id) == start


def test_reward_texts_and_log(monkeypatch):
    s = {**store.DEFAULT_SETTINGS, "reward_enabled": True, "reward_per_person": 1500}
    assert views.reward_rules_text(s, "G") == "1人成立ごとに **1,500 G**"
    assert views.reward_rules_text({**s, "reward_per_person": 0}, "G") is None
    assert views.reward_rules_text({**s, "reward_enabled": False}, "G") is None
    ms = {**s, "reward_mode": "milestone", "reward_milestones": [{"count": 3, "amount": 500}, {"count": 5, "amount": 2000}]}
    assert views.reward_rules_text(ms, "G") == "3人達成 → **500 G**\n5人達成 → **2,000 G**"
    assert views.reward_rules_text({**ms, "reward_milestones": []}, "G") is None
    assert "🎁 招待した人への報酬" in str(views.panel_embed("鯖", ms, "G").to_dict())
    assert "報酬" not in str(views.panel_embed("鯖", store.DEFAULT_SETTINGS).to_dict())

    logs, dms = [], []

    async def fake_log(bot, guild, log_type, embed):
        logs.append((log_type, embed.to_dict()))

    async def fake_notify(user, **kwargs):
        dms.append((user, kwargs["content"]))
    monkeypatch.setattr(views, "send_log", fake_log)
    monkeypatch.setattr(views, "_notify", fake_notify)
    bot = FakeBot({5: {"CURRENCY_NAME": "G"}})
    guild = Guild(5, member(5, 1))
    guild.name = "鯖"
    done = {"inviter_id": 1, "bonus_days": 2, "rewards": [
        {"kind": "person", "key": 2, "amount": 300, "count": 1, "balance": 1300},
        {"kind": "milestone", "key": 1, "amount": 50, "count": 1, "balance": 1350},
    ]}
    run(views.notify_established(bot, guild, 2, done))
    assert [t for t, _ in logs] == ["referral", "referral_reward", "referral_reward"]
    logs.pop(0)
    assert [(f["name"], f["value"]) for f in logs[0][1]["fields"]] == [
        ("受け取った人", "<@1> (1)"), ("きっかけ", "<@2> (2) の入界で招待が成立"), ("報酬", "招待1人ごと"),
        ("金額", "300 G"), ("成立人数", "1人"), ("付与後の残高", "1,300 G"),
    ]
    assert logs[1][1]["fields"][2]["value"] == "1人達成"
    assert dms == [(guild.members[1], (
        "🤝 鯖: <@2> さんの招待が成立しました。評価期間が **+2日** のびました。"
        "\n🎁 招待1人ごとの報酬 **300 G** を受け取りました。\n🎁 1人達成の報酬 **50 G** を受け取りました。"
    ))]
    logs.clear()
    dms.clear()
    run(views.notify_established(bot, guild, 2, {**done, "rewards": []}, dm=False))
    assert ([t for t, _ in logs], dms) == (["referral"], [])


# ───────────── ログ「招待の記録」 ─────────────

def fields(embed: dict) -> dict:
    return {f["name"]: f["value"] for f in embed.get("fields", [])}


def test_referral_log_embed():
    created = datetime.datetime(2025, 4, 1, 3, 0, tzinfo=datetime.timezone.utc)
    invitee = types.SimpleNamespace(created_at=created, joined_at=None)
    e = views.referral_log_embed("register", 2, 1, invitee, mode="approve", status="pending", entered=False).to_dict()
    assert e["title"] == "📝 招待の登録"
    assert fields(e) == {
        "招待された人": "<@2> (2)", "招待した人": "<@1> (1)", "登録のしかた": "本人が選んで招待した人が承認",
        "状態": "承認待ち", "入界": "まだ", "アカウント作成日": f"<t:{int(created.timestamp())}:f>", "サーバー参加日": "不明",
    }
    e = views.referral_log_embed("established", 2, 1, gender="female", bonus_days=0).to_dict()
    assert (e["title"], fields(e)["性別"], fields(e)["のびた評価期間"]) == ("🤝 招待の成立", "女性", "なし")
    e = views.referral_log_embed("admin_cancel", 2, 1, status="established", reverted_days=3, by="ダッシュボードから取り消し").to_dict()
    assert fields(e) == {"招待された人": "<@2> (2)", "招待した人": "<@1> (1)", "取り消す前の状態": "成立",
                         "戻した評価期間": "-3日", "操作": "ダッシュボードから取り消し"}
    assert "登録のしかた" not in fields(views.referral_log_embed("cancel", 2, 1, status="pending").to_dict())


class Interaction:
    def __init__(self, bot, guild, user, in_dm=False):
        from tests.fakes import FakeResponse
        self.client, self.user, self.response = bot, user, FakeResponse()
        self.guild = None if in_dm else guild


@pytest.fixture
def captured(monkeypatch):
    logs = []

    async def fake_log(bot, guild, log_type, embed):
        e = embed.to_dict()
        logs.append((log_type, e["title"], fields(e)))

    async def no_dm(user, **kwargs):
        return None
    monkeypatch.setattr(views, "send_log", fake_log)
    monkeypatch.setattr(views, "_notify", no_dm)
    return logs


def choose(bot, guild, invitee, inviter):
    view = views.InviterSelectView()
    view.choose._values = [inviter]
    inter = Interaction(bot, guild, invitee)
    run(view.choose.callback(inter))
    return inter


@requires_db
def test_logs_for_approve_flow(db, guild_id, bot, captured):
    set_settings(guild_id, mode="approve")
    inviter, invitee = member(guild_id, 1), member(guild_id, 2, TEMP, MALE)
    invitee.created_at = invitee.joined_at = None
    guild = Guild(guild_id, inviter, invitee)
    bot.get_guild = lambda gid: guild if gid == guild_id else None
    choose(bot, guild, invitee, inviter)
    assert captured[-1][:2] == ("referral", "📝 招待の登録")
    assert {k: captured[-1][2][k] for k in ("招待された人", "招待した人", "登録のしかた", "状態", "入界")} == {
        "招待された人": "<@2> (2)", "招待した人": "<@1> (1)", "登録のしかた": "本人が選んで招待した人が承認", "状態": "承認待ち", "入界": "入界済み"}

    # DM で承認 → 承認と成立のログ
    run(views.DecisionButton("ok", invitee.id, guild_id).callback(Interaction(bot, guild, inviter, in_dm=True)))
    assert [(t, title) for t, title, _ in captured[1:]] == [("referral", "✅ 招待の承認"), ("referral", "🤝 招待の成立")]
    assert captured[1][2]["操作"] == "<@1> が承認（DM）" and captured[1][2]["入界"] == "入界済み"
    assert (captured[2][2]["性別"], captured[2][2]["のびた評価期間"]) == ("男性", "なし")


@requires_db
def test_logs_for_decline_and_cancel(db, guild_id, bot, captured):
    set_settings(guild_id, mode="approve")
    inviter, invitee = member(guild_id, 1), member(guild_id, 2)
    guild = Guild(guild_id, inviter, invitee)
    choose(bot, guild, invitee, inviter)
    run(views.DecisionButton("ng", invitee.id).callback(Interaction(bot, guild, inviter)))
    assert captured[-1][1:] == ("🚫 招待のお断り", {"招待された人": "<@2> (2)", "招待した人": "<@1> (1)", "操作": "<@1> が「心当たりがない」と回答"})

    set_settings(guild_id, mode="select")
    choose(bot, guild, invitee, inviter)
    assert (captured[-1][2]["登録のしかた"], captured[-1][2]["状態"], captured[-1][2]["入界"]) == ("本人が選ぶだけ", "入界待ち", "まだ")
    inter = Interaction(bot, guild, invitee)
    run(views.ReferralPanelView().cancel.callback(inter))
    assert captured[-1][1:] == ("↩️ 登録の取り消し（本人）", {"招待された人": "<@2> (2)", "招待した人": "<@1> (1)", "取り消す前の状態": "入界待ち"})

    # 断られた・取り消せなかったときはログを出さない
    n = len(captured)
    run(views.ReferralPanelView().cancel.callback(Interaction(bot, guild, invitee)))
    run(views.DecisionButton("ng", invitee.id).callback(Interaction(bot, guild, inviter)))
    assert len(captured) == n


@requires_db
def test_select_mode_register_logs_register_then_established(db, guild_id, bot, captured):
    set_settings(guild_id, mode="select")
    inviter, invitee = member(guild_id, 1), member(guild_id, 2, TEMP)
    choose(bot, Guild(guild_id, inviter, invitee), invitee, inviter)
    assert [title for _, title, _ in captured] == ["📝 招待の登録", "🤝 招待の成立"]
    assert captured[0][2]["状態"] == "入界待ち"


def test_dashboard_cancel_log_from_ipc(captured):
    """IPC（cogs/ipc.py）がダッシュボードの依頼を受けて、運営の取り消しを記録する。"""
    import inspect

    import cogs.ipc
    from cogs.referral import log_admin_cancel
    assert "from cogs.referral import log_admin_cancel" in inspect.getsource(cogs.ipc)
    run(log_admin_cancel(FakeBot(), Guild(5), "referral_admin_cancel:2:1:established:3"))
    assert captured == [("referral", "🗑️ 招待の取り消し（運営）", {
        "招待された人": "<@2> (2)", "招待した人": "<@1> (1)", "取り消す前の状態": "成立", "戻した評価期間": "-3日", "操作": "ダッシュボードから取り消し"})]
