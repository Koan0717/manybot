"""評価期間（日数・表示・開始ボタン・対象の選び方）。"""
import discord
import datetime
import database
from helpers import JST, get_new_member_roles, has_evaluator_role, format_evaluation_datetime


def get_period_duration_days(cfg: dict) -> int:
    try:
        return max(1, int(cfg.get("evaluation_duration_days", 14) or 14))
    except (TypeError, ValueError):
        return 14


def build_period_embed(user: discord.abc.User, period: dict | None, duration_days: int) -> discord.Embed:
    """評価期間の表示。period が None ならボタン押下待ちの案内を出す。"""
    if period:
        embed = discord.Embed(
            title="📅 評価期間",
            description=f"{user.mention} の評価期間です。",
            color=discord.Color.green(),
        )
        embed.add_field(name="開始", value=format_evaluation_datetime(period["start_time"]), inline=True)
        embed.add_field(name="終了予定", value=format_evaluation_datetime(period["end_time"]), inline=True)
    else:
        embed = discord.Embed(
            title="📅 評価期間の開始待ち",
            description=(
                f"{user.mention} さん、準備ができたら下の **評価期間開始** ボタンを押してください。\n"
                f"押した時点から **{duration_days}日間** が評価期間になります。"
            ),
            color=discord.Color.blurple(),
        )
    return embed


class EvalPeriodStartButton(discord.ui.DynamicItem[discord.ui.Button], template=r"eval_period_start:(?P<user_id>[0-9]+)"):
    """対象の仮メンが押すと評価期間を開始するボタン。custom_id に対象ユーザーIDを持つので再起動後も動く。"""

    def __init__(self, user_id: int, disabled: bool = False):
        super().__init__(discord.ui.Button(
            label="評価期間開始済み" if disabled else "評価期間開始",
            emoji="▶️",
            style=discord.ButtonStyle.secondary if disabled else discord.ButtonStyle.success,
            custom_id=f"eval_period_start:{user_id}",
            disabled=disabled,
        ))
        self.user_id = user_id

    @classmethod
    async def from_custom_id(cls, interaction: discord.Interaction, item: discord.ui.Button, match, /):
        return cls(int(match["user_id"]))

    async def callback(self, interaction: discord.Interaction):
        bot = interaction.client
        guild = interaction.guild
        if guild is None:
            return
        # 本人のほか、評価員が代わりに押すこともできる
        if interaction.user.id != self.user_id and not has_evaluator_role(bot, interaction.user):
            return await interaction.response.send_message(
                f"このボタンは <@{self.user_id}> さん専用です。", ephemeral=True
            )

        cfg = bot.get_evaluation_config(guild.id)
        duration_days = get_period_duration_days(cfg)
        target = guild.get_member(self.user_id) or await bot.fetch_user(self.user_id)

        period = await database.get_evaluation_period(guild.id, self.user_id)
        already_started = period is not None
        if not already_started:
            start_time = datetime.datetime.now(JST)
            end_time = start_time + datetime.timedelta(days=duration_days)
            await database.add_evaluation_period(guild.id, self.user_id, start_time, end_time)
            period = await database.get_evaluation_period(guild.id, self.user_id) or {
                "start_time": start_time, "end_time": end_time,
            }
            print(f"[Evaluation] Period started by button for {self.user_id} ({duration_days} days) by {interaction.user.id}")

        view = discord.ui.View(timeout=None)
        view.add_item(EvalPeriodStartButton(self.user_id, disabled=True))
        await interaction.response.edit_message(
            embed=build_period_embed(target, period, duration_days), view=view
        )
        await interaction.followup.send(
            "この人の評価期間はすでに始まっています。" if already_started else "✅ 評価期間を開始しました。",
            ephemeral=True,
        )


def make_period_start_view(user_id: int) -> discord.ui.View:
    view = discord.ui.View(timeout=None)
    view.add_item(EvalPeriodStartButton(user_id))
    return view


def find_period_targets(bot, guild: discord.Guild, mentions: list) -> list:
    """メンションから評価対象（仮メン）を拾う。仮メンが1人もいなければ、Botと評価員以外のメンションを対象にする。"""
    members = []
    for m in mentions:
        member = m if isinstance(m, discord.Member) else guild.get_member(m.id)
        if member and not member.bot and member not in members:
            members.append(member)
    temp_role_ids = {r.id for r in get_new_member_roles(bot, guild)}
    temp_members = [m for m in members if any(r.id in temp_role_ids for r in m.roles)]
    if temp_members:
        return temp_members
    return [m for m in members if not has_evaluator_role(bot, m)]
