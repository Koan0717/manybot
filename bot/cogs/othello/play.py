"""対局の進行（盤面の表示・手番・終局）と対局中の画面。"""
import discord
import asyncio
import random
import database
from helpers import get_setting, format_mult

from . import common
from .common import game_sessions
from .engine import LEVEL_NAMES, OthelloAI, OthelloBoard
from .board_image import generate_board_image


class OthelloSession:
    """オセロゲームの1セッションを管理するデータクラス。"""

    def __init__(self, black_id: int, white_id,
                 channel_id: int, guild_id,
                 bet: int = 0, is_dm: bool = False,
                 is_ai: bool = False, ai_level: int = 1, ai_mult: float = 2.0):
        self.board = OthelloBoard()
        self.current_color: int = 1          # 1=黒(先手), 2=白(後手)
        self.black_id: int = black_id        # 黒石プレイヤーのユーザーID
        self.white_id = white_id             # 白石プレイヤーのユーザーID (AI時は None)
        self.channel_id: int = channel_id
        self.guild_id = guild_id
        self.bet: int = bet
        self.is_dm: bool = is_dm
        self.is_ai: bool = is_ai
        self.ai_level: int = ai_level
        self.ai_mult: float = ai_mult        # AI に勝ったときの倍率（開始時の設定で固定）
        self.board_message_ids: list[int] = []  # 進行中盤面メッセージの履歴IDリスト
        self.pending_move = None             # 選択中の手

    @property
    def current_player_id(self):
        """現在のターンのプレイヤーIDを返す。AIターンは None。"""
        if self.current_color == 1:
            return self.black_id
        else:
            if self.is_ai:
                return None  # AIのターン
            return self.white_id

    def session_key(self):
        """セッションキーを返す。"""
        if self.is_dm:
            return ("dm", self.black_id)
        return (self.guild_id, self.channel_id)


async def show_game_board(channel, session: OthelloSession):
    """盤面メッセージを新規送信し、古いメッセージを整理する (MoveRequestView付き)。"""
    valid_moves = session.board.get_valid_moves(session.current_color)
    board_file = generate_board_image(session.board, valid_moves)

    black, white = session.board.count_stones()
    color_name = "⚫ 黒" if session.current_color == 1 else "⬜ 白"

    if session.is_ai and session.current_color == 2:
        lname = LEVEL_NAMES.get(session.ai_level, str(session.ai_level))
        turn_text = f"🤖 AI (Lv{session.ai_level}: {lname}) が思考中..."
    else:
        player_id = session.black_id if session.current_color == 1 else session.white_id
        turn_text = f"{color_name} <@{player_id}> のターン"

    embed = discord.Embed(
        title="♟️ オセロ対戦",
        description=f"{turn_text}\n\n⚫ 黒: **{black}** 石  |  ⬜ 白: **{white}** 石",
        color=discord.Color.dark_green()
    )

    bot = common._bot_instance
    if session.bet > 0 and bot and session.guild_id:
        currency_name = get_setting(bot, "CURRENCY_NAME", session.guild_id) or "コイン"
        if session.is_ai:
            embed.add_field(name="💰 賭け金", value=f"{session.bet:,} {currency_name}（勝つと ×{format_mult(session.ai_mult)}）", inline=True)
        else:
            embed.add_field(name="💰 賭け金 (ポット)", value=f"{session.bet * 2:,} {currency_name}", inline=True)

    embed.set_image(url="attachment://othello_board.png")

    # AIターン中はボタン不要
    if session.is_ai and session.current_color == 2:
        view = None
    else:
        view = MoveRequestView(session)

    msg = await channel.send(embed=embed, file=board_file, view=view)
    session.board_message_ids.append(msg.id)

    # 次の次のパネルが表示された際に古いパネルを削除（直近2件を残し、3件以上前の古いパネルを削除）
    while len(session.board_message_ids) > 2:
        old_id = session.board_message_ids.pop(0)
        try:
            old_msg = await channel.fetch_message(old_id)
            await old_msg.delete()
        except Exception:
            pass


async def start_game(channel, session: OthelloSession):
    """ゲームを開始する。盤面を送信し、最初のターンを処理する。"""
    await show_game_board(channel, session)
    await process_turn(channel, session)


async def process_turn(channel, session: OthelloSession):
    """現在のターン処理。AIターンの場合は自動で手を打つ。"""
    valid_moves = session.board.get_valid_moves(session.current_color)

    # 置ける手がない場合はパス
    if not valid_moves:
        opponent_moves = session.board.get_valid_moves(3 - session.current_color)
        if not opponent_moves:
            # 双方パス → ゲーム終了
            winner = session.board.get_winner()
            await end_game(channel, session, winner)
            return
        else:
            # パスして相手のターンへ
            color_name = "⚫ 黒" if session.current_color == 1 else "⬜ 白"
            await channel.send(f"⏩ {color_name} は置ける場所がないためパスします。", delete_after=5)
            session.current_color = 3 - session.current_color
            await show_game_board(channel, session)
            await process_turn(channel, session)
            return

    # AIのターンの場合
    if session.is_ai and session.current_color == 2:
        await asyncio.sleep(1.0)  # 思考中の演出
        ai = OthelloAI(session.ai_level)
        # 強いレベルは考えるのに数秒かかるので、Bot 全体が止まらないよう別スレッドで考える
        move = await asyncio.to_thread(ai.get_move, session.board.copy(), 2)
        if move:
            row, col = move
            session.board.apply_move(row, col, 2)
            col_label = str(col + 1)
            row_label = chr(ord('A') + row)
            await channel.send(f"🤖 AI が **{row_label}{col_label}** に置きました。", delete_after=8)

        # ゲーム終了チェック
        if session.board.is_game_over():
            winner = session.board.get_winner()
            await end_game(channel, session, winner)
            return

        # 人間のターンへ
        session.current_color = 1
        await show_game_board(channel, session)
        return


async def process_move(interaction: discord.Interaction, session: OthelloSession, row: int, col: int):
    """手を適用し、次のターンへ進む。"""
    channel = interaction.channel

    # 手を適用
    success = session.board.apply_move(row, col, session.current_color)
    if not success:
        await interaction.response.send_message("❌ その手は無効です。", ephemeral=True)
        return

    col_label = str(col + 1)
    row_label = chr(ord('A') + row)
    color_name = "⚫ 黒" if session.current_color == 1 else "⬜ 白"
    await channel.send(f"{color_name} が **{row_label}{col_label}** に置きました。", delete_after=8)

    # ゲーム終了チェック
    if session.board.is_game_over():
        winner = session.board.get_winner()
        await end_game(channel, session, winner)
        return

    # ターンを交代
    session.current_color = 3 - session.current_color
    await show_game_board(channel, session)
    await process_turn(channel, session)


async def end_game(channel, session: OthelloSession, winner: int):
    """ゲーム終了処理。進行状況パネルをすべて削除し、結果パネルを表示して賭け精算を行う。"""
    bot = common._bot_instance
    black, white = session.board.count_stones()

    # 進行状況パネルをすべて削除
    for mid in session.board_message_ids:
        try:
            old_msg = await channel.fetch_message(mid)
            await old_msg.delete()
        except Exception:
            pass
    session.board_message_ids.clear()

    # 最終盤面を表示
    final_file = generate_board_image(session.board, [])
    embed = discord.Embed(
        title="♟️ オセロ ゲーム終了",
        color=discord.Color.gold()
    )
    embed.add_field(name="⚫ 黒", value=f"{black} 石", inline=True)
    embed.add_field(name="⬜ 白", value=f"{white} 石", inline=True)

    if winner == 0:
        embed.description = "🤝 **引き分け！**"
        embed.color = discord.Color.light_grey()
    elif winner == 1:
        embed.description = f"🏆🎉 **⚫ 黒 <@{session.black_id}> が勝利（優勝）しました！**"
    else:
        if session.is_ai:
            embed.description = "🤖 **AI (白) の勝利！** 次回のリベンジをお待ちしています！"
        else:
            embed.description = f"🏆🎉 **⬜ 白 <@{session.white_id}> が勝利（優勝）しました！**"

    embed.set_image(url="attachment://othello_board.png")

    # 賭け精算
    if session.bet > 0 and session.guild_id and bot:
        currency_name = get_setting(bot, "CURRENCY_NAME", session.guild_id) or "コイン"
        try:
            if winner == 0:
                # 引き分け: 両者に返金
                await database.add_balance(session.guild_id, session.black_id, session.bet)
                if not session.is_ai and session.white_id:
                    await database.add_balance(session.guild_id, session.white_id, session.bet)
                embed.add_field(
                    name="💰 賭け精算",
                    value=f"引き分けのため各 **{session.bet:,} {currency_name}** 返金",
                    inline=False
                )
            elif winner == 1:
                # 黒の勝ち
                prize = int(session.bet * session.ai_mult) if session.is_ai else session.bet * 2
                await database.add_balance(session.guild_id, session.black_id, prize)
                if not session.is_ai and session.white_id:
                    # 送金履歴に「負けた人 → 勝った人」へ賭け金分を残す
                    await database.log_transfer(session.guild_id, session.white_id, session.black_id, session.bet, "othello")
                embed.add_field(
                    name="💰 賭け精算",
                    value=f"⚫ 黒 <@{session.black_id}> 元金 **{session.bet:,}** → **{prize:,} {currency_name}**（{'×' + format_mult(session.ai_mult) + '、' if session.is_ai else ''}+{prize - session.bet:,}）",
                    inline=False
                )
            else:
                # 白の勝ち
                if session.is_ai:
                    embed.add_field(
                        name="💰 賭け精算",
                        value=f"AI の勝利。**{session.bet:,} {currency_name}** 没収。",
                        inline=False
                    )
                else:
                    prize = session.bet * 2
                    await database.add_balance(session.guild_id, session.white_id, prize)
                    await database.log_transfer(session.guild_id, session.black_id, session.white_id, session.bet, "othello")
                    embed.add_field(
                        name="💰 賭け精算",
                        value=f"⬜ 白 <@{session.white_id}> 元金 **{session.bet:,}** → **{prize:,} {currency_name}**（+{prize - session.bet:,}）",
                        inline=False
                    )
        except Exception as e:
            print(f"[ERROR] end_game 賭け精算: {e}")

    # 戦績記録
    if session.guild_id:
        try:
            # 黒プレイヤー
            is_black_win = (winner == 1)
            is_draw = (winner == 0)
            black_bet = session.bet
            black_win_payout = int(session.bet * session.ai_mult) if session.is_ai else session.bet * 2
            black_payout = black_win_payout if is_black_win else (session.bet if is_draw else 0)
            
            extra_b = {}
            if session.is_ai:
                if is_black_win: extra_b["ai_wins"] = 1
                elif is_draw: extra_b["ai_draws"] = 1
                else: extra_b["ai_losses"] = 1
            else:
                if is_black_win: extra_b["pvp_wins"] = 1
                elif is_draw: extra_b["pvp_draws"] = 1
                else: extra_b["pvp_losses"] = 1

            await database.record_game_result(
                session.guild_id, session.black_id, "othello",
                is_win=is_black_win,
                is_draw=is_draw,
                bet=black_bet,
                payout=black_payout,
                custom_extra=extra_b
            )

            # 白プレイヤー (PvP時)
            if not session.is_ai and session.white_id:
                is_white_win = (winner == 2)
                white_bet = session.bet
                white_payout = (session.bet * 2) if is_white_win else (session.bet if is_draw else 0)
                extra_w = {}
                if is_white_win: extra_w["pvp_wins"] = 1
                elif is_draw: extra_w["pvp_draws"] = 1
                else: extra_w["pvp_losses"] = 1

                await database.record_game_result(
                    session.guild_id, session.white_id, "othello",
                    is_win=is_white_win,
                    is_draw=is_draw,
                    bet=white_bet,
                    payout=white_payout,
                    custom_extra=extra_w
                )
        except Exception as e:
            print(f"[ERROR] record_game_result (othello): {e}")

    try:
        await channel.send(embed=embed, file=final_file)
    except Exception as e:
        print(f"[ERROR] end_game send: {e}")

    # セッション削除
    key = session.session_key()
    game_sessions.pop(key, None)


class MoveSelectView(discord.ui.View):
    """有効な手の番号ボタンを表示し、プレイヤーが手を選択するView。"""

    def __init__(self, session: OthelloSession, valid_moves: list):
        super().__init__(timeout=120)
        self.session = session
        self.valid_moves = valid_moves
        self.selected_index = None
        self.confirm_button = None

        # 番号ボタンを動的に追加 (最大25個、4行に収める)
        for idx, (r, c) in enumerate(valid_moves[:25]):
            col_label = str(c + 1)
            row_label = chr(ord('A') + r)
            btn = discord.ui.Button(
                label=f"{idx + 1}: {row_label}{col_label}",
                style=discord.ButtonStyle.secondary,
                custom_id=f"othello_move_{idx}_{session.channel_id}",
                row=min(idx // 5, 3)
            )
            btn.callback = self._make_select_callback(idx)
            self.add_item(btn)

        # 「確定」ボタン (初期 disabled)
        confirm = discord.ui.Button(
            label="✅ 確定",
            style=discord.ButtonStyle.success,
            custom_id=f"othello_confirm_{session.channel_id}",
            disabled=True,
            row=4
        )
        confirm.callback = self._confirm_callback
        self.confirm_button = confirm
        self.add_item(confirm)

        # 「降伏・終了」ボタン
        resign_btn = discord.ui.Button(
            label="🏳️ 降伏・終了",
            style=discord.ButtonStyle.danger,
            custom_id=f"othello_modal_resign_{session.channel_id}",
            row=4
        )
        resign_btn.callback = self._resign_callback
        self.add_item(resign_btn)

    def _make_select_callback(self, idx: int):
        async def callback(interaction: discord.Interaction):
            # 本人チェック
            if interaction.user.id != self.session.current_player_id:
                return await interaction.response.send_message("あなたのターンではありません。", ephemeral=True)

            self.selected_index = idx
            r, c = self.valid_moves[idx]
            col_label = str(c + 1)
            row_label = chr(ord('A') + r)

            # 確定ボタンを有効化
            if self.confirm_button:
                self.confirm_button.disabled = False

            # 選択したボタンを強調
            for item in self.children:
                if isinstance(item, discord.ui.Button) and not item.custom_id.startswith("othello_confirm"):
                    item.style = discord.ButtonStyle.secondary
            for item in self.children:
                if isinstance(item, discord.ui.Button) and item.custom_id == f"othello_move_{idx}_{self.session.channel_id}":
                    item.style = discord.ButtonStyle.primary

            embed = discord.Embed(
                title="♟️ 手を選択中",
                description=f"選択中: **{row_label}{col_label}** (番号 {idx + 1})\n\n「✅ 確定」を押して決定してください。",
                color=discord.Color.blurple()
            )
            await interaction.response.edit_message(embed=embed, view=self)
        return callback

    async def _confirm_callback(self, interaction: discord.Interaction):
        """確定ボタンのコールバック。"""
        if interaction.user.id != self.session.current_player_id:
            return await interaction.response.send_message("あなたのターンではありません。", ephemeral=True)
        if self.selected_index is None:
            return await interaction.response.send_message("手を選択してください。", ephemeral=True)

        row, col = self.valid_moves[self.selected_index]
        self.stop()

        await interaction.response.edit_message(
            content="✅ 手を確定しました。",
            embed=None,
            view=None
        )

        await process_move(interaction, self.session, row, col)

    async def _resign_callback(self, interaction: discord.Interaction):
        """降伏・強制終了ボタンのコールバック。"""
        if interaction.user.id != self.session.current_player_id:
            return await interaction.response.send_message("あなたのターンではありません。", ephemeral=True)

        self.stop()
        confirm_view = ConfirmResignView(self.session, interaction.user.id)
        if self.session.is_ai:
            desc = "本当にAI対戦を途中で終了（降伏）しますか？\n※賭け金がある場合は没収されます。"
        else:
            desc = "本当に降伏してゲームを終了しますか？\n※相手プレイヤーの勝利となり、賭け金がある場合は相手に付与されます。"

        embed = discord.Embed(
            title="⚠️ ゲーム終了・降伏の確認",
            description=desc,
            color=discord.Color.red()
        )
        await interaction.response.edit_message(content=None, embed=embed, view=confirm_view)

    async def on_timeout(self):
        """タイムアウト時は自動的にランダムな手を選択する。"""
        if self.session and self.valid_moves:
            key = self.session.session_key()
            if key in game_sessions:
                bot = common._bot_instance
                if bot:
                    try:
                        channel = bot.get_channel(self.session.channel_id)
                        if channel:
                            r, c = random.choice(self.valid_moves)
                            self.session.board.apply_move(r, c, self.session.current_color)
                            col_label = str(c + 1)
                            row_label = chr(ord('A') + r)
                            color_name = "⚫ 黒" if self.session.current_color == 1 else "⬜ 白"
                            await channel.send(
                                f"⏰ タイムアウト！ {color_name} が自動で **{row_label}{col_label}** に置きました。",
                                delete_after=10
                            )
                            if self.session.board.is_game_over():
                                winner = self.session.board.get_winner()
                                await end_game(channel, self.session, winner)
                            else:
                                self.session.current_color = 3 - self.session.current_color
                                await show_game_board(channel, self.session)
                                await process_turn(channel, self.session)
                    except Exception as e:
                        print(f"[ERROR] MoveSelectView.on_timeout: {e}")


class ConfirmResignView(discord.ui.View):
    """ゲーム降伏・強制終了の確認View。"""

    def __init__(self, session: OthelloSession, user_id: int):
        super().__init__(timeout=60)
        self.session = session
        self.user_id = user_id

    @discord.ui.button(label="🏳️ 降伏して終了する", style=discord.ButtonStyle.danger)
    async def confirm_resign(self, interaction: discord.Interaction, button: discord.ui.Button):
        if interaction.user.id != self.user_id:
            return await interaction.response.send_message("あなた専用の確認画面ではありません。", ephemeral=True)

        key = self.session.session_key()
        if key not in game_sessions:
            self.stop()
            return await interaction.response.edit_message(
                content="❌ 既にゲームは終了しています。", embed=None, view=None
            )

        self.stop()
        await interaction.response.edit_message(
            content="🏳️ ゲームを終了しました。", embed=None, view=None
        )

        channel = interaction.channel
        # 勝者の決定: 降伏した側の反対が勝者
        if self.session.is_ai:
            winner = 2  # AIの勝利
            await channel.send(f"🏳️ <@{self.user_id}> がゲームを降伏・終了しました。")
        else:
            if self.user_id == self.session.black_id:
                winner = 2  # 白の勝利
                await channel.send(f"🏳️ ⚫ <@{self.user_id}> が降伏しました。")
            else:
                winner = 1  # 黒の勝利
                await channel.send(f"🏳️ ⬜ <@{self.user_id}> が降伏しました。")

        await end_game(channel, self.session, winner)

    @discord.ui.button(label="キャンセル", style=discord.ButtonStyle.secondary)
    async def cancel(self, interaction: discord.Interaction, button: discord.ui.Button):
        if interaction.user.id != self.user_id:
            return await interaction.response.send_message("あなた専用の確認画面ではありません。", ephemeral=True)
        self.stop()
        await interaction.response.edit_message(
            content="ゲームを継続します。", embed=None, view=None
        )


class MoveRequestView(discord.ui.View):
    """「手を選ぶ」「強制終了」ボタンを盤面メッセージに付けるView。"""

    def __init__(self, session: OthelloSession):
        super().__init__(timeout=180)
        self.session = session

    @discord.ui.button(label="♟️ 手を選ぶ", style=discord.ButtonStyle.primary)
    async def select_move(self, interaction: discord.Interaction, button: discord.ui.Button):
        """クリックしたプレイヤーに手選択用のエフェメラルViewを送る。"""
        key = self.session.session_key()
        if key not in game_sessions:
            return await interaction.response.send_message("ゲームが終了しています。", ephemeral=True)

        session = game_sessions[key]

        # ターンのプレイヤーチェック
        if interaction.user.id != session.current_player_id:
            return await interaction.response.send_message(
                "現在あなたのターンではありません。", ephemeral=True
            )

        valid_moves = session.board.get_valid_moves(session.current_color)
        if not valid_moves:
            return await interaction.response.send_message(
                "置ける場所がありません。", ephemeral=True
            )

        move_view = MoveSelectView(session, valid_moves)
        embed = discord.Embed(
            title="♟️ 手を選択",
            description="番号ボタンで手を選んで「✅ 確定」を押してください。",
            color=discord.Color.blurple()
        )
        await interaction.response.send_message(embed=embed, view=move_view, ephemeral=True)

    @discord.ui.button(label="🏳️ 降伏・終了", style=discord.ButtonStyle.danger)
    async def resign_button(self, interaction: discord.Interaction, button: discord.ui.Button):
        """ゲーム参加者が降伏・強制終了するボタン。"""
        key = self.session.session_key()
        if key not in game_sessions:
            return await interaction.response.send_message("ゲームが終了しています。", ephemeral=True)

        session = game_sessions[key]

        # 参加者チェック
        valid_players = [session.black_id]
        if not session.is_ai and session.white_id:
            valid_players.append(session.white_id)

        if interaction.user.id not in valid_players:
            return await interaction.response.send_message(
                "このゲームの対戦プレイヤーではありません。", ephemeral=True
            )

        confirm_view = ConfirmResignView(session, interaction.user.id)
        if session.is_ai:
            desc = "本当にAI対戦を途中で終了（降伏）しますか？\n※賭け金がある場合は没収されます。"
        else:
            desc = "本当に降伏してゲームを終了しますか？\n※相手プレイヤーの勝利となり、賭け金がある場合は相手に付与されます。"

        embed = discord.Embed(
            title="⚠️ ゲーム終了・降伏の確認",
            description=desc,
            color=discord.Color.red()
        )
        await interaction.response.send_message(embed=embed, view=confirm_view, ephemeral=True)
