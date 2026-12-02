"""評価シート（スレッド）の作成と、評価員向けのシート選択。"""
import discord
import datetime
import database
from helpers import JST, format_evaluation_datetime

from .periods import build_period_embed, get_period_duration_days, make_period_start_view


class EvaluatorSheetSelect(discord.ui.Select):
    def __init__(self, target_user, data):
        self.target_user = target_user
        self.data = data
        options = [
            discord.SelectOption(label=f"評価ID: {d['eval_id']} ({d['evaluator_name']})", value=str(d['eval_id']))
            for d in data
        ]
        super().__init__(placeholder="詳細を見る評価を選択してください...", options=options)

    async def callback(self, interaction: discord.Interaction):
        eval_id = int(self.values[0])
        eval_info = next(d for d in self.data if d["eval_id"] == eval_id)
        
        embed = discord.Embed(
            title=f"📋 評価詳細 (ID: {eval_id})",
            color=discord.Color.blue()
        )
        embed.add_field(name="対象者", value=self.target_user.mention, inline=True)
        embed.add_field(name="評価員", value=eval_info["evaluator_name"], inline=True)
        embed.add_field(name="評価時間", value=format_evaluation_datetime(eval_info["created_at"]), inline=False)
        embed.add_field(name="点数", value=f"**{eval_info['score']}点**", inline=True)
        embed.add_field(name="スタンプ数", value=f"{eval_info['stamp_count']}個", inline=True)
        embed.add_field(name="コメント", value=eval_info["comment"] or "コメントなし", inline=False)
        
        await interaction.response.send_message(embed=embed, ephemeral=True)


class EvaluatorSheetSelectView(discord.ui.View):
    def __init__(self, target_user, data):
        super().__init__(timeout=180)
        self.add_item(EvaluatorSheetSelect(target_user, data))


async def create_evaluation_thread_for_user(bot, guild: discord.Guild, user: discord.Member, message_url: str = None, force: bool = False) -> tuple[bool, str]:
    """
    指定ユーザーの評価シートスレッドを作成する共通関数。
    (成功フラグ, メッセージ/エラー理由) を返す。
    """
    try:
        if hasattr(bot, "fetch_and_cache_evaluation_config"):
            cfg = await bot.fetch_and_cache_evaluation_config(guild.id)
        else:
            cfg = bot.get_evaluation_config(guild.id)
    except Exception as e:
        cfg = bot.get_evaluation_config(guild.id)

    if not cfg.get("is_enabled", True) and not force:
        return False, "評価機能が無効化されています。"

    forum_ids = [int(fid) for fid in cfg.get("forum_channel_ids", [])]
    if not forum_ids:
        return False, "評価フォーラムチャンネルが設定されていません。ダッシュボードの「評価関連設定」でフォーラムを指定してください。"

    # アクティブスレッドを取得
    try:
        active_threads = await guild.active_threads()
    except Exception as e:
        print(f"[ERROR] Failed to fetch active threads: {e}")
        active_threads = list(guild.threads)

    duration_days = get_period_duration_days(cfg)
    button_mode = cfg.get("period_button_enabled", False)
    auto_generate_period = cfg.get("auto_generate_period", True) and not button_mode

    period = None
    if button_mode:
        # 開始は本人のボタン押下で行う。すでに期間があればそれを表示する
        period = await database.get_evaluation_period(guild.id, user.id)
    elif auto_generate_period:
        # 評価期間の取得または自動生成
        period = await database.get_evaluation_period(guild.id, user.id)
        if not period:
            now = datetime.datetime.now(JST)
            if now.hour == 23:
                start_time = (now + datetime.timedelta(days=1)).replace(hour=0, minute=0, second=0, microsecond=0)
            else:
                start_time = now
            end_time = start_time + datetime.timedelta(days=duration_days)
            try:
                await database.add_evaluation_period(guild.id, user.id, start_time, end_time)
                period = await database.get_evaluation_period(guild.id, user.id)
                print(f"[Evaluation] Auto-started evaluation period for {user.display_name}: {start_time} to {end_time} ({duration_days} days)")
            except Exception as pe:
                print(f"[Evaluation Error] Failed to auto-create evaluation period: {pe}")
            
            if not period:
                period = {"start_time": start_time, "end_time": end_time}

    content_lines = [
        f"**対象者:** {user.mention}",
    ]
    if period:
        start_str = format_evaluation_datetime(period.get('start_time'))
        end_str = format_evaluation_datetime(period.get('end_time'))
        content_lines.append(f"**評価期間:** {start_str} ～ {end_str}")

    if message_url:
        content_lines.append(f"\n**自己紹介へのリンク:**\n{message_url}")

    content_thread = "\n".join(content_lines)
    thread_name = f"{user.display_name}_{user.name}"

    created_any = False
    target_suffix = f"_{user.name.lower()}"
    user_id_str = str(user.id)

    last_error = None
    for forum_id in forum_ids:
        forum_channel = bot.get_channel(forum_id)
        if forum_channel is None:
            try:
                forum_channel = await bot.fetch_channel(forum_id)
            except Exception as e:
                last_error = f"フォーラムチャンネル(ID: {forum_id})を取得できません: {e}"
                continue

        if not isinstance(forum_channel, discord.ForumChannel):
            last_error = f"指定チャンネル(ID: {forum_id})はフォーラムチャンネルではありません。"
            continue

        # 重複チェック（手動強制作成時はスキップ）
        if not force:
            duplicate = any(
                thread.parent_id == forum_id and (
                    thread.name.lower().endswith(target_suffix) or user_id_str in thread.name
                )
                for thread in active_threads
            )
            if duplicate:
                print(f"[Evaluation Thread] Already exists for {user.display_name} in forum {forum_id}, skipping.")
                return True, f"{user.display_name} のアクティブな評価スレッドが既に存在します。"

        thread_kwargs = {
            "name": thread_name,
            "content": content_thread,
            "reason": f"Created evaluation thread for {user.display_name}"
        }
        if button_mode and not period:
            thread_kwargs["embed"] = build_period_embed(user, None, duration_days)
            thread_kwargs["view"] = make_period_start_view(user.id)
        if hasattr(forum_channel, "available_tags") and forum_channel.available_tags:
            pref_tag = next((t for t in forum_channel.available_tags if any(k in t.name for k in ["評価", "審査", "進行", "対象", "新規"])), None)
            if pref_tag:
                thread_kwargs["applied_tags"] = [pref_tag]
            else:
                thread_kwargs["applied_tags"] = [forum_channel.available_tags[0]]

        try:
            created_thread = await forum_channel.create_thread(**thread_kwargs)
            print(f"[Evaluation Thread] Successfully created for {user.display_name} in forum {forum_id} (ID: {getattr(created_thread, 'id', 'N/A')})")
            created_any = True
        except Exception as e:
            if "applied_tags" in thread_kwargs:
                try:
                    thread_kwargs.pop("applied_tags", None)
                    created_thread = await forum_channel.create_thread(**thread_kwargs)
                    print(f"[Evaluation Thread] Successfully created (fallback) for {user.display_name} in forum {forum_id}")
                    created_any = True
                    continue
                except Exception as re_e:
                    e = re_e
            last_error = f"フォーラムスレッド作成に失敗しました: {e}"

    if created_any:
        return True, f"✅ {user.mention} の評価シートスレッドを作成しました。"
    return False, last_error or "スレッドを作成できませんでした。"
