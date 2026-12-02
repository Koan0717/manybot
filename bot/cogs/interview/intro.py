"""入界した人の自己紹介を転載先チャンネルに転載する処理。"""
import discord
from helpers import get_setting

from .names import _id_list, _to_int


def _intro_embeds(member: discord.Member, text: str, posted_at) -> list[discord.Embed]:
    header = f"**{member.mention}（{member.display_name}）の自己紹介**"
    body = f"{header}\n\n{text}" if text else header
    chunks = [body[i:i + 4000] for i in range(0, len(body), 4000)] or [header]
    embeds = []
    for i, chunk in enumerate(chunks):
        embed = discord.Embed(description=chunk, color=discord.Color.teal())
        if i == 0:
            embed.set_author(name=member.display_name, icon_url=member.display_avatar.url)
            embed.set_thumbnail(url=member.display_avatar.url)
        if i == len(chunks) - 1:
            embed.set_footer(text=f"{member.name} / ID: {member.id}")
            embed.timestamp = posted_at
        embeds.append(embed)
    return embeds


async def repost_self_intro(bot, guild: discord.Guild, member: discord.Member) -> str | None:
    """入界した人の自己紹介を、アイコン付きのログ形式で転載先チャンネルに出し、元のメッセージを消す。

    転載元・転載先のどちらかが未設定なら何もしない（None を返す）。"""
    source_ids = _id_list(get_setting(bot, "INTERVIEW_INTRO_SOURCE_CHANNEL_IDS", guild.id))
    output_id = _to_int(get_setting(bot, "INTERVIEW_INTRO_OUTPUT_CHANNEL_ID", guild.id))
    if not source_ids or not output_id:
        return None

    output = guild.get_channel(output_id)
    if not output:
        try:
            output = await guild.fetch_channel(output_id)
        except discord.HTTPException:
            return "⚠️ 転載先チャンネルが見つからないため、転載していません"

    messages: list[discord.Message] = []
    for channel_id in source_ids:
        channel = guild.get_channel_or_thread(channel_id)
        if not channel:
            continue
        try:
            async for msg in channel.history(limit=200):
                if msg.author.id == member.id and (msg.content.strip() or msg.attachments):
                    messages.append(msg)
        except discord.HTTPException as e:
            print(f"[Interview] Failed to read self-intro channel {channel_id}: {e}")
    if not messages:
        return "ℹ️ 自己紹介が見つからなかったため、転載していません"

    messages.sort(key=lambda m: m.created_at)
    text = "\n\n".join(m.content.strip() for m in messages if m.content.strip())
    files = []
    for msg in messages:
        for attachment in msg.attachments:
            if len(files) >= 10:
                break
            try:
                files.append(await attachment.to_file())
            except discord.HTTPException:
                pass

    embeds = _intro_embeds(member, text, messages[0].created_at)
    try:
        # Embed は1メッセージ合計6000文字までなので、長文は1つずつ送る
        for i, embed in enumerate(embeds):
            await output.send(embed=embed, files=files if i == 0 else [], allowed_mentions=discord.AllowedMentions.none())
    except discord.HTTPException as e:
        return f"❌ 転載に失敗しました: {e}"

    deleted = 0
    for msg in messages:
        try:
            await msg.delete()
            deleted += 1
        except discord.HTTPException:
            pass
    if deleted < len(messages):
        return f"⚠️ {output.mention} に転載しましたが、元のメッセージ {len(messages) - deleted} 件を消せませんでした（Botの「メッセージの管理」権限を確認してください）"
    return f"✅ {output.mention} に転載し、元のメッセージ {deleted} 件を消しました"
