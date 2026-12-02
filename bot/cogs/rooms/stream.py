"""部屋の画面共有の設定。"""
import discord
from helpers import get_setting


# ダッシュボード「VCルーム設定」の画面共有のON/OFF（未設定は許可）
_STREAM_SETTING_KEYS = {
    "宿": "ROOM_STREAM_INN",
    "高級宿": "ROOM_STREAM_LUXURY_INN",
    "ゲームVC": "ROOM_STREAM_GAME_VC",
    "賭博VC": "ROOM_STREAM_GAMBLE_VC",
    "カスタムVC": "ROOM_STREAM_CUSTOM_VC",
}


def is_room_stream_allowed(bot, guild_id: int, room_type: str) -> bool:
    key = _STREAM_SETTING_KEYS.get(room_type)
    if not key:
        return True
    return get_setting(bot, key, guild_id) not in (False, "false")


def stream_status_text(allowed: bool) -> str:
    """部屋のパネルに出す画面共有の状態"""
    return "🖥️ 画面共有: **できます**" if allowed else "🚫 画面共有: **できません**"


class LegacyStreamButtonsView(discord.ui.View):
    """
    以前のパネルにあった「画面共有を許可／禁止」ボタン。画面共有はダッシュボードの設定で決まるようになったので、
    すでに送られたパネルのボタンが押されたら、その部屋の今の状態を案内する（押しても変更はしない）。
    """

    def __init__(self):
        super().__init__(timeout=None)
        for custom_id in ("inn_stream_allow_btn", "inn_stream_deny_btn", "persistent_stream_allow_btn", "persistent_stream_deny_btn"):
            button = discord.ui.Button(label="画面共有", custom_id=custom_id)
            button.callback = self._explain
            self.add_item(button)

    async def _explain(self, interaction: discord.Interaction):
        channel = interaction.channel
        allowed = True
        try:
            allowed = channel.overwrites_for(channel.guild.default_role).stream is not False
        except Exception:
            pass
        await interaction.response.send_message(
            f"画面共有の許可・禁止は、ダッシュボードの設定で決まるようになりました。\n{stream_status_text(allowed)}",
            ephemeral=True,
        )
