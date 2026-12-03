"""招待と評価期間（cogs/referral）のテスト。本物の DB で、登録・承認・成立・取り消しと、招待した人の評価期間の延長、
残り日数の数え方（日付が変わるたびに1日へる）を確かめる。"""
import datetime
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


def set_settings(guild_id, **over):
    s = {**store.DEFAULT_SETTINGS, "male_role_ids": [MALE], "female_role_ids": [FEMALE], **over}

    async def go():
        p = await store.ensure_schema(guild_id)
        async with p.acquire() as conn:
            await conn.execute(
                '''INSERT INTO referral_settings VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
                   ON CONFLICT (guild_id) DO UPDATE SET enabled = $2, mode = $3, male_role_ids = $4, female_role_ids = $5,
                   male_days = $6, female_days = $7, other_days = $8, max_bonus_days = $9''',
                guild_id, s["enabled"], s["mode"], s["male_role_ids"], s["female_role_ids"],
                s["male_days"], s["female_days"], s["other_days"], s["max_bonus_days"],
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

    assert run(service.register(bot, guild, invitee, inviter)) == {"status": "approved"}
    assert run(service.establish_if_ready(bot, guild, invitee)) is None  # まだ入界していない
    invitee.roles.append(FakeRole(TEMP))
    assert run(service.establish_if_ready(bot, guild, invitee)) == {"inviter_id": 1, "gender": "female", "bonus_days": 3}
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

    assert run(service.register(bot, guild, invitee, inviter)) == {"status": "pending"}
    assert run(service.establish_if_ready(bot, guild, invitee)) is None  # 承認前は成立しない
    assert run(service.approve(bot, guild, other.id, invitee.id)) == {"error": "この招待は取り消されたか、見つかりません。"}
    assert run(service.decline(guild_id, other.id, invitee.id)) is False
    assert run(service.approve(bot, guild, inviter.id, invitee.id)) == {"status": "established", "bonus_days": 2}
    assert period_days(db, guild_id, inviter.id) == 16
    assert run(service.approve(bot, guild, inviter.id, invitee.id)) == {"error": "この招待はすでに承認済みです。"}


@requires_db
def test_decline_and_cancel_allow_registering_again(db, guild_id, bot):
    set_settings(guild_id, mode="approve")
    a, b, invitee = member(guild_id, 1), member(guild_id, 4), member(guild_id, 2)
    guild = Guild(guild_id, a, b, invitee)
    run(service.register(bot, guild, invitee, a))
    assert run(service.register(bot, guild, invitee, b)) == {"error": "招待してくれた人はすでに登録済みです（登録は1回だけです）。"}
    assert run(service.decline(guild_id, a.id, invitee.id)) is True
    assert run(service.register(bot, guild, invitee, b)) == {"status": "pending"}
    assert run(service.cancel(guild_id, invitee.id)) == {"inviter_id": b.id}
    assert run(service.cancel(guild_id, invitee.id)) == {"error": "まだ招待してくれた人を登録していません。"}

    set_settings(guild_id, mode="select")
    invitee.roles.append(FakeRole(TEMP))
    assert run(service.register(bot, guild, invitee, a)) == {"status": "established", "bonus_days": 0}  # a は評価期間なし
    assert run(service.cancel(guild_id, invitee.id)) == {"error": "招待はもう成立しているので取り消せません。"}
    assert run(service.decline(guild_id, a.id, invitee.id)) is False


@requires_db
def test_register_rejects_bad_targets_and_disabled(db, guild_id, bot):
    set_settings(guild_id)
    me = member(guild_id, 2)
    guild = Guild(guild_id, me)
    assert run(service.register(bot, guild, me, None)) == {"error": "そのメンバーはこのサーバーにいません。"}
    assert run(service.register(bot, guild, me, member(guild_id, 9, bot=True))) == {"error": "Bot は選べません。"}
    assert run(service.register(bot, guild, me, me)) == {"error": "自分自身は選べません。"}
    set_settings(guild_id, enabled=False)
    assert run(service.register(bot, guild, me, member(guild_id, 1))) == {"error": "招待の登録は現在受け付けていません。"}
    assert run(store.get_referral(guild_id, me.id)) is None


@requires_db
def test_bonus_stops_at_max_and_ended_period_gets_none(db, guild_id, bot):
    set_settings(guild_id, mode="select", max_bonus_days=4)
    inviter = member(guild_id, 1, TEMP)
    invitees = [member(guild_id, 100 + i, FEMALE, TEMP) for i in range(3)]
    guild = Guild(guild_id, inviter, *invitees)
    start_period(db, guild_id, inviter.id)
    got = [run(service.register(bot, guild, m, inviter)).get("bonus_days") for m in invitees]
    assert got == [3, 1, 0]
    assert period_days(db, guild_id, inviter.id) == 18
    assert run(store.ranking(guild_id)) == [{"inviter_id": 1, "count": 3, "male": 0, "female": 3, "other": 0, "days": 4}]

    # 評価期間がもう終わった人は延ばさない
    ended = member(guild_id, 5)
    start_period(db, guild_id, ended.id, days=3, start=datetime.datetime.now(JST) - datetime.timedelta(days=10))
    late = member(guild_id, 200, MALE, TEMP)
    guild.members.update({5: ended, 200: late})
    assert run(service.register(bot, guild, late, ended)) == {"status": "established", "bonus_days": 0}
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
