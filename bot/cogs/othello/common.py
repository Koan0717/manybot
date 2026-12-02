"""オセロ全体で共有する状態。"""


_bot_instance = None


# セッション管理辞書 key: (guild_id, channel_id) または ("dm", user_id)
game_sessions: dict = {}
