"""対局を始めるまでの画面（パネル・賭け金・AI の強さ・対戦相手・招待）。"""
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

from .common import game_sessions
from .engine import LEVEL_NAMES
from .play import OthelloSession, start_game


class BetInputModal(discord.ui.Modal, title="オセロ：賭け金入力"):
    bet_input = discord.ui.TextInput(
        label="賭ける金額",
        placeholder="例: 1000",
        max_length=10,
        required=True
    )

    def __init__(self, next_callback, mult: float = 2.0, max_bet: int = 0):
        super().__init__(title=f"オセロ：賭け金入力（勝つと×{format_mult(mult)}）")
        self.next_callback = next_callback  # (interaction, bet) を受け取る非同期関数
        if max_bet:
            self.bet_input.label = f"賭ける金額（上限 {max_bet:,}）"

    async def on_submit(self, interaction: discord.Interaction):
        try:
            bet = int(self.bet_input.value)
            if bet <= 0:
                return await interaction.response.send_message("1以上の金額を入力してください。", ephemeral=True)
            await self.next_callback(interaction, bet)
        except ValueError:
            await interaction.response.send_message("数字を入力してください。", ephemeral=True)
        except Exception as e:
            print(f"[ERROR] BetInputModal: {e}")
            if not interaction.response.is_done():
                await interaction.response.send_message("エラーが発生しました。", ephemeral=True)


class DifficultySelectView(discord.ui.View):
    """AI対戦の難易度を選択するView。"""

    def __init__(self, initiator_id: int):
        super().__init__(timeout=60)
        self.initiator_id = initiator_id

    async def _handle_level(self, interaction: discord.Interaction, level: int):
        if interaction.user.id != self.initiator_id:
            return await interaction.response.send_message("あなた専用の選択ではありません。", ephemeral=True)

        bot = interaction.client
        guild_id = interaction.guild.id if interaction.guild else None
        bet_enabled = get_setting(bot, "OTHELLO_BET_ENABLED", guild_id)

        # AI 対戦で賭けられるのはレベル4以上
        if level >= AI_BET_MIN_LEVEL and bet_enabled and (str(bet_enabled).lower() == "true" or bet_enabled is True):
            async def on_bet(it: discord.Interaction, bet: int):
                await _start_ai_game(it, level, bet)
            modal = BetInputModal(next_callback=on_bet, mult=ai_bet_multiplier(bot, "OTHELLO", guild_id, level),
                                  max_bet=ai_bet_max(bot, "OTHELLO", guild_id, level))
            await interaction.response.send_modal(modal)
        else:
            await interaction.response.defer(ephemeral=True)
            await _start_ai_game(interaction, level, 0)

    @discord.ui.button(label="レベル1（簡単）", style=discord.ButtonStyle.secondary, row=0)
    async def lv1(self, interaction: discord.Interaction, button: discord.ui.Button):
        await self._handle_level(interaction, 1)

    @discord.ui.button(label="レベル2（普通）", style=discord.ButtonStyle.secondary, row=0)
    async def lv2(self, interaction: discord.Interaction, button: discord.ui.Button):
        await self._handle_level(interaction, 2)

    @discord.ui.button(label="レベル3（中級）", style=discord.ButtonStyle.primary, row=1)
    async def lv3(self, interaction: discord.Interaction, button: discord.ui.Button):
        await self._handle_level(interaction, 3)

    @discord.ui.button(label="レベル4（難しい）", style=discord.ButtonStyle.primary, row=1)
    async def lv4(self, interaction: discord.Interaction, button: discord.ui.Button):
        await self._handle_level(interaction, 4)

    @discord.ui.button(label="レベル5（最難関）", style=discord.ButtonStyle.danger, row=2)
    async def lv5(self, interaction: discord.Interaction, button: discord.ui.Button):
        await self._handle_level(interaction, 5)

    @discord.ui.button(label="レベル6（超難関）", style=discord.ButtonStyle.danger, row=2)
    async def lv6(self, interaction: discord.Interaction, button: discord.ui.Button):
        await self._handle_level(interaction, 6)


async def _start_ai_game(interaction: discord.Interaction, ai_level: int, bet: int):
    """AI対戦を開始する内部関数。DM内でゲームを行う。"""
    bot = interaction.client
    guild_id = interaction.guild.id if interaction.guild else None
    if ai_level < AI_BET_MIN_LEVEL:
        bet = 0  # AI 対戦で賭けられるのはレベル4以上
    ai_mult = ai_bet_multiplier(bot, "OTHELLO", guild_id, ai_level)

    # 賭け金の上限チェック（ダッシュボードで設定）
    over = ai_bet_over_max_message(bot, "OTHELLO", guild_id, ai_level, bet)
    if over:
        if not interaction.response.is_done():
            return await interaction.response.send_message(over, ephemeral=True)
        else:
            return await interaction.followup.send(over, ephemeral=True)

    # 賭け金チェック
    if bet > 0 and guild_id:
        balance = await database.get_balance(guild_id, interaction.user.id)
        currency_name = get_setting(bot, "CURRENCY_NAME", guild_id) or "コイン"
        if balance < bet:
            msg = f"残高不足です。現在の残高: {balance:,} {currency_name}"
            if not interaction.response.is_done():
                return await interaction.response.send_message(msg, ephemeral=True)
            else:
                return await interaction.followup.send(msg, ephemeral=True)
        await database.remove_balance(guild_id, interaction.user.id, bet)

    # DMチャンネルを開く
    try:
        dm_channel = await interaction.user.create_dm()
    except discord.Forbidden:
        msg = "DMを送れませんでした。プライバシー設定でBotからのDMを許可してください。"
        if not interaction.response.is_done():
            return await interaction.response.send_message(msg, ephemeral=True)
        else:
            return await interaction.followup.send(msg, ephemeral=True)

    # セッションキーチェック (DM)
    key = ("dm", interaction.user.id)
    if key in game_sessions:
        msg = "DMで既にゲームが進行中です。先にゲームを終了してください。"
        if not interaction.response.is_done():
            return await interaction.response.send_message(msg, ephemeral=True)
        else:
            return await interaction.followup.send(msg, ephemeral=True)

    # セッション作成
    session = OthelloSession(
        black_id=interaction.user.id,
        white_id=None,
        channel_id=dm_channel.id,
        guild_id=guild_id,
        bet=bet,
        is_dm=True,
        is_ai=True,
        ai_level=ai_level,
        ai_mult=ai_mult
    )
    game_sessions[key] = session

    # エフェメラルで通知
    level_name = LEVEL_NAMES.get(ai_level, str(ai_level))
    msg = f"✅ AI対戦 (レベル{ai_level}: {level_name}) を開始します！DMをご確認ください。\nあなたは ⚫ 黒 です。"

    try:
        if not interaction.response.is_done():
            await interaction.response.send_message(msg, ephemeral=True)
        else:
            await interaction.followup.send(msg, ephemeral=True)
    except Exception:
        pass

    # DM内でゲーム開始
    await start_game(dm_channel, session)


class OpponentSelectView(discord.ui.View):
    """PvP対戦の相手をUserSelectで選ぶView。"""

    def __init__(self, initiator_id: int):
        super().__init__(timeout=120)
        self.initiator_id = initiator_id
        self.selected_user = None

    @discord.ui.select(
        cls=discord.ui.UserSelect,
        placeholder="対戦相手を選択...",
        min_values=1,
        max_values=1
    )
    async def user_select(self, interaction: discord.Interaction, select: discord.ui.UserSelect):
        if interaction.user.id != self.initiator_id:
            return await interaction.response.send_message("あなた専用の選択ではありません。", ephemeral=True)
        self.selected_user = select.values[0]
        await interaction.response.defer()

    @discord.ui.button(label="✅ 選択を確定", style=discord.ButtonStyle.success)
    async def confirm(self, interaction: discord.Interaction, button: discord.ui.Button):
        if interaction.user.id != self.initiator_id:
            return await interaction.response.send_message("あなた専用の選択ではありません。", ephemeral=True)
        if not self.selected_user:
            return await interaction.response.send_message("対戦相手を先に選択してください。", ephemeral=True)
        if self.selected_user.id == self.initiator_id:
            return await interaction.response.send_message("自分自身とは対戦できません。", ephemeral=True)
        if self.selected_user.bot:
            return await interaction.response.send_message("Botとは対戦できません。AI対戦を選択してください。", ephemeral=True)

        self.stop()
        bet_enabled = get_setting(interaction.client, "OTHELLO_BET_ENABLED", interaction.guild.id if interaction.guild else None)
        if bet_enabled and (str(bet_enabled).lower() == "true" or bet_enabled is True):
            # 賭け金は申し込む人が決める（空欄・0 は賭けなし）。受ける人も同じ額を賭ける
            opponent = self.selected_user
            initiator_id = self.initiator_id

            async def on_bet(it: discord.Interaction, bet: int):
                await _show_vc_check(it, initiator_id, opponent, bet)
            return await interaction.response.send_modal(InviteBetModal(on_bet))
        await _show_vc_check(interaction, self.initiator_id, self.selected_user, 0)


class InviteBetModal(discord.ui.Modal, title="オセロ：賭け金を決める"):
    bet_input = discord.ui.TextInput(label="賭け金（相手も同じ額を賭けます）", placeholder="空欄・0 で賭けなし", max_length=10, required=False)

    def __init__(self, next_callback):
        super().__init__()
        self.next_callback = next_callback

    async def on_submit(self, interaction: discord.Interaction):
        raw = (self.bet_input.value or "").strip().replace(",", "")
        try:
            bet = int(raw) if raw else 0
        except ValueError:
            return await interaction.response.send_message("数字を入力してください。", ephemeral=True)
        if bet < 0:
            return await interaction.response.send_message("0以上の金額を入力してください。", ephemeral=True)
        if bet > 0 and interaction.guild and await database.get_balance(interaction.guild.id, interaction.user.id) < bet:
            return await interaction.response.send_message("残高が足りません。", ephemeral=True)
        await self.next_callback(interaction, bet)


async def _show_vc_check(interaction: discord.Interaction, initiator_id: int, opponent, bet: int):
    """対局する場所（通話のチャット・専用VC・指定チャンネル）を確認する"""
    self_initiator_id = initiator_id

    # 開始者が通話（VC）に入っているかチェック
    bot = interaction.client
    guild = interaction.guild
    member = guild.get_member(self_initiator_id) if guild else None
    in_vc = (member and member.voice and member.voice.channel)

    auto_vc_setting = get_setting(bot, "OTHELLO_AUTO_VC_ENABLED", guild.id if guild else None)
    auto_vc_enabled = (str(auto_vc_setting).lower() == "true" or auto_vc_setting is True)

    vc_view = VCCheckView(self_initiator_id, opponent, in_vc, auto_vc_enabled, bet)
    
    if in_vc:
        vc_name = member.voice.channel.name
        prompt = (
            f"対戦相手: {opponent.mention}\n\n"
            f"現在ボイスチャンネル「**{vc_name}**」に接続中です。\n"
            f"この通話のテキストチャンネルにゲームボードを設置しますか？"
        )
    else:
        if auto_vc_enabled:
            prompt = (
                f"対戦相手: {opponent.mention}\n\n"
                f"現在ボイスチャンネルに接続していません。\n"
                f"ダッシュボードの設定に基づき、専用の対戦VCを新しく作成します。"
            )
        else:
            prompt = (
                f"対戦相手: {opponent.mention}\n\n"
                f"対戦ゲームを行う場所を確認してください。"
            )

    await interaction.response.edit_message(
        content=prompt,
        view=vc_view
    )


class VCCheckView(discord.ui.View):
    """PvPゲームを行うチャンネルを決定するView。"""

    def __init__(self, initiator_id: int, opponent: discord.Member, in_vc: bool, auto_vc_enabled: bool, bet: int = 0):
        super().__init__(timeout=60)
        self.bet = bet
        self.initiator_id = initiator_id
        self.opponent = opponent
        self.in_vc = in_vc
        self.auto_vc_enabled = auto_vc_enabled

        # ボタンを条件に応じて動的に調整
        self.clear_items()

        if self.in_vc:
            btn_yes = discord.ui.Button(
                label="通話のテキストチャンネルに設置する",
                style=discord.ButtonStyle.success,
                custom_id="othello_vc_yes"
            )
            btn_yes.callback = self.use_vc_channel
            self.add_item(btn_yes)

            btn_no_label = "設置しない（専用VCを作成または指定CHで対戦）" if self.auto_vc_enabled else "設置しない（パネル/指定CHで対戦）"
            btn_no = discord.ui.Button(
                label=btn_no_label,
                style=discord.ButtonStyle.secondary,
                custom_id="othello_vc_no"
            )
            btn_no.callback = self.use_other_channel
            self.add_item(btn_no)
        else:
            btn_proceed = discord.ui.Button(
                label="対戦招待を送信する",
                style=discord.ButtonStyle.primary,
                custom_id="othello_proceed"
            )
            btn_proceed.callback = self.use_other_channel
            self.add_item(btn_proceed)

        btn_cancel = discord.ui.Button(
            label="キャンセル",
            style=discord.ButtonStyle.danger,
            custom_id="othello_cancel"
        )
        btn_cancel.callback = self.cancel
        self.add_item(btn_cancel)

    async def use_vc_channel(self, interaction: discord.Interaction):
        """通話のテキストチャンネルに対戦ボードを設置"""
        if interaction.user.id != self.initiator_id:
            return await interaction.response.send_message("あなた専用の選択ではありません。", ephemeral=True)

        guild = interaction.guild
        member = guild.get_member(self.initiator_id) if guild else None
        target_channel = None

        if member and member.voice and member.voice.channel:
            vc = member.voice.channel
            # VC自体のテキストチャンネル（Discord v2のVoiceChannelテキストチャット）
            target_channel = vc

        if not target_channel:
            target_channel = interaction.channel

        self.stop()
        await _send_pvp_invitation(interaction, self.opponent, target_channel, self.bet)

    async def use_other_channel(self, interaction: discord.Interaction):
        """専用VC作成または指定チャンネルで対戦"""
        if interaction.user.id != self.initiator_id:
            return await interaction.response.send_message("あなた専用の選択ではありません。", ephemeral=True)

        bot = interaction.client
        guild = interaction.guild
        guild_id = guild.id if guild else None
        target_channel = None

        auto_vc = get_setting(bot, "OTHELLO_AUTO_VC_ENABLED", guild_id)
        if auto_vc and (str(auto_vc).lower() == "true" or auto_vc is True):
            category_id_raw = get_setting(bot, "OTHELLO_VC_CATEGORY_ID", guild_id)
            vc_name = get_setting(bot, "OTHELLO_VC_NAME", guild_id) or "オセロ対戦"
            try:
                category = guild.get_channel(int(category_id_raw)) if category_id_raw else None
                # 専用VCを作成（VoiceChannel自体にテキストチャットあり）
                target_channel = await guild.create_voice_channel(
                    name=vc_name,
                    category=category,
                    reason="オセロ対戦用専用VC自動作成"
                )
            except Exception as e:
                print(f"[ERROR] 専用VC自動作成失敗: {e}")

        if not target_channel:
            game_channel_id_raw = get_setting(bot, "OTHELLO_GAME_CHANNEL", guild_id)
            if game_channel_id_raw:
                try:
                    target_channel = guild.get_channel(int(game_channel_id_raw))
                except Exception:
                    pass

        if not target_channel:
            target_channel = interaction.channel

        self.stop()
        await _send_pvp_invitation(interaction, self.opponent, target_channel, self.bet)

    async def cancel(self, interaction: discord.Interaction):
        if interaction.user.id != self.initiator_id:
            return await interaction.response.send_message("あなた専用の選択ではありません。", ephemeral=True)
        self.stop()
        await interaction.response.edit_message(content="対戦の作成をキャンセルしました。", view=None)


async def _send_pvp_invitation(interaction: discord.Interaction, opponent: discord.Member, game_channel, bet: int = 0):
    """PvPの招待メッセージを対象チャンネルに送信する。"""
    bot = interaction.client
    guild_id = interaction.guild.id if interaction.guild else None
    key = (guild_id, game_channel.id)

    if key in game_sessions:
        msg = f"❌ {game_channel.mention} では既にゲームが進行中です。"
        if interaction.response.is_done():
            await interaction.followup.send(msg, ephemeral=True)
        else:
            await interaction.response.edit_message(content=msg, view=None)
        return


    initiator = interaction.user
    invite_view = InvitationView(
        initiator_id=initiator.id,
        opponent_id=opponent.id,
        game_channel=game_channel,
        guild_id=guild_id,
        bet=bet
    )

    currency_name = get_setting(bot, "CURRENCY_NAME", guild_id) or "コイン"
    bet_text = f"\n💰 賭け金: **{bet:,} {currency_name}**（あなたも同じ額を賭けます。勝つと {bet * 2:,}）" if bet > 0 else ""
    content = (
        f"♟️ **オセロ対戦の招待**\n"
        f"{initiator.mention} から {opponent.mention} へ対戦申し込みがありました！{bet_text}\n"
        f"ゲームチャンネル: {game_channel.mention}\n\n"
        f"120秒以内に応答してください。"
    )

    try:
        if not interaction.response.is_done():
            if game_channel.id == interaction.channel.id:
                await interaction.response.edit_message(content="✅ 招待を送りました！", view=None)
            else:
                await interaction.response.edit_message(
                    content=f"✅ {game_channel.mention} に招待を送りました！", view=None
                )
        await game_channel.send(content=content, view=invite_view)
    except Exception as e:
        print(f"[ERROR] _send_pvp_invitation: {e}")


class InvitationView(discord.ui.View):
    """PvP招待の承諾/拒否Viewクラス。"""

    def __init__(self, initiator_id: int, opponent_id: int,
                 game_channel, guild_id, bet: int):
        super().__init__(timeout=120)
        self.initiator_id = initiator_id
        self.opponent_id = opponent_id
        self.game_channel = game_channel
        self.guild_id = guild_id
        self.bet = bet

    @discord.ui.button(label="✅ 承諾する", style=discord.ButtonStyle.success)
    async def accept(self, interaction: discord.Interaction, button: discord.ui.Button):
        if interaction.user.id != self.opponent_id:
            return await interaction.response.send_message("あなた宛ての招待ではありません。", ephemeral=True)

        bot = interaction.client
        key = (self.guild_id, self.game_channel.id)

        if key in game_sessions:
            self.stop()
            return await interaction.response.edit_message(
                content="❌ このチャンネルでは既にゲームが進行中です。", view=None
            )

        # 賭け金チェック
        if self.bet > 0 and self.guild_id:
            currency_name = get_setting(bot, "CURRENCY_NAME", self.guild_id) or "コイン"
            initiator_balance = await database.get_balance(self.guild_id, self.initiator_id)
            if initiator_balance < self.bet:
                self.stop()
                return await interaction.response.edit_message(
                    content="❌ 招待者の残高が不足しているため、ゲームを開始できません。", view=None
                )
            opponent_balance = await database.get_balance(self.guild_id, self.opponent_id)
            if opponent_balance < self.bet:
                return await interaction.response.send_message(
                    f"残高が不足しています。現在の残高: {opponent_balance:,} {currency_name}", ephemeral=True
                )
            await database.remove_balance(self.guild_id, self.initiator_id, self.bet)
            await database.remove_balance(self.guild_id, self.opponent_id, self.bet)

        # セッション作成 (招待者=黒, 承諾者=白)
        session = OthelloSession(
            black_id=self.initiator_id,
            white_id=self.opponent_id,
            channel_id=self.game_channel.id,
            guild_id=self.guild_id,
            bet=self.bet,
            is_dm=False,
            is_ai=False,
            ai_level=1
        )
        game_sessions[key] = session

        self.stop()
        await interaction.response.edit_message(
            content=(
                f"✅ 対戦が承諾されました！ゲームを開始します。\n"
                f"⚫ 黒: <@{self.initiator_id}>  vs  ⬜ 白: <@{self.opponent_id}>"
            ),
            view=None
        )

        await start_game(self.game_channel, session)

    @discord.ui.button(label="❌ 断る", style=discord.ButtonStyle.danger)
    async def decline(self, interaction: discord.Interaction, button: discord.ui.Button):
        if interaction.user.id not in (self.opponent_id, self.initiator_id):
            return await interaction.response.send_message("あなた宛ての招待ではありません。", ephemeral=True)

        self.stop()
        await interaction.response.edit_message(
            content=f"❌ {interaction.user.mention} が対戦を辞退しました。", view=None
        )

    async def on_timeout(self):
        """タイムアウト時"""
        pass


class OthelloPanelView(discord.ui.View):
    """オセロ対戦パネルView (persistent)。"""

    def __init__(self, show_stats: bool = True):
        super().__init__(timeout=None)
        if not show_stats:
            self.remove_item(self.stats_button)

    @discord.ui.button(
        label="👥 PvP対戦",
        style=discord.ButtonStyle.primary,
        custom_id="othello_panel_pvp"
    )
    async def pvp_button(self, interaction: discord.Interaction, button: discord.ui.Button):
        bot = interaction.client
        guild_id = interaction.guild.id if interaction.guild else None
        key = (guild_id, interaction.channel.id)

        if key in game_sessions:
            return await interaction.response.send_message(
                "このチャンネルで既にゲームが進行中です。", ephemeral=True
            )

        view = OpponentSelectView(initiator_id=interaction.user.id)
        await interaction.response.send_message(
            "♟️ **PvP対戦**\n対戦相手を選択してください。",
            view=view,
            ephemeral=True
        )

    @discord.ui.button(
        label="🤖 AI対戦",
        style=discord.ButtonStyle.secondary,
        custom_id="othello_panel_ai"
    )
    async def ai_button(self, interaction: discord.Interaction, button: discord.ui.Button):
        view = DifficultySelectView(initiator_id=interaction.user.id)
        await interaction.response.send_message(
            "🤖 **AI対戦**\nAIの難易度を選択してください。\n（AI対戦はDMで行われます）",
            view=view,
            ephemeral=True
        )

    @discord.ui.button(
        label="📊 自分の戦績",
        style=discord.ButtonStyle.secondary,
        custom_id="othello_panel_stats"
    )
    async def stats_button(self, interaction: discord.Interaction, button: discord.ui.Button):
        bot = interaction.client
        guild_id = interaction.guild.id if interaction.guild else None
        if not guild_id:
            return await interaction.response.send_message("サーバー内でのみ戦績を確認できます。", ephemeral=True)

        show_stats = get_setting(bot, "OTHELLO_SHOW_STATS", guild_id)
        if show_stats is False:
            return await interaction.response.send_message("⚠️ 現在このサーバーではオセロ戦績表示機能が無効になっています。", ephemeral=True)

        currency_name = get_setting(bot, "CURRENCY_NAME", guild_id) or "コイン"
        stats = await database.get_user_game_stats(guild_id, interaction.user.id, "othello")
        embed = create_game_stats_embed(interaction.user, "othello", stats, currency_name)
        await interaction.response.send_message(embed=embed, ephemeral=True)
