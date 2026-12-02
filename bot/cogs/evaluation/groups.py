"""/評価員 と /評価シート のコマンド。"""
import discord
from discord import app_commands
import datetime
import database
from helpers import JST, get_setting, get_evaluator_tier, has_evaluator_role, format_evaluation_datetime

from .periods import get_period_duration_days
from .sheets import EvaluatorSheetSelectView, create_evaluation_thread_for_user


class EvaluationGroup(app_commands.Group):
    def __init__(self, bot):
        super().__init__(name="評価員", description="評価員専用コマンド")
        self.bot = bot

    @app_commands.command(name="help", description="評価員用コマンドの使い方を表示します")
    async def show_help(self, interaction: discord.Interaction):
        embed = discord.Embed(
            title="📋 評価員用コマンドの使い方",
            description="評価対象者の評価期間管理や進捗確認を行うことができます。",
            color=discord.Color.blue()
        )
        embed.add_field(name="1. /評価員 開始 <ユーザー> [期間(日)]", value="指定ユーザーの評価期間（省略時はダッシュボードで設定した日数）を開始します。", inline=False)
        embed.add_field(name="2. /評価員 確認 <ユーザー>", value="指定ユーザーの現在の評価状況（平均点、スタンプ数、評価浮上時間など）を確認します。", inline=False)
        embed.add_field(name="3. /評価員 期間変更 <ユーザー> <追加日数>", value="指定ユーザーの評価終了予定日時を変更します（マイナス値で短縮も可能）。", inline=False)
        embed.add_field(name="4. /評価シート 登録 <ユーザー> <点数(0-10)> <スタンプ数> [コメント]", value="対象メンバーの評価を登録します。", inline=False)
        await interaction.response.send_message(embed=embed, ephemeral=True)

    def has_evaluator_permission(self):
        async def predicate(interaction: discord.Interaction):
            if not interaction.guild: return False
            if has_evaluator_role(self.bot, interaction.user):
                return True
            await interaction.response.send_message("このコマンドを実行する権限がありません（評価員ロールが必要です）。", ephemeral=True)
            return False
        return app_commands.check(predicate)

    @app_commands.command(name="開始", description="【評価員専用】指定したユーザーの評価期間を開始します")
    @app_commands.describe(user="評価対象のユーザー", duration_days="評価期間の日数 (省略時はダッシュボードの設定日数)")
    async def start_eval(self, interaction: discord.Interaction, user: discord.Member, duration_days: int | None = None):
        bot = self.bot
        if not has_evaluator_role(bot, interaction.user):
            return await interaction.response.send_message("この操作を行う権限がありません。", ephemeral=True)
            
        await interaction.response.defer(ephemeral=True)
        if duration_days is None or duration_days < 1:
            duration_days = get_period_duration_days(bot.get_evaluation_config(interaction.guild.id))
        now = datetime.datetime.now(JST)
        start_time = now
        end_time = start_time + datetime.timedelta(days=duration_days)
        
        await database.add_evaluation_period(interaction.guild.id, user.id, start_time, end_time)
        
        embed = discord.Embed(
            title="✅ 評価期間開始",
            description=f"{user.mention} の評価期間を設定しました。\n"
                        f"**開始:** {format_evaluation_datetime(start_time)}\n"
                        f"**終了:** {format_evaluation_datetime(end_time)}",
            color=discord.Color.green()
        )
        await interaction.followup.send(embed=embed, ephemeral=True)

    @app_commands.command(name="確認", description="【評価員専用】指定したユーザーの評価状況を確認します")
    @app_commands.describe(user="確認するユーザー")
    async def check_eval(self, interaction: discord.Interaction, user: discord.Member):
        bot = self.bot
        if not has_evaluator_role(bot, interaction.user):
            return await interaction.response.send_message("この操作を行う権限がありません。", ephemeral=True)
            
        await interaction.response.defer(ephemeral=True)
        period = await database.get_evaluation_period(interaction.guild.id, user.id)
        if not period:
            return await interaction.followup.send(f"{user.mention} の評価期間が設定されていません。", ephemeral=True)
            
        evals = await database.get_user_evaluations(user.id, guild_id=interaction.guild.id)
        
        embed = discord.Embed(
            title=f"📋 {user.display_name} の評価状況",
            description=f"**評価期間:** {format_evaluation_datetime(period['start_time'])} ～ {format_evaluation_datetime(period['end_time'])}",
            color=discord.Color.blue()
        )
        
        eval_category_id = get_setting(bot, "EVALUATION_CATEGORY_ID")
        eval_time_str = "0時間0分0秒"
        if eval_category_id:
            stay_seconds = await database.get_vc_duration_for_categories(user.id, [eval_category_id])
            active_extra = 0
            if user.id in bot.vc_sessions and user.voice and user.voice.channel and user.voice.channel.category:
                if user.voice.channel.category.id == eval_category_id:
                    join_time = bot.vc_sessions[user.id]
                    active_extra = int((datetime.datetime.now(JST) - join_time).total_seconds())
            total_seconds = stay_seconds + active_extra
            hours = total_seconds // 3600
            minutes = (total_seconds % 3600) // 60
            seconds = total_seconds % 60
            eval_time_str = f"{hours}時間{minutes}分{seconds}秒"

        embed.add_field(name="⏱️ 評価浮上時間", value=f"**{eval_time_str}**", inline=False)
        
        if not evals:
            embed.add_field(name="評価データ", value="現在、登録されている評価はありません。", inline=False)
            await interaction.followup.send(embed=embed, ephemeral=True)
        else:
            total_score = sum(e["score"] for e in evals)
            avg_score = total_score / len(evals)
            total_stamps = sum(e["stamp_count"] for e in evals)
            
            embed.add_field(name="評価件数", value=f"{len(evals)} 件", inline=True)
            embed.add_field(name="平均点数", value=f"{avg_score:.1f} 点 / 10点", inline=True)
            embed.add_field(name="獲得スタンプ総数", value=f"{total_stamps} 個", inline=True)
            
            await interaction.followup.send(embed=embed, view=EvaluatorSheetSelectView(user, evals), ephemeral=True)

    @app_commands.command(name="期間変更", description="【評価員専用】指定したユーザーの評価終了予定日時を変更します")
    @app_commands.describe(user="対象ユーザー", additional_days="追加する日数（マイナスで短縮）")
    async def extend_period(self, interaction: discord.Interaction, user: discord.Member, additional_days: int):
        bot = self.bot
        if not has_evaluator_role(bot, interaction.user):
            return await interaction.response.send_message("この操作を行う権限がありません。", ephemeral=True)
            
        await interaction.response.defer(ephemeral=True)
        period = await database.get_evaluation_period(interaction.guild.id, user.id)
        if not period:
            return await interaction.followup.send(f"{user.mention} の評価期間が設定されていません。", ephemeral=True)
            
        new_end = period["end_time"] + datetime.timedelta(days=additional_days)
        await database.update_evaluation_period_end(interaction.guild.id, user.id, new_end)
        
        await interaction.followup.send(
            f"✅ {user.mention} の評価終了日時を変更しました。\n"
            f"変更後終了予定: {format_evaluation_datetime(new_end)}",
            ephemeral=True
        )


class EvaluatorSheetGroup(app_commands.Group):
    def __init__(self, bot):
        super().__init__(name="評価シート", description="評価員用の評価登録コマンド")
        self.bot = bot

    @app_commands.command(name="登録", description="【評価員専用】対象メンバーの評価を登録します")
    @app_commands.describe(user="評価するユーザー", score="点数 (0〜10)", stamp_count="スタンプ数", comment="コメント（任意）")
    async def create_sheet(self, interaction: discord.Interaction, user: discord.Member, score: int, stamp_count: int, comment: str = ""):
        bot = self.bot
        tier = get_evaluator_tier(bot, interaction.user)
        if tier == 0:
            return await interaction.response.send_message("評価シートを登録する権限がありません。", ephemeral=True)
            
        if score < 0 or score > 10:
            return await interaction.response.send_message("点数は0から10の間で指定してください。", ephemeral=True)
            
        await interaction.response.defer(ephemeral=True)
        period = await database.get_evaluation_period(interaction.guild.id, user.id)
        if not period:
            return await interaction.followup.send(f"{user.mention} の評価期間が設定されていません。", ephemeral=True)
            
        await database.add_user_evaluation(
            user_id=user.id,
            evaluator_id=interaction.user.id,
            evaluator_name=interaction.user.display_name,
            score=score,
            stamp_count=stamp_count,
            comment=comment,
            guild_id=interaction.guild.id
        )
        
        await interaction.followup.send(f"✅ {user.mention} への評価を登録しました。", ephemeral=True)

    @app_commands.command(name="作成", description="【評価員専用】指定したユーザーの評価シート（スレッド）を手動作成します")
    @app_commands.describe(user="評価シートを作成する対象ユーザー")
    async def manual_create_sheet(self, interaction: discord.Interaction, user: discord.Member):
        bot = self.bot
        tier = get_evaluator_tier(bot, interaction.user)
        if tier == 0:
            return await interaction.response.send_message("このコマンドを実行する権限がありません（評価員ロールが必要です）。", ephemeral=True)

        await interaction.response.defer(ephemeral=True)
        success, msg = await create_evaluation_thread_for_user(
            bot, interaction.guild, user, message_url=None, force=True
        )
        await interaction.followup.send(msg, ephemeral=True)
