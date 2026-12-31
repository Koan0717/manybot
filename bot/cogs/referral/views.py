"""招待と評価期間の画面（パネル・登録・承認・評価期間の表示・ランキング）。"""
import re

import discord

from cogs.evaluation.periods import get_period_duration_days
from helpers import get_setting, send_log

from . import life, service, store

COLOR = discord.Color.from_rgb(88, 166, 255)


def _date(d) -> str:
    return f"{d.month}/{d.day}"


def panel_embed(guild_name: str, settings: dict, currency: str = "コイン", counts: dict | None = None) -> discord.Embed:
    flow = (
        "① 招待された人が **登録** で招待してくれた人を選ぶ\n② 招待した人が **届いた招待** から承認する\n③ 招待された人が入界したら成立"
        if settings["mode"] == "approve" else
        "① 招待された人が **登録** で招待してくれた人を選ぶ\n② 招待された人が入界したら成立"
    )
    days = f"男性 +{settings['male_days']}日 ／ 女性 +{settings['female_days']}日"
    if settings["other_days"]:
        days += f" ／ その他 +{settings['other_days']}日"
    embed = discord.Embed(
        title="🤝 招待で評価期間をのばそう",
        description="友だちを招待して入界してもらうと、招待した人の評価期間がのびます。",
        color=COLOR,
    )
    embed.add_field(name="流れ", value=flow, inline=False)
    embed.add_field(name="のびる日数（1人あたり）", value=f"{days}\n合計 **{settings['max_bonus_days']}日** まで", inline=False)
    rules = reward_rules_text(settings, currency)
    if rules:
        embed.add_field(name="🎁 招待した人への報酬", value=rules, inline=False)
    if counts is not None:
        male = int(counts.get("male", 0))
        female = int(counts.get("female", 0))
        other = int(counts.get("other", 0))
        total = int(counts.get("total", male + female + other))
        parts = [f"男性 **{male}人**", f"女性 **{female}人**"] + ([f"その他 **{other}人**"] if other else [])
        embed.add_field(name="招待実績（累計）", value=f"合計 **{total}人**（{' ／ '.join(parts)}）", inline=False)
    embed.add_field(
        name="ボタン",
        value="📝 登録 ・ ↩️ 取り消し（成立前のみ）\n📬 届いた招待 ・ ⏳ 自分の評価期間 ・ 🏆 ランキング",
        inline=False,
    )
    embed.set_footer(text=f"{guild_name} ・ 招待してくれた人の登録は1人1回です")
    return embed


def life_embed(member: discord.abc.User, info: dict, settings: dict) -> discord.Embed:
    """評価期間の残り日数（日付が変わるたびに1日へる）と、招待の状況。"""
    lf = info["life"]
    embed = discord.Embed(title=f"⏳ {member.display_name} さんの評価期間", color=COLOR)
    embed.set_thumbnail(url=member.display_avatar.url)
    if lf is None:
        embed.description = "評価期間はありません（入界すると始まります）。"
    elif lf["finished"]:
        embed.description = f"評価期間は **{_date(lf['end'])}** に終わりました。"
    else:
        head = f"残り **{lf['remaining']}日**" if lf["started"] else f"**{_date(lf['start'])}** から始まります（全 {lf['total']}日）"
        embed.description = (
            f"{head}\n`{life.progress_bar(lf['elapsed'], lf['total'])}`\n"
            f"{_date(lf['start'])} 開始 → {_date(lf['end'])} 終了"
        )
    if lf is not None:
        parts = [f"初期 {lf['initial']}日", f"招待 +{lf['invite']}日"]
        if lf["adjust"]:
            parts.append(f"調整 {lf['adjust']:+d}日")
        embed.add_field(name="日数の内訳", value=" ／ ".join(parts) + f"\n＝ 合計 {lf['total']}日", inline=False)

    c = info["counts"]
    breakdown = "・".join(f"{life.GENDER_LABELS[g]}{c[g]}" for g in ("male", "female", "other"))
    lines = [f"成立 **{info['established']}人**（{breakdown}）"]
    if info["waiting"]:
        lines.append(f"成立待ち {info['waiting']}人")
    lines.append(f"のびた日数 +{info['invite_days']}日（上限 {settings['max_bonus_days']}日）")
    if info.get("reward_total"):
        lines.append(f"もらった報酬 {info['reward_total']:,} {info.get('currency', 'コイン')}")
    embed.add_field(name="招待した人", value="\n".join(lines), inline=False)

    ref = info["invited_by"]
    embed.add_field(
        name="招待してくれた人",
        value=f"<@{ref['inviter_id']}>（{life.STATUS_LABELS.get(ref['status'], ref['status'])}）" if ref else "未登録",
        inline=False,
    )
    return embed


def _ranking_line(rank: int, r: dict) -> str:
    medals = {1: "🥇", 2: "🥈", 3: "🥉"}
    head = medals.get(rank, f"`{rank}位`")
    parts = [f"男{r['male']}", f"女{r['female']}"] + ([f"他{r['other']}"] if r["other"] else [])
    return f"{head} <@{r['inviter_id']}>　**{r['count']}人**　（{'・'.join(parts)}／+{r['days']}日）"


def ranking_embed(rows: list[dict], viewer_id: int | None = None, top: int = 10) -> discord.Embed:
    """成立した人数の多い順。上位 top 人と、見ている人の順位を出す。"""
    embed = discord.Embed(title="🏆 招待ランキング", color=COLOR)
    if not rows:
        embed.description = "まだ成立した招待はありません。"
    else:
        embed.description = "\n".join(_ranking_line(i, r) for i, r in enumerate(rows[:top], 1))
    if viewer_id is not None:
        mine = next(((i, r) for i, r in enumerate(rows, 1) if r["inviter_id"] == viewer_id), None)
        embed.add_field(
            name="あなた",
            value=f"**{mine[0]}位**／{len(rows)}人中　{mine[1]['count']}人成立（+{mine[1]['days']}日）" if mine else "まだランク外（成立 0人）",
            inline=False,
        )
    embed.set_footer(text="成立した人数の順・同じ人数なら先に達成した人が上")
    return embed


def _result_text(result: dict) -> str:
    if result.get("status") == "established":
        return "招待が成立しました！" + (f"（招待した人の評価期間が +{result['bonus_days']}日 のびました）" if result.get("bonus_days") else "")
    if result.get("status") == "pending":
        return "登録しました。招待した人が承認するのを待っています。"
    return "登録しました。入界すると招待が成立します。"


async def _notify(user: discord.abc.User | None, **kwargs):
    if user is None:
        return
    try:
        await user.send(**kwargs)
    except (discord.Forbidden, discord.HTTPException):
        pass


def currency_name(bot, guild_id: int) -> str:
    return get_setting(bot, "CURRENCY_NAME", guild_id) or "コイン"


def reward_label(reward: dict) -> str:
    return f"{reward['key']}人達成" if reward["kind"] == "milestone" else "招待1人ごと"


def reward_rules_text(settings: dict, currency: str) -> str | None:
    """パネルに出す報酬の説明。報酬が OFF・中身が無ければ None。"""
    if not settings.get("reward_enabled"):
        return None
    if settings["reward_mode"] == "milestone":
        if not settings["reward_milestones"]:
            return None
        return "\n".join(f"{m['count']}人達成 → **{m['amount']:,} {currency}**" for m in settings["reward_milestones"])
    if settings["reward_per_person"] <= 0:
        return None
    return f"1人成立ごとに **{settings['reward_per_person']:,} {currency}**"


def reward_log_embed(guild_id: int, invitee_id: int, inviter_id: int, reward: dict, currency: str) -> discord.Embed:
    """ログ「招待報酬」に送る内容。"""
    embed = discord.Embed(title="🎁 招待報酬の付与", color=discord.Color.gold())
    embed.add_field(name="受け取った人", value=f"<@{inviter_id}> ({inviter_id})", inline=False)
    embed.add_field(name="きっかけ", value=f"<@{invitee_id}> ({invitee_id}) の入界で招待が成立", inline=False)
    embed.add_field(name="報酬", value=reward_label(reward), inline=True)
    embed.add_field(name="金額", value=f"{reward['amount']:,} {currency}", inline=True)
    embed.add_field(name="成立人数", value=f"{reward['count']}人", inline=True)
    if reward.get("balance") is not None:
        embed.add_field(name="付与後の残高", value=f"{reward['balance']:,} {currency}", inline=True)
    return embed


LOG_EVENTS = {
    "register": ("📝 招待の登録", discord.Color.blurple()),
    "approve": ("✅ 招待の承認", discord.Color.green()),
    "decline": ("🚫 招待のお断り", discord.Color.dark_grey()),
    "cancel": ("↩️ 登録の取り消し（本人）", discord.Color.orange()),
    "established": ("🤝 招待の成立", discord.Color.gold()),
    "admin_cancel": ("🗑️ 招待の取り消し（運営）", discord.Color.red()),
}


def _when(dt) -> str:
    return discord.utils.format_dt(dt, "f") if dt else "不明"


def referral_log_embed(event: str, invitee_id: int, inviter_id: int, invitee=None, **info) -> discord.Embed:
    """ログ「招待の記録」に送る内容。誰が誰の招待になったかと、その時の状態。

    info: status（この後の状態）、mode（approve/select）、entered（入界済みか）、gender、bonus_days、
          reverted_days、by（操作した人の説明）
    """
    title, color = LOG_EVENTS[event]
    embed = discord.Embed(title=title, color=color, timestamp=discord.utils.utcnow())
    embed.add_field(name="招待された人", value=f"<@{invitee_id}> ({invitee_id})", inline=True)
    embed.add_field(name="招待した人", value=f"<@{inviter_id}> ({inviter_id})", inline=True)
    if "mode" in info:
        embed.add_field(name="登録のしかた", value="本人が選んで招待した人が承認" if info["mode"] == "approve" else "本人が選ぶだけ", inline=False)
    if "status" in info:
        label = "取り消す前の状態" if event in ("cancel", "admin_cancel") else "状態"
        embed.add_field(name=label, value=life.STATUS_LABELS.get(info["status"], info["status"]), inline=True)
    if "entered" in info:
        embed.add_field(name="入界", value="入界済み" if info["entered"] else "まだ", inline=True)
    if invitee is not None and event == "register":
        embed.add_field(name="アカウント作成日", value=_when(getattr(invitee, "created_at", None)), inline=True)
        embed.add_field(name="サーバー参加日", value=_when(getattr(invitee, "joined_at", None)), inline=True)
    if "gender" in info:
        embed.add_field(name="性別", value=life.GENDER_LABELS.get(info["gender"], "その他"), inline=True)
    if "bonus_days" in info:
        embed.add_field(name="のびた評価期間", value=f"+{info['bonus_days']}日" if info["bonus_days"] else "なし", inline=True)
    if "reverted_days" in info:
        embed.add_field(name="戻した評価期間", value=f"-{info['reverted_days']}日" if info["reverted_days"] else "なし", inline=True)
    if info.get("by"):
        embed.add_field(name="操作", value=info["by"], inline=False)
    return embed


async def log_event(bot, guild: discord.Guild, event: str, invitee_id: int, inviter_id: int, invitee=None, **info):
    try:
        await send_log(bot, guild, "referral", referral_log_embed(event, invitee_id, inviter_id, invitee, **info))
    except Exception as e:  # noqa: BLE001  ログに失敗しても本来の処理は止めない
        print(f"[Referral] Failed to send log: {e}")


async def log_admin_cancel(bot, guild: discord.Guild, request: str):
    """ダッシュボードで運営が取り消した記録を残す。request: referral_admin_cancel:<招待された人>:<招待した人>:<状態>:<戻した日数>"""
    invitee_id, inviter_id, status, reverted = request.split(":", 1)[1].split(":")
    await log_event(bot, guild, "admin_cancel", int(invitee_id), int(inviter_id), status=status,
                    reverted_days=int(reverted), by="ダッシュボードから取り消し")


async def notify_established(bot, guild: discord.Guild, invitee_id: int, done: dict, dm: bool = True):
    """成立を招待した人に知らせ（dm=False なら知らせない）、成立と払った報酬をログに残す。"""
    await log_event(bot, guild, "established", invitee_id, done["inviter_id"], gender=done.get("gender"), bonus_days=done.get("bonus_days", 0))
    currency = currency_name(bot, guild.id)
    rewards = done.get("rewards") or []
    for reward in rewards:
        await send_log(bot, guild, "referral_reward", reward_log_embed(guild.id, invitee_id, done["inviter_id"], reward, currency))
    if not dm:
        return
    extra = f"評価期間が **+{done['bonus_days']}日** のびました。" if done["bonus_days"] else "（評価期間の延長はありません）"
    extra += "".join(f"\n🎁 {reward_label(r)}の報酬 **{r['amount']:,} {currency}** を受け取りました。" for r in rewards)
    await _notify(guild.get_member(done["inviter_id"]), content=f"🤝 {guild.name}: <@{invitee_id}> さんの招待が成立しました。{extra}")


class DecisionButton(discord.ui.DynamicItem[discord.ui.Button], template=r"referral:(?P<act>ok|ng):(?P<invitee>\d+)(?::(?P<guild>\d+))?"):
    """招待した人が承認・お断りするボタン。対象を custom_id に持つので再起動後も押せる（DM でも押せる）。"""

    def __init__(self, act: str, invitee_id: int, guild_id: int | None = None):
        super().__init__(discord.ui.Button(
            label="承認" if act == "ok" else "心当たりがない",
            style=discord.ButtonStyle.success if act == "ok" else discord.ButtonStyle.secondary,
            custom_id=f"referral:{act}:{invitee_id}" + (f":{guild_id}" if guild_id else ""),
        ))
        self.act, self.invitee_id, self.guild_id = act, invitee_id, guild_id

    @classmethod
    async def from_custom_id(cls, interaction, item, match: re.Match):
        return cls(match["act"], int(match["invitee"]), int(match["guild"]) if match["guild"] else None)

    async def callback(self, interaction: discord.Interaction):
        guild = interaction.guild or (interaction.client.get_guild(self.guild_id) if self.guild_id else None)
        if guild is None:
            return await interaction.response.send_message("サーバーが見つかりません。", ephemeral=True)
        if self.act == "ok":
            result = await service.approve(interaction.client, guild, interaction.user.id, self.invitee_id)
            if result.get("error"):
                return await interaction.response.send_message(result["error"], ephemeral=True)
            await log_event(interaction.client, guild, "approve", self.invitee_id, interaction.user.id, status="approved",
                            entered=result["status"] == "established", by=f"<@{interaction.user.id}> が承認" + ("（DM）" if interaction.guild is None else ""))
            text = f"<@{self.invitee_id}> さんの招待を承認しました。" + (
                f"招待が成立し、評価期間が +{result.get('bonus_days', 0)}日 のびました。" if result["status"] == "established" else "入界すると成立します。"
            )
            if result["status"] == "established":
                currency = currency_name(interaction.client, guild.id)
                text += "".join(f"\n🎁 {reward_label(r)}の報酬 **{r['amount']:,} {currency}** を受け取りました。" for r in result["done"]["rewards"])
                await notify_established(interaction.client, guild, self.invitee_id, result["done"], dm=False)
            await _notify(guild.get_member(self.invitee_id), content=f"🤝 {guild.name}: 招待した人が登録を承認しました。")
        else:
            if not await service.decline(guild.id, interaction.user.id, self.invitee_id):
                return await interaction.response.send_message("この招待は取り消されたか、もう承認済みです。", ephemeral=True)
            await log_event(interaction.client, guild, "decline", self.invitee_id, interaction.user.id,
                            by=f"<@{interaction.user.id}> が「心当たりがない」と回答" + ("（DM）" if interaction.guild is None else ""))
            text = f"<@{self.invitee_id}> さんの登録をお断りしました。"
            await _notify(guild.get_member(self.invitee_id), content=f"🤝 {guild.name}: 招待した人として登録した相手が「心当たりがない」と答えました。もう一度登録し直せます。")
        await interaction.response.send_message(text, ephemeral=True)


def decision_view(invitee_id: int, guild_id: int | None = None) -> discord.ui.View:
    view = discord.ui.View(timeout=None)
    view.add_item(DecisionButton("ok", invitee_id, guild_id))
    view.add_item(DecisionButton("ng", invitee_id, guild_id))
    return view


class InviterSelectView(discord.ui.View):
    """招待してくれた人を選ぶ（押した本人にだけ見える）。"""

    def __init__(self):
        super().__init__(timeout=180)

    @discord.ui.select(cls=discord.ui.UserSelect, placeholder="招待してくれた人を選んでください")
    async def choose(self, interaction: discord.Interaction, select: discord.ui.UserSelect):
        guild = interaction.guild
        picked = select.values[0]
        inviter = guild.get_member(picked.id) if isinstance(picked, discord.User) else picked
        result = await service.register(interaction.client, guild, interaction.user, inviter)
        if result.get("error"):
            return await interaction.response.edit_message(content=result["error"], view=None)
        await interaction.response.edit_message(content=f"{inviter.mention} さんを登録しました。\n{_result_text(result)}", view=None)
        await log_event(interaction.client, guild, "register", interaction.user.id, inviter.id, interaction.user,
                        mode="approve" if result["status"] == "pending" else "select",
                        status="approved" if result["status"] == "established" else result["status"],
                        entered=service.has_entered(interaction.client, interaction.user))
        if result["status"] == "pending":
            embed = discord.Embed(
                title="📬 招待の確認",
                description=f"{guild.name} で {interaction.user.mention}（{interaction.user.display_name}）さんが、あなたを「招待してくれた人」に選びました。",
                color=COLOR,
            )
            await _notify(inviter, embed=embed, view=decision_view(interaction.user.id, guild.id))
        elif result["status"] == "established":
            await notify_established(interaction.client, guild, interaction.user.id, result["done"])


class ReferralPanelView(discord.ui.View):
    """チャンネルに出しておくパネル。再起動後も押せるよう custom_id は固定。"""

    def __init__(self):
        super().__init__(timeout=None)

    async def _settings(self, interaction: discord.Interaction):
        if interaction.guild is None:
            return None
        settings = await store.load_settings(interaction.guild.id)
        if not settings["enabled"]:
            await interaction.response.send_message("招待の機能は現在止まっています。", ephemeral=True)
            return None
        return settings

    @discord.ui.button(label="登録", emoji="📝", style=discord.ButtonStyle.primary, custom_id="referral:panel:register", row=0)
    async def register(self, interaction: discord.Interaction, button: discord.ui.Button):
        if not await self._settings(interaction):
            return
        ref = await store.get_referral(interaction.guild.id, interaction.user.id)
        if ref:
            return await interaction.response.send_message(
                f"招待してくれた人は <@{ref['inviter_id']}> さんで登録済みです（{life.STATUS_LABELS.get(ref['status'])}）。", ephemeral=True
            )
        await interaction.response.send_message("招待してくれた人を選んでください（1回だけ登録できます）。", view=InviterSelectView(), ephemeral=True)

    @discord.ui.button(label="取り消し", emoji="↩️", style=discord.ButtonStyle.secondary, custom_id="referral:panel:cancel", row=0)
    async def cancel(self, interaction: discord.Interaction, button: discord.ui.Button):
        if not await self._settings(interaction):
            return
        result = await service.cancel(interaction.guild.id, interaction.user.id)
        if result.get("error"):
            return await interaction.response.send_message(result["error"], ephemeral=True)
        await interaction.response.send_message(f"<@{result['inviter_id']}> さんの登録を取り消しました。もう一度登録できます。", ephemeral=True)
        await log_event(interaction.client, interaction.guild, "cancel", interaction.user.id, result["inviter_id"], status=result["status"])

    @discord.ui.button(label="届いた招待", emoji="📬", style=discord.ButtonStyle.secondary, custom_id="referral:panel:inbox", row=0)
    async def inbox(self, interaction: discord.Interaction, button: discord.ui.Button):
        if not await self._settings(interaction):
            return
        rows = await store.list_by_inviter(interaction.guild.id, interaction.user.id)
        pending = [r for r in rows if r["status"] == "pending"][:10]
        others = [r for r in rows if r["status"] != "pending"]
        lines = [f"<@{r['invitee_id']}> … {life.STATUS_LABELS.get(r['status'])}" for r in others[-15:]]
        embed = discord.Embed(title="📬 あなたを選んだ人", color=COLOR, description="\n".join(lines) or "承認待ち以外はありません。")
        if not pending:
            return await interaction.response.send_message(embed=embed, ephemeral=True)
        view = discord.ui.View(timeout=None)
        for i, r in enumerate(pending):
            member = interaction.guild.get_member(r["invitee_id"])
            name = member.display_name if member else str(r["invitee_id"])
            ok, ng = DecisionButton("ok", r["invitee_id"]), DecisionButton("ng", r["invitee_id"])
            ok.item.label = f"{name[:30]} を承認"
            ok.item.row = ng.item.row = i // 2
            view.add_item(ok)
            view.add_item(ng)
        embed.add_field(name="承認待ち", value="\n".join(f"<@{r['invitee_id']}>" for r in pending), inline=False)
        await interaction.response.send_message(embed=embed, view=view, ephemeral=True)

    @discord.ui.button(label="自分の評価期間", emoji="⏳", style=discord.ButtonStyle.success, custom_id="referral:panel:life", row=1)
    async def life(self, interaction: discord.Interaction, button: discord.ui.Button):
        settings = await self._settings(interaction)
        if not settings:
            return
        initial = get_period_duration_days(interaction.client.get_evaluation_config(interaction.guild.id))
        info = await service.life_info(interaction.client, interaction.guild.id, interaction.user.id, initial)
        info["currency"] = currency_name(interaction.client, interaction.guild.id)
        await interaction.response.send_message(embed=life_embed(interaction.user, info, settings), ephemeral=True)

    @discord.ui.button(label="ランキング", emoji="🏆", style=discord.ButtonStyle.secondary, custom_id="referral:panel:ranking", row=1)
    async def ranking(self, interaction: discord.Interaction, button: discord.ui.Button):
        if not await self._settings(interaction):
            return
        await interaction.response.send_message(embed=ranking_embed(await store.ranking(interaction.guild.id), interaction.user.id), ephemeral=True)


async def post_referral_panel(guild: discord.Guild, channel, bot=None):
    settings = await store.load_settings(guild.id)
    currency = currency_name(bot, guild.id) if bot else "コイン"
    counts = await store.count_by_gender(guild.id)
    await channel.send(embed=panel_embed(guild.name, settings, currency, counts=counts), view=ReferralPanelView())
