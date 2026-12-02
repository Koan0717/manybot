"""ショップ機能（商品の購入・管理・お問い合わせと、期限切れロールの自動解除）。

役割ごとにファイルを分けている。bot.py からは今までどおり "cogs.shop" として読み込む。
"""
import discord
from discord.ext import commands, tasks
import database
from helpers import send_log

from .item_admin import (  # noqa: F401
    ShopItemDurationModal,
    ShopItemRoleSetupView,
    ShopItemAddModal,
    ShopItemEditModal,
    ShopItemSelect,
    ShopItemSelectView,
    ShopEmployeeView,
)
from .panel import (  # noqa: F401
    ShopInquiryModal,
    ShopPanelView,
)


class ShopCog(commands.Cog):
    def __init__(self, bot):
        self.bot = bot
        self.check_expired_roles.start()

    def cog_unload(self):
        self.check_expired_roles.cancel()

    @tasks.loop(minutes=1)
    async def check_expired_roles(self):
        try:
            expired_items = await database.get_expired_user_items()
            for item in expired_items:
                guild = self.bot.get_guild(item["guild_id"])
                if not guild:
                    try:
                        guild = await self.bot.fetch_guild(item["guild_id"])
                    except Exception:
                        pass
                
                if guild:
                    member = guild.get_member(item["user_id"])
                    if not member:
                        try:
                            member = await guild.fetch_member(item["user_id"])
                        except Exception:
                            pass
                    
                    if member:
                        removed_roles = []
                        for role_id in (item["reward_role_ids"] or []):
                            role = guild.get_role(role_id)
                            if role:
                                try:
                                    await member.remove_roles(role, reason="購入品ロールの期限切れによる剥奪")
                                    removed_roles.append(role.name)
                                except discord.Forbidden:
                                    print(f"[Shop] Failed to remove role {role.name} from {member.display_name} due to permissions.")
                                except Exception as e:
                                    print(f"[Shop] Error removing role {role.name} from {member.display_name}: {e}")
                        
                        # ログの送信
                        if removed_roles:
                            embed = discord.Embed(title="⏰ 特典ロール期限切れ剥奪", color=discord.Color.red())
                            embed.add_field(name="対象者", value=f"{member.mention} (ID: {member.id})", inline=False)
                            embed.add_field(name="剥奪されたロール", value="、".join(removed_roles), inline=False)
                            await send_log(self.bot, guild, "shop", embed)
                            
                await database.mark_user_item_role_removed(item["id"])
        except Exception as e:
            print(f"[Shop] Error in check_expired_roles loop: {e}")

    @check_expired_roles.before_loop
    async def before_check_expired_roles(self):
        await self.bot.wait_until_ready()

    @commands.command(name="shop_panel")
    @commands.has_permissions(administrator=True)
    async def setup_shop_panel(self, ctx):
        embed = discord.Embed(
            title="🛒 ショップフロント",
            description="鯖内の通行証を買うことができる。\n気になることや何か問題等を発見した際にはお問い合わせボタンを押してください",
            color=discord.Color.gold()
        )
        await ctx.send(embed=embed, view=ShopPanelView(self.bot))


async def setup(bot):
    await bot.add_cog(ShopCog(bot))
    bot.add_view(ShopPanelView(bot))
