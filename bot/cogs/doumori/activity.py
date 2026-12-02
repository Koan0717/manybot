"""浮上（VC 滞在・チャット）を計測してチケットとマイルを付与する。"""
import time
import discord
from discord.ext import commands
from doumori import db


class ActivityTracking:
    """浮上（VC 滞在・チャット）を計測してチケットとマイルを付与する。"""

    @commands.Cog.listener()
    async def on_voice_state_update(self, member: discord.Member, before: discord.VoiceState, after: discord.VoiceState):
        if member.bot:
            return
        key = (member.guild.id, member.id)
        try:
            if before.channel is None and after.channel is not None:
                if await self.enabled(member.guild.id, cached=True):
                    self.vc_join_times[key] = time.monotonic()
            elif before.channel is not None and after.channel is None:
                start = self.vc_join_times.pop(key, None)
                if start is not None:
                    seconds = int(time.monotonic() - start)
                    if seconds > 0 and await self.enabled(member.guild.id, cached=True):
                        await self.add_activity(member, seconds)
        except Exception as e:
            print(f"[Doumori] voice tracker error: {e!r}")

    @commands.Cog.listener()
    async def on_message(self, message: discord.Message):
        if not message.guild or message.author.bot or not isinstance(message.author, discord.Member):
            return
        try:
            if not await self.enabled(message.guild.id, cached=True):
                return
            key = (message.guild.id, message.author.id)
            self.last_channels[key] = message.channel.id
            s = await db.get_settings(message.guild.id)
            cooldown = max(1, db.as_int(s.get("ticket_chat_cooldown_seconds"), 60))
            add_seconds = max(1, db.as_int(s.get("ticket_chat_activity_seconds"), 60))
            now = time.monotonic()
            if now - self.chat_cooldowns.get(key, 0) >= cooldown:
                self.chat_cooldowns[key] = now
                await self.add_activity(message.author, add_seconds, message.channel, s)
        except Exception as e:
            print(f"[Doumori] chat tracker error: {e!r}")

    async def add_activity(self, member: discord.Member, seconds: int, channel=None, settings: dict = None):
        """浮上時間を加算し、必要時間に達したら図鑑チケットを付与して通知する"""
        guild = member.guild
        s = settings or await db.get_settings(guild.id)
        required = max(1, db.as_int(s.get("ticket_required_minutes"), 60)) * 60
        given, total = await db.add_activity_seconds(guild.id, member.id, seconds, required)
        if not given or not db.as_bool(s.get("ticket_notify_enabled")):
            return
        template = s.get("ticket_notify_message") or db.DEFAULT_SETTINGS["ticket_notify_message"]
        msg = str(template).replace("{user}", member.display_name).replace("{tickets}", str(given)).replace("{total}", str(total))
        dest = s.get("ticket_notify_destination") or "last_channel"

        async def to_dm():
            try:
                await member.send(msg)
            except discord.HTTPException:
                pass

        if dest == "dm":
            await to_dm()
            return
        target = None
        if dest == "channel":
            target = guild.get_channel(db.as_int(s.get("ticket_notify_channel_id"), 0))
        if target is None:
            target = channel or guild.get_channel(self.last_channels.get((guild.id, member.id), 0))
        if isinstance(target, (discord.TextChannel, discord.Thread, discord.VoiceChannel)):
            try:
                await target.send(msg)
                return
            except discord.HTTPException:
                pass
        await to_dm()
