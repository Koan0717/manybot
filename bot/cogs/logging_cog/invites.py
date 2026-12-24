"""招待リンクのキャッシュと、どの招待で参加したかの特定・招待作成のログ。"""
import discord
import datetime
import asyncio
import database
import config
from discord.ext import commands


def _is_auto_or_non_standard_invite(invite) -> bool:
    """アクティビティ・画面共有・システム自動生成・既存リンク再通知など、
    通常の招待URL新規作成ではないイベントを除外する。"""
    guild = getattr(invite, "guild", None)
    if getattr(invite, "inviter", None) is None:
        return True

    target_type = getattr(invite, "target_type", None)
    unknown_target = getattr(getattr(discord, "InviteTarget", None), "unknown", None)
    if (
        (target_type is not None and target_type != unknown_target)
        or getattr(invite, "target_application", None) is not None
        or getattr(invite, "target_user", None) is not None
    ):
        return True

    if guild and getattr(guild, "vanity_url_code", None) and invite.code == guild.vanity_url_code:
        return True

    created_at = getattr(invite, "created_at", None)
    if created_at is not None:
        now_utc = datetime.datetime.now(datetime.timezone.utc)
        if created_at.tzinfo is None:
            created_at = created_at.replace(tzinfo=datetime.timezone.utc)
        if (now_utc - created_at).total_seconds() > 60:
            return True

    return False


class InviteTracking:
    """招待リンクのキャッシュと、どの招待で参加したかの特定・招待作成のログ。"""

    async def update_invite_cache(self, guild: discord.Guild):
        if not guild.me.guild_permissions.manage_guild:
            return
        try:
            invites = await guild.invites()
            self.bot.invite_cache[guild.id] = {invite.code: invite.uses for invite in invites}
            if guild.vanity_url_code:
                try:
                    vanity = await guild.vanity_invite()
                    self.bot.invite_cache[guild.id]["vanity"] = vanity.uses
                except Exception:
                    pass
        except Exception as e:
            print(f"[Invite Cache] Failed to update cache for guild {guild.id}: {e}")

    async def find_used_invite(self, guild: discord.Guild):
        if guild.id not in self.bot.invite_cache:
            await self.update_invite_cache(guild)
            return None
            
        old_cache = self.bot.invite_cache[guild.id]
        new_invites = {}
        used_invite = None
        
        if guild.me.guild_permissions.manage_guild:
            try:
                invites = await guild.invites()
                for invite in invites:
                    new_invites[invite.code] = invite.uses
                    if invite.uses > old_cache.get(invite.code, 0):
                        used_invite = invite
                
                if guild.vanity_url_code:
                    try:
                        vanity = await guild.vanity_invite()
                        new_invites["vanity"] = vanity.uses
                        if vanity.uses > old_cache.get("vanity", 0):
                            class VanityInvite:
                                code = guild.vanity_url_code
                                uses = vanity.uses
                                inviter = None
                            used_invite = VanityInvite()
                    except Exception:
                        pass
                
                self.bot.invite_cache[guild.id] = new_invites
            except Exception as e:
                print(f"[Invite Cache] Error matching invite: {e}")
                
        return used_invite

    async def resolve_panel_issuer(self, guild: discord.Guild, code: str) -> str:
        """招待リンクパネルで発行された招待コードの発行者を表示用文字列で返す"""
        try:
            issuer_id = await database.get_invite_issuer(guild.id, code)
        except Exception as e:
            print(f"[Invite Cache] Failed to load invite issuer for {code}: {e}")
            issuer_id = None

        if not issuer_id:
            return "招待リンクパネル（発行者不明）"

        member = guild.get_member(issuer_id)
        if member:
            return f"{member.mention} ({member.name})"
        return f"<@{issuer_id}> (ID: {issuer_id})"

    @commands.Cog.listener()
    async def on_ready(self):
        for guild in self.bot.guilds:
            await self.update_invite_cache(guild)
        print("[Invite Cache] Initialized invite cache for all guilds.")

    @commands.Cog.listener()
    async def on_guild_join(self, guild):
        await self.update_invite_cache(guild)

    @commands.Cog.listener()
    async def on_invite_create(self, invite):
        guild = invite.guild
        if not isinstance(guild, discord.Guild):
            return
        cache = self.bot.invite_cache.setdefault(guild.id, {})
        already_known = invite.code in cache
        uses = invite.uses or 0
        cache[invite.code] = uses

        # 既存コードの再通知や既に使用済みの招待は新規作成ログを出さない
        if already_known or uses > 0:
            return

        try:
            await self.send_invite_create_log(invite)
        except Exception as e:
            print(f"[Invite Log] Failed to send invite create log for {invite.code}: {e}")

    async def send_invite_create_log(self, invite):
        """招待リンクが作成されたときに、作成者と設定内容をログに送る"""
        guild = invite.guild
        if not isinstance(guild, discord.Guild):
            return
        if _is_auto_or_non_standard_invite(invite):
            return

        creator_val = "不明"
        if invite.inviter and invite.inviter.id == self.bot.user.id:
            # 招待リンクパネル経由はBot名義で作成される。発行者の記録はイベント受信と
            # ほぼ同時に保存されるため、少し待ってから記録を引く
            issuer_id = None
            for _ in range(5):
                try:
                    issuer_id = await database.get_invite_issuer(guild.id, invite.code)
                except Exception:
                    issuer_id = None
                if issuer_id:
                    break
                await asyncio.sleep(1)
            if issuer_id:
                member = guild.get_member(issuer_id)
                who = f"{member.mention} ({member.name})" if member else f"<@{issuer_id}> (ID: {issuer_id})"
                creator_val = f"{who}\n（招待リンクパネルから発行）"
            else:
                creator_val = "招待リンクパネル（発行者不明）"
        elif invite.inviter:
            creator_val = f"{invite.inviter.mention} ({invite.inviter.name})"

        max_uses = invite.max_uses or 0
        max_age = invite.max_age or 0
        uses_text = f"{max_uses}回" if max_uses > 0 else "無制限"
        if max_age <= 0:
            age_text = "無期限"
        elif max_age < 3600:
            age_text = f"{max_age // 60}分"
        elif max_age < 86400:
            age_text = f"{max_age // 3600}時間"
        else:
            age_text = f"{max_age // 86400}日"

        embed = discord.Embed(
            description=f"招待リンクが作成されました\n**{invite.url}**",
            color=discord.Color.blurple()
        )
        if invite.inviter and invite.inviter.id != self.bot.user.id:
            embed.set_author(name=invite.inviter.name, icon_url=invite.inviter.display_avatar.url)
        embed.add_field(name="作成者", value=creator_val, inline=False)
        channel = invite.channel
        channel_val = getattr(channel, "mention", None) or (f"#{channel.name}" if getattr(channel, "name", None) else "不明")
        embed.add_field(name="チャンネル", value=channel_val, inline=True)
        embed.add_field(name="有効期限", value=age_text, inline=True)
        embed.add_field(name="使用回数上限", value=uses_text, inline=True)
        if invite.temporary:
            embed.add_field(name="メンバーシップ", value="一時的メンバー", inline=False)

        now = datetime.datetime.now(config.JST)
        embed.set_footer(text=f"🔗 {guild.name} • {self.format_footer_time(now)}")
        embed.timestamp = now

        # 専用のログ先が未設定・OFFなら、入退室ログに送る
        log_type = "invite_create"
        if not await database.get_log_channel(guild.id, "invite_create"):
            log_type = "member_join_leave"
        await config.send_log(guild, log_type, embed)

    @commands.Cog.listener()
    async def on_invite_delete(self, invite):
        guild = invite.guild
        if guild.id in self.bot.invite_cache:
            self.bot.invite_cache[guild.id].pop(invite.code, None)
