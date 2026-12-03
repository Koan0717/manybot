"""メンバー情報の変更の検知とログ（面接官による入界・ルール違反者ロール・タイムアウト）。"""
import discord
import datetime
import asyncio
import database
import config
from discord.ext import commands


class MemberUpdateLogs:
    """メンバー情報の変更の検知とログ（面接官による入界・ルール違反者ロール・タイムアウト）。"""

    async def check_manual_join(self, before, after, human_role):
        await asyncio.sleep(2)  # Wait for audit logs to populate
        try:
            async for entry in after.guild.audit_logs(limit=5, action=discord.AuditLogAction.member_role_update):
                if entry.target.id == after.id:
                    if human_role in entry.after.roles and human_role not in entry.before.roles:
                        if entry.user and not entry.user.bot:
                            interviewer = entry.user
                            
                            interviewer_member = after.guild.get_member(interviewer.id)
                            if not interviewer_member or not config.has_interviewer_role(self.bot, interviewer_member):
                                break
                            
                            new_total = await database.increment_interviewer_stats(after.guild.id, interviewer.id)
                            
                            embed = discord.Embed(
                                title="👔 入界手続き完了",
                                description=f"面接官 {interviewer.mention} が、入界待機者 {after.mention} に {human_role.name} ロールを付与しました。\n対応人数 {new_total}人目",
                                color=discord.Color.green(),
                                timestamp=datetime.datetime.now(config.JST)
                            )
                            await config.send_log(after.guild, "interviewer", embed)
                        break
        except Exception as e:
            print(f"[ManualJoin] Error checking audit logs: {e}")

    @commands.Cog.listener()
    async def on_member_update(self, before, after):
        temp_member_roles = config.get_new_member_roles(self.bot, after.guild)
        temp_role_ids = {r.id for r in temp_member_roles}
        has_new_role = any(r.id in temp_role_ids for r in after.roles)
        had_new_role = any(r.id in temp_role_ids for r in before.roles)
        if has_new_role and not had_new_role:
            # 評価期間の自動生成は cogs/evaluation.py の on_member_update が担当（重複処理を避けるためここでは行わない）

            # 面接官の手動入界検知
            auto_detect = config.get_setting(self.bot, "AUTO_DETECT_MANUAL_JOIN", after.guild.id)
            if str(auto_detect).lower() == "true" or auto_detect is True:
                added_roles = [r for r in after.roles if r.id in temp_role_ids and r not in before.roles]
                primary_role = added_roles[0] if added_roles else (temp_member_roles[0] if temp_member_roles else None)
                if primary_role:
                    self.bot.loop.create_task(self.check_manual_join(before, after, primary_role))

        # 評価落ちロール付与検知は cogs/evaluation.py の on_member_update が担当（重複処理を避けるためここでは行わない）

        # ルール違反者ロール付与検知
        violator_role = config.get_role_by_setting(self.bot, after.guild, "VIOLATOR_ROLE_ID", "ルール違反者")
        if violator_role and violator_role in after.roles and violator_role not in before.roles:
            await asyncio.sleep(1)
            moderator = None
            reason = "ルール違反のため"
            is_manual = True
            try:
                async for entry in after.guild.audit_logs(limit=5, action=discord.AuditLogAction.member_role_update):
                    if entry.target.id == after.id:
                        if violator_role in entry.after.roles and violator_role not in entry.before.roles:
                            moderator = entry.user
                            if entry.reason == "通貨マイナスになったため" or (entry.user and entry.user.bot):
                                is_manual = False
                            break
            except Exception as e:
                print(f"[Violator Log] Failed to fetch audit log: {e}")
            
            if is_manual:
                embed = discord.Embed(
                    title="📉 ルール違反者",
                    description=f"{after.mention} がルール違反者になりました。",
                    color=discord.Color.red()
                )
                embed.add_field(name="理由", value=reason, inline=False)
                embed.add_field(name="実行者", value=moderator.mention if moderator else "不明", inline=False)
                await config.send_log(after.guild, "evaluation_failure", embed)

        # タイムアウト検知ロジック
        guild = after.guild
        if before.timed_out_until != after.timed_out_until:
            now = datetime.datetime.now(config.JST)
            
            if after.timed_out_until and after.timed_out_until > now:
                await asyncio.sleep(1)
                moderator = None
                reason = "理由なし"
                try:
                    async for entry in guild.audit_logs(limit=5, action=discord.AuditLogAction.member_update):
                        if entry.target.id == after.id:
                            if hasattr(entry.after, "timed_out_until") and entry.after.timed_out_until:
                                moderator = entry.user
                                if entry.reason:
                                    reason = entry.reason
                                break
                except Exception as e:
                    print(f"[Timeout Log] Failed to fetch audit log: {e}")
                
                embed = discord.Embed(
                    description=f"{after.mention} がタイムアウトされました。",
                    color=discord.Color.from_rgb(245, 166, 35)
                )
                embed.set_author(name=after.name, icon_url=after.display_avatar.url)
                embed.set_thumbnail(url=after.display_avatar.url)
                
                duration_val = f"{self.format_relative_time(after.timed_out_until)} (期限: {self.format_absolute_time(after.timed_out_until)})"
                embed.add_field(name="期間", value=duration_val, inline=False)
                embed.add_field(name="理由", value=reason, inline=True)
                embed.add_field(name="実行者", value=moderator.mention if moderator else "不明", inline=True)
                
                embed.set_footer(text=f"🟡 {guild.name} • {self.format_footer_time(now)}")
                embed.timestamp = now
                await config.send_log(guild, "member_join_leave", embed)
            
            elif before.timed_out_until and (not after.timed_out_until or after.timed_out_until <= now):
                await asyncio.sleep(1)
                moderator = None
                reason = "理由なし"
                try:
                    async for entry in guild.audit_logs(limit=5, action=discord.AuditLogAction.member_update):
                        if entry.target.id == after.id:
                            if hasattr(entry.before, "timed_out_until") and entry.before.timed_out_until and (not hasattr(entry.after, "timed_out_until") or not entry.after.timed_out_until):
                                moderator = entry.user
                                if entry.reason:
                                    reason = entry.reason
                                break
                except Exception as e:
                    print(f"[Timeout Log] Failed to fetch audit log: {e}")
                
                embed = discord.Embed(
                    description=f"{after.mention} のタイムアウトが解除されました。",
                    color=discord.Color.from_rgb(87, 242, 135)
                )
                embed.set_author(name=after.name, icon_url=after.display_avatar.url)
                embed.set_thumbnail(url=after.display_avatar.url)
                
                embed.add_field(name="理由", value=reason, inline=True)
                embed.add_field(name="実行者", value=moderator.mention if moderator else "不明", inline=True)
                
                embed.set_footer(text=f"🟢 {guild.name} • {self.format_footer_time(now)}")
                embed.timestamp = now
                await config.send_log(guild, "member_join_leave", embed)
