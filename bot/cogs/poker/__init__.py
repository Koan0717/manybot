"""cogs/poker.py
ポーカー（テキサスホールデム）の Cog。ルールと AI は poker_engine.py。

パネル
 ├ 👥 みんなで遊ぶ: 募集（ロビー）を作る → VCにいる人・招待した人などが参加（自分を含めて最大10人）→ 開始
 │                   賭けONなら全員が同じ参加費を払い、それがそのままチップになる（終了時に残ったチップを通貨で受け取る）
 ├ 🤖 AIと1対1:    DM で AI と対戦（レベル1〜6）。賭けONでレベル4以上なら、持ち込んだ通貨がそのままチップになる
 │                   （AI も同じ額から始め、終了時・席を立ったときに残ったチップを通貨で受け取る）
 │                   賭けOFF・レベル3以下は設定のチップで遊び、通貨は動かない
 └ 📊 自分の戦績

役割ごとにファイルを分けている。bot.py からは今までどおり "cogs.poker" として読み込む。
Cog の起動時に覚える Bot は `common._bot`、進行中の卓とロビーは `common.games`・`common.lobbies` にある。
"""
import time
from discord.ext import commands, tasks

from . import common
from .common import (  # noqa: F401
    PREFIX,
    AI_UID,
    AI_MAX_LEVEL,
    LEVEL_NAMES,
    LOBBY_LIMIT_SEC,
    NEXT_HAND_DELAY,
    AI_THINK_SEC,
    COLOR,
    games,
    lobbies,
    _truthy,
    _int_setting,
    _currency,
    table_config,
    _reply,
)
from .table import (  # noqa: F401
    PokerGame,
    _player_line,
    table_embed,
    RaiseModal,
    TableView,
    interaction_host_can_end,
    ConfirmView,
    _name,
    do_action,
    refresh,
    ai_turn,
    after_action,
    result_embed,
    hand_finished,
    _next_hand_later,
    cash_out,
    _record,
    finish_game,
)
from .lobby import (  # noqa: F401
    BetModal,
    DifficultyView,
    start_ai_game,
    Lobby,
    lobby_embed,
    LobbyView,
    InviteSelectView,
    LobbyBuyinModal,
    _pick_channel,
    open_lobby,
    start_pvp_game,
    panel_embed,
    PokerPanelView,
)


class PokerCog(commands.Cog):
    def __init__(self, bot):
        self.bot = bot
        common._bot = bot

    async def cog_load(self):
        self.bot.add_view(PokerPanelView())
        self.watch.start()

    def cog_unload(self):
        self.watch.cancel()

    @tasks.loop(seconds=3)
    async def watch(self):
        """持ち時間切れ（チェックできればチェック、できなければフォールド）と、古い募集の片付け"""
        now = time.time()
        for g in list(games.values()):
            t = g.table
            cur = t.current_player()
            if g.finished or not cur or cur.uid == AI_UID or t.street not in ("preflop", "flop", "turn", "river") or now < g.deadline:
                continue
            try:
                async with g.lock:
                    cur = t.current_player()
                    if g.finished or not cur or cur.uid == AI_UID or now < g.deadline:
                        continue
                    n = g.timeouts.get(cur.uid, 0) + 1
                    g.timeouts[cur.uid] = n
                    if n >= 3 and g.mode == "ai":
                        await g.channel.send("⌛ 3回続けて時間切れになったため、降参扱いになりました。")
                        await finish_game(g, resigned=True)
                        continue
                    o = t.options()
                    # 3回続けて時間切れの人は席を離れたとみなして、フォールドして退席
                    check = o["can_check"] and n < 3
                    t.act(cur.uid, "check" if check else "fold")
                    if n >= 3:
                        cur.leaving = True
                    try:
                        msg = f"⌛ <@{cur.uid}> が時間切れのため{'チェック' if check else 'フォールド'}しました。"
                        if n >= 3:
                            msg += "（3回続けて時間切れのため、このハンドの後で退席になります）"
                        await g.channel.send(msg, delete_after=60)
                    except Exception:
                        pass
                    await after_action(g)
            except Exception as e:
                print(f"[poker] watch error: {e}")
        for key, lb in list(lobbies.items()):
            if lb.closed or now - lb.created > LOBBY_LIMIT_SEC:
                lobbies.pop(key, None)
                if not lb.closed:
                    lb.closed = True
                    try:
                        if lb.message:
                            await lb.message.edit(content="⌛ 募集の期限が切れました。", embed=None, view=None)
                    except Exception:
                        pass

    @watch.before_loop
    async def before_watch(self):
        await self.bot.wait_until_ready()

    @commands.command(name="poker_end")
    async def force_end(self, ctx: commands.Context):
        """管理者: このチャンネルのポーカーを強制終了（その時点のチップで精算）"""
        if not ctx.guild or not ctx.author.guild_permissions.administrator:
            return await ctx.send("このコマンドは管理者専用です。", delete_after=5)
        g = games.get((ctx.guild.id, ctx.channel.id))
        if not g:
            return await ctx.send("このチャンネルで進行中のポーカーはありません。")
        async with g.lock:
            await finish_game(g)
        await ctx.send("🛑 ポーカーを強制終了しました。")


async def setup(bot):
    await bot.add_cog(PokerCog(bot))
