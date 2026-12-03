"""/運営・/評価落ち・/銀行員 のコマンド。"""
import discord
from discord import app_commands
import re
import database
import server_template
from helpers import (
    get_setting,
    has_admin_role,
    is_admin,
    is_admin_or_interviewer,
    is_admin_or_banker,
    send_log,
)

from .evaluation_failure import trigger_evaluation_failure
from .ui import CustomRolePanelSetupModal, ServerBuildConfirmView, StickyTemplateModal
from .db_report import build_db_diagnosis_embed


class AdminGroup(app_commands.Group):
    def __init__(self, bot):
        super().__init__(name="運営", description="運営管理者専用コマンド")
        self.bot = bot

    @app_commands.command(name="ボット名変更", description="【運営専用】このサーバー内でのボットの名前（ニックネーム）を変更します。")
    @app_commands.describe(nickname="新しい名前を入力してください。未入力の場合は元の名前に戻ります。")
    @is_admin()
    async def set_bot_nickname(self, interaction: discord.Interaction, nickname: str = None):
        await interaction.response.defer(ephemeral=True)
        try:
            await interaction.guild.me.edit(nick=nickname)
            if nickname:
                await interaction.followup.send(f"✅ ボットの名前を `{nickname}` に変更しました。", ephemeral=True)
            else:
                await interaction.followup.send("✅ ボットの名前を元に戻しました。", ephemeral=True)
        except discord.Forbidden:
            await interaction.followup.send("❌ エラー: ボットの名前を変更する権限がありません。（ボットのロールが一番上にあるか確認してください）", ephemeral=True)
        except Exception as e:
            await interaction.followup.send(f"❌ エラーが発生しました: {e}", ephemeral=True)

    @app_commands.command(name="サーバー構築", description="【運営専用】テンプレートからロール・カテゴリー・チャンネルを一括作成します")
    @app_commands.describe(
        template="作るサーバーの種類",
        apply_settings="作ったロール・チャンネルを Bot の設定（評価・面接など）に反映するか",
        sync_permissions="既にあるカテゴリー・チャンネルの見える範囲もテンプレートに合わせて更新するか",
    )
    @app_commands.choices(template=[
        app_commands.Choice(name=f"{t['name']}（{t['description']}）", value=k) for k, t in server_template.TEMPLATES.items()
    ] + [app_commands.Choice(name="📝 保存したテンプレート（ダッシュボード「サーバー作成」で保存）", value="custom")])
    @app_commands.rename(template="テンプレート", apply_settings="設定に反映", sync_permissions="権限を更新")
    @is_admin()
    async def build_server(self, interaction: discord.Interaction, template: app_commands.Choice[str], apply_settings: bool = True, sync_permissions: bool = False):
        me = interaction.guild.me.guild_permissions
        if not (me.manage_roles and me.manage_channels):
            return await interaction.response.send_message("❌ Bot に「ロールの管理」と「チャンネルの管理」の権限が必要です。", ephemeral=True)
        if template.value == "custom":
            try:
                tpl = await server_template.load_saved_template(interaction.guild.id)
            except Exception as e:
                return await interaction.response.send_message(f"❌ 保存したテンプレートを読み込めませんでした: {e}", ephemeral=True)
            if not tpl:
                return await interaction.response.send_message(
                    "❌ 保存したテンプレートがありません。ダッシュボードの「サーバー作成」でロール名を入力して「テンプレ保存」を押してください。",
                    ephemeral=True)
        else:
            tpl = server_template.TEMPLATES[template.value]
        embed = discord.Embed(
            title=f"🏗️ 「{tpl['name']}」を構築しますか？",
            description=(
                f"{server_template.plan_summary(tpl)} を作成します。\n"
                + ("同じ名前のものが既にあれば作らずにそのまま使います。"
                 + ("\n**既存のカテゴリー・チャンネルの権限もテンプレートに合わせて更新します**（テンプレートのロール以外の個別設定は残します）。"
                    if sync_permissions else "（既存の権限は変更しません）"))
            ),
            color=discord.Color.gold(),
        )
        for cat in tpl["categories"]:
            embed.add_field(name=cat["name"], value="\n".join(c["name"] for c in cat["channels"])[:1024], inline=True)
        embed.add_field(name="ロール", value="\n".join(r["name"] for r in tpl["roles"])[:1024], inline=False)
        await interaction.response.send_message(
            embed=embed, view=ServerBuildConfirmView(self.bot, interaction.user.id, tpl, apply_settings, sync_permissions), ephemeral=True)

    @app_commands.command(name="データベース診断", description="【運営専用】このサーバーのデータがどのデータベースに入っているかを確認します")
    @app_commands.describe(refresh="接続先のキャッシュを破棄してから確認します")
    @is_admin()
    async def db_diagnose(self, interaction: discord.Interaction, refresh: bool = False):
        await interaction.response.defer(ephemeral=True)
        try:
            embed = await build_db_diagnosis_embed(interaction.guild.id, refresh=refresh)
        except Exception as e:
            return await interaction.followup.send(f"❌ 診断に失敗しました: {e}", ephemeral=True)
        await interaction.followup.send(embed=embed, ephemeral=True)

    @app_commands.command(name="任意ロールパネル設置", description="【運営専用】ユーザーがリアクションを押すことで自由に付与・剥奪できるロールパネルを設置します")
    @is_admin()
    async def reaction_role_setup(self, interaction: discord.Interaction):
        await interaction.response.send_modal(CustomRolePanelSetupModal())

    @app_commands.command(name="固定テンプレート設定", description="【運営専用】このチャンネルのチャットテンプレートを固定し、常に最新の発言として自動更新します")
    @is_admin()
    async def sticky_template_create(self, interaction: discord.Interaction):
        await interaction.response.send_modal(StickyTemplateModal())

    @app_commands.command(name="固定テンプレート削除", description="【運営専用】このチャンネルに設定されている固定テンプレートを削除します")
    @is_admin()
    async def sticky_template_delete(self, interaction: discord.Interaction):
        await interaction.response.defer(ephemeral=True)
        sticky_data = await database.get_sticky_template(interaction.channel.id)
        if not sticky_data:
            return await interaction.followup.send("⚠️ このチャンネルには固定テンプレートが設定されていません。", ephemeral=True)
            
        if sticky_data["last_message_id"]:
            try:
                old_msg = await interaction.channel.fetch_message(sticky_data["last_message_id"])
                await old_msg.delete()
            except Exception:
                pass
                
        await database.remove_sticky_template(interaction.channel.id)
        await interaction.followup.send("🗑️ 固定テンプレートの設定を削除しました。", ephemeral=True)

    @app_commands.command(name="チャット消去", description="【運営・面接官専用】チャンネル内のメッセージを指定された件数分、一括削除します")
    @is_admin_or_interviewer()
    async def clear_chat(self, interaction: discord.Interaction, count: int):
        if count <= 0:
            return await interaction.response.send_message("1以上の件数を指定してください。", ephemeral=True)
        await interaction.response.defer(ephemeral=True)
        ch_perms = interaction.channel.permissions_for(interaction.guild.me)
        if not ch_perms.manage_messages:
            return await interaction.followup.send("❌ エラー: Botにこのチャンネルの「メッセージの管理」権限がありません。", ephemeral=True)
        try:
            deleted = await interaction.channel.purge(limit=count)
            await interaction.followup.send(f"🧹 メッセージを {len(deleted)} 件削除しました。", ephemeral=True)
        except discord.Forbidden:
            await interaction.followup.send("❌ エラー: メッセージの削除権限がありません。", ephemeral=True)
        except Exception as e:
            await interaction.followup.send(f"❌ メッセージ削除中にエラーが発生しました: {e}", ephemeral=True)

    @app_commands.command(name="手動付与", description="【運営専用】指定したユーザー（複数）またはロール全員に通貨を直接発行して付与します")
    @is_admin_or_banker()
    @app_commands.describe(amount="金額", users="付与するユーザー達（メンションまたはIDを複数指定）", role="付与するロール")
    async def manual_issue(self, interaction: discord.Interaction, amount: int, users: str = None, role: discord.Role = None):
        await interaction.response.defer()
        if amount <= 0:
            return await interaction.followup.send("❌ 1以上の金額を指定してください。", ephemeral=True)
            
        if not users and not role:
            return await interaction.followup.send("❌ `users` または `role` のいずれかを指定してください。", ephemeral=True)

        cur_name = get_setting(self.bot, "CURRENCY_NAME") or "コイン"
        minus_target_ids = get_setting(self.bot, "MINUS_TARGET_ROLE_IDS") or []
        
        # ユーザー指定がある場合
        if users:
            import re
            user_ids = set(re.findall(r'\d{17,19}', users))
            if not user_ids:
                await interaction.followup.send("❌ ユーザーを正しく指定してください（メンションまたはID）。", ephemeral=True)
            else:
                success_users = []
                for uid_str in user_ids:
                    uid = int(uid_str)
                    member = interaction.guild.get_member(uid)
                    if not member:
                        continue
                    new_bal = await database.add_balance(interaction.guild.id, member.id, amount)
                    success_users.append(member.mention)
                    
                    if new_bal < 0:
                        member_roles = [r.id for r in member.roles]
                        if any(rid in minus_target_ids for rid in member_roles):
                            await trigger_evaluation_failure(interaction.guild, member, "通貨マイナスになったため", interaction.user, self.bot)

                if success_users:
                    users_str = " ".join(success_users)
                    if len(success_users) == 1:
                        msg = f"💵 {users_str} に **{amount} {cur_name}** を付与しました。"
                    else:
                        msg = f"💵 {users_str} の計**{len(success_users)}名**に **{amount} {cur_name}** を付与しました。"
                        
                    if len(msg) > 2000:
                        msg = msg[:1900] + "\n... (省略)"
                    await interaction.followup.send(msg)
                    
                    embed = discord.Embed(
                        title="💵 手動付与 (複数人)",
                        description="運営による手動付与が行われました。",
                        color=discord.Color.green(),
                        timestamp=discord.utils.utcnow()
                    )
                    embed.add_field(name="実行者", value=f"{interaction.user.mention} ({interaction.user.id})", inline=False)
                    mentions_str = " ".join(success_users)
                    if len(mentions_str) > 1024:
                        mentions_str = mentions_str[:1021] + "..."
                    embed.add_field(name="対象者一覧", value=mentions_str, inline=False)
                    embed.add_field(name="付与額 (1人あたり)", value=f"{amount:,} {cur_name}", inline=False)
                    embed.add_field(name="合計付与人数", value=f"{len(success_users)}名", inline=False)
                    await send_log(self.bot, interaction.guild, "currency", embed)
                else:
                    await interaction.followup.send("❌ 指定されたユーザーがサーバー内に見つかりませんでした。", ephemeral=True)

        # ロール指定がある場合
        if role:
            members = role.members
            if not members:
                await interaction.followup.send(f"❌ {role.name} ロールを持つメンバーが見つかりませんでした。", ephemeral=True)
            else:
                success_count = 0
                for member in members:
                    new_bal = await database.add_balance(interaction.guild.id, member.id, amount)
                    success_count += 1
                    if new_bal < 0:
                        member_roles = [r.id for r in member.roles]
                        if any(rid in minus_target_ids for rid in member_roles):
                            await trigger_evaluation_failure(interaction.guild, member, "通貨マイナスになったため", interaction.user, self.bot)

                # usersも実行されていた場合を考慮しつつメッセージ送信
                await interaction.followup.send(f"💵 {role.mention} を持つ **{success_count}名** に **{amount} {cur_name}** を一括付与しました。")
                
                embed = discord.Embed(
                    title="💵 手動付与 (ロール一括)",
                    description="運営による手動付与（ロール一括）が行われました。",
                    color=discord.Color.green(),
                    timestamp=discord.utils.utcnow()
                )
                embed.add_field(name="実行者", value=f"{interaction.user.mention} ({interaction.user.id})", inline=True)
                embed.add_field(name="対象ロール", value=f"{role.mention} ({success_count}名)", inline=True)
                embed.add_field(name="付与額", value=f"{amount:,} {cur_name}", inline=True)
                await send_log(self.bot, interaction.guild, "currency", embed)

    @app_commands.command(name="手動没収", description="【運営専用】指定したユーザーから通貨を直接没収（減額）します")
    @is_admin_or_banker()
    @app_commands.describe(user="没収するユーザー", amount="金額")
    async def manual_confiscate(self, interaction: discord.Interaction, user: discord.Member, amount: int):
        await interaction.response.defer()
        if amount <= 0:
            await interaction.followup.send("❌ 1以上の金額を指定してください。", ephemeral=True)
            return

        await database.remove_balance(interaction.guild.id, user.id, amount, force=True)
        new_bal = await database.get_balance(interaction.guild.id, user.id)
        cur_name = get_setting(self.bot, "CURRENCY_NAME") or "コイン"
        
        await interaction.followup.send(f"💸 {user.mention} から **{amount} {cur_name}** を没収しました。（現在の残高: **{new_bal} {cur_name}**）")

        # 通貨ログの送信
        embed = discord.Embed(
            title="📉 手動没収 (運営)",
            description="運営による手動没収が行われました。",
            color=discord.Color.red(),
            timestamp=discord.utils.utcnow()
        )
        embed.add_field(name="実行者", value=f"{interaction.user.mention} ({interaction.user.id})", inline=True)
        embed.add_field(name="対象者", value=f"{user.mention} ({user.id})", inline=True)
        embed.add_field(name="没収額", value=f"{amount:,} {cur_name}", inline=True)
        embed.add_field(name="新残高", value=f"{new_bal:,} {cur_name}", inline=True)
        await send_log(self.bot, interaction.guild, "currency", embed)
        
        if new_bal < 0:
            minus_target_ids = get_setting(self.bot, "MINUS_TARGET_ROLE_IDS") or []
            member_roles = [r.id for r in user.roles]
            if any(rid in minus_target_ids for rid in member_roles):
                await trigger_evaluation_failure(interaction.guild, user, "通貨マイナスになったため", interaction.user, self.bot)

    @app_commands.command(name="一括初期給与", description="【運営・銀行員専用】まだ初期給与を受け取っていないメンバーのみに一括で初期給与を発行します")
    @app_commands.describe(preview="Trueの場合、実際には付与せずに対象者（未受給者）の一覧を表示します（デフォルト: True）")
    @is_admin_or_banker()
    async def batch_initial_issue(self, interaction: discord.Interaction, preview: bool = True):
        await interaction.response.defer(ephemeral=True)
        guild = interaction.guild
        bot = self.bot
        
        try:
            # 1. メンバーを API 経由で確実にフェッチする（guild.chunk() のフリーズ回避）
            members = []
            async for member in guild.fetch_members(limit=None):
                if not member.bot:
                    members.append(member)
                
            initial_coins = get_setting(bot, "INITIAL_COINS") or 30000
            cur_name = get_setting(bot, "CURRENCY_NAME") or "コイン"

            # 初期給与を「まだ受け取っていない」メンバーのみを対象にする
            eligible = []
            for member in members:
                if not await database.check_initial_issued(interaction.guild.id, member.id):
                    eligible.append(member)
            already_count = len(members) - len(eligible)

            # --- プレビューモードの場合 ---
            if preview:
                issue_list_text = [f"- {m.mention} (ID: {m.id})" for m in eligible[:10]]
                if len(eligible) > 10:
                    issue_list_text.append(f"他 {len(eligible) - 10} 名...")

                embed = discord.Embed(
                    title="📋 【プレビュー】一括初期給与 対象者一覧（未受給者）",
                    description="実際には付与を行っていません。内容に問題がなければ、`/一括初期給与 preview:False` で実行してください。",
                    color=discord.Color.blue(),
                    timestamp=discord.utils.utcnow()
                )
                embed.add_field(
                    name=f"🪙 未受給者 対象者 ({len(eligible)} 名)",
                    value="\n".join(issue_list_text) if eligible else "対象者なし（全員受給済み）",
                    inline=False
                )
                embed.set_footer(text=f"※実行すると、未受給の {len(eligible)} 名に一律 {initial_coins:,} {cur_name} が加算されます。（受給済み {already_count} 名はスキップ）")
                return await interaction.followup.send(embed=embed, ephemeral=True)

            # --- 実行モード (preview=False) の場合 ---
            issued_count = 0
            issued_members_log = []

            # 未受給者のみに初期給与を付与してフラグを TRUE にマークする
            for member in eligible:
                await database.add_balance(interaction.guild.id, member.id, initial_coins)
                await database.mark_initial_issued(interaction.guild.id, member.id)
                issued_count += 1
                issued_members_log.append(f"{member.mention} (ID: {member.id})")

            if issued_count == 0:
                return await interaction.followup.send(
                    f"対象となる未受給者がいませんでした。（受給済み {already_count} 名）",
                    ephemeral=True
                )

            await interaction.followup.send(
                f"✅ 処理が完了しました！\n"
                f"- 未受給者への発行: {issued_count} 名に {initial_coins:,} {cur_name} を付与しました。（受給済み {already_count} 名はスキップ）",
                ephemeral=True
            )

            if issued_count > 0:
                embed = discord.Embed(
                    title="🪙 一括初期給与 (未受給者対象・運営)",
                    description="運営による一括初期給与（未受給者のみ）が実行されました。",
                    color=discord.Color.gold(),
                    timestamp=discord.utils.utcnow()
                )
                embed.add_field(name="実行者", value=f"{interaction.user.mention} ({interaction.user.id})", inline=True)
                embed.add_field(name="発行人数", value=f"{issued_count} 名", inline=True)
                embed.add_field(name="発行総額", value=f"{issued_count * initial_coins:,} {cur_name}", inline=True)
                
                members_text = "\n".join(issued_members_log[:20])
                if len(issued_members_log) > 20:
                    members_text += f"\n他 {len(issued_members_log) - 20} 名..."
                embed.add_field(name="対象メンバー一覧 (最大20名)", value=members_text, inline=False)
                
                await send_log(self.bot, interaction.guild, "currency", embed)
                
        except Exception as e:
            # エラーをキャッチしてDiscordに送信する（フリーズ回避）
            import traceback
            tb = traceback.format_exc()
            print(f"[ERROR] batch_initial_issue: {e}\n{tb}")
            await interaction.followup.send(f"❌ エラーが発生しました: `{e}`\nBotのログまたはコンソールを確認してください。", ephemeral=True)

    @app_commands.command(name="デバッグ用vc強制退室", description="【運営専用】指定したユーザーのVC接続セッションを強制的に終了させます（時間測定 of バグ修正用）")
    @is_admin()
    @app_commands.describe(user="強制退室させるユーザー")
    async def debug_vc(self, interaction: discord.Interaction, user: discord.Member):
        await interaction.response.defer(ephemeral=True)
        session = self.bot.vc_sessions.pop(user.id, None)
        if session:
            await interaction.followup.send(f"✅ {user.display_name} のVCセッションを破棄しました。", ephemeral=True)
        else:
            await interaction.followup.send(f"⚠️ {user.display_name} はVCセッションを保持していませんでした。", ephemeral=True)


class DowngradeGroup(app_commands.Group):
    def __init__(self, bot):
        super().__init__(name="評価落ち", description="評価落ちに関するコマンド")
        self.bot = bot

    @app_commands.command(name="実行", description="【運営専用】指定したユーザーを評価落ちさせます")
    @app_commands.describe(target="対象メンバー", reason="評価落ちの理由")
    async def downgrade_execute(self, interaction: discord.Interaction, target: discord.Member, reason: str):
        if not has_admin_role(self.bot, interaction.user):
            return await interaction.response.send_message("このコマンドを実行する権限がありません（運営専用）。", ephemeral=True)
            
        await interaction.response.defer(ephemeral=True)
        try:
            await trigger_evaluation_failure(interaction.guild, target, reason, interaction.user, self.bot)
            await interaction.followup.send(f"✅ {target.mention} を評価落ちさせました（理由: {reason}）。", ephemeral=True)
        except discord.Forbidden:
            await interaction.followup.send("❌ ロール操作権限が不足しています（Botのロール順位または「ロールの管理」権限を確認してください）。", ephemeral=True)
        except Exception as e:
            await interaction.followup.send(f"❌ エラーが発生しました: {e}", ephemeral=True)


class BankerGroup(app_commands.Group):
    def __init__(self, bot):
        super().__init__(name="銀行員", description="運営・銀行員専用の通貨付与・没収コマンド")
        self.bot = bot

    def _resolve_targets(self, guild: discord.Guild, users: str, role: discord.Role) -> dict:
        target_members = {}
        if users:
            for uid_str in set(re.findall(r'\d{17,19}', users)):
                member = guild.get_member(int(uid_str))
                if member:
                    target_members[member.id] = member
        if role:
            for member in role.members:
                target_members[member.id] = member
        return target_members

    @app_commands.command(name="付与", description="【運営・銀行員専用】指定したユーザー（複数）またはロール全員に通貨を付与します")
    @is_admin_or_banker()
    @app_commands.describe(
        amount="1人あたりの付与額",
        users="付与するユーザー達（メンションまたはIDを複数指定可）",
        role="付与するロール（全員に付与）"
    )
    async def grant(self, interaction: discord.Interaction, amount: int, users: str = None, role: discord.Role = None):
        if amount <= 0:
            return await interaction.response.send_message("❌ 1以上の金額を指定してください。", ephemeral=True)
        if not users and not role:
            return await interaction.response.send_message("❌ `users` または `role` のいずれかを指定してください。", ephemeral=True)

        await interaction.response.defer()

        cur_name = get_setting(self.bot, "CURRENCY_NAME") or "コイン"
        minus_target_ids = get_setting(self.bot, "MINUS_TARGET_ROLE_IDS") or []

        target_members = self._resolve_targets(interaction.guild, users, role)
        if not target_members:
            return await interaction.followup.send("❌ サーバー内に該当するユーザーが見つかりませんでした。", ephemeral=True)

        success_members = []
        for member in target_members.values():
            new_bal = await database.add_balance(interaction.guild.id, member.id, amount)
            success_members.append(member)
            if new_bal < 0:
                member_roles = [r.id for r in member.roles]
                if any(rid in minus_target_ids for rid in member_roles):
                    await trigger_evaluation_failure(interaction.guild, member, "通貨マイナスになったため", interaction.user, self.bot)

        mentions_str = " ".join(m.mention for m in success_members)
        if len(success_members) == 1:
            msg = f"💵 {mentions_str} に **{amount:,} {cur_name}** を付与しました。"
        else:
            msg = f"💵 {mentions_str} の計 **{len(success_members)}名** に **{amount:,} {cur_name}**（合計 **{amount * len(success_members):,} {cur_name}**）を付与しました。"
        if len(msg) > 2000:
            msg = msg[:1900] + "\n... (省略)"
        await interaction.followup.send(msg)

        embed = discord.Embed(
            title="💵 銀行員操作: 付与",
            description="運営または銀行員によって通貨の付与が行われました。",
            color=discord.Color.green(),
            timestamp=discord.utils.utcnow()
        )
        embed.add_field(name="実行者", value=f"{interaction.user.mention} ({interaction.user.id})", inline=False)
        if role:
            embed.add_field(name="対象ロール", value=role.mention, inline=False)
        targets_val = "\n".join(f"{m.mention} ({m.id})" for m in success_members)
        if len(targets_val) > 1024:
            targets_val = targets_val[:1021] + "..."
        embed.add_field(name=f"対象者一覧 ({len(success_members)}名)", value=targets_val, inline=False)
        embed.add_field(name="付与額 (1人あたり)", value=f"{amount:,} {cur_name}", inline=True)
        embed.add_field(name="合計付与人数", value=f"{len(success_members)}名", inline=True)
        await send_log(self.bot, interaction.guild, "currency", embed)

    @app_commands.command(name="没収", description="【運営・銀行員専用】指定したユーザー（複数）またはロール全員から通貨を没収します")
    @is_admin_or_banker()
    @app_commands.describe(
        amount="1人あたりの没収額",
        users="没収するユーザー達（メンションまたはIDを複数指定可）",
        role="没収するロール（全員から没収）"
    )
    async def confiscate(self, interaction: discord.Interaction, amount: int, users: str = None, role: discord.Role = None):
        if amount <= 0:
            return await interaction.response.send_message("❌ 1以上の金額を指定してください。", ephemeral=True)
        if not users and not role:
            return await interaction.response.send_message("❌ `users` または `role` のいずれかを指定してください。", ephemeral=True)

        await interaction.response.defer()

        cur_name = get_setting(self.bot, "CURRENCY_NAME") or "コイン"
        minus_target_ids = get_setting(self.bot, "MINUS_TARGET_ROLE_IDS") or []

        target_members = self._resolve_targets(interaction.guild, users, role)
        if not target_members:
            return await interaction.followup.send("❌ サーバー内に該当するユーザーが見つかりませんでした。", ephemeral=True)

        results = []
        for member in target_members.values():
            await database.remove_balance(interaction.guild.id, member.id, amount, force=True)
            new_bal = await database.get_balance(interaction.guild.id, member.id)
            results.append((member, new_bal))
            if new_bal < 0:
                member_roles = [r.id for r in member.roles]
                if any(rid in minus_target_ids for rid in member_roles):
                    await trigger_evaluation_failure(interaction.guild, member, "通貨マイナスになったため", interaction.user, self.bot)

        mentions_str = " ".join(m.mention for m, _ in results)
        if len(results) == 1:
            m, bal = results[0]
            msg = f"💸 {m.mention} から **{amount:,} {cur_name}** を没収しました。（現在の残高: **{bal:,} {cur_name}**）"
        else:
            msg = f"💸 {mentions_str} の計 **{len(results)}名** から **{amount:,} {cur_name}**（合計 **{amount * len(results):,} {cur_name}**）を没収しました。"
        if len(msg) > 2000:
            msg = msg[:1900] + "\n... (省略)"
        await interaction.followup.send(msg)

        embed = discord.Embed(
            title="📉 銀行員操作: 没収",
            description="運営または銀行員によって通貨の没収が行われました。",
            color=discord.Color.red(),
            timestamp=discord.utils.utcnow()
        )
        embed.add_field(name="実行者", value=f"{interaction.user.mention} ({interaction.user.id})", inline=False)
        if role:
            embed.add_field(name="対象ロール", value=role.mention, inline=False)
        targets_val = "\n".join(f"{m.mention} ({m.id}) - 新残高: {bal:,} {cur_name}" for m, bal in results)
        if len(targets_val) > 1024:
            targets_val = targets_val[:1021] + "..."
        embed.add_field(name=f"対象者一覧 ({len(results)}名)", value=targets_val, inline=False)
        embed.add_field(name="没収額 (1人あたり)", value=f"{amount:,} {cur_name}", inline=True)
        embed.add_field(name="合計没収人数", value=f"{len(results)}名", inline=True)
        await send_log(self.bot, interaction.guild, "currency", embed)
