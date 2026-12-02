"""設定画面から各ゲームのパネルを設置するボタン。"""
import discord
from helpers import get_setting

from .chinchiro import ChinchiroView
from .coinflip import CoinflipView
from .slot import SlotView
from .blackjack import BlackjackView
from .roulette import RouletteView
from .horse_racing import HORSE_DATA, HorseRacingView


class GamblePanelSetupButton(discord.ui.Button):
    def __init__(self, game_key):
        self.game_key = game_key
        super().__init__(label="🪧 このパネルを設置", style=discord.ButtonStyle.primary, row=4)
        
    async def callback(self, interaction: discord.Interaction):
        if interaction.user != self.view.user:
            return await interaction.response.send_message("操作権限がありません。", ephemeral=True)
            
        channel = interaction.channel
        val = self.game_key
        bot = interaction.client
        
        common_show = get_setting(bot, "GAMBLE_SHOW_STATS", interaction.guild.id)
        game_show = get_setting(bot, f"GAMBLE_{val.upper()}_SHOW_STATS", interaction.guild.id)
        show_stats = (common_show is not False) and (game_show is not False)
        
        if val == "chinchiro":
            embed = discord.Embed(
                title="🎲 チンチロリン",
                description=(
                    "こちらのボタンからチンチロリンをプレイできます。\n\n"
                    "**【配当倍率】**\n"
                    "- **ピンゾロ**: `5.0倍`\n"
                    "- **アラシ**: `3.0倍`\n"
                    "- **シゴロ**: `2.0倍`\n"
                    "- **通常出目**: `1.0倍`\n"
                    "- **ヒフミ**: `支払い2.0倍` (没収)\n\n"
                    "※ カジノ手数料設定が有効な場合、勝利配当から手数料が引かれます。\n"
                    "※ 実際の倍率は設定によって異なる場合があります。"
                ),
                color=discord.Color.dark_green()
            )
            await channel.send(embed=embed, view=ChinchiroView(show_stats=show_stats))
            await interaction.response.send_message("✅ チンチロリンパネルを設置しました。", ephemeral=True)
        elif val == "coinflip":
            embed = discord.Embed(
                title="🪙 コイントス",
                description=(
                    "こちらのボタンからコイントスをプレイできます。\n表か裏かを当ててください。\n\n"
                    "**【配当倍率】**\n"
                    "- **的中**: `2.0倍`\n\n"
                    "※ カジノ手数料設定が有効な場合、勝利配当から手数料が引かれます。\n"
                    "※ 実際の倍率は設定によって異なる場合があります。"
                ),
                color=discord.Color.blue()
            )
            await channel.send(embed=embed, view=CoinflipView(show_stats=show_stats))
            await interaction.response.send_message("✅ コイントスパネルを設置しました。", ephemeral=True)
        elif val == "slot":
            embed = discord.Embed(
                title="🎰 スロット",
                description=(
                    "こちらのボタンからスロットをプレイできます。\n\n"
                    "**【配当倍率】**\n"
                    "- **7️⃣7️⃣7️⃣**: `10.0倍`\n"
                    "- **⭐⭐⭐**: `5.0倍`\n"
                    "- **その他絵柄3つ揃い**: `3.0倍`\n"
                    "- **絵柄2つ揃い**: `1.5倍`\n\n"
                    "※ カジノ手数料設定が有効な場合、勝利配当から手数料が引かれます。\n"
                    "※ 実際の倍率は設定によって異なる場合があります。"
                ),
                color=discord.Color.gold()
            )
            await channel.send(embed=embed, view=SlotView(show_stats=show_stats))
            await interaction.response.send_message("✅ スロットパネルを設置しました。", ephemeral=True)
        elif val == "blackjack":
            embed = discord.Embed(
                title="🃏 ブラックジャック",
                description=(
                    "こちらのボタンからブラックジャックをプレイできます。\nディーラーと勝負して21に近づけてください。\n\n"
                    "**【配当倍率】**\n"
                    "- **通常勝利**: `2.0倍`\n"
                    "- **ブラックジャック勝利**: `2.5倍`\n"
                    "- **引き分け**: `1.0倍` (ベット額払い戻し)\n\n"
                    "※ カジノ手数料設定が有効な場合、勝利配当から手数料が引かれます。\n"
                    "※ 実際の倍率は設定によって異なる場合があります。"
                ),
                color=discord.Color.blue()
            )
            await channel.send(embed=embed, view=BlackjackView(show_stats=show_stats))
            await interaction.response.send_message("✅ ブラックジャックパネルを設置しました。", ephemeral=True)
        elif val == "roulette":
            embed = discord.Embed(
                title="🎡 ルーレット",
                description=(
                    "こちらのボタンからルーレットをプレイできます。\n玉がどの数字や色に落ちるかを予想します。\n\n"
                    "**【配当倍率】**\n"
                    "- **赤 / 黒 / 偶数 / 奇数 / ロー / ハイ**: `2.0倍`\n"
                    "- **ダズン (1-12 / 13-24 / 25-36)**: `3.0倍`\n"
                    "- **数字1点賭け (0-36)**: `36.0倍`\n\n"
                    "※ カジノ手数料設定が有効な場合、勝利配当から手数料が引かれます。\n"
                    "※ 実際の倍率は設定によって異なる場合があります。"
                ),
                color=discord.Color.red()
            )
            await channel.send(embed=embed, view=RouletteView(show_stats=show_stats))
            await interaction.response.send_message("✅ ルーレットパネルを設置しました。", ephemeral=True)
        elif val == "horse":
            horses_str = "\n".join([f"- {h['icon']}{h['emoji']} **{h['num']}号馬: {h['name']}**" for h in HORSE_DATA])
            embed = discord.Embed(
                title="🏇 競馬（Horse Racing）",
                description=(
                    "こちらのボタンから競馬をプレイできます。\n"
                    "出走する5頭の馬から賭けたい馬と馬券を選択してください。\n\n"
                    "**【出走馬】**\n"
                    f"{horses_str}\n\n"
                    "**【配当倍率】**\n"
                    "- 🥇 **単勝 (1着的中)**: `4.5倍`\n"
                    "- 🥉 **複勝 (1〜3着以内的中)**: `1.5倍`\n\n"
                    "※ カジノ手数料設定が有効な場合、勝利配当から手数料が引かれます。\n"
                    "※ 実際の倍率は設定によって異なる場合があります。"
                ),
                color=discord.Color.dark_teal()
            )
            await channel.send(embed=embed, view=HorseRacingView(show_stats=show_stats))
            await interaction.response.send_message("✅ 競馬パネルを設置しました。", ephemeral=True)
