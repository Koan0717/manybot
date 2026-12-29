"""VC作成パネル（自由追加・削除対応、初期枠: プライベート・ラウンジ・オープン）の設定読み込み・ボタンView・VC作成処理。"""
from __future__ import annotations

import asyncio
import copy
import datetime
import json
import re
import time

import discord

import database
from helpers import JST, circled_to_int, get_circled_number, get_setting
from .stream import stream_status_text

SETTING_KEY = "VC_SIZE_PANEL_CONFIG"
MAX_VC_PANEL_ITEMS = 25
SIZE_KEYS = ("small", "medium", "large")
SIZE_KEY_TO_ROOM_TYPE = {
    "small": "少人数VC",
    "medium": "中人数VC",
    "large": "大人数VC",
}
ROOM_TYPE_TO_SIZE_KEY = {v: k for k, v in SIZE_KEY_TO_ROOM_TYPE.items()}
SIZE_BUTTON_META = {
    "small": ("persistent_vc_size_small_btn", "🛋️", discord.ButtonStyle.primary),
    "medium": ("persistent_vc_size_medium_btn", "💬", discord.ButtonStyle.success),
    "large": ("persistent_vc_size_large_btn", "🌐", discord.ButtonStyle.secondary),
}
BUTTON_STYLES = (
    discord.ButtonStyle.primary,
    discord.ButtonStyle.success,
    discord.ButtonStyle.secondary,
)
CUSTOM_ROOM_TYPE_PREFIX = "vc_panel:"
_ITEM_ID_RE = re.compile(r"^[A-Za-z0-9_-]{1,32}$")
_CUSTOM_EMOJI_RE = re.compile(r"^<a?:[A-Za-z0-9_]+:[0-9]+>$")
_PAREN_NUM_RE = re.compile(r"^\(([1-9]\d*)\)$")
_RECENT_CHANNEL_TTL_SEC = 15.0
EMPTY_SIZE_PANEL_TIMEOUT_SEC = 180


def _make_default_rule(
    label: str,
    user_limit: int,
    base_name: str,
    item_id: str = "",
    emoji: str = "🔊",
) -> dict:
    return {
        "id": item_id,
        "enabled": True,
        "emoji": emoji,
        "label": label,
        "user_limit": user_limit,
        "category_mode": "same",
        "category_id": "",
        "base_name": base_name,
        "allow_rename": True,
        "allow_stream": True,
        "allow_limit_change": True,
        "include_owner_name": True,
        "use_numbering": False,
        "show_panel": True,
        "is_invite_only": False,
        "invite_visible_role_ids": [],
        "allowed_role_ids": [],
    }


_LEGACY_DEFAULTS = {
    "small": _make_default_rule("プライベート", 4, "🔊━プライベート({user})", item_id="small", emoji="🛋️"),
    "medium": _make_default_rule("ラウンジ", 8, "🔊━ラウンジ({user})", item_id="medium", emoji="💬"),
    "large": _make_default_rule("オープン", 0, "🔊━オープン({user})", item_id="large", emoji="🌐"),
}

DEFAULT_VC_SIZE_PANEL_CONFIG = {
    "panel_title": "🔊 VC作成パネル",
    "panel_description": "下のボタンから用途や人数に合ったVCを作成できます。全員退出すると自動で削除されます。",
    "panel_channel_id": "",
    "items": [
        copy.deepcopy(_LEGACY_DEFAULTS["small"]),
        copy.deepcopy(_LEGACY_DEFAULTS["medium"]),
        copy.deepcopy(_LEGACY_DEFAULTS["large"]),
    ],
}

_NON_EMOJI_TEXT_RE = re.compile(r"[\x00-\x7f\u3000-\u30ff\u3400-\u9fff\uff00-\uffef]")
_STANDARD_EMOJI_RE = re.compile(r"[\u2300-\u23ff\u2600-\u27bf\u2b00-\u2bff\U0001f000-\U0001faff]")


def item_room_type(item_id: str) -> str:
    if not isinstance(item_id, str):
        return ""
    cleaned = item_id.strip()
    if not _ITEM_ID_RE.match(cleaned):
        return ""
    return SIZE_KEY_TO_ROOM_TYPE.get(cleaned, f"{CUSTOM_ROOM_TYPE_PREFIX}{cleaned}")


def room_type_to_item_id(room_type: str) -> str | None:
    if not isinstance(room_type, str) or not room_type:
        return None
    if room_type in ROOM_TYPE_TO_SIZE_KEY:
        return ROOM_TYPE_TO_SIZE_KEY[room_type]
    if room_type.startswith(CUSTOM_ROOM_TYPE_PREFIX):
        candidate = room_type[len(CUSTOM_ROOM_TYPE_PREFIX):]
        if _ITEM_ID_RE.match(candidate):
            return candidate
    return None


def _safe_button_emoji(raw: str | None):
    if not isinstance(raw, str):
        return None
    s = raw.strip()
    if not s:
        return None
    if _CUSTOM_EMOJI_RE.match(s):
        try:
            return discord.PartialEmoji.from_str(s)
        except Exception:
            return None
    if len(s) <= 16 and not _NON_EMOJI_TEXT_RE.search(s) and _STANDARD_EMOJI_RE.search(s):
        return s
    return None


def _parse_id_list(raw) -> list[int]:
    if not isinstance(raw, list):
        return []
    result: list[int] = []
    seen: set[int] = set()
    for item in raw:
        s = str(item).strip()
        if s.isdigit():
            val = int(s)
            if val not in seen:
                seen.add(val)
                result.append(val)
    return result


def _clamp_user_limit(raw, fallback: int) -> int:
    try:
        n = int(raw)
    except (TypeError, ValueError):
        return fallback
    return max(0, min(99, n))


def _sanitize_text(raw, max_len: int, fallback: str) -> str:
    if not isinstance(raw, str):
        return fallback
    trimmed = raw.strip()[:max_len]
    return trimmed or fallback


def _sanitize_emoji(raw, fallback: str) -> str:
    if not isinstance(raw, str):
        return fallback
    return raw.strip()[:32]


def _allocate_item_id(raw_id, used_ids: set[str]) -> str:
    if isinstance(raw_id, str):
        trimmed = raw_id.strip()
        if _ITEM_ID_RE.match(trimmed) and trimmed not in used_ids:
            used_ids.add(trimmed)
            return trimmed
    n = 1
    while f"item_{n}" in used_ids:
        n += 1
    new_id = f"item_{n}"
    used_ids.add(new_id)
    return new_id


def _normalize_rule(raw, fallback: dict, forced_id: str) -> dict:
    r = raw if isinstance(raw, dict) else {}
    category_mode = "custom" if r.get("category_mode") == "custom" else "same"
    raw_cat = r.get("category_id")
    cat_id = str(raw_cat).strip() if raw_cat is not None else ""
    if not cat_id.isdigit():
        cat_id = ""
    base_name = r["base_name"][:80] if isinstance(r.get("base_name"), str) else fallback["base_name"]
    return {
        "id": forced_id,
        "enabled": r["enabled"] if isinstance(r.get("enabled"), bool) else fallback["enabled"],
        "emoji": _sanitize_emoji(r.get("emoji"), fallback["emoji"]),
        "label": _sanitize_text(r.get("label"), 30, fallback["label"]),
        "user_limit": fallback["user_limit"] if "user_limit" not in r else _clamp_user_limit(r.get("user_limit"), fallback["user_limit"]),
        "category_mode": category_mode,
        "category_id": cat_id,
        "base_name": base_name,
        "allow_rename": r["allow_rename"] if isinstance(r.get("allow_rename"), bool) else fallback["allow_rename"],
        "allow_stream": r["allow_stream"] if isinstance(r.get("allow_stream"), bool) else fallback["allow_stream"],
        "allow_limit_change": r["allow_limit_change"] if isinstance(r.get("allow_limit_change"), bool) else fallback["allow_limit_change"],
        "include_owner_name": r["include_owner_name"] if isinstance(r.get("include_owner_name"), bool) else fallback["include_owner_name"],
        "use_numbering": r["use_numbering"] if isinstance(r.get("use_numbering"), bool) else fallback["use_numbering"],
        "show_panel": r["show_panel"] if isinstance(r.get("show_panel"), bool) else fallback["show_panel"],
        "is_invite_only": r["is_invite_only"] if isinstance(r.get("is_invite_only"), bool) else fallback["is_invite_only"],
        "invite_visible_role_ids": _parse_id_list(r.get("invite_visible_role_ids")),
        "allowed_role_ids": _parse_id_list(r.get("allowed_role_ids")),
    }


def _normalize_config_dict(raw) -> dict:
    if not isinstance(raw, dict):
        return copy.deepcopy(DEFAULT_VC_SIZE_PANEL_CONFIG)
    panel_title = _sanitize_text(raw.get("panel_title"), 100, DEFAULT_VC_SIZE_PANEL_CONFIG["panel_title"])
    panel_description = _sanitize_text(raw.get("panel_description"), 1000, DEFAULT_VC_SIZE_PANEL_CONFIG["panel_description"])
    raw_panel_ch = raw.get("panel_channel_id")
    panel_channel_id = str(raw_panel_ch).strip() if raw_panel_ch is not None else ""
    if not panel_channel_id.isdigit():
        panel_channel_id = ""

    items_raw = raw.get("items")
    if isinstance(items_raw, list):
        if len(items_raw) == 0:
            return {
                "panel_title": panel_title,
                "panel_description": panel_description,
                "panel_channel_id": panel_channel_id,
                "items": copy.deepcopy(DEFAULT_VC_SIZE_PANEL_CONFIG["items"]),
            }
        used_ids: set[str] = set()
        items: list[dict] = []
        for entry in items_raw[:MAX_VC_PANEL_ITEMS]:
            r = entry if isinstance(entry, dict) else {}
            item_id = _allocate_item_id(r.get("id"), used_ids)
            fallback = _LEGACY_DEFAULTS.get(item_id) or _make_default_rule("新しいVC", 0, "🔊━{user}の部屋", item_id=item_id, emoji="🔊")
            items.append(_normalize_rule(r, fallback, item_id))
        return {
            "panel_title": panel_title,
            "panel_description": panel_description,
            "panel_channel_id": panel_channel_id,
            "items": items,
        }

    sizes_raw = raw.get("sizes")
    if isinstance(sizes_raw, dict):
        return {
            "panel_title": panel_title,
            "panel_description": panel_description,
            "panel_channel_id": panel_channel_id,
            "items": [_normalize_rule(sizes_raw.get(key), _LEGACY_DEFAULTS[key], key) for key in SIZE_KEYS],
        }

    return {
        "panel_title": panel_title,
        "panel_description": panel_description,
        "panel_channel_id": panel_channel_id,
        "items": copy.deepcopy(DEFAULT_VC_SIZE_PANEL_CONFIG["items"]),
    }


def get_vc_size_panel_config(bot, guild_id: int | None) -> dict:
    raw = get_setting(bot, SETTING_KEY, guild_id)
    if isinstance(raw, str):
        try:
            raw = json.loads(raw)
        except Exception:
            raw = None
    return _normalize_config_dict(raw)


def get_vc_size_rule(bot, guild_id: int | None, size_key: str) -> dict | None:
    cfg = get_vc_size_panel_config(bot, guild_id)
    for item in cfg["items"]:
        if item["id"] == size_key:
            return item
    return None


def format_size_button_label(rule: dict) -> str:
    label = rule.get("label") or "VC"
    limit = _clamp_user_limit(rule.get("user_limit"), 0)
    suffix = f" (最大{limit}人)" if limit > 0 else " (無制限)"
    return f"{label}{suffix}"[:80]


def build_vc_size_panel_embed(bot, guild_id: int | None, guild: discord.Guild | None = None) -> discord.Embed:
    cfg = get_vc_size_panel_config(bot, guild_id)
    embed = discord.Embed(
        title=cfg["panel_title"],
        description=cfg["panel_description"],
        color=discord.Color.blue(),
    )
    for item in cfg["items"][:MAX_VC_PANEL_ITEMS]:
        if not item.get("enabled", True):
            continue
        emoji = (item.get("emoji") or "").strip()
        field_name = f"{emoji} {item['label']}".strip() if emoji else item["label"]
        limit = item.get("user_limit", 0)
        limit_text = f"最大 {limit} 人" if limit > 0 else "人数無制限"
        if item.get("category_mode") == "custom" and item.get("category_id"):
            cat_text = "指定カテゴリー"
            if guild is not None and item["category_id"].isdigit():
                cat = guild.get_channel(int(item["category_id"]))
                if cat is not None:
                    cat_text = getattr(cat, "name", cat_text)
        else:
            cat_text = "パネルと同じカテゴリー"
        notes = [f"人数上限: {limit_text}", f"作成先: {cat_text}"]
        if item.get("is_invite_only"):
            notes.append("招待専用")
        if item.get("allow_stream", True) is False:
            notes.append("画面共有: 不可")
        embed.add_field(
            name=field_name[:256],
            value="\n".join(notes),
            inline=True,
        )
    return embed


def build_channel_name(member_name: str, rule: dict, existing_numbers: set[int] | None = None) -> str:
    base_name_raw = rule.get("base_name") or ""
    if not base_name_raw:
        return f"🔊│{member_name}の部屋"[:100]

    has_user_placeholder = "{user}" in base_name_raw
    base_name = base_name_raw.replace("{user}", member_name)
    include_owner_name = rule.get("include_owner_name", True) and not has_user_placeholder
    channel_name = f"{base_name}│{member_name}" if include_owner_name else base_name

    if rule.get("use_numbering", False):
        used = existing_numbers or set()
        next_num = 1
        while next_num in used:
            next_num += 1
        channel_name = f"{channel_name}ー{get_circled_number(next_num)}"

    return channel_name[:100]


def resolve_target_category(guild: discord.Guild, panel_channel, rule: dict):
    if rule.get("category_mode") == "custom" and rule.get("category_id"):
        raw_id = str(rule["category_id"]).strip()
        if raw_id.isdigit():
            target = guild.get_channel(int(raw_id))
            if target is not None and (
                isinstance(target, discord.CategoryChannel)
                or getattr(target, "type", None) == discord.ChannelType.category
            ):
                return target
    return getattr(panel_channel, "category", None)


def build_channel_overwrites(guild: discord.Guild, member: discord.Member, rule: dict, category=None) -> dict:
    is_invite_only = bool(rule.get("is_invite_only", False))
    allow_stream = rule.get("allow_stream", True) is not False
    allowed_role_ids = _parse_id_list(rule.get("allowed_role_ids"))
    invite_visible_role_ids = _parse_id_list(rule.get("invite_visible_role_ids"))

    if is_invite_only or allowed_role_ids:
        overwrites = {
            guild.default_role: discord.PermissionOverwrite(view_channel=False, connect=False, stream=allow_stream),
            member: discord.PermissionOverwrite(view_channel=True, connect=True, speak=True),
        }
        if allowed_role_ids:
            for rid in allowed_role_ids:
                role = guild.get_role(rid)
                if role:
                    overwrites[role] = discord.PermissionOverwrite(view_channel=True, connect=True)
        elif is_invite_only:
            for rid in invite_visible_role_ids:
                role = guild.get_role(rid)
                if role:
                    overwrites[role] = discord.PermissionOverwrite(view_channel=True, connect=True)
        return overwrites

    raw_cat_ow = getattr(category, "overwrites", None)
    if isinstance(raw_cat_ow, dict):
        overwrites = {
            target: discord.PermissionOverwrite.from_pair(*ow.pair()) if hasattr(ow, "pair") else ow
            for target, ow in raw_cat_ow.items()
        }
    else:
        overwrites = {}

    default_ow = overwrites.get(guild.default_role)
    if default_ow is not None:
        default_ow.stream = allow_stream
    else:
        overwrites[guild.default_role] = discord.PermissionOverwrite(stream=allow_stream)
    return overwrites


def _parse_number_suffix(suffix: str) -> int | None:
    if not suffix:
        return None
    if len(suffix) == 1:
        return circled_to_int(suffix)
    m = _PAREN_NUM_RE.match(suffix)
    return int(m.group(1)) if m else None


def _record_recent_channel(bot, guild_id: int, channel_id: int, channel_name: str) -> None:
    if not hasattr(bot, "recent_size_panel_channels"):
        bot.recent_size_panel_channels = {}
    guild_recent = bot.recent_size_panel_channels.setdefault(guild_id, {})
    guild_recent[channel_id] = (channel_name, time.monotonic())


def _forget_recent_channel(bot, guild_id: int | None, channel_id: int) -> None:
    recent = getattr(bot, "recent_size_panel_channels", None)
    if not isinstance(recent, dict):
        return
    if guild_id is not None:
        guild_recent = recent.get(guild_id)
        if isinstance(guild_recent, dict):
            guild_recent.pop(channel_id, None)
        return
    for guild_recent in recent.values():
        if isinstance(guild_recent, dict):
            guild_recent.pop(channel_id, None)


def _collect_existing_numbers(bot, guild, category, member_name: str, rule: dict) -> set[int]:
    existing_numbers: set[int] = set()
    if not rule.get("use_numbering", False):
        return existing_numbers
    base_without_number = build_channel_name(member_name, {**rule, "use_numbering": False})
    prefix = base_without_number + "ー"

    seen_ids: set[int] = set()
    sources = list(getattr(guild, "voice_channels", None) or []) + list(getattr(category, "voice_channels", None) or [])
    for ch in sources:
        ch_id = getattr(ch, "id", None)
        if ch_id is not None:
            if ch_id in seen_ids:
                continue
            seen_ids.add(ch_id)
        name = getattr(ch, "name", "")
        if isinstance(name, str) and name.startswith(prefix):
            num = _parse_number_suffix(name[len(prefix):])
            if num is not None:
                existing_numbers.add(num)

    recent_all = getattr(bot, "recent_size_panel_channels", None)
    guild_id = getattr(guild, "id", None)
    if isinstance(recent_all, dict) and guild_id is not None:
        guild_recent = recent_all.get(guild_id)
        if isinstance(guild_recent, dict):
            now = time.monotonic()
            for ch_id, (name, created_at) in list(guild_recent.items()):
                if now - created_at > _RECENT_CHANNEL_TTL_SEC:
                    guild_recent.pop(ch_id, None)
                    continue
                if ch_id in seen_ids:
                    continue
                seen_ids.add(ch_id)
                if isinstance(name, str) and name.startswith(prefix):
                    num = _parse_number_suffix(name[len(prefix):])
                    if num is not None:
                        existing_numbers.add(num)

    return existing_numbers


async def handle_vc_size_create(bot, interaction: discord.Interaction, size_key: str):
    # ボタン操作の 3 秒タイムアウトを防ぐため、最初に defer する
    await interaction.response.defer(ephemeral=True)

    room_type = item_room_type(size_key)
    guild = interaction.guild
    member = interaction.user
    if not room_type or guild is None:
        return await interaction.followup.send("❌ サーバー内で操作してください。", ephemeral=True)

    rule = get_vc_size_rule(bot, guild.id, size_key)
    if not rule or not rule.get("enabled", True):
        return await interaction.followup.send("❌ このVCボタンは現在無効です。", ephemeral=True)

    allowed_role_ids = _parse_id_list(rule.get("allowed_role_ids"))
    is_admin = bool(getattr(getattr(member, "guild_permissions", None), "administrator", False))
    if allowed_role_ids and not is_admin:
        member_role_ids = {r.id for r in getattr(member, "roles", [])}
        if not (member_role_ids & set(allowed_role_ids)):
            return await interaction.followup.send("❌ このVCを作成する権限がありません。", ephemeral=True)

    if not hasattr(bot, "creating_size_vcs"):
        bot.creating_size_vcs = set()
    if member.id in bot.creating_size_vcs:
        return await interaction.followup.send("⏳ VCを作成中です。少々お待ちください。", ephemeral=True)
    bot.creating_size_vcs.add(member.id)

    if not hasattr(bot, "size_vc_locks"):
        bot.size_vc_locks = {}
    if not hasattr(bot, "empty_size_panel_vcs"):
        bot.empty_size_panel_vcs = {}
    # 異なるサイズボタン間でも同名チャンネルの採番が重複しないようギルド単位でロックする
    lock = bot.size_vc_locks.setdefault(guild.id, asyncio.Lock())

    try:
        new_channel = None
        allow_stream = rule.get("allow_stream", True) is not False
        is_invite_only = bool(rule.get("is_invite_only", False))

        async with lock:
            existing_rows = await database.get_owned_rooms(member.id, [room_type], guild_id=guild.id)
            for row in existing_rows:
                cid = row["channel_id"]
                existing_channel = bot.get_channel(cid)
                if not existing_channel:
                    try:
                        existing_channel = await bot.fetch_channel(cid)
                    except discord.NotFound:
                        await database.remove_room(cid)
                        continue
                    except Exception:
                        continue
                if existing_channel:
                    if getattr(member, "voice", None) and member.voice.channel:
                        try:
                            await member.move_to(existing_channel)
                            return await interaction.followup.send(
                                f"既にあなたの{rule['label']}VC（{existing_channel.mention}）があるため、そちらに移動しました。",
                                ephemeral=True,
                            )
                        except Exception:
                            pass
                    return await interaction.followup.send(
                        f"既にあなたの{rule['label']}VC（{existing_channel.mention}）があります。こちらから参加してください。",
                        ephemeral=True,
                    )
                await database.remove_room(cid)

            category = resolve_target_category(guild, interaction.channel, rule)
            existing_numbers = _collect_existing_numbers(bot, guild, category, member.display_name, rule)
            channel_name = build_channel_name(member.display_name, rule, existing_numbers)
            overwrites = build_channel_overwrites(guild, member, rule, category=category)
            user_limit = _clamp_user_limit(rule.get("user_limit"), 0)

            new_channel = await guild.create_voice_channel(
                name=channel_name,
                category=category,
                user_limit=user_limit,
                overwrites=overwrites,
                reason=f"VC-Panel ({room_type}) for {member.display_name}",
            )
            _record_recent_channel(bot, guild.id, new_channel.id, new_channel.name)

            far_future = database.get_now_naive() + datetime.timedelta(days=36500)
            await database.add_room(
                new_channel.id,
                member.id,
                room_type,
                far_future,
                trigger_channel_id=None,
                guild_id=guild.id,
            )

        from .control import VCInvitePanelView, VCRenamePanelView

        if rule.get("show_panel", True):
            embed = discord.Embed(
                title="⚙️ 部屋の設定",
                description=f"このボタンから部屋の名前や人数制限を変更できます。\n{stream_status_text(allow_stream)}",
                color=discord.Color.blue(),
            )
            try:
                await new_channel.send(embed=embed, view=VCRenamePanelView())
            except Exception as e:
                print(f"[VC-Panel] Failed to send control panel: {e}")

        if is_invite_only:
            embed_invite = discord.Embed(
                title="📨 招待パネル",
                description="この部屋は「招待専用」です。\n下のボタンから他のユーザーのアクセスを許可・管理できます。",
                color=discord.Color.green(),
            )
            try:
                await new_channel.send(embed=embed_invite, view=VCInvitePanelView())
            except Exception as e:
                print(f"[VC-Panel] Failed to send invite panel: {e}")

        moved = False
        if getattr(member, "voice", None) and member.voice.channel:
            try:
                await member.move_to(new_channel)
                moved = True
            except Exception:
                moved = False

        if moved:
            await interaction.followup.send(f"✅ {new_channel.mention} を作成して移動しました！", ephemeral=True)
        else:
            bot.empty_size_panel_vcs[new_channel.id] = datetime.datetime.now(JST)
            minutes = EMPTY_SIZE_PANEL_TIMEOUT_SEC // 60
            await interaction.followup.send(
                f"✅ {new_channel.mention} を作成しました！\n{minutes}分以内に入室がない場合は自動で削除されます。",
                ephemeral=True,
            )
    except Exception as e:
        print(f"[VC-Panel] Error: {e}")
        await interaction.followup.send("❌ VCの作成中にエラーが発生しました。", ephemeral=True)
    finally:
        bot.creating_size_vcs.discard(member.id)


class VCPanelItemButton(discord.ui.DynamicItem[discord.ui.Button], template=r"vc_panel_item:(?P<item_id>[A-Za-z0-9_-]{1,32})"):
    """項目ごとに固有の custom_id を持つ動的ボタン。Bot 再起動後も押せる。"""

    def __init__(
        self,
        item_id: str,
        label: str = "VC作成",
        emoji: str | None = None,
        style: discord.ButtonStyle = discord.ButtonStyle.primary,
    ):
        super().__init__(discord.ui.Button(
            label=(label or "VC作成")[:80],
            style=style,
            emoji=_safe_button_emoji(emoji),
            custom_id=f"vc_panel_item:{item_id}",
        ))
        self.item_id = item_id

    @classmethod
    async def from_custom_id(cls, interaction: discord.Interaction, item: discord.ui.Button, match: re.Match[str]):
        return cls(
            item_id=match["item_id"],
            label=item.label or "VC作成",
            emoji=str(item.emoji) if item.emoji else None,
            style=item.style,
        )

    async def callback(self, interaction: discord.Interaction):
        await handle_vc_size_create(interaction.client, interaction, self.item_id)


class VCSizePanelView(discord.ui.View):
    def __init__(self, config: dict | None = None):
        super().__init__(timeout=None)
        if config is None:
            # 起動時の永続ビュー登録（旧設置済みパネルのボタン互換用）
            for key in SIZE_KEYS:
                rule = _LEGACY_DEFAULTS[key]
                custom_id, emoji, style = SIZE_BUTTON_META[key]
                button = discord.ui.Button(
                    label=format_size_button_label(rule),
                    style=style,
                    emoji=emoji,
                    custom_id=custom_id,
                )
                button.callback = self._make_callback(key)
                self.add_item(button)
            return

        cfg = _normalize_config_dict(config)
        enabled_items = [item for item in cfg["items"][:MAX_VC_PANEL_ITEMS] if item.get("enabled", True)]
        for idx, item in enumerate(enabled_items[:MAX_VC_PANEL_ITEMS]):
            style = BUTTON_STYLES[idx % len(BUTTON_STYLES)]
            self.add_item(VCPanelItemButton(
                item_id=item["id"],
                label=format_size_button_label(item),
                emoji=item.get("emoji"),
                style=style,
            ))

    def _make_callback(self, size_key: str):
        async def callback(interaction: discord.Interaction):
            await handle_vc_size_create(interaction.client, interaction, size_key)
        return callback

    @classmethod
    def for_guild(cls, bot, guild_id: int) -> "VCSizePanelView":
        return cls(config=get_vc_size_panel_config(bot, guild_id))
