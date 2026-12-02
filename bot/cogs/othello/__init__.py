"""オセロ（PvP / AI 対戦、賭け、盤面画像、対局用チャンネル）。

役割ごとにファイルを分けている。bot.py からは今までどおり "cogs.othello" として読み込む。
ここから全部の名前を公開しているので、`from cogs.othello import OthelloPanelView` のような使い方もそのままできる。
Cog の起動時に覚える Bot は `common._bot_instance`、進行中の対局は `common.game_sessions` にある。
"""
from discord.ext import commands
import database

from . import common
from .common import (  # noqa: F401
    game_sessions,
)
from .engine import (  # noqa: F401
    WEIGHT_TABLE,
    LEVEL6_TIME_LIMIT,
    LEVEL_NAMES,
    DIRECTIONS,
    OthelloBoard,
    OthelloAI,
)
from .board_image import (  # noqa: F401
    generate_board_image,
)
from .play import (  # noqa: F401
    OthelloSession,
    show_game_board,
    start_game,
    process_turn,
    process_move,
    end_game,
    MoveSelectView,
    ConfirmResignView,
    MoveRequestView,
)
from .lobby import (  # noqa: F401
    BetInputModal,
    DifficultySelectView,
    _start_ai_game,
    OpponentSelectView,
    InviteBetModal,
    _show_vc_check,
    VCCheckView,
    _send_pvp_invitation,
    InvitationView,
    OthelloPanelView,
)


class OthelloCog(commands.Cog):
    """オセロゲーム Cog。"""

    def __init__(self, bot: commands.Bot):
        self.bot = bot
        common._bot_instance = bot

    async def cog_load(self):
        """Cog ロード時に persistent View を登録する。"""
        self.bot.add_view(OthelloPanelView())

    @commands.command(name="othello_end")
    async def force_end(self, ctx: commands.Context):
        """管理者がゲームを強制終了するコマンド。"""
        if not ctx.author.guild_permissions.administrator:
            return await ctx.send("このコマンドは管理者専用です。", delete_after=5)

        guild_id = ctx.guild.id if ctx.guild else None
        key = (guild_id, ctx.channel.id)

        if key not in game_sessions:
            return await ctx.send("このチャンネルで進行中のゲームはありません。", delete_after=5)

        session = game_sessions.pop(key)

        # 賭け金返金
        if session.bet > 0 and guild_id:
            try:
                await database.add_balance(guild_id, session.black_id, session.bet)
                if not session.is_ai and session.white_id:
                    await database.add_balance(guild_id, session.white_id, session.bet)
            except Exception as e:
                print(f"[ERROR] force_end 返金: {e}")

        await ctx.send("🛑 ゲームを強制終了しました。賭け金は返金されました。")


async def setup(bot: commands.Bot):
    await bot.add_cog(OthelloCog(bot))
