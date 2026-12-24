"""面接官コマンド（/面接官 ...）。"""
import asyncio
import discord
from discord import app_commands
from helpers import (
    get_setting,
    get_role_by_setting,
    get_entry_grant_roles,
    has_interviewer_role,
    has_interview_staff_role,
    NEW_MEMBER_ROLE_NAME,
    PENDING_MEMBER_ROLE_NAME,
)

from .names import find_name_conflict, is_self_apply_enabled
from .procedure import _entry_locks, _entry_remove_roles, _role_preflight_error, complete_entry
from .panel import post_interview_entry_panel
from .practice import build_help_embed, build_practice_response


class InterviewerGroup(app_commands.Group):
    def __init__(self, bot):
        super().__init__(name="面接官", description="面接官専用コマンド")
        self.bot = bot

    @app_commands.command(name="help", description="面接官コマンドの使い方を表示します")
    async def show_help(self, interaction: discord.Interaction):
        await interaction.response.send_message(embed=build_help_embed(), ephemeral=True)

    @app_commands.command(name="練習", description="【運営・面接官・面接官統括】指定した面接官コマンドの説明と表示プレビューで安全に練習します")
    @app_commands.describe(command="練習したい面接官コマンドを選んでください")
    @app_commands.choices(command=[
        app_commands.Choice(name="入界許可実行", value="入界許可実行"),
        app_commands.Choice(name="チャット削除", value="チャット削除"),
        app_commands.Choice(name="入界パネル", value="入界パネル"),
        app_commands.Choice(name="告知パネル", value="告知パネル"),
        app_commands.Choice(name="help", value="help"),
    ])
    async def practice(self, interaction: discord.Interaction, command: app_commands.Choice[str]):
        if not interaction.guild or not has_interview_staff_role(self.bot, interaction.user):
            return await interaction.response.send_message(
                "このコマンドを実行する権限がありません（運営・面接官・面接官統括のいずれかのロールが必要です）。",
                ephemeral=True,
            )
        embeds, view = build_practice_response(self.bot, interaction.guild, command.value)
        kwargs = {"embeds": embeds, "ephemeral": True}
        if view is not None:
            kwargs["view"] = view
        await interaction.response.send_message(**kwargs)

    @app_commands.command(name="チャット削除", description="【面接官専用】チャンネル内のメッセージを指定された件数分、一括削除します")
    @app_commands.describe(count="削除するメッセージの件数")
    async def clear_chat(self, interaction: discord.Interaction, count: int):
        bot = self.bot
        if not has_interviewer_role(bot, interaction.user):
            return await interaction.response.send_message("このコマンドを実行する権限がありません（面接官ロールが必要です）。", ephemeral=True)

        if count <= 0:
            return await interaction.response.send_message("1以上の件数を指定してください。", ephemeral=True)

        await interaction.response.defer(ephemeral=True)

        # 権限チェック
        ch_perms = interaction.channel.permissions_for(interaction.guild.me)
        if not ch_perms.manage_messages:
            return await interaction.followup.send(
                "❌ エラー: Botにこのチャンネルの「メッセージの管理」権限がありません。\nチャンネル設定でBotに権限を付与してください。",
                ephemeral=True
            )

        try:
            deleted = await interaction.channel.purge(limit=count)
            await interaction.followup.send(f"🧹 メッセージを {len(deleted)} 件削除しました。", ephemeral=True)
        except discord.Forbidden:
            await interaction.followup.send("❌ エラー: メッセージの削除権限がありません。", ephemeral=True)
        except Exception as e:
            await interaction.followup.send(f"❌ メッセージ削除中にエラーが発生しました: {e}", ephemeral=True)

    @app_commands.command(name="入界パネル", description="【運営・面接官・面接官統括】名前・よみかたを入力して入界できるパネルをこのチャンネルに設置します")
    async def entry_panel(self, interaction: discord.Interaction):
        if not interaction.guild or not has_interview_staff_role(self.bot, interaction.user):
            return await interaction.response.send_message("このコマンドを実行する権限がありません（運営・面接官・面接官統括のいずれかのロールが必要です）。", ephemeral=True)
        await interaction.response.defer(ephemeral=True)
        try:
            await post_interview_entry_panel(interaction.guild, interaction.channel)
        except discord.HTTPException as e:
            return await interaction.followup.send(f"❌ パネルを設置できませんでした: {e}", ephemeral=True)
        note = "" if is_self_apply_enabled(self.bot, interaction.guild.id) else "\n⚠️ 自己申告型がOFFのため、ONにするまでパネルは使えません（ダッシュボードの面接官設定で切り替えられます）。"
        await interaction.followup.send(f"✅ 入界パネルを設置しました。{note}", ephemeral=True)

    @app_commands.command(name="告知パネル", description="【面接官専用】入店の儀などの告知を送信するパネルをこのチャンネルに設置します")
    async def announce_panel(self, interaction: discord.Interaction):
        if not interaction.guild or not has_interviewer_role(self.bot, interaction.user):
            return await interaction.response.send_message("このコマンドを実行する権限がありません（面接官ロールが必要です）。", ephemeral=True)
        await interaction.response.defer(ephemeral=True)
        from cogs.interview_announce import post_announce_panel
        try:
            await post_announce_panel(self.bot, interaction.guild, interaction.channel)
        except discord.HTTPException as e:
            return await interaction.followup.send(f"❌ パネルを設置できませんでした: {e}", ephemeral=True)
        await interaction.followup.send("✅ 告知パネルを設置しました。", ephemeral=True)

    @app_commands.command(name="入界許可実行", description="【面接官専用】このチャンネルで名前を記入した待機メンバーの入界手続きを完了します")
    async def execute_interview(self, interaction: discord.Interaction):
        bot = self.bot
        if not has_interviewer_role(bot, interaction.user):
            return await interaction.response.send_message("このコマンドを実行する権限がありません（面接官ロールが必要です）。", ephemeral=True)

        await interaction.response.defer(ephemeral=True)
        guild = interaction.guild
        me = guild.me

        new_roles = get_entry_grant_roles(bot, guild)
        pending_role = get_role_by_setting(bot, guild, "PENDING_MEMBER_ROLE_ID", PENDING_MEMBER_ROLE_NAME)

        if not new_roles:
            return await interaction.followup.send(f"❌ エラー: 付与するロール（未設定時は「{NEW_MEMBER_ROLE_NAME}」）が見つかりません。ダッシュボードの入場許可ロール設定を確認してください。", ephemeral=True)
        if not pending_role:
            return await interaction.followup.send(f"❌ エラー: 待機ロール「{PENDING_MEMBER_ROLE_NAME}」が見つかりません。ダッシュボードまたは設定を確認してください。", ephemeral=True)

        # 1. Botの権限 / 2. ロール順位（ヒエラルキー）チェック
        error = _role_preflight_error(guild, new_roles, _entry_remove_roles(bot, guild, new_roles))
        if error:
            return await interaction.followup.send(error, ephemeral=True)

        # 3. チャンネル閲覧・メッセージ履歴読み取り権限チェック
        ch_perms = interaction.channel.permissions_for(me)
        if not ch_perms.read_message_history:
            return await interaction.followup.send(
                "❌ **チャンネル権限エラー**:\n"
                "Botにこのチャンネルの「**メッセージ履歴を読む**」権限がありません。\n"
                "チャンネル設定またはカテゴリー設定でBotの権限を許可してください。",
                ephemeral=True
            )

        try:
            # --- チャンネル履歴から入界待機者とその希望する名前を自動取得 ---
            user = None
            proposed_nick = None
            try:
                async for message in interaction.channel.history(limit=50):
                    if not message.author.bot:
                        # discord.User の場合は Member オブジェクトに解決
                        member = message.author if isinstance(message.author, discord.Member) else guild.get_member(message.author.id)
                        if not member:
                            try:
                                member = await guild.fetch_member(message.author.id)
                            except Exception:
                                member = None

                        if member and pending_role in member.roles:
                            content = message.clean_content.strip() if hasattr(message, 'clean_content') else message.content.strip()
                            if content:
                                user = member
                                proposed_nick = content
                                break
            except discord.Forbidden:
                return await interaction.followup.send("❌ チャンネルのメッセージ履歴を取得できませんでした（権限不足）。", ephemeral=True)
            except Exception as e:
                print(f"[WARNING] Failed to fetch channel history: {e}")

            if not user:
                return await interaction.followup.send(
                    f"⚠️ チャンネル履歴（直近50件）から「{pending_role.name}」ロールを持ち、名前を書き込んだ入界待機者を見つけることができませんでした。",
                    ephemeral=True
                )

            if all(r in user.roles for r in new_roles):
                role_names = "、".join([f"「{r.name}」" for r in new_roles])
                return await interaction.followup.send(f"ℹ️ {user.display_name} は既に {role_names} が付与されており、手続き完了済みです。", ephemeral=True)

            proposed_nick = proposed_nick[:32]

            async with _entry_locks.setdefault(guild.id, asyncio.Lock()):
                # 重複ユーザーの検索 (対象ユーザー自身と、入界待ちロールを持っている人は除く)
                conflict = await find_name_conflict(guild, user, proposed_nick, pending_role=pending_role)
                if conflict:
                    try:
                        await interaction.channel.send(
                            f"⚠️ {user.mention} さんの希望した名前「{proposed_nick}」は、すでに鯖内で使用されている名前です。\n別の名前をこのチャンネルに記入してください。\n（※名前が記入されたら、面接官の方は再度コマンドを実行してください）"
                        )
                    except Exception as e:
                        print(f"[WARNING] Failed to send duplicate warning message to channel: {e}")

                    return await interaction.followup.send(f"⚠️ 名前が重複しているため、処理を中断しました。対象ユーザーに別の名前を記入してもらってから再実行してください。\n{conflict}", ephemeral=True)

                result = await complete_entry(bot, guild, user, name=proposed_nick, interviewer=interaction.user)

            if not result["roles_ok"]:
                return await interaction.followup.send(
                    "❌ **ロール付与に失敗しました (403 Forbidden)**:\n"
                    "Botのロール順位または「ロールの管理」権限を確認してください。\n"
                    "サーバー設定 > ロール でBotのロール順位を上げてから再実行してください。",
                    ephemeral=True
                )

            currency_name = get_setting(bot, "CURRENCY_NAME", guild.id) or "コイン"
            if result["issued"] is not None:
                coin_text = f"（{result['issued']:,} {currency_name} 発行済み）"
            elif result["issue_disabled"]:
                coin_text = "\n⏸️ 入界時の初期発行がOFFに設定されているため、初期通貨は発行していません。"
            else:
                coin_text = "\n❌ 初期通貨の配布失敗：出戻り（初期発行済み）のため配布していません。"
            details = f"\n名前変更: {result['nick']}\n待機ロール: {result['pending']}\n現在の残高: {result['balance']:,} {currency_name}"
            if result["intro"]:
                details += f"\n自己紹介の転載: {result['intro']}"
            await interaction.followup.send(f"✅ {user.mention} の入界手続きを完了しました！{coin_text}{details}", ephemeral=True)
        except Exception as e:
            await interaction.followup.send(f"❌ エラーが発生しました: {e}", ephemeral=True)
