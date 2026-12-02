"""どう森機能（doumori リポジトリの「どうぶつの森林 Bot」を ManyBot に移植したもの）

浮上（VC・チャット）でチケット → ショップで道具 → 釣り・虫捕りで図鑑 → ダブりを売却して鯖内通貨、
マイル・デイリーミッション・階級・住民カード・総合操作パネルなど。

- データはサーバーごとのDB（database.get_pool）。テーブルは doumori/db.py が自動作成する
- サーバーごとに「どう森機能」を ON にしたサーバーだけで動く（ダッシュボードの どう森BOT → 基本設定）
- 売却で得られる通貨は ManyBot の鯖内通貨（users.balance）

役割ごとにファイルを分けている。bot.py からは今までどおり "cogs.doumori" として読み込む。
"""
import time
import discord
from discord.ext import commands
from doumori import db

from .common import (  # noqa: F401
    FOOTER,
    ALL_CREATURES,
    CATEGORY,
    RARITY_COLORS,
    SLOT_EMOJIS,
    DISABLED_MESSAGE,
    color_of,
    base_embed,
    progress_bar,
    currency_name,
    _strip_symbols,
    resolve_rank,
    check_permission,
    defer,
    send,
    resident_card_embed,
    award_completion_role,
)
from .panel import (  # noqa: F401
    PANEL_BUTTONS,
    PANEL_CUSTOM_ID,
    DoumoriPanelView,
    build_panel_embed,
)
from .views import (  # noqa: F401
    ApproveMissionButton,
    done_button,
    OwnerView,
    BookView,
    ShopView,
    ExchangeView,
    DiyModal,
)
from .settings_ui import (  # noqa: F401
    _roles_text,
    _channel_text,
    DEST_LABELS,
    ROLE_SETTINGS,
    SettingsPanelView,
)
from .gathering import GatheringCommands
from .shop import ShopCommands
from .profile import ProfileCommands
from .ranks import RankCommands
from .missions import MissionCommands
from .admin import AdminCommands
from .activity import ActivityTracking


# ───────────────────────── Cog ─────────────────────────
class Doumori(GatheringCommands, ShopCommands, ProfileCommands, RankCommands, MissionCommands,
              AdminCommands, ActivityTracking, commands.Cog):
    """どう森機能の Cog。コマンドは機能ごとのファイル（gathering・shop など）の部品クラスに書いてある。"""

    def __init__(self, bot: commands.Bot):
        self.bot = bot
        self.vc_join_times: dict[tuple[int, int], float] = {}
        self.chat_cooldowns: dict[tuple[int, int], float] = {}
        self.last_channels: dict[tuple[int, int], int] = {}
        self._enabled_cache: dict[int, tuple[bool, float]] = {}

    async def cog_load(self):
        self.bot.add_view(DoumoriPanelView())
        self.bot.add_dynamic_items(ApproveMissionButton)

    async def cog_unload(self):
        self.bot.remove_dynamic_items(ApproveMissionButton)

    # ── 有効チェック ──
    async def enabled(self, guild_id: int, cached: bool = False) -> bool:
        if cached:
            hit = self._enabled_cache.get(guild_id)
            if hit and time.monotonic() - hit[1] < 60:
                return hit[0]
        value = await db.is_enabled(guild_id)
        self._enabled_cache[guild_id] = (value, time.monotonic())
        return value

    async def guard(self, interaction: discord.Interaction) -> bool:
        if not interaction.guild:
            await send(interaction, ephemeral=True, content="サーバー内で使ってください。")
            return False
        if not await self.enabled(interaction.guild.id):
            await send(interaction, ephemeral=True, content=DISABLED_MESSAGE)
            return False
        return True

    # ── パネルのボタン ──
    async def run_panel_action(self, interaction: discord.Interaction, key: str):
        if not await self.guard(interaction):
            return
        try:
            if key == "diy":
                await interaction.response.send_modal(DiyModal(self))
                return
            if key in ("fish", "bug"):
                await self.do_gather(interaction, key, ephemeral=True)
            elif key in ("fishbook", "bugbook"):
                await self.do_book(interaction, key[:-4])
            else:
                handler = {
                    "shop": self.do_shop, "miles": self.do_miles, "mission": self.do_mission,
                    "rankup": self.do_rankup, "exchange": self.do_exchange, "sell": self.do_sell,
                    "card": self.do_card, "profile": self.do_profile, "leaderboard": self.do_leaderboard,
                    "help": self.do_help,
                }[key]
                if key == "rankup":
                    await handler(interaction, ephemeral=True)
                elif key in ("card", "profile"):
                    await handler(interaction, None)
                elif key == "exchange":
                    await handler(interaction, None)
                elif key == "leaderboard":
                    await handler(interaction, ephemeral=True)
                else:
                    await handler(interaction)
        except Exception as e:
            print(f"[Doumori] panel action {key} failed: {e!r}")
            try:
                await send(interaction, ephemeral=True, content=f"❌ 操作処理中にエラーが発生しました: `{e}`")
            except discord.HTTPException:
                pass


async def setup(bot):
    await bot.add_cog(Doumori(bot))
