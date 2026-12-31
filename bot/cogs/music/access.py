"""アクティビティ音楽再生可能者の権限チェック（未設定時は全員不許可）。"""
from __future__ import annotations

import json
import re

ACTIVITY_MUSIC_ALLOWED_USER_IDS_KEY = "ACTIVITY_MUSIC_ALLOWED_USER_IDS"
ACTIVITY_MUSIC_ALLOWED_ROLE_IDS_KEY = "ACTIVITY_MUSIC_ALLOWED_ROLE_IDS"

_SNOWFLAKE_RE = re.compile(r"\d{15,25}")


def _ids_from(raw) -> set[str]:
    if raw is None or raw == "":
        return set()
    if isinstance(raw, (list, tuple, set)):
        return {str(v).strip() for v in raw if str(v).strip().isdigit()}
    text = raw if isinstance(raw, str) else json.dumps(raw)
    found = _SNOWFLAKE_RE.findall(text)
    if found:
        return set(found)
    return {s for s in re.findall(r"\d+", text)}


def is_music_allowed(bot, guild, user_id: int) -> bool:
    settings_map = getattr(bot, "bot_settings", None) or {}
    guild_settings = settings_map.get(guild.id) or {}
    allowed_users = _ids_from(guild_settings.get(ACTIVITY_MUSIC_ALLOWED_USER_IDS_KEY))
    allowed_roles = _ids_from(guild_settings.get(ACTIVITY_MUSIC_ALLOWED_ROLE_IDS_KEY))

    if not allowed_users and not allowed_roles:
        return False

    if str(user_id) in allowed_users:
        return True

    member = guild.get_member(user_id) if hasattr(guild, "get_member") else None
    if member is None:
        return False
    member_role_ids = {str(r.id) for r in getattr(member, "roles", [])}
    return bool(member_role_ids & allowed_roles)
