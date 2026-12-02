"""対局を始めるまでの画面（パネル・賭け金・AI の強さ・対戦相手・招待）。"""
import random
import discord
import database
from helpers import (
    get_setting,
    create_game_stats_embed,
    AI_BET_MIN_LEVEL,
    ai_bet_multiplier,
    ai_bet_max,
    ai_bet_over_max_message,
    format_mult,
)

from .common import LEVEL_NAMES, _truthy, sessions
from .specs import SPECS
from .play import BoardSession, _currency, start_game


class BetModal(discord.ui.Modal):
    bet_input = discord.ui.TextInput(label="賭ける金額", placeholder="例: 1000", max_length=10, required=True)

    def __init__(self, spec, next_callback, mult: float = 2.0, max_bet: int = 0):
        super().__init__(title=f"{spec.name}：賭け金入力（勝つと×{format_mult(mult)}）")
        self.next_callback = next_callback
        if max_bet:
            self.bet_input.label = f"賭ける金額（上限 {max_bet:,}）"

    async def on_submit(self, interaction: discord.Interaction):
        try:
            bet = int(self.bet_input.value)
        except ValueError:
            return await interaction.response.send_message("数字を入力してください。", ephemeral=True)
        if bet <= 0:
            return await interaction.response.send_message("1以上の金額を入力してください。", ephemeral=True)
        await self.next_callback(interaction, bet)


class DifficultyView(discord.ui.View):
    def __init__(self, spec, initiator_id):
        super().__init__(timeout=60)
        self.spec = spec
        self.initiator_id = initiator_id
        for lv in range(1, 7):
            style = discord.ButtonStyle.secondary if lv <= 2 else discord.ButtonStyle.primary if lv <= 4 else discord.ButtonStyle.danger
            btn = discord.ui.Button(label=f"レベル{lv}（{LEVEL_NAMES[lv]}）", style=style, row=(lv - 1) // 2)
            btn.callback = self._make(lv)
            self.add_item(btn)

    def _make(self, level):
        async def cb(interaction: discord.Interaction):
            if interaction.user.id != self.initiator_id:
                return await interaction.response.send_message("あなた専用の選択ではありません。", ephemeral=True)
            guild_id = interaction.guild.id if interaction.guild else None
            # AI 対戦で賭けられるのはレベル4以上
            if level >= AI_BET_MIN_LEVEL and _truthy(get_setting(interaction.client, f"{self.spec.prefix}_BET_ENABLED", guild_id)):
                async def on_bet(it, bet):
                    await _start_ai(it, self.spec, level, bet)
                mult = ai_bet_multiplier(interaction.client, self.spec.prefix, guild_id, level)
                max_bet = ai_bet_max(interaction.client, self.spec.prefix, guild_id, level)
                await interaction.response.send_modal(BetModal(self.spec, on_bet, mult, max_bet))
            else:
                await interaction.response.defer(ephemeral=True)
                await _start_ai(interaction, self.spec, level, 0)
        return cb


async def _reply(interaction, msg):
    if interaction.response.is_done():
        await interaction.followup.send(msg, ephemeral=True)
    else:
        await interaction.response.send_message(msg, ephemeral=True)


async def _start_ai(interaction: discord.Interaction, spec, level: int, bet: int):
    guild_id = interaction.guild.id if interaction.guild else None
    if level < AI_BET_MIN_LEVEL:
        bet = 0  # AI 対戦で賭けられるのはレベル4以上
    user = interaction.user
    if (spec.key, "dm", user.id) in sessions:
        return await _reply(interaction, f"DMで{spec.name}のAI対戦がすでに進行中です。先に終わらせてください。")
    # 賭け金の上限チェック（ダッシュボードで設定）
    over = ai_bet_over_max_message(interaction.client, spec.prefix, guild_id, level, bet)
    if over:
        return await _reply(interaction, over)
    if bet > 0 and guild_id:
        if not await database.remove_balance(guild_id, user.id, bet):
            bal = await database.get_balance(guild_id, user.id)
            return await _reply(interaction, f"残高不足です。現在の残高: {bal:,} {_currency(guild_id)}")
    try:
        dm = await user.create_dm()
    except discord.Forbidden:
        if bet > 0 and guild_id:
            await database.add_balance(guild_id, user.id, bet)
        return await _reply(interaction, "DMを送れませんでした。BotからのDMを許可してください。")
    mult = ai_bet_multiplier(interaction.client, spec.prefix, guild_id, level)
    session = BoardSession(spec, user.id, None, dm.id, guild_id, bet=bet, is_dm=True, is_ai=True, ai_level=level, ai_mult=mult)
    side = spec.side_names[0]
    await _reply(interaction, f"✅ {spec.name}のAI対戦（レベル{level}: {LEVEL_NAMES[level]}）を始めます！DMを確認してください。\nあなたは {side} です。")
    await start_game(dm, session)


class OpponentSelectView(discord.ui.View):
    def __init__(self, spec, initiator_id):
        super().__init__(timeout=120)
        self.spec = spec
        self.initiator_id = initiator_id
        self.selected = None

    @discord.ui.select(cls=discord.ui.UserSelect, placeholder="対戦相手を選択...", min_values=1, max_values=1)
    async def user_select(self, interaction: discord.Interaction, select: discord.ui.UserSelect):
        if interaction.user.id != self.initiator_id:
            return await interaction.response.send_message("あなた専用の選択ではありません。", ephemeral=True)
        self.selected = select.values[0]
        await interaction.response.defer()

    @discord.ui.button(label="✅ この人を招待", style=discord.ButtonStyle.success)
    async def confirm(self, interaction: discord.Interaction, button: discord.ui.Button):
        if interaction.user.id != self.initiator_id:
            return await interaction.response.send_message("あなた専用の選択ではありません。", ephemeral=True)
        opp = self.selected
        if not opp:
            return await interaction.response.send_message("対戦相手を先に選んでください。", ephemeral=True)
        if opp.id == self.initiator_id:
            return await interaction.response.send_message("自分自身とは対戦できません。", ephemeral=True)
        if opp.bot:
            return await interaction.response.send_message("Botとは対戦できません。AI対戦を選んでください。", ephemeral=True)
        self.stop()
        spec = self.spec
        if _truthy(get_setting(interaction.client, f"{spec.prefix}_BET_ENABLED", interaction.guild.id)):
            # 賭け金は申し込む人が決める（空欄・0 は賭けなし）。受ける人も同じ額を賭ける
            async def on_bet(it, bet):
                channel = await _pick_game_channel(it, spec)
                await _send_invitation(it, spec, opp, channel, bet)
            return await interaction.response.send_modal(InviteBetModal(spec, on_bet))
        channel = await _pick_game_channel(interaction, spec)
        await _send_invitation(interaction, spec, opp, channel, 0)


async def _pick_game_channel(interaction: discord.Interaction, spec):
    """通話中ならその通話のチャット → 専用VCを作る設定ならVC → プレイ進行チャンネル → 今のチャンネル"""
    guild = interaction.guild
    member = guild.get_member(interaction.user.id) if guild else None
    if member and member.voice and member.voice.channel:
        return member.voice.channel
    bot = interaction.client
    if _truthy(get_setting(bot, f"{spec.prefix}_AUTO_VC_ENABLED", guild.id)):
        try:
            cat_raw = get_setting(bot, f"{spec.prefix}_VC_CATEGORY_ID", guild.id)
            category = guild.get_channel(int(cat_raw)) if cat_raw else None
            name = get_setting(bot, f"{spec.prefix}_VC_NAME", guild.id) or f"{spec.name}対戦"
            return await guild.create_voice_channel(name=name, category=category, reason=f"{spec.name}対戦用VC")
        except Exception as e:
            print(f"[ERROR] {spec.key} 専用VC作成失敗: {e}")
    raw = get_setting(bot, f"{spec.prefix}_GAME_CHANNEL", guild.id)
    if raw:
        try:
            ch = guild.get_channel(int(raw))
            if ch:
                return ch
        except Exception:
            pass
    return interaction.channel


class InviteBetModal(discord.ui.Modal):
    bet_input = discord.ui.TextInput(label="賭け金（相手も同じ額を賭けます）", placeholder="空欄・0 で賭けなし", max_length=10, required=False)

    def __init__(self, spec, next_callback):
        super().__init__(title=f"{spec.name}：賭け金を決める")
        self.next_callback = next_callback

    async def on_submit(self, interaction: discord.Interaction):
        raw = (self.bet_input.value or "").strip().replace(",", "")
        try:
            bet = int(raw) if raw else 0
        except ValueError:
            return await interaction.response.send_message("数字を入力してください。", ephemeral=True)
        if bet < 0:
            return await interaction.response.send_message("0以上の金額を入力してください。", ephemeral=True)
        if bet > 0 and await database.get_balance(interaction.guild.id, interaction.user.id) < bet:
            return await interaction.response.send_message("残高が足りません。", ephemeral=True)
        await self.next_callback(interaction, bet)


async def _send_invitation(interaction, spec, opponent, channel, bet: int = 0):
    guild_id = interaction.guild.id
    if (spec.key, guild_id, channel.id) in sessions:
        return await interaction.response.edit_message(content=f"❌ {channel.mention} ではすでに{spec.name}の対局中です。", view=None)
    view = InvitationView(spec, interaction.user.id, opponent.id, channel, guild_id, bet)
    bet_text = f"\n💰 賭け金: **{bet:,} {_currency(guild_id)}**（あなたも同じ額を賭けます。勝つと {bet * 2:,}）" if bet > 0 else ""
    content = (f"{spec.emoji} **{spec.name}対戦の招待**\n{interaction.user.mention} から {opponent.mention} へ対戦の申し込みです！{bet_text}\n"
               f"対局場所: {channel.mention}\n\n5分以内に返事をしてください。")
    await interaction.response.edit_message(content=f"✅ {channel.mention} に招待を送りました！", view=None)
    try:
        await channel.send(content=content, view=view)
    except Exception as e:
        print(f"[ERROR] {spec.key} invitation: {e}")


class InvitationView(discord.ui.View):
    def __init__(self, spec, initiator_id, opponent_id, channel, guild_id, bet):
        super().__init__(timeout=300)
        self.spec = spec
        self.initiator_id = initiator_id
        self.opponent_id = opponent_id
        self.channel = channel
        self.guild_id = guild_id
        self.bet = bet

    @discord.ui.button(label="✅ 受ける", style=discord.ButtonStyle.success)
    async def accept(self, interaction: discord.Interaction, button: discord.ui.Button):
        if interaction.user.id != self.opponent_id:
            return await interaction.response.send_message("あなた宛ての招待ではありません。", ephemeral=True)
        key = (self.spec.key, self.guild_id, self.channel.id)
        if key in sessions:
            self.stop()
            return await interaction.response.edit_message(content=f"❌ このチャンネルではすでに{self.spec.name}の対局中です。", view=None)
        if self.bet > 0:
            if not await database.remove_balance(self.guild_id, self.initiator_id, self.bet):
                self.stop()
                return await interaction.response.edit_message(content="❌ 招待した人の残高が足りないため、始められません。", view=None)
            if not await database.remove_balance(self.guild_id, self.opponent_id, self.bet):
                await database.add_balance(self.guild_id, self.initiator_id, self.bet)
                return await interaction.response.send_message("残高が足りません。", ephemeral=True)
        # 先手（白）はランダム
        first, second = (self.initiator_id, self.opponent_id) if random.random() < 0.5 else (self.opponent_id, self.initiator_id)
        session = BoardSession(self.spec, first, second, self.channel.id, self.guild_id, bet=self.bet)
        self.stop()
        await interaction.response.edit_message(
            content=f"✅ 対局開始！ {self.spec.side_names[0]}: <@{first}>  vs  {self.spec.side_names[1]}: <@{second}>", view=None)
        await start_game(self.channel, session)

    @discord.ui.button(label="❌ 断る", style=discord.ButtonStyle.danger)
    async def decline(self, interaction: discord.Interaction, button: discord.ui.Button):
        if interaction.user.id not in (self.opponent_id, self.initiator_id):
            return await interaction.response.send_message("あなた宛ての招待ではありません。", ephemeral=True)
        self.stop()
        await interaction.response.edit_message(content=f"❌ {interaction.user.mention} が対戦を取り消しました。", view=None)


def make_panel_view(game: str, show_stats: bool = True):
    return ChessPanelView(show_stats) if game == "chess" else ShogiPanelView(show_stats)


def panel_embed(game: str) -> discord.Embed:
    spec = SPECS[game]
    return discord.Embed(
        title=f"{spec.emoji} {spec.name}対戦",
        description=f"{spec.name}で対戦しましょう！\n「PvP対戦」でメンバーと、「AI対戦」でAI（6段階）と対戦できます。\n"
                    f"盤面の「♟️ 手を選ぶ」から、動かす駒 → 移動先 の順に選んで指します。",
        color=spec.color,
    )


async def _panel_pvp(interaction, game):
    spec = SPECS[game]
    await interaction.response.send_message(f"{spec.emoji} **{spec.name} PvP対戦**\n対戦相手を選んでください。",
                                            view=OpponentSelectView(spec, interaction.user.id), ephemeral=True)


async def _panel_ai(interaction, game):
    spec = SPECS[game]
    await interaction.response.send_message(f"🤖 **{spec.name} AI対戦**\nAIの強さを選んでください。（AI対戦はDMで行います）",
                                            view=DifficultyView(spec, interaction.user.id), ephemeral=True)


async def _panel_stats(interaction, game):
    spec = SPECS[game]
    guild_id = interaction.guild.id if interaction.guild else None
    if not guild_id:
        return await interaction.response.send_message("サーバー内でのみ戦績を確認できます。", ephemeral=True)
    if get_setting(interaction.client, f"{spec.prefix}_SHOW_STATS", guild_id) is False:
        return await interaction.response.send_message(f"⚠️ 現在このサーバーでは{spec.name}の戦績表示が無効です。", ephemeral=True)
    stats = await database.get_user_game_stats(guild_id, interaction.user.id, game)
    await interaction.response.send_message(embed=create_game_stats_embed(interaction.user, game, stats, _currency(guild_id)), ephemeral=True)


class ChessPanelView(discord.ui.View):
    def __init__(self, show_stats: bool = True):
        super().__init__(timeout=None)
        if not show_stats:
            self.remove_item(self.stats)

    @discord.ui.button(label="👥 PvP対戦", style=discord.ButtonStyle.primary, custom_id="chess_panel_pvp")
    async def pvp(self, interaction, button):
        await _panel_pvp(interaction, "chess")

    @discord.ui.button(label="🤖 AI対戦", style=discord.ButtonStyle.secondary, custom_id="chess_panel_ai")
    async def ai(self, interaction, button):
        await _panel_ai(interaction, "chess")

    @discord.ui.button(label="📊 自分の戦績", style=discord.ButtonStyle.secondary, custom_id="chess_panel_stats")
    async def stats(self, interaction, button):
        await _panel_stats(interaction, "chess")


class ShogiPanelView(discord.ui.View):
    def __init__(self, show_stats: bool = True):
        super().__init__(timeout=None)
        if not show_stats:
            self.remove_item(self.stats)

    @discord.ui.button(label="👥 PvP対戦", style=discord.ButtonStyle.primary, custom_id="shogi_panel_pvp")
    async def pvp(self, interaction, button):
        await _panel_pvp(interaction, "shogi")

    @discord.ui.button(label="🤖 AI対戦", style=discord.ButtonStyle.secondary, custom_id="shogi_panel_ai")
    async def ai(self, interaction, button):
        await _panel_ai(interaction, "shogi")

    @discord.ui.button(label="📊 自分の戦績", style=discord.ButtonStyle.secondary, custom_id="shogi_panel_stats")
    async def stats(self, interaction, button):
        await _panel_stats(interaction, "shogi")
