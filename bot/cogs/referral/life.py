"""評価期間の残り日数（1日ごとに減る）と、招待ボーナスの計算。Discord に触らない計算だけを置く。"""
import datetime

JST = datetime.timezone(datetime.timedelta(hours=9))


def to_jst_date(dt) -> datetime.date:
    """DB の日時を日本の日付に。タイムゾーンなしの値は日本時間として扱う（評価期間の保存の仕方に合わせる）。"""
    if dt.tzinfo is not None:
        dt = dt.astimezone(JST)
    return dt.date()


def today_jst() -> datetime.date:
    return datetime.datetime.now(JST).date()


def life_summary(period: dict, initial_days: int, invite_days: int, today: datetime.date) -> dict:
    """評価期間の残り日数と内訳。日付で数えるので、日付が変わるたびに1日ずつ減る。

    total: 開始日から終了日までの日数（初期 + 招待 + 調整）
    adjust: 運営が /評価 期間変更 などで足し引きした日数（total から初期と招待を引いた残り）
    """
    start = to_jst_date(period["start_time"])
    end = to_jst_date(period["end_time"])
    total = (end - start).days
    return {
        "start": start,
        "end": end,
        "total": total,
        "initial": initial_days,
        "invite": invite_days,
        "adjust": total - initial_days - invite_days,
        "remaining": max(0, (end - max(today, start)).days),
        "elapsed": min(total, max(0, (today - start).days)),
        "started": today >= start,
        "finished": today >= end,
    }


def progress_bar(elapsed: int, total: int, width: int = 10) -> str:
    """残りの割合を ■（残り）と □（経過）で表す。"""
    if total <= 0:
        return "□" * width
    left = round(width * max(0, total - elapsed) / total)
    return "■" * left + "□" * (width - left)


def gender_of(role_ids: set[int], settings: dict) -> str:
    """招待された人の性別をロールで決める（両方あるときは女性のロールを優先）。"""
    if role_ids & set(settings["female_role_ids"]):
        return "female"
    if role_ids & set(settings["male_role_ids"]):
        return "male"
    return "other"


def bonus_days_for(gender: str, settings: dict, already_given: int) -> int:
    """招待1人ぶんで延ばす日数。これまでに延ばした合計が上限（max_bonus_days）を超えないようにする。"""
    days = settings.get(f"{gender}_days", 0)
    return max(0, min(days, settings["max_bonus_days"] - already_given))


def rewards_due(settings: dict, invitee_id: int, established_count: int) -> list[dict]:
    """成立したときに払う報酬の候補（払い済みかは呼ぶ側が記録で確かめる）。

    milestone は届いた段階をすべて返す（後から段階を足したときも、届いていれば払う）。
    """
    if not settings.get("reward_enabled"):
        return []
    if settings["reward_mode"] == "milestone":
        return [{"kind": "milestone", "key": m["count"], "amount": m["amount"]}
                for m in settings["reward_milestones"] if m["count"] <= established_count]
    if settings["reward_per_person"] > 0:
        return [{"kind": "person", "key": invitee_id, "amount": settings["reward_per_person"]}]
    return []


GENDER_LABELS = {"male": "男性", "female": "女性", "other": "その他"}
STATUS_LABELS = {"pending": "承認待ち", "approved": "入界待ち", "established": "成立"}
