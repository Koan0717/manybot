"""権限の段階と、権限グループ（設定キーとロール）の定義。"""


# hidden: 見えない / read: 見るだけ（リアクション・VC参加は可、発言不可） / write: 発言・通話可
# manage: write ＋ チャンネルの管理（各統括が担当カテゴリーで使う）
HIDDEN, READ, WRITE, MANAGE = "hidden", "read", "write", "manage"


# 権限グループ（ロールキーの集まり）。everyone は @everyone
GROUPS = {
    "staff": ["owner", "admin"],
    "eval_staff": ["owner", "admin", "eval_lead", "evaluator"],
    "interviewer": ["interviewer"],
    "members": ["main", "sub"],
    # 住民（本・準）＋仮メン
    "residents": ["main", "sub", "candidate"],
    # 住民＋仮メン＋評価落ち（マイクラ・RP に参加できる人）
    "players": ["main", "sub", "candidate", "failed"],
    "candidate": ["candidate"],
    "pending": ["pending"],
    "failed": ["failed"],
    "violator": ["violator"],
    "rp_master": ["rp_master"],
    "priests": ["priest_lead", "priest"],
    "mc_staff": ["mc_staff"],
}


_STAFF_PERMS = dict(
    manage_channels=True, manage_roles=True, manage_messages=True, manage_nicknames=True,
    kick_members=True, ban_members=True, moderate_members=True, view_audit_log=True,
    mute_members=True, deafen_members=True, move_members=True, mention_everyone=True,
)
