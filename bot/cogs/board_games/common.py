"""チェス・将棋で共有する状態と定数。"""


_bot_instance = None


# key: (game, guild_id, channel_id) または (game, "dm", user_id)
sessions: dict = {}


LEVEL_NAMES = {1: "簡単", 2: "普通", 3: "中級", 4: "難しい", 5: "最難関", 6: "超難関"}


IDLE_LIMIT_SEC = 10 * 60  # これだけ手が進まなければ、手番の人の時間切れ負け


def _truthy(v) -> bool:
    return v is True or str(v).lower() == "true"
