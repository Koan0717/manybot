"""卓の進行（手番・AI・精算）と卓の画面。"""
import asyncio
import time
import discord
import database
import poker_engine as pe

from .common import AI_THINK_SEC, AI_UID, COLOR, LEVEL_NAMES, NEXT_HAND_DELAY, _currency, _reply, games


class PokerGame:
    def __init__(self, mode, guild_id, channel, players, cfg, buyin=0, host_id=None, ai_level=0):
        self.mode = mode                  # "ai" / "pvp"
        self.guild_id = guild_id
        self.channel = channel
        self.cfg = cfg
        # 1人あたりの持ち込み（参加費）。0 でなければチップ＝通貨（持ち込んだ額がそのままチップになる）
        self.buyin = buyin
        self.start = buyin or cfg["start_chips"]  # 最初のチップ
        self.host_id = host_id
        self.ai_level = ai_level
        self.table = pe.PokerTable(players, cfg["sb"], cfg["bb"])
        self.message = None
        self.deadline = 0.0
        self.lock = asyncio.Lock()
        self.finished = False
        self.end_requested = False
        self.timeouts = {}                # uid -> 連続で時間切れになった回数
        self.paid_out = {}                # uid -> 途中で抜けた人に払った額
        self.ai_task = None

    def key(self):
        if self.mode == "ai":
            return ("dm", self.human().uid)
        return (self.guild_id, self.channel.id)

    def human(self):
        return next(p for p in self.table.players if p.uid != AI_UID)

    def player(self, uid):
        i = self.table.seat_of(uid)
        return self.table.players[i] if i >= 0 else None

    @property
    def max_hands(self):
        return self.cfg["ai_max_hands"] if self.mode == "ai" else self.cfg["pvp_max_hands"]


def _player_line(game: PokerGame, idx: int, p: pe.Player) -> str:
    t = game.table
    tags = []
    if idx == t.dealer:
        tags.append("Ⓓ")
    if t.street != "done" and idx == getattr(t, "sb_seat", -1):
        tags.append("SB")
    if t.street != "done" and idx == getattr(t, "bb_seat", -1):
        tags.append("BB")
    status = ""
    if p.leaving and p.stack == 0 and not p.in_hand:
        status = "（退席）"
    elif not p.in_hand:
        status = "（休み）" if p.stack > 0 else "（チップなし）"
    elif p.folded:
        status = "（フォールド）"
    elif p.all_in:
        status = "（オールイン）"
    name = "🤖 AI" if p.uid == AI_UID else f"<@{p.uid}>"
    mark = "▶ " if (t.current == idx and t.street not in ("done", "showdown")) else "　 "
    bet = f" ／ 賭け {p.bet:,}" if p.bet else ""
    return f"{mark}{name} {' '.join(tags)}　💰 {p.stack:,}{bet}{status}"


def table_embed(game: PokerGame) -> discord.Embed:
    t = game.table
    street = pe.STREET_NAMES.get(t.street, "")
    embed = discord.Embed(title=f"🃏 ポーカー　ハンド #{t.hand_no}　{street}", color=COLOR)
    board = pe.cards_text(t.board) if t.board else "🂠 🂠 🂠 🂠 🂠"
    desc = f"**場のカード**\n# {board}\n💰 **ポット: {t.pot():,}**　（ブラインド {t.sb:,}/{t.bb:,}）"
    cur = t.current_player()
    if cur and t.street in ("preflop", "flop", "turn", "river"):
        o = t.options()
        who = "🤖 AI が考えています…" if cur.uid == AI_UID else f"<@{cur.uid}> の番です（<t:{int(game.deadline)}:R> に時間切れ）"
        need = f"　コールに必要: {o['to_call']:,}" if o["to_call"] else ""
        desc += f"\n\n⏳ {who}{need}"
    embed.description = desc
    lines = [_player_line(game, i, p) for i, p in enumerate(t.players) if not (p.leaving and p.stack == 0 and not p.in_hand)]
    embed.add_field(name="プレイヤー", value="\n".join(lines)[:1024] or "—", inline=False)
    if game.mode == "ai":
        me = game.human()
        if me.hole:
            embed.add_field(name="あなたの手札", value=f"## {pe.cards_text(me.hole)}\n{pe.best_hand_name(me.hole + t.board)}", inline=False)
    recent = [x for x in t.log if not x.startswith("—")][-5:]
    if recent:
        embed.add_field(name="直前の行動", value="\n".join(recent)[:1024], inline=False)
    footer = []
    if game.buyin:
        cur = _currency(game.guild_id)
        footer.append(f"チップ＝{cur}（{'持ち込み' if game.mode == 'ai' else '参加費'} {game.buyin:,} {cur}）")
    if game.max_hands:
        footer.append(f"{game.max_hands}ハンドで終了")
    if footer:
        embed.set_footer(text=" ／ ".join(footer))
    return embed


class RaiseModal(discord.ui.Modal):
    amount = discord.ui.TextInput(label="レイズ後の額", max_length=12)

    def __init__(self, game: PokerGame, o: dict):
        verb = "ベット" if o["current_bet"] == 0 else "レイズ"
        super().__init__(title=f"{verb}する額")
        self.game = game
        self.amount.label = f"{verb}後の額（{o['min_raise_to']:,}〜{o['max_raise_to']:,}）"
        self.amount.placeholder = str(o["min_raise_to"])

    async def on_submit(self, interaction: discord.Interaction):
        try:
            amt = int(str(self.amount.value).replace(",", "").strip())
        except ValueError:
            return await interaction.response.send_message("数字を入力してください。", ephemeral=True)
        await do_action(interaction, self.game, "raise", amt)


class TableView(discord.ui.View):
    def __init__(self, game: PokerGame):
        super().__init__(timeout=None)
        self.game = game
        t = game.table
        cur = t.current_player()
        active = cur is not None and t.street in ("preflop", "flop", "turn", "river") and cur.uid != AI_UID
        o = t.options() if active else {}

        if game.mode == "pvp":
            self._btn("🂠 手札を見る", discord.ButtonStyle.secondary, 0, self.show_hand)
        self._btn("🚪 退席" if game.mode == "pvp" else ("🚪 席を立つ" if game.buyin else "🏳️ 降参"), discord.ButtonStyle.secondary, 0, self.leave)
        if game.mode == "pvp" and interaction_host_can_end(game):
            self._btn("⏹ このハンドで終了", discord.ButtonStyle.secondary, 0, self.end_after_hand)
        if not active:
            return
        self._btn("フォールド", discord.ButtonStyle.danger, 1, self._act("fold"))
        if o["can_check"]:
            self._btn("チェック", discord.ButtonStyle.primary, 1, self._act("check"))
        else:
            self._btn(f"コール {o['to_call']:,}", discord.ButtonStyle.primary, 1, self._act("call"))
        if o["can_raise"]:
            self._btn(f"オールイン {o['max_raise_to']:,}", discord.ButtonStyle.danger, 1, self._act("allin"))
            verb = "ベット" if o["current_bet"] == 0 else "レイズ"
            seen = set()
            for label, frac in (("最小", None), ("½ポット", 0.5), ("ポット", 1.0)):
                to = o["min_raise_to"] if frac is None else pe._raise_to(t, o, frac)
                if to in seen or to >= o["max_raise_to"]:
                    continue
                seen.add(to)
                self._btn(f"{verb} {to:,}（{label}）", discord.ButtonStyle.success, 2, self._act("raise", to))
            self._btn(f"{verb}額を入力…", discord.ButtonStyle.success, 2, self.raise_custom)

    def _btn(self, label, style, row, cb):
        b = discord.ui.Button(label=label[:80], style=style, row=row)
        b.callback = cb
        self.add_item(b)

    def _act(self, action, amount=0):
        async def cb(interaction: discord.Interaction):
            await do_action(interaction, self.game, action, amount)
        return cb

    async def raise_custom(self, interaction: discord.Interaction):
        g = self.game
        cur = g.table.current_player()
        if g.finished or not cur or cur.uid != interaction.user.id:
            return await interaction.response.send_message("今はあなたの番ではありません。", ephemeral=True)
        await interaction.response.send_modal(RaiseModal(g, g.table.options()))

    async def show_hand(self, interaction: discord.Interaction):
        p = self.game.player(interaction.user.id)
        if not p:
            return await interaction.response.send_message("この卓のプレイヤーではありません。", ephemeral=True)
        if not p.hole or not p.in_hand:
            return await interaction.response.send_message("このハンドには参加していません。", ephemeral=True)
        t = self.game.table
        text = f"## {pe.cards_text(p.hole)}\n今の役: **{pe.best_hand_name(p.hole + t.board)}**" + ("（フォールド済み）" if p.folded else "")
        await interaction.response.send_message(text, ephemeral=True)

    async def leave(self, interaction: discord.Interaction):
        g = self.game
        p = g.player(interaction.user.id)
        if not p or p.uid == AI_UID:
            return await interaction.response.send_message("この卓のプレイヤーではありません。", ephemeral=True)
        if g.mode == "ai":
            if g.buyin:
                return await interaction.response.send_message(
                    f"席を立ちますか？今のハンドに出したチップは失い、残りのチップをそのまま {_currency(g.guild_id)} で受け取ります。",
                    view=ConfirmView(g, interaction.user.id), ephemeral=True)
            return await interaction.response.send_message("本当に降参しますか？AIの勝ちになります。", view=ConfirmView(g, interaction.user.id), ephemeral=True)
        await interaction.response.send_message(
            "退席しますか？今のハンドはフォールド扱いになり、ハンドが終わった時点のチップで精算します。",
            view=ConfirmView(g, interaction.user.id), ephemeral=True)

    async def end_after_hand(self, interaction: discord.Interaction):
        g = self.game
        if interaction.user.id != g.host_id:
            return await interaction.response.send_message("卓を作った人だけが終了できます。", ephemeral=True)
        g.end_requested = True
        await interaction.response.send_message("⏹ このハンドが終わったら卓を終了して精算します。", ephemeral=True)


def interaction_host_can_end(game: PokerGame) -> bool:
    return game.mode == "pvp" and not game.end_requested


class ConfirmView(discord.ui.View):
    def __init__(self, game: PokerGame, uid: int):
        super().__init__(timeout=60)
        self.game = game
        self.uid = uid

    @discord.ui.button(label="はい", style=discord.ButtonStyle.danger)
    async def yes(self, interaction: discord.Interaction, button: discord.ui.Button):
        self.stop()
        g = self.game
        await interaction.response.edit_message(content="✅ 受け付けました。", view=None)
        if g.finished:
            return
        async with g.lock:
            if g.mode == "ai":
                await finish_game(g, resigned=True)
                return
            p = g.player(self.uid)
            if not p:
                return
            p.leaving = True
            t = g.table
            cur = t.current_player()
            if p.in_hand and not p.folded and t.street in ("preflop", "flop", "turn", "river"):
                if cur and cur.uid == p.uid:
                    t.act(p.uid, "fold")
                    await after_action(g)
                    return
                # 自分の番ではないときは、フォールドしたことにする（番が来たときに飛ばされる）
                p.folded = True
                t.log.append(f"{_name(g, p)} が退席（フォールド）")
                t._check_round(advance=False)
                await after_action(g)
                return
            # 今のハンドに賭けていない（フォールド済み・ハンドの合間）なら、すぐ精算して席を空ける
            await cash_out(g, p, note="退席")
            if t.street != "done":
                await refresh(g)

    @discord.ui.button(label="やめる", style=discord.ButtonStyle.secondary)
    async def no(self, interaction: discord.Interaction, button: discord.ui.Button):
        self.stop()
        await interaction.response.edit_message(content="続けます。", view=None)


def _name(game, p):
    return "AI" if p.uid == AI_UID else p.name


async def do_action(interaction: discord.Interaction, game: PokerGame, action: str, amount: int = 0):
    if game.finished:
        return await _reply(interaction, "この卓は終わっています。")
    cur = game.table.current_player()
    if not cur or cur.uid != interaction.user.id:
        return await _reply(interaction, "今はあなたの番ではありません。")
    async with game.lock:
        cur = game.table.current_player()
        if game.finished or not cur or cur.uid != interaction.user.id:
            return await _reply(interaction, "今はあなたの番ではありません。")
        try:
            game.table.act(cur.uid, action, amount)
        except ValueError as e:
            return await _reply(interaction, f"❌ {e}")
        game.timeouts[cur.uid] = 0
        # ボタンを押したメッセージをそのまま更新する（無駄なメッセージを増やさない）
        if not interaction.response.is_done() and interaction.message and game.message and interaction.message.id == game.message.id:
            try:
                await interaction.response.defer()
            except Exception:
                pass
        else:
            try:
                await interaction.response.defer(ephemeral=True)
            except Exception:
                pass
        await after_action(game)


async def refresh(game: PokerGame):
    """卓のメッセージを今の状態に更新し、手番の締め切りを決める"""
    t = game.table
    cur = t.current_player()
    if cur and t.street in ("preflop", "flop", "turn", "river"):
        game.deadline = time.time() + (game.cfg["turn_sec"] if cur.uid != AI_UID else 120)
    embed = table_embed(game)
    view = TableView(game)
    try:
        if game.message:
            await game.message.edit(embed=embed, view=view)
        else:
            game.message = await game.channel.send(embed=embed, view=view)
    except discord.NotFound:
        game.message = await game.channel.send(embed=embed, view=view)
    except Exception as e:
        print(f"[poker] refresh failed: {e}")
    if cur and cur.uid == AI_UID and t.street in ("preflop", "flop", "turn", "river"):
        # AI が続けて行動する（コール → 次のストリートで最初に行動）ときは、今動いている AI の処理自身から次を予約する
        running = game.ai_task and not game.ai_task.done() and game.ai_task is not asyncio.current_task()
        if not running:
            game.ai_task = asyncio.create_task(ai_turn(game))


async def ai_turn(game: PokerGame):
    await asyncio.sleep(AI_THINK_SEC)
    async with game.lock:
        t = game.table
        cur = t.current_player()
        if game.finished or not cur or cur.uid != AI_UID:
            return
        try:
            action, amount = await asyncio.to_thread(pe.ai_decide, t, AI_UID)
            if action == "check" and not t.options()["can_check"]:
                action = "call"
            t.act(AI_UID, action, amount)
        except Exception as e:
            print(f"[poker] AI error: {e}")
            o = t.options()
            t.act(AI_UID, "check" if o.get("can_check") else "fold")
        await after_action(game)


async def after_action(game: PokerGame):
    """行動のあと: ハンドが終わったら結果を出して次へ、続くなら卓を更新"""
    if game.table.street == "done":
        await hand_finished(game)
    else:
        await refresh(game)


def result_embed(game: PokerGame) -> discord.Embed:
    t = game.table
    res = t.result or {}
    embed = discord.Embed(title=f"🏁 ハンド #{t.hand_no} の結果", color=discord.Color.gold())
    lines = []
    for pr in res.get("pots", []):
        names = "・".join("🤖 AI" if u == AI_UID else f"<@{u}>" for u in pr["winners"])
        hand = f"（{pr['hand']}）" if pr.get("hand") else ""
        lines.append(f"🏆 {names} が **{pr['amount']:,}** を獲得{hand}")
    if not res.get("showdown"):
        lines.append("ほかの全員がフォールドしました。")
    embed.description = "\n".join(lines)
    if t.board:
        embed.add_field(name="場のカード", value=pe.cards_text(t.board), inline=False)
    if res.get("showdown"):
        shown = []
        for uid, (hole, name) in res["hands"].items():
            who = "🤖 AI" if uid == AI_UID else f"<@{uid}>"
            shown.append(f"{who}: {pe.cards_text(hole)}　{name}")
        embed.add_field(name="手札", value="\n".join(shown)[:1024], inline=False)
    return embed


async def hand_finished(game: PokerGame):
    t = game.table
    # 卓のメッセージは消して、結果だけを残す（ハンドごとにメッセージが増えすぎないように）
    try:
        if game.message:
            await game.message.delete()
    except Exception:
        pass
    game.message = None
    try:
        await game.channel.send(embed=result_embed(game))
    except Exception as e:
        print(f"[poker] result send failed: {e}")

    # 退席した人を精算
    if game.mode == "pvp":
        for p in t.players:
            if p.leaving and p.stack > 0:
                await cash_out(game, p, note="退席")
    # 終わりかどうか
    alive = [p for p in t.players if p.stack > 0 and not p.leaving]
    over = len(alive) < 2 or game.end_requested or (game.max_hands and t.hand_no >= game.max_hands)
    if over:
        await finish_game(game)
        return
    # ブラインドを上げる
    up = game.cfg["blind_up"]
    if up and t.hand_no % up == 0:
        t.sb *= 2
        t.bb *= 2
        t.last_raise = t.bb
        try:
            await game.channel.send(f"⏫ ブラインドが **{t.sb:,} / {t.bb:,}** に上がりました。")
        except Exception:
            pass
    asyncio.create_task(_next_hand_later(game))


async def _next_hand_later(game: PokerGame):
    await asyncio.sleep(NEXT_HAND_DELAY)
    async with game.lock:
        if game.finished:
            return
        if not game.table.start_hand():
            await finish_game(game)
            return
        await after_action(game)  # ブラインドだけで全員オールインならそのまま決着する


async def cash_out(game: PokerGame, p: pe.Player, note: str = ""):
    """PvP: 残ったチップをそのまま通貨に戻す（参加費なしならチップを消すだけ）"""
    chips = p.stack
    p.stack = 0
    payout = chips if game.buyin else 0
    game.paid_out[p.uid] = game.paid_out.get(p.uid, 0) + payout
    if payout:
        try:
            await database.add_balance(game.guild_id, p.uid, payout)
        except Exception as e:
            print(f"[poker] cash_out failed: {e}")
    await _record(game, p.uid, chips, payout)
    if note:
        try:
            cur = _currency(game.guild_id)
            money = f"（{payout:,} {cur} を受け取り）" if game.buyin else ""
            await game.channel.send(f"🚪 <@{p.uid}> が{note}しました。チップ {chips:,}{money}")
        except Exception:
            pass


async def _record(game: PokerGame, uid, chips: int, payout: int):
    if not game.guild_id or uid == AI_UID:
        return
    start = game.start
    is_win, is_draw = chips > start, chips == start
    mode = "ai" if game.mode == "ai" else "pvp"
    try:
        await database.record_game_result(game.guild_id, uid, "poker", is_win=is_win, is_draw=is_draw,
                                          bet=game.buyin, payout=payout,
                                          custom_extra={f"{mode}_{'draws' if is_draw else 'wins' if is_win else 'losses'}": 1})
    except Exception as e:
        print(f"[poker] record_game_result failed: {e}")


async def finish_game(game: PokerGame, resigned: bool = False):
    if game.finished:
        return
    game.finished = True
    games.pop(game.key(), None)
    t = game.table
    cur = _currency(game.guild_id)
    try:
        if game.message:
            await game.message.edit(view=None)
    except Exception:
        pass
    embed = discord.Embed(title="🃏 ポーカー終了", color=discord.Color.gold())

    if game.mode == "ai":
        me = game.human()
        ai = game.player(AI_UID)
        if t.street not in ("done", "waiting"):
            if resigned and game.buyin:
                # 通貨チップで席を立った: 今のハンドに出したチップはフォールドしたものとして AI のもの
                ai.stack += t.pot()
            else:
                # 途中のハンドで出していたチップは、出した人に戻して比べる
                for p in t.players:
                    p.stack += p.total_in
            for p in t.players:
                p.total_in = 0
        if game.buyin:
            # 通貨チップ: 持ち込んだ額より増えたら勝ち
            result = "win" if me.stack > game.buyin else "lose" if me.stack < game.buyin else "draw"
        elif resigned:
            result = "lose"
        elif me.stack > ai.stack:
            result = "win"
        elif me.stack < ai.stack:
            result = "lose"
        else:
            result = "draw"
        lv = f"Lv{game.ai_level}（{LEVEL_NAMES.get(game.ai_level)}）"
        left = "（途中で席を立ちました）" if resigned and game.buyin else "（降参）" if resigned else ""
        embed.description = {
            "win": f"🏆🎉 **<@{me.uid}> の勝ち！** AI {lv} に勝利しました{left}",
            "lose": f"🤖 **AI {lv} の勝ち**{left}\n次回のリベンジをお待ちしています！",
            "draw": f"🤝 **引き分け**{left}",
        }[result]
        embed.add_field(name="最終チップ", value=f"あなた {me.stack:,} ／ AI {ai.stack:,}（{t.hand_no}ハンド）", inline=False)
        payout = 0
        if game.buyin:
            # チップ＝通貨: 残ったチップをそのまま受け取る
            payout = me.stack
            diff = payout - game.buyin
            embed.add_field(name="💰 精算", value=f"持ち込み **{game.buyin:,}** → **{payout:,} {cur}**（{'+' if diff >= 0 else ''}{diff:,}）", inline=False)
            if payout:
                try:
                    await database.add_balance(game.guild_id, me.uid, payout)
                except Exception as e:
                    print(f"[poker] AI payout failed: {e}")
            await _record(game, me.uid, me.stack, payout)
        else:
            start = game.start
            chips_for_record = start + 1 if result == "win" else (start if result == "draw" else start - 1)
            await _record(game, me.uid, chips_for_record, payout)
    else:
        # 途中のハンドがあれば出したチップを戻す（強制終了のとき）
        if t.street not in ("done", "waiting"):
            for p in t.players:
                p.stack += p.total_in
                p.total_in = 0
        standings = []
        for p in t.players:
            if p.uid in game.paid_out and p.stack == 0:
                continue
            chips = p.stack
            await cash_out(game, p)
            standings.append((chips, p.uid, game.paid_out.get(p.uid, 0)))
        standings.sort(reverse=True)
        lines = []
        for i, (chips, uid, paid) in enumerate(standings):
            medal = ["🥇", "🥈", "🥉"][i] if i < 3 else f"{i + 1}."
            money = f"　→ {paid:,} {cur}" if game.buyin else ""
            lines.append(f"{medal} <@{uid}>　チップ {chips:,}{money}")
        embed.description = f"{t.hand_no}ハンドで終了しました。\n\n" + "\n".join(lines)
        if game.buyin:
            embed.set_footer(text=f"参加費 {game.buyin:,} {cur}。チップ＝{cur}なので、残ったチップをそのまま受け取りました")
    try:
        await game.channel.send(embed=embed)
    except Exception as e:
        print(f"[poker] finish send failed: {e}")
