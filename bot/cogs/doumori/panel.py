"""メインパネル（ボタン一覧）。"""
import discord
from doumori import db

from .common import base_embed


# ───────────────────────── 操作パネル・承認ボタン ─────────────────────────
PANEL_BUTTONS = [
    # (key, label, style, row)
    ("fish", "🎣 魚を釣る", discord.ButtonStyle.primary, 0),
    ("bug", "🦋 虫を捕まえる", discord.ButtonStyle.success, 0),
    ("shop", "🏪 タヌキショップ", discord.ButtonStyle.secondary, 0),
    ("miles", "🌟 マイル確認", discord.ButtonStyle.primary, 1),
    ("mission", "📅 ミッション", discord.ButtonStyle.success, 1),
    ("diy", "🛠️ DIY作業台", discord.ButtonStyle.secondary, 1),
    ("rankup", "⬆️ 階級アップ", discord.ButtonStyle.danger, 1),
    ("fishbook", "📖 魚図鑑", discord.ButtonStyle.primary, 2),
    ("bugbook", "📖 虫図鑑", discord.ButtonStyle.success, 2),
    ("exchange", "🔀 両替", discord.ButtonStyle.secondary, 2),
    ("sell", "💰 ダブり売却", discord.ButtonStyle.danger, 2),
    ("card", "🃏 住民カード", discord.ButtonStyle.primary, 3),
    ("profile", "📊 プロフィール", discord.ButtonStyle.secondary, 3),
    ("leaderboard", "🏆 ランキング", discord.ButtonStyle.secondary, 3),
    ("help", "❓ ヘルプ", discord.ButtonStyle.secondary, 3),
]


PANEL_CUSTOM_ID = "doumori:panel:{}"


class DoumoriPanelView(discord.ui.View):
    """総合操作パネル。Bot が再起動してもボタンが動くよう custom_id を固定する"""

    def __init__(self):
        super().__init__(timeout=None)
        for key, label, style, row in PANEL_BUTTONS:
            button = discord.ui.Button(label=label, style=style, row=row, custom_id=PANEL_CUSTOM_ID.format(key))
            button.callback = self._make_callback(key)
            self.add_item(button)

    @staticmethod
    def _make_callback(key: str):
        async def callback(interaction: discord.Interaction):
            cog = interaction.client.get_cog("Doumori")
            if cog:
                await cog.run_panel_action(interaction, key)
        return callback


def build_panel_embed(title: str, color: str) -> discord.Embed:
    embed = base_embed(
        title or db.DEFAULT_SETTINGS["panel_title"],
        "下のボタンを押すだけで、採集・図鑑・マイルポイント・ランクアップなどの全機能が手軽に使えます！",
        color or "#2ECC71",
    )
    embed.add_field(name="🎣 🦋 採集＆ショップ", value=(
        "・**【魚を釣る】**: つりざおを消費して釣る\n"
        "・**【虫を捕まえる】**: 虫取り網を消費して捕まえる\n"
        "・**【タヌキショップ】**: マイルでチケット購入＆道具交換"), inline=False)
    embed.add_field(name="🌟 📅 🛠️ ⬆️ マイル＆階級ステップアップ", value=(
        "・**【マイル確認】**: 現在のマイルと階級状態を確認\n"
        "・**【ミッション】**: 今日の階級別デイリーミッションを確認\n"
        "・**【DIY作業台】**: 週1回のイベント開催告知でマイル獲得\n"
        "・**【階級アップ】**: マイルを消費して次の階級に昇格！"), inline=False)
    embed.add_field(name="📖 🔀 💰 図鑑・両替・売却", value=(
        "・**【魚図鑑】/【虫図鑑】**: 各図鑑と完成率を確認\n"
        "・**【両替】**: マイルを図鑑チケットに両替\n"
        "・**【ダブり売却】**: 重複した生き物をまとめて鯖内通貨に換金"), inline=False)
    embed.add_field(name="🃏 📊 🏆 ❓ 住民カード・プロフ・ランキング・ヘルプ", value=(
        "・**【住民カード】**: 階級・ミッション達成回数・ポイント証を表示\n"
        "・**【プロフィール】**: 自分の持ち物や図鑑完成率を確認\n"
        "・**【ランキング】**: サーバー内完成率 Top 10\n"
        "・**【ヘルプ】**: 遊び方ガイドを表示"), inline=False)
    return embed
