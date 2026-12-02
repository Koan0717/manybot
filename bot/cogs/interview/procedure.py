"""入界手続きの本体（名前変更・ロール付け替え・初期発行・記録・ログ）と、ロールの事前確認。"""
import asyncio
import discord
import database
from helpers import get_setting, get_entry_grant_roles, get_entry_remove_roles, send_log

from .entries import has_entry, save_entry
from .intro import repost_self_intro


# 名前の被り確認から入界完了までをサーバーごとに直列化し、同時に同じ名前で通らないようにする
_entry_locks: dict[int, asyncio.Lock] = {}


async def complete_entry(bot, guild: discord.Guild, member: discord.Member, *, name: str, reading: str | None = None, interviewer: discord.Member | None = None) -> dict:
    """入界手続きの本体（名前変更・ロール付け替え・初期発行・記録・面接官ログ・自己紹介の転載）。

    出戻り（初期発行済み、または以前に入界の記録がある人）には初期通貨を配らず、面接官ログに配布失敗として残す。
    初期発行自動の設定「入界時に初期発行する」(ENTRY_INITIAL_ISSUE_ENABLED) が OFF のときは誰にも初期発行しない。"""
    new_roles = get_entry_grant_roles(bot, guild)
    remove_roles = _entry_remove_roles(bot, guild, new_roles)
    reason = f"面接官入界許可 (面接官: {interviewer.display_name})" if interviewer else "入界手続き（自己申告）"
    currency_name = get_setting(bot, "CURRENCY_NAME", guild.id) or "コイン"
    issue_enabled = get_setting(bot, "ENTRY_INITIAL_ISSUE_ENABLED", guild.id) not in (False, "false")
    result = {"roles_ok": True, "issued": None, "returnee": False, "issue_disabled": not issue_enabled, "intro": None}

    try:
        await member.edit(nick=name, reason=reason)
        result["nick"] = f"✅ 「{name}」に変更"
    except discord.Forbidden:
        result["nick"] = "⚠️ 権限不足のため変更できませんでした（Botの「ニックネームの管理」権限と、対象者のロール順位を確認してください）"
    except discord.HTTPException as e:
        result["nick"] = f"❌ 変更に失敗しました: {e}"

    roles_to_add = [r for r in new_roles if r not in member.roles]
    if roles_to_add:
        try:
            await member.add_roles(*roles_to_add, reason=reason)
            result["roles"] = "✅ " + "、".join(r.name for r in roles_to_add) + " を付与"
        except discord.HTTPException:
            result["roles_ok"] = False
            result["roles"] = "❌ 付与できませんでした（Botのロール順位と「ロールの管理」権限を確認してください）"
    else:
        result["roles"] = "✅ 付与済み"

    roles_to_remove = [r for r in remove_roles if r in member.roles]
    removed_names = "、".join(f"「{r.name}」" for r in roles_to_remove)
    if roles_to_remove and result["roles_ok"]:
        try:
            await member.remove_roles(*roles_to_remove, reason=reason)
            result["pending"] = f"✅ {removed_names}を外しました"
        except discord.HTTPException:
            result["pending"] = f"⚠️ {removed_names}を外せませんでした（Botのロールを上に移動してください）"
    elif roles_to_remove:
        result["pending"] = "⏸️ ロール付与に失敗したため外していません"
    else:
        result["pending"] = "✅ 外すロールは付いていません"

    if result["roles_ok"]:
        result["returnee"] = await database.check_initial_issued(guild.id, member.id) or await has_entry(guild.id, member.id)
        if not result["returnee"] and issue_enabled:
            initial_coins = get_setting(bot, "INITIAL_COINS", guild.id) or 30000
            await database.add_balance(guild.id, member.id, initial_coins)
            await database.mark_initial_issued(guild.id, member.id)
            result["issued"] = initial_coins

            embed_log = discord.Embed(
                title="🪙 初期給与 (面接官許可)" if interviewer else "🪙 初期給与 (自己入界)",
                description="面接官による入界許可に伴い、初期給与が発行されました。" if interviewer else "新規ユーザーの自己入界手続きに伴い、初期給与が発行されました。",
                color=discord.Color.gold(),
                timestamp=discord.utils.utcnow()
            )
            if interviewer:
                embed_log.add_field(name="面接官", value=f"{interviewer.mention} ({interviewer.id})", inline=True)
            embed_log.add_field(name="対象者", value=f"{member.mention} ({member.id})", inline=True)
            embed_log.add_field(name="発行額", value=f"{initial_coins:,} {currency_name}", inline=True)
            await send_log(bot, guild, "currency", embed_log)

        await save_entry(guild.id, member.id, name, reading, interviewer.id if interviewer else None)
        result["intro"] = await repost_self_intro(bot, guild, member)

    balance = await database.get_balance(guild.id, member.id)
    result["balance"] = balance

    # 面接官ログ（ロールの付け替えができたか・初期発行・残高）
    embed = discord.Embed(
        title="📝 面接官アクション: 入界許可" if interviewer else "📝 入界手続き（自己申告）",
        description=("面接官による入界許可アクションが実行されました。" if interviewer else "入界パネルから自己申告で入界手続きが行われました。")
                    + ("" if result["roles_ok"] else "\n⚠️ **ロールの付け替えに失敗したため、手続きは完了していません。**"),
        color=discord.Color.purple() if result["roles_ok"] else discord.Color.red(),
        timestamp=discord.utils.utcnow()
    )
    if interviewer:
        embed.add_field(name="面接官", value=f"{interviewer.mention} (ID: {interviewer.id})", inline=False)
        embed.add_field(name="許可されたユーザー", value=f"{member.mention} (ID: {member.id})", inline=False)
    else:
        embed.add_field(name="対象者", value=f"{member.mention} (ID: {member.id})", inline=False)
    embed.add_field(name="名前", value=name, inline=True)
    if reading:
        embed.add_field(name="よみかた", value=reading, inline=True)
    embed.add_field(name="名前変更", value=result["nick"], inline=False)
    embed.add_field(name="ロール付与", value=result["roles"], inline=False)
    embed.add_field(name="待機ロール", value=result["pending"], inline=False)
    if result["issued"] is not None:
        embed.add_field(name="初期発行", value=f"✅ {result['issued']:,} {currency_name} を発行", inline=False)
    elif result["issue_disabled"] and result["roles_ok"]:
        embed.add_field(name="初期発行", value="⏸️ 入界時の初期発行がOFFに設定されているため発行していません", inline=False)
    elif result["returnee"]:
        embed.add_field(name="初期発行", value="❌ 配布失敗：出戻り（初期発行済み・入界済み）のため配布していません", inline=False)
    else:
        embed.add_field(name="初期発行", value="⏸️ 手続きが完了していないため配布していません", inline=False)
    embed.add_field(name="現在の残高", value=f"{balance:,} {currency_name}", inline=False)
    if result["intro"]:
        embed.add_field(name="自己紹介の転載", value=result["intro"], inline=False)

    if interviewer and result["roles_ok"]:
        await database.add_interviewer_log(interviewer.id, member.id, guild.id)
        interviewer_count = await database.get_interviewer_count(interviewer.id, guild_id=guild.id)
        vc_name = "❌ VC未接続"
        if interviewer.voice and interviewer.voice.channel:
            vc_name = f"🔊 {interviewer.voice.channel.name}"
        embed.add_field(name="実行場所", value=vc_name, inline=True)
        embed.add_field(name="対応実績", value=f"累計 {interviewer_count} 人目の対応", inline=True)

    await send_log(bot, guild, "interviewer", embed)
    return result


def _entry_remove_roles(bot, guild: discord.Guild, new_roles: list[discord.Role]) -> list[discord.Role]:
    """入界手続きで外すロール（付与するロールと同じものは外さない）。"""
    return [r for r in get_entry_remove_roles(bot, guild) if r not in new_roles]


def _role_preflight_error(guild: discord.Guild, new_roles: list[discord.Role], remove_roles: list[discord.Role]) -> str | None:
    me = guild.me
    if not me.guild_permissions.manage_roles:
        return (
            "❌ **Botの権限不足エラー**:\n"
            "Botに「**ロールの管理**」権限が付与されていません。\n"
            "サーバー設定 > ロール > Botのロール で「ロールの管理」権限をONにしてください。"
        )
    higher_roles = [r for r in new_roles if r >= me.top_role]
    if higher_roles:
        role_names = "、".join([f"「**{r.name}**」" for r in higher_roles])
        return (
            f"❌ **ロール順位エラー (403 Forbidden)**:\n"
            f"付与対象のロール {role_names} がBotの最上位ロール（**{me.top_role.name}**）以上の位置にあります。\n"
            f"Discordの【サーバー設定】>【ロール】一覧で、**Botのロールを付与対象ロールよりも上にドラッグして移動**してください。"
        )
    higher_remove = [r for r in remove_roles if r >= me.top_role]
    if higher_remove:
        role_names = "、".join([f"「**{r.name}**」" for r in higher_remove])
        return (
            f"❌ **ロール順位エラー (403 Forbidden)**:\n"
            f"剥奪対象のロール {role_names} がBotの最上位ロール（**{me.top_role.name}**）以上の位置にあります。\n"
            f"Discordの【サーバー設定】>【ロール】一覧で、**Botのロールを剥奪対象ロールよりも上にドラッグして移動**してください。"
        )
    return None


SELF_APPLY_DISABLED_TEXT = "⏸️ 現在、自己申告での入界手続きは停止しています。面接官の案内をお待ちください。"
