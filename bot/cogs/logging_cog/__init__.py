"""ログ機能（メッセージ・VC・メンバー・招待のログ）と、荒らし対策・常設テンプレートの実行。

機能ごとのファイルに部品クラス（mixin）として分けている。bot.py からは今までどおり "cogs.logging_cog" として読み込む。
"""
from discord.ext import commands

from .messages import MessageLogs
from .voice import VoiceLogs
from .member_update import MemberUpdateLogs
from .timefmt import TimeFormatting
from .invites import InviteTracking
from .members import MemberLogs


class Logging(MessageLogs, VoiceLogs, MemberUpdateLogs, TimeFormatting, InviteTracking, MemberLogs,
              commands.Cog):
    """ログ機能の Cog。処理は機能ごとのファイル（messages・voice など）の部品クラスに書いてある。"""

    def __init__(self, bot):
        self.bot = bot
        self.sticky_locks = {}

    async def cog_load(self):
        # 招待キャッシュの初期化
        for guild in self.bot.guilds:
            self.bot.loop.create_task(self.update_invite_cache(guild))


async def setup(bot):
    await bot.add_cog(Logging(bot))
