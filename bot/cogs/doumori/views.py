"""ミッション承認・図鑑・ショップ・両替・DIY の画面。"""
from typing import TYPE_CHECKING

import re
import discord
from doumori import db

if TYPE_CHECKING:  # 型の注釈（cog: "Doumori"）のためだけ。実行時は読み込まない（循環 import になるため）
    from . import Doumori


class ApproveMissionButton(discord.ui.DynamicItem[discord.ui.Button], template=r"doumori:approve:(?P<uid>\d+):(?P<date>\d{4}-\d{2}-\d{2}):(?P<slot>\d+)"):
    """ミッション報告の承認ボタン。Bot が再起動しても押せるよう、対象を custom_id に持たせる"""

    def __init__(self, user_id: int, date_key: str, slot: int, label: str = "✅ 承認する"):
        super().__init__(discord.ui.Button(
            label=label, style=discord.ButtonStyle.success,
            custom_id=f"doumori:approve:{user_id}:{date_key}:{slot}",
        ))
        self.user_id, self.date_key, self.slot = user_id, date_key, slot

    @classmethod
    async def from_custom_id(cls, interaction, item, match: re.Match):
        return cls(int(match["uid"]), match["date"], int(match["slot"]))

    async def callback(self, interaction: discord.Interaction):
        cog = interaction.client.get_cog("Doumori")
        if cog:
            await cog.approve_mission(interaction, self.user_id, self.date_key, self.slot)


def done_button(label: str) -> discord.ui.View:
    view = discord.ui.View()
    view.add_item(discord.ui.Button(label=label, style=discord.ButtonStyle.secondary, disabled=True))
    return view


# ───────────────────────── 本人だけが押せるビュー ─────────────────────────
class OwnerView(discord.ui.View):
    def __init__(self, owner_id: int, timeout: float):
        super().__init__(timeout=timeout)
        self.owner_id = owner_id
        self.message: discord.Message | None = None

    async def interaction_check(self, interaction: discord.Interaction) -> bool:
        if interaction.user.id != self.owner_id:
            await interaction.response.send_message("⚠️ コマンドを実行した本人だけが操作できます。", ephemeral=True)
            return False
        return True

    async def on_timeout(self):
        for item in self.children:
            item.disabled = True
        if self.message:
            try:
                await self.message.edit(view=self)
            except discord.HTTPException:
                pass


class BookView(OwnerView):
    def __init__(self, owner_id: int, pages: list[discord.Embed]):
        super().__init__(owner_id, timeout=120)
        self.pages, self.page = pages, 0
        self._sync()

    def _sync(self):
        self.prev.disabled = self.page == 0
        self.next.disabled = self.page >= len(self.pages) - 1

    @discord.ui.button(label="◀️ 前のページ", style=discord.ButtonStyle.secondary)
    async def prev(self, interaction: discord.Interaction, button: discord.ui.Button):
        self.page = max(0, self.page - 1)
        self._sync()
        await interaction.response.edit_message(embed=self.pages[self.page], view=self)

    @discord.ui.button(label="次のページ ▶️", style=discord.ButtonStyle.secondary)
    async def next(self, interaction: discord.Interaction, button: discord.ui.Button):
        self.page = min(len(self.pages) - 1, self.page + 1)
        self._sync()
        await interaction.response.edit_message(embed=self.pages[self.page], view=self)


class ShopView(OwnerView):
    def __init__(self, cog: "Doumori", owner_id: int, guild_id: int):
        super().__init__(owner_id, timeout=60)
        self.cog, self.guild_id = cog, guild_id

    async def refresh(self, interaction: discord.Interaction, notice: str = ""):
        embed, state = await self.cog.shop_state(self.guild_id, self.owner_id, notice)
        rate, rod_price, net_price = state["rate"], state["rod_price"], state["net_price"]
        self.buy1.label = f"🎫 チケット×1購入 ({rate}pt)"
        self.buy5.label = f"🎫 チケット×5購入 ({rate * 5}pt)"
        self.rod.label = f"🐟 つりざおを交換 ({rod_price}枚)"
        self.net.label = f"🦋 虫取り網を交換 ({net_price}枚)"
        self.buy1.disabled = state["miles"] < rate
        self.buy5.disabled = state["miles"] < rate * 5
        self.rod.disabled = state["tickets"] < rod_price
        self.net.disabled = state["tickets"] < net_price
        if interaction.response.is_done():
            await interaction.edit_original_response(embed=embed, view=self)
        else:
            await interaction.response.edit_message(embed=embed, view=self)
        return embed

    async def _buy_tickets(self, interaction: discord.Interaction, count: int):
        rate = (await self.cog.shop_prices(self.guild_id))[0]
        result = await db.buy_tickets_with_miles(self.guild_id, self.owner_id, count, rate)
        if not result["success"]:
            await interaction.response.send_message(
                f"⚠️ マイルポイントが不足しています！（必要: {result['needed']}pt / 所持: {result['current']}pt）", ephemeral=True)
            return
        await self.refresh(interaction, f"✅ **{result['spent']}** pt を消費して **図鑑チケット ×{result['count']}** を購入しました！")

    async def _buy_item(self, interaction: discord.Interaction, item_id: str):
        _, rod_price, net_price = await self.cog.shop_prices(self.guild_id)
        price = rod_price if item_id == "fishing_rod" else net_price
        if await db.spend_tickets(self.guild_id, self.owner_id, price) is None:
            await interaction.response.send_message("⚠️ 図鑑チケットが不足しています！", ephemeral=True)
            return
        await db.add_item(self.guild_id, self.owner_id, item_id, 1)
        name = "🐟 つりざお" if item_id == "fishing_rod" else "🦋 虫取り網"
        await self.refresh(interaction, f"✅ **{name}** を1つ交換しました！")

    @discord.ui.button(label="🎫 チケット×1購入", style=discord.ButtonStyle.secondary, row=0)
    async def buy1(self, interaction, button):
        await self._buy_tickets(interaction, 1)

    @discord.ui.button(label="🎫 チケット×5購入", style=discord.ButtonStyle.secondary, row=0)
    async def buy5(self, interaction, button):
        await self._buy_tickets(interaction, 5)

    @discord.ui.button(label="🐟 つりざおを交換", style=discord.ButtonStyle.primary, row=1)
    async def rod(self, interaction, button):
        await self._buy_item(interaction, "fishing_rod")

    @discord.ui.button(label="🦋 虫取り網を交換", style=discord.ButtonStyle.success, row=1)
    async def net(self, interaction, button):
        await self._buy_item(interaction, "bug_net")


class ExchangeView(OwnerView):
    def __init__(self, cog: "Doumori", owner_id: int, guild_id: int, rate: int, miles: int):
        super().__init__(owner_id, timeout=60)
        self.cog, self.guild_id, self.rate = cog, guild_id, rate
        for count, style in ((1, discord.ButtonStyle.primary), (5, discord.ButtonStyle.primary), (10, discord.ButtonStyle.secondary)):
            button = discord.ui.Button(label=f"🎫 チケット×{count}に両替 ({rate * count:,}pt)", style=style)
            button.callback = self._make(count)
            self.add_item(button)
        self._sync(miles)

    def _sync(self, miles: int):
        for button, count in zip(self.children, (1, 5, 10)):
            button.disabled = miles < self.rate * count

    def _make(self, count: int):
        async def callback(interaction: discord.Interaction):
            result = await db.buy_tickets_with_miles(self.guild_id, self.owner_id, count, self.rate)
            if result["success"]:
                notice = f"✅ **{result['spent']:,}** pt を両替して **図鑑チケット ×{result['count']}** を入手しました！"
            else:
                notice = f"⚠️ **マイルが不足しています**（必要: {result['needed']:,}pt / 所持: {result['current']:,}pt）"
            embed, miles = await self.cog.exchange_embed(self.guild_id, self.owner_id, self.rate, notice)
            self._sync(miles)
            await interaction.response.edit_message(embed=embed, view=self)
        return callback


class DiyModal(discord.ui.Modal, title="🛠️ DIY作業台 - イベント開催"):
    event_title = discord.ui.TextInput(label="イベントのタイトル", max_length=100)
    details = discord.ui.TextInput(label="開催日時・ルール・内容", style=discord.TextStyle.paragraph, max_length=1500)

    def __init__(self, cog: "Doumori"):
        super().__init__()
        self.cog = cog

    async def on_submit(self, interaction: discord.Interaction):
        await self.cog.do_diy(interaction, str(self.event_title), str(self.details))
