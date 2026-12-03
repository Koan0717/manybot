"""招待と評価期間: 招待してくれた人の登録・承認・成立（入界したとき）と、評価期間の残り日数の表示。

招待が成立すると、招待した人の評価期間を性別ごとの日数（上限あり）だけ延ばす。設定はダッシュボードの「招待と評価期間」。
"""
from discord.ext import commands

from . import service
from .views import (  # noqa: F401
    DecisionButton,
    ReferralPanelView,
    log_admin_cancel,
    log_event,
    notify_established,
    post_referral_panel,
)


class Referral(commands.Cog):
    def __init__(self, bot):
        self.bot = bot

    async def cog_load(self):
        self.bot.add_view(ReferralPanelView())
        self.bot.add_dynamic_items(DecisionButton)

    async def cog_unload(self):
        self.bot.remove_dynamic_items(DecisionButton)

    @commands.Cog.listener()
    async def on_member_update(self, before, after):
        """入界（仮メン・本メン・サブメンのロールが付いた）したら、承認済みの招待を成立させる。"""
        if service.has_entered(self.bot, before) or not service.has_entered(self.bot, after):
            return
        try:
            done = await service.establish_if_ready(self.bot, after.guild, after)
        except Exception as e:  # noqa: BLE001  イベントの処理を止めないため、ログだけ残す
            print(f"[Referral] Failed to establish for {after.id}: {e}")
            return
        if done:
            await notify_established(self.bot, after.guild, after.id, done)


async def setup(bot):
    await bot.add_cog(Referral(bot))
