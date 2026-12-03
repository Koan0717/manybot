"""運営向けの機能（/運営・/評価落ち・/銀行員 のコマンドと、DB の診断などの接頭辞コマンド）。

役割ごとにファイルを分けている。bot.py からは今までどおり "cogs.admin" として読み込む。
"""
from discord.ext import commands
from helpers import apply_bot_nicknames

from .evaluation_failure import (  # noqa: F401
    trigger_evaluation_failure,
)
from .ui import (  # noqa: F401
    StickyTemplateModal,
    ReactionRoleAdminView,
    CustomRolePanelSetupModal,
    ServerBuildConfirmView,
)
from .db_report import (  # noqa: F401
    build_db_diagnosis_embed,
    _fmt_totals,
    build_db_compare_embed,
    build_db_merge_embed,
)
from .groups import (  # noqa: F401
    AdminGroup,
    DowngradeGroup,
    BankerGroup,
)


class Admin(commands.Cog):
    def __init__(self, bot):
        self.bot = bot

    async def cog_load(self):
        # コマンドグループの追加
        self.bot.tree.add_command(AdminGroup(self.bot))
        self.bot.tree.add_command(DowngradeGroup(self.bot))
        self.bot.tree.add_command(BankerGroup(self.bot))

    async def cog_unload(self):
        self.bot.tree.remove_command("運営")
        self.bot.tree.remove_command("評価落ち")
        self.bot.tree.remove_command("銀行員")

    # 荒らし対策は antigrief.py に集約し、logging_cog の on_message から実行する

    # --- 招待キャッシュ同期リスナー ---
    @commands.Cog.listener()
    async def on_ready(self):
        await apply_bot_nicknames(self.bot)
        print("[Bot Nicknames] Initialized bot nicknames for all guilds.")


    @commands.command(name="db診断", aliases=["dbcheck", "db_check"])
    @commands.has_permissions(administrator=True)
    async def db_diagnose_prefix(self, ctx, refresh: str = None):
        """スラッシュコマンドの同期を待たずに使えるデータベース診断。

        使い方: !db診断  /  接続先を読み直す場合: !db診断 refresh
        """
        if ctx.guild is None:
            return await ctx.send("サーバー内で実行してください。")
        do_refresh = str(refresh or "").lower() in ("refresh", "true", "1", "再読込")
        try:
            embed = await build_db_diagnosis_embed(ctx.guild.id, refresh=do_refresh)
        except Exception as e:
            return await ctx.send(f"❌ 診断に失敗しました: {e}")
        await ctx.send(embed=embed)

    @commands.command(name="db比較", aliases=["dbcompare", "db_compare"])
    @commands.has_permissions(administrator=True)
    async def db_compare_prefix(self, ctx):
        """マスターDBと専用DBの中身を突き合わせる（読み取りのみ）。"""
        if ctx.guild is None:
            return await ctx.send("サーバー内で実行してください。")
        async with ctx.typing():
            try:
                embed = await build_db_compare_embed(ctx.guild.id)
            except Exception as e:
                return await ctx.send(f"❌ 比較に失敗しました: {e}")
        await ctx.send(embed=embed)

    @commands.command(name="db統合", aliases=["dbmerge", "db_merge"])
    @commands.has_permissions(administrator=True)
    async def db_merge_prefix(self, ctx, strategy: str = "max", confirm: str = None):
        """分裂したデータを専用DBに統合する。

        使い方:
          !db統合 max          下見のみ（書き込まない）
          !db統合 max 実行      実際に統合する
        統合方法: max / master / dedicated
        """
        if ctx.guild is None:
            return await ctx.send("サーバー内で実行してください。")
        strategy = (strategy or "max").lower()
        if strategy not in ("max", "master", "dedicated"):
            return await ctx.send("統合方法は max / master / dedicated のいずれかを指定してください。")
        dry_run = str(confirm or "").lower() not in ("実行", "run", "yes", "confirm", "true")
        async with ctx.typing():
            try:
                embed = await build_db_merge_embed(ctx.guild.id, strategy, dry_run)
            except Exception as e:
                return await ctx.send(f"❌ 統合に失敗しました: {e}")
        await ctx.send(embed=embed)

    @commands.command(name="sync")
    @commands.has_permissions(administrator=True)
    async def sync_commands(self, ctx):
        await ctx.send("コマンドを同期しています...")
        try:
            self.bot.tree.copy_global_to(guild=ctx.guild)
            synced = await self.bot.tree.sync(guild=ctx.guild)
            await ctx.send(f"このサーバーに {len(synced)} 個のコマンドを同期しました！\n※これで即座にDiscordへ反映されるはずです。")
        except Exception as e:
            await ctx.send(f"同期中にエラーが発生しました: {e}")


async def setup(bot):
    await bot.add_cog(Admin(bot))
