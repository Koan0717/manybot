"""人数別VC作成パネル（少人数・中人数・大人数）の設定読み込み・ボタンView・VC作成処理。"""
from __future__ import annotations

import asyncio
import copy
import datetime
import json

import discord

import database
from helpers import JST, circled_to_int, get_circled_number, get_setting
from .stream import stream_status_text

SETTING_KEY = "VC_SIZE_PANEL_CONFIG"
SIZE_KEYS = ("small", "medium", "large")
SIZE_KEY_TO_ROOM_TYPE = {
    "small": "少人数VC",
    "medium": "中人数VC",
    "large": "大人数VC",
}
ROOM_TYPE_TO_SIZE_KEY = {v: k for k, v in SIZE_KEY_TO_ROOM_TYPE.items()}
SIZE_BUTTON_META = {
    "small": ("persistent_vc_size_small_btn", "👤", discord.ButtonStyle.primary),
    "medium": ("persistent_vc_size_medium_btn", "👥", discord.ButtonStyle.success),
    "large": ("persistent_vc_size_large_btn", "🌐", discord.ButtonStyle.secondary),
}
EMPTY_SIZE_PANEL_TIMEOUT_SEC = 180


def _make_default_rule(label: str, user_limit: int, base_name: str) -> dict:
    return {
        "enabled": True,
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


DEFAULT_VC_SIZE_PANEL_CONFIG = {
    "panel_title": "🔊 人数別VC作成",
    "panel_description": "下のボタンから少人数・中人数・大人数のVCを作成できます。全員退出すると自動で削除されます。",
    "sizes": {
        "small": _make_default_rule("少人数", 4, "🔊━少人数({user})"),
        "medium": _make_default_rule("中人数", 8, "🔊━中人数({user})"),
        "large": _make_default_rule("大人数", 0, "🔊━大人数({user})"),
    },
}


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


def _normalize_rule(raw, fallback: dict) -> dict:
    r = raw if isinstance(raw, dict) else {}
    category_mode = "custom" if r.get("category_mode") == "custom" else "same"
    raw_cat = r.get("category_id")
    cat_id = str(raw_cat).strip() if raw_cat is not None else ""
    if not cat_id.isdigit():
        cat_id = ""
    base_name = r["base_name"][:80] if isinstance(r.get("base_name"), str) else fallback["base_name"]
    return {
        "enabled": r["enabled"] if isinstance(r.get("enabled"), bool) else fallback["enabled"],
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


def get_vc_size_panel_config(bot, guild_id: int | None) -> dict:
    raw = get_setting(bot, SETTING_KEY, guild_id)
    if isinstance(raw, str):
        try:
            raw = json.loads(raw)
        except Exception:
            raw = None
    if not isinstance(raw, dict):
        return copy.deepcopy(DEFAULT_VC_SIZE_PANEL_CONFIG)
    sizes_raw = raw.get("sizes") if isinstance(raw.get("sizes"), dict) else {}
    return {
        "panel_title": _sanitize_text(raw.get("panel_title"), 100, DEFAULT_VC_SIZE_PANEL_CONFIG["panel_title"]),
        "panel_description": _sanitize_text(raw.get("panel_description"), 1000, DEFAULT_VC_SIZE_PANEL_CONFIG["panel_description"]),
        "sizes": {
            key: _normalize_rule(sizes_raw.get(key), DEFAULT_VC_SIZE_PANEL_CONFIG["sizes"][key])
            for key in SIZE_KEYS
        },
    }


def get_vc_size_rule(bot, guild_id: int | None, size_key: str) -> dict | None:
    if size_key not in SIZE_KEYS:
        return None
    return get_vc_size_panel_config(bot, guild_id)["sizes"][size_key]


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
    for key in SIZE_KEYS:
        rule = cfg["sizes"][key]
        if not rule.get("enabled", True):
            continue
        _, emoji, _ = SIZE_BUTTON_META[key]
        limit = rule.get("user_limit", 0)
        limit_text = f"最大 {limit} 人" if limit > 0 else "人数無制限"
        if rule.get("category_mode") == "custom" and rule.get("category_id"):
            cat_text = "指定カテゴリー"
            if guild is not None and rule["category_id"].isdigit():
                cat = guild.get_channel(int(rule["category_id"]))
                if cat is not None:
                    cat_text = getattr(cat, "name", cat_text)
        else:
            cat_text = "パネルと同じカテゴリー"
        notes = [f"人数上限: {limit_text}", f"作成先: {cat_text}"]
        if rule.get("is_invite_only"):
            notes.append("招待専用")
        if rule.get("allow_stream", True) is False:
            notes.append("画面共有: 不可")
        embed.add_field(
            name=f"{emoji} {rule['label']}",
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


async def _collect_existing_numbers(guild_id: int, category, room_type: str, member_name: str, rule: dict) -> set[int]:
    existing_numbers: set[int] = set()
    if category is None or not rule.get("use_numbering", False):
        return existing_numbers
    room_ids: set[int] = set()
    try:
        pool = await database.get_pool(guild_id)
        async with pool.acquire() as conn:
            rows = await conn.fetch("SELECT channel_id FROM rooms WHERE room_type = $1", room_type)
        room_ids = {r["channel_id"] for r in rows}
    except Exception:
        pass
    base_without_number = build_channel_name(member_name, {**rule, "use_numbering": False})
    prefix = base_without_number + "ー"
    for ch in getattr(category, "voice_channels", []):
        if ch.id in room_ids and ch.name.startswith(prefix):
            suffix = ch.name[len(prefix):]
            num = circled_to_int(suffix)
            if num is not None:
                existing_numbers.add(num)
    return existing_numbers


async def handle_vc_size_create(bot, interaction: discord.Interaction, size_key: str):
    # ボタン操作の 3 秒タイムアウトを防ぐため、最初に defer する
    await interaction.response.defer(ephemeral=True)

    room_type = SIZE_KEY_TO_ROOM_TYPE.get(size_key)
    guild = interaction.guild
    member = interaction.user
    if not room_type or guild is None:
        return await interaction.followup.send("❌ サーバー内で操作してください。", ephemeral=True)

    rule = get_vc_size_rule(bot, guild.id, size_key)
    if not rule or not rule.get("enabled", True):
        return await interaction.followup.send("❌ このサイズボタンは現在無効です。", ephemeral=True)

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
    lock = bot.size_vc_locks.setdefault((guild.id, size_key), asyncio.Lock())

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
            existing_numbers = await _collect_existing_numbers(guild.id, category, room_type, member.display_name, rule)
            channel_name = build_channel_name(member.display_name, rule, existing_numbers)
            overwrites = build_channel_overwrites(guild, member, rule, category=category)
            user_limit = _clamp_user_limit(rule.get("user_limit"), 0)

            new_channel = await guild.create_voice_channel(
                name=channel_name,
                category=category,
                user_limit=user_limit,
                overwrites=overwrites,
                reason=f"Size-Panel VC ({room_type}) for {member.display_name}",
            )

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
                print(f"[Size-Panel VC] Failed to send control panel: {e}")

        if is_invite_only:
            embed_invite = discord.Embed(
                title="📨 招待パネル",
                description="この部屋は「招待専用」です。\n下のボタンから他のユーザーのアクセスを許可・管理できます。",
                color=discord.Color.green(),
            )
            try:
                await new_channel.send(embed=embed_invite, view=VCInvitePanelView())
            except Exception as e:
                print(f"[Size-Panel VC] Failed to send invite panel: {e}")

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
        print(f"[Size-Panel VC] Error: {e}")
        await interaction.followup.send("❌ VCの作成中にエラーが発生しました。", ephemeral=True)
    finally:
        bot.creating_size_vcs.discard(member.id)


class VCSizePanelView(discord.ui.View):
    def __init__(self, config: dict | None = None):
        super().__init__(timeout=None)
        cfg = config if isinstance(config, dict) else DEFAULT_VC_SIZE_PANEL_CONFIG
        sizes = cfg.get("sizes") if isinstance(cfg.get("sizes"), dict) else DEFAULT_VC_SIZE_PANEL_CONFIG["sizes"]
        for key in SIZE_KEYS:
            rule = sizes.get(key) or DEFAULT_VC_SIZE_PANEL_CONFIG["sizes"][key]
            if config is not None and not rule.get("enabled", True):
                continue
            custom_id, emoji, style = SIZE_BUTTON_META[key]
            button = discord.ui.Button(
                label=format_size_button_label(rule),
                style=style,
                emoji=emoji,
                custom_id=custom_id,
            )
            button.callback = self._make_callback(key)
            self.add_item(button)

    def _make_callback(self, size_key: str):
        async def callback(interaction: discord.Interaction):
            await handle_vc_size_create(interaction.client, interaction, size_key)
        return callback

    @classmethod
    def for_guild(cls, bot, guild_id: int) -> "VCSizePanelView":
        return cls(config=get_vc_size_panel_config(bot, guild_id))
