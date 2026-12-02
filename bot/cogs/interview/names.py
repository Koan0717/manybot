"""名前・よみかたの文字の判定と、サーバー内での被りの確認。"""
import re
import unicodedata
import discord
from helpers import get_setting

from .entries import get_entries


# 名前・よみかたは NFKC で揃えてから判定する（半角カナ・全角数字なども同じ文字として扱う）
# 名前: 漢字・ひらがな・カタカナ（ー を含む）・数字・「・」 / よみかた: ひらがな（伸ばし棒「ー」も可）
NAME_PATTERN = re.compile(r"^[0-9々ぁ-ゖゝゞァ-ヾ㐀-䶿一-鿿豈-﫿]+$")


READING_PATTERN = re.compile(r"^[ぁ-ゖゝゞー]+$")
NAME_RULE_TEXT = (
    "・名前に使えるのは「漢字・ひらがな・カタカナ・数字・『・』」だけです。\n"
    "・よみかたに使えるのは「ひらがな」だけです。\n"
    "（記号・特殊文字・英字・ハングル・空白は使えません）\n"
    "例: 名前「東京都・世田谷区」 よみかた「とうきょうとせたがやく」"
)


def normalize_name(text: str | None) -> str:
    return unicodedata.normalize("NFKC", text or "").strip()


def _name_key(text: str | None) -> str:
    return normalize_name(text).casefold()


def _to_int(value) -> int | None:
    try:
        return int(value)
    except (TypeError, ValueError):
        return None


def _id_list(value) -> list[int]:
    if value is None:
        return []
    if not isinstance(value, list):
        value = [value]
    return [i for i in (_to_int(v) for v in value) if i]


def is_self_apply_enabled(bot, guild_id: int) -> bool:
    return get_setting(bot, "INTERVIEW_SELF_APPLY_ENABLED", guild_id) not in (False, "false", "False", 0)


async def find_name_conflict(guild: discord.Guild, user: discord.Member, name: str, reading: str | None = None, pending_role: discord.Role | None = None) -> str | None:
    """名前・よみかたが完全一致で既に使われていれば、その説明を返す。

    名前はサーバー内のメンバー（入界待機者は除く）の表示名と比べる。
    よみかたは入界時に登録されたものと比べる（サーバーにいない人の登録は空いたものとして扱う）。"""
    key = _name_key(name)
    for member in guild.members:
        if member.id == user.id or member.bot:
            continue
        if pending_role and pending_role in member.roles:
            continue
        if key in {_name_key(member.nick), _name_key(member.display_name), _name_key(member.global_name), _name_key(member.name)}:
            return f"名前「{name}」は、すでにサーバー内で {member.mention} が使っています。"

    if reading:
        reading_key = _name_key(reading)
        for entry in await get_entries(guild.id):
            if entry["user_id"] == user.id or not entry.get("reading"):
                continue
            holder = guild.get_member(entry["user_id"])
            if holder and _name_key(entry["reading"]) == reading_key:
                return f"よみかた「{reading}」は、すでにサーバー内で {holder.mention}（{entry['name']}）が使っています。"
    return None
