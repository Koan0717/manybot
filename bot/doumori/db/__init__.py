"""どう森機能のデータベース操作（doumori リポジトリ src/database/db.js から移植）

ManyBot のほかの機能と同じく、サーバーごとのDB（database.get_pool(guild_id)）を使う。
メインダッシュボードの「データベース設定」でサーバー専用DBが登録されていればそのDBになる。
テーブルは初めて使うときに自動作成する。

役割ごとにファイルを分けている。今までどおり `from doumori import db` として `db.get_settings(...)` のように使う。
"""
from .schema import (  # noqa: F401
    _ensured_pools,
    get_pool,
    _ensure_schema,
)
from .settings import (  # noqa: F401
    JST,
    DEFAULT_SETTINGS,
    DIY_EVENT_REWARD_MILES,
    DIY_COOLDOWN_DAYS,
    _parse_value,
    get_settings,
    save_settings,
    as_bool,
    as_int,
    as_float,
    is_enabled,
)
from .miles import (  # noqa: F401
    get_user,
    get_user_miles,
    add_miles,
    update_last_diy_at,
    diy_days_since,
    rank_up,
    get_ranks,
    admin_add_miles,
    admin_remove_miles,
    _log_miles,
)
from .items import (  # noqa: F401
    add_tickets,
    spend_tickets,
    buy_tickets_with_miles,
    get_item_count,
    add_item,
    use_item,
    record_catch,
    get_collection,
    take_duplicates,
    get_leaderboard,
    add_activity_seconds,
)
from .missions import (  # noqa: F401
    today_key,
    get_daily_slot_count,
    _active_masters,
    get_or_create_daily_missions,
    submit_mission_report,
    approve_missions,
)
