"""デイリーミッションのコマンドと報告の承認。"""
import discord
from discord import app_commands
from doumori import db

from .common import SLOT_EMOJIS, base_embed, check_permission, defer, send, resident_card_embed
from .views import ApproveMissionButton, done_button


class MissionCommands:
    """デイリーミッションのコマンドと報告の承認。"""

    @app_commands.command(name="デイリーミッション", description="本日のデイリーミッション（全枠・進捗状況）を確認します📅")
    @app_commands.guild_only()
    async def mission_cmd(self, interaction: discord.Interaction):
        if await self.guard(interaction):
            await self.do_mission(interaction)

    async def do_mission(self, interaction: discord.Interaction):
        await defer(interaction, True)
        guild_id, user = interaction.guild.id, interaction.user
        data = await db.get_user_miles(guild_id, user.id)
        missions = await db.get_or_create_daily_missions(guild_id, user.id, data["rank_level"] or 1)
        done = [m for m in missions if m["status"] == "approved"]
        earned = sum(m["reward_miles"] or 100 for m in done)
        available = sum(m["reward_miles"] or 100 for m in missions)
        all_done = missions and len(done) == len(missions)
        color = "#2ECC71" if all_done else "#3498DB" if done else "#F1C40F"
        desc = (f"🎉 **本日の全ミッションを完全制覇しました！** (合計 **+{earned}マイル** 獲得済み)" if all_done else
                f"ミッションを達成してマイルを獲得しましょう（全達成で **+{available}マイル**）！\n"
                f"進捗状況: **{len(done)} / {len(missions)}** クリア済み")
        embed = base_embed(f"📅 本日のデイリーミッション (全{len(missions)}枠)", desc, color)
        for i, m in enumerate(missions):
            icon = SLOT_EMOJIS[i] if i < len(SLOT_EMOJIS) else f"[{i + 1}]"
            title = m["mission_title"] or f"ミッション {i + 1}"
            reward = m["reward_miles"] or 100
            if m["status"] == "submitted":
                name, badge = f"📨 {icon} 【{title}】 [確認待ち]", "📨 **報告中 (運営スタッフの確認待ち)**"
            elif m["status"] == "approved":
                name, badge = f"✅ {icon} 【{title}】 [クリア済み 🎉]", f"🎉 **クリア済み (+{reward}pt 獲得済み)**"
            else:
                name, badge = f"{icon} 【{title}】 (+{reward}pt)", "⏳ **未達成 (未報告)**"
            embed.add_field(name=name[:256], value=f"📝 {m['mission_desc']}\n状態: {badge}"[:1024], inline=False)
        embed.set_footer(text="🌟 明日になると新しいデイリーミッションが更新されます！" if all_done
                         else "💡 達成したら `/ミッション報告` で対象ミッションを指定してスクショを提出してください！")
        await send(interaction, ephemeral=True, embed=embed)

    @app_commands.command(name="ミッション報告", description="デイリーミッション達成のスクリーンショットを添えて報告します📸")
    @app_commands.describe(screenshot="ミッション達成のスクリーンショット画像", slot="報告するミッション枠番号（省略時はすべての未達成枠）")
    @app_commands.guild_only()
    async def mission_report_cmd(self, interaction: discord.Interaction, screenshot: discord.Attachment,
                                 slot: app_commands.Range[int, 0, 30] = 0):
        if not await self.guard(interaction):
            return
        if not (screenshot.content_type or "").startswith("image/"):
            await send(interaction, ephemeral=True, content="⚠️ 画像ファイル（スクリーンショット）を添付して報告してください！")
            return
        await defer(interaction, False)
        guild_id, user = interaction.guild.id, interaction.user
        data = await db.get_user_miles(guild_id, user.id)
        missions = await db.get_or_create_daily_missions(guild_id, user.id, data["rank_level"] or 1)
        targets = [m for m in missions if m["mission_slot"] == slot] if slot > 0 else [m for m in missions if m["status"] != "approved"]
        targets = [m for m in targets if m["status"] != "approved"]
        if not targets:
            await send(interaction, ephemeral=True, content="✅ 該当するミッションはすべて既に達成・承認済みです！")
            return
        date_key = targets[0]["date_key"]
        await db.submit_mission_report(guild_id, user.id, date_key, slot, screenshot.url)
        total = sum(m["reward_miles"] or 100 for m in targets)
        listing = "\n".join(f"・**[枠{m['mission_slot']}] {m['mission_title']}**: {m['mission_desc']} (+{m['reward_miles'] or 100}pt)" for m in targets)
        embed = base_embed(
            "📸 デイリーミッション達成報告",
            f"**報告者**: {user.mention}\n**報告枠**: {'すべての未達成ミッション' if slot == 0 else f'ミッション 枠{slot}'}\n\n"
            f"**【対象ミッション】**\n{listing}\n\n💰 **付与予定ポイント**: **+{total}** pt"[:4096], "#3498DB")
        embed.set_image(url=screenshot.url)
        embed.set_footer(text=f"提出日: {date_key} | 運営スタッフの承認をお待ちください")
        view = discord.ui.View(timeout=None)
        view.add_item(ApproveMissionButton(user.id, date_key, slot, label=f"✅ 承認する (+{total}pt / {len(targets)}枠)"))
        content = "📢 **新しいミッション達成報告が届きました！** (運営・スタッフはボタンを押して承認できます)"

        settings = await db.get_settings(guild_id)
        report_channel = interaction.guild.get_channel(db.as_int(settings.get("mission_report_channel_id"), 0))
        if report_channel and report_channel.id != interaction.channel_id:
            # 報告受付チャンネルが設定されていれば、そこへ承認用の報告を送る
            try:
                await report_channel.send(content=content, embed=embed, view=view)
                await send(interaction, content=f"📨 {user.mention} さんのミッション報告を {report_channel.mention} に送信しました。運営の承認をお待ちください！")
                return
            except discord.HTTPException as e:
                print(f"[Doumori] report channel send failed: {e}")
        await send(interaction, content=content, embed=embed, view=view)

    async def approve_mission(self, interaction: discord.Interaction, target_id: int, date_key: str, slot: int):
        guild, staff = interaction.guild, interaction.user
        if not guild or not await check_permission(staff, guild.id, "mission_staff"):
            await interaction.response.send_message("⚠️ 報告を承認する権限がありません（ミッション承認スタッフ・管理者専用）。", ephemeral=True)
            return
        await interaction.response.defer()
        try:
            result = await db.approve_missions(guild.id, target_id, date_key, slot, staff.id)
            if not result:
                await interaction.edit_original_response(view=done_button("✅ 承認済み"))
                await interaction.followup.send("⚠️ このミッション報告はすでに承認済みです。", ephemeral=True)
                return
            target = guild.get_member(target_id)
            if target is None:
                try:
                    target = await guild.fetch_member(target_id)
                except discord.HTTPException:
                    target = await self.bot.fetch_user(target_id)  # サーバーを抜けた人
            approved = base_embed(
                "🎉 ミッション承認完了＆自動反映！",
                f"**承認スタッフ**: {staff.mention}\n**対象者**: <@{target_id}>\n\n"
                f"💰 **獲得ポイント**: **+{result['reward_miles']}** pt\n"
                f"📈 **承認ミッション枠数**: **{result['approved_count']}** 枠\n"
                "📝 **処理履歴**: 記録完了\n🃏 **住民カード**: 最新情報に自動更新されました！")
            await interaction.edit_original_response(
                content=f"✅ <@{target_id}> さんのミッション報告が承認されました！",
                embeds=[approved, await resident_card_embed(guild, target, target)],
                attachments=[], view=done_button(f"✅ 承認完了 (by {staff.display_name})"),
            )
        except Exception as e:
            print(f"[Doumori] approve failed: {e!r}")
            await interaction.followup.send(f"❌ 承認処理中にエラーが発生しました: `{e}`", ephemeral=True)
