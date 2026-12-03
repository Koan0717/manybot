"""対局の進行（盤面の表示・手番・終局）と対局中の画面。"""
import asyncio
import io
import time
import discord
import database
from helpers import get_setting, format_mult

from . import common
from .common import LEVEL_NAMES, sessions


class BoardSession:
    def __init__(self, spec, first_id, second_id, channel_id, guild_id, bet=0, is_dm=False, is_ai=False, ai_level=1, ai_mult=2.0):
        self.spec = spec
        self.state = spec.new_state()
        self.first_id = first_id      # 白 / 先手
        self.second_id = second_id    # 黒 / 後手（AI対戦は None）
        self.channel_id = channel_id
        self.guild_id = guild_id
        self.bet = bet
        self.is_dm = is_dm
        self.is_ai = is_ai
        self.ai_level = ai_level
        self.ai_mult = ai_mult        # AI に勝ったときの倍率（開始時の設定で固定）
        self.board_message_ids = []
        self.history = []             # 棋譜（表示用の文字）
        self.last_move = None
        self.last_activity = time.time()
        self.lock = asyncio.Lock()
        self.finished = False

    def key(self):
        return (self.spec.key, "dm", self.first_id) if self.is_dm else (self.spec.key, self.guild_id, self.channel_id)

    @property
    def current_is_first(self):
        return self.spec.first_to_move(self.state)

    @property
    def current_player_id(self):
        if self.current_is_first:
            return self.first_id
        return None if self.is_ai else self.second_id

    def players(self):
        return [self.first_id] + ([] if self.is_ai or not self.second_id else [self.second_id])


def _currency(guild_id):
    return (get_setting(common._bot_instance, "CURRENCY_NAME", guild_id) if common._bot_instance else None) or "コイン"


async def show_board(channel, session: BoardSession, note: str = None):
    spec = session.spec
    legal = spec.legal(session.state)
    png = await asyncio.to_thread(spec.render, session.state, session.last_move)
    file = discord.File(io.BytesIO(png), filename=spec.filename)
    first_turn = session.current_is_first
    side = spec.side_names[0 if first_turn else 1]
    if session.is_ai and not first_turn:
        turn_text = f"🤖 AI（Lv{session.ai_level}: {LEVEL_NAMES.get(session.ai_level)}）が考えています…"
    else:
        turn_text = f"{side} <@{session.current_player_id}> の番です"
    desc = turn_text
    if spec.in_check(session.state):
        desc += "\n⚠️ **王手！**" if spec.key == "shogi" else "\n⚠️ **チェック！**"
    if note:
        desc = f"{note}\n\n{desc}"
    embed = discord.Embed(title=f"{spec.emoji} {spec.name}対戦", description=desc, color=spec.color)
    embed.add_field(name=spec.side_names[0], value=f"<@{session.first_id}>", inline=True)
    embed.add_field(name=spec.side_names[1], value="🤖 AI" if session.is_ai else f"<@{session.second_id}>", inline=True)
    if session.bet > 0:
        embed.add_field(name="💰 賭け金", value=f"{session.bet:,} {_currency(session.guild_id)}" + (f"（勝つと ×{format_mult(session.ai_mult)}）" if session.is_ai else "（各自）"), inline=True)
    if session.history:
        recent = session.history[-8:]
        start = len(session.history) - len(recent) + 1
        embed.add_field(name="📜 最近の手", value="\n".join(f"{start + i}. {t}" for i, t in enumerate(recent)), inline=False)
    embed.set_image(url=f"attachment://{spec.filename}")
    view = None if (session.is_ai and not first_turn) else MoveRequestView(session)
    msg = await channel.send(embed=embed, file=file, view=view)
    session.board_message_ids.append(msg.id)
    while len(session.board_message_ids) > 2:
        old = session.board_message_ids.pop(0)
        try:
            await (await channel.fetch_message(old)).delete()
        except Exception:
            pass
    return legal


async def start_game(channel, session: BoardSession):
    sessions[session.key()] = session
    await show_board(channel, session)


async def play_move(channel, session: BoardSession, move, actor_text: str):
    """手を指して、終局判定 → 次の盤面（AIの番なら AI も指す）"""
    spec = session.spec
    legal = spec.legal(session.state)
    if move not in legal:
        return False
    text = spec.move_text(session.state, move, legal)
    session.history.append(text)
    session.state = spec.apply(session.state, move)
    session.last_move = move
    session.last_activity = time.time()
    nxt_legal = spec.legal(session.state)
    res = spec.result(session.state, nxt_legal)
    if res:
        await end_game(channel, session, res[0], spec.reason_text(res[1]))
        return True
    if session.is_ai and not session.current_is_first:
        await show_board(channel, session, note=f"{actor_text}: **{text}**")
        ai_mv = await asyncio.to_thread(spec.ai, session.state, session.ai_level)
        if ai_mv is None:
            res = spec.result(session.state, [])
            await end_game(channel, session, res[0] if res else 1, spec.reason_text(res[1]) if res else "")
            return True
        return await play_move(channel, session, ai_mv, "🤖 AI")
    await show_board(channel, session, note=f"{actor_text}: **{text}**")
    return True


async def end_game(channel, session: BoardSession, winner, reason: str):
    """winner: 1 = 白/先手, 2 = 黒/後手, None = 引き分け"""
    if session.finished:
        return
    session.finished = True
    sessions.pop(session.key(), None)
    spec = session.spec
    for mid in session.board_message_ids:
        try:
            await (await channel.fetch_message(mid)).delete()
        except Exception:
            pass
    session.board_message_ids.clear()

    png = await asyncio.to_thread(spec.render, session.state, session.last_move)
    file = discord.File(io.BytesIO(png), filename=spec.filename)
    embed = discord.Embed(title=f"{spec.emoji} {spec.name} 終局", color=discord.Color.gold())
    if winner is None:
        embed.description = f"🤝 **引き分け**（{reason}）"
        embed.color = discord.Color.light_grey()
    else:
        win_id = session.first_id if winner == 1 else session.second_id
        side = spec.side_names[winner - 1]
        if session.is_ai and winner == 2:
            embed.description = f"🤖 **AI の勝ち**（{reason}）\n次回のリベンジをお待ちしています！"
        else:
            embed.description = f"🏆🎉 **{side} <@{win_id}> の勝ち！**（{reason}）"
    embed.add_field(name="手数", value=f"{len(session.history)}手", inline=True)

    cur = _currency(session.guild_id)
    if session.bet > 0 and session.guild_id:
        try:
            if winner is None:
                for uid in session.players():
                    await database.add_balance(session.guild_id, uid, session.bet)
                embed.add_field(name="💰 賭け精算", value=f"引き分けのため各 **{session.bet:,} {cur}** 返金", inline=False)
            elif session.is_ai:
                if winner == 1:
                    prize = int(session.bet * session.ai_mult)
                    await database.add_balance(session.guild_id, session.first_id, prize)
                    embed.add_field(name="💰 賭け精算", value=f"<@{session.first_id}> 元金 **{session.bet:,}** → **{prize:,} {cur}**（×{format_mult(session.ai_mult)}、+{prize - session.bet:,}）", inline=False)
                else:
                    embed.add_field(name="💰 賭け精算", value=f"AI の勝ち。**{session.bet:,} {cur}** 没収。", inline=False)
            else:
                win_id = session.first_id if winner == 1 else session.second_id
                lose_id = session.second_id if winner == 1 else session.first_id
                await database.add_balance(session.guild_id, win_id, session.bet * 2)
                # 送金履歴に「負けた人 → 勝った人」へ賭け金分を残す
                await database.log_transfer(session.guild_id, lose_id, win_id, session.bet, spec.key)
                embed.add_field(name="💰 賭け精算", value=f"<@{win_id}> 元金 **{session.bet:,}** → **{session.bet * 2:,} {cur}**（+{session.bet:,}）", inline=False)
        except Exception as e:
            print(f"[ERROR] board_games 賭け精算: {e}")

    if session.guild_id:
        try:
            for idx, uid in enumerate(session.players()):
                me = idx + 1
                is_draw = winner is None
                is_win = winner == me
                win_payout = int(session.bet * session.ai_mult) if session.is_ai else session.bet * 2
                payout = win_payout if is_win else (session.bet if is_draw else 0)
                mode = "ai" if session.is_ai else "pvp"
                extra = {f"{mode}_{'draws' if is_draw else 'wins' if is_win else 'losses'}": 1}
                await database.record_game_result(session.guild_id, uid, spec.key, is_win=is_win, is_draw=is_draw,
                                                  bet=session.bet, payout=payout, custom_extra=extra)
        except Exception as e:
            print(f"[ERROR] record_game_result ({spec.key}): {e}")

    embed.set_image(url=f"attachment://{spec.filename}")
    if session.history:
        text = " ".join(f"{i + 1}.{t}" for i, t in enumerate(session.history))
        embed.add_field(name="📜 棋譜", value=(text[:1000] + "…") if len(text) > 1000 else text, inline=False)
    try:
        await channel.send(embed=embed, file=file)
    except Exception as e:
        print(f"[ERROR] board_games end send: {e}")


def _get_session(game, guild_id, channel):
    if isinstance(channel, discord.DMChannel):
        for s in sessions.values():
            if s.spec.key == game and s.is_dm and s.channel_id == channel.id:
                return s
        return None
    return sessions.get((game, guild_id, channel.id))


class MoveSelectView(discord.ui.View):
    def __init__(self, session: BoardSession):
        super().__init__(timeout=180)
        self.session = session
        self.piece_key = None
        self.dest_key = None
        self.build_piece_step()

    def _legal(self):
        return self.session.spec.legal(self.session.state)

    def _add_selects(self, options, placeholder, callback):
        """25件ずつ選択メニューに分けて並べる（最大4つ）"""
        chunks = [options[i:i + 25] for i in range(0, len(options), 25)][:4]
        for n, chunk in enumerate(chunks):
            sel = discord.ui.Select(
                placeholder=placeholder + (f"（{n + 1}/{len(chunks)}）" if len(chunks) > 1 else ""),
                options=[discord.SelectOption(label=label[:100], value=value, description=(desc[:100] if desc else None)) for value, label, desc in chunk],
                row=n,
            )
            sel.callback = callback(sel)
            self.add_item(sel)

    def build_piece_step(self):
        self.clear_items()
        legal = self._legal()
        self._add_selects(self.session.spec.piece_options(self.session.state, legal), "動かす駒を選ぶ", self._on_piece)

    def build_dest_step(self):
        self.clear_items()
        legal = self._legal()
        self._add_selects(self.session.spec.dest_options(self.session.state, legal, self.piece_key), "どこへ？", self._on_dest)
        back = discord.ui.Button(label="↩ 駒を選び直す", style=discord.ButtonStyle.secondary, row=4)
        back.callback = self._on_back
        self.add_item(back)

    def _on_piece(self, sel):
        async def cb(interaction: discord.Interaction):
            if not await self._check(interaction):
                return
            self.piece_key = sel.values[0]
            self.build_dest_step()
            await interaction.response.edit_message(content=f"✅ {self._label_of_piece()} を選びました。移動先を選んでください。", view=self)
        return cb

    def _label_of_piece(self):
        for value, label, _ in self.session.spec.piece_options(self.session.state, self._legal()):
            if value == self.piece_key:
                return label
        return "駒"

    def _on_dest(self, sel):
        async def cb(interaction: discord.Interaction):
            if not await self._check(interaction):
                return
            self.dest_key = sel.values[0]
            choices = self.session.spec.finish_options(self.session.state, self._legal(), self.piece_key, self.dest_key)
            if not choices:
                return await interaction.response.edit_message(content="その手は指せません。もう一度選んでください。", view=self)
            if len(choices) == 1:
                return await self._commit(interaction, choices[0][1])
            self.clear_items()
            for label, move in choices:
                btn = discord.ui.Button(label=label, style=discord.ButtonStyle.primary)
                btn.callback = self._make_commit(move)
                self.add_item(btn)
            back = discord.ui.Button(label="↩ 選び直す", style=discord.ButtonStyle.secondary)
            back.callback = self._on_back
            self.add_item(back)
            await interaction.response.edit_message(content="成りますか？" if self.session.spec.key == "shogi" else "何に昇格しますか？", view=self)
        return cb

    def _make_commit(self, move):
        async def cb(interaction: discord.Interaction):
            if not await self._check(interaction):
                return
            await self._commit(interaction, move)
        return cb

    async def _on_back(self, interaction: discord.Interaction):
        if not await self._check(interaction):
            return
        self.piece_key = self.dest_key = None
        self.build_piece_step()
        await interaction.response.edit_message(content="動かす駒を選んでください。", view=self)

    async def _check(self, interaction):
        s = self.session
        if s.finished or sessions.get(s.key()) is not s:
            await interaction.response.edit_message(content="この対局は終わっています。", view=None)
            return False
        if interaction.user.id != s.current_player_id:
            await interaction.response.send_message("今はあなたの番ではありません。", ephemeral=True)
            return False
        return True

    async def _commit(self, interaction: discord.Interaction, move):
        s = self.session
        self.stop()
        await interaction.response.edit_message(content="✅ 指しました。", view=None)
        channel = interaction.channel if not s.is_dm else (common._bot_instance.get_channel(s.channel_id) or interaction.channel)
        async with s.lock:
            if s.finished or interaction.user.id != s.current_player_id:
                return
            side = s.spec.side_names[0 if s.current_is_first else 1]
            ok = await play_move(channel, s, move, f"{side} <@{interaction.user.id}>")
            if not ok:
                await interaction.followup.send("その手は指せませんでした（盤面が変わった可能性があります）。", ephemeral=True)


class ConfirmResignView(discord.ui.View):
    def __init__(self, session: BoardSession, user_id: int):
        super().__init__(timeout=60)
        self.session = session
        self.user_id = user_id

    @discord.ui.button(label="🏳️ 投了する", style=discord.ButtonStyle.danger)
    async def confirm(self, interaction: discord.Interaction, button: discord.ui.Button):
        s = self.session
        if interaction.user.id != self.user_id:
            return await interaction.response.send_message("あなた専用の確認画面ではありません。", ephemeral=True)
        self.stop()
        if s.finished:
            return await interaction.response.edit_message(content="この対局は終わっています。", view=None)
        await interaction.response.edit_message(content="🏳️ 投了しました。", view=None)
        winner = 2 if (s.is_ai or self.user_id == s.first_id) else 1
        channel = interaction.channel if not s.is_dm else (common._bot_instance.get_channel(s.channel_id) or interaction.channel)
        async with s.lock:
            await end_game(channel, s, winner, "投了")

    @discord.ui.button(label="キャンセル", style=discord.ButtonStyle.secondary)
    async def cancel(self, interaction: discord.Interaction, button: discord.ui.Button):
        if interaction.user.id != self.user_id:
            return await interaction.response.send_message("あなた専用の確認画面ではありません。", ephemeral=True)
        self.stop()
        await interaction.response.edit_message(content="対局を続けます。", view=None)


class MoveRequestView(discord.ui.View):
    def __init__(self, session: BoardSession):
        super().__init__(timeout=None)
        self.session = session

    @discord.ui.button(label="♟️ 手を選ぶ", style=discord.ButtonStyle.primary)
    async def select_move(self, interaction: discord.Interaction, button: discord.ui.Button):
        s = self.session
        if s.finished or sessions.get(s.key()) is not s:
            return await interaction.response.send_message("この対局は終わっています。", ephemeral=True)
        if interaction.user.id != s.current_player_id:
            return await interaction.response.send_message("今はあなたの番ではありません。", ephemeral=True)
        await interaction.response.send_message("動かす駒を選んでください。", view=MoveSelectView(s), ephemeral=True)

    @discord.ui.button(label="🏳️ 投了", style=discord.ButtonStyle.danger)
    async def resign(self, interaction: discord.Interaction, button: discord.ui.Button):
        s = self.session
        if s.finished:
            return await interaction.response.send_message("この対局は終わっています。", ephemeral=True)
        if interaction.user.id not in s.players():
            return await interaction.response.send_message("この対局のプレイヤーではありません。", ephemeral=True)
        text = "本当に投了しますか？" + ("\n※賭け金は没収されます。" if s.bet else "") if s.is_ai else "本当に投了しますか？相手の勝ちになります。"
        await interaction.response.send_message(text, view=ConfirmResignView(s, interaction.user.id), ephemeral=True)
