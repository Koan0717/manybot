"""Bot 全体で使う共通の関数と設定値。

役割ごとにファイルを分けている。今までどおり `from helpers import get_setting` のように使える。
"""
from .settings import (  # noqa: F401
    JST,
    get_room_settings,
    CREATE_VC_CHANNEL_ID,
    NEW_MEMBER_ROLE_NAME,
    PENDING_MEMBER_ROLE_NAME,
    INTERVIEWER_ROLE_NAMES,
    FREE_INN_ROLE_NAMES,
    MAIN_SUB_MEMBER_ROLE_NAMES,
    EMBLEM_MANAGER_ROLE_NAME,
    EMBLEM_MASTER_ROLE_NAME,
    CONFESSION_PRIEST_ROLE_NAME,
    PRIEST_ROLE_NAME,
    EVALUATION_FAILED_ROLE_NAME,
    SELF_INTRO_CHANNEL_IDS,
    EVALUATION_FORUM_CHANNEL_IDS,
    ADMIN_ROLE_NAMES,
    EVALUATOR_ROLE_NAMES,
    DEFAULT_SETTINGS,
    get_setting,
)
from .images import (  # noqa: F401
    _GDRIVE_ID_PATTERNS,
    normalize_image_url,
    _read_body_limited,
    fetch_image_bytes,
    prepare_avatar_bytes,
    _edit_guild_avatar,
    apply_bot_nicknames,
)
from .roles import (  # noqa: F401
    get_role_by_setting,
    get_role_by_id_or_name,
    has_admin_role,
    has_banker_role,
    get_evaluator_tier,
    has_evaluator_role,
    EVALUATOR_RANKS,
    get_evaluator_rank,
    has_gamble_employee_role,
    has_gamble_manager_role,
    has_interviewer_role,
    has_interview_staff_role,
    has_event_manager_role,
    is_free_inn_member,
    is_main_or_sub_member,
    get_main_sub_member_role_ids,
    get_main_sub_member_roles,
    get_downgrade_role_ids,
    get_downgrade_roles,
    is_downgrade_member,
    get_new_member_role_ids,
    get_new_member_roles,
    _roles_from_setting,
    get_entry_grant_roles,
    get_entry_remove_roles,
    is_new_member,
    get_violator_role_ids,
    is_violator_member,
)
from .economy import (  # noqa: F401
    get_room_price,
    is_rank_eligible,
    _channel_in_scope,
    get_effective_vc_coins_rate,
    check_and_assign_level_roles,
    check_and_assign_level_coins,
)
from .formatting import (  # noqa: F401
    format_evaluation_datetime,
    format_mult,
    circled_to_int,
    get_circled_number,
    format_setting_status,
)
from .ai_bet import (  # noqa: F401
    AI_BET_MIN_LEVEL,
    AI_MULT_DEFAULT,
    ai_bet_multiplier,
    ai_bet_max,
    ai_bet_over_max_message,
)
from .logs import (  # noqa: F401
    _LOG_USER_MENTION_PATTERN,
    add_member_names_to_text,
    add_member_names_to_embed,
    send_log,
)
from .decorators import (  # noqa: F401
    is_admin,
    is_gamble_employee,
    is_admin_or_interviewer,
    is_admin_or_banker,
)
from .games import (  # noqa: F401
    create_blackjack_deck,
    calculate_blackjack_score,
    check_roulette_win,
    format_bet_type,
    create_game_stats_embed,
)
from .events import (  # noqa: F401
    EVENTS_FILE,
    load_events,
    save_events,
    parse_date,
)
