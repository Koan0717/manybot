"""VC の入退室ログと、チャンネル削除時に評価の設定から外す処理。"""
import discord
import datetime
import database
import config
from discord.ext import commands


class VoiceLogs:
    """VC の入退室ログと、チャンネル削除時に評価の設定から外す処理。"""

        # 2. 自己紹介チャンネルでの評価スレッド自動作成は evaluation.py の on_message で一元管理
    @commands.Cog.listener()
    async def on_voice_state_update(self, member, before, after):
        try:
            if member.bot: return
            
            guild = member.guild
            if guild:
                embed = None
                if before.channel is None and after.channel is not None:
                    embed = discord.Embed(
                        title="🎙️ VC参加",
                        description=f"{member.mention} が {after.channel.mention} に参加しました。",
                        color=discord.Color.green(),
                        timestamp=datetime.datetime.now(config.JST)
                    )
                    embed.set_author(name=f"{member} (ID: {member.id})", icon_url=member.display_avatar.url)
                elif before.channel is not None and after.channel is None:
                    embed = discord.Embed(
                        title="🎙️ VC退出",
                        description=f"{member.mention} が {before.channel.mention} から退出しました。",
                        color=discord.Color.red(),
                        timestamp=datetime.datetime.now(config.JST)
                    )
                    embed.set_author(name=f"{member} (ID: {member.id})", icon_url=member.display_avatar.url)
                elif before.channel is not None and after.channel is not None and before.channel.id != after.channel.id:
                    embed = discord.Embed(
                        title="🎙️ VC移動",
                        description=f"{member.mention} が {before.channel.mention} から {after.channel.mention} に移動しました。",
                        color=discord.Color.blue(),
                        timestamp=datetime.datetime.now(config.JST)
                    )
                    embed.set_author(name=f"{member} (ID: {member.id})", icon_url=member.display_avatar.url)
                    
                if embed:
                    await config.send_log(guild, "vc_join_leave", embed)
        except Exception as log_e:
            print(f"[ERROR] Failed to send VC log: {log_e}")

    @commands.Cog.listener()
    async def on_guild_channel_delete(self, channel):
        room_data = await database.get_room(channel.id, channel.guild.id)
        if room_data:
            await database.remove_room(channel.id)
            self.bot.empty_custom_vcs.pop(channel.id, None)
        
        await database.remove_inquiry_panel(channel.id)
        await database.remove_anonymous_chat(channel.id)
        if channel.guild:
            await database.remove_custom_ticket_panel(channel.guild.id, channel.id)

        if channel.guild:
            cfg = self.bot.get_evaluation_config(channel.guild.id)
            changed = False
            if channel.id in cfg["forum_channel_ids"]:
                cfg["forum_channel_ids"].discard(channel.id)
                changed = True
            if channel.id in cfg["self_intro_channel_ids"]:
                cfg["self_intro_channel_ids"].discard(channel.id)
                changed = True
            if changed:
                await database.set_evaluation_settings(channel.guild.id, list(cfg["forum_channel_ids"]), list(cfg["self_intro_channel_ids"]))
