"""運営用の入力画面（固定メッセージ・リアクションロール・ロールパネル・サーバー構築の確認）。"""
import discord
import asyncio
import database
import server_template
import sticky_templates


class StickyTemplateModal(discord.ui.Modal, title="固定テンプレートの作成"):
    content_input = discord.ui.TextInput(
        label="固定するテキスト内容",
        style=discord.TextStyle.paragraph,
        placeholder="メッセージの最後に常に表示される内容を入力してください。",
        max_length=2000,
        required=True
    )

    def __init__(self, current: str | None = None):
        super().__init__()
        # 設定済みなら今の文面を入れておき、そのまま編集できるようにする
        if current:
            self.content_input.default = current[:2000]
            self.title = "固定テンプレートの編集"

    async def on_submit(self, interaction: discord.Interaction):
        await interaction.response.defer(ephemeral=True)
        # 文面だけ変える（ダッシュボードで付けた説明パネルはそのまま）。前に出したものを消して一番下に出し直す
        await database.save_sticky_template(interaction.channel.id, self.content_input.value, guild_id=interaction.guild.id)
        await sticky_templates.repost(interaction.channel, interaction.guild.id)
        await interaction.followup.send("✅ 固定テンプレートを設定しました。（説明パネルはダッシュボードの「テンプレ設定」で付けられます）", ephemeral=True)


class ReactionRoleAdminView(discord.ui.View):
    def __init__(self, target_message: discord.Message, guild_id: int = None):
        super().__init__(timeout=None)
        self.target_message = target_message
        self.guild_id = guild_id

    @discord.ui.select(cls=discord.ui.RoleSelect, placeholder="付与するロールを選択してください...")
    async def select_role(self, interaction: discord.Interaction, select: discord.ui.RoleSelect):
        selected_role = select.values[0]
        await interaction.response.send_message(
            f"🎯 ロール {selected_role.mention} を選択しました。\n\n"
            f"**対象のパネル（上のメッセージ）に、Discord標準の絵文字ピッカーを使って直接リアクションを付けてください！**\n"
            f"（※スタンプ一覧からの検索機能がそのまま使えます。60秒以内にリアクションをお願いします）", 
            ephemeral=True
        )
        
        def check(payload: discord.RawReactionActionEvent):
            return payload.message_id == self.target_message.id and payload.user_id == interaction.user.id

        try:
            payload = await interaction.client.wait_for('raw_reaction_add', timeout=60.0, check=check)
        except asyncio.TimeoutError:
            try:
                await interaction.followup.send("⏳ タイムアウトしました。もう一度メニューからロールを選び直してください。", ephemeral=True)
            except Exception:
                pass
            return
            
        emoji_str = str(payload.emoji)
        try:
            await self.target_message.remove_reaction(payload.emoji, interaction.user)
            await self.target_message.add_reaction(payload.emoji)
        except Exception:
            pass

        await database.add_reaction_role(self.target_message.id, emoji_str, selected_role.id, guild_id=self.guild_id)
        await interaction.followup.send(f"✅ 追加完了！\n絵文字 {emoji_str} にロール {selected_role.mention} を紐付けました！\n続けて別のロールを設定する場合は、上のメニューから再度選択してください。", ephemeral=True)


class CustomRolePanelSetupModal(discord.ui.Modal, title="任意ロールパネル設置"):
    panel_title = discord.ui.TextInput(label="パネルのタイトル", default="ロール付与パネル")
    panel_desc = discord.ui.TextInput(
        label="説明文 (例: 🎮:ゲーム)", 
        style=discord.TextStyle.paragraph, 
        default="以下のリアクションを押してロールを取得してください。"
    )

    async def on_submit(self, interaction: discord.Interaction):
        embed = discord.Embed(title=self.panel_title.value, description=self.panel_desc.value, color=discord.Color.gold())
        msg = await interaction.channel.send(embed=embed)
        await interaction.response.send_message(
            "パネルを設置しました！続けて以下のメニューから、付与するロールと絵文字を紐付けてください。",
            view=ReactionRoleAdminView(msg, guild_id=interaction.guild_id),
            ephemeral=True
        )


class ServerBuildConfirmView(discord.ui.View):
    def __init__(self, bot, author_id: int, template: dict, apply_settings: bool, sync_permissions: bool = False):
        super().__init__(timeout=120)
        self.bot = bot
        self.author_id = author_id
        self.template = template
        self.apply_settings = apply_settings
        self.sync_permissions = sync_permissions

    async def interaction_check(self, interaction: discord.Interaction) -> bool:
        if interaction.user.id != self.author_id:
            await interaction.response.send_message("コマンドを実行した人だけが操作できます。", ephemeral=True)
            return False
        return True

    @discord.ui.button(label="構築する", style=discord.ButtonStyle.danger, emoji="🏗️")
    async def confirm(self, interaction: discord.Interaction, button: discord.ui.Button):
        self.stop()
        await interaction.response.edit_message(content="🏗️ 構築を開始しました…", embed=None, view=None)

        async def progress(msg):
            await interaction.edit_original_response(content=f"🏗️ {msg}")

        result = await server_template.build(
            self.bot, interaction.guild, self.template, self.apply_settings, progress, self.sync_permissions)

        embed = discord.Embed(
            title=f"✅ 「{self.template['name']}」の構築が完了しました",
            color=discord.Color.green() if not result["errors"] else discord.Color.orange(),
        )
        embed.add_field(name="ロール", value=f"新規 {len(result['created_roles'])} 個 / 既存を使用 {len(result['reused_roles'])} 個", inline=False)
        embed.add_field(name="カテゴリー・チャンネル", value=f"新規 {len(result['created_channels'])} 個 / 既存を使用 {len(result['reused_channels'])} 個", inline=False)
        if self.sync_permissions:
            embed.add_field(name="権限の更新", value=f"既存の {len(result['synced'])} 個のカテゴリー・チャンネルの権限をテンプレートに合わせました", inline=False)
        if self.apply_settings:
            embed.add_field(name="Bot の設定", value=f"{len(result['settings'])} 項目に反映しました（ロール設定・評価カテゴリー・自己紹介・レベルアップ通知・VC作成）\nログの送信先: {len(result.get('logs', []))} 種類を登録しました（設定済みのものはそのまま）", inline=False)
        if result["errors"]:
            embed.add_field(name="⚠️ 失敗したもの", value="\n".join(result["errors"])[:1024], inline=False)
        embed.set_footer(text="Bot のロールはサーバー設定で作成したロールより上に置いてください")
        await interaction.edit_original_response(content=None, embed=embed)

    @discord.ui.button(label="やめる", style=discord.ButtonStyle.secondary)
    async def cancel(self, interaction: discord.Interaction, button: discord.ui.Button):
        self.stop()
        await interaction.response.edit_message(content="キャンセルしました。", embed=None, view=None)
