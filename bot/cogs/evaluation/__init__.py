"""評価機能（評価期間・評価シート・評価員のコマンドと、期限切れの自動処理）。

役割ごとにファイルを分けている。bot.py からは今までどおり "cogs.evaluation" として読み込む。
"""
import discord
from discord.ext import commands, tasks
import datetime
import database
from helpers import JST, get_role_by_setting, get_new_member_roles, send_log

from .periods import (  # noqa: F401
    get_period_duration_days,
    build_period_embed,
    EvalPeriodStartButton,
    make_period_start_view,
    find_period_targets,
)
from .sheets import (  # noqa: F401
    EvaluatorSheetSelect,
    EvaluatorSheetSelectView,
    create_evaluation_thread_for_user,
)
from .groups import (  # noqa: F401
    EvaluationGroup,
    EvaluatorSheetGroup,
)


class Evaluation(commands.Cog):
    def __init__(self, bot):
        self.bot = bot

    async def cog_load(self):
        self.bot.tree.add_command(EvaluationGroup(self.bot))
        self.bot.tree.add_command(EvaluatorSheetGroup(self.bot))
        self.bot.add_dynamic_items(EvalPeriodStartButton)
        self.check_evaluation_deadlines.start()

    async def cog_unload(self):
        self.bot.tree.remove_command("評価員")
        self.bot.tree.remove_command("評価シート")
        self.bot.remove_dynamic_items(EvalPeriodStartButton)
        self.check_evaluation_deadlines.cancel()

    @tasks.loop(minutes=5)
    async def check_evaluation_deadlines(self):
        expired_periods = await database.get_expired_evaluation_periods()
        for period in expired_periods:
            guild_id = period["guild_id"]
            user_id = period["user_id"]
            
            # Check settings
            eval_settings = await database.get_evaluation_settings(guild_id)
            if not eval_settings or not eval_settings.get("auto_fail_on_deadline", False):
                continue
                
            guild = self.bot.get_guild(guild_id)
            if not guild:
                continue
                
            member = guild.get_member(user_id)
            if not member:
                continue
                
            # Requirements: Only when they have any NEW_MEMBER_ROLE (仮メン)
            temp_member_roles = get_new_member_roles(self.bot, guild)
            user_temp_roles = [r for r in temp_member_roles if r in member.roles]
            if not user_temp_roles:
                continue
                
            eval_failed_role = get_role_by_setting(self.bot, guild, "DOWNGRADE_ROLE_ID", "評価落ち")
            if not eval_failed_role:
                continue
                
            try:
                # Add fail role and remove temp member roles
                roles_to_add = [eval_failed_role]
                roles_to_remove = user_temp_roles
                
                await member.add_roles(*roles_to_add, reason="評価期間締切超過のため自動評価落ち")
                await member.remove_roles(*roles_to_remove, reason="評価期間締切超過のため自動評価落ち")
                
                # Delete the period from DB since it's processed
                await database.remove_evaluation_period(guild_id, user_id)
                
                # Send notification to the evaluation thread if possible
                forum_ids = eval_settings.get("forum_channel_ids", [])
                notified = False
                for forum_id in forum_ids:
                    if notified: break
                    forum = guild.get_channel(forum_id)
                    if isinstance(forum, discord.ForumChannel):
                        for thread in forum.threads:
                            if thread.owner_id == self.bot.user.id and (str(member.id) in thread.name or member.name.lower() in thread.name.lower()):
                                try:
                                    await thread.send(f"{member.mention} 評価期間の締切を超過したため、自動で評価落ちとなりました。")
                                    notified = True
                                    break
                                except Exception:
                                    pass
                            else:
                                # Sometimes thread name doesn't match, check starter message
                                try:
                                    starter = await thread.fetch_message(thread.id)
                                    if str(member.id) in starter.content:
                                        await thread.send(f"{member.mention} 評価期間の締切を超過したため、自動で評価落ちとなりました。")
                                        notified = True
                                        break
                                except Exception:
                                    pass
                                    
                print(f"[Evaluation] Auto-failed {member.display_name} due to deadline.")
            except Exception as e:
                print(f"[Evaluation ERROR] Failed to auto-fail {member.display_name}: {e}")

    @check_evaluation_deadlines.before_loop
    async def before_check_evaluation_deadlines(self):
        await self.bot.wait_until_ready()

    @commands.Cog.listener()
    async def on_guild_channel_delete(self, channel):
        if channel.guild:
            cfg = self.bot.get_evaluation_config(channel.guild.id)
            changed = False
            if channel.id in cfg["forum_channel_ids"]:
                cfg["forum_channel_ids"].discard(channel.id)
                changed = True
            if channel.id in cfg["self_intro_channel_ids"]:
                cfg["self_intro_channel_ids"].discard(channel.id)
                changed = True
            if channel.id in cfg.get("period_channel_ids", set()):
                cfg["period_channel_ids"].discard(channel.id)
                changed = True
            if changed:
                await database.set_evaluation_settings(
                    channel.guild.id, list(cfg["forum_channel_ids"]), list(cfg["self_intro_channel_ids"]),
                    list(cfg.get("period_channel_ids", set())),
                )

    @commands.Cog.listener()
    async def on_member_update(self, before, after):
        bot = self.bot
        temp_member_roles = get_new_member_roles(bot, after.guild)
        temp_role_ids = {r.id for r in temp_member_roles}
        has_new_role = any(r.id in temp_role_ids for r in after.roles)
        had_new_role = any(r.id in temp_role_ids for r in before.roles)
        
        if has_new_role and not had_new_role:
            eval_settings = await database.get_evaluation_settings(after.guild.id)
            if eval_settings and eval_settings.get("auto_generate_period", True) and not eval_settings.get("period_button_enabled", False):
                existing = await database.get_evaluation_period(after.guild.id, after.id)
                if not existing:
                    now = datetime.datetime.now(JST)
                    duration_days = eval_settings.get("evaluation_duration_days", 14)
                    if now.hour == 23:
                        start_time = (now + datetime.timedelta(days=1)).replace(hour=0, minute=0, second=0, microsecond=0)
                    else:
                        start_time = now + datetime.timedelta(minutes=5)
                    
                    end_time = start_time + datetime.timedelta(days=duration_days)
                    await database.add_evaluation_period(after.guild.id, after.id, start_time, end_time)
                    print(f"[Evaluation] Started for {after.display_name}: {start_time} to {end_time} ({duration_days} days)")

        # 評価落ちロール付与検知
        eval_failed_role = get_role_by_setting(bot, after.guild, "DOWNGRADE_ROLE_ID", "評価落ち")
        if eval_failed_role and eval_failed_role in after.roles and eval_failed_role not in before.roles:
            user_temp_roles = [r for r in temp_member_roles if r in after.roles]
            if user_temp_roles:
                try:
                    await after.remove_roles(*user_temp_roles, reason="評価落ちのため自動剥奪")
                except Exception as e:
                    print(f"[Evaluation Failure] Failed to remove temp member role: {e}")
            import asyncio
            await asyncio.sleep(1)
            moderator = None
            reason = "評価基準未到達のため"
            is_manual = True
            try:
                async for entry in after.guild.audit_logs(limit=5, action=discord.AuditLogAction.member_role_update):
                    if entry.target.id == after.id:
                        if eval_failed_role in entry.after.roles and eval_failed_role not in entry.before.roles:
                            moderator = entry.user
                            if entry.reason == "通貨マイナスになったため" or (entry.user and entry.user.bot):
                                is_manual = False
                            break
            except Exception as e:
                print(f"[Evaluation Failure Log] Failed to fetch audit log: {e}")
            
            if is_manual:
                embed = discord.Embed(
                    title="📉 評価落ち",
                    description=f"{after.mention} が評価落ちしました。",
                    color=discord.Color.red()
                )
                embed.add_field(name="理由", value=reason, inline=False)
                embed.add_field(name="実行者", value=moderator.mention if moderator else "不明", inline=False)
                await send_log(bot, after.guild, "evaluation_failure", embed)

    @commands.Cog.listener("on_message")
    async def watch_period_sheets(self, message: discord.Message):
        """指定チャンネルに作られた評価シートのメンション先へ、評価期間の表示（または開始ボタン）を出す。"""
        guild = message.guild
        if not guild or message.author.id == self.bot.user.id:
            return
        cfg = self.bot.get_evaluation_config(guild.id)
        watch_ids = {int(cid) for cid in cfg.get("period_channel_ids", set())}
        if not watch_ids:
            return

        channel = message.channel
        if isinstance(channel, discord.Thread):
            # フォーラムは、新しく作られた投稿の最初のメッセージだけを見る
            if channel.parent_id not in watch_ids or message.id != channel.id:
                return
        elif channel.id not in watch_ids:
            return

        targets = find_period_targets(self.bot, guild, message.mentions)
        if not targets:
            return

        duration_days = get_period_duration_days(cfg)
        button_mode = cfg.get("period_button_enabled", False)
        for target in targets:
            try:
                period = await database.get_evaluation_period(guild.id, target.id)
                if period:
                    await message.reply(embed=build_period_embed(target, period, duration_days), mention_author=False)
                elif button_mode:
                    await message.reply(
                        content=target.mention,
                        embed=build_period_embed(target, None, duration_days),
                        view=make_period_start_view(target.id),
                        mention_author=False,
                    )
                elif cfg.get("auto_generate_period", True):
                    # ボタンを使わない設定なら、シートができた時点で評価期間を開始する
                    start_time = datetime.datetime.now(JST)
                    end_time = start_time + datetime.timedelta(days=duration_days)
                    await database.add_evaluation_period(guild.id, target.id, start_time, end_time)
                    period = {"start_time": start_time, "end_time": end_time}
                    await message.reply(embed=build_period_embed(target, period, duration_days), mention_author=False)
                    print(f"[Evaluation] Period started from sheet for {target.display_name} ({duration_days} days)")
            except Exception as e:
                print(f"[Evaluation Period Sheet ERROR] {target}: {e}")

    @commands.Cog.listener()
    async def on_message(self, message):
        if message.author.bot:
            return
            
        guild = message.guild
        if not guild:
            return

        # 最新の設定を取得（キャッシュ更新）
        try:
            if hasattr(self.bot, "fetch_and_cache_evaluation_config"):
                cfg = await self.bot.fetch_and_cache_evaluation_config(guild.id)
            else:
                cfg = self.bot.get_evaluation_config(guild.id)
        except Exception as e:
            print(f"[Evaluation] Failed to get evaluation config: {e}")
            cfg = self.bot.get_evaluation_config(guild.id)

        if not cfg.get("is_enabled", True):
            return

        self_intro_ids = {int(cid) for cid in cfg.get("self_intro_channel_ids", [])}
        if not self_intro_ids:
            return

        # 通常チャンネルおよびスレッド/フォーラムスレッドの親IDも判定
        checked_channel_ids = {message.channel.id}
        if getattr(message.channel, "parent_id", None):
            checked_channel_ids.add(message.channel.parent_id)

        # 自己紹介チャンネルへの投稿か確認
        if not (checked_channel_ids & self_intro_ids):
            return

        print(f"[Evaluation] Self-intro message detected from {message.author.display_name} in channel {message.channel.id}")

        # 評価スレッド作成共通関数を呼び出し
        success, msg = await create_evaluation_thread_for_user(
            self.bot, guild, message.author, message_url=message.jump_url, force=False
        )
        if not success:
            print(f"[Evaluation Auto Error] {msg}")
            try:
                await message.channel.send(
                    f"⚠️ {message.author.mention} 評価シート（スレッド）の自動作成に失敗しました。\n理由: `{msg}`\n※管理者はダッシュボードのフォーラム設定やBotの権限を確認してください。",
                    delete_after=25
                )
            except Exception:
                pass


async def setup(bot):
    await bot.add_cog(Evaluation(bot))
