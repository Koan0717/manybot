"""ダッシュボードで作る自作テンプレート。"""

from .base import HIDDEN, READ, WRITE, _STAFF_PERMS


CUSTOM_TEMPLATE_KEY = "SERVER_BUILD_TEMPLATE"


CUSTOM_PENDING_KEY = "SERVER_BUILD_PENDING"


CUSTOM_STATUS_KEY = "SERVER_BUILD_STATUS"


# 設定キー → ロールの作り方。並び順＝ロールの上下（上ほど上位）
# group: カテゴリーの見える範囲を決める権限グループ
CUSTOM_ROLE_SETTINGS = [
    ("ADMIN_ROLE_IDS", {"group": "staff", "color": 0xE6B422, "hoist": True, "perms": _STAFF_PERMS}),
    ("EVALUATOR_TIER3_ROLE_IDS", {"group": "eval_staff", "color": 0x8E44AD, "hoist": True,
                                  "perms": {"manage_messages": True, "move_members": True}}),
    ("EVALUATOR_TIER2_ROLE_IDS", {"group": "eval_staff", "color": 0x9B59B6, "hoist": True, "perms": {"move_members": True}}),
    ("EVALUATOR_ROLE_IDS", {"group": "eval_staff", "color": 0xAF7AC5, "hoist": True, "perms": {"move_members": True}}),
    ("EVALUATOR_APPRENTICE_ROLE_IDS", {"group": "eval_staff", "color": 0xBB8FCE, "hoist": True, "perms": {"move_members": True}}),
    ("EVALUATOR_MENTION_ROLE_IDS", {"group": "eval_staff", "color": 0xD2B4DE, "mentionable": True}),
    ("INTERVIEWER_ROLE_IDS", {"group": "interviewer", "color": 0x5DADE2, "hoist": True, "perms": {"move_members": True}}),
    ("EVENT_MANAGER_ROLE_IDS", {"group": "event_staff", "color": 0xF1948A, "hoist": True}),
    ("GAMBLE_MANAGER_ROLE_IDS", {"group": "casino_staff", "color": 0xD68910}),
    ("GAMBLE_EMPLOYEE_ROLE_IDS", {"group": "casino_staff", "color": 0xF39C12}),
    ("SHOP_MANAGER_ROLE_ID", {"group": "shop_staff", "color": 0x229954}),
    ("SHOP_EMPLOYEE_ROLE_ID", {"group": "shop_staff", "color": 0x52BE80}),
    ("EMBLEM_MANAGER_ROLE_ID", {"group": "stamp_staff", "color": 0xCA6F1E}),
    ("EMBLEM_MASTER_ROLE_IDS", {"group": "stamp_staff", "color": 0xE59866}),
    ("CONFESSION_PRIEST_ROLE_ID", {"group": "priest", "color": 0x5D6D7E}),
    ("PRIEST_ROLE_ID", {"group": "priest", "color": 0x85929E}),
    ("BANKER_ROLE_IDS", {"group": "banker", "color": 0x48C9B0}),
    ("MAIN_SUB_MEMBER_ROLE_IDS", {"group": "members", "color": 0x85C1E9, "hoist": True}),
    ("MAIN_MEMBER_ROLE_IDS", {"group": "members", "color": 0x85C1E9, "hoist": True}),
    ("SUB_MEMBER_ROLE_IDS", {"group": "members", "color": 0xAED6F1, "hoist": True}),
    ("FREE_INN_ROLE_IDS", {"color": 0xA3E4D7}),
    ("NEW_MEMBER_ROLE_IDS", {"group": "candidate", "color": 0xBDC3C7, "hoist": True}),
    ("PENDING_MEMBER_ROLE_ID", {"group": "pending", "color": 0x95A5A6}),
    ("DOWNGRADE_ROLE_ID", {"group": "failed", "color": 0x7F8C8D}),
    ("MINUS_TARGET_ROLE_IDS", {"color": 0x6E2C00}),
    ("GAMBLE_VIOLATOR_ROLE_IDS", {"group": "violator", "color": 0x641E16}),
    ("MALE_ROLE_ID", {"color": 0x3498DB}),
    ("FEMALE_ROLE_ID", {"color": 0xFF69B4}),
]


CUSTOM_ROLE_KEYS = [k for k, _ in CUSTOM_ROLE_SETTINGS]


# カテゴリーID → 作るときに必要な権限グループ（どれか1つにロールがあれば作る。空なら常に作る）
CUSTOM_CATEGORY_REQUIRES = {
    "info": [],
    "interview": ["interviewer", "pending"],
    "evaluation": ["eval_staff", "candidate"],
    "community": [],
    "support": [],
    "entertainment": [],
    "eval_room": ["eval_staff"],
    "failed": ["failed"],
    "violator": ["violator"],
    "staff": [],
    "logs": [],
}


CUSTOM_CATEGORY_IDS = list(CUSTOM_CATEGORY_REQUIRES)


def _custom_categories(has) -> list:
    """has(group) でロールがある権限グループを判定して、基盤のカテゴリー・チャンネルを組み立てる。"""
    # 住民（本・準・仮）が設定されていなければ、交流系は @everyone に開く（待機・違反者は除く）
    if has("members") or has("candidate"):
        community = {"members": WRITE, "candidate": WRITE}
        community_read = {"members": READ, "candidate": READ}
    else:
        community = {"everyone": WRITE, "pending": HIDDEN, "violator": HIDDEN, "failed": HIDDEN}
        community_read = {"everyone": READ}

    def ch(name, cond=True, **kw):
        return {"name": name, **kw} if cond else None

    cats = {
        "info": {"name": "📢 ── 案内 ──", "access": {"everyone": READ, "violator": HIDDEN, "staff": WRITE}, "channels": [
            ch("👋｜ようこそ"),
            ch("📜｜ルール"),
            ch("📢｜お知らせ"),
            ch("🔰｜入界手続き", has("pending"), access={"pending": WRITE, "interviewer": WRITE},
               topic="ダッシュボード「面接」から面接チケットのパネルを設置"),
        ]},
        "interview": {"name": "🚪 ── 面接 ──", "access": {"pending": WRITE, "interviewer": WRITE, "staff": WRITE}, "channels": [
            ch("💬｜面接待合室"),
            ch("面接室", type="voice"),
        ]},
        "evaluation": {"name": "📋 ── 評価 ──", "setting": "EVALUATION_CATEGORY_ID",
                       "access": {"candidate": WRITE, "members": WRITE, "eval_staff": WRITE, "staff": WRITE}, "channels": [
            ch("📋｜評価の流れ", access={"candidate": READ, "members": READ}),
            ch("🙋｜自己紹介", setting="SELF_INTRO_CHANNEL_IDS"),
            ch("💬｜評価雑談"),
            ch("評価VC①", type="voice"),
            ch("評価VC②", type="voice"),
        ]},
        "community": {"name": "💬 ── 交流 ──", "access": {**community, "staff": WRITE}, "channels": [
            ch("💬｜雑談"),
            ch("📸｜画像・スクショ"),
            ch("🤖｜コマンド"),
            ch("📞｜通話募集", topic="ダッシュボード「通話募集掲示板」からパネルを設置"),
            ch("🎉｜レベルアップ", setting="LEVEL_UP_CHANNEL_ID", access=community_read),
            ch("🏦｜銀行", has("banker"), access={"banker": WRITE}, topic="/balance・/pay"),
            ch("雑談VC", type="voice"),
            ch("➕ VC作成", type="voice", auto_vc=True),
        ]},
        "support": {"name": "🎫 ── 窓口 ──", "access": {"everyone": READ, "staff": WRITE}, "channels": [
            ch("🎫｜お問い合わせ", topic="ダッシュボード「チケット」からお問い合わせパネルを設置"),
            ch("🎭｜匿名チャット", topic="ダッシュボード「チケット」から匿名チャットパネルを設置"),
            ch("🎨｜スタンプ依頼", has("stamp_staff"), access={"stamp_staff": WRITE},
               topic="ダッシュボード「チケット」からスタンプ制作依頼パネルを設置"),
            ch("⛪｜告解室", has("priest"), access={"priest": WRITE},
               topic="ダッシュボード「チケット」から告解パネルを設置"),
        ]},
        "entertainment": {"name": "🎲 ── 娯楽 ──",
                          "access": {**community, "casino_staff": WRITE, "shop_staff": WRITE, "event_staff": WRITE, "staff": WRITE},
                          "channels": [
            ch("🎉｜イベント", has("event_staff")),
            ch("🎰｜カジノ"),
            ch("🛍️｜ショップ"),
            ch("🎁｜ガチャ", topic="/運営 福引パネル設置"),
            ch("♟️｜ボードゲーム", topic="オセロ・チェス・将棋"),
            ch("🎮｜ゲームvc作成", access=community_read,
               topic="ダッシュボード「部屋」からゲームVC・賭博VCの作成パネルを設置"),
        ]},
        "eval_room": {"name": "⚖️ ── 評価員室 ──", "access": {"eval_staff": WRITE, "staff": WRITE}, "channels": [
            ch("📋｜評価会議"),
            ch("📝｜評価記録"),
            ch("評価員会議", type="voice"),
        ]},
        "failed": {"name": "⛓️ ── 再評価 ──", "access": {"failed": WRITE, "eval_staff": WRITE, "staff": WRITE}, "channels": [
            ch("📜｜評価落ちの案内", access={"failed": READ}),
            ch("📮｜再評価申請"),
            ch("💬｜評価落ち待機所"),
        ]},
        "violator": {"name": "🚫 ── 違反者 ──", "access": {"violator": WRITE, "staff": WRITE}, "channels": [
            ch("📜｜違反者の案内", access={"violator": READ}),
            ch("📝｜反省文"),
            ch("📮｜異議申し立て"),
        ]},
        "staff": {"name": "🛡️ ── 運営 ──", "access": {"staff": WRITE}, "channels": [
            ch("🛡️｜運営連絡"),
            ch("📌｜運営メモ"),
            ch("運営会議", type="voice"),
        ]},
        "logs": {"name": "📂 ── ログ ──", "access": {"staff": WRITE}, "channels": [
            ch("📥｜入退室ログ", logs=["member_join_leave"]),
            ch("✏️｜メッセージログ", logs=["message_edit", "message_delete"]),
            ch("🔊｜vcログ", logs=["vc_join_leave"]),
            ch("🧾｜通貨ログ", logs=["currency", "role_salary", "member_transfer"]),
            ch("🛍️｜ショップ・ガチャログ", logs=["shop", "shop_extend", "gacha"]),
            ch("🎰｜カジノログ", logs=["gambling"]),
            ch("📋｜評価・面接ログ", has("eval_staff") or has("interviewer"), logs=["evaluation_failure", "interviewer"]),
            ch("🛡️｜荒らし対策ログ", logs=["antigrief"]),
        ]},
    }
    for c in cats.values():
        c["channels"] = [x for x in c["channels"] if x]
    return cats


def custom_template(spec: dict) -> dict:
    """ダッシュボードで作ったテンプレート（設定キー → ロール名）を build() に渡せる形にする。"""
    if not isinstance(spec, dict):
        raise ValueError("テンプレートの形式が正しくありません")
    names = spec.get("roles") or {}
    meta = dict(CUSTOM_ROLE_SETTINGS)

    roles, by_name, groups = [], {}, {}
    for key in CUSTOM_ROLE_KEYS:
        name = str(names.get(key) or "").strip()[:100]
        if not name:
            continue
        m = meta[key]
        spec_role = by_name.get(name)
        if spec_role is None:
            # 同じ名前を複数の設定に入れたら1つのロールにまとめる（上位の設定の色・権限を使う）
            spec_role = {"key": f"r{len(roles)}", "name": name, "color": m.get("color", 0),
                         "hoist": m.get("hoist", False), "mentionable": m.get("mentionable", False),
                         "perms": m.get("perms"), "settings": []}
            roles.append(spec_role)
            by_name[name] = spec_role
        else:
            spec_role["hoist"] = spec_role["hoist"] or m.get("hoist", False)
            spec_role["mentionable"] = spec_role["mentionable"] or m.get("mentionable", False)
        spec_role["settings"].append(key)
        if m.get("group"):
            members = groups.setdefault(m["group"], [])
            if spec_role["key"] not in members:
                members.append(spec_role["key"])
    if not roles:
        raise ValueError("ロール名が1つも入力されていません")
    if not any("MAIN_SUB_MEMBER_ROLE_IDS" in r["settings"] for r in roles):
        # 本・準メンバーロールが空なら、本メンバー・準メンバーのロールをそこにも入れる
        for r in roles:
            if {"MAIN_MEMBER_ROLE_IDS", "SUB_MEMBER_ROLE_IDS"} & set(r["settings"]):
                r["settings"].append("MAIN_SUB_MEMBER_ROLE_IDS")

    has = lambda g: bool(groups.get(g))
    cats = _custom_categories(has)
    selected = spec.get("categories")
    if not isinstance(selected, list):
        selected = CUSTOM_CATEGORY_IDS
    categories = []
    for cid in CUSTOM_CATEGORY_IDS:
        if cid not in selected:
            continue
        req = CUSTOM_CATEGORY_REQUIRES[cid]
        if req and not any(has(g) for g in req):
            continue
        categories.append(cats[cid])

    return {
        "name": str(spec.get("name") or "").strip()[:50] or "カスタムテンプレート",
        "description": "ダッシュボードで作成",
        "roles": roles,
        "groups": groups,
        "categories": categories,
    }
