"""ロールによる判定（管理者・評価員・仮メン・本準メン・評価落ち・違反者など）。"""
import discord

from .settings import ADMIN_ROLE_NAMES, EVALUATION_FAILED_ROLE_NAME, EVALUATOR_ROLE_NAMES, FREE_INN_ROLE_NAMES, INTERVIEWER_ROLE_NAMES, MAIN_SUB_MEMBER_ROLE_NAMES, NEW_MEMBER_ROLE_NAME, PENDING_MEMBER_ROLE_NAME, get_setting


def get_role_by_setting(bot, guild, key, default_name):
    role_id = get_setting(bot, key, guild.id)
    try:
        role_id = int(role_id)
    except (TypeError, ValueError):
        role_id = None
    role = guild.get_role(role_id) if role_id else None
    if not role:
        role = discord.utils.get(guild.roles, name=default_name)
    return role


def get_role_by_id_or_name(guild, role_id, default_name):
    role = guild.get_role(role_id) if role_id else None
    if not role:
        role = discord.utils.get(guild.roles, name=default_name)
    return role


def has_admin_role(bot, user: discord.Member):
    if isinstance(user, discord.User) or not hasattr(user, 'roles'):
        return False
    admin_role_ids = get_setting(bot, "ADMIN_ROLE_IDS") or []
    user_role_ids = [role.id for role in user.roles]
    if any(rid in admin_role_ids for rid in user_role_ids) or user.guild_permissions.administrator:
        return True
    user_role_names = [role.name for role in user.roles]
    if any(name in ADMIN_ROLE_NAMES for name in user_role_names):
        return True
    return False


def has_banker_role(bot, user: discord.Member) -> bool:
    if isinstance(user, discord.User) or not hasattr(user, 'roles'):
        return False
    banker_role_ids = get_setting(bot, "BANKER_ROLE_IDS") or []
    user_role_ids = [r.id for r in user.roles]
    if any(rid in banker_role_ids for rid in user_role_ids):
        return True
    return False


def get_evaluator_tier(bot, user: discord.Member) -> int:
    if user.guild_permissions.administrator: return 3
    user_role_ids = [r.id for r in user.roles]
    
    admin_ids = get_setting(bot, "ADMIN_ROLE_IDS") or []
    if any(rid in admin_ids for rid in user_role_ids): return 3
    
    tier3_ids = get_setting(bot, "EVALUATOR_TIER3_ROLE_IDS") or []
    if any(rid in tier3_ids for rid in user_role_ids): return 3
    
    tier2_ids = get_setting(bot, "EVALUATOR_TIER2_ROLE_IDS") or []
    if any(rid in tier2_ids for rid in user_role_ids): return 2
    
    tier1_ids = get_setting(bot, "EVALUATOR_TIER1_ROLE_IDS") or []
    if any(rid in tier1_ids for rid in user_role_ids): return 1

    # 見習いも評価員として扱う（権限は初級と同じ）
    apprentice_ids = get_setting(bot, "EVALUATOR_APPRENTICE_ROLE_IDS") or []
    if any(rid in apprentice_ids for rid in user_role_ids): return 1
    
    old_eval_ids = get_setting(bot, "EVALUATOR_ROLE_IDS") or []
    if any(rid in old_eval_ids for rid in user_role_ids): return 1
    
    user_role_names = [role.name for role in user.roles]
    if any(name in EVALUATOR_ROLE_NAMES or name in ADMIN_ROLE_NAMES for name in user_role_names):
        return 1
    
    return 0


def has_evaluator_role(bot, user: discord.Member) -> bool:
    return get_evaluator_tier(bot, user) > 0


# 評価員の階級の名前と、その階級になる設定キー。上ほど上位。評価シートの階級ごとの送信先のキーに使う。
# 初級はダッシュボードの「初級評価員ロール」（EVALUATOR_ROLE_IDS）と、以前の EVALUATOR_TIER1_ROLE_IDS
EVALUATOR_RANKS = [
    ("tier3", ("EVALUATOR_TIER3_ROLE_IDS",)),
    ("tier2", ("EVALUATOR_TIER2_ROLE_IDS",)),
    ("tier1", ("EVALUATOR_TIER1_ROLE_IDS", "EVALUATOR_ROLE_IDS")),
    ("apprentice", ("EVALUATOR_APPRENTICE_ROLE_IDS",)),
]


def get_evaluator_rank(bot, user: discord.Member) -> str | None:
    """上級・中級・初級・見習いのどれか（tier3 / tier2 / tier1 / apprentice）。
    複数持っていれば上位、管理者は上級。どれも無ければ None。"""
    if user.guild_permissions.administrator:
        return "tier3"
    user_role_ids = [r.id for r in user.roles]
    if any(rid in (get_setting(bot, "ADMIN_ROLE_IDS") or []) for rid in user_role_ids):
        return "tier3"
    for rank, keys in EVALUATOR_RANKS:
        ids = [rid for key in keys for rid in (get_setting(bot, key) or [])]
        if any(rid in ids for rid in user_role_ids):
            return rank
    return None


def has_gamble_employee_role(bot, user: discord.Member):
    employee_role_ids = get_setting(bot, "GAMBLE_EMPLOYEE_ROLE_IDS") or []
    admin_role_ids = get_setting(bot, "ADMIN_ROLE_IDS") or []
    user_role_ids = [role.id for role in user.roles]
    if any(rid in employee_role_ids or rid in admin_role_ids for rid in user_role_ids) or user.guild_permissions.administrator:
        return True
    return False


def has_gamble_manager_role(bot, user: discord.Member):
    manager_role_ids = get_setting(bot, "GAMBLE_MANAGER_ROLE_IDS") or []
    admin_role_ids = get_setting(bot, "ADMIN_ROLE_IDS") or []
    user_role_ids = [role.id for role in user.roles]
    if any(rid in manager_role_ids or rid in admin_role_ids for rid in user_role_ids) or user.guild_permissions.administrator:
        return True
    return False


def has_interviewer_role(bot, user: discord.Member):
    interviewer_role_ids = get_setting(bot, "INTERVIEWER_ROLE_IDS") or []
    admin_role_ids = get_setting(bot, "ADMIN_ROLE_IDS") or []
    user_role_ids = [str(r.id) for r in user.roles]
    if any(str(rid) in user_role_ids for rid in interviewer_role_ids + admin_role_ids) or user.guild_permissions.administrator:
        return True
    user_role_names = [r.name for r in user.roles]
    if any(name in INTERVIEWER_ROLE_NAMES or name in ADMIN_ROLE_NAMES for name in user_role_names):
        return True
    return False


def has_interview_staff_role(bot, user: discord.Member) -> bool:
    """運営・面接官・面接官統括のいずれかなら True（入界パネルの設置などに使う）。"""
    if isinstance(user, discord.User) or not hasattr(user, 'roles'):
        return False
    if has_interviewer_role(bot, user) or has_admin_role(bot, user):
        return True
    manager_role_ids = get_setting(bot, "INTERVIEW_MANAGER_ROLE_IDS", user.guild.id) or []
    if not isinstance(manager_role_ids, list):
        manager_role_ids = [manager_role_ids]
    user_role_ids = {str(r.id) for r in user.roles}
    return any(str(rid) in user_role_ids for rid in manager_role_ids)


def has_event_manager_role(bot, user: discord.Member):
    event_manager_role_ids = get_setting(bot, "EVENT_MANAGER_ROLE_IDS")
    if not event_manager_role_ids:
        event_manager_role_ids = []
    user_role_ids = [role.id for role in user.roles]
    if any(rid in event_manager_role_ids for rid in user_role_ids) or user.guild_permissions.administrator:
        return True
    return False


def is_free_inn_member(bot, user: discord.Member):
    free_inn_role_ids = get_setting(bot, "FREE_INN_ROLE_IDS") or []
    user_role_ids = [r.id for r in user.roles]
    if any(rid in free_inn_role_ids for rid in user_role_ids):
        return True
    user_role_names = [r.name for r in user.roles]
    if any(name in FREE_INN_ROLE_NAMES for name in user_role_names):
        return True
    return False


def is_main_or_sub_member(bot, user: discord.Member) -> bool:
    main_sub_role_ids = get_setting(bot, "MAIN_SUB_MEMBER_ROLE_IDS", user.guild.id if hasattr(user, "guild") and user.guild else None) or []
    if isinstance(main_sub_role_ids, (int, str)):
        main_sub_role_ids = [main_sub_role_ids]
    user_role_ids = [r.id for r in user.roles]
    if any(str(rid) in [str(u) for u in user_role_ids] for rid in main_sub_role_ids):
        return True
    user_role_names = [r.name for r in user.roles]
    if any(name in MAIN_SUB_MEMBER_ROLE_NAMES for name in user_role_names):
        return True
    return False


def get_main_sub_member_role_ids(bot, guild_id: int = None) -> list:
    """
    本メンバー・準メンバーロールのID一覧を返す。
    """
    result = []
    seen = set()
    ids = get_setting(bot, "MAIN_SUB_MEMBER_ROLE_IDS", guild_id)
    if ids:
        if isinstance(ids, (int, str)):
            ids = [ids]
        for rid in ids:
            try:
                if rid:
                    val = int(rid)
                    if val not in seen:
                        result.append(val)
                        seen.add(val)
            except (TypeError, ValueError):
                pass
    return result


def get_main_sub_member_roles(bot, guild: discord.Guild) -> list:
    """
    設定された本メンバー・準メンバーロールの discord.Role オブジェクト一覧を返す。
    IDで見つからない場合はデフォルト名 (MAIN_SUB_MEMBER_ROLE_NAMES) でフォールバック検索する。
    """
    roles = []
    seen_ids = set()
    role_ids = get_main_sub_member_role_ids(bot, guild.id)
    for rid in role_ids:
        r = guild.get_role(rid)
        if r and r.id not in seen_ids:
            roles.append(r)
            seen_ids.add(r.id)
            
    if not roles:
        for name in MAIN_SUB_MEMBER_ROLE_NAMES:
            r = discord.utils.get(guild.roles, name=name)
            if r and r.id not in seen_ids:
                roles.append(r)
                seen_ids.add(r.id)
    return roles


def get_downgrade_role_ids(bot, guild_id: int = None) -> list:
    """
    評価落ちロールのID一覧を返す。
    """
    result = []
    seen = set()
    for key in ["DOWNGRADE_ROLE_ID", "EVALUATION_FAILED_ROLE_ID"]:
        rid = get_setting(bot, key, guild_id)
        if rid:
            try:
                val = int(rid)
                if val not in seen:
                    result.append(val)
                    seen.add(val)
            except (TypeError, ValueError):
                pass
    return result


def get_downgrade_roles(bot, guild: discord.Guild) -> list:
    """
    設定された評価落ちロールの discord.Role オブジェクト一覧を返す。
    IDで見つからない場合はデフォルト名 (EVALUATION_FAILED_ROLE_NAME / "評価落ち") でフォールバック検索する。
    """
    roles = []
    seen_ids = set()
    role_ids = get_downgrade_role_ids(bot, guild.id)
    for rid in role_ids:
        r = guild.get_role(rid)
        if r and r.id not in seen_ids:
            roles.append(r)
            seen_ids.add(r.id)
            
    if not roles:
        for name in [EVALUATION_FAILED_ROLE_NAME, "評価落ち"]:
            r = discord.utils.get(guild.roles, name=name)
            if r and r.id not in seen_ids:
                roles.append(r)
                seen_ids.add(r.id)
    return roles


def is_downgrade_member(bot, user: discord.Member) -> bool:
    downgrade_role_ids = get_downgrade_role_ids(bot, user.guild.id if hasattr(user, "guild") and user.guild else None)
    if downgrade_role_ids:
        user_role_ids = {r.id for r in user.roles}
        if any(rid in user_role_ids for rid in downgrade_role_ids):
            return True
    user_role_names = [r.name for r in user.roles]
    if any(name in [EVALUATION_FAILED_ROLE_NAME, "評価落ち"] for name in user_role_names):
        return True
    return False


def get_new_member_role_ids(bot, guild_id: int = None) -> list:
    """
    仮（新規）メンバーロールのID一覧を返す。
    新設定の NEW_MEMBER_ROLE_IDS(複数選択)を優先/統合し、
    旧設定の NEW_MEMBER_ROLE_ID(単一)も後方互換のためサポートする。
    """
    result = []
    seen = set()
    ids = get_setting(bot, "NEW_MEMBER_ROLE_IDS", guild_id)
    if ids:
        if isinstance(ids, (int, str)):
            ids = [ids]
        for rid in ids:
            try:
                if rid:
                    val = int(rid)
                    if val not in seen:
                        result.append(val)
                        seen.add(val)
            except (TypeError, ValueError):
                pass

    legacy_id = get_setting(bot, "NEW_MEMBER_ROLE_ID", guild_id)
    if legacy_id:
        try:
            val = int(legacy_id)
            if val not in seen:
                result.append(val)
                seen.add(val)
        except (TypeError, ValueError):
            pass

    return result


def get_new_member_roles(bot, guild: discord.Guild) -> list:
    """
    設定された仮メンバーロールの discord.Role オブジェクト一覧を返す。
    IDで見つからない場合はデフォルト名 (NEW_MEMBER_ROLE_NAME) でフォールバック検索する。
    """
    roles = []
    seen_ids = set()
    role_ids = get_new_member_role_ids(bot, guild.id)
    for rid in role_ids:
        r = guild.get_role(rid)
        if r and r.id not in seen_ids:
            roles.append(r)
            seen_ids.add(r.id)
            
    if not roles:
        r = discord.utils.get(guild.roles, name=NEW_MEMBER_ROLE_NAME)
        if r:
            roles.append(r)
    return roles


def _roles_from_setting(bot, guild: discord.Guild, key: str) -> list:
    """設定に保存されたロールID（単一・複数どちらでも）から、サーバーに存在するロールだけを返す。"""
    roles = []
    raw = get_setting(bot, key, guild.id) or []
    if not isinstance(raw, (list, tuple)):
        raw = [raw]
    for rid in raw:
        try:
            r = guild.get_role(int(rid))
        except (TypeError, ValueError):
            r = None
        if r and r not in roles:
            roles.append(r)
    return roles


def get_entry_grant_roles(bot, guild: discord.Guild) -> list:
    """
    入界手続き（入界パネル・/面接官 入界許可実行）で付与するロール一覧を返す。
    ダッシュボードの「入場許可ロール設定」(ENTRY_GRANT_ROLE_IDS) を使い、未設定・全て見つからない場合は仮メンバーロールにする。
    """
    return _roles_from_setting(bot, guild, "ENTRY_GRANT_ROLE_IDS") or get_new_member_roles(bot, guild)


def get_entry_remove_roles(bot, guild: discord.Guild) -> list:
    """
    入界手続きで外す（剥奪する）ロール一覧を返す。
    ダッシュボードの「入場許可ロール設定」(ENTRY_REMOVE_ROLE_IDS) を使い、未設定・全て見つからない場合は入界待機者ロールにする。
    """
    roles = _roles_from_setting(bot, guild, "ENTRY_REMOVE_ROLE_IDS")
    if roles:
        return roles
    pending = get_role_by_setting(bot, guild, "PENDING_MEMBER_ROLE_ID", PENDING_MEMBER_ROLE_NAME)
    return [pending] if pending else []


def is_new_member(bot, user: discord.Member) -> bool:
    if isinstance(user, discord.User) or not hasattr(user, 'roles'):
        return False
    new_member_role_ids = get_new_member_role_ids(bot, user.guild.id)
    if new_member_role_ids:
        user_role_ids = [r.id for r in user.roles]
        if any(rid in user_role_ids for rid in new_member_role_ids):
            return True
    user_role_names = [r.name for r in user.roles]
    if NEW_MEMBER_ROLE_NAME in user_role_names:
        return True
    return False


def get_violator_role_ids(bot, guild_id: int = None) -> list:
    """
    違反者ロールのID一覧を返す。
    新設定の GAMBLE_VIOLATOR_ROLE_IDS(複数選択)を優先し、
    未設定の場合は旧設定の GAMBLE_VIOLATOR_ROLE_ID(単一)を後方互換のため使用する。
    """
    ids = get_setting(bot, "GAMBLE_VIOLATOR_ROLE_IDS", guild_id)
    if ids:
        try:
            return [int(rid) for rid in ids if rid]
        except (TypeError, ValueError):
            pass

    legacy_id = get_setting(bot, "GAMBLE_VIOLATOR_ROLE_ID", guild_id)
    if legacy_id:
        try:
            return [int(legacy_id)]
        except (TypeError, ValueError):
            pass

    return []


def is_violator_member(bot, user: discord.Member) -> bool:
    violator_role_ids = get_violator_role_ids(bot, user.guild.id if hasattr(user, "guild") and user.guild else None)
    if not violator_role_ids:
        return False
    user_role_ids = {r.id for r in user.roles}
    return any(rid in user_role_ids for rid in violator_role_ids)
