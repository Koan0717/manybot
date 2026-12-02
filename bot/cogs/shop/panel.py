"""ショップのパネル（購入・お問い合わせ・従業員専用ボタン）。"""
import discord
import database
from helpers import get_setting

from .item_admin import ShopEmployeeView, ShopItemSelectView


class ShopInquiryModal(discord.ui.Modal, title="ショップお問い合わせ"):
    subject = discord.ui.TextInput(
        label="件名",
        placeholder="例: ○○商品の在庫について",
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

    def __init__(self, bot):
        super().__init__()
        self.bot = bot

    async def on_submit(self, interaction: discord.Interaction):
        await interaction.response.defer(ephemeral=True)
        guild = interaction.guild
        settings = await database.get_shop_settings(guild.id)
        emp_role_id = settings.get("employee_role_id")
        mgr_role_id = settings.get("manager_role_id")
        mention_role_ids = settings.get("inquiry_mention_role_ids") or []
        
        current_ticket_nums = []
        for c in guild.text_channels:
            if c.name.lower().startswith("shop-ticket-"):
                try:
                    num = int(c.name.split("-")[-1])
                    current_ticket_nums.append(num)
                except ValueError:
                    pass
        ticket_num = 1
        while ticket_num in current_ticket_nums:
            ticket_num += 1
        
        channel_name = f"shop-ticket-{ticket_num:03d}"
        
        overwrites = {
            guild.default_role: discord.PermissionOverwrite(read_messages=False),
            interaction.user: discord.PermissionOverwrite(read_messages=True, send_messages=True),
            guild.me: discord.PermissionOverwrite(read_messages=True, send_messages=True, manage_channels=True)
        }
        
        if emp_role_id and guild.get_role(emp_role_id):
            overwrites[guild.get_role(emp_role_id)] = discord.PermissionOverwrite(read_messages=True, send_messages=True)
        if mgr_role_id and guild.get_role(mgr_role_id):
            overwrites[guild.get_role(mgr_role_id)] = discord.PermissionOverwrite(read_messages=True, send_messages=True)
        for m_id in mention_role_ids:
            m_role = guild.get_role(m_id)
            if m_role:
                overwrites[m_role] = discord.PermissionOverwrite(read_messages=True, send_messages=True)
            
        try:
            ticket_channel = await guild.create_text_channel(
                name=channel_name,
                category=interaction.channel.category,
                overwrites=overwrites
            )
            
            mentions = [interaction.user.mention]
            valid_mentions = []
            for m_id in mention_role_ids:
                if guild.get_role(m_id):
                    valid_mentions.append(f"<@&{m_id}>")
            if valid_mentions:
                mentions.extend(valid_mentions)
            else:
                if emp_role_id and guild.get_role(emp_role_id):
                    mentions.append(f"<@&{emp_role_id}>")
                if mgr_role_id and guild.get_role(mgr_role_id):
                    mentions.append(f"<@&{mgr_role_id}>")
            mention_str = " ".join(mentions)
            
            embed = discord.Embed(
                title="🛒 ショップお問い合わせチケット",
                description=(
                    f"**件名:** {self.subject.value}\n\n"
                    f"**内容:**\n{self.details.value}\n\n"
                    f"**作成者:** {interaction.user.mention}\n\n"
                    "内容の確認はこちらのチャンネルで行ってください。\n"
                    "完了したら下のボタンでチケットを閉じることができます。"
                ),
                color=discord.Color.gold()
            )
            
            from cogs.utility import TicketControlView
            await ticket_channel.send(content=mention_str, embed=embed, view=TicketControlView())
            await interaction.followup.send(f"お問い合わせチャンネル {ticket_channel.mention} を作成しました。", ephemeral=True)
        except Exception as e:
            await interaction.followup.send(f"チケットの作成に失敗しました: {e}", ephemeral=True)


class ShopPanelView(discord.ui.View):
    def __init__(self, bot):
        super().__init__(timeout=None)
        self.bot = bot

    @discord.ui.button(label="ショップを開く", style=discord.ButtonStyle.primary, emoji="🛒", custom_id="shop_panel_open_btn")
    async def open_shop(self, interaction: discord.Interaction, button: discord.ui.Button):
        await interaction.response.defer(ephemeral=True)
        items = await database.get_shop_items(interaction.guild_id)
        if not items:
            return await interaction.followup.send("現在販売中の商品はありません。", ephemeral=True)
        
        currency_name = get_setting(self.bot, "CURRENCY_NAME") or "コイン"
        embed = discord.Embed(title="🛒 ショップ", description="購入したい商品を選択してください。", color=discord.Color.gold())
        for item in items:
            target_role_ids = item.get("target_role_ids") or []
            target_text = "誰でも"
            if target_role_ids:
                target_roles = [interaction.guild.get_role(rid).mention for rid in target_role_ids if interaction.guild.get_role(rid)]
                if target_roles:
                    target_text = "、".join(target_roles)
            
            is_eval_extend = item.get("is_eval_extend", False)
            if is_eval_extend:
                effect_text = f"評価期間延長 ({item['extend_days']}日間)"
            else:
                reward_role_ids = item.get("reward_role_ids") or []
                reward_text = "なし"
                if reward_role_ids:
                    reward_roles = [interaction.guild.get_role(rid).mention for rid in reward_role_ids if interaction.guild.get_role(rid)]
                    if reward_roles:
                        reward_text = "、".join(reward_roles)
                
                duration_days = item.get("duration_days")
                if reward_role_ids and duration_days and duration_days > 0:
                    reward_text += f" (有効期限: {duration_days}日間)"
                effect_text = reward_text
                
            embed.add_field(name=f"🛒 {item['name']} (価格: {item['price']:,} {currency_name})", value=f"**用途:** {item['usage']}\n**対象:** {target_text}\n**効果:** {effect_text}", inline=False)
        
        await interaction.followup.send(embed=embed, view=ShopItemSelectView(items, "buy", self.bot), ephemeral=True)

    @discord.ui.button(label="お問い合わせ", style=discord.ButtonStyle.secondary, emoji="✉️", custom_id="shop_panel_ticket_btn")
    async def open_ticket(self, interaction: discord.Interaction, button: discord.ui.Button):
        await interaction.response.send_modal(ShopInquiryModal(self.bot))

    @discord.ui.button(label="従業員専用", style=discord.ButtonStyle.danger, emoji="🔒", custom_id="shop_panel_employee_btn")
    async def employee_panel(self, interaction: discord.Interaction, button: discord.ui.Button):
        await interaction.response.defer(ephemeral=True)
        settings = await database.get_shop_settings(interaction.guild_id)
        emp_role_id = settings.get("employee_role_id")
        mgr_role_id = settings.get("manager_role_id")
        
        user_roles = [r.id for r in interaction.user.roles]
        
        is_emp = emp_role_id in user_roles
        is_mgr = mgr_role_id in user_roles or interaction.user.guild_permissions.administrator
        
        if not (is_emp or is_mgr):
            return await interaction.followup.send("この機能を使用する権限がありません。", ephemeral=True)
            
        if is_mgr:
            embed = discord.Embed(title="🔒 従業員・統括専用パネル", description="商品の追加や編集、削除を行えます。", color=discord.Color.red())
            await interaction.followup.send(embed=embed, view=ShopEmployeeView(self.bot, interaction.guild_id), ephemeral=True)
        else:
            await interaction.followup.send("従業員として認証されました。現在、従業員向けの操作パネルは統括機能のみ提供されています。", ephemeral=True)
