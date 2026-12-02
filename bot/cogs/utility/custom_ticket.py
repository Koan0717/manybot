"""自由に作れるチケットパネルと予約パネル。"""
import discord
import database
from helpers import get_setting, ADMIN_ROLE_NAMES

from .tickets import TicketControlView


class CustomTicketSetupModal(discord.ui.Modal, title="カスタムチケットパネル設定"):
    panel_title = discord.ui.TextInput(label="パネルのタイトル", placeholder="例: スタンプ制作 依頼所", max_length=100, required=True)
    panel_description = discord.ui.TextInput(
        label="パネルの説明文",
        style=discord.TextStyle.paragraph,
        placeholder="例: ここからスタンプの制作を依頼できます。\n下のボタンを押して担当者を選択してください。",
        max_length=1000,
        required=True
    )
    button_label = discord.ui.TextInput(label="ボタンのテキスト", placeholder="例: スタンプを依頼する", max_length=20, default="チケットを作成する", required=True)
    button_emoji = discord.ui.TextInput(label="ボタンの絵文字 (任意 - 絵文字1つ)", placeholder="例: 🎨 / ✉️ / ⛪", max_length=10, required=False)
    ticket_prefix = discord.ui.TextInput(label="チケット接頭辞 (チャンネル名の頭につく英数字)", placeholder="例: ticket (ticket-001のようになります)", max_length=15, default="ticket", required=True)

    async def on_submit(self, interaction: discord.Interaction):
        view = CustomTicketMentionRoleSelectView(
            title=self.panel_title.value,
            description=self.panel_description.value,
            button_label=self.button_label.value,
            button_emoji=self.button_emoji.value or None,
            prefix=self.ticket_prefix.value
        )
        embed = discord.Embed(
            title="🎫 カスタムチケット設定 (1/2)",
            description="チケット作成時に**通知（メンション）するロール**を選択してください。",
            color=discord.Color.blue()
        )
        await interaction.response.send_message(embed=embed, view=view, ephemeral=True)


class CustomTicketMentionRoleSelectView(discord.ui.View):
    def __init__(self, title, description, button_label, button_emoji, prefix):
        super().__init__(timeout=180)
        self.panel_title = title
        self.panel_description = description
        self.button_label = button_label
        self.button_emoji = button_emoji
        self.ticket_prefix = prefix
        self.add_item(CustomTicketMentionRoleSelect())


class CustomTicketMentionRoleSelect(discord.ui.RoleSelect):
    def __init__(self):
        super().__init__(placeholder="通知先（メンション）ロールを選択...", min_values=1, max_values=10)

    async def callback(self, interaction: discord.Interaction):
        roles = self.values
        mention_role_ids = [r.id for r in roles]
        
        view = CustomTicketTargetRoleSelectView(
            title=self.view.panel_title,
            description=self.view.panel_description,
            button_label=self.view.button_label,
            button_emoji=self.view.button_emoji,
            prefix=self.view.ticket_prefix,
            mention_role_ids=mention_role_ids
        )
        embed = discord.Embed(
            title="🎫 カスタムチケット設定 (2/2)",
            description=(
                "**依頼先となる人のロール**を選択してください。\n"
                "ここにロールを設定すると、チケット作成時にそのロールを持つメンバーのリストが選択肢として表示されます。\n"
                "設定しない（誰宛てでもない直接のお問い合わせ）場合は、「設定しない（直接作成）」を押してください。"
            ),
            color=discord.Color.blue()
        )
        await interaction.response.edit_message(embed=embed, view=view)


class CustomTicketTargetRoleSelectView(discord.ui.View):
    def __init__(self, title, description, button_label, button_emoji, prefix, mention_role_ids):
        super().__init__(timeout=180)
        self.panel_title = title
        self.panel_description = description
        self.button_label = button_label
        self.button_emoji = button_emoji
        self.ticket_prefix = prefix
        self.mention_role_ids = mention_role_ids
        self.add_item(CustomTicketTargetRoleSelect())

    @discord.ui.button(label="設定しない（直接作成）", style=discord.ButtonStyle.secondary, row=2)
    async def skip_button(self, interaction: discord.Interaction, button: discord.ui.Button):
        await self.save_and_send_panel(interaction, target_role_ids=[])

    async def save_and_send_panel(self, interaction: discord.Interaction, target_role_ids: list[int]):
        await interaction.response.defer(ephemeral=True)
        channel = interaction.channel
        
        panel_id = await database.save_custom_ticket_panel(
            guild_id=channel.guild.id,
            channel_id=channel.id,
            panel_title=self.panel_title,
            panel_description=self.panel_description,
            button_label=self.button_label,
            button_emoji=self.button_emoji,
            mention_role_ids=self.mention_role_ids,
            target_role_ids=target_role_ids,
            ticket_prefix=self.ticket_prefix
        )

        embed = discord.Embed(
            title=self.panel_title,
            description=self.panel_description,
            color=discord.Color.blue()
        )

        view = discord.ui.View(timeout=None)
        view.add_item(CustomTicketPanelButton(panel_id, label=self.button_label, emoji=self.button_emoji))

        await channel.send(embed=embed, view=view)
        await interaction.followup.send("✅ カスタムチケットパネルを設置しました！", ephemeral=True)


class CustomTicketTargetRoleSelect(discord.ui.RoleSelect):
    def __init__(self):
        super().__init__(placeholder="依頼先（担当）ロールを選択...", min_values=1, max_values=10, row=1)

    async def callback(self, interaction: discord.Interaction):
        roles = self.values
        target_role_ids = [r.id for r in roles]
        await self.view.save_and_send_panel(interaction, target_role_ids)


class CustomTicketPanelButton(discord.ui.DynamicItem[discord.ui.Button], template=r"custom_ticket_panel:(?P<panel_id>[0-9]+)"):
    """パネルごとに固有のcustom_idを持つボタン。同じチャンネルに複数のパネルを置いても区別できる。"""

    def __init__(self, panel_id: int, label: str = "チケット作成", emoji: str = None):
        super().__init__(discord.ui.Button(
            label=label,
            emoji=emoji or None,
            style=discord.ButtonStyle.primary,
            custom_id=f"custom_ticket_panel:{panel_id}"
        ))
        self.panel_id = panel_id

    @classmethod
    async def from_custom_id(cls, interaction: discord.Interaction, item: discord.ui.Button, match, /):
        return cls(int(match["panel_id"]))

    async def callback(self, interaction: discord.Interaction):
        try:
            modal = CustomTicketRequestModal(target_member=None, panel=None, channel_id=interaction.channel.id, panel_id=self.panel_id)
            await interaction.response.send_modal(modal)
        except Exception as e:
            print(f"[CustomTicket Error] {e}")
            if not interaction.response.is_done():
                await interaction.response.send_message(f"❌ エラーが発生しました: {e}", ephemeral=True)
            else:
                await interaction.followup.send(f"❌ エラーが発生しました: {e}", ephemeral=True)


class ReservationSelectView(discord.ui.View):
    """予約制チケット: 指名できる担当者(指定ロールの所持者)から1人を選ぶ。25人を超える場合はページ送りする。"""
    PAGE_SIZE = 25

    def __init__(self, panel: dict, members: list):
        super().__init__(timeout=180)
        self.panel = panel
        self.members = members
        self.page = 0
        self._render()

    @property
    def _page_count(self) -> int:
        return max(1, -(-len(self.members) // self.PAGE_SIZE))

    def _render(self):
        self.clear_items()
        start = self.page * self.PAGE_SIZE
        options = [
            discord.SelectOption(
                label=m.display_name[:100],
                value=str(m.id),
                description=m.name[:100]
            )
            for m in self.members[start:start + self.PAGE_SIZE]
        ]
        select = discord.ui.Select(placeholder="指名する担当者を選択してください...", options=options, row=0)
        select.callback = self._select_callback
        self.add_item(select)

        if self._page_count > 1:
            prev_btn = discord.ui.Button(label="◀ 前へ", style=discord.ButtonStyle.secondary, disabled=self.page == 0, row=1)
            prev_btn.callback = self._prev_callback
            self.add_item(prev_btn)
            self.add_item(discord.ui.Button(label=f"{self.page + 1} / {self._page_count}", style=discord.ButtonStyle.secondary, disabled=True, row=1))
            next_btn = discord.ui.Button(label="次へ ▶", style=discord.ButtonStyle.secondary, disabled=self.page >= self._page_count - 1, row=1)
            next_btn.callback = self._next_callback
            self.add_item(next_btn)

    async def _prev_callback(self, interaction: discord.Interaction):
        self.page = max(0, self.page - 1)
        self._render()
        await interaction.response.edit_message(view=self)

    async def _next_callback(self, interaction: discord.Interaction):
        self.page = min(self._page_count - 1, self.page + 1)
        self._render()
        await interaction.response.edit_message(view=self)

    async def _select_callback(self, interaction: discord.Interaction):
        try:
            user_id = int(interaction.data['values'][0])
            target_member = interaction.guild.get_member(user_id)
            if not target_member:
                try:
                    target_member = await interaction.guild.fetch_member(user_id)
                except Exception:
                    pass
            if not target_member:
                return await interaction.response.send_message("メンバーが見つかりませんでした。", ephemeral=True)
            await interaction.response.send_modal(CustomTicketRequestModal(target_member=target_member, panel=self.panel))
        except Exception as e:
            print(f"[Reservation Error] {e}")
            if not interaction.response.is_done():
                await interaction.response.send_message(f"❌ エラーが発生しました: {e}", ephemeral=True)


class ReservationPanelButton(discord.ui.DynamicItem[discord.ui.Button], template=r"reservation_panel:(?P<panel_id>[0-9]+)"):
    """予約制チケットのパネルボタン。押すと指名対象ロールを持つ人の選択リストを表示する。"""

    def __init__(self, panel_id: int, label: str = "予約する", emoji: str = None):
        super().__init__(discord.ui.Button(
            label=label,
            emoji=emoji or None,
            style=discord.ButtonStyle.primary,
            custom_id=f"reservation_panel:{panel_id}"
        ))
        self.panel_id = panel_id

    @classmethod
    async def from_custom_id(cls, interaction: discord.Interaction, item: discord.ui.Button, match, /):
        return cls(int(match["panel_id"]))

    async def callback(self, interaction: discord.Interaction):
        try:
            guild = interaction.guild
            panel = await database.get_custom_ticket_panel(guild.id, interaction.channel.id, self.panel_id)
            if not panel:
                return await interaction.response.send_message("❌ パネルの設定が見つかりません。設定が削除された可能性があります。", ephemeral=True)

            # ボタン利用可能ロールの確認 (指定なしなら全員)
            target_role_ids = {int(rid) for rid in panel.get("target_role_ids", [])}
            if target_role_ids and not (target_role_ids & {r.id for r in interaction.user.roles}):
                return await interaction.response.send_message("❌ このチケットを作成する権限がありません。", ephemeral=True)

            # 指名対象ロールを持つメンバーを集める (Botと自分自身は除く)
            staff_role_ids = {int(rid) for rid in panel.get("staff_role_ids", [])}
            members = {}
            for rid in staff_role_ids:
                role = guild.get_role(rid)
                if role:
                    for m in role.members:
                        if not m.bot and m.id != interaction.user.id:
                            members[m.id] = m
            if not members:
                return await interaction.response.send_message("❌ 現在、指名できる担当者がいません。", ephemeral=True)

            sorted_members = sorted(members.values(), key=lambda m: m.display_name)
            view = ReservationSelectView(panel, sorted_members)
            await interaction.response.send_message("指名する担当者を選択してください：", view=view, ephemeral=True)
        except Exception as e:
            print(f"[Reservation Error] {e}")
            if not interaction.response.is_done():
                await interaction.response.send_message(f"❌ エラーが発生しました: {e}", ephemeral=True)
            else:
                await interaction.followup.send(f"❌ エラーが発生しました: {e}", ephemeral=True)


class CustomTicketPanelView(discord.ui.View):
    """旧形式(固定custom_id)のパネル用。既存メッセージのボタンを動かし続けるために残している。"""
    def __init__(self):
        super().__init__(timeout=None)

    @discord.ui.button(label="チケット作成", style=discord.ButtonStyle.primary, emoji="🎫", custom_id="persistent_custom_ticket_panel_btn")
    async def request_button(self, interaction: discord.Interaction, button: discord.ui.Button):
        try:
            modal = CustomTicketRequestModal(target_member=None, panel=None, channel_id=interaction.channel.id)
            await interaction.response.send_modal(modal)
        except Exception as e:
            print(f"[CustomTicket Error] {e}")
            if not interaction.response.is_done():
                await interaction.response.send_message(f"❌ エラーが発生しました: {e}", ephemeral=True)
            else:
                await interaction.followup.send(f"❌ エラーが発生しました: {e}", ephemeral=True)


class CustomTicketSelectView(discord.ui.View):
    def __init__(self, options, panel):
        super().__init__(timeout=60)
        self.panel = panel
        self.selected_staff_id = None
        self.selected_player_id = None
        
        self.staff_select = discord.ui.Select(placeholder="担当者を選択してください...", options=options[:25], custom_id="staff_select")
        
        if "スタンプ" in panel.get("panel_title", ""):
            self.staff_select.callback = self.staff_select_callback
            self.add_item(self.staff_select)
            
            self.player_select = discord.ui.UserSelect(placeholder="同行プレイヤーを選択（任意）", min_values=0, max_values=1, custom_id="player_select")
            self.player_select.callback = self.player_select_callback
            self.add_item(self.player_select)
            
            self.next_btn = discord.ui.Button(label="次へ", style=discord.ButtonStyle.primary, row=2)
            self.next_btn.callback = self.next_callback
            self.add_item(self.next_btn)
        else:
            self.staff_select.callback = self.immediate_callback
            self.add_item(self.staff_select)

    async def staff_select_callback(self, interaction: discord.Interaction):
        self.selected_staff_id = int(interaction.data['values'][0])
        await interaction.response.defer()
        
    async def player_select_callback(self, interaction: discord.Interaction):
        values = interaction.data.get('values')
        if values:
            self.selected_player_id = int(values[0])
        else:
            self.selected_player_id = None
        await interaction.response.defer()
        
    async def next_callback(self, interaction: discord.Interaction):
        if not self.selected_staff_id:
            return await interaction.response.send_message("❌ まず担当者を選択してください。", ephemeral=True)
            
        target_member = interaction.guild.get_member(self.selected_staff_id)
        extra_member = interaction.guild.get_member(self.selected_player_id) if self.selected_player_id else None
        
        if not target_member:
            return await interaction.response.send_message("❌ 担当メンバーが見つかりませんでした。", ephemeral=True)
            
        modal = CustomTicketRequestModal(target_member=target_member, panel=self.panel, extra_member=extra_member)
        await interaction.response.send_modal(modal)

    async def immediate_callback(self, interaction: discord.Interaction):
        user_id = int(interaction.data['values'][0])
        target_member = interaction.guild.get_member(user_id)
        if not target_member:
            return await interaction.response.send_message("メンバーが見つかりませんでした。", ephemeral=True)
            
        modal = CustomTicketRequestModal(target_member=target_member, panel=self.panel)
        await interaction.response.send_modal(modal)


class CustomTicketRequestModal(discord.ui.Modal):
    details = discord.ui.TextInput(label="ご用件・相談内容の詳細", style=discord.TextStyle.paragraph, placeholder="内容を詳しく入力してください。", required=True, max_length=1000)

    def __init__(self, target_member=None, panel=None, extra_member=None, channel_id=None, panel_id=None):
        self.target_member = target_member
        self.panel = panel
        self.extra_member = extra_member
        self.channel_id = channel_id
        self.panel_id = panel_id
        title = "お問い合わせ"
        if isinstance(panel, dict) and panel.get("panel_title"):
            title = panel["panel_title"]
        if len(title) > 45:
            title = title[:42] + "..."
        super().__init__(title=title)

    async def on_submit(self, interaction: discord.Interaction):
        await interaction.response.defer(ephemeral=True)
        guild = interaction.guild
        bot = interaction.client
        # ボタン押下時にpanelを渡さなかった場合、ここでDB取得
        if self.panel is None and (self.channel_id or self.panel_id):
            self.panel = await database.get_custom_ticket_panel(interaction.guild.id, self.channel_id, self.panel_id)
        if not self.panel:
            return await interaction.followup.send("❌ パネルの設定が見つかりません。設定が削除された可能性があります。", ephemeral=True)
            
        # ボタン利用可能ロールの確認
        target_role_ids = self.panel.get("target_role_ids", [])
        if target_role_ids:
            try:
                valid_target_ids = {int(rid) for rid in target_role_ids if str(rid).isdigit()}
                user_role_ids = {r.id for r in interaction.user.roles}
                if not (valid_target_ids & user_role_ids):
                    return await interaction.followup.send("❌ このチケットを作成する権限がありません。", ephemeral=True)
            except Exception:
                pass

        prefix = self.panel.get("ticket_prefix") or "ticket"
        
        current_ticket_nums = []
        for c in guild.channels:
            if c.name.startswith(f"{prefix}-"):
                try:
                    parts = c.name.split("-")
                    if len(parts) >= 2 and parts[1].isdigit():
                        current_ticket_nums.append(int(parts[1]))
                except Exception:
                    pass
        
        ticket_num = 1
        while ticket_num in current_ticket_nums:
            ticket_num += 1
            
        channel_name = f"{prefix}-{ticket_num:03d}"
        
        overwrites = {
            guild.default_role: discord.PermissionOverwrite(read_messages=False),
            interaction.user: discord.PermissionOverwrite(read_messages=True, send_messages=True)
        }
        
        if self.target_member:
            overwrites[self.target_member] = discord.PermissionOverwrite(read_messages=True, send_messages=True)
            
        if getattr(self, 'extra_member', None):
            overwrites[self.extra_member] = discord.PermissionOverwrite(read_messages=True, send_messages=True)
            
        for role_name in ADMIN_ROLE_NAMES:
            role = discord.utils.get(guild.roles, name=role_name)
            if role:
                overwrites[role] = discord.PermissionOverwrite(read_messages=True, send_messages=True)
                
        admin_role_ids = get_setting(bot, "ADMIN_ROLE_IDS", guild.id) or []
        for rid in admin_role_ids:
            try:
                role = guild.get_role(int(rid))
                if role:
                    overwrites[role] = discord.PermissionOverwrite(read_messages=True, send_messages=True)
            except Exception:
                pass
                
        for rid in self.panel.get("mention_role_ids", []):
            try:
                role = guild.get_role(int(rid))
                if role:
                    overwrites[role] = discord.PermissionOverwrite(read_messages=True, send_messages=True)
            except Exception:
                pass
                
        try:
            category = interaction.channel.category
            ticket_channel = await guild.create_text_channel(
                name=channel_name,
                category=category,
                overwrites=overwrites,
                reason=f"Custom ticket ({prefix}) for {interaction.user.display_name}"
            )
            
            title_text = f"🎫 {self.panel.get('panel_title', 'チケット')} チケット"
            desc_text = f"**作成者:** {interaction.user.mention}\n"
            if self.target_member:
                desc_text += f"**担当者:** {self.target_member.mention}\n"
            if getattr(self, 'extra_member', None):
                desc_text += f"**同行プレイヤー:** {self.extra_member.mention}\n"
            desc_text += f"\n**【内容】**\n{self.details.value}\n\n"
            desc_text += "内容の確認や相談はこちらのチャンネルで行ってください。\n"
            desc_text += "完了したら下のボタンでチケットを閉じることができます。"
            
            embed = discord.Embed(title=title_text, description=desc_text, color=discord.Color.blue())
            
            mentions = [interaction.user.mention]
            if self.target_member:
                mentions.append(self.target_member.mention)
            if getattr(self, 'extra_member', None):
                mentions.append(self.extra_member.mention)
            for rid in self.panel.get("mention_role_ids", []):
                try:
                    role = guild.get_role(int(rid))
                    if role:
                        mentions.append(role.mention)
                except Exception:
                    pass
                    
            mention_str = " ".join(mentions)
            
            await ticket_channel.send(content=mention_str, embed=embed, view=TicketControlView())
            await interaction.followup.send(f"✅ チケットを作成しました: {ticket_channel.mention}", ephemeral=True)
        except discord.Forbidden:
            await interaction.followup.send("❌ エラー: Botにチャンネル作成権限（チャンネルの管理）がありません。Botの権限設定を確認してください。", ephemeral=True)
        except Exception as e:
            await interaction.followup.send(f"❌ エラーが発生しました: {e}", ephemeral=True)
