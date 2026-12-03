"""招待の登録・承認・成立と、評価期間（残り日数）の情報をまとめる処理。Discord の画面は views.py。"""
import asyncio

import database
from helpers import is_main_or_sub_member, is_new_member

from . import life, store

_locks: dict[int, asyncio.Lock] = {}


def _lock(guild_id: int) -> asyncio.Lock:
    """同じサーバーで成立が同時に起きても、延長の上限を超えないように順番に処理する。"""
    return _locks.setdefault(guild_id, asyncio.Lock())


def has_entered(bot, member) -> bool:
    """入界済み（仮メンか本メン・サブメンのロールがある）か。"""
    return bool(member) and (is_new_member(bot, member) or is_main_or_sub_member(bot, member))


def check_register(invitee, inviter) -> str | None:
    """招待してくれた人として選べない相手なら理由を返す。"""
    if inviter is None:
        return "そのメンバーはこのサーバーにいません。"
    if inviter.bot:
        return "Bot は選べません。"
    if inviter.id == invitee.id:
        return "自分自身は選べません。"
    return None


async def register(bot, guild, invitee, inviter) -> dict:
    """招待された人が「招待してくれた人」を登録する（1回だけ）。

    返り値の status: pending（承認待ち） / approved（入界待ち） / established（すでに入界済みなので成立）。
    error があれば登録していない。
    """
    error = check_register(invitee, inviter)
    if error:
        return {"error": error}
    settings = await store.load_settings(guild.id)
    if not settings["enabled"]:
        return {"error": "招待の登録は現在受け付けていません。"}
    status = "pending" if settings["mode"] == "approve" else "approved"
    if not await store.create_referral(guild.id, invitee.id, inviter.id, status):
        return {"error": "招待してくれた人はすでに登録済みです（登録は1回だけです）。"}
    result = {"status": status}
    if status == "approved":
        done = await establish_if_ready(bot, guild, invitee)
        if done:
            result.update(status="established", bonus_days=done["bonus_days"], done=done)
    return result


async def approve(bot, guild, inviter_id: int, invitee_id: int) -> dict:
    """招待した人が承認する。招待された人がもう入界していれば、そのまま成立させる。"""
    ref = await store.get_referral(guild.id, invitee_id)
    if not ref or ref["inviter_id"] != inviter_id:
        return {"error": "この招待は取り消されたか、見つかりません。"}
    if ref["status"] != "pending":
        return {"error": "この招待はすでに承認済みです。"}
    await store.set_status(guild.id, invitee_id, "pending", "approved")
    result = {"status": "approved"}
    invitee = guild.get_member(invitee_id)
    done = await establish_if_ready(bot, guild, invitee)
    if done:
        result.update(status="established", bonus_days=done["bonus_days"], done=done)
    return result


async def decline(guild_id: int, inviter_id: int, invitee_id: int) -> bool:
    """招待した人が断る（承認待ちのものだけ）。"""
    ref = await store.get_referral(guild_id, invitee_id)
    if not ref or ref["inviter_id"] != inviter_id or ref["status"] != "pending":
        return False
    return await store.delete_unestablished(guild_id, invitee_id, inviter_id)


async def cancel(guild_id: int, invitee_id: int) -> dict:
    """招待された人が自分の登録を取り消す（成立前だけ）。"""
    ref = await store.get_referral(guild_id, invitee_id)
    if not ref:
        return {"error": "まだ招待してくれた人を登録していません。"}
    if ref["status"] == "established":
        return {"error": "招待はもう成立しているので取り消せません。"}
    await store.delete_unestablished(guild_id, invitee_id)
    return {"inviter_id": ref["inviter_id"], "status": ref["status"]}


async def establish_if_ready(bot, guild, member) -> dict | None:
    """承認済みの招待があり、本人が入界済みなら成立させて招待した人の評価期間を延ばす。成立しなければ None。"""
    if member is None or not has_entered(bot, member):
        return None
    async with _lock(guild.id):
        ref = await store.get_referral(guild.id, member.id)
        if not ref or ref["status"] != "approved":
            return None
        settings = await store.load_settings(guild.id)
        gender = life.gender_of({r.id for r in member.roles}, settings)
        given = sum(r["bonus_days"] for r in await store.list_by_inviter(guild.id, ref["inviter_id"]) if r["status"] == "established")
        bonus = life.bonus_days_for(gender, settings, given)
        # 延ばせるのは評価期間中の人だけ（もう終わった人・期間の無い人は記録だけ残す）
        period = await database.get_evaluation_period(guild.id, ref["inviter_id"])
        if not period or life.to_jst_date(period["end_time"]) <= life.today_jst():
            bonus = 0
        if not await store.mark_established(guild.id, member.id, gender, bonus):
            return None
        if bonus:
            await database.extend_evaluation_period(guild.id, ref["inviter_id"], bonus)
        rewards = await pay_rewards(guild.id, ref["inviter_id"], member.id, settings)
        return {"inviter_id": ref["inviter_id"], "gender": gender, "bonus_days": bonus, "rewards": rewards}


async def pay_rewards(guild_id: int, inviter_id: int, invitee_id: int, settings: dict) -> list[dict]:
    """成立したときの通貨の報酬を払う。払ったものを返す（count: 成立人数、balance: 払った後の残高）。"""
    if not settings.get("reward_enabled"):
        return []
    count = sum(1 for r in await store.list_by_inviter(guild_id, inviter_id) if r["status"] == "established")
    paid = []
    for reward in life.rewards_due(settings, invitee_id, count):
        if await store.claim_reward(guild_id, inviter_id, reward["kind"], reward["key"], reward["amount"]):
            balance = await database.add_balance(guild_id, inviter_id, reward["amount"])
            paid.append({**reward, "count": count, "balance": balance})
    return paid


async def life_info(bot, guild_id: int, user_id: int, initial_days: int) -> dict:
    """本人の評価期間と招待の状況。"""
    period = await database.get_evaluation_period(guild_id, user_id)
    invites = await store.list_by_inviter(guild_id, user_id)
    established = [r for r in invites if r["status"] == "established"]
    invite_days = sum(r["bonus_days"] for r in established)
    counts = {g: sum(1 for r in established if r["gender"] == g) for g in life.GENDER_LABELS}
    return {
        "life": life.life_summary(period, initial_days, invite_days, life.today_jst()) if period else None,
        "invite_days": invite_days,
        "counts": counts,
        "established": len(established),
        "waiting": len(invites) - len(established),
        "invited_by": await store.get_referral(guild_id, user_id),
        "reward_total": await store.reward_total(guild_id, user_id),
    }
