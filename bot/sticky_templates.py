"""固定テンプレート: チャンネルの一番下に出し続けるテンプレート（文字）と、その上に出す説明パネル（埋め込み）。

設定はコマンド（/固定テンプレート設定）かダッシュボードの「テンプレ設定」で行う。
メンバーが発言するたびに、前に出したものを消して出し直す（logging_cog の on_message から呼ぶ）。
"""
import asyncio

import discord

import database

# 説明パネルの線の色を指定しなかったときの色（黄色）
DEFAULT_PANEL_COLOR = 0xF1C40F

_locks: dict[int, asyncio.Lock] = {}


def lock_for(channel_id: int) -> asyncio.Lock:
    """同じチャンネルで出し直しが重ならないようにするロック。"""
    if channel_id not in _locks:
        _locks[channel_id] = asyncio.Lock()
    return _locks[channel_id]


def parse_color(value) -> int:
    """'#f1c40f' / 'f1c40f' を数値に。読めなければ既定の色。"""
    if not value:
        return DEFAULT_PANEL_COLOR
    try:
        return int(str(value).strip().lstrip("#"), 16) & 0xFFFFFF
    except ValueError:
        return DEFAULT_PANEL_COLOR


def build_panel_embed(data: dict) -> discord.Embed | None:
    """説明パネルの埋め込み。タイトルも本文も空なら出さない。"""
    title = (data.get("title") or "").strip()
    description = (data.get("panel_description") or "").strip()
    if not title and not description:
        return None
    return discord.Embed(
        title=title[:256] or None,
        description=description[:4096] or None,
        color=parse_color(data.get("panel_color")),
    )


async def delete_messages(channel, *message_ids):
    """前に出したメッセージを消す（もう無い・消せないものは気にしない）。"""
    for message_id in message_ids:
        if not message_id:
            continue
        try:
            await channel.get_partial_message(int(message_id)).delete()
        except Exception:
            pass


async def _post(channel, data: dict, guild_id: int | None):
    await delete_messages(
        channel, data.get("last_panel_message_id"), data.get("last_message_id"), data.get("last_text_message_id")
    )
    panel_msg = None
    embed = build_panel_embed(data)
    if embed:
        panel_msg = await channel.send(embed=embed)
    template_msg = None
    content = (data.get("content") or "").strip()
    if content:
        template_msg = await channel.send(content=content)
    await database.update_sticky_last_message(
        channel.id,
        template_msg.id if template_msg else None,
        None,
        panel_msg.id if panel_msg else None,
        guild_id=guild_id,
    )


async def repost(channel, guild_id: int | None = None) -> bool:
    """設定があれば、説明パネル → テンプレートの順に一番下へ出し直す。設定が無ければ False。"""
    if guild_id is None and getattr(channel, "guild", None):
        guild_id = channel.guild.id
    async with lock_for(channel.id):
        data = await database.get_sticky_template(channel.id, guild_id=guild_id)
        if not data:
            return False
        await _post(channel, data, guild_id)
        return True


async def remove(channel, guild_id: int | None = None) -> bool:
    """設定と、表示中のメッセージを消す。設定が無ければ False。"""
    if guild_id is None and getattr(channel, "guild", None):
        guild_id = channel.guild.id
    async with lock_for(channel.id):
        data = await database.get_sticky_template(channel.id, guild_id=guild_id)
        if not data:
            return False
        await delete_messages(
            channel, data.get("last_panel_message_id"), data.get("last_message_id"), data.get("last_text_message_id")
        )
        await database.remove_sticky_template(channel.id, guild_id=guild_id)
        return True
