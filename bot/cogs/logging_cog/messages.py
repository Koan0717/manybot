"""メッセージの監視（荒らし対策・匿名チャットの転送・常設テンプレート）と、編集・削除のログ。"""
import discord
import datetime
import database
import config
import sticky_templates
from discord.ext import commands
from antigrief import handle_antigrief, handle_bot_message


class MessageLogs:
    """メッセージの監視（荒らし対策・匿名チャットの転送・常設テンプレート）と、編集・削除のログ。"""

    @commands.Cog.listener()
    async def on_message(self, message):
        if message.author.bot:
            # 荒らし対策: 未承認Botのメッセージを削除
            await handle_bot_message(self.bot, message)
            return

        # 荒らし対策: NGキーワード、連続同じメッセージ、@everyone/URLスパム、メンションスパム
        # （転送や常設テンプレートより先に判定し、荒らしならここで処理終了）
        if await handle_antigrief(self.bot, message):
            return

        # 匿名チャットの転送処理（受信場所 -> 設置場所）
        if message.guild:
            panel_channel_ids = await database.get_panel_channel_by_dest(message.channel.id)
            if panel_channel_ids:
                for panel_id in panel_channel_ids:
                    panel_channel = self.bot.get_channel(panel_id) or await self.bot.fetch_channel(panel_id)
                    if panel_channel:
                        embed = discord.Embed(
                            description=message.content,
                            color=discord.Color.green(),
                            timestamp=message.created_at
                        )
                        embed.set_author(name="運営メンバー")
                        
                        files = []
                        if message.attachments:
                            for att in message.attachments:
                                try:
                                    file = await att.to_file()
                                    files.append(file)
                                except Exception:
                                    pass
                                    
                        await panel_channel.send(embed=embed, files=files)
        
        # 1. 常設テンプレート (Sticky Template) 処理: 説明パネルとテンプレートを一番下に出し直す
        if message.guild:
            await sticky_templates.repost(message.channel, message.guild.id)

    @commands.Cog.listener()
    async def on_message_edit(self, before: discord.Message, after: discord.Message):
        if before.author.bot:
            return
        if before.content == after.content:
            return
        
        guild = before.guild
        if not guild:
            return
        
        embed = discord.Embed(
            title="📝 メッセージ編集",
            color=discord.Color.orange(),
            timestamp=datetime.datetime.now(config.JST)
        )
        embed.set_author(name=f"{before.author} (ID: {before.author.id})", icon_url=before.author.display_avatar.url)
        embed.add_field(name="チャンネル", value=before.channel.mention, inline=True)
        embed.add_field(name="メッセージID", value=before.id, inline=True)
        
        before_content = before.content or "*メッセージ内容なし*"
        after_content = after.content or "*メッセージ内容なし*"
        
        if len(before_content) > 1024:
            before_content = before_content[:1020] + "..."
        if len(after_content) > 1024:
            after_content = after_content[:1020] + "..."
            
        embed.add_field(name="変更前", value=before_content, inline=False)
        embed.add_field(name="変更後", value=after_content, inline=False)
        embed.set_footer(text=f"編集者: {before.author.display_name}")
        
        await config.send_log(guild, "message_edit", embed)

    @commands.Cog.listener()
    async def on_message_delete(self, message: discord.Message):
        if message.author.bot:
            return
            
        guild = message.guild
        if not guild:
            return
            
        embed = discord.Embed(
            title="🗑️ メッセージ削除",
            color=discord.Color.red(),
            timestamp=datetime.datetime.now(config.JST)
        )
        embed.set_author(name=f"{message.author} (ID: {message.author.id})", icon_url=message.author.display_avatar.url)
        embed.add_field(name="チャンネル", value=message.channel.mention, inline=True)
        embed.add_field(name="メッセージID", value=message.id, inline=True)
        
        content = message.content or "*メッセージ内容なし*"
        if len(content) > 1024:
            content = content[:1020] + "..."
        embed.add_field(name="内容", value=content, inline=False)
        
        if message.attachments:
            attachment_urls = "\n".join([att.url for att in message.attachments])
            if len(attachment_urls) > 1024:
                attachment_urls = attachment_urls[:1020] + "..."
            embed.add_field(name="添付ファイル", value=attachment_urls, inline=False)
            
        embed.set_footer(text=f"作成者: {message.author.display_name}")
        
        await config.send_log(guild, "message_delete", embed)
