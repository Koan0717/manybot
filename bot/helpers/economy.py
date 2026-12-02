"""部屋の料金、ランク対象チャンネル、VC コイン、レベル報酬。"""
import discord
import database

from .settings import get_room_settings, get_setting
from .roles import has_admin_role, is_downgrade_member, is_free_inn_member, is_main_or_sub_member, is_new_member, is_violator_member


def get_room_price(bot, user: discord.Member, room_type: str, duration: int) -> int:
    """汎用的なルーム料金計算関数。ロール別特別料金が有効な場合はそれを優先する。"""
    if room_type == "高級宿" and duration == 0:
        if is_main_or_sub_member(bot, user) or has_admin_role(bot, user):
            return 0
        return -1 # Should not happen usually, caught before

    if room_type == "宿" and is_free_inn_member(bot, user):
        return 0

    if room_type == "宿" and get_setting(bot, "ENABLE_FREE_INN_MAIN_SUB") and is_main_or_sub_member(bot, user):
        return 0

    guild_id = user.guild.id if user and hasattr(user, "guild") else None
    base_price = get_room_settings(bot, guild_id).get(room_type, {}).get(duration, {}).get("price", 0)
    all_role_prices = getattr(bot, "role_room_prices", {})
    role_prices = all_role_prices.get(guild_id)
    if role_prices is None:
        role_prices = all_role_prices.get('default', {})

    # 1. 違反者
    if get_setting(bot, "ENABLE_PRICE_VIOLATOR") and is_violator_member(bot, user):
        custom_price = role_prices.get(("VIOLATOR_ROLE", room_type, duration))
        if custom_price is not None:
            return custom_price

    # 2. 評価落ち
    if get_setting(bot, "ENABLE_PRICE_DOWNGRADE") and is_downgrade_member(bot, user):
        custom_price = role_prices.get(("DOWNGRADE_ROLE", room_type, duration))
        if custom_price is not None:
            return custom_price

    # 3. 仮メン
    if get_setting(bot, "ENABLE_PRICE_NEW_MEMBER") and is_new_member(bot, user):
        custom_price = role_prices.get(("NEW_MEMBER_ROLE", room_type, duration))
        if custom_price is not None:
            return custom_price

    # 4. 本メン・準メン
    if get_setting(bot, "ENABLE_PRICE_MAIN_SUB") and is_main_or_sub_member(bot, user):
        custom_price = role_prices.get(("MAIN_SUB_MEMBER_ROLE", room_type, duration))
        if custom_price is not None:
            return custom_price

    return base_price


def is_rank_eligible(bot, channel) -> bool:
    if not channel or not hasattr(channel, "guild") or not channel.guild:
        return False
    guild_id = channel.guild.id
    cfg = bot.get_rank_config(guild_id)
    whitelist_channels = cfg.get("whitelist", set())
    whitelist_categories = cfg.get("categories", set())
    blacklist_channels = cfg.get("blacklist", set())
    blacklist_categories = cfg.get("blacklist_categories", set())
    
    has_whitelist = len(whitelist_channels) > 0 or len(whitelist_categories) > 0
    has_blacklist = len(blacklist_channels) > 0 or len(blacklist_categories) > 0
    
    in_whitelist = (channel.id in whitelist_channels) or (channel.category and channel.category.id in whitelist_categories)
    in_blacklist = (channel.id in blacklist_channels) or (channel.category and channel.category.id in blacklist_categories)
    
    if not has_whitelist and not has_blacklist:
        return True
    elif not has_whitelist and has_blacklist:
        return not in_blacklist
    elif has_whitelist and not has_blacklist:
        return in_whitelist
    else:
        return in_whitelist and not in_blacklist


def _channel_in_scope(channel, whitelist_channels, whitelist_categories, blacklist_channels, blacklist_categories) -> bool:
    has_whitelist = len(whitelist_channels) > 0 or len(whitelist_categories) > 0
    has_blacklist = len(blacklist_channels) > 0 or len(blacklist_categories) > 0

    in_whitelist = (channel.id in whitelist_channels) or (channel.category and channel.category.id in whitelist_categories)
    in_blacklist = (channel.id in blacklist_channels) or (channel.category and channel.category.id in blacklist_categories)

    if not has_whitelist and not has_blacklist:
        return True
    elif not has_whitelist and has_blacklist:
        return not in_blacklist
    elif has_whitelist and not has_blacklist:
        return in_whitelist
    else:
        return in_whitelist and not in_blacklist


def get_effective_vc_coins_rate(bot, member, channel) -> float:
    """メンバーが指定VCに滞在した際の、1分あたりのVCコイン獲得レートを算出する。

    - use_common_reward が True の場合は全員共通のレートを返す。
    - False の場合はメンバーが持つ役職に紐づく獲得ルールを優先し、
      該当ルールが無ければ共通レートにフォールバックする。
    - role_scope_per_rule が True の場合、役職ルールは全体の対象カテゴリ/VC設定とは
      独立に、そのルール自身が指定する対象カテゴリ/VCでのみ適用される。
    """
    if not channel or not hasattr(channel, "guild") or not channel.guild:
        return 0.0

    guild_id = channel.guild.id
    cfg = bot.get_vc_coins_config(guild_id)

    # ダッシュボードの「VCコイン獲得機能」が全体OFFなら付与しない
    if not cfg.get("is_enabled", False):
        return 0.0
    global_eligible = _channel_in_scope(
        channel,
        cfg.get("whitelist", set()), cfg.get("categories", set()),
        cfg.get("blacklist", set()), cfg.get("blacklist_categories", set()),
    )

    interval = cfg.get("common_reward_interval") or 10
    amount = cfg.get("common_reward_amount", 100)
    common_rate = (amount / interval) if interval > 0 else 0.0

    if cfg.get("use_common_reward", True):
        return common_rate if global_eligible else 0.0

    role_scope_per_rule = cfg.get("role_scope_per_rule", False)
    stack = cfg.get("stack_multiple_roles", False)
    member_role_ids = {r.id for r in member.roles} if member else set()

    matched_rates = []
    for rule in cfg.get("role_rewards", []):
        if rule.get("role_id") not in member_role_ids:
            continue

        if role_scope_per_rule:
            in_scope = _channel_in_scope(
                channel,
                set(rule.get("whitelist", [])), set(rule.get("categories", [])),
                set(rule.get("blacklist", [])), set(rule.get("blacklist_categories", [])),
            )
            if not in_scope:
                continue
        elif not global_eligible:
            continue

        r_interval = rule.get("reward_interval") or 10
        r_amount = rule.get("reward_amount") or 0
        if r_interval > 0:
            matched_rates.append(r_amount / r_interval)

    if matched_rates:
        return sum(matched_rates) if stack else max(matched_rates)

    return common_rate if global_eligible else 0.0


async def check_and_assign_level_roles(bot, member: discord.Member, level_type: str, new_level: int):
    rewards = await database.get_level_role_rewards(level_type)
    roles_to_add = []
    for r in rewards:
        if r["level"] <= new_level:
            role = member.guild.get_role(r["role_id"])
            if role and role not in member.roles:
                roles_to_add.append(role)
    if roles_to_add:
        try:
            await member.add_roles(*roles_to_add, reason=f"{level_type.upper()}レベル到達報酬 (Lv.{new_level})")
            role_mentions = ", ".join([role.mention for role in roles_to_add])
            lv_channel_id = get_setting(bot, "LEVEL_UP_CHANNEL_ID", member.guild.id)
            lv_channel = member.guild.get_channel(lv_channel_id)
            if lv_channel:
                await lv_channel.send(f"🎁 {member.mention} が {level_type.upper()} レベル {new_level} に達したため、以下のロールが付与されました！\n{role_mentions}")
        except Exception as e:
            print(f"[ERROR] check_and_assign_level_roles for {member.display_name}: {e}")


async def check_and_assign_level_coins(bot, member: discord.Member, level_type: str, new_level: int):
    rewards = await database.get_level_coin_rewards(level_type)
    coins_to_add = 0
    for r in rewards:
        if r["level"] == new_level:
            coins_to_add += r["coins"]
            
    if coins_to_add > 0:
        try:
            await database.add_balance(member.guild.id, member.id, coins_to_add)
            currency_name = get_setting(bot, "CURRENCY_NAME", member.guild.id) or "コイン"
            lv_channel_id = get_setting(bot, "LEVEL_UP_CHANNEL_ID", member.guild.id)
            lv_channel = member.guild.get_channel(lv_channel_id)
            if lv_channel:
                await lv_channel.send(f"🪙 {member.mention} が {level_type.upper()} レベル {new_level} に達したため、報酬として **{coins_to_add:,} {currency_name}** が付与されました！")
        except Exception as e:
            print(f"[ERROR] check_and_assign_level_coins for {member.display_name}: {e}")
