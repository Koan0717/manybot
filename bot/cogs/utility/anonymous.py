"""匿名チャットのパネルと設定画面。"""
import discord
import datetime
import database
import os
from helpers import JST


class AnonymousMessageModal(discord.ui.Modal, title="匿名メッセージ送信"):
    message_content = discord.ui.TextInput(
        label="メッセージ内容",
        style=discord.TextStyle.paragraph,
        placeholder="ここに書いたメッセージが匿名で送信されます。",
        required=True,
        max_length=2000
    )

    async def on_submit(self, interaction: discord.Interaction):
        await interaction.response.defer(ephemeral=True)
        bot = interaction.client
        config = await database.get_anonymous_chat(interaction.channel.id)
        if not config:
            return await interaction.followup.send("❌ このチャンネルは匿名チャットに設定されていません。", ephemeral=True)
            
        dest_channel_id = config
        dest_channel = bot.get_channel(dest_channel_id) or await bot.fetch_channel(dest_channel_id)
        if not dest_channel:
            return await interaction.followup.send("❌ 送信先チャンネルが見つかりません。", ephemeral=True)
            
        try:
            import hashlib
            today_str = datetime.datetime.now(JST).strftime("%Y-%m-%d")
            salt = os.getenv("ANONYMOUS_SALT", "anon_default_salt_998")
            user_hash = hashlib.sha256(f"{interaction.user.id}-{today_str}-{salt}".encode()).hexdigest()
            anon_id = user_hash[:8].upper()

            embed = discord.Embed(
                description=self.message_content.value,
                color=0x2f3136
            )
            embed.set_author(
                name=f"匿名ユーザー (ID: {anon_id})",
                icon_url="https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?w=150"
            )
            embed.timestamp = discord.utils.utcnow()
            
            await dest_channel.send(embed=embed)
            await interaction.followup.send("✅ メッセージを匿名で送信しました！", ephemeral=True)
        except Exception as e:
            await interaction.followup.send(f"❌ 送信に失敗しました: {e}", ephemeral=True)


class AnonymousChatPanelView(discord.ui.View):
    def __init__(self):
        super().__init__(timeout=None)

    @discord.ui.button(label="匿名メッセージを送る", style=discord.ButtonStyle.secondary, emoji="💬", custom_id="persistent_anon_chat_btn")
    async def request_button(self, interaction: discord.Interaction, button: discord.ui.Button):
        try:
            await interaction.response.send_modal(AnonymousMessageModal())
        except Exception as e:
            print(f"[AnonymousChat Error] {e}")
            if not interaction.response.is_done():
                await interaction.response.send_message(f"❌ エラーが発生しました: {e}", ephemeral=True)
            else:
                await interaction.followup.send(f"❌ エラーが発生しました: {e}", ephemeral=True)


class AnonymousPanelChannelSelect(discord.ui.ChannelSelect):
    def __init__(self):
        super().__init__(
            placeholder="パネルを設置するチャンネルを選択...",
            channel_types=[discord.ChannelType.text]
        )
    async def callback(self, interaction: discord.Interaction):
        self.view.panel_channel = self.values[0]
        await interaction.response.defer(ephemeral=True)
        self.view.update_buttons()
        await interaction.edit_original_response(view=self.view)


class AnonymousDestChannelSelect(discord.ui.ChannelSelect):
    def __init__(self):
        super().__init__(
            placeholder="送信先チャンネルを選択...",
            channel_types=[discord.ChannelType.text]
        )
    async def callback(self, interaction: discord.Interaction):
        self.view.dest_channel = self.values[0]
        await interaction.response.defer(ephemeral=True)
        self.view.update_buttons()
        await interaction.edit_original_response(view=self.view)


class ConfirmAnonymousSetupButton(discord.ui.Button):
    def __init__(self):
        super().__init__(label="設定を確定して設置", style=discord.ButtonStyle.success, disabled=True)
        
    async def callback(self, interaction: discord.Interaction):
        await interaction.response.defer(ephemeral=True)
        p_chan = self.view.panel_channel
        d_chan = self.view.dest_channel
        
        await database.add_anonymous_chat(p_chan.id, d_chan.id)
        
        embed = discord.Embed(
            title="💬 匿名メッセージ送信窓口",
            description="このボタンからメッセージを送信すると、送信先のチャンネルに匿名で届きます。\n発信者の名前は表示されません。",
            color=discord.Color.light_grey()
        )
        await p_chan.send(embed=embed, view=AnonymousChatPanelView())
        await interaction.followup.send(f"✅ {p_chan.mention} に匿名チャットパネルを設置しました（送信先: {d_chan.mention}）", ephemeral=True)


class AnonymousChatSetupView(discord.ui.View):
    def __init__(self):
        super().__init__(timeout=180)
        self.panel_channel = None
        self.dest_channel = None
        self.add_item(AnonymousPanelChannelSelect())
        self.add_item(AnonymousDestChannelSelect())
        self.confirm_btn = ConfirmAnonymousSetupButton()
        self.add_item(self.confirm_btn)

    def update_buttons(self):
        if self.panel_channel and self.dest_channel:
            self.confirm_btn.disabled = False
        else:
            self.confirm_btn.disabled = True
