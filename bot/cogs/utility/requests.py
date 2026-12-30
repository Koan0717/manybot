"""スタンプ・告解・問い合わせの申請パネル。"""
import discord
import database
from helpers import (
    get_setting,
    get_role_by_setting,
    EMBLEM_MANAGER_ROLE_NAME,
    EMBLEM_MASTER_ROLE_NAME,
    CONFESSION_PRIEST_ROLE_NAME,
    PRIEST_ROLE_NAME,
    ADMIN_ROLE_NAMES,
)

from .tickets import TicketControlView


def find_stamp_price_item(panel: dict | None, item_id: str | None) -> dict | None:
    """panel の stamp_price_items から item_id に一致する項目辞書を返す。"""
    if not panel or not item_id:
        return None
    items = panel.get("stamp_price_items") or []
    if not isinstance(items, list):
        return None
    for entry in items:
        if isinstance(entry, dict) and str(entry.get("id") or "") == str(item_id):
            return entry
    return None


def resolve_stamp_price(panel: dict | None, staff_user_id: int, item_id: str | None = None) -> int:
    """スタンプチケットの料金（項目指定時は項目基本料金および担当者×項目個別上書き）を解決する。"""
    if not panel:
        return 0
    mode = panel.get("stamp_price_mode", "uniform")
    item = find_stamp_price_item(panel, item_id)
    if item is not None:
        try:
            base_item_price = max(0, int(item.get("price") or 0))
        except (TypeError, ValueError):
            base_item_price = 0
        if mode == "per_staff":
            staff_item_prices = panel.get("stamp_staff_item_prices") or {}
            if isinstance(staff_item_prices, dict):
                item_map = staff_item_prices.get(str(staff_user_id))
                if isinstance(item_map, dict) and str(item.get("id")) in item_map:
                    try:
                        return max(0, int(item_map[str(item.get("id"))]))
                    except (TypeError, ValueError):
                        pass
        return base_item_price

    try:
        default_price = max(0, int(panel.get("stamp_default_price") or 0))
    except (TypeError, ValueError):
        default_price = 0
    if mode == "per_staff":
        staff_prices = panel.get("stamp_staff_prices") or {}
        if isinstance(staff_prices, dict):
            key = str(staff_user_id)
            if key in staff_prices:
                try:
                    return max(0, int(staff_prices[key]))
                except (TypeError, ValueError):
                    pass
    return default_price


def resolve_stamp_effective_price(
    panel: dict | None,
    staff_user_id: int,
    is_first_free_eligible: bool = False,
    item_id: str | None = None,
) -> tuple[int, int, bool]:
    """(実際に支払う金額, 通常料金, 初回無料が適用されたか) を返す。"""
    base_price = resolve_stamp_price(panel, staff_user_id, item_id=item_id)
    first_free_enabled = bool(panel.get("stamp_first_free_enabled")) if panel else False
    item = find_stamp_price_item(panel, item_id)
    item_allows_first_free = True if item is None else (item.get("first_free_eligible", True) is not False)
    first_free_applied = bool(
        is_first_free_eligible and first_free_enabled and item_allows_first_free and base_price > 0
    )
    effective_price = 0 if first_free_applied else base_price
    return effective_price, base_price, first_free_applied


def _format_item_option_description(
    panel: dict | None,
    item: dict,
    currency_name: str,
    is_first_free_eligible: bool,
) -> str:
    """項目選択セレクトボックスの説明文を作成する。"""
    try:
        base_price = max(0, int(item.get("price") or 0))
    except (TypeError, ValueError):
        base_price = 0
    first_free_enabled = bool(panel.get("stamp_first_free_enabled")) if panel else False
    item_allows_free = item.get("first_free_eligible", True) is not False
    item_id = str(item.get("id") or "")

    has_staff_override = False
    if panel and panel.get("stamp_price_mode") == "per_staff":
        staff_item_prices = panel.get("stamp_staff_item_prices") or {}
        if isinstance(staff_item_prices, dict):
            has_staff_override = any(
                isinstance(m, dict) and item_id in m for m in staff_item_prices.values()
            )

    if has_staff_override:
        if first_free_enabled and is_first_free_eligible and item_allows_free:
            return f"初回無料対象 | 基本 {base_price:,}{currency_name}（担当者により異なる）"[:100]
        if first_free_enabled and is_first_free_eligible and not item_allows_free:
            return f"基本 {base_price:,}{currency_name}（担当者により異なる）（初回無料対象外）"[:100]
        return f"基本 {base_price:,}{currency_name}（担当者により異なる）"[:100]

    if first_free_enabled and is_first_free_eligible and item_allows_free and base_price > 0:
        return f"初回無料（通常 {base_price:,}{currency_name}）"[:100]
    if base_price > 0:
        suffix = "（初回無料対象外）" if (first_free_enabled and is_first_free_eligible and not item_allows_free) else ""
        return f"料金: {base_price:,}{currency_name}{suffix}"[:100]
    return "料金: 無料"


class EmblemConfirmView(discord.ui.View):
    """担当者選択後に料金確認と確定・キャンセルを行うビュー。"""

    def __init__(
        self,
        target_member,
        price: int,
        currency_name: str,
        requester_id: int,
        original_price: int | None = None,
        first_free_applied: bool = False,
        panel_id: int | None = None,
        item_id: str | None = None,
        item_name: str | None = None,
    ):
        super().__init__(timeout=120)
        self.target_member = target_member
        self.price = max(0, int(price or 0))
        self.currency_name = currency_name or "コイン"
        self.requester_id = requester_id
        self.original_price = self.price if original_price is None else max(0, int(original_price or 0))
        self.first_free_applied = bool(first_free_applied)
        self.panel_id = panel_id
        self.item_id = item_id
        self.item_name = item_name

    async def interaction_check(self, interaction: discord.Interaction) -> bool:
        if interaction.user.id != self.requester_id:
            await interaction.response.send_message("❌ この操作は依頼者ご本人のみ行えます。", ephemeral=True)
            return False
        return True

    @discord.ui.button(label="確定", style=discord.ButtonStyle.success, emoji="✅")
    async def confirm_button(self, interaction: discord.Interaction, button: discord.ui.Button):
        if self.price > 0:
            balance = await database.get_balance(interaction.guild.id, interaction.user.id)
            if balance < self.price:
                return await interaction.response.send_message(
                    f"❌ 残高が不足しています。（必要: **{self.price:,}{self.currency_name}** / 現在: **{balance:,}{self.currency_name}**）",
                    ephemeral=True
                )
        await interaction.response.send_modal(
            EmblemRequestModal(
                self.target_member,
                price=self.price,
                currency_name=self.currency_name,
                payment_enabled=True,
                original_price=self.original_price,
                first_free_applied=self.first_free_applied,
                panel_id=self.panel_id,
                item_id=self.item_id,
                item_name=self.item_name,
            )
        )

    @discord.ui.button(label="キャンセル", style=discord.ButtonStyle.secondary, emoji="✖️")
    async def cancel_button(self, interaction: discord.Interaction, button: discord.ui.Button):
        self.stop()
        await interaction.response.edit_message(content="❌ スタンプ制作依頼をキャンセルしました。", view=None)


class EmblemRequestModal(discord.ui.Modal, title='スタンプ制作依頼'):
    details = discord.ui.TextInput(
        label='依頼内容の詳細',
        style=discord.TextStyle.paragraph,
        placeholder='例: 自分のアイコンを使った「了解」スタンプをお願いします！',
        required=True,
        max_length=500
    )

    def __init__(
        self,
        target_member,
        price: int = 0,
        currency_name: str = "コイン",
        payment_enabled: bool = False,
        original_price: int | None = None,
        first_free_applied: bool = False,
        panel_id: int | None = None,
        item_id: str | None = None,
        item_name: str | None = None,
    ):
        modal_title = f"{item_name}の制作依頼"[:45] if item_name else "スタンプ制作依頼"
        super().__init__(title=modal_title)
        self.target_member = target_member
        self.price = max(0, int(price or 0))
        self.currency_name = currency_name or "コイン"
        self.payment_enabled = bool(payment_enabled)
        self.original_price = self.price if original_price is None else max(0, int(original_price or 0))
        self.first_free_applied = bool(first_free_applied)
        self.panel_id = panel_id
        self.item_id = item_id
        self.item_name = item_name

    async def on_submit(self, interaction: discord.Interaction):
        await interaction.response.defer(ephemeral=True)
        bot = interaction.client
        guild = interaction.guild

        # 初回無料の排他確保、または料金が設定されている場合は先にBOTへ支払う（作成失敗時は取り消し・返金）
        claimed_usage_id = None
        charged = False
        ticket_created = False
        paid_to_bot_id = None
        bot_mention = bot.user.mention if getattr(bot, "user", None) else "BOT"
        usage_item_kwargs = (
            {"item_id": self.item_id, "item_name": self.item_name}
            if (self.item_id or self.item_name)
            else {}
        )
        if self.payment_enabled and self.first_free_applied:
            claimed_usage_id = await database.claim_stamp_ticket_first_free(
                guild.id,
                interaction.user.id,
                panel_id=self.panel_id,
                staff_user_id=self.target_member.id,
                **usage_item_kwargs,
            )
            if claimed_usage_id is None:
                return await interaction.followup.send(
                    "❌ 初回無料枠はすでに使用済みです。もう一度パネルからやり直してください。",
                    ephemeral=True,
                )
        elif self.payment_enabled and self.price > 0:
            if getattr(bot, "user", None):
                paid_to_bot_id = bot.user.id
                ok = await database.transfer_balance(
                    guild.id,
                    interaction.user.id,
                    paid_to_bot_id,
                    self.price,
                    source="stamp_ticket",
                )
            else:
                ok = await database.remove_balance(guild.id, interaction.user.id, self.price)
            if not ok:
                balance = await database.get_balance(guild.id, interaction.user.id)
                return await interaction.followup.send(
                    f"❌ 残高が不足しています。（必要: **{self.price:,}{self.currency_name}** / 現在: **{balance:,}{self.currency_name}**）",
                    ephemeral=True
                )
            charged = True
        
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

            if self.first_free_applied:
                fee_text = f"無料（初回無料 / 通常 {self.original_price:,} {self.currency_name}）"
            elif charged:
                fee_text = f"{self.price:,} {self.currency_name}（支払い済み / 支払先: {bot_mention}）"
            else:
                fee_text = f"{self.price:,} {self.currency_name}" if self.price > 0 else "無料"
            embed_title = f"🎨 {self.item_name}制作依頼チケット"[:256] if self.item_name else "🎨 スタンプ制作依頼チケット"
            item_line = f"**依頼種類:** {self.item_name}\n" if self.item_name else ""
            embed = discord.Embed(
                title=embed_title,
                description=(
                    f"{item_line}"
                    f"**依頼者:** {interaction.user.mention}\n"
                    f"**担当者:** {self.target_member.mention}\n"
                    f"**料金:** {fee_text}\n\n"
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
            ticket_created = True
            if claimed_usage_id is not None:
                try:
                    await database.update_stamp_ticket_usage_channel(guild.id, claimed_usage_id, ticket_channel.id)
                except Exception as log_err:
                    print(f"[StampTicket] failed to update usage channel: {log_err}")
            else:
                try:
                    await database.record_stamp_ticket_usage(
                        guild.id,
                        interaction.user.id,
                        panel_id=self.panel_id,
                        staff_user_id=self.target_member.id,
                        price_paid=self.price if charged else 0,
                        used_first_free=False,
                        channel_id=ticket_channel.id,
                        **usage_item_kwargs,
                    )
                except Exception as log_err:
                    print(f"[StampTicket] failed to record usage: {log_err}")
            if charged:
                await ticket_channel.send(
                    f"💰 {interaction.user.mention} 様が **{self.price:,}{self.currency_name}** を支払い済みです。（支払先: {bot_mention}）"
                )
            if self.first_free_applied:
                paid_note = "（初回無料適用）"
            elif charged:
                paid_note = f"（**{self.price:,}{self.currency_name}**を{bot_mention}へ支払い済み）"
            else:
                paid_note = ""
            await interaction.followup.send(f"✅ チケットを作成しました: {ticket_channel.mention}{paid_note}", ephemeral=True)
        except discord.Forbidden:
            if not ticket_created:
                if charged:
                    if paid_to_bot_id:
                        await database.transfer_balance(
                            guild.id, paid_to_bot_id, interaction.user.id, self.price, source="stamp_ticket_refund"
                        )
                    else:
                        await database.add_balance(guild.id, interaction.user.id, self.price)
                if claimed_usage_id is not None:
                    try:
                        await database.delete_stamp_ticket_usage(guild.id, claimed_usage_id)
                    except Exception:
                        pass
            await interaction.followup.send("❌ エラー: Botにチャンネル作成権限（チャンネルの管理）がありません。Botの権限設定を確認してください。", ephemeral=True)
        except Exception as e:
            if not ticket_created:
                if charged:
                    if paid_to_bot_id:
                        await database.transfer_balance(
                            guild.id, paid_to_bot_id, interaction.user.id, self.price, source="stamp_ticket_refund"
                        )
                    else:
                        await database.add_balance(guild.id, interaction.user.id, self.price)
                if claimed_usage_id is not None:
                    try:
                        await database.delete_stamp_ticket_usage(guild.id, claimed_usage_id)
                    except Exception:
                        pass
            await interaction.followup.send(f"❌ エラーが発生しました: {e}", ephemeral=True)


class EmblemItemSelectView(discord.ui.View):
    """制作項目（ポスター・ヘッダー等）を選択するビュー。"""

    def __init__(self, bot, guild, panel: dict | None = None, is_first_free_eligible: bool = False):
        super().__init__(timeout=60)
        self.bot = bot
        self.guild = guild
        self.panel = panel
        self.is_first_free_eligible = bool(is_first_free_eligible)
        self.currency_name = get_setting(bot, "CURRENCY_NAME", guild.id) or "コイン"
        raw_items = (panel.get("stamp_price_items") or []) if panel else []
        self.items = [
            it for it in raw_items
            if isinstance(it, dict) and str(it.get("id") or "") and str(it.get("name") or "").strip()
        ][:25]

        options = [
            discord.SelectOption(
                label=str(it["name"])[:100],
                value=str(it["id"])[:100],
                description=_format_item_option_description(
                    self.panel, it, self.currency_name, self.is_first_free_eligible
                ),
            )
            for it in self.items
        ]
        self.item_select = discord.ui.Select(
            placeholder="依頼する種類（項目）を選択してください...",
            options=options,
        )
        self.item_select.callback = self._select_callback
        self.add_item(self.item_select)

    async def _select_callback(self, interaction: discord.Interaction):
        try:
            selected_id = str(interaction.data["values"][0])
            selected_item = next((it for it in self.items if str(it["id"]) == selected_id), None)
            if not selected_item:
                await interaction.response.send_message("選択された項目が見つかりませんでした。", ephemeral=True)
                return
            view = EmblemSelectView(
                self.bot,
                self.guild,
                panel=self.panel,
                is_first_free_eligible=self.is_first_free_eligible,
                selected_item=selected_item,
            )
            await interaction.response.edit_message(
                content=f"種類: **{selected_item['name']}**\n担当者を選択してください：",
                view=view,
            )
        except Exception as e:
            if not interaction.response.is_done():
                await interaction.response.send_message(f"❌ エラーが発生しました: {e}", ephemeral=True)


class EmblemSelectView(discord.ui.View):
    def __init__(
        self,
        bot,
        guild,
        panel: dict | None = None,
        is_first_free_eligible: bool = False,
        selected_item: dict | None = None,
    ):
        super().__init__(timeout=60)
        self.bot = bot
        self.guild = guild
        self.panel = panel
        self.panel_id = panel.get("id") if panel else None
        self.payment_enabled = bool(panel.get("stamp_payment_enabled")) if panel else False
        self.is_first_free_eligible = bool(is_first_free_eligible)
        self.selected_item = selected_item
        self.selected_item_id = str(selected_item.get("id")) if selected_item and selected_item.get("id") else None
        self.selected_item_name = str(selected_item.get("name")) if selected_item and selected_item.get("name") else None
        self.currency_name = get_setting(bot, "CURRENCY_NAME", guild.id) or "コイン"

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
            if self.payment_enabled:
                effective_price, base_price, first_free_applied = resolve_stamp_effective_price(
                    self.panel,
                    member.id,
                    self.is_first_free_eligible,
                    item_id=self.selected_item_id,
                )
                if first_free_applied:
                    price_label = f"料金: 初回無料（通常 {base_price:,}{self.currency_name}）"
                elif effective_price > 0:
                    price_label = f"料金: {effective_price:,}{self.currency_name}"
                else:
                    price_label = "料金: 無料"
                desc = f"{price_label} | @{member.name}"[:100]
            else:
                desc = f"{member.name}"[:100]
            options.append(discord.SelectOption(
                label=member.display_name[:100],
                value=str(member.id),
                description=desc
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

        if self.selected_item is not None:
            self.back_button = discord.ui.Button(
                label="← 種類を選び直す",
                style=discord.ButtonStyle.secondary,
            )
            self.back_button.callback = self._back_to_items_callback
            self.add_item(self.back_button)

    async def _back_to_items_callback(self, interaction: discord.Interaction):
        try:
            view = EmblemItemSelectView(
                self.bot,
                self.guild,
                panel=self.panel,
                is_first_free_eligible=self.is_first_free_eligible,
            )
            await interaction.response.edit_message(
                content="依頼する種類（項目）を選択してください：",
                view=view,
            )
        except Exception as e:
            if not interaction.response.is_done():
                await interaction.response.send_message(f"❌ エラーが発生しました: {e}", ephemeral=True)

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

            if not self.payment_enabled:
                await interaction.response.send_modal(
                    EmblemRequestModal(
                        target_member,
                        payment_enabled=False,
                        panel_id=self.panel_id,
                        item_id=self.selected_item_id,
                        item_name=self.selected_item_name,
                    )
                )
                return

            effective_price, base_price, first_free_applied = resolve_stamp_effective_price(
                self.panel,
                target_member.id,
                self.is_first_free_eligible,
                item_id=self.selected_item_id,
            )
            currency = self.currency_name
            item_prefix = f"種類: **{self.selected_item_name}**\n" if self.selected_item_name else ""
            not_eligible_note = (
                "\n※ この項目は初回無料の対象外です。"
                if (
                    self.selected_item is not None
                    and self.panel
                    and bool(self.panel.get("stamp_first_free_enabled"))
                    and self.is_first_free_eligible
                    and self.selected_item.get("first_free_eligible", True) is False
                    and effective_price > 0
                )
                else ""
            )
            if first_free_applied:
                msg = (
                    f"{item_prefix}"
                    f"担当者: **{target_member.display_name}**\n"
                    f"**初回無料**が適用されます！（通常 {base_price:,}{currency} → **無料**）\n"
                    f"依頼を進めますか？"
                )
            elif effective_price > 0:
                bot_mention = interaction.client.user.mention if getattr(interaction.client, "user", None) else "BOT"
                msg = (
                    f"{item_prefix}"
                    f"担当者: **{target_member.display_name}**\n"
                    f"**{effective_price:,}{currency}**かかりますがよろしいでしょうか？\n"
                    f"（支払先: {bot_mention}）{not_eligible_note}"
                )
            else:
                msg = (
                    f"{item_prefix}"
                    f"担当者: **{target_member.display_name}**\n"
                    f"料金は**無料（0{currency}）**です。依頼を進めますか？"
                )
            confirm_view = EmblemConfirmView(
                target_member=target_member,
                price=effective_price,
                currency_name=currency,
                requester_id=interaction.user.id,
                original_price=base_price,
                first_free_applied=first_free_applied,
                panel_id=self.panel_id,
                item_id=self.selected_item_id,
                item_name=self.selected_item_name,
            )
            await interaction.response.edit_message(content=msg, view=confirm_view)
        except Exception as e:
            if not interaction.response.is_done():
                await interaction.response.send_message(f"❌ エラーが発生しました: {e}", ephemeral=True)


class EmblemRequestPanelView(discord.ui.View):
    def __init__(self):
        super().__init__(timeout=None)

    @discord.ui.button(label="スタンプを依頼する", style=discord.ButtonStyle.primary, emoji="🎨", custom_id="persistent_emblem_req_btn")
    async def request_button(self, interaction: discord.Interaction, button: discord.ui.Button):
        try:
            await interaction.response.defer(ephemeral=True)
            panel = await database.get_stamp_ticket_panel(interaction.guild.id, interaction.channel.id)
            is_first_free_eligible = False
            if panel and panel.get("stamp_payment_enabled") and panel.get("stamp_first_free_enabled"):
                is_first_free_eligible = not await database.has_used_stamp_ticket(interaction.guild.id, interaction.user.id)
            items = (panel.get("stamp_price_items") or []) if panel else []
            if panel and panel.get("stamp_payment_enabled") and any(isinstance(it, dict) and it.get("id") and it.get("name") for it in items):
                view = EmblemItemSelectView(
                    interaction.client,
                    interaction.guild,
                    panel=panel,
                    is_first_free_eligible=is_first_free_eligible,
                )
                await interaction.followup.send("依頼する種類（項目）を選択してください：", view=view, ephemeral=True)
            else:
                view = EmblemSelectView(
                    interaction.client,
                    interaction.guild,
                    panel=panel,
                    is_first_free_eligible=is_first_free_eligible,
                )
                await interaction.followup.send("担当者を選択してください：", view=view, ephemeral=True)
        except Exception as e:
            if not interaction.response.is_done():
                await interaction.response.send_message(f"❌ エラーが発生しました: {e}", ephemeral=True)
            else:
                await interaction.followup.send(f"❌ エラーが発生しました: {e}", ephemeral=True)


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
