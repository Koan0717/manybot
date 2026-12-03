"""メンバーの参加・退出・BAN・BAN 解除のログ。"""
import discord
import datetime
import asyncio
import config
from discord.ext import commands
from antigrief import handle_bot_join, handle_bot_leave


class MemberLogs:
    """メンバーの参加・退出・BAN・BAN 解除のログ。"""

    @commands.Cog.listener()
    async def on_member_join(self, member: discord.Member):
        guild = member.guild

        # 荒らし対策: 未許可のBotは参加ログより先に処分する
        if member.bot:
            await handle_bot_join(self.bot, member)
        
        invite = await self.find_used_invite(guild)
        invite_code_val = "不明"
        inviter_val = "不明"
        if invite:
            invite_code_val = f"{invite.code} (使用回数: {invite.uses}回)"
            if invite.code == guild.vanity_url_code:
                inviter_val = "特別リンク（バニティURL）"
            elif invite.inviter and invite.inviter.id == self.bot.user.id:
                # 招待リンクパネル経由: Bot名義で作成されるため、記録した発行者を表示する
                inviter_val = await self.resolve_panel_issuer(guild, invite.code)
            elif invite.inviter:
                inviter_val = invite.inviter.mention
        
        embed = discord.Embed(
            description=f"{member.mention} がサーバーに参加しました",
            color=discord.Color.from_rgb(87, 242, 135)
        )
        embed.set_author(name=member.name, icon_url=member.display_avatar.url)
        embed.set_thumbnail(url=member.display_avatar.url)
        
        created_val = f"{self.format_relative_time(member.created_at)}\n{self.format_absolute_time(member.created_at)}"
        embed.add_field(name="アカウントの年齢", value=created_val, inline=False)
        
        embed.add_field(name="招待コード", value=invite_code_val, inline=True)
        embed.add_field(name="招待者", value=inviter_val, inline=True)
        
        now = datetime.datetime.now(config.JST)
        embed.set_footer(text=f"🟢 {guild.name} • {self.format_footer_time(now)}")
        embed.timestamp = now
        
        await config.send_log(guild, "member_join_leave", embed)

    @commands.Cog.listener()
    async def on_member_remove(self, member: discord.Member):
        guild = member.guild

        if member.bot:
            await handle_bot_leave(self.bot, member)
        
        embed = discord.Embed(
            description=f"{member.mention} がサーバーから退出しました",
            color=discord.Color.from_rgb(237, 66, 69)
        )
        embed.set_author(name=member.name, icon_url=member.display_avatar.url)
        embed.set_thumbnail(url=member.display_avatar.url)
        
        if member.joined_at:
            joined_val = f"{self.format_relative_time(member.joined_at)} (滞在期間)\n{self.format_absolute_time(member.joined_at)}"
        else:
            joined_val = "不明"
        embed.add_field(name="サーバー参加日", value=joined_val, inline=False)
        
        now = datetime.datetime.now(config.JST)
        embed.set_footer(text=f"🔴 {guild.name} • {self.format_footer_time(now)}")
        embed.timestamp = now
        
        await config.send_log(guild, "member_join_leave", embed)

    @commands.Cog.listener()
    async def on_member_ban(self, guild, user):
        await asyncio.sleep(1)
        moderator = None
        reason = "理由なし"
        try:
            async for entry in guild.audit_logs(limit=5, action=discord.AuditLogAction.ban):
                if entry.target.id == user.id:
                    moderator = entry.user
                    if entry.reason:
                        reason = entry.reason
                    break
        except Exception as e:
            print(f"[Ban Log] Failed to fetch audit log: {e}")
            
        embed = discord.Embed(
            description=f"{user.mention} がサーバーからBANされました。",
            color=discord.Color.from_rgb(237, 66, 69)
        )
        embed.set_author(name=user.name, icon_url=user.display_avatar.url)
        embed.set_thumbnail(url=user.display_avatar.url)
        
        embed.add_field(name="理由", value=reason, inline=True)
        embed.add_field(name="実行者", value=moderator.mention if moderator else "不明", inline=True)
        
        now = datetime.datetime.now(config.JST)
        embed.set_footer(text=f"🔴 {guild.name} • {self.format_footer_time(now)}")
        embed.timestamp = now
        await config.send_log(guild, "member_join_leave", embed)

    @commands.Cog.listener()
    async def on_member_unban(self, guild, user):
        await asyncio.sleep(1)
        moderator = None
        reason = "理由なし"
        try:
            async for entry in guild.audit_logs(limit=5, action=discord.AuditLogAction.unban):
                if entry.target.id == user.id:
                    moderator = entry.user
                    if entry.reason:
                        reason = entry.reason
                    break
        except Exception as e:
            print(f"[Unban Log] Failed to fetch audit log: {e}")
            
        embed = discord.Embed(
            description=f"{user.mention} のBANが解除されました。",
            color=discord.Color.from_rgb(87, 242, 135)
        )
        embed.set_author(name=user.name, icon_url=user.display_avatar.url)
        embed.set_thumbnail(url=user.display_avatar.url)
        
        embed.add_field(name="理由", value=reason, inline=True)
        embed.add_field(name="実行者", value=moderator.mention if moderator else "不明", inline=True)
        
        now = datetime.datetime.now(config.JST)
        embed.set_footer(text=f"🟢 {guild.name} • {self.format_footer_time(now)}")
        embed.timestamp = now
        await config.send_log(guild, "member_join_leave", embed)
