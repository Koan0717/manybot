"""組み込みのテンプレート（零の天月鯖・でっぱ寿司）。"""

from .base import HIDDEN, MANAGE, READ, WRITE, _STAFF_PERMS


# ロール（上から順に作る＝上にあるほど上位）。setting は Bot 設定のキー（list は複数選択の設定）
ZERO_TENGETSU = {
    "name": "零の天月鯖",
    "description": "マイクラRP × 評価鯖",
    "roles": [
        {"key": "owner", "name": "🌙 天月主", "color": 0xF5D76E, "hoist": True,
         "perms": {"administrator": True}, "settings": ["ADMIN_ROLE_IDS"]},
        {"key": "admin", "name": "🌕 天月議会（運営）", "color": 0xE6B422, "hoist": True,
         "perms": _STAFF_PERMS, "settings": ["ADMIN_ROLE_IDS"]},
        {"key": "eval_lead", "name": "⚖️ 評価統括", "color": 0x9B59B6, "hoist": True,
         "perms": {"manage_messages": True, "move_members": True}, "settings": ["EVALUATOR_TIER3_ROLE_IDS"]},
        # 各統括: 担当カテゴリーのチャンネル管理権限を持つ（カテゴリーの access で MANAGE を付ける）
        {"key": "interview_lead", "name": "🚪 面接統括", "color": 0x2E86C1, "hoist": True,
         "perms": {"move_members": True}, "settings": ["INTERVIEWER_ROLE_IDS"]},
        {"key": "event_lead", "name": "🎉 イベント統括", "color": 0xE67E22, "hoist": True,
         "perms": {"move_members": True}, "settings": ["EVENT_MANAGER_ROLE_IDS"]},
        {"key": "casino_lead", "name": "🎰 賭博統括", "color": 0xD68910, "hoist": True,
         "settings": ["GAMBLE_MANAGER_ROLE_IDS"]},
        {"key": "priest_lead", "name": "⛪ 司祭統括", "color": 0xF7DC6F, "hoist": True,
         "settings": ["CONFESSION_PRIEST_ROLE_ID"]},
        {"key": "failed_lead", "name": "⛓️ 評価落ち統括", "color": 0x5D6D7E, "hoist": True},
        {"key": "violator_lead", "name": "🚫 違反者統括", "color": 0x922B21, "hoist": True},
        {"key": "evaluator", "name": "📋 評価員", "color": 0xAF7AC5, "hoist": True,
         "perms": {"move_members": True}, "settings": ["EVALUATOR_ROLE_IDS"]},
        {"key": "interviewer", "name": "🚪 面接官", "color": 0x5DADE2, "hoist": True,
         "perms": {"move_members": True}, "settings": ["INTERVIEWER_ROLE_IDS"]},
        {"key": "priest", "name": "🕯️ 司祭", "color": 0xFCF3CF, "settings": ["PRIEST_ROLE_ID"]},
        {"key": "banker", "name": "🏦 銀行員", "color": 0x48C9B0, "settings": ["BANKER_ROLE_IDS"]},
        {"key": "casino_staff", "name": "🎰 カジノ従業員", "color": 0xF39C12, "settings": ["GAMBLE_EMPLOYEE_ROLE_IDS"]},
        {"key": "rp_master", "name": "🎭 RP進行役（GM）", "color": 0xEC7063, "hoist": True,
         "perms": {"manage_messages": True}},
        {"key": "mc_staff", "name": "⛏️ マイクラ管理", "color": 0x58D68D},
        {"key": "main", "name": "✦ 天月民（本住民）", "color": 0x85C1E9, "hoist": True,
         "settings": ["MAIN_SUB_MEMBER_ROLE_IDS", "MAIN_MEMBER_ROLE_IDS"]},
        {"key": "sub", "name": "✧ 天月民（準住民）", "color": 0xAED6F1, "hoist": True,
         "settings": ["MAIN_SUB_MEMBER_ROLE_IDS", "SUB_MEMBER_ROLE_IDS"]},
        {"key": "candidate", "name": "🌑 仮住民（評価中）", "color": 0xBDC3C7, "hoist": True,
         "settings": ["NEW_MEMBER_ROLE_IDS"]},
        {"key": "pending", "name": "🌫️ 入界待機", "color": 0x95A5A6, "settings": ["PENDING_MEMBER_ROLE_ID"]},
        {"key": "failed", "name": "⛓️ 評価落ち", "color": 0x7F8C8D, "settings": ["DOWNGRADE_ROLE_ID"]},
        {"key": "violator", "name": "🚫 違反者", "color": 0x641E16, "settings": ["GAMBLE_VIOLATOR_ROLE_IDS"]},
        # RP 用の所属ギルド（自由選択。任意ロールパネル等で配る）
        {"key": "guild_knight", "name": "⚔️ 天月騎士団", "color": 0xC0392B},
        {"key": "guild_merchant", "name": "🛒 商人ギルド", "color": 0xD4AC0D},
        {"key": "guild_miner", "name": "⛏️ 採掘ギルド", "color": 0x839192},
        {"key": "guild_farmer", "name": "🌾 農耕ギルド", "color": 0x7DCEA0},
        {"key": "guild_builder", "name": "🔨 建築ギルド", "color": 0xDC7633},
        {"key": "guild_mage", "name": "📜 魔導書院", "color": 0x7D3C98},
        # PvP に参加する人（自由選択。決闘・戦争の呼びかけ用）
        {"key": "pvp", "name": "⚔️ PvP参加", "color": 0xA93226, "mentionable": True},
        # 通知ロール
        {"key": "notify_news", "name": "🔔 お知らせ通知", "mentionable": True},
        {"key": "notify_event", "name": "🎉 イベント通知", "mentionable": True},
        {"key": "notify_mc", "name": "🎮 マイクラ鯖通知", "mentionable": True},
    ],
    # access: 権限グループ → レベル（書いていないグループと @everyone は hidden）
    # チャンネルの access はカテゴリーの access を上書きする
    # topic: チャンネルの説明 / logs: そのチャンネルに流す Bot のログ種類（未設定のものだけ登録）
    # 既に構築済みのサーバーで再実行すると、足りないカテゴリー・チャンネルだけが追加される
    "categories": [
        # 違反者は違反者・窓口カテゴリー以外見えない（@everyone より違反者ロールの設定が優先される）
        {"name": "🌙 ── 天月への門 ──", "access": {"everyone": READ, "violator": HIDDEN, "staff": WRITE}, "channels": [
            {"name": "🌙｜ようこそ"},
            {"name": "📜｜鯖ルール"},
            {"name": "📖｜世界観・設定"},
            {"name": "📢｜お知らせ"},
            {"name": "🔰｜入界手続き", "access": {"pending": WRITE, "interviewer": WRITE, "interview_lead": MANAGE},
             "topic": "ダッシュボード「面接」から面接チケットのパネルを設置"},
        ]},
        {"name": "🚪 ── 面接 ──", "access": {"pending": WRITE, "interviewer": WRITE, "staff": WRITE, "interview_lead": MANAGE}, "channels": [
            {"name": "💬｜面接待合室"},
            {"name": "面接室", "type": "voice"},
        ]},
        {"name": "🌑 ── 評価の間 ──", "setting": "EVALUATION_CATEGORY_ID",
         "access": {"candidate": WRITE, "members": WRITE, "eval_staff": WRITE, "staff": WRITE, "eval_lead": MANAGE}, "channels": [
            {"name": "📋｜評価の流れ", "access": {"candidate": READ, "members": READ}},
            {"name": "🙋｜自己紹介", "setting": "SELF_INTRO_CHANNEL_IDS"},
            {"name": "💬｜評価雑談"},
            {"name": "評価VC①", "type": "voice"},
            {"name": "評価VC②", "type": "voice"},
            {"name": "評価VC③", "type": "voice"},
        ]},
        {"name": "🏰 ── 天月の街 ──", "access": {"residents": WRITE, "staff": WRITE}, "channels": [
            {"name": "💬｜雑談"},
            {"name": "📸｜画像・スクショ"},
            {"name": "🤖｜コマンド"},
            {"name": "📞｜通話募集", "topic": "ダッシュボード「通話募集掲示板」からパネルを設置"},
            {"name": "🏷️｜ロール選択", "access": {"residents": READ},
             "topic": "/運営 任意ロールパネル設置 でギルド・通知・PvP参加ロールのパネルを置く"},
            {"name": "🎉｜レベルアップ", "setting": "LEVEL_UP_CHANNEL_ID", "access": {"residents": READ}},
            {"name": "雑談VC", "type": "voice"},
            {"name": "➕ VC作成", "type": "voice", "auto_vc": True},
        ]},
        {"name": "🎫 ── 窓口 ──",
         "access": {"members": READ, "candidate": READ, "failed": READ, "violator": READ, "staff": WRITE}, "channels": [
            {"name": "🎫｜お問い合わせ", "topic": "ダッシュボード「チケット」からお問い合わせパネルを設置"},
            {"name": "🎭｜匿名チャット", "topic": "ダッシュボード「チケット」から匿名チャットパネルを設置"},
            {"name": "🎨｜スタンプ依頼", "topic": "ダッシュボード「チケット」からスタンプ制作依頼パネルを設置"},
        ]},
        {"name": "⛏️ ── マインクラフト ──",
         "access": {"players": WRITE, "mc_staff": WRITE, "staff": WRITE}, "channels": [
            {"name": "🗺️｜鯖情報", "access": {"players": READ},
             "topic": "サーバーアドレス・ポート・参加方法・必要なバージョン"},
            {"name": "🔗｜連携方法", "access": {"players": READ},
             "topic": "/manybot:link で出る6桁コードを Web のメンバー画面（プロフィール → マイクラ連携）に入力"},
            {"name": "📣｜鯖ステータス", "access": {"players": READ}},
            {"name": "🟢｜入退出ログ", "access": {"players": READ},
             "topic": "ダッシュボード「マイクラ連携の設定」→ ログ送信設定 でこのチャンネルを選ぶ"},
            {"name": "💬｜マイクラ雑談"},
            {"name": "🏗️｜建築報告"},
            {"name": "🐛｜不具合報告"},
            {"name": "マイクラVC", "type": "voice"},
        ]},
        {"name": "💰 ── 交易・経済 ──",
         "access": {"residents": WRITE, "mc_staff": WRITE, "staff": WRITE}, "channels": [
            {"name": "📜｜取引ルール", "access": {"residents": READ}},
            {"name": "💹｜取引ログ", "access": {"residents": READ},
             "topic": "ダッシュボード「マイクラ連携の設定」→ ログ送信設定 の取引ログに選ぶ（ゲーム内ショップの売買）"},
            {"name": "🛒｜売ります"},
            {"name": "🛍️｜買います"},
            {"name": "🤝｜取引交渉"},
            {"name": "📈｜相場情報"},
            {"name": "📦｜依頼掲示板", "topic": "採掘・建築・護衛などの依頼と報酬"},
            {"name": "🏦｜銀行・送金", "topic": "/balance・/pay（マイクラ内の通貨と共通）"},
            {"name": "⚖️｜取引トラブル相談"},
            {"name": "商談VC", "type": "voice"},
        ]},
        {"name": "⚔️ ── PvP・戦争 ──",
         "access": {"residents": WRITE, "rp_master": WRITE, "staff": WRITE}, "channels": [
            {"name": "📜｜pvpルール", "access": {"residents": READ},
             "topic": "PvP可能エリア・禁止行為・キル後のアイテムの扱い・戦争のルール"},
            {"name": "⚔️｜決闘申請"},
            {"name": "🏰｜宣戦布告", "topic": "勢力間の戦争・抗争の宣言（RP進行役が承認）"},
            {"name": "🕊️｜同盟・停戦"},
            {"name": "📊｜戦績報告"},
            {"name": "🚨｜pvp違反報告"},
            {"name": "作戦会議VC①", "type": "voice"},
            {"name": "作戦会議VC②", "type": "voice"},
            {"name": "戦場VC", "type": "voice"},
        ]},
        {"name": "🎭 ── ロールプレイ ──",
         "access": {"players": WRITE, "rp_master": WRITE, "staff": WRITE}, "channels": [
            {"name": "📖｜rpルール", "access": {"players": READ}},
            {"name": "📰｜天月新聞", "access": {"players": READ}},
            {"name": "🏛️｜国家・勢力"},
            {"name": "🗺️｜土地申請"},
            {"name": "🪪｜キャラシート"},
            {"name": "🎭｜rp本編"},
            {"name": "🗣️｜中の人雑談"},
            {"name": "⚔️｜ギルド募集"},
            {"name": "RP-VC", "type": "voice"},
        ]},
        {"name": "🛏️ ── 宿 ──", "access": {"residents": WRITE, "staff": WRITE}, "channels": [
            {"name": "🛏️｜宿・部屋作成", "access": {"residents": READ},
             "topic": "ダッシュボード「部屋」から一般宿・高級宿・カスタムVCの作成パネルを設置（部屋はこのカテゴリーに作られる）"},
        ]},
        {"name": "🎉 ── イベント ──", "access": {"residents": WRITE, "staff": WRITE, "event_lead": MANAGE}, "channels": [
            {"name": "📢｜イベント告知", "access": {"residents": READ}},
            {"name": "🙋｜参加受付"},
            {"name": "🏆｜結果発表", "access": {"residents": READ}},
            {"name": "💬｜イベント雑談"},
            {"name": "📝｜イベント企画", "access": {"residents": HIDDEN}, "topic": "イベント統括・運営だけが見られる"},
            {"name": "イベントVC", "type": "voice"},
        ]},
        {"name": "⛪ ── 教会 ──", "access": {"residents": WRITE, "priests": WRITE, "staff": WRITE, "priest_lead": MANAGE}, "channels": [
            {"name": "📜｜教会の案内", "access": {"residents": READ}},
            {"name": "⛪｜告解室", "access": {"residents": READ},
             "topic": "ダッシュボード「チケット」から告解チケットのパネルを設置（司祭統括・司祭が担当）"},
            {"name": "📖｜教義・聖典", "access": {"residents": READ}},
            {"name": "🙏｜祈りの間"},
            {"name": "📝｜司祭会議", "access": {"residents": HIDDEN}, "topic": "司祭統括・司祭・運営だけが見られる"},
            {"name": "礼拝堂VC", "type": "voice"},
        ]},
        {"name": "🎲 ── 娯楽 ──", "access": {"residents": WRITE, "staff": WRITE, "casino_staff": WRITE, "casino_lead": MANAGE}, "channels": [
            {"name": "🎰｜カジノ"},
            {"name": "🎁｜ガチャ", "topic": "/運営 福引パネル設置"},
            {"name": "♟️｜ボードゲーム", "topic": "オセロ・チェス・将棋"},
            {"name": "🃏｜ポーカー"},
            {"name": "🛍️｜ショップ"},
            {"name": "🎮｜ゲームvc作成", "access": {"residents": READ},
             "topic": "ダッシュボード「部屋」からゲームVC・賭博VCの作成パネルを設置"},
        ]},
        {"name": "⚖️ ── 評価員室 ──", "access": {"eval_staff": WRITE, "staff": WRITE, "eval_lead": MANAGE}, "channels": [
            {"name": "📋｜評価会議"},
            {"name": "📝｜評価記録"},
            {"name": "📊｜評価対象一覧"},
            {"name": "評価員会議", "type": "voice"},
        ]},
        # 評価落ち専用
        {"name": "⛓️ ── 再評価 ──", "access": {"failed": WRITE, "eval_staff": WRITE, "staff": WRITE, "failed_lead": MANAGE}, "channels": [
            {"name": "📜｜評価落ちの案内", "access": {"failed": READ}},
            {"name": "📮｜再評価申請"},
            {"name": "💬｜評価落ち待機所"},
            {"name": "評価落ちVC", "type": "voice"},
        ]},
        # 違反者専用
        {"name": "🚫 ── 違反者 ──", "access": {"violator": WRITE, "staff": WRITE, "violator_lead": MANAGE}, "channels": [
            {"name": "📜｜違反者の案内", "access": {"violator": READ}},
            {"name": "⚠️｜処分通知", "access": {"violator": READ}},
            {"name": "📝｜反省文"},
            {"name": "📮｜異議申し立て"},
            {"name": "違反者VC", "type": "voice"},
        ]},
        {"name": "🛡️ ── 運営 ──", "access": {"staff": WRITE}, "channels": [
            {"name": "🛡️｜運営連絡"},
            {"name": "📌｜運営メモ"},
            {"name": "運営会議", "type": "voice"},
        ]},
        {"name": "📂 ── ログ ──", "access": {"staff": WRITE}, "channels": [
            {"name": "📥｜入退室ログ", "logs": ["member_join_leave"]},
            {"name": "✏️｜メッセージログ", "logs": ["message_edit", "message_delete"]},
            {"name": "🔊｜vcログ", "logs": ["vc_join_leave"]},
            {"name": "🧾｜通貨ログ", "logs": ["currency", "role_salary", "member_transfer"]},
            {"name": "🛍️｜ショップ・ガチャログ", "logs": ["shop", "shop_extend", "gacha"]},
            {"name": "🎰｜カジノログ", "logs": ["gambling"]},
            {"name": "📋｜評価・面接ログ", "logs": ["evaluation_failure", "interviewer"]},
            {"name": "🛡️｜荒らし対策ログ", "logs": ["antigrief"]},
            {"name": "⛏️｜マイクラ管理ログ"},
        ]},
    ],
}


# 「でっぱ寿司」= 寿司屋モチーフの評価鯖。部署ごとに 統括・副統括・係 の3段のロールを持つ
_DEPPA_LEAD_PERMS = {"manage_messages": True, "move_members": True, "mute_members": True}


_NETA = ["マグロ", "中トロ", "サーモン", "ハマチ", "タイ", "エビ", "イカ", "タコ", "ウニ", "イクラ", "穴子", "玉子"]


DEPPA_SUSHI = {
    "name": "でっぱ寿司",
    "description": "寿司屋モチーフの評価鯖",
    "groups": {
        # 板前（運営）は鯖主・副鯖主・各統括に付ける
        "staff": ["owner", "vice_owner", "itamae"],
        "eval_staff": ["eval_lead", "eval_vice", "evaluator"],
        "interviewer": ["noren_lead", "noren_vice", "noren"],
        "event_staff": ["event_lead", "event_vice", "patissier"],
        "game_staff": ["game_lead", "game_vice", "game"],
        "fish_staff": ["fish_lead", "fish_vice", "fish"],
        "night_staff": ["sake_lead", "sake_staff", "sake_cast"],
        "stamp_staff": ["stamp_lead", "stamp"],
        # 本面・準面
        "members": ["futokyaku", "joren"],
        "main": ["futokyaku"],
        "candidate": ["ichigen"],
        # 本面・準面・仮メン
        "residents": ["futokyaku", "joren", "ichigen"],
        "failed": ["hosokyaku"],
    },
    "roles": [
        {"key": "owner", "name": "大将", "color": 0xC0392B, "hoist": True,
         "perms": {"administrator": True}, "settings": ["ADMIN_ROLE_IDS"]},
        {"key": "vice_owner", "name": "親方", "color": 0xE74C3C, "hoist": True,
         "perms": _STAFF_PERMS, "settings": ["ADMIN_ROLE_IDS"]},
        {"key": "itamae", "name": "板前", "color": 0xF5B041, "hoist": True,
         "perms": _STAFF_PERMS, "settings": ["ADMIN_ROLE_IDS"]},
        # 評価員
        {"key": "eval_lead", "name": "食べログ隊長", "color": 0x8E44AD, "hoist": True,
         "perms": _DEPPA_LEAD_PERMS, "settings": ["EVALUATOR_TIER3_ROLE_IDS"]},
        {"key": "eval_vice", "name": "食べログ副隊長", "color": 0x9B59B6, "hoist": True,
         "perms": {"move_members": True}, "settings": ["EVALUATOR_TIER2_ROLE_IDS"]},
        {"key": "evaluator", "name": "食べログ民", "color": 0xAF7AC5, "hoist": True,
         "perms": {"move_members": True}, "settings": ["EVALUATOR_ROLE_IDS"]},
        # 面接官
        {"key": "noren_lead", "name": "のれん番", "color": 0x2471A3, "hoist": True,
         "perms": _DEPPA_LEAD_PERMS, "settings": ["INTERVIEWER_ROLE_IDS"]},
        {"key": "noren_vice", "name": "のれん番補佐", "color": 0x2E86C1, "hoist": True,
         "perms": {"move_members": True}, "settings": ["INTERVIEWER_ROLE_IDS"]},
        {"key": "noren", "name": "のれん係", "color": 0x5DADE2, "hoist": True,
         "perms": {"move_members": True}, "settings": ["INTERVIEWER_ROLE_IDS"]},
        # イベンター
        {"key": "event_lead", "name": "パティスリー店長", "color": 0xD81B60, "hoist": True,
         "perms": _DEPPA_LEAD_PERMS, "settings": ["EVENT_MANAGER_ROLE_IDS"]},
        {"key": "event_vice", "name": "パティスリー副店長", "color": 0xEC407A, "hoist": True,
         "perms": {"move_members": True}, "settings": ["EVENT_MANAGER_ROLE_IDS"]},
        {"key": "patissier", "name": "パティシエ", "color": 0xF48FB1, "hoist": True},
        # ゲーム
        {"key": "game_lead", "name": "サイド大臣", "color": 0x117A65, "hoist": True, "perms": _DEPPA_LEAD_PERMS},
        {"key": "game_vice", "name": "サイド副大臣", "color": 0x16A085, "hoist": True, "perms": {"move_members": True}},
        {"key": "game", "name": "サイド参謀", "color": 0x48C9B0, "hoist": True},
        # 評価落ち担当
        {"key": "fish_lead", "name": "鮮魚商店長", "color": 0x1F618D, "hoist": True, "perms": _DEPPA_LEAD_PERMS},
        {"key": "fish_vice", "name": "鮮魚商副店長", "color": 0x2874A6, "hoist": True, "perms": {"move_members": True}},
        {"key": "fish", "name": "鮮魚商", "color": 0x3498DB, "hoist": True},
        # スタンプ
        {"key": "stamp_lead", "name": "焼印職人頭", "color": 0xBA4A00, "hoist": True,
         "perms": _DEPPA_LEAD_PERMS, "settings": ["EMBLEM_MANAGER_ROLE_ID"]},
        {"key": "stamp", "name": "焼印職人", "color": 0xE67E22, "hoist": True, "settings": ["EMBLEM_MASTER_ROLE_IDS"]},
        # 夜色
        {"key": "sake_lead", "name": "酒屋店長", "color": 0x512E5F, "hoist": True, "perms": _DEPPA_LEAD_PERMS},
        {"key": "sake_staff", "name": "酒屋店員", "color": 0x2C3E50, "hoist": True},
        {"key": "sake_cast", "name": "酒屋キャスト", "color": 0x6C3483, "hoist": True},
        # プレイヤー
        {"key": "futokyaku", "name": "太客", "color": 0xF1C40F, "hoist": True,
         "settings": ["MAIN_SUB_MEMBER_ROLE_IDS", "MAIN_MEMBER_ROLE_IDS"]},
        {"key": "joren", "name": "常連", "color": 0xF8C471, "hoist": True,
         "settings": ["MAIN_SUB_MEMBER_ROLE_IDS", "SUB_MEMBER_ROLE_IDS"]},
        {"key": "ichigen", "name": "一見さん", "color": 0xBDC3C7, "hoist": True, "settings": ["NEW_MEMBER_ROLE_IDS"]},
        {"key": "hosokyaku", "name": "細客", "color": 0x7F8C8D, "settings": ["DOWNGRADE_ROLE_ID"]},
        # 準面以上の属性ロール（自由選択）
        {"key": "attr_akami", "name": "赤身", "color": 0xE74C3C},
        {"key": "attr_shiromi", "name": "白身", "color": 0xECF0F1},
        {"key": "attr_kai", "name": "貝類", "color": 0xA04000},
        {"key": "attr_gunkan", "name": "軍艦", "color": 0x1C2833},
        {"key": "attr_maki", "name": "巻物", "color": 0x58D68D},
        # 本面以上の好きなネタ（自由選択）
        *[{"key": f"neta_{i}", "name": n} for i, n in enumerate(_NETA)],
    ],
    "categories": [
        {"name": "🏮 ── のれん ──", "access": {"everyone": READ, "staff": WRITE}, "channels": [
            {"name": "🍣｜いらっしゃいませ"},
            {"name": "📜｜店のきまり"},
            {"name": "📢｜お知らせ"},
            {"name": "🗒️｜役職一覧", "topic": "大将・親方・板前（鯖主・副鯖主・各統括に付与）と各部署の役職"},
            {"name": "🔰｜入店手続き", "access": {"interviewer": WRITE},
             "topic": "ダッシュボード「面接」から面接チケットのパネルを設置"},
        ]},
        {"name": "🚪 ── 面接 ──",
         "access": {"everyone": WRITE, "residents": HIDDEN, "failed": HIDDEN, "interviewer": WRITE, "staff": WRITE},
         "channels": [
            {"name": "💬｜面接待合室"},
            {"name": "面接室", "type": "voice"},
        ]},
        {"name": "🍽️ ── カウンター（評価）──", "setting": "EVALUATION_CATEGORY_ID",
         "access": {"candidate": WRITE, "members": WRITE, "eval_staff": WRITE, "staff": WRITE}, "channels": [
            {"name": "📋｜評価の流れ", "access": {"candidate": READ, "members": READ}},
            {"name": "🙋｜自己紹介", "setting": "SELF_INTRO_CHANNEL_IDS"},
            {"name": "💬｜評価雑談"},
            {"name": "評価VC①", "type": "voice"},
            {"name": "評価VC②", "type": "voice"},
            {"name": "評価VC③", "type": "voice"},
        ]},
        {"name": "🍣 ── 店内 ──", "access": {"residents": WRITE, "staff": WRITE}, "channels": [
            {"name": "💬｜雑談"},
            {"name": "📸｜画像・スクショ"},
            {"name": "🤖｜コマンド"},
            {"name": "📞｜通話募集", "topic": "ダッシュボード「通話募集掲示板」からパネルを設置"},
            {"name": "🎉｜レベルアップ", "setting": "LEVEL_UP_CHANNEL_ID", "access": {"residents": READ}},
            # 準面以上
            {"name": "🏷️｜属性ロール", "access": {"candidate": HIDDEN, "members": READ},
             "topic": "/運営 任意ロールパネル設置 で 赤身（活発・元気）／白身（かっこいい）／貝類（大人）／軍艦（個性的）／巻物（かわいい）のパネルを置く"},
            # 本面以上
            {"name": "🍣｜好きなネタ", "access": {"residents": HIDDEN, "main": READ},
             "topic": "/運営 任意ロールパネル設置 で好きなネタのロールのパネルを置く（本面以上）"},
            {"name": "雑談VC", "type": "voice"},
            {"name": "➕ VC作成", "type": "voice", "auto_vc": True},
        ]},
        {"name": "🎂 ── パティスリー（イベント）──",
         "access": {"residents": WRITE, "event_staff": WRITE, "staff": WRITE}, "channels": [
            {"name": "📢｜イベント告知", "access": {"residents": READ}},
            {"name": "💬｜イベント雑談"},
            {"name": "💡｜イベント要望"},
            {"name": "イベントVC", "type": "voice"},
        ]},
        {"name": "🎲 ── サイドメニュー（ゲーム）──",
         "access": {"residents": WRITE, "game_staff": WRITE, "staff": WRITE}, "channels": [
            {"name": "🎰｜カジノ"},
            {"name": "🎁｜ガチャ", "topic": "/運営 福引パネル設置"},
            {"name": "♟️｜ボードゲーム", "topic": "オセロ・チェス・将棋"},
            {"name": "🃏｜ポーカー"},
            {"name": "🛍️｜ショップ"},
            {"name": "🎮｜ゲームvc作成", "access": {"residents": READ},
             "topic": "ダッシュボード「部屋」からゲームVC・賭博VCの作成パネルを設置"},
            {"name": "ゲームVC", "type": "voice"},
        ]},
        {"name": "🍶 ── 夜の酒屋 ──", "access": {"members": WRITE, "night_staff": WRITE, "staff": WRITE}, "channels": [
            {"name": "📜｜酒屋の案内", "access": {"members": READ}},
            {"name": "🍶｜カウンター"},
            {"name": "💌｜指名・予約"},
            {"name": "酒屋VC①", "type": "voice"},
            {"name": "酒屋VC②", "type": "voice"},
        ]},
        {"name": "🛏️ ── 宿 ──", "access": {"residents": WRITE, "staff": WRITE}, "channels": [
            {"name": "🛏️｜宿・部屋作成", "access": {"residents": READ},
             "topic": "ダッシュボード「部屋」から一般宿・高級宿・カスタムVCの作成パネルを設置（部屋はこのカテゴリーに作られる）"},
        ]},
        {"name": "🎫 ── 窓口 ──",
         "access": {"members": READ, "candidate": READ, "failed": READ, "staff": WRITE}, "channels": [
            {"name": "🎫｜お問い合わせ", "topic": "ダッシュボード「チケット」からお問い合わせパネルを設置"},
            {"name": "🎭｜匿名チャット", "topic": "ダッシュボード「チケット」から匿名チャットパネルを設置"},
        ]},
        # スタンプ（焼印職人が担当）。依頼チケットはパネルを置いたチャンネルと同じカテゴリーに作られる
        {"name": "🔥 ── 焼印屋（スタンプ）──",
         "access": {"members": READ, "candidate": READ, "stamp_staff": WRITE, "staff": WRITE}, "channels": [
            {"name": "📜｜スタンプの案内", "topic": "スタンプ制作の流れ・料金・納期"},
            {"name": "🎨｜スタンプ依頼", "topic": "ダッシュボード「チケット」からスタンプ制作依頼パネルを設置（依頼チケットはこのカテゴリーに作られる）"},
            {"name": "🖼️｜スタンプ見本", "topic": "焼印職人の作品・完成したスタンプ"},
        ]},
        # 評価落ち（細客）専用。鮮魚商が担当
        {"name": "🐟 ── 鮮魚市場（再評価）──",
         "access": {"failed": WRITE, "fish_staff": WRITE, "eval_staff": WRITE, "staff": WRITE}, "channels": [
            {"name": "📜｜細客の案内", "access": {"failed": READ}},
            {"name": "📮｜再評価申請"},
            {"name": "💬｜細客待機所"},
            {"name": "細客VC", "type": "voice"},
        ]},
        # 部署の控室（その部署と運営だけ）
        {"name": "📝 ── 食べログ本部 ──", "access": {"eval_staff": WRITE, "staff": WRITE}, "channels": [
            {"name": "📋｜評価会議"},
            {"name": "📝｜評価記録"},
            {"name": "📊｜評価対象一覧"},
            {"name": "食べログ会議", "type": "voice"},
        ]},
        {"name": "🚪 ── のれん番控室 ──", "access": {"interviewer": WRITE, "staff": WRITE}, "channels": [
            {"name": "💬｜面接官連絡"},
            {"name": "📝｜面接記録"},
            {"name": "面接官会議", "type": "voice"},
        ]},
        {"name": "🎂 ── パティスリー厨房 ──", "access": {"event_staff": WRITE, "staff": WRITE}, "channels": [
            {"name": "💬｜イベンター連絡"},
            {"name": "🗓️｜イベント企画"},
            {"name": "イベンター会議", "type": "voice"},
        ]},
        {"name": "🎲 ── サイド参謀本部 ──", "access": {"game_staff": WRITE, "staff": WRITE}, "channels": [
            {"name": "💬｜ゲーム運営連絡"},
            {"name": "🗓️｜ゲーム企画"},
            {"name": "ゲーム運営会議", "type": "voice"},
        ]},
        {"name": "🐟 ── 鮮魚商控室 ──", "access": {"fish_staff": WRITE, "staff": WRITE}, "channels": [
            {"name": "💬｜鮮魚商連絡"},
            {"name": "📝｜細客の記録"},
            {"name": "鮮魚商会議", "type": "voice"},
        ]},
        {"name": "🔥 ── 焼印工房 ──", "access": {"stamp_staff": WRITE, "staff": WRITE}, "channels": [
            {"name": "💬｜焼印職人連絡"},
            {"name": "📋｜制作進捗", "topic": "受けた依頼・担当・締め切り"},
            {"name": "📦｜納品記録"},
            {"name": "焼印職人会議", "type": "voice"},
        ]},
        {"name": "🍶 ── 酒屋裏方 ──", "access": {"night_staff": WRITE, "staff": WRITE}, "channels": [
            {"name": "💬｜酒屋連絡"},
            {"name": "📋｜シフト・指名表"},
            {"name": "酒屋スタッフVC", "type": "voice"},
        ]},
        {"name": "🔪 ── 板場（運営）──", "access": {"staff": WRITE}, "channels": [
            {"name": "🔪｜運営連絡"},
            {"name": "📌｜運営メモ"},
            {"name": "👑｜統括会議"},
            {"name": "運営会議", "type": "voice"},
        ]},
        {"name": "📂 ── ログ ──", "access": {"staff": WRITE}, "channels": [
            {"name": "📥｜入退室ログ", "logs": ["member_join_leave"]},
            {"name": "✏️｜メッセージログ", "logs": ["message_edit", "message_delete"]},
            {"name": "🔊｜vcログ", "logs": ["vc_join_leave"]},
            {"name": "🧾｜通貨ログ", "logs": ["currency", "role_salary", "member_transfer"]},
            {"name": "🛍️｜ショップ・ガチャログ", "logs": ["shop", "shop_extend", "gacha"]},
            {"name": "🎰｜カジノログ", "logs": ["gambling"]},
            {"name": "📋｜評価・面接ログ", "logs": ["evaluation_failure", "interviewer"]},
            {"name": "🛡️｜荒らし対策ログ", "logs": ["antigrief"]},
        ]},
    ],
}


TEMPLATES = {"zero_tengetsu": ZERO_TENGETSU, "deppa_sushi": DEPPA_SUSHI}
