"""ショップ・両替・ダブり売却のコマンド。"""
import discord
import database
from discord import app_commands
from doumori import db

from .common import ALL_CREATURES, base_embed, currency_name, defer, send
from .views import ShopView, ExchangeView


class ShopCommands:
    """ショップ・両替・ダブり売却のコマンド。"""

    async def shop_prices(self, guild_id: int) -> tuple[int, int, int]:
        s = await db.get_settings(guild_id)
        return (max(1, db.as_int(s.get("miles_per_ticket"), 100)),
                max(1, db.as_int(s.get("fishing_rod_price"), 1)),
                max(1, db.as_int(s.get("bug_net_price"), 1)))

    async def shop_state(self, guild_id: int, user_id: int, notice: str = ""):
        rate, rod_price, net_price = await self.shop_prices(guild_id)
        user = await db.get_user(guild_id, user_id)
        miles = (await db.get_user_miles(guild_id, user_id))["miles"] or 0
        rods = await db.get_item_count(guild_id, user_id, "fishing_rod")
        nets = await db.get_item_count(guild_id, user_id, "bug_net")
        tickets = user["tickets"] or 0
        intro = ("所持している **マイルポイント** でチケットを購入したり、**図鑑チケット** を使って採集道具と交換できます！\n"
                 "※道具は1回使用すると消費されます。")
        embed = base_embed("🏪 タヌキ商店＆案内所 - ショップ", f"{notice}\n\n{intro}" if notice else intro)
        embed.add_field(name="💰 残高情報", value=f"・🌟 **所持マイル**: **{miles:,}** pt\n・🎫 **所持チケット**: **{tickets}** 枚", inline=False)
        embed.add_field(name="🎫 チケット購入 (マイル交換)", value=f"・図鑑チケット ×1 ({rate}pt)\n・図鑑チケット ×5 ({rate * 5}pt)", inline=True)
        embed.add_field(name="🎒 採集道具 (チケット交換)",
                        value=f"・🐟 つりざお ({rod_price}枚) [所持: **{rods}** 本]\n・🦋 虫取り網 ({net_price}枚) [所持: **{nets}** 本]", inline=True)
        return embed, {"rate": rate, "rod_price": rod_price, "net_price": net_price, "miles": miles, "tickets": tickets}

    @app_commands.command(name="ショップ", description="マイルでチケットを購入したり、チケットで道具（つりざお・虫取り網）を交換します🏪")
    @app_commands.guild_only()
    async def shop_cmd(self, interaction: discord.Interaction):
        if await self.guard(interaction):
            await self.do_shop(interaction)

    async def do_shop(self, interaction: discord.Interaction):
        await defer(interaction, True)
        view = ShopView(self, interaction.user.id, interaction.guild.id)
        embed, state = await self.shop_state(interaction.guild.id, interaction.user.id)
        view.buy1.label, view.buy5.label = f"🎫 チケット×1購入 ({state['rate']}pt)", f"🎫 チケット×5購入 ({state['rate'] * 5}pt)"
        view.rod.label, view.net.label = f"🐟 つりざおを交換 ({state['rod_price']}枚)", f"🦋 虫取り網を交換 ({state['net_price']}枚)"
        view.buy1.disabled = state["miles"] < state["rate"]
        view.buy5.disabled = state["miles"] < state["rate"] * 5
        view.rod.disabled = state["tickets"] < state["rod_price"]
        view.net.disabled = state["tickets"] < state["net_price"]
        view.message = await send(interaction, ephemeral=True, embed=embed, view=view)

    async def exchange_embed(self, guild_id: int, user_id: int, rate: int, notice: str = ""):
        miles = (await db.get_user_miles(guild_id, user_id))["miles"] or 0
        tickets = (await db.get_user(guild_id, user_id))["tickets"] or 0
        body = f"・🌟 **{rate} マイル** ➔ 🎫 **図鑑チケット ×1**\n\n下のボタンを押すと指定枚数に両替できます。"
        if not notice:
            body = "マイルポイントを図鑑チケットに両替します！\n\n" + body + "\n*(※任意の枚数は `/両替 amount:[枚数]`)*"
        embed = base_embed("🔀 案内所両替所 - マイル両替", f"{notice}\n\n{body}" if notice else body, "#3498DB")
        embed.add_field(name="🌟 所持マイル", value=f"**{miles:,}** pt", inline=True)
        embed.add_field(name="🎫 所持チケット", value=f"**{tickets}** 枚", inline=True)
        return embed, miles

    @app_commands.command(name="両替", description="マイルポイントを図鑑チケットに両替します🔀")
    @app_commands.describe(amount="両替するチケット枚数（省略するとボタンで選べます）")
    @app_commands.guild_only()
    async def exchange_cmd(self, interaction: discord.Interaction, amount: app_commands.Range[int, 1, 1000] = None):
        if await self.guard(interaction):
            await self.do_exchange(interaction, amount)

    async def do_exchange(self, interaction: discord.Interaction, amount: int | None):
        await defer(interaction, True)
        guild_id, user_id = interaction.guild.id, interaction.user.id
        rate = (await self.shop_prices(guild_id))[0]
        if amount:
            result = await db.buy_tickets_with_miles(guild_id, user_id, amount, rate)
            if not result["success"]:
                await send(interaction, ephemeral=True, embed=base_embed(
                    "⚠️ マイルポイント不足",
                    f"図鑑チケット **{amount}** 枚と両替するには **{result['needed']:,}** pt が必要です。\n"
                    f"（現在の所持マイル: **{result['current']:,}** pt）", "#E74C3C"))
                return
            embed = base_embed("🔀 マイル両替完了！",
                               f"**{result['spent']:,}** pt を両替して、**図鑑チケット ×{result['count']}** を入手しました！")
            embed.add_field(name="🎫 所持チケット", value=f"**{result['new_tickets']}** 枚", inline=True)
            embed.add_field(name="🌟 所持マイル", value=f"**{result['new_miles']:,}** pt", inline=True)
            await send(interaction, ephemeral=True, embed=embed)
            return
        embed, miles = await self.exchange_embed(guild_id, user_id, rate)
        view = ExchangeView(self, user_id, guild_id, rate, miles)
        view.message = await send(interaction, ephemeral=True, embed=embed, view=view)

    @app_commands.command(name="売却", description="重複した生き物（2匹目以降）を売却して鯖内通貨に換金します💰")
    @app_commands.guild_only()
    async def sell_cmd(self, interaction: discord.Interaction):
        if await self.guard(interaction):
            await self.do_sell(interaction)

    async def do_sell(self, interaction: discord.Interaction):
        await defer(interaction, True)
        guild_id, user_id = interaction.guild.id, interaction.user.id
        currency = currency_name(self.bot, guild_id)
        rows = await db.take_duplicates(guild_id, user_id)
        if not rows:
            await send(interaction, ephemeral=True, embed=base_embed(
                "💰 たぬき売却処 - 売却アイテムなし",
                "売却できる重複した生き物（2匹以上捕まえた生き物）がありません！\n`/釣り` や `/虫捕り` でたくさん採集しましょう！",
                "#E74C3C"))
            return
        s = await db.get_settings(guild_id)
        multiplier = db.as_int(s.get("sell_price_shiny_multiplier"), 5)
        total = sold = 0
        for r in rows:
            info = ALL_CREATURES.get(r["creature_id"])
            if not info:
                continue
            base = db.as_int(s.get(f"sell_price_{info['rarity'].lower()}"), 100)
            unit = base * multiplier if r["has_shiny"] else base
            excess = r["old_count"] - 1
            total += unit * excess
            sold += excess
        if total > 0:
            await database.add_balance(guild_id, user_id, total)
        balance = await database.get_balance(guild_id, user_id)
        embed = base_embed("💰 たぬき売却処 - 売却完了！",
                           f"重複した生き物 **合計 {sold} 匹** を売却し、**{total:,}** {currency} を手に入れました！🪙", "#F1C40F")
        embed.add_field(name=f"🪙 鯖内通貨 ({currency}残高)", value=f"**{balance:,}** {currency}", inline=False)
        await send(interaction, ephemeral=True, embed=embed)
