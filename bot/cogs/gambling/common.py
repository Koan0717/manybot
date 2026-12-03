"""カジノ各ゲームで共通に使うもの。"""
import discord
import database
from helpers import get_setting, create_game_stats_embed


# Cog の起動時に Bot を入れる。各ゲームは `common._bot_instance` で読む
_bot_instance = None


async def show_user_game_stats(interaction: discord.Interaction, game_type: str):
    bot = interaction.client
    guild_id = interaction.guild.id if interaction.guild else None
    if not guild_id:
        return await interaction.response.send_message("サーバー内でのみ戦績を確認できます。", ephemeral=True)

    # 設定チェック (共通または個別設定がOFFの場合は案内)
    common_show = get_setting(bot, "GAMBLE_SHOW_STATS", guild_id)
    game_key_setting = f"GAMBLE_{game_type.upper()}_SHOW_STATS"
    game_show = get_setting(bot, game_key_setting, guild_id)

    if (common_show is False) or (game_show is False):
        return await interaction.response.send_message("⚠️ 現在このサーバーでは戦績表示機能が無効になっています。", ephemeral=True)

    currency_name = get_setting(bot, "CURRENCY_NAME", guild_id) or "コイン"
    stats = await database.get_user_game_stats(guild_id, interaction.user.id, game_type)
    embed = create_game_stats_embed(interaction.user, game_type, stats, currency_name)
    await interaction.response.send_message(embed=embed, ephemeral=True)
