"""テンプレートからのサーバー構築と、ダッシュボード向けの要約・公開。"""
import discord
import database

from .base import GROUPS, HIDDEN, MANAGE, READ, WRITE
from .builtin import TEMPLATES
from .custom import CUSTOM_PENDING_KEY, CUSTOM_STATUS_KEY, CUSTOM_TEMPLATE_KEY, custom_template


_LIST_SETTINGS = {
    "ADMIN_ROLE_IDS", "EVALUATOR_ROLE_IDS", "EVALUATOR_TIER3_ROLE_IDS", "INTERVIEWER_ROLE_IDS",
    "BANKER_ROLE_IDS", "MAIN_SUB_MEMBER_ROLE_IDS", "MAIN_MEMBER_ROLE_IDS", "SUB_MEMBER_ROLE_IDS",
    "NEW_MEMBER_ROLE_IDS", "GAMBLE_VIOLATOR_ROLE_IDS", "GAMBLE_EMPLOYEE_ROLE_IDS", "SELF_INTRO_CHANNEL_IDS",
    "EVENT_MANAGER_ROLE_IDS", "GAMBLE_MANAGER_ROLE_IDS",
}


_SHOP_SETTINGS = {"SHOP_EMPLOYEE_ROLE_ID", "SHOP_MANAGER_ROLE_ID"}


def _overwrite(level: str) -> discord.PermissionOverwrite:
    if level == MANAGE:
        return discord.PermissionOverwrite(
            view_channel=True, send_messages=True, send_messages_in_threads=True, add_reactions=True,
            attach_files=True, embed_links=True, read_message_history=True, connect=True, speak=True, stream=True,
            manage_channels=True, manage_messages=True, manage_threads=True, move_members=True, mute_members=True,
        )
    if level == WRITE:
        return discord.PermissionOverwrite(
            view_channel=True, send_messages=True, send_messages_in_threads=True, add_reactions=True,
            attach_files=True, embed_links=True, read_message_history=True, connect=True, speak=True, stream=True,
        )
    if level == READ:
        return discord.PermissionOverwrite(
            view_channel=True, send_messages=False, send_messages_in_threads=False,
            create_public_threads=False, create_private_threads=False, add_reactions=True,
            read_message_history=True, connect=True, speak=False,
        )
    return discord.PermissionOverwrite(view_channel=False)


def _build_overwrites(guild: discord.Guild, access: dict, roles: dict, groups: dict = None) -> dict:
    groups = GROUPS if groups is None else groups
    overwrites = {guild.default_role: _overwrite(access.get("everyone", HIDDEN))}
    for group, level in access.items():
        if group == "everyone":
            continue
        for key in groups.get(group, [group]):
            role = roles.get(key)
            if role:
                overwrites[role] = _overwrite(level)
    # Bot 自身は全カテゴリーで操作できるようにする
    overwrites[guild.me] = discord.PermissionOverwrite(
        view_channel=True, send_messages=True, manage_channels=True, manage_messages=True, manage_threads=True,
        embed_links=True, attach_files=True, read_message_history=True, connect=True, move_members=True,
        mute_members=True,
    )
    return overwrites


def _role_permissions(guild: discord.Guild, perms: dict) -> discord.Permissions:
    p = discord.Permissions(**(perms or {}))
    me = guild.me.guild_permissions
    if me.administrator:
        return p
    # Bot が持っていない権限はロールに付けられないので外す
    return discord.Permissions(p.value & me.value)


def plan_summary(template: dict) -> str:
    n_ch = sum(len(c["channels"]) for c in template["categories"])
    return f"ロール {len(template['roles'])} 個・カテゴリー {len(template['categories'])} 個・チャンネル {n_ch} 個"


async def _reorder_roles(guild: discord.Guild, ordered: list, errors: list):
    """テンプレートのロールが今いる位置の中で、テンプレートの順（上から）に並べ直す。Bot より上のロールは動かさない。"""
    top = guild.me.top_role.position
    movable = [r for r in ordered if r.position < top]
    slots = sorted((r.position for r in movable), reverse=True)
    positions = {r: pos for r, pos in zip(movable, slots) if r.position != pos}
    if not positions:
        return
    try:
        await guild.edit_role_positions(positions=positions, reason="サーバー構築テンプレート: ロールの並べ替え")
    except discord.HTTPException as e:
        errors.append(f"ロールの並べ替え: {e}")


async def _sync_overwrites(guild: discord.Guild, target, overwrites: dict, roles: dict, reason: str) -> bool:
    """既存のカテゴリー・チャンネルの権限を、テンプレートのロール分だけ作り直す（それ以外の個別設定は残す）。"""
    managed = {guild.default_role.id, guild.me.id} | {r.id for r in roles.values()}
    merged = {t: ow for t, ow in target.overwrites.items() if t.id not in managed}
    merged.update(overwrites)
    if merged == target.overwrites:
        return False
    await target.edit(overwrites=merged, reason=reason)
    return True


async def build(bot, guild: discord.Guild, template: dict, apply_settings: bool = True, progress=None,
                sync_permissions: bool = False) -> dict:
    """テンプレートどおりにロール・カテゴリー・チャンネルを作る。結果の集計を返す。"""
    result = {"created_roles": [], "reused_roles": [], "created_channels": [], "reused_channels": [],
              "errors": [], "settings": {}, "synced": []}
    reason = f"サーバー構築テンプレート「{template['name']}」"
    groups = template.get("groups", GROUPS)

    async def report(msg):
        if progress:
            try:
                await progress(msg)
            except Exception:
                pass

    # --- ロール ---
    await report("ロールを作成しています…")
    roles: dict = {}
    for spec in template["roles"]:
        role = discord.utils.get(guild.roles, name=spec["name"])
        if role:
            result["reused_roles"].append(role.name)
        else:
            try:
                role = await guild.create_role(
                    name=spec["name"],
                    color=discord.Color(spec.get("color", 0)),
                    hoist=spec.get("hoist", False),
                    mentionable=spec.get("mentionable", False),
                    permissions=_role_permissions(guild, spec.get("perms")),
                    reason=reason,
                )
                result["created_roles"].append(role.name)
            except discord.HTTPException as e:
                result["errors"].append(f"ロール「{spec['name']}」: {e}")
                continue
        roles[spec["key"]] = role
        for key in spec.get("settings", []):
            result["settings"].setdefault(key, []).append(role.id)

    # 既に構築済みのサーバーに新しいロールを足すと一番下に作られるので、テンプレートの順に並べ直す
    if result["created_roles"] and len(result["created_roles"]) < len(roles):
        await report("ロールの順番を整えています…")
        await _reorder_roles(guild, [roles[r["key"]] for r in template["roles"] if r["key"] in roles], result["errors"])

    # --- カテゴリー・チャンネル ---
    auto_vc_ids = []
    log_channels = {}
    for cat_spec in template["categories"]:
        await report(f"「{cat_spec['name']}」を作成しています…")
        category = discord.utils.get(guild.categories, name=cat_spec["name"])
        if category:
            result["reused_channels"].append(category.name)
            if sync_permissions:
                try:
                    if await _sync_overwrites(guild, category, _build_overwrites(guild, cat_spec["access"], roles, groups), roles, reason):
                        result["synced"].append(category.name)
                except discord.HTTPException as e:
                    result["errors"].append(f"カテゴリー「{cat_spec['name']}」の権限: {e}")
        else:
            try:
                category = await guild.create_category(
                    cat_spec["name"], overwrites=_build_overwrites(guild, cat_spec["access"], roles, groups), reason=reason)
                result["created_channels"].append(category.name)
            except discord.HTTPException as e:
                result["errors"].append(f"カテゴリー「{cat_spec['name']}」: {e}")
                continue
        if cat_spec.get("setting"):
            result["settings"].setdefault(cat_spec["setting"], []).append(category.id)

        for ch_spec in cat_spec["channels"]:
            is_voice = ch_spec.get("type") == "voice"
            existing = category.voice_channels if is_voice else category.text_channels
            channel = discord.utils.get(existing, name=ch_spec["name"])
            access = {**cat_spec["access"], **ch_spec.get("access", {})}
            overwrites = _build_overwrites(guild, access, roles, groups)
            if channel:
                result["reused_channels"].append(channel.name)
                if sync_permissions:
                    try:
                        if await _sync_overwrites(guild, channel, overwrites, roles, reason):
                            result["synced"].append(channel.name)
                    except discord.HTTPException as e:
                        result["errors"].append(f"チャンネル「{ch_spec['name']}」の権限: {e}")
            else:
                try:
                    if is_voice:
                        channel = await category.create_voice_channel(ch_spec["name"], overwrites=overwrites, reason=reason)
                    else:
                        channel = await category.create_text_channel(
                            ch_spec["name"], overwrites=overwrites, topic=ch_spec.get("topic"), reason=reason)
                    result["created_channels"].append(channel.name)
                except discord.HTTPException as e:
                    result["errors"].append(f"チャンネル「{ch_spec['name']}」: {e}")
                    continue
            if ch_spec.get("setting"):
                result["settings"].setdefault(ch_spec["setting"], []).append(channel.id)
            if ch_spec.get("auto_vc"):
                auto_vc_ids.append(channel.id)
            for log_type in ch_spec.get("logs", []):
                log_channels[log_type] = channel.id

    # --- Bot 設定へ反映 ---
    if apply_settings:
        await report("Bot の設定に反映しています…")
        await _apply_settings(bot, guild, result["settings"], result["errors"])
        for cid in auto_vc_ids:
            await _register_auto_vc(bot, cid, result["errors"])
        await _apply_log_channels(guild, log_channels, result)
    return result


async def _apply_settings(bot, guild: discord.Guild, settings: dict, errors: list):
    cache = getattr(bot, "bot_settings", None)
    if cache is None:
        bot.bot_settings = cache = {}
    guild_cache = cache.setdefault(guild.id, {})
    for key, ids in settings.items():
        if key in _SHOP_SETTINGS:
            continue
        if key in _LIST_SETTINGS or key.endswith("_IDS"):
            # 既に設定されているものは残して追加する
            current = guild_cache.get(key) or []
            if isinstance(current, (int, str)):
                current = [current]
            merged = []
            for v in list(current) + ids:
                try:
                    v = int(v)
                except (TypeError, ValueError):
                    continue
                if v not in merged:
                    merged.append(v)
            value = merged
        else:
            value = ids[0]
        try:
            # ダッシュボード（JS）で桁落ちしないよう ID は文字列で保存する（読み込み時に int に戻る）
            stored = [str(v) for v in value] if isinstance(value, list) else str(value)
            await database.save_setting(guild.id, key, stored)
            guild_cache[key] = value
        except Exception as e:
            errors.append(f"設定 {key}: {e}")
    shop = {k: ids[0] for k, ids in settings.items() if k in _SHOP_SETTINGS and ids}
    if shop:
        # ショップの従業員・統括ロールは bot_settings ではなく shop_settings に入っている
        try:
            cur = await database.get_shop_settings(guild.id)
            await database.set_shop_settings(
                guild.id,
                shop.get("SHOP_EMPLOYEE_ROLE_ID", cur.get("employee_role_id")),
                shop.get("SHOP_MANAGER_ROLE_ID", cur.get("manager_role_id")),
                cur.get("inquiry_mention_role_id"),
                cur.get("inquiry_mention_role_ids") or [],
            )
        except Exception as e:
            errors.append(f"ショップのロール設定: {e}")


async def _apply_log_channels(guild: discord.Guild, log_channels: dict, result: dict):
    """ログの送信先を登録する。既に送信先が決まっているログ種類はそのまま。"""
    result["logs"] = []
    for log_type, channel_id in log_channels.items():
        try:
            if await database.get_log_channel(guild.id, log_type):
                continue
            await database.save_log_channel(guild.id, log_type, channel_id)
            result["logs"].append(log_type)
        except Exception as e:
            result["errors"].append(f"ログ {log_type}: {e}")


async def _register_auto_vc(bot, channel_id: int, errors: list):
    triggers = getattr(bot, "auto_vc_triggers", None)
    if triggers is not None and channel_id in triggers:
        return
    try:
        await database.add_auto_vc_trigger(channel_id)
        await database.save_auto_vc_config(channel_id, "", True, True, False, True, True)
        if triggers is not None:
            triggers.add(channel_id)
        if hasattr(bot, "auto_vc_configs"):
            bot.auto_vc_configs[channel_id] = {
                "channel_id": channel_id, "base_name": "", "allow_rename": True, "include_owner_name": True,
                "use_numbering": False, "allow_limit_change": True, "show_panel": True,
            }
    except Exception as e:
        errors.append(f"VC作成チャンネルの登録: {e}")


async def load_saved_template(guild_id: int):
    """「テンプレ保存」で保存したテンプレートを build() 用に変換して返す。無ければ None。"""
    spec = await database.get_setting_value(guild_id, CUSTOM_TEMPLATE_KEY)
    if not spec:
        return None
    return custom_template(spec)


def result_summary(result: dict) -> dict:
    return {
        "created_roles": len(result["created_roles"]), "reused_roles": len(result["reused_roles"]),
        "created_channels": len(result["created_channels"]), "reused_channels": len(result["reused_channels"]),
        "synced": len(result["synced"]), "settings": len(result["settings"]), "logs": len(result.get("logs", [])),
        "errors": result["errors"][:30],
    }


async def run_dashboard_build(bot, guild: discord.Guild, apply_settings: bool, sync_permissions: bool):
    """ダッシュボードの「サーバー作成」ボタンから（IPC 経由で）呼ばれる。進み具合は SERVER_BUILD_STATUS に書く。"""
    import datetime

    def now():
        return datetime.datetime.now(datetime.timezone.utc).isoformat()

    status = {"state": "running", "started_at": now(), "message": "準備しています…"}

    async def save_status(**kw):
        status.update(kw)
        try:
            await database.save_setting(guild.id, CUSTOM_STATUS_KEY, status)
        except Exception as e:
            print(f"[ServerBuild] status save error: {e}")

    await save_status()
    try:
        me = guild.me.guild_permissions
        if not (me.manage_roles and me.manage_channels):
            raise ValueError("Bot に「ロールの管理」と「チャンネルの管理」の権限が必要です")
        spec = await database.get_setting_value(guild.id, CUSTOM_PENDING_KEY)
        if not spec:
            raise ValueError("作成するテンプレートが見つかりません")
        template = custom_template(spec)
        await save_status(name=template["name"], message=f"{plan_summary(template)} を作成します…")
        result = await build(bot, guild, template, apply_settings, lambda msg: save_status(message=msg), sync_permissions)
        await save_status(state="done", finished_at=now(), message="完了しました", result=result_summary(result))
    except Exception as e:
        await save_status(state="error", finished_at=now(), message=str(e))


CATALOG_KEY = "SERVER_TEMPLATE_CATALOG"


def preview(template: dict) -> dict:
    """ダッシュボードで中身を見せるための要約（ロール・カテゴリー・チャンネル）。"""
    return {
        "name": template["name"],
        "description": template.get("description", ""),
        "summary": plan_summary(template),
        "roles": [{"name": r["name"], "color": r.get("color", 0), "settings": r.get("settings", [])}
                  for r in template["roles"]],
        "categories": [{"name": c["name"], "channels": [
            {"name": ch["name"], "voice": ch.get("type") == "voice"} for ch in c["channels"]]}
            for c in template["categories"]],
    }


async def publish_catalog(guild_id: int):
    """組み込みテンプレートと「テンプレ保存」したテンプレートの中身を SERVER_TEMPLATE_CATALOG に書く。"""
    import datetime
    items = [{"id": key, "source": "builtin", **preview(tpl)} for key, tpl in TEMPLATES.items()]
    spec = await database.get_setting_value(guild_id, CUSTOM_TEMPLATE_KEY)
    if spec:
        item = {"id": "custom", "source": "saved",
                "updated_at": spec.get("updated_at") if isinstance(spec, dict) else None}
        try:
            item.update(preview(custom_template(spec)))
        except Exception as e:
            item.update({"name": (spec.get("name") if isinstance(spec, dict) else None) or "保存したテンプレート",
                         "error": str(e)})
        items.append(item)
    await database.save_setting(guild_id, CATALOG_KEY, {
        "generated_at": datetime.datetime.now(datetime.timezone.utc).isoformat(),
        "templates": items,
    })
