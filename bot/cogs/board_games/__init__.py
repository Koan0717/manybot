"""cogs/board_games.py
チェス・将棋の Cog（オセロ cogs/othello.py と同じ流れ）
パネル → PvP（相手を選んで招待）/ AI対戦（DM・6段階）→ 盤面画像 → 手を選ぶ → 終局・賭け精算・戦績

役割ごとにファイルを分けている。bot.py からは今までどおり "cogs.board_games" として読み込む。
Cog の起動時に覚える Bot は `common._bot_instance`、進行中の対局は `common.sessions` にある。
"""
import time
import discord
from discord.ext import commands, tasks
import database

from . import common
from .common import (  # noqa: F401
    sessions,
    LEVEL_NAMES,
    IDLE_LIMIT_SEC,
    _truthy,
)
from .specs import (  # noqa: F401
    CHESS_NAMES,
    CHESS_PROMO,
    ChessSpec,
    SHOGI_NAMES,
    ShogiSpec,
    SPECS,
)
from .play import (  # noqa: F401
    BoardSession,
    _currency,
    show_board,
    start_game,
    play_move,
    end_game,
    _get_session,
    MoveSelectView,
    ConfirmResignView,
    MoveRequestView,
)
from .lobby import (  # noqa: F401
    BetModal,
    DifficultyView,
    _reply,
    _start_ai,
    OpponentSelectView,
    _pick_game_channel,
    InviteBetModal,
    _send_invitation,
    InvitationView,
    make_panel_view,
    panel_embed,
    _panel_pvp,
    _panel_ai,
    _panel_stats,
    ChessPanelView,
    ShogiPanelView,
)


class BoardGamesCog(commands.Cog):
    def __init__(self, bot):
        self.bot = bot
        common._bot_instance = bot

    async def cog_load(self):
        self.bot.add_view(ChessPanelView())
        self.bot.add_view(ShogiPanelView())
        self.idle_check.start()
        self._presence_synced = False

    # ------------------------------------------------------------
    # アクティビティ・Web のボードゲーム連携
    #  - voice_presence: 誰がどの通話にいるか（アクティビティで「この通話にいる人」を出すため）
    #  - activity_join_intents: 招待の「アクティビティで参加」を押した人を、起動後にその対局へ案内するため
    # ------------------------------------------------------------
    async def _ensure_tables(self, guild_id: int):
        pool = await database.get_pool(guild_id)
        async with pool.acquire() as conn:
            await conn.execute("""
                CREATE TABLE IF NOT EXISTS voice_presence (
                    guild_id BIGINT NOT NULL,
                    user_id BIGINT NOT NULL,
                    channel_id BIGINT NOT NULL,
                    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                    PRIMARY KEY (guild_id, user_id)
                )
            """)
            await conn.execute("""
                CREATE TABLE IF NOT EXISTS activity_join_intents (
                    guild_id BIGINT NOT NULL,
                    user_id BIGINT NOT NULL,
                    game_id TEXT NOT NULL,
                    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                    PRIMARY KEY (guild_id, user_id)
                )
            """)
        return pool

    @commands.Cog.listener()
    async def on_ready(self):
        if self._presence_synced:
            return
        self._presence_synced = True
        for guild in self.bot.guilds:
            try:
                pool = await self._ensure_tables(guild.id)
                async with pool.acquire() as conn:
                    await conn.execute("DELETE FROM voice_presence WHERE guild_id = $1", guild.id)
                    for vc in list(guild.voice_channels) + list(guild.stage_channels):
                        for m in vc.members:
                            if not m.bot:
                                await conn.execute(
                                    "INSERT INTO voice_presence (guild_id, user_id, channel_id) VALUES ($1, $2, $3) "
                                    "ON CONFLICT (guild_id, user_id) DO UPDATE SET channel_id = EXCLUDED.channel_id, updated_at = NOW()",
                                    guild.id, m.id, vc.id)
            except Exception as e:
                print(f"[board_games] voice_presence sync failed ({guild.id}): {e}")

    @commands.Cog.listener()
    async def on_voice_state_update(self, member: discord.Member, before, after):
        if member.bot or before.channel == after.channel:
            return
        try:
            pool = await self._ensure_tables(member.guild.id)
            async with pool.acquire() as conn:
                if after.channel:
                    await conn.execute(
                        "INSERT INTO voice_presence (guild_id, user_id, channel_id) VALUES ($1, $2, $3) "
                        "ON CONFLICT (guild_id, user_id) DO UPDATE SET channel_id = EXCLUDED.channel_id, updated_at = NOW()",
                        member.guild.id, member.id, after.channel.id)
                else:
                    await conn.execute("DELETE FROM voice_presence WHERE guild_id = $1 AND user_id = $2", member.guild.id, member.id)
        except Exception as e:
            print(f"[board_games] voice_presence update failed: {e}")

    @commands.Cog.listener()
    async def on_interaction(self, interaction: discord.Interaction):
        """Web の招待メッセージの「アクティビティで参加」ボタン（custom_id: bgjoin:<guild_id>:<game_id>）"""
        if interaction.type != discord.InteractionType.component:
            return
        custom_id = (interaction.data or {}).get("custom_id", "")
        if not custom_id.startswith("bgjoin:"):
            return
        try:
            _, guild_id, game_id = custom_id.split(":", 2)
            guild_id = int(guild_id)
        except ValueError:
            return
        try:
            pool = await self._ensure_tables(guild_id)
            async with pool.acquire() as conn:
                await conn.execute(
                    "INSERT INTO activity_join_intents (guild_id, user_id, game_id) VALUES ($1, $2, $3) "
                    "ON CONFLICT (guild_id, user_id) DO UPDATE SET game_id = EXCLUDED.game_id, created_at = NOW()",
                    guild_id, interaction.user.id, game_id)
        except Exception as e:
            print(f"[board_games] join intent save failed: {e}")
        # その場でアクティビティを起動する（起動できない場所ではやり方を案内する）
        try:
            await interaction.response.launch_activity()
        except Exception as e:
            print(f"[board_games] launch_activity failed: {e}")
            try:
                if not interaction.response.is_done():
                    await interaction.response.send_message(
                        "ここではアクティビティを起動できませんでした。\n"
                        "サーバーのボイスチャンネルに入って、アプリ（🚀 アクティビティ）からこのBotを起動してください。"
                        "起動すると、そのまま対局に参加できます。",
                        ephemeral=True,
                    )
            except Exception:
                pass

    def cog_unload(self):
        self.idle_check.cancel()

    @tasks.loop(minutes=1)
    async def idle_check(self):
        """10分間手が進まない対局は、手番の人の時間切れ負け（AI対戦は投了扱い）"""
        now = time.time()
        for s in list(sessions.values()):
            if s.finished or now - s.last_activity < IDLE_LIMIT_SEC:
                continue
            channel = self.bot.get_channel(s.channel_id)
            if channel is None:
                try:
                    channel = await self.bot.fetch_channel(s.channel_id)
                except Exception:
                    sessions.pop(s.key(), None)
                    continue
            winner = 2 if s.current_is_first else 1
            try:
                async with s.lock:
                    await end_game(channel, s, winner, "時間切れ")
            except Exception as e:
                print(f"[ERROR] board_games idle_check: {e}")

    @idle_check.before_loop
    async def before_idle(self):
        await self.bot.wait_until_ready()

    @commands.command(name="boardgame_end")
    async def force_end(self, ctx: commands.Context):
        """管理者: このチャンネルのチェス・将棋の対局を強制終了（賭け金は返金）"""
        if not ctx.author.guild_permissions.administrator:
            return await ctx.send("このコマンドは管理者専用です。", delete_after=5)
        ended = 0
        for game in SPECS:
            s = sessions.pop((game, ctx.guild.id, ctx.channel.id), None)
            if not s:
                continue
            s.finished = True
            ended += 1
            if s.bet > 0:
                for uid in s.players():
                    try:
                        await database.add_balance(ctx.guild.id, uid, s.bet)
                    except Exception as e:
                        print(f"[ERROR] boardgame_end 返金: {e}")
        await ctx.send("🛑 対局を強制終了しました。賭け金は返金しました。" if ended else "このチャンネルで進行中の対局はありません。")


async def setup(bot):
    await bot.add_cog(BoardGamesCog(bot))
