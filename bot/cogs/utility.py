import discord
from discord.ext import commands
from discord import app_commands
import datetime
import asyncio
import database
import os
from helpers import (
    JST, get_setting, get_role_by_setting, has_admin_role, has_event_manager_role,
    EMBLEM_MANAGER_ROLE_NAME, EMBLEM_MASTER_ROLE_NAME, CONFESSION_PRIEST_ROLE_NAME,
    PRIEST_ROLE_NAME, ADMIN_ROLE_NAMES, load_events, save_events, parse_date
)

# --- チケット管理 (共通) ---
async def close_ticket_channel(channel: discord.TextChannel) -> list[str]:
    """チケットを「閉じた」状態にする。
    ロールの権限（運営・メンションロール等）とBotはそのまま残し、
    個別に追加されたメンバー（作成者・担当者・同行プレイヤー）をチャンネルから外す。
    個別の権限を消すだけなので、運営やメンションロールを持つ人は引き続き閲覧できる。
    外したメンバーのメンション一覧を返す。"""
    guild = channel.guild
    removed = []
    for target in list(channel.overwrites.keys()):
        if isinstance(target, discord.Role):
            continue
        if isinstance(target, discord.Object):
            if getattr(target, "type", None) is discord.Role:
                continue
            try:
                target = await guild.fetch_member(target.id)
            except Exception:
                # サーバーを抜けたメンバーなどは権限だけ消す
                await channel.set_permissions(target, overwrite=None, reason="チケットのクローズ")
                continue
        if target.bot:
            continue
        await channel.set_permissions(target, overwrite=None, reason="チケットのクローズ")
        removed.append(target.mention)
    return removed

def can_delete_ticket(interaction: discord.Interaction) -> bool:
    """チケットを削除できるのは運営（管理者）と、チケットにロールで参加している人（メンションロール等）だけ。"""
    user = interaction.user
    if has_admin_role(interaction.client, user):
        return True
    admin_role_ids = {int(rid) for rid in (get_setting(interaction.client, "ADMIN_ROLE_IDS", interaction.guild.id) or []) if str(rid).isdigit()}
    channel = interaction.channel
    for role in getattr(user, "roles", []):
        if role.is_default():
            continue
        if role.id in admin_role_ids:
            return True
        if channel.overwrites_for(role).read_messages:
            return True
    return False

class TicketDeleteView(discord.ui.View):
    """閉じたチケットに表示する削除ボタン。"""
    def __init__(self):
        super().__init__(timeout=None)

    @discord.ui.button(label="チケットを削除", style=discord.ButtonStyle.danger, emoji="🗑️", custom_id="persistent_delete_ticket_btn")
    async def delete_button(self, interaction: discord.Interaction, button: discord.ui.Button):
        if not can_delete_ticket(interaction):
            return await interaction.response.send_message("❌ チケットを削除できるのは運営（管理者）とメンション設定されているロールの人だけです。", ephemeral=True)
        embed = discord.Embed(title="確認", description="このチケットを完全に削除してもよろしいですか？\nこの操作は取り消せません。", color=discord.Color.red())
        await interaction.response.send_message(embed=embed, view=TicketDeleteConfirmView(), ephemeral=True)

class TicketDeleteConfirmView(discord.ui.View):
    def __init__(self):
        super().__init__(timeout=60)

    @discord.ui.button(label="削除する", style=discord.ButtonStyle.danger)
    async def confirm(self, interaction: discord.Interaction, button: discord.ui.Button):
        if not can_delete_ticket(interaction):
            return await interaction.response.edit_message(content="❌ チケットを削除する権限がありません。", embed=None, view=None)
        await interaction.response.send_message("チケットを削除します...")
        await asyncio.sleep(2)
        await interaction.channel.delete()

    @discord.ui.button(label="キャンセル", style=discord.ButtonStyle.secondary)
    async def cancel(self, interaction: discord.Interaction, button: discord.ui.Button):
        await interaction.response.edit_message(content="キャンセルしました。", embed=None, view=None)

class TicketCloseConfirmView(discord.ui.View):
    def __init__(self, control_message: discord.Message = None):
        super().__init__(timeout=60)
        self.control_message = control_message

    @discord.ui.button(label="閉じる", style=discord.ButtonStyle.danger)
    async def confirm(self, interaction: discord.Interaction, button: discord.ui.Button):
        await interaction.response.edit_message(content="チケットを閉じています...", embed=None, view=None)
        channel = interaction.channel
        try:
            removed = await close_ticket_channel(channel)
        except discord.Forbidden:
            return await interaction.followup.send("❌ エラー: Botにチャンネルの権限を編集する権限（ロールの管理）がありません。", ephemeral=True)
        except Exception as e:
            return await interaction.followup.send(f"❌ エラーが発生しました: {e}", ephemeral=True)

        # 閉じるボタンを外して二重クローズを防ぐ
        if self.control_message:
            try:
                await self.control_message.edit(view=None)
            except Exception:
                pass

        desc = f"{interaction.user.mention} がチケットを閉じました。\n"
        if removed:
            desc += f"{'、'.join(removed)} をこのチケットから外しました。\n"
        desc += "\n運営（管理者）とメンション設定されているロールの人は引き続き閲覧できます。\n不要になったら下のボタンで削除してください（削除できるのは運営・メンションロールの人だけです）。"
        embed = discord.Embed(title="🔒 チケットをクローズしました", description=desc, color=discord.Color.dark_grey())
        await channel.send(embed=embed, view=TicketDeleteView())

    @discord.ui.button(label="キャンセル", style=discord.ButtonStyle.secondary)
    async def cancel(self, interaction: discord.Interaction, button: discord.ui.Button):
        await interaction.response.edit_message(content="キャンセルしました。", embed=None, view=None)

class TicketAddMemberView(discord.ui.View):
    """チケットにプレイヤー・ロールを追加する選択画面（どちらも複数選択可）。
    ロールを追加するとそのロールの人も削除できるようになるため、ロールの選択は運営・メンションロールの人にだけ出す。"""
    def __init__(self, allow_roles: bool):
        super().__init__(timeout=180)
        self.selected_users = []
        self.selected_roles = []

        self.user_select = discord.ui.UserSelect(placeholder="名前を入力してプレイヤーを検索...（複数可）", min_values=0, max_values=25)
        self.user_select.callback = self._user_callback
        self.add_item(self.user_select)

        if allow_roles:
            self.role_select = discord.ui.RoleSelect(placeholder="名前を入力してロールを検索...（複数可）", min_values=0, max_values=25)
            self.role_select.callback = self._role_callback
            self.add_item(self.role_select)

        add_btn = discord.ui.Button(label="追加する", style=discord.ButtonStyle.success, emoji="➕")
        add_btn.callback = self._add_callback
        self.add_item(add_btn)

    async def _user_callback(self, interaction: discord.Interaction):
        self.selected_users = list(self.user_select.values)
        await interaction.response.defer()

    async def _role_callback(self, interaction: discord.Interaction):
        self.selected_roles = list(self.role_select.values)
        await interaction.response.defer()

    async def _add_callback(self, interaction: discord.Interaction):
        if not self.selected_users and not self.selected_roles:
            return await interaction.response.send_message("❌ 追加するプレイヤーかロールを選択してください。", ephemeral=True)
        await interaction.response.edit_message(content="追加しています...", view=None)
        channel = interaction.channel
        guild = interaction.guild
        added = []
        try:
            for user in self.selected_users:
                member = user if isinstance(user, discord.Member) else guild.get_member(user.id)
                if member is None:
                    try:
                        member = await guild.fetch_member(user.id)
                    except Exception:
                        continue
                if member.bot:
                    continue
                await channel.set_permissions(member, read_messages=True, send_messages=True, reason=f"チケットに追加 (by {interaction.user.display_name})")
                added.append(member.mention)
            for role in self.selected_roles:
                if role.is_default() or role.managed:
                    continue
                await channel.set_permissions(role, read_messages=True, send_messages=True, reason=f"チケットに追加 (by {interaction.user.display_name})")
                added.append(role.mention)
        except discord.Forbidden:
            return await interaction.edit_original_response(content="❌ エラー: Botにチャンネルの権限を編集する権限（ロールの管理）がありません。")
        except Exception as e:
            return await interaction.edit_original_response(content=f"❌ エラーが発生しました: {e}")

        if not added:
            return await interaction.edit_original_response(content="追加できる対象がありませんでした（Bot・@everyone・連携ロールは追加できません）。")
        await interaction.edit_original_response(content="✅ 追加しました。")
        await channel.send(f"➕ {interaction.user.mention} が {' '.join(added)} をこのチケットに追加しました。")

class TicketControlView(discord.ui.View):
    def __init__(self):
        super().__init__(timeout=None)

    @discord.ui.button(label="人を追加", style=discord.ButtonStyle.secondary, emoji="➕", custom_id="persistent_add_ticket_member_btn")
    async def add_member_button(self, interaction: discord.Interaction, button: discord.ui.Button):
        allow_roles = can_delete_ticket(interaction)
        msg = "チケットに追加するプレイヤーを検索して選び、「追加する」を押してください。\n選択欄に名前を入力すると絞り込めます。"
        if allow_roles:
            msg = "チケットに追加するプレイヤー・ロールを検索して選び、「追加する」を押してください（どちらも複数選択できます）。\n選択欄に名前を入力すると絞り込めます。"
        await interaction.response.send_message(msg, view=TicketAddMemberView(allow_roles), ephemeral=True)

    @discord.ui.button(label="チケットを閉じる", style=discord.ButtonStyle.danger, emoji="🔒", custom_id="persistent_close_ticket_btn")
    async def close_button(self, interaction: discord.Interaction, button: discord.ui.Button):
        embed = discord.Embed(
            title="確認",
            description="このチケットを閉じてもよろしいですか？\n閉じると作成者はチャンネルから外れます（運営・メンションロールの人は削除するまで閲覧可能）。",
            color=discord.Color.red()
        )
        await interaction.response.send_message(embed=embed, view=TicketCloseConfirmView(interaction.message), ephemeral=True)

# --- スタンプ依頼 ---
# --- スタンプ依頼 ---
class EmblemRequestModal(discord.ui.Modal, title='スタンプ制作依頼'):
    details = discord.ui.TextInput(
        label='依頼内容の詳細',
        style=discord.TextStyle.paragraph,
        placeholder='例: 自分のアイコンを使った「了解」スタンプをお願いします！',
        required=True,
        max_length=500
    )

    def __init__(self, target_member):
        super().__init__()
        self.target_member = target_member

    async def on_submit(self, interaction: discord.Interaction):
        await interaction.response.defer(ephemeral=True)
        bot = interaction.client
        guild = interaction.guild
        
        current_ticket_nums = []
        for c in guild.channels:
            if c.name.startswith("stamp-") or c.name.startswith("ticket-"):
                try:
                    parts = c.name.split("-")
                    if len(parts) >= 2 and parts[1].isdigit():
                        current_ticket_nums.append(int(parts[1]))
                except Exception:
                    pass
        
        ticket_num = 1
        while ticket_num in current_ticket_nums:
            ticket_num += 1
            
        channel_name = f"stamp-{ticket_num:03d}"
        
        overwrites = {
            guild.default_role: discord.PermissionOverwrite(read_messages=False),
            interaction.user: discord.PermissionOverwrite(read_messages=True, send_messages=True),
            self.target_member: discord.PermissionOverwrite(read_messages=True, send_messages=True)
        }
        
        roles_to_overwrite = []
        for role_name in ADMIN_ROLE_NAMES:
            role = discord.utils.get(guild.roles, name=role_name)
            if role:
                roles_to_overwrite.append(role)
                
        admin_role_ids = get_setting(bot, "ADMIN_ROLE_IDS", guild.id) or []
        for rid in admin_role_ids:
            try:
                role = guild.get_role(int(rid))
                if role and role not in roles_to_overwrite:
                    roles_to_overwrite.append(role)
            except Exception:
                pass
        
        manager_role = get_role_by_setting(bot, guild, "EMBLEM_MANAGER_ROLE_ID", EMBLEM_MANAGER_ROLE_NAME)
        if manager_role and manager_role not in roles_to_overwrite:
            roles_to_overwrite.append(manager_role)
            
        for role in roles_to_overwrite:
            if role:
                overwrites[role] = discord.PermissionOverwrite(read_messages=True, send_messages=True)

        try:
            category = interaction.channel.category
            ticket_channel = await guild.create_text_channel(
                name=channel_name,
                category=category,
                overwrites=overwrites,
                reason=f"Stamp request ticket for {interaction.user.display_name}"
            )
            
            embed = discord.Embed(
                title="🎨 スタンプ制作依頼チケット",
                description=(
                    f"**依頼者:** {interaction.user.mention}\n"
                    f"**担当者:** {self.target_member.mention}\n\n"
                    f"**【依頼内容】**\n{self.details.value}\n\n"
                    "内容の確認や相談はこちらのチャンネルで行ってください。\n"
                    "完了したら下のボタンでチケットを閉じることができます。"
                ),
                color=discord.Color.blue()
            )
            
            mentions = [interaction.user.mention, self.target_member.mention]
            if manager_role:
                mentions.append(manager_role.mention)
            
            mention_str = " ".join(mentions)
            await ticket_channel.send(content=mention_str, embed=embed, view=TicketControlView())
            await interaction.followup.send(f"✅ チケットを作成しました: {ticket_channel.mention}", ephemeral=True)
        except discord.Forbidden:
            await interaction.followup.send("❌ エラー: Botにチャンネル作成権限（チャンネルの管理）がありません。Botの権限設定を確認してください。", ephemeral=True)
        except Exception as e:
            await interaction.followup.send(f"❌ エラーが発生しました: {e}", ephemeral=True)

class EmblemSelectView(discord.ui.View):
    def __init__(self, bot, guild):
        super().__init__(timeout=60)
        master_role_ids = get_setting(bot, "EMBLEM_MASTER_ROLE_IDS", guild.id) or []
        master_roles = []
        for rid in master_role_ids:
            try:
                r = guild.get_role(int(rid))
                if r: master_roles.append(r)
            except Exception:
                pass
        if not master_roles:
            legacy_role = get_role_by_setting(bot, guild, "EMBLEM_MASTER_ROLE_ID", EMBLEM_MASTER_ROLE_NAME)
            if legacy_role:
                master_roles = [legacy_role]
        manager_role = get_role_by_setting(bot, guild, "EMBLEM_MANAGER_ROLE_ID", EMBLEM_MANAGER_ROLE_NAME)
        
        member_set = set()
        for role in master_roles:
            if role:
                member_set.update(role.members)
        if manager_role:
            member_set.update(manager_role.members)
            
        # キャッシュ対策: member_set が空の場合、guild.members から該当ロール持ちを検索
        if not member_set:
            valid_role_ids = {r.id for r in master_roles if r}
            if manager_role: valid_role_ids.add(manager_role.id)
            for m in guild.members:
                if any(r.id in valid_role_ids for r in m.roles):
                    member_set.add(m)
        
        options = []
        for member in sorted(member_set, key=lambda m: m.display_name):
            options.append(discord.SelectOption(
                label=member.display_name[:100],
                value=str(member.id),
                description=f"{member.name}"[:100]
            ))
        
        if not options:
            self.add_item(discord.ui.Button(label="現在、依頼可能な製作者がいません（基本設定でロールを指定してください）", disabled=True))
        else:
            self.master_select = discord.ui.Select(
                placeholder="担当する製作者を選択してください...",
                options=options[:25]
            )
            self.master_select.callback = self._select_callback
            self.add_item(self.master_select)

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
                await interaction.response.send_message("メンバーが見つかりませんでした。", ephemeral=True)
                return
            await interaction.response.send_modal(EmblemRequestModal(target_member))
        except Exception as e:
            if not interaction.response.is_done():
                await interaction.response.send_message(f"❌ エラーが発生しました: {e}", ephemeral=True)

class EmblemRequestPanelView(discord.ui.View):
    def __init__(self):
        super().__init__(timeout=None)

    @discord.ui.button(label="スタンプを依頼する", style=discord.ButtonStyle.primary, emoji="🎨", custom_id="persistent_emblem_req_btn")
    async def request_button(self, interaction: discord.Interaction, button: discord.ui.Button):
        try:
            view = EmblemSelectView(interaction.client, interaction.guild)
            await interaction.response.send_message("担当者を選択してください：", view=view, ephemeral=True)
        except Exception as e:
            if not interaction.response.is_done():
                await interaction.response.send_message(f"❌ エラーが発生しました: {e}", ephemeral=True)


# --- 告解室 ---
class ConfessionRequestModal(discord.ui.Modal, title='告解・相談依頼'):
    details = discord.ui.TextInput(
        label='依頼内容の詳細',
        style=discord.TextStyle.paragraph,
        placeholder='例: 告解をお願いしたいです。 / ○○について相談したいです。',
        required=True,
        max_length=500
    )

    def __init__(self, target_member):
        super().__init__()
        self.target_member = target_member

    async def on_submit(self, interaction: discord.Interaction):
        await interaction.response.defer(ephemeral=True)
        guild = interaction.guild
        
        current_ticket_nums = []
        for c in guild.channels:
            if c.name.startswith("confess-"):
                try:
                    num = int(c.name.split("-")[1])
                    current_ticket_nums.append(num)
                except (ValueError, IndexError):
                    pass
        
        ticket_num = 1
        while ticket_num in current_ticket_nums:
            ticket_num += 1
            
        channel_name = f"confess-{ticket_num:03d}"
        
        overwrites = {
            guild.default_role: discord.PermissionOverwrite(read_messages=False),
            interaction.user: discord.PermissionOverwrite(read_messages=True, send_messages=True),
            self.target_member: discord.PermissionOverwrite(read_messages=True, send_messages=True)
        }
        
        for role_name in ADMIN_ROLE_NAMES + [CONFESSION_PRIEST_ROLE_NAME, PRIEST_ROLE_NAME]:
            role = discord.utils.get(guild.roles, name=role_name)
            if role:
                overwrites[role] = discord.PermissionOverwrite(read_messages=True, send_messages=True)

        try:
            category = interaction.channel.category
            ticket_channel = await guild.create_text_channel(
                name=channel_name,
                category=category,
                overwrites=overwrites,
                reason=f"Confession ticket for {interaction.user.display_name}"
            )
            
            embed = discord.Embed(
                title="⛪ 告解・相談チケット",
                description=(
                    f"**依頼者:** {interaction.user.mention}\n"
                    f"**担当者:** {self.target_member.mention}\n\n"
                    f"**【相談内容】**\n{self.details.value}\n\n"
                    "内容の確認や相談はこちらのチャンネルで行ってください。\n"
                    "完了したら下のボタンでチケットを閉じることができます。"
                ),
                color=discord.Color.purple()
            )
            
            mentions = []
            for role_name in ADMIN_ROLE_NAMES + [CONFESSION_PRIEST_ROLE_NAME, PRIEST_ROLE_NAME]:
                role = discord.utils.get(guild.roles, name=role_name)
                if role: mentions.append(role.mention)
            
            mention_str = " ".join(mentions)
            await ticket_channel.send(content=f"{interaction.user.mention} {self.target_member.mention} {mention_str}", embed=embed, view=TicketControlView())
            await interaction.followup.send(f"✅ チケットを作成しました: {ticket_channel.mention}", ephemeral=True)
        except discord.Forbidden:
            await interaction.followup.send("❌ エラー: Botにチャンネル作成権限（チャンネルの管理）がありません。サーバー権限を確認してください。", ephemeral=True)
        except Exception as e:
            await interaction.followup.send(f"エラーが発生しました: {e}", ephemeral=True)

class ConfessionSelectView(discord.ui.View):
    def __init__(self, bot, guild):
        super().__init__(timeout=60)
        priest1_role = get_role_by_setting(bot, guild, "CONFESSION_PRIEST_ROLE_ID", CONFESSION_PRIEST_ROLE_NAME)
        priest2_role = get_role_by_setting(bot, guild, "PRIEST_ROLE_ID", PRIEST_ROLE_NAME)
        
        member_set = set()
        if priest1_role: member_set.update(priest1_role.members)
        if priest2_role: member_set.update(priest2_role.members)
        
        options = []
        for member in sorted(member_set, key=lambda m: m.display_name):
            options.append(discord.SelectOption(
                label=member.display_name,
                value=str(member.id),
                description=f"{member.name}"
            ))
        
        if not options:
            self.add_item(discord.ui.Button(label="現在、対応可能な司祭がいません", disabled=True, custom_id="no_priests_btn"))
        else:
            self.priest_select = discord.ui.Select(
                placeholder="担当する司祭を選択してください...",
                options=options[:25]
            )
            self.priest_select.callback = self._select_callback
            self.add_item(self.priest_select)

    async def _select_callback(self, interaction: discord.Interaction):
        user_id = int(interaction.data['values'][0])
        target_member = interaction.guild.get_member(user_id)
        if not target_member:
            await interaction.response.send_message("メンバーが見つかりませんでした。", ephemeral=True)
            return
        await interaction.response.send_modal(ConfessionRequestModal(target_member))


class ConfessionRequestPanelView(discord.ui.View):
    def __init__(self):
        super().__init__(timeout=None)

    @discord.ui.button(label="告解・相談をする", style=discord.ButtonStyle.primary, emoji="⛪", custom_id="persistent_confession_req_btn")
    async def request_button(self, interaction: discord.Interaction, button: discord.ui.Button):
        try:
            view = ConfessionSelectView(interaction.client, interaction.guild)
            await interaction.response.send_message("担当者を選択してください：", view=view, ephemeral=True)
        except Exception as e:
            print(f"[Confession Error] {e}")
            if not interaction.response.is_done():
                await interaction.response.send_message(f"内部エラーが発生しました: {e}", ephemeral=True)
            else:
                await interaction.followup.send(f"内部エラーが発生しました: {e}", ephemeral=True)

# --- お問い合わせ ---
class InquiryRequestModal(discord.ui.Modal, title="お問い合わせ"):
    subject = discord.ui.TextInput(
        label="件名",
        placeholder="例: ○○について質問",
        max_length=100,
        required=True
    )
    details = discord.ui.TextInput(
        label="内容",
        style=discord.TextStyle.paragraph,
        placeholder="お問い合わせ内容の具体的な詳細をご記入ください。",
        required=True,
        max_length=1000
    )

    async def on_submit(self, interaction: discord.Interaction):
        await interaction.response.defer(ephemeral=True)
        guild = interaction.guild
        
        role_ids = await database.get_inquiry_panel_roles(interaction.channel.id)
        mention_roles = [guild.get_role(rid) for rid in role_ids]
        mention_roles = [r for r in mention_roles if r is not None]
        
        current_ticket_nums = []
        for c in guild.channels:
            if c.name.startswith("inquiry-"):
                try:
                    num = int(c.name.split("-")[1])
                    current_ticket_nums.append(num)
                except (ValueError, IndexError):
                    pass
        
        ticket_num = 1
        while ticket_num in current_ticket_nums:
            ticket_num += 1
            
        channel_name = f"inquiry-{ticket_num:03d}"
        
        overwrites = {
            guild.default_role: discord.PermissionOverwrite(read_messages=False),
            interaction.user: discord.PermissionOverwrite(read_messages=True, send_messages=True)
        }
        
        for role_name in ADMIN_ROLE_NAMES:
            role = discord.utils.get(guild.roles, name=role_name)
            if role:
                overwrites[role] = discord.PermissionOverwrite(read_messages=True, send_messages=True)
        
        for m_role in mention_roles:
            overwrites[m_role] = discord.PermissionOverwrite(read_messages=True, send_messages=True)

        try:
            channel = interaction.channel
            category = getattr(channel, "category", None)
            if category is None and hasattr(channel, "parent"):
                category = getattr(channel.parent, "category", None)

            ticket_channel = await guild.create_text_channel(
                name=channel_name,
                category=category,
                overwrites=overwrites,
                reason=f"Inquiry ticket for {interaction.user.display_name}"
            )
            
            embed = discord.Embed(
                title="✉️ お問い合わせチケット",
                description=(
                    f"**件名:** {self.subject.value}\n\n"
                    f"**内容:**\n{self.details.value}\n\n"
                    f"**作成者:** {interaction.user.mention}\n\n"
                    "内容の確認はこちらのチャンネルで行ってください。\n"
                    "完了したら下のボタンでチケットを閉じることができます。"
                ),
                color=discord.Color.blue()
            )
            
            mention_str = f"{interaction.user.mention}"
            if mention_roles:
                mention_str += " " + " ".join([r.mention for r in mention_roles])
            else:
                mentions = []
                for role_name in ADMIN_ROLE_NAMES:
                    role = discord.utils.get(guild.roles, name=role_name)
                    if role: mentions.append(role.mention)
                if mentions:
                    mention_str += " " + " ".join(mentions)

            await ticket_channel.send(content=mention_str, embed=embed, view=TicketControlView())
            await interaction.followup.send(f"✅ お問い合わせチケットを作成しました: {ticket_channel.mention}", ephemeral=True)
        except discord.Forbidden:
            await interaction.followup.send("❌ エラー: Botにチャンネル作成権限（チャンネルの管理）がありません。サーバー権限を確認してください。", ephemeral=True)
        except Exception as e:
            await interaction.followup.send(f"エラーが発生しました: {e}", ephemeral=True)

class InquiryRequestPanelView(discord.ui.View):
    def __init__(self):
        super().__init__(timeout=None)

    @discord.ui.button(label="お問い合わせチケットを作成", style=discord.ButtonStyle.primary, emoji="✉️", custom_id="persistent_inquiry_req_btn")
    async def request_button(self, interaction: discord.Interaction, button: discord.ui.Button):
        try:
            await interaction.response.send_modal(InquiryRequestModal())
        except Exception as e:
            print(f"[InquiryRequest Error] {e}")
            if not interaction.response.is_done():
                await interaction.response.send_message(f"❌ エラーが発生しました: {e}", ephemeral=True)
            else:
                await interaction.followup.send(f"❌ エラーが発生しました: {e}", ephemeral=True)

class InquirySetupRoleSelect(discord.ui.RoleSelect):
    def __init__(self):
        super().__init__(
            placeholder="通知先（メンション）ロールを選択...",
            min_values=1,
            max_values=10
        )

    async def callback(self, interaction: discord.Interaction):
        await interaction.response.defer(ephemeral=True)
        roles = self.values
        channel = interaction.channel
        
        await database.add_inquiry_panel(channel.id, [r.id for r in roles])
        
        embed = discord.Embed(
            title="✉️ お問い合わせ窓口",
            description=(
                "お問い合わせやご相談はこちらのボタンからチケットを作成してください。\n\n"
                "ボタンを押すと「件名」と「内容」の入力画面が開きます。"
            ),
            color=discord.Color.blue()
        )
        await channel.send(embed=embed, view=InquiryRequestPanelView())
        
        mentions_str = ", ".join([r.mention for r in roles])
        await interaction.followup.send(f"✅ お問い合わせパネルを設置し、通知先ロールを {mentions_str} に設定しました。", ephemeral=True)

class InquirySetupView(discord.ui.View):
    def __init__(self):
        super().__init__(timeout=180)
        self.add_item(InquirySetupRoleSelect())

# --- 匿名チャット ---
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

# --- カスタムチケット ---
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

# --- イベント管理 ---
class EventGroup(app_commands.Group):
    def __init__(self, bot):
        super().__init__(name="イベント", description="イベントのスケジュール管理を行います")
        self.bot = bot

    @app_commands.command(name="help", description="イベント管理機能の使い方を表示します")
    async def show_help(self, interaction: discord.Interaction):
        embed = discord.Embed(
            title="📅 イベントスケジュール管理機能の使い方",
            description="イベントや予定を簡単に登録・共有できます！",
            color=discord.Color.blue()
        )
        embed.add_field(name="1. /イベント 登録", value="新しいイベントを作成します。企画書のURLも登録可能です。", inline=False)
        embed.add_field(name="2. /イベント 一覧", value="登録されているイベントを一覧で表示します。リンクもクリックできます。", inline=False)
        embed.add_field(name="3. /イベント 修正", value="イベントの内容を修正したり、後から企画書を追加したりできます。", inline=False)
        embed.add_field(name="4. /イベント 削除", value="イベントを一覧から削除します。", inline=False)
        await interaction.response.send_message(embed=embed)

    @app_commands.command(name="登録", description="新しいイベントをスケジュールに登録します")
    @app_commands.describe(name="イベント名", start_date="開始日 (例: 5/10 21:00)", end_date="終了日（任意）", detail="詳細（任意）", proposal_url="企画書のURL（任意）")
    async def add_event(self, interaction: discord.Interaction, name: str, start_date: str, end_date: str = "", detail: str = "", proposal_url: str = ""):
        events = load_events()
        new_id = 1
        existing_ids = set(int(k) for k in events.keys() if k.isdigit())
        while new_id in existing_ids:
            new_id += 1
        
        events[str(new_id)] = {
            "name": name,
            "start_date": start_date,
            "end_date": end_date,
            "detail": detail,
            "proposal_url": proposal_url,
            "created_by": interaction.user.display_name
        }
        save_events(events)
        
        embed = discord.Embed(title="✅ イベントを登録しました", color=discord.Color.green())
        embed.add_field(name="ID", value=str(new_id), inline=False)
        embed.add_field(name="イベント名", value=name, inline=False)
        if end_date:
            embed.add_field(name="開始", value=start_date, inline=False)
            embed.add_field(name="終了", value=end_date, inline=False)
        else:
            embed.add_field(name="日時", value=f"{start_date}（1日のみ）", inline=False)
        if detail:
            embed.add_field(name="詳細", value=detail, inline=False)
        if proposal_url:
            embed.add_field(name="企画書", value=f"[リンク]({proposal_url})", inline=False)
            
        await interaction.response.send_message(embed=embed)

    @app_commands.command(name="一覧", description="登録されているイベントの一覧を表示します")
    async def list_events(self, interaction: discord.Interaction):
        events = load_events()
        if not events:
            await interaction.response.send_message("現在登録されているイベントはありません。")
            return
            
        embed = discord.Embed(title="📅 イベント一覧", color=discord.Color.blue())
        
        sorted_events = sorted(
            events.items(), 
            key=lambda item: parse_date(item[1].get("start_date", item[1].get("time", "未定")))
        )
        
        for event_id, info in sorted_events:
            name = info.get("name", "未定")
            start_date = info.get("start_date", info.get("time", "未定"))
            end_date = info.get("end_date", "")
            detail = info.get("detail", "")
            proposal_url = info.get("proposal_url", "")
            
            if end_date:
                value = f"**開始**: {start_date}\n**終了**: {end_date}"
            else:
                value = f"**日時**: {start_date}（1日のみ）"
            if detail:
                value += f"\n**詳細**: {detail}"
            if proposal_url:
                value += f"\n**企画書**: [リンク]({proposal_url})"
                
            embed.add_field(name=f"[ID: {event_id}] {name}", value=value, inline=False)
            
        await interaction.response.send_message(embed=embed)

    @app_commands.command(name="修正", description="登録済みのイベント内容を修正します")
    @app_commands.describe(event_id="修正するイベントのID", name="新しいイベント名（任意）", start_date="新しい開始日（任意）", end_date="新しい終了日（任意）", detail="新しい詳細（任意）", proposal_url="新しい企画書URL（任意）")
    async def edit_event(self, interaction: discord.Interaction, event_id: int, name: str = None, start_date: str = None, end_date: str = None, detail: str = None, proposal_url: str = None):
        if not has_event_manager_role(self.bot, interaction.user):
            await interaction.response.send_message("このコマンドを実行する権限がありません。", ephemeral=True)
            return
        events = load_events()
        eid_str = str(event_id)
        if eid_str not in events:
            await interaction.response.send_message(f"ID: {event_id} のイベントは見つかりませんでした。", ephemeral=True)
            return
            
        if name:
            events[eid_str]["name"] = name
        if start_date:
            events[eid_str]["start_date"] = start_date
        if end_date:
            events[eid_str]["end_date"] = end_date
        if detail:
            events[eid_str]["detail"] = detail
        if proposal_url:
            events[eid_str]["proposal_url"] = proposal_url
            
        save_events(events)
        await interaction.response.send_message(f"✅ ID: {event_id} のイベントを修正しました。")

    @app_commands.command(name="削除", description="登録済みのイベントを削除します")
    @app_commands.describe(event_id="削除するイベントのID")
    async def delete_event(self, interaction: discord.Interaction, event_id: int):
        if not has_event_manager_role(self.bot, interaction.user):
            await interaction.response.send_message("このコマンドを実行する権限がありません。", ephemeral=True)
            return
        events = load_events()
        eid_str = str(event_id)
        if eid_str not in events:
            await interaction.response.send_message(f"ID: {event_id} のイベントは見つかりませんでした。", ephemeral=True)
            return
            
        deleted_name = events[eid_str].get("name", "")
        del events[eid_str]
        save_events(events)
        await interaction.response.send_message(f"🗑️ イベント「{deleted_name}」(ID: {event_id}) を削除しました。")

# --- Cogの定義 ---
class Utility(commands.Cog):
    def __init__(self, bot):
        self.bot = bot

    @app_commands.command(name="help", description="Botのヘルプ・各種コマンドの使い方を表示します")
    async def main_help(self, interaction: discord.Interaction):
        embed = discord.Embed(
            title="ℹ️ ０番区bot ヘルプ",
            description="Botの主要なコマンドと、各役職向けヘルプコマンドの一覧です。",
            color=discord.Color.blue()
        )
        embed.add_field(name="💰 経済 / ユーザー用", value="・`/balance` - 所持金を確認します\n・`/pay <ユーザー> <金額>` - 他のユーザーにコインを送ります\n・`/rank` - レベル/経験値を確認します", inline=False)
        embed.add_field(name="📋 役職・役割向けヘルプ一覧", value="・`/評価員 help` - 評価の開始・確認方法など\n・`/面接官 help` - 面接官の入界手続きの処理について\n・`/賭博従業員 help` - ギャンブル設定・制限解除について\n・`/イベント help` - イベントの登録・修正・削除について", inline=False)
        await interaction.response.send_message(embed=embed, ephemeral=True)

    async def cog_load(self):
        self.bot.add_view(EmblemRequestPanelView())
        self.bot.add_view(ConfessionRequestPanelView())
        self.bot.add_view(TicketControlView())
        self.bot.add_view(TicketDeleteView())
        self.bot.add_view(InquiryRequestPanelView())
        self.bot.add_view(AnonymousChatPanelView())
        self.bot.add_view(CustomTicketPanelView())
        self.bot.add_dynamic_items(CustomTicketPanelButton, ReservationPanelButton)

        # コマンドグループの追加
        self.bot.tree.add_command(EventGroup(self.bot), override=True)

    async def cog_unload(self):
        self.bot.tree.remove_command("イベント")

    @commands.Cog.listener()
    async def on_guild_channel_delete(self, channel):
        await database.remove_inquiry_panel(channel.id)
        await database.remove_anonymous_chat(channel.id)
        if channel.guild:
            await database.remove_custom_ticket_panel(channel.guild.id, channel.id)

    @commands.Cog.listener()
    async def on_message(self, message: discord.Message):
        if message.author.bot:
            return
        if not message.guild:
            return

        panel_channel_ids = await database.get_panel_channel_by_dest(message.channel.id)
        if panel_channel_ids:
            for panel_id in panel_channel_ids:
                panel_channel = self.bot.get_channel(panel_id) or await self.bot.fetch_channel(panel_id)
                if panel_channel:
                    embed = discord.Embed(
                        description=message.content,
                        color=discord.Color.green(),
                        timestamp=message.created_at
                    )
                    embed.set_author(name="運営メンバー")
                    
                    files = []
                    if message.attachments:
                        for att in message.attachments:
                            try:
                                file = await att.to_file()
                                files.append(file)
                            except Exception:
                                pass
                                
                    await panel_channel.send(embed=embed, files=files)

async def setup(bot):
    await bot.add_cog(Utility(bot))
