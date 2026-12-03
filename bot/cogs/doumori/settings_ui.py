"""管理者の設定パネル。"""
import discord
from doumori import db

from .common import base_embed
from .views import OwnerView


# ───────────────────────── 設定パネル（/設定パネル） ─────────────────────────
def _roles_text(ids) -> str:
    if not isinstance(ids, list) or not ids:
        return "*(未設定 - サーバー管理者のみ許可)*"
    return " ".join(f"<@&{i}>" for i in ids)


def _channel_text(cid) -> str:
    return f"<#{cid}>" if cid else "*(未設定)*"


DEST_LABELS = {"dm": "📩 メンバーのDM", "channel": "📢 指定チャンネル", "last_channel": "💬 最後に発言したチャンネル"}


ROLE_SETTINGS = {
    "admin_role_ids": ("👑 管理者ロール", "Botのすべての権限（設定変更、全コマンド操作）を持つロール"),
    "mile_grant_role_ids": ("🌟 マイル付与ロール", "`/マイル付与` `/マイル没収` を実行できるスタッフロール"),
    "ticket_grant_role_ids": ("🎫 チケット付与ロール", "`/チケット付与` `/チケット没収` を実行できるスタッフロール"),
    "mission_staff_role_ids": ("📸 ミッション承認スタッフロール", "ミッション報告の承認ボタンを押せるロール"),
}


class SettingsPanelView(OwnerView):
    def __init__(self, owner_id: int, guild_id: int):
        super().__init__(owner_id, timeout=900)
        self.guild_id = guild_id

    async def show_main(self, interaction: discord.Interaction, notice: str = None):
        await self._render(interaction, await self.build_main(), notice)

    async def build_main(self) -> discord.Embed:
        """メイン画面の表示内容とメニューを用意する"""
        s = await db.get_settings(self.guild_id)
        notify = "🔔 有効 (ON)" if db.as_bool(s.get("ticket_notify_enabled")) else "🔕 無効 (OFF)"
        dest = s.get("ticket_notify_destination") or "last_channel"
        dest_text = DEST_LABELS.get(dest, DEST_LABELS["last_channel"])
        if dest == "channel":
            dest_text += f" ({_channel_text(s.get('ticket_notify_channel_id'))})"
        embed = base_embed(
            "⚙️ どうぶつの森林 - サーバー設定パネル",
            "Botの各種ロール権限や浮上通知先を設定できます。下のメニューから設定したい項目を選んでください。\n"
            "*(※デイリーミッション枠数などはダッシュボードから設定できます)*",
        )
        for key, (label, _) in ROLE_SETTINGS.items():
            embed.add_field(name=label, value=_roles_text(s.get(key)), inline=False)
        embed.add_field(name="🎫 浮上特典通知設定", value=f"状態: **{notify}**\n送信先: **{dest_text}**", inline=True)
        embed.add_field(name="📸 ミッション報告受付チャンネル", value=_channel_text(s.get("mission_report_channel_id")), inline=True)

        self.clear_items()
        select = discord.ui.Select(placeholder="⚙️ 設定する項目を選択してください", options=[
            *(discord.SelectOption(label=label, value=key, description=desc[:100]) for key, (label, desc) in ROLE_SETTINGS.items()),
            discord.SelectOption(label="📢 通知・報告チャンネル設定", value="notify", description="チケット獲得通知やミッション報告のチャンネル"),
        ])
        select.callback = self._on_category
        self.add_item(select)
        return embed

    async def _render(self, interaction, embed, notice=None):
        if interaction.response.is_done():
            await interaction.edit_original_response(content=notice, embed=embed, view=self)
        else:
            await interaction.response.edit_message(content=notice, embed=embed, view=self)

    def _back_button(self):
        back = discord.ui.Button(label="🔙 メイン設定に戻る", style=discord.ButtonStyle.secondary, row=4)

        async def go_back(interaction):
            await self.show_main(interaction)
        back.callback = go_back
        return back

    async def _on_category(self, interaction: discord.Interaction):
        value = interaction.data["values"][0]
        if value == "notify":
            await self.show_notify(interaction)
            return
        s = await db.get_settings(self.guild_id)
        label, desc = ROLE_SETTINGS[value]
        embed = base_embed(label + "設定", f"**{desc}を設定します。**\n\n現在のロール: {_roles_text(s.get(value))}\n\n"
                           "※ 下のメニューから選んでください（すべて外すと未設定になります）。", "#F1C40F")
        self.clear_items()
        select = discord.ui.RoleSelect(placeholder=f"{label}を選択（複数選択可）", min_values=0, max_values=25)

        async def on_roles(i: discord.Interaction):
            await db.save_settings(self.guild_id, {value: [str(r.id) for r in select.values]})
            await self.show_main(i, "✅ **ロール設定を保存しました！**")
        select.callback = on_roles
        self.add_item(select)
        self.add_item(self._back_button())
        await self._render(interaction, embed)

    async def show_notify(self, interaction: discord.Interaction, notice: str = None):
        s = await db.get_settings(self.guild_id)
        enabled = db.as_bool(s.get("ticket_notify_enabled"))
        dest = s.get("ticket_notify_destination") or "last_channel"
        embed = base_embed(
            "📢 浮上通知＆報告チャンネル設定",
            "**浮上特典（図鑑チケット）の獲得通知やミッション報告チャンネルを設定します。**\n\n"
            f"・**通知の送信状態**: **{'🔔 有効' if enabled else '🔕 無効'}**\n"
            f"・**通知メッセージの送信先**: **{DEST_LABELS.get(dest, DEST_LABELS['last_channel'])}**"
            f"{' (' + _channel_text(s.get('ticket_notify_channel_id')) + ')' if dest == 'channel' else ''}\n"
            f"・**ミッション報告受付チャンネル**: {_channel_text(s.get('mission_report_channel_id'))}",
            "#34495E",
        )
        self.clear_items()

        toggle = discord.ui.Button(label="🔕 通知をOFFにする" if enabled else "🔔 通知をONにする",
                                   style=discord.ButtonStyle.danger if enabled else discord.ButtonStyle.success, row=0)

        async def on_toggle(i):
            await db.save_settings(self.guild_id, {"ticket_notify_enabled": not enabled})
            await self.show_notify(i, f"✅ **浮上特典通知を {'【無効 (OFF)】' if enabled else '【有効 (ON)】'} に変更しました！**")
        toggle.callback = on_toggle
        self.add_item(toggle)
        back = self._back_button()
        back.row = 0
        self.add_item(back)

        dest_select = discord.ui.Select(row=1, placeholder="送信先を選択", options=[
            discord.SelectOption(label=label, value=key, default=(key == dest)) for key, label in DEST_LABELS.items()
        ])

        async def on_dest(i):
            await db.save_settings(self.guild_id, {"ticket_notify_destination": i.data["values"][0]})
            await self.show_notify(i, "✅ **通知の送信先を更新しました！**")
        dest_select.callback = on_dest
        self.add_item(dest_select)

        types = [discord.ChannelType.text, discord.ChannelType.news]
        for row, key, placeholder in ((2, "ticket_notify_channel_id", "🎫 チケット獲得通知チャンネル（指定チャンネル用）"),
                                      (3, "mission_report_channel_id", "📸 ミッション報告受付チャンネル")):
            ch = discord.ui.ChannelSelect(row=row, placeholder=placeholder, channel_types=types)

            async def on_channel(i, ch=ch, key=key):
                await db.save_settings(self.guild_id, {key: str(ch.values[0].id)})
                await self.show_notify(i, "✅ **チャンネル設定を保存しました！**")
            ch.callback = on_channel
            self.add_item(ch)
        await self._render(interaction, embed, notice)
