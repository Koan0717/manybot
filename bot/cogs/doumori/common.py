"""どう森機能で共通に使う定数と表示・権限の関数。"""
import re
import discord
from doumori import db
from doumori.data import BUG_LIST, FISH_LIST
from helpers import get_setting


FOOTER = "🍃 どうぶつの森林"


ALL_CREATURES = {c["id"]: c for c in FISH_LIST + BUG_LIST}


CATEGORY = {
    "fish": {"list": FISH_LIST, "name": "魚", "item": "fishing_rod", "item_name": "つりざお", "emoji": "🎣"},
    "bug": {"list": BUG_LIST, "name": "虫", "item": "bug_net", "item_name": "虫取り網", "emoji": "🦋"},
}


RARITY_COLORS = {"RARE": "#3498DB", "SUPER_RARE": "#9B59B6", "LEGENDARY": "#F1C40F"}


SLOT_EMOJIS = [
    "1️⃣", "2️⃣", "3️⃣", "4️⃣", "5️⃣", "6️⃣", "7️⃣", "8️⃣", "9️⃣", "🔟",
    "⑪", "⑫", "⑬", "⑭", "⑮", "⑯", "⑰", "⑱", "⑲", "⑳",
    "㉑", "㉒", "㉓", "㉔", "㉕", "㉖", "㉗", "㉘", "㉙", "㉚",
]


DISABLED_MESSAGE = (
    "🍃 このサーバーではどう森機能が有効になっていません。\n"
    "運営の方はダッシュボードの「どう森BOT」→ 基本設定で有効にしてください。"
)


# ───────────────────────── 共通ヘルパー ─────────────────────────
def color_of(hex_text: str, default: int = 0x2ECC71) -> discord.Color:
    try:
        return discord.Color(int(str(hex_text).lstrip("#"), 16))
    except (TypeError, ValueError):
        return discord.Color(default)


def base_embed(title: str, description: str = None, color: str = "#2ECC71") -> discord.Embed:
    embed = discord.Embed(title=title, description=description, color=color_of(color))
    embed.set_footer(text=FOOTER)
    embed.timestamp = discord.utils.utcnow()
    return embed


def progress_bar(current: int, total: int, length: int = 10) -> str:
    total = max(1, total)
    percent = max(0, min(100, current * 100 // total))
    filled = max(0, min(length, round(length * current / total)))
    return f"`[{'█' * filled}{'░' * (length - filled)}]` **{percent}%** ({current}/{total})"


def currency_name(bot, guild_id: int) -> str:
    try:
        return get_setting(bot, "CURRENCY_NAME", guild_id) or "コイン"
    except Exception:
        return "コイン"


def _strip_symbols(name: str) -> str:
    return re.sub(r"^[^\w]+", "", name.strip())


def resolve_rank(member, default_level: int, ranks: list[dict]) -> dict:
    """メンバーの「新規住人 / 住人 / 常連住人 / 人気住人」ロールから階級を判定する（ロールが無ければ DB の階級）"""
    if isinstance(member, discord.Member):
        names = [r.name for r in member.roles]

        def find(pred):
            return next((n for n in names if pred(n)), None)

        hit = find(lambda n: "人気住人" in n or "人気住民" in n)
        if hit:
            return {"level": 4, "name": "🌟 人気住人", "color": "#FFD700"}
        hit = find(lambda n: "常連住人" in n or "常連住民" in n)
        if hit:
            return {"level": 3, "name": "☕ 常連住人", "color": "#E67E22"}
        hit = find(lambda n: "新規住人" in n or "新規住民" in n)
        if hit:
            return {"level": 1, "name": "🌱 新規住人", "color": "#A8E6CF"}

        def is_citizen(n):
            if any(k in n for k in ("新規", "常連", "人気")) or ("住人" not in n and "住民" not in n):
                return False
            return _strip_symbols(n) in ("住人", "住民", "住人ロール", "住民ロール")

        if find(is_citizen):
            return {"level": 2, "name": "🏠 住人", "color": "#3498DB"}

    rank = next((r for r in ranks if r["level"] == default_level), ranks[0] if ranks else None)
    if not rank:
        return {"level": 1, "name": "🌱 新規住人", "color": "#A8E6CF"}
    return {"level": rank["level"], "name": rank["name"], "color": rank["color"]}


async def check_permission(member, guild_id: int, perm_type: str = "admin") -> bool:
    """サーバー管理者・管理者ロール、または機能ごとの担当ロールを持っているか"""
    if not isinstance(member, discord.Member):
        return False
    perms = member.guild_permissions
    if perms.administrator or perms.manage_guild:
        return True
    if perm_type == "mission_staff" and perms.manage_messages:
        return True
    settings = await db.get_settings(guild_id)
    role_ids = {str(r.id) for r in member.roles}

    def has(key):
        values = settings.get(key) or []
        return isinstance(values, list) and any(str(v) in role_ids for v in values)

    if has("admin_role_ids"):
        return True
    key = {"mile_grant": "mile_grant_role_ids", "ticket_grant": "ticket_grant_role_ids",
           "mission_staff": "mission_staff_role_ids"}.get(perm_type)
    return bool(key and has(key))


async def defer(interaction: discord.Interaction, ephemeral: bool):
    if not interaction.response.is_done():
        await interaction.response.defer(ephemeral=ephemeral, thinking=True)


async def send(interaction: discord.Interaction, ephemeral: bool = False, **kwargs):
    if interaction.response.is_done():
        return await interaction.followup.send(ephemeral=ephemeral, wait=True, **kwargs)
    await interaction.response.send_message(ephemeral=ephemeral, **kwargs)
    return await interaction.original_response()


async def resident_card_embed(guild: discord.Guild, user: discord.abc.User, member=None) -> discord.Embed:
    miles = await db.get_user_miles(guild.id, user.id)
    ranks = await db.get_ranks(guild.id)
    rank = resolve_rank(member, miles["rank_level"] or 1, ranks)
    embed = base_embed("🃏 住民カード", "━━━━━━━━━━━━━━━━━━", rank["color"])
    embed.set_thumbnail(url=user.display_avatar.url)
    embed.add_field(name="👤 名前", value=f"**{user.display_name}**", inline=True)
    embed.add_field(name="⭐ 階級", value=f"**{rank['name']}**", inline=True)
    embed.add_field(name="📈 ミッション達成", value=f"**＋{miles['mission_count'] or 0}** 回", inline=True)
    embed.add_field(name="💰 ポイント (マイル)", value=f"**{(miles['miles'] or 0):,}** pt", inline=True)
    embed.add_field(name="🏆 累計ミッション", value=f"**{miles['total_mission_count'] or 0}** 回", inline=True)
    embed.set_footer(text=f"ステップアップ住民証 | 住民ID: {user.id}")
    return embed


async def award_completion_role(guild: discord.Guild, member, category: str, settings: dict) -> str | None:
    """図鑑を全種そろえたら限定ロールを作成・付与する。付与したロール名を返す"""
    if not isinstance(member, discord.Member):
        return None
    caught = {c["creature_id"] for c in await db.get_collection(guild.id, member.id, category)}
    if len(caught) < len(CATEGORY[category]["list"]):
        return None
    name = str(settings.get(f"{category}_completion_role_name") or db.DEFAULT_SETTINGS[f"{category}_completion_role_name"])
    try:
        role = discord.utils.get(guild.roles, name=name)
        if role is None:
            role = await guild.create_role(
                name=name, color=color_of(settings.get(f"{category}_completion_role_color"), 0xFFD700),
                hoist=True, reason=f"図鑑コンプリート自動報酬ロール ({category})",
            )
        if role not in member.roles:
            await member.add_roles(role, reason="図鑑コンプリート")
            return name
    except discord.HTTPException as e:
        print(f"[Doumori] completion role failed ({category}): {e}")
    return None
