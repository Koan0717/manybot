"""サーバー構築テンプレート（/運営 サーバー構築）。

「零の天月鯖」= マイクラRP鯖 × 評価鯖 のロール・カテゴリー・チャンネルを一括で作る。
同じ名前のロール・カテゴリー・チャンネルが既にあれば作らずにそのまま使う（何度実行しても重複しない）。
既にあるものの権限は書き換えない。

役割ごとにファイルを分けている。今までどおり `import server_template` して `server_template.build(...)` のように使える。
"""
from .base import (  # noqa: F401
    HIDDEN,
    READ,
    WRITE,
    MANAGE,
    GROUPS,
    _STAFF_PERMS,
)
from .builtin import (  # noqa: F401
    ZERO_TENGETSU,
    _DEPPA_LEAD_PERMS,
    _NETA,
    DEPPA_SUSHI,
    TEMPLATES,
)
from .custom import (  # noqa: F401
    CUSTOM_TEMPLATE_KEY,
    CUSTOM_PENDING_KEY,
    CUSTOM_STATUS_KEY,
    CUSTOM_ROLE_SETTINGS,
    CUSTOM_ROLE_KEYS,
    CUSTOM_CATEGORY_REQUIRES,
    CUSTOM_CATEGORY_IDS,
    _custom_categories,
    custom_template,
)
from .build import (  # noqa: F401
    _LIST_SETTINGS,
    _SHOP_SETTINGS,
    _overwrite,
    _build_overwrites,
    _role_permissions,
    plan_summary,
    _reorder_roles,
    _sync_overwrites,
    build,
    _apply_settings,
    _apply_log_channels,
    _register_auto_vc,
    load_saved_template,
    result_summary,
    run_dashboard_build,
    CATALOG_KEY,
    preview,
    publish_catalog,
)
