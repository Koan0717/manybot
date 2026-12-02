"""卓を開くまでの画面（パネル・賭け金・AI の強さ・ロビー・招待）。"""
import time
import discord
import database
import poker_engine as pe
from helpers import (
    get_setting,
    create_game_stats_embed,
    AI_BET_MIN_LEVEL,
    ai_bet_max,
    ai_bet_over_max_message,
)

from . import common
from .common import AI_MAX_LEVEL, AI_UID, COLOR, LEVEL_NAMES, LOBBY_LIMIT_SEC, PREFIX, _currency, _reply, games, lobbies, table_config
from .table import PokerGame, after_action


class BetModal(discord.ui.Modal):
    bet_input = discord.ui.TextInput(label="持ち込む金額（そのままチップになります）", placeholder="例: 1000", max_length=12, required=True)

    def __init__(self, level: int, max_bet: int):
        super().__init__(title="ポーカー：持ち込む金額（チップ＝通貨）")
        self.level = level
        if max_bet:
            self.bet_input.label = f"持ち込む金額（上限 {max_bet:,}・そのままチップに）"

    async def on_submit(self, interaction: discord.Interaction):
        try:
            bet = int(str(self.bet_input.value).replace(",", "").strip())
        except ValueError:
            return await interaction.response.send_message("数字を入力してください。", ephemeral=True)
        if bet <= 0:
            return await interaction.response.send_message("1以上の金額を入力してください。", ephemeral=True)
        await start_ai_game(interaction, self.level, bet)


class DifficultyView(discord.ui.View):
    def __init__(self, user_id: int):
        super().__init__(timeout=120)
        self.user_id = user_id
        for lv in range(1, AI_MAX_LEVEL + 1):
            style = discord.ButtonStyle.secondary if lv <= 2 else discord.ButtonStyle.primary if lv <= 3 else discord.ButtonStyle.danger
            b = discord.ui.Button(label=f"レベル{lv}（{LEVEL_NAMES[lv]}）", style=style, row=0 if lv <= 3 else 1)
            b.callback = self._make(lv)
            self.add_item(b)

    def _make(self, level):
        async def cb(interaction: discord.Interaction):
            if interaction.user.id != self.user_id:
                return await interaction.response.send_message("あなた専用の選択ではありません。", ephemeral=True)
            guild_id = interaction.guild.id if interaction.guild else None
            cfg = table_config(guild_id)
            if level >= AI_BET_MIN_LEVEL and cfg["bet_enabled"]:
                max_bet = ai_bet_max(interaction.client, PREFIX, guild_id, level)
                await interaction.response.send_modal(BetModal(level, max_bet))
            else:
                await interaction.response.defer(ephemeral=True)
                await start_ai_game(interaction, level, 0)
        return cb


async def start_ai_game(interaction: discord.Interaction, level: int, bet: int):
    guild_id = interaction.guild.id if interaction.guild else None
    user = interaction.user
    if level < AI_BET_MIN_LEVEL:
        bet = 0
    if ("dm", user.id) in games:
        return await _reply(interaction, "DMでポーカーのAI対戦がすでに進行中です。先に終わらせてください。")
    over = ai_bet_over_max_message(interaction.client, PREFIX, guild_id, level, bet)
    if over:
        return await _reply(interaction, over)
    cfg = table_config(guild_id)
    if bet and bet < cfg["bb"]:
        return await _reply(interaction, f"持ち込む金額はビッグブラインド（{cfg['bb']:,}）以上にしてください。")
    if bet > 0 and guild_id:
        if not await database.remove_balance(guild_id, user.id, bet):
            bal = await database.get_balance(guild_id, user.id)
            return await _reply(interaction, f"残高不足です。現在の残高: {bal:,} {_currency(guild_id)}")
    try:
        dm = await user.create_dm()
    except discord.HTTPException:
        if bet > 0 and guild_id:
            await database.add_balance(guild_id, user.id, bet)
        return await _reply(interaction, "DMを送れませんでした。BotからのDMを許可してください。")
    start = bet or cfg["start_chips"]  # 賭けるときは持ち込んだ額がそのままチップ（AI も同じ額）
    players = [
        pe.Player(user.id, getattr(user, "display_name", user.name), start),
        pe.Player(AI_UID, "AI", start, is_ai=True, ai_level=level),
    ]
    game = PokerGame("ai", guild_id, dm, players, cfg, buyin=bet, host_id=user.id, ai_level=level)
    games[game.key()] = game
    hands = f"{cfg['ai_max_hands']}ハンド終了時にチップが多い方の勝ち（どちらかのチップがなくなったらその時点で終了）" if cfg["ai_max_hands"] else "どちらかのチップがなくなるまで"
    cur = _currency(guild_id)
    bet_text = (f"\n💰 チップ＝{cur}：持ち込んだ {bet:,} {cur} がそのままチップです。終了時（または席を立ったとき）に残ったチップを {cur} で受け取ります。"
                if bet else "\n（賭けなし：チップは通貨に影響しません）")
    await _reply(interaction, f"✅ ポーカーのAI対戦（レベル{level}: {LEVEL_NAMES[level]}）を始めます！DMを確認してください。")
    try:
        await dm.send(f"🃏 **ポーカー AI対戦**（レベル{level}: {LEVEL_NAMES[level]}）\n"
                      f"お互いチップ {start:,} から、{hands}。{bet_text}")
    except discord.HTTPException:
        games.pop(game.key(), None)
        if bet > 0 and guild_id:
            await database.add_balance(guild_id, user.id, bet)
        return await _reply(interaction, "DMを送れませんでした。BotからのDMを許可してください。")
    async with game.lock:
        game.table.start_hand()
        await after_action(game)  # ブラインドだけで全員オールインならそのまま決着する


class Lobby:
    def __init__(self, guild_id, channel, host_id, buyin, cfg):
        self.guild_id = guild_id
        self.channel = channel
        self.host_id = host_id
        self.buyin = buyin
        self.cfg = cfg
        self.players = [host_id]
        self.invited = set()
        self.message = None
        self.created = time.time()
        self.closed = False

    def key(self):
        return (self.guild_id, self.channel.id)


def lobby_embed(lb: Lobby) -> discord.Embed:
    cfg = lb.cfg
    cur = _currency(lb.guild_id)
    e = discord.Embed(title="🃏 ポーカー参加者募集", color=COLOR)
    e.description = (f"<@{lb.host_id}> がポーカーの卓を開きました！「✋ 参加する」で参加できます。\n"
                     f"（自分を含めて最大 {cfg['max_players']} 人。<t:{int(lb.created + LOBBY_LIMIT_SEC)}:R> に締め切り）")
    e.add_field(name=f"参加者（{len(lb.players)}/{cfg['max_players']}）", value="\n".join(f"・<@{u}>" + (" 👑" if u == lb.host_id else "") for u in lb.players), inline=False)
    rules = f"チップ {lb.buyin or cfg['start_chips']:,} から ／ ブラインド {cfg['sb']:,}/{cfg['bb']:,}"
    if cfg["blind_up"]:
        rules += f"（{cfg['blind_up']}ハンドごとに2倍）"
    if cfg["pvp_max_hands"]:
        rules += f" ／ {cfg['pvp_max_hands']}ハンドで終了"
    rules += f" ／ 持ち時間 {cfg['turn_sec']}秒"
    e.add_field(name="ルール", value=rules, inline=False)
    if lb.buyin:
        e.add_field(name="💰 参加費（チップ＝通貨）", value=f"**{lb.buyin:,} {cur}**（開始時に払い、そのままチップになります。終了時・退席時に残ったチップを {cur} で受け取ります）", inline=False)
    else:
        e.add_field(name="賭けなし", value="チップは通貨に影響しません", inline=False)
    return e


class LobbyView(discord.ui.View):
    def __init__(self, lb: Lobby):
        super().__init__(timeout=None)
        self.lb = lb

    async def _update(self, interaction: discord.Interaction):
        await interaction.response.edit_message(embed=lobby_embed(self.lb), view=self)

    @discord.ui.button(label="✋ 参加する", style=discord.ButtonStyle.success, row=0)
    async def join(self, interaction: discord.Interaction, button: discord.ui.Button):
        lb = self.lb
        if lb.closed:
            return await interaction.response.send_message("この募集は終わっています。", ephemeral=True)
        uid = interaction.user.id
        if uid in lb.players:
            return await interaction.response.send_message("すでに参加しています。", ephemeral=True)
        if len(lb.players) >= lb.cfg["max_players"]:
            return await interaction.response.send_message("満員です。", ephemeral=True)
        if lb.buyin and await database.get_balance(lb.guild_id, uid) < lb.buyin:
            return await interaction.response.send_message(f"参加費 {lb.buyin:,} {_currency(lb.guild_id)} に残高が足りません。", ephemeral=True)
        lb.players.append(uid)
        await self._update(interaction)

    @discord.ui.button(label="🚪 抜ける", style=discord.ButtonStyle.secondary, row=0)
    async def leave(self, interaction: discord.Interaction, button: discord.ui.Button):
        lb = self.lb
        uid = interaction.user.id
        if uid == lb.host_id:
            return await interaction.response.send_message("募集した人は抜けられません。やめるときは「✖ 解散」を押してください。", ephemeral=True)
        if uid not in lb.players:
            return await interaction.response.send_message("参加していません。", ephemeral=True)
        lb.players.remove(uid)
        await self._update(interaction)

    @discord.ui.button(label="📨 招待する", style=discord.ButtonStyle.primary, row=1)
    async def invite(self, interaction: discord.Interaction, button: discord.ui.Button):
        if interaction.user.id != self.lb.host_id:
            return await interaction.response.send_message("募集した人だけが招待できます。", ephemeral=True)
        await interaction.response.send_message("招待する人を選んでください（複数可）。", view=InviteSelectView(self.lb), ephemeral=True)

    @discord.ui.button(label="🔊 VCの人を呼ぶ", style=discord.ButtonStyle.primary, row=1)
    async def call_vc(self, interaction: discord.Interaction, button: discord.ui.Button):
        lb = self.lb
        if interaction.user.id != lb.host_id:
            return await interaction.response.send_message("募集した人だけが呼べます。", ephemeral=True)
        member = interaction.guild.get_member(lb.host_id) if interaction.guild else None
        vc = member.voice.channel if member and member.voice else None
        if not vc:
            return await interaction.response.send_message("あなたは今VCに入っていません。", ephemeral=True)
        targets = [m for m in vc.members if not m.bot and m.id not in lb.players]
        if not targets:
            return await interaction.response.send_message("VCにいる人はみんな参加済みです。", ephemeral=True)
        await interaction.response.send_message(f"🔊 {vc.mention} の {len(targets)} 人に声をかけました。", ephemeral=True)
        await lb.channel.send(" ".join(m.mention for m in targets) + f"\n🃏 <@{lb.host_id}> がポーカーに誘っています！上の募集の「✋ 参加する」から参加できます。",
                              allowed_mentions=discord.AllowedMentions(users=True))

    @discord.ui.button(label="▶ 開始", style=discord.ButtonStyle.success, row=2)
    async def start(self, interaction: discord.Interaction, button: discord.ui.Button):
        lb = self.lb
        if interaction.user.id != lb.host_id:
            return await interaction.response.send_message("募集した人だけが開始できます。", ephemeral=True)
        if len(lb.players) < 2:
            return await interaction.response.send_message("2人以上集まったら開始できます。", ephemeral=True)
        if lb.key() in games:
            return await interaction.response.send_message("このチャンネルではすでにポーカーの卓が進行中です。", ephemeral=True)
        lb.closed = True
        lobbies.pop(lb.key(), None)
        self.stop()
        await interaction.response.edit_message(content="✅ 開始しました！", embed=lobby_embed(lb), view=None)
        await start_pvp_game(lb)

    @discord.ui.button(label="✖ 解散", style=discord.ButtonStyle.danger, row=2)
    async def disband(self, interaction: discord.Interaction, button: discord.ui.Button):
        lb = self.lb
        if interaction.user.id != lb.host_id:
            return await interaction.response.send_message("募集した人だけが解散できます。", ephemeral=True)
        lb.closed = True
        lobbies.pop(lb.key(), None)
        self.stop()
        await interaction.response.edit_message(content="✖ 募集を解散しました。", embed=None, view=None)


class InviteSelectView(discord.ui.View):
    def __init__(self, lb: Lobby):
        super().__init__(timeout=120)
        self.lb = lb

    @discord.ui.select(cls=discord.ui.UserSelect, placeholder="招待する人を選ぶ…", min_values=1, max_values=9)
    async def pick(self, interaction: discord.Interaction, select: discord.ui.UserSelect):
        lb = self.lb
        targets = [u for u in select.values if not u.bot and u.id not in lb.players]
        if not targets:
            return await interaction.response.edit_message(content="招待できる人がいません（Botや参加済みの人は招待できません）。", view=None)
        lb.invited.update(u.id for u in targets)
        await interaction.response.edit_message(content=f"📨 {len(targets)} 人を招待しました。", view=None)
        jump = lb.message.jump_url if lb.message else lb.channel.mention
        await lb.channel.send(" ".join(u.mention for u in targets) + f"\n📨 <@{lb.host_id}> からポーカーの招待です！ {jump} の「✋ 参加する」から参加できます。",
                              allowed_mentions=discord.AllowedMentions(users=True))
        for u in targets:
            try:
                await u.send(f"📨 **{interaction.guild.name}** で <@{lb.host_id}> からポーカーに招待されました！\n{jump} の「✋ 参加する」から参加できます。")
            except Exception:
                pass


class LobbyBuyinModal(discord.ui.Modal):
    buyin_input = discord.ui.TextInput(label="参加費（全員同じ額・そのままチップに）", placeholder="空欄・0 で賭けなし", max_length=12, required=False)

    def __init__(self, max_buyin: int):
        super().__init__(title="ポーカー：参加費を決める")
        self.max_buyin = max_buyin
        if max_buyin:
            self.buyin_input.label = f"参加費（上限 {max_buyin:,}・空欄で賭けなし）"

    async def on_submit(self, interaction: discord.Interaction):
        raw = (self.buyin_input.value or "").replace(",", "").strip()
        try:
            buyin = int(raw) if raw else 0
        except ValueError:
            return await interaction.response.send_message("数字を入力してください。", ephemeral=True)
        if buyin < 0:
            return await interaction.response.send_message("0以上の金額を入力してください。", ephemeral=True)
        if self.max_buyin and buyin > self.max_buyin:
            return await interaction.response.send_message(f"参加費の上限は {self.max_buyin:,} です。", ephemeral=True)
        bb = table_config(interaction.guild.id)["bb"]
        if buyin and buyin < bb:
            return await interaction.response.send_message(f"参加費はビッグブラインド（{bb:,}）以上にしてください。", ephemeral=True)
        await open_lobby(interaction, buyin)


def _pick_channel(interaction: discord.Interaction):
    """通話中ならその通話のチャット → プレイ進行チャンネル → 今のチャンネル"""
    guild = interaction.guild
    member = guild.get_member(interaction.user.id) if guild else None
    if member and member.voice and member.voice.channel:
        return member.voice.channel
    raw = get_setting(interaction.client, f"{PREFIX}_GAME_CHANNEL", guild.id)
    if raw:
        try:
            ch = guild.get_channel(int(raw))
            if ch:
                return ch
        except (TypeError, ValueError):
            pass
    return interaction.channel


async def open_lobby(interaction: discord.Interaction, buyin: int):
    guild = interaction.guild
    cfg = table_config(guild.id)
    if buyin and await database.get_balance(guild.id, interaction.user.id) < buyin:
        return await _reply(interaction, "残高が足りません。")
    channel = _pick_channel(interaction)
    key = (guild.id, channel.id)
    if key in games:
        return await _reply(interaction, f"{channel.mention} ではすでにポーカーの卓が進行中です。")
    if key in lobbies and not lobbies[key].closed:
        return await _reply(interaction, f"{channel.mention} ではすでに参加者を募集中です。")
    lb = Lobby(guild.id, channel, interaction.user.id, buyin, cfg)
    lobbies[key] = lb
    await _reply(interaction, f"✅ {channel.mention} で参加者の募集を始めました！")
    content = None
    if isinstance(channel, (discord.VoiceChannel, discord.StageChannel)):
        others = [m for m in channel.members if not m.bot and m.id != interaction.user.id]
        if others:
            content = " ".join(m.mention for m in others) + "\n🔊 この通話でポーカーを始めます！"
    try:
        lb.message = await channel.send(content=content, embed=lobby_embed(lb), view=LobbyView(lb),
                                        allowed_mentions=discord.AllowedMentions(users=True))
    except Exception as e:
        lobbies.pop(key, None)
        print(f"[poker] lobby send failed: {e}")
        await _reply(interaction, f"{channel.mention} にメッセージを送れませんでした。")


async def start_pvp_game(lb: Lobby):
    guild = common._bot.get_guild(lb.guild_id)
    cur = _currency(lb.guild_id)
    paid, failed = [], []
    for uid in lb.players:
        if lb.buyin:
            if await database.remove_balance(lb.guild_id, uid, lb.buyin):
                paid.append(uid)
            else:
                failed.append(uid)
        else:
            paid.append(uid)
    if failed:
        await lb.channel.send(" ".join(f"<@{u}>" for u in failed) + f" は参加費 {lb.buyin:,} {cur} が足りないため参加できませんでした。")
    if len(paid) < 2:
        for uid in paid:
            if lb.buyin:
                await database.add_balance(lb.guild_id, uid, lb.buyin)
        await lb.channel.send("参加できる人が2人未満のため、開始できませんでした。（参加費は返しました）")
        return
    cfg = lb.cfg
    players = []
    for uid in paid:
        m = guild.get_member(uid) if guild else None
        players.append(pe.Player(uid, m.display_name if m else str(uid), lb.buyin or cfg["start_chips"]))
    game = PokerGame("pvp", lb.guild_id, lb.channel, players, cfg, buyin=lb.buyin, host_id=lb.host_id)
    games[game.key()] = game
    await lb.channel.send(f"🃏 **ポーカー開始！** {len(players)}人　（自分の手札は「🂠 手札を見る」で確認できます）")
    async with game.lock:
        game.table.start_hand()
        await after_action(game)  # ブラインドだけで全員オールインならそのまま決着する


def panel_embed() -> discord.Embed:
    return discord.Embed(
        title="🃏 ポーカー（テキサスホールデム）",
        description=("**👥 みんなで遊ぶ**: VCにいる人や招待した人と、自分を含めて最大10人で遊べます。\n"
                     "**🤖 AIと1対1**: DM で AI（6段階）と1対1で対戦します。\n\n"
                     "手札2枚と場のカード5枚で一番強い役を作ります。"
                     "自分の番に「フォールド / チェック・コール / ベット・レイズ / オールイン」を選びます。"),
        color=COLOR,
    )


class PokerPanelView(discord.ui.View):
    def __init__(self, show_stats: bool = True):
        super().__init__(timeout=None)
        if not show_stats:
            self.remove_item(self.stats)

    @discord.ui.button(label="👥 みんなで遊ぶ", style=discord.ButtonStyle.primary, custom_id="poker_panel_pvp")
    async def pvp(self, interaction: discord.Interaction, button: discord.ui.Button):
        if not interaction.guild:
            return await interaction.response.send_message("サーバー内で使ってください。", ephemeral=True)
        cfg = table_config(interaction.guild.id)
        if cfg["bet_enabled"]:
            return await interaction.response.send_modal(LobbyBuyinModal(cfg["pvp_max_buyin"]))
        await open_lobby(interaction, 0)

    @discord.ui.button(label="🤖 AIと1対1", style=discord.ButtonStyle.secondary, custom_id="poker_panel_ai")
    async def ai(self, interaction: discord.Interaction, button: discord.ui.Button):
        await interaction.response.send_message("🤖 **ポーカー AI対戦**\nAIの強さを選んでください。（AI対戦はDMで行います）",
                                                view=DifficultyView(interaction.user.id), ephemeral=True)

    @discord.ui.button(label="📊 自分の戦績", style=discord.ButtonStyle.secondary, custom_id="poker_panel_stats")
    async def stats(self, interaction: discord.Interaction, button: discord.ui.Button):
        guild_id = interaction.guild.id if interaction.guild else None
        if not guild_id:
            return await interaction.response.send_message("サーバー内でのみ戦績を確認できます。", ephemeral=True)
        if get_setting(interaction.client, f"{PREFIX}_SHOW_STATS", guild_id) is False:
            return await interaction.response.send_message("⚠️ 現在このサーバーではポーカーの戦績表示が無効です。", ephemeral=True)
        stats = await database.get_user_game_stats(guild_id, interaction.user.id, "poker")
        await interaction.response.send_message(embed=create_game_stats_embed(interaction.user, "poker", stats, _currency(guild_id)), ephemeral=True)
